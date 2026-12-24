/**
 * Counts Firestore document reads made by this process, per collection, and
 * logs a one-line summary every 10 minutes:
 *
 *   [reads] last 10 min: jobs 120, clips 40, projects 12 · total 172 (since start 3,410)
 *
 * Firestore bills one read per document returned, at least one per query
 * (an empty result still costs one), and one per 1,000 matches of a count()
 * aggregation. That is what note() records, so the numbers here track the
 * quota this process uses. Reads made straight from browsers or apps with the
 * client SDK never pass through here; comparing this total with the Firebase
 * console's usage graph shows how much of the daily quota they take.
 *
 * Set FIRESTORE_READ_LOG_MS=0 to turn the summary off.
 */
const INTERVAL_MS = Number(process.env.FIRESTORE_READ_LOG_MS ?? 600_000);

let window = new Map();
let total = 0;
let timer = null;

function start() {
  if (timer || !(INTERVAL_MS > 0)) return;
  timer = setInterval(flush, INTERVAL_MS);
  timer.unref?.();
}

/** Record `docs` billed reads against `collection`. */
export function noteReads(collection, docs) {
  const n = Math.max(1, Number(docs) || 0);
  window.set(collection, (window.get(collection) ?? 0) + n);
  total += n;
  start();
}

/** Record a count() aggregation that matched `matches` documents. */
export function noteCount(collection, matches) {
  noteReads(collection, Math.ceil((Number(matches) || 0) / 1000));
}

export function readStats() {
  return { window: Object.fromEntries(window), total };
}

export function flush() {
  if (!window.size) return;
  const parts = [...window.entries()].sort((a, b) => b[1] - a[1]);
  const sum = parts.reduce((s, [, n]) => s + n, 0);
  const span = INTERVAL_MS % 60_000 === 0 ? `${INTERVAL_MS / 60_000} min` : `${Math.round(INTERVAL_MS / 1000)} s`;
  console.log(
    `[reads] last ${span}: ${parts.map(([c, n]) => `${c} ${n}`).join(", ")} · total ${sum} (since start ${total.toLocaleString("en-US")})`
  );
  window = new Map();
}
