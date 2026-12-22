import { db } from "./firebase.js";
import { guardFirestore } from "./quota.js";

/**
 * Credits: one per started minute of video, charged once per project and
 * returned if the project ends with nothing to show.
 *
 * The amount taken is written on the project in the same transaction that
 * takes it. That makes charging safe to repeat (a restart puts the job back in
 * the queue as if it were new, which used to charge a second time) and tells a
 * refund exactly what to give back: someone with 5 credits left who submits a
 * 60-minute video pays 5, so 5 is what returns.
 */

const REFILL_INTERVAL_MS = 30 * 24 * 60 * 60 * 1000;
const nowIso = () => new Date().toISOString();

/** Take the credits for `seconds` of video. Returns what the project has paid. */
export function chargeProject(projectId, userId, seconds) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return guardFirestore(() =>
    db().runTransaction(async (tx) => {
      const projectRef = db().collection("projects").doc(projectId);
      const profileRef = db().collection("profiles").doc(userId);
      const [projectSnap, profileSnap] = await tx.getAll(projectRef, profileRef);
      if (!projectSnap.exists) throw new Error(`Project ${projectId} not found`);
      const paid = projectSnap.data().credits_charged;
      if (paid != null) return Number(paid);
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

      const charged = Math.min(balance, minutes);
      tx.update(profileRef, { ...update, credits_remaining: balance - charged });
      tx.update(projectRef, { credits_charged: charged, updated_at: nowIso() });
      console.log(`[credits] project ${projectId}: -${charged} (${minutes} min), ${balance - charged} left`);
      return charged;
    })
  );
}

/**
 * Give back whatever this project paid. Safe to call again: the second call
 * moves nothing and returns the same amount.
 */
export function refundProject(projectId) {
  return guardFirestore(() =>
    db().runTransaction(async (tx) => {
      const projectRef = db().collection("projects").doc(projectId);
      const snap = await tx.get(projectRef);
      if (!snap.exists) return 0; // deleted meanwhile
      const project = snap.data();
      const paid = Number(project.credits_charged) || 0;
      if (paid <= 0) return 0;
      if (project.credits_refunded_at) return paid;

      const profileRef = db().collection("profiles").doc(project.user_id);
      const profile = await tx.get(profileRef);
      if (!profile.exists) return 0;
      const balance = Number(profile.data().credits_remaining) || 0;
      tx.update(profileRef, { credits_remaining: balance + paid, updated_at: nowIso() });
      tx.update(projectRef, { credits_refunded_at: nowIso(), updated_at: nowIso() });
      console.log(`[credits] project ${projectId}: +${paid} returned`);
      return paid;
    })
  );
}
