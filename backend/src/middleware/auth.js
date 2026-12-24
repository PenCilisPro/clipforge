import { getAuth } from "firebase-admin/auth";
import { db } from "../lib/firebase.js";
import { env } from "../config/env.js";
import { PAID_PLANS } from "../lib/tiers.js";
import { noteFirestoreError, quotaBreakerOpen } from "../lib/quota.js";
import { invalidateUser } from "../lib/responseCache.js";
import { supabaseAdmin, usingPostgres } from "../lib/supabase.js";

/**
 * Verifies the Firebase ID token from the Authorization header, ensures a
 * matching profile document exists (replacing the old Supabase
 * handle_new_user trigger), stamps admin custom claims for the allowlist,
 * and attaches `req.user` (id, email) on success.
 */

// verifyIdToken(token, true) makes a live round trip to Google's
// identitytoolkit on EVERY request (revocation check), and a fresh
// container additionally needs to fetch Google's public signing keys. This
// deployment has a history of container-side DNS/resolver outages — when
// Google is unreachable those calls fail and every authenticated request
// would 401 even though the token itself is perfectly valid. Distinguish
// real token problems (expired / revoked / bad signature) from
// infrastructure failures so auth degrades instead of dying with them.
const NETWORK_ERROR_RE =
  /getaddrinfo|eai_again|enotfound|etimedout|econnreset|econnrefused|socket hang up|fetch failed|network/i;

function isNetworkError(err) {
  const code = typeof err?.code === "string" ? err.code : "";
  if (code === "auth/network-request-failed") return true;
  // firebase-admin reports genuine token problems with an auth/* code —
  // never bypass the check for those.
  if (code.startsWith("auth/")) return false;
  return NETWORK_ERROR_RE.test(err?.message ?? String(err ?? ""));
}

// A live Google round trip can do worse than fail — during a local render the
// observed worst case was a revocation check hanging ~8.5 MINUTES before the
// socket finally reset (ECONNRESET at 07:58:50 for a request that entered at
// 07:50:35). The browser had long given up, the token expired mid-hang, and
// the user saw a 401 storm plus gateway-timeout pages the browser phrases as
// CORS errors. Every network dependency in this middleware therefore runs
// under a deadline: fail fast, degrade to the local-only verification path,
// and never let a request sit in auth for more than a few seconds.
const AUTH_DEADLINE_MS = Number(process.env.AUTH_DEADLINE_MS) || 12000;
const PROFILE_SYNC_DEADLINE_MS = Number(process.env.PROFILE_SYNC_DEADLINE_MS) || 8000;

// Per-process caches (lost on restart, which only costs one slow request).
// Revocation is rare, and the profile doc only needs ensuring once per user.
const REVOCATION_TTL_MS = Number(process.env.REVOCATION_TTL_MS) || 5 * 60 * 1000;
const PROFILE_SYNC_TTL_MS = Number(process.env.PROFILE_SYNC_TTL_MS) || 10 * 60 * 1000;
const revocationCheckedAt = new Map();
const profileSyncedAt = new Map();
const CACHE_MAX_USERS = 50_000;

function remember(map, uid) {
  if (map.size >= CACHE_MAX_USERS) map.clear();
  map.set(uid, Date.now());
}

/** Drop cached auth state, e.g. when an account is deleted or disabled. */
export function forgetUser(uid) {
  revocationCheckedAt.delete(uid);
  profileSyncedAt.delete(uid);
  invalidateUser(uid);
}

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`${label} timed out after ${ms}ms (socket hang up)`);
      err.code = "ETIMEDOUT";
      reject(err);
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Custom claims the user should carry, or null when the token already has
 * them. Admin follows the allowlist; role is only needed on Supabase.
 */
