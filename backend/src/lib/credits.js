import { db } from "./firebase.js";
import { guardFirestore } from "./quota.js";
import * as data from "./supabase.js";

const { supabaseAdmin } = data;
const DAY_MS = 24 * 60 * 60 * 1000;
const REFILL_INTERVAL_MS = 30 * DAY_MS;

// A namespace import, so this also works where supabase.js has no such export.
export const onPostgres = () => data.usingPostgres === true;

const ms = (v) => (v ? new Date(v).getTime() : 0);
const num = (v) => Number(v) || 0;

/**
 * Bought credits outlive the monthly refill, which resets everything else.
 *
 * credits_remaining stays the one balance everything spends from.
 * credits_purchased says how many of those were bought. Monthly credits are
 * spent first, so at a refill min(credits_purchased, credits_remaining) is
 * what is left of them, and that is carried over.
 *
 * credits_purchased_refill is the credits_refreshed_at that this count belongs
 * to. When the two differ, someone else refilled (the worker, or an admin
 * approving an upgrade) and replaced the balance without knowing about bought
 * credits, so they are put back.
 *
 * settle_credits() in 0029_credit_purchases.sql is the same on Postgres.
 */
export function refillDue(profile, now, beforeVideo = false) {
  // The worker charges for a video later, and refills by itself if it is due by
  // then. For buyers do it a day early, so that the worker finds it done.
  const early = beforeVideo && num(profile.credits_purchased) > 0 ? DAY_MS : 0;
  return now - ms(profile.credits_refreshed_at) >= REFILL_INTERVAL_MS - early;
}

const refilledElsewhere = (p) =>
  num(p.credits_purchased) > 0 && ms(p.credits_refreshed_at) !== ms(p.credits_purchased_refill);

/** The profile's credit fields as they should be now. */
export function settleCredits(profile, planCredits, now, beforeVideo = false) {
  let balance = num(profile.credits_remaining);
  let refreshedAt = profile.credits_refreshed_at ?? null;
  if (refilledElsewhere(profile)) balance += num(profile.credits_purchased);
  const purchased = Math.min(num(profile.credits_purchased), balance);
  if (refillDue(profile, now, beforeVideo)) {
    balance = num(planCredits) + purchased;
    refreshedAt = new Date(now).toISOString();
  }
  return {
    credits_remaining: balance,
    credits_refreshed_at: refreshedAt,
    credits_purchased: purchased,
    credits_purchased_refill: refreshedAt,
  };
}

/** Inside a Firestore transaction: read a profile with its credits settled. */
export async function readSettledProfile(tx, userId, now, beforeVideo = false) {
  const ref = db().collection("profiles").doc(userId);
  const snap = await tx.get(ref);
  if (!snap.exists) return null;
  const profile = snap.data();
  let planCredits = 0;
  if (refillDue(profile, now, beforeVideo)) {
    const plans = await tx.get(
      db().collection("pricing_plans").where("plan_key", "==", profile.plan ?? "free").limit(1)
    );
    planCredits = num(plans.docs[0]?.data().credits_per_month);
  }
  return { ref, credits: settleCredits(profile, planCredits, now, beforeVideo) };
}

/**
 * Top a user's credits back up to their plan's monthly allotment when the
 * 30-day window since their last refresh has elapsed, keeping what they
 * bought. No-op otherwise. Called before credits are displayed or spent.
 */
export async function ensureMonthlyCredits(userId, { beforeVideo = false } = {}) {
  const { data: profile } = await supabaseAdmin.from("profiles").select("*").eq("id", userId).single();
  if (!profile) return null;
  const now = Date.now();
  if (!refillDue(profile, now, beforeVideo) && !refilledElsewhere(profile)) {
    return num(profile.credits_remaining);
  }

  if (!onPostgres()) {
    // A transaction, so a payment that lands at the same moment isn't lost.
    return guardFirestore(() =>
      db().runTransaction(async (tx) => {
        const settled = await readSettledProfile(tx, userId, now, beforeVideo);
        if (!settled) return null;
        tx.update(settled.ref, { ...settled.credits, updated_at: new Date(now).toISOString() });
        return settled.credits.credits_remaining;
      })
    );
  }

  if (num(profile.credits_purchased) > 0) {
    const { data: balance, error } = await supabaseAdmin.rpc("settle_credits", {
      p_user_id: userId,
      p_before_video: beforeVideo,
    });
    if (error) throw new Error(`settle_credits: ${error.message}`);
    return num(balance);
  }
  // Nothing bought. The last filter makes this lose to anything that refilled
  // since the read above, a first purchase included.
  const credits = await planCreditsPerMonth(profile.plan ?? "free");
  const seen = profile.credits_refreshed_at;
  const refill = supabaseAdmin
    .from("profiles")
    .update({ credits_remaining: credits, credits_refreshed_at: new Date(now).toISOString() })
    .eq("id", userId);
  const { error } = await (seen ? refill.eq("credits_refreshed_at", seen) : refill.is("credits_refreshed_at", null));
  if (error) throw new Error(`monthly refill: ${error.message}`);
  return credits;
}

/** The monthly allotment of a plan (fallback 0 for unknown plans). */
export async function planCreditsPerMonth(planKey) {
  const { data: plan } = await supabaseAdmin
    .from("pricing_plans")
    .select("credits_per_month")
    .eq("plan_key", planKey)
    .single();
  return plan?.credits_per_month ?? 0;
}
