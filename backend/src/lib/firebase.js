import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, Filter, FieldValue } from "firebase-admin/firestore";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { FIRESTORE_CLIENT_CONFIG } from "./quota.js";
import { env } from "../config/env.js";

/**
 * Firebase Admin bootstrap (Firestore). Credentials come from
 * FIREBASE_SERVICE_ACCOUNT — either the raw service-account JSON, a base64
 * encoding of it, or a path to the .json file.
 */
function initAdmin() {
  if (getApps().length) return getApps()[0];
  const raw = env.firebaseServiceAccount;
  if (!raw) {
    // Degraded mode: API still boots so health checks pass, but Firestore
    // calls will fail. Mirrors the old missing-SUPABASE_* behaviour.
    return initializeApp({ projectId: env.firebaseProjectId ?? "missing" });
  }
  let json = raw;
  if (!raw.trimStart().startsWith("{")) {
    try {
      json = Buffer.from(raw, "base64").toString("utf8");
    } catch {
      json = raw;
    }
  }
  let creds;
  try {
    creds = JSON.parse(json);
  } catch {
    creds = JSON.parse(readFileSync(json, "utf8"));
  }
  return initializeApp({
    credential: cert(creds),
    projectId: env.firebaseProjectId ?? creds.project_id,
  });
}

/**
 * Queries and document reads are gRPC streams, and the Firestore SDK retries
 * those itself (up to 5 tries, about 9 s of backoff) on any code its built-in
 * retry table lists, which includes RESOURCE_EXHAUSTED. The clientConfig
 * below doesn't reach that path. Mark quota errors as permanent, for every
 * call, so they come back in well under a second instead of after 9 to 10 s.
 * Waiting out a quota error is the breaker's job in quota.js: it opens on the
 * first one and holds every call back for 30 s to 5 min, which a few seconds
 * of SDK backoff can't do better. Other codes (UNAVAILABLE, ...) still retry.
 */
function makeQuotaErrorsPermanent() {
  try {
    const fromAdmin = createRequire(createRequire(import.meta.url).resolve("firebase-admin/firestore"));
    const util = fromAdmin("@google-cloud/firestore/build/src/util.js");
    const original = util.isPermanentRpcError;
    if (original?.__clipforgeQuota) return;
    if (typeof original !== "function") {
      console.warn("[firebase] Firestore SDK has no isPermanentRpcError; quota errors will be retried by the SDK");
      return;
    }
    const patched = (err, methodName) => err?.code === 8 || original(err, methodName);
    patched.__clipforgeQuota = true;
    util.isPermanentRpcError = patched;
  } catch (e) {
    console.warn("[firebase] could not stop Firestore retrying quota errors:", e.message);
  }
}

let _db;
export function db() {
  if (!_db) {
    initAdmin();
    makeQuotaErrorsPermanent();
    _db = getFirestore();
    // Stop the client retrying RESOURCE_EXHAUSTED for ~17 s per call: a quota
    // error must come back at once so the breaker in quota.js can trip.
    // firebase-admin drops unknown settings, so merge it in before first use.
    try {
      _db.settings({ clientConfig: FIRESTORE_CLIENT_CONFIG });
    } catch (e) {
      console.warn("[firebase] could not apply Firestore retry config:", e.message);
    }
  }
  return _db;
}

// Initialize eagerly at import. requireAuth calls getAuth().verifyIdToken
// before any Firestore query, so lazy-only init left the default app
// undefined until some unrelated db() caller happened to run first — on a
// freshly deployed container with no traffic yet, EVERY authenticated
// request failed with app/no-app until then.
try {
  initAdmin();
} catch (e) {
  console.error("[firebase] admin init failed — auth will reject all tokens:", e.message);
}

export { Filter, FieldValue };