function wantedClaims(decoded, isAdmin) {
  const hasAdmin = decoded.admin === true;
  const needsRole = usingPostgres && decoded.role !== "authenticated";
  if (hasAdmin === isAdmin && !needsRole) return null;
  const claims = {};
  if (isAdmin || decoded.admin !== undefined) claims.admin = isAdmin;
  if (usingPostgres || decoded.role !== undefined) claims.role = "authenticated";
  return claims;
}

async function ensureFirestoreProfile(uid, defaults, isAdmin) {
  const ref = db().collection("profiles").doc(uid);
  const snap = await ref.get();

  // The client may write first (signup marks onboarding as pending, the
  // welcome flow saves answers), leaving a doc without plan or credits.
  // Seed only the defaults that are missing, never overwriting what is
  // already there.
  const existing = snap.exists ? snap.data() ?? {} : {};
  if (!snap.exists || existing.plan === undefined) {
    const missing = Object.fromEntries(
      Object.entries(defaults).filter(([k]) => existing[k] === undefined)
    );
    await ref.set(missing, { merge: true });
  }

  // Admins always carry a Pro subscription.
  if (isAdmin && !PAID_PLANS.includes(existing.plan ?? "free")) {
    await ref.set({ plan: "pro" }, { merge: true });
  }
}

async function ensurePostgresProfile(uid, defaults, isAdmin) {
  // Insert the row if it's missing; an existing row is left as it is.
  const { error: insertError } = await supabaseAdmin
    .from("profiles")
    .upsert(defaults, { onConflict: "id", ignoreDuplicates: true });
  if (insertError) throw new Error(`profile insert: ${insertError.message}`);

  if (isAdmin) {
    const { data, error } = await supabaseAdmin
      .from("profiles")
      .select("plan")
      .eq("id", uid)
      .maybeSingle();
    if (error) throw new Error(`profile read: ${error.message}`);
    if (!PAID_PLANS.includes(data?.plan ?? "free")) {
      const { error: updateError } = await supabaseAdmin
        .from("profiles")
        .update({ plan: "pro" })
        .eq("id", uid);
      if (updateError) throw new Error(`profile update: ${updateError.message}`);
    }
  }
}

