/**
 * Small per-user, in-process cache for hot read-only API responses.
 *
 * The dashboard asks for the same data from several places at once (the
 * project list from the page AND the notification bell, /api/me from the
 * layout, the page and settings), and the mobile app polls while a project
 * renders. Each of those used to be a fresh set of Firestore reads. Entries
 * live a few seconds, concurrent requests share one in-flight read, and any
 * non-GET request by the same user drops that user's entries (requireAuth
 * calls invalidateUser), so a user never sees their own change go missing.
 *
 * Per process: lost on restart, never shared between users.
 */

const MAX_ENTRIES = 5000;
const entries = new Map(); // `${userId}\u0000${key}` -> { at, ttl, value?, promise? }

const DETAIL_MAX_ENTRIES = 2000;
// projectId -> { userId, stamp, at, clips, jobs }
const projectDetails = new Map();

function k(userId, key) {
  return `${userId}\u0000${key}`;
}

/** Return the cached value for (user, key), or compute it with fn(). */
export async function cached(userId, key, ttlMs, fn) {
  const id = k(userId, key);
  const hit = entries.get(id);
  const now = Date.now();
  if (hit) {
    if (hit.promise) return hit.promise;
    if (now - hit.at < hit.ttl) return hit.value;
  }
  if (entries.size >= MAX_ENTRIES) entries.clear();
  const promise = (async () => fn())();
  entries.set(id, { at: now, ttl: ttlMs, promise });
  try {
    const value = await promise;
    // Only store if nobody invalidated the entry while we were reading.
    if (entries.get(id)?.promise === promise) {
      entries.set(id, { at: Date.now(), ttl: ttlMs, value });
    }
    return value;
  } catch (err) {
    if (entries.get(id)?.promise === promise) entries.delete(id);
    throw err;
  }
}

/** Drop everything cached for a user. */
export function invalidateUser(userId) {
  if (!userId) return;
  const prefix = `${userId}\u0000`;
  for (const id of entries.keys()) if (id.startsWith(prefix)) entries.delete(id);
  for (const [pid, d] of projectDetails) if (d.userId === userId) projectDetails.delete(pid);
}

/**
 * Cached clips + jobs of one project, valid while the project's change stamp
 * (updated_at + activity_at, bumped by the Firestore shim on every clip/job
 * write) is unchanged and the entry is younger than maxAgeMs.
 */
export function getProjectDetail(projectId, userId, stamp, maxAgeMs) {
  const d = projectDetails.get(projectId);
  if (!d || d.userId !== userId || d.stamp !== stamp) return null;
  if (Date.now() - d.at > maxAgeMs) return null;
  return d;
}

export function setProjectDetail(projectId, userId, stamp, clips, jobs) {
  if (projectDetails.size >= DETAIL_MAX_ENTRIES) projectDetails.clear();
  projectDetails.set(projectId, { userId, stamp, at: Date.now(), clips, jobs });
}

export function forgetProjectDetail(projectId) {
  projectDetails.delete(projectId);
}

/** Test hook. */
export function _resetResponseCache() {
  entries.clear();
  projectDetails.clear();
}
