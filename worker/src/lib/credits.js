import { db } from "./firebase.js";
import { guardFirestore } from "./quota.js";
import * as data from "./supabase.js";

/**
 * Credits: one per started minute of video, charged once per project and
 * returned if the project ends with nothing to show.
 *
 * The amount taken is kept in credit_charges/{projectId}, written in the same
 * transaction that takes it. That makes charging safe to repeat (a restart
 * puts the job back in the queue as if it were new, which used to charge a
 * second time) and tells a refund exactly what to give back: someone with 5
 * credits left who submits a 60-minute video pays 5, so 5 is what returns.
 *
 * It is not a field on the project because signed-in users may edit their own
 * project documents, and a refund must not trust a number they can change.
 * firestore.rules denies every collection it doesn't name, this one included.
 *
 * On Postgres the same two steps are SQL functions
 * (supabase/migrations/0027_credit_charges.sql).
 */

// A namespace import, so this also works where supabase.js has no such export.
const onPostgres = () => data.usingPostgres === true;

async function callFunction(name, args) {
  const { data: credits, error } = await data.supabaseAdmin.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return Number(credits) || 0;
}

const REFILL_INTERVAL_MS = 30 * 24 * 60 * 60 * 1000;
const nowIso = () => new Date().toISOString();

/** Take the credits for `seconds` of video. Returns what the project has paid. */
export async function chargeProject(projectId, userId, seconds) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  if (onPostgres()) {
    return callFunction("charge_project", { p_project_id: projectId, p_user_id: userId, p_minutes: minutes });
  }
  return guardFirestore(() =>
    db().runTransaction(async (tx) => {
      const chargeRef = db().collection("credit_charges").doc(projectId);
      const profileRef = db().collection("profiles").doc(userId);
      const [chargeSnap, profileSnap] = await tx.getAll(chargeRef, profileRef);
      const charge = chargeSnap.exists ? chargeSnap.data() : null;
      // Already paid. After a refund the slate is clean: running again costs again.
      if (charge && !charge.refunded_at) return Number(charge.credits) || 0;
      if (!profileSnap.exists) return 0;

      const profile = profileSnap.data();
      let balance = Number(profile.credits_remaining) || 0;
      const update = { updated_at: nowIso() };
      // Monthly top-up when due (the backend does the same on its side).
      const refreshedAt = profile.credits_refreshed_at ? new Date(profile.credits_refreshed_at).getTime() : 0;
      if (!refreshedAt || Date.now() - refreshedAt >= REFILL_INTERVAL_MS) {
        const plans = await tx.get(
          db().collection("pricing_plans").where("plan_key", "==", profile.plan ?? "free").limit(1)
        );
        balance = Number(plans.docs[0]?.data().credits_per_month) || 0;
        update.credits_refreshed_at = nowIso();
      }

      const credits = Math.min(balance, minutes);
      tx.update(profileRef, { ...update, credits_remaining: balance - credits });
      tx.set(chargeRef, { project_id: projectId, user_id: userId, credits, charged_at: nowIso(), refunded_at: null });
      console.log(`[credits] project ${projectId}: -${credits} (${minutes} min), ${balance - credits} left`);
      return credits;
    })
  );
}

/**
 * Give back whatever this project paid, unless a monthly refill has reset the
 * balance since. Safe to call again: the second call moves nothing and returns
 * the same amount.
 */
export async function refundProject(projectId) {
  if (onPostgres()) return callFunction("refund_project", { p_project_id: projectId });
  return guardFirestore(() =>
    db().runTransaction(async (tx) => {
      const chargeRef = db().collection("credit_charges").doc(projectId);
      const snap = await tx.get(chargeRef);
      if (!snap.exists) return 0;
      const charge = snap.data();
      const credits = Number(charge.credits) || 0;
      if (credits <= 0) return 0;

      const profileRef = db().collection("profiles").doc(charge.user_id);
      const profile = await tx.get(profileRef);
      if (!profile.exists) return 0;
      // A monthly refill since the charge has already made up for it.
      const refilled = Date.parse(profile.data().credits_refreshed_at) > Date.parse(charge.charged_at);
      if (charge.refunded_at) return refilled ? 0 : credits;
      if (refilled) {
        tx.update(chargeRef, { refunded_at: nowIso() });
        return 0;
      }
      const balance = Number(profile.data().credits_remaining) || 0;
      tx.update(profileRef, { credits_remaining: balance + credits, updated_at: nowIso() });
      tx.update(chargeRef, { refunded_at: nowIso() });
      console.log(`[credits] project ${projectId}: +${credits} returned`);
      return credits;
    })
  );
}

/**
 * A clip was delivered, so nothing is owed back any more. Without this, someone
 * could download the clip, make an edit that fails to render, and be refunded.
 * `credits` on the record is what a refund would return, so it drops to 0; the
 * record itself stays, and keeps the project from being charged again.
 */
export async function settleProject(projectId) {
  const { error } = await data.supabaseAdmin
    .from("credit_charges")
    .update({ credits: 0 })
    .eq("project_id", projectId);
  // Tried again each time a clip of the project finishes.
  if (error) console.error(`[credits] could not settle project ${projectId}: ${error.message}`);
}