export async function requireAuth(req, res, next) {
  const header = req.headers.authorization ?? "";
  const token = header.replace(/^Bearer\s+/i, "");
  if (!token) {
    return res.status(401).json({ error: "Missing access token" });
  }

  let decoded;
  // Fast path: verify signature/expiry locally (Google's keys are cached
  // in-process) and skip the live revocation round trip if this user passed
  // one recently. A revoked session is therefore refused within
  // REVOCATION_TTL_MS instead of instantly — the price of not paying a
  // Google round trip on every single request.
  try {
    const local = await withTimeout(
      getAuth().verifyIdToken(token, false),
      AUTH_DEADLINE_MS,
      "token verify"
    );
    const checkedAt = revocationCheckedAt.get(local.uid) ?? 0;
    if (Date.now() - checkedAt < REVOCATION_TTL_MS) decoded = local;
  } catch {
    // fall through to the full check, which reports the real error
  }

  if (!decoded) {
    try {
      decoded = await withTimeout(
        getAuth().verifyIdToken(token, true),
        AUTH_DEADLINE_MS,
        "revocation check"
      );
      remember(revocationCheckedAt, decoded.uid);
    } catch (err) {
      // Google unreachable (container resolver outage, cold-boot key fetch
      // failure, revocation lookup hanging, etc.): fall back to a local-only
      // verification — signature + expiry + audience are still enforced, only
      // the revocation lookup is skipped, loudly.
      if (isNetworkError(err)) {
        console.warn(
          `[auth] revocation check unreachable (${err?.message ?? err}) — verifying without it`
        );
        try {
          // The fallback also touches the network on a cold container (first
          // fetch of Google's public signing keys), so it gets the same cap.
          decoded = await withTimeout(
            getAuth().verifyIdToken(token, false),
            AUTH_DEADLINE_MS,
            "token verify"
          );
        } catch (err2) {
          console.error(
            "[auth] token verify failed:",
            err2?.code ?? "no-code",
            err2?.message ?? err2
          );
          return res
            .status(401)
            .json({ error: "Invalid or expired token", code: err2?.code ?? "auth/unknown" });
        }
      } else {
        // Log the REAL reason. The old bare catch() turned 401 storms into
        // ghosts: e.g. setCustomUserClaims (admin allowlist sync below)
        // invalidates every ID token issued before it — the client keeps
        // reusing its cached, not-yet-expired copy and gets auth/user-token-
        // expired on every call until it refreshes. That looked identical to
        // a revoked user from the logs: nothing.
        console.error(
          "[auth] token verify failed:",
          err?.code ?? "no-code",
          err?.message ?? err
        );
        return res
          .status(401)
          .json({ error: "Invalid or expired token", code: err?.code ?? "auth/unknown" });
      }
    }
  }

  const uid = decoded.uid;
  let email = (decoded.email ?? "").toLowerCase();
  // Anyone can sign up with an address that isn't theirs, and admin rights hang
  // on the address. So an allowlisted one counts for nothing until its owner
  // has confirmed it (Google sign-in confirms it by itself).
  const unconfirmedAdmin = decoded.email_verified !== true && env.adminEmails.includes(email);
  if (unconfirmedAdmin) email = "";

  // Profile ensure + admin-claim sync are convenience work: a request must
  // never queue behind them. The whole block runs under one deadline — on
  // timeout the caller proceeds unauthenticated-synced (req.user is already
  // set below) and the next request re-runs the sync. Without this cap the
  // Firestore read here hung for whole minutes during renders — same failure
  // class as the revocation check above.
  //
  // Once it has succeeded for a user it is skipped for PROFILE_SYNC_TTL_MS:
  // the doc exists and the claims match, so re-reading them on every request
  // only added a Firestore round trip to every API call.
  const syncedAt = profileSyncedAt.get(uid) ?? 0;
  // While Firestore is out of quota the sync can only fail (it used to burn
  // the full 8 s deadline on every request), so skip it until it recovers.
  if (Date.now() - syncedAt >= PROFILE_SYNC_TTL_MS && !quotaBreakerOpen()) try {
    await withTimeout(
      (async () => {
        const isAdmin = env.adminEmails.includes(email);
        const defaults = {
          id: uid,
          email: email || null,
          display_name:
            decoded.name ?? decoded.full_name ?? (email ? email.split("@")[0] : "Creator"),
          avatar_url: decoded.picture ?? null,
          plan: "free",
          credits_remaining: 60,
          theme_preference: "system",
          created_at: new Date().toISOString(),
        };

        if (usingPostgres) {
          await ensurePostgresProfile(uid, defaults, isAdmin);
        } else {
          await ensureFirestoreProfile(uid, defaults, isAdmin);
        }

        // Keep custom claims in sync: admin for the allowlist, and, on
        // Supabase, role = "authenticated", which Supabase's Firebase Auth
        // integration needs before row policies let the browser read its
        // own rows. NOTE: setting claims invalidates all previously issued
        // ID tokens for the user; the next request carries the old token
        // and 401s with auth/user-token-expired — the frontend api client
        // detects any 401, force-refreshes the token and retries once, so
        // this costs a single extra round trip.
        const claims = wantedClaims(decoded, isAdmin);
        if (claims) await getAuth().setCustomUserClaims(uid, claims);
        remember(profileSyncedAt, uid);
      })(),
      PROFILE_SYNC_DEADLINE_MS,
      "profile sync"
    );
  } catch (e) {
    noteFirestoreError(e);
    console.error("[auth] profile sync failed:", e.message);
  }

  req.user = { id: uid, email, unconfirmedAdmin };
  // Any write by this user drops their cached API responses, before and
  // after the handler runs, so they never read back their own stale data.
  if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") {
    invalidateUser(uid);
    res.on("finish", () => invalidateUser(uid));
  }
  next();
}
