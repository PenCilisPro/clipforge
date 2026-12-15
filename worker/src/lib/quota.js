/**
 * Firestore quota guard.
 *
 * When the Firebase project runs out of its daily quota, Firestore answers
 * every call with gRPC code 8 RESOURCE_EXHAUSTED. Two things made that far
 * worse than it needed to be:
 *
 *   1. The Firestore client retries RESOURCE_EXHAUSTED with exponential
 *      backoff by default (RunQuery, BatchGetDocuments, Commit, ...), so each
 *      API request sat for ~17 s before failing.
 *   2. Every request, poll and worker loop kept trying anyway.
 *
 * FIRESTORE_CLIENT_CONFIG removes RESOURCE_EXHAUSTED from the retry codes so
 * a quota error comes back at once. The breaker below then short-circuits
 * every Firestore call for a cool-down window, so the API answers 503 in
 * milliseconds instead of hanging, and nothing keeps hammering a project
 * that is out of quota. The cool-down doubles while the quota stays gone
 * (30 s → 5 min) and resets on the first successful call.
 *
 * Kept byte-identical in backend/src/lib and worker/src/lib.
 */

const RETRY_PARAMS = {
  default: {
    initial_retry_delay_millis: 100,
    retry_delay_multiplier: 1.3,
    max_retry_delay_millis: 5000,
    initial_rpc_timeout_millis: 20000,
    rpc_timeout_multiplier: 1,
    max_rpc_timeout_millis: 20000,
    total_timeout_millis: 30000,
  },
};

// Reads may retry a deadline or an unavailable backend; writes only retry
// UNAVAILABLE, as the stock config does. Neither retries RESOURCE_EXHAUSTED.
const READ_RETRY = "read_transient";
const WRITE_RETRY = "write_transient";
const method = (codes) => ({ retry_codes_name: codes, retry_params_name: "default", timeout_millis: 30000 });
const methods = {
  ...Object.fromEntries(
    ["GetDocument", "ListDocuments", "BatchGetDocuments", "RunQuery", "RunAggregationQuery",
      "PartitionQuery", "ListCollectionIds"].map((m) => [m, method(READ_RETRY)])
  ),
  ...Object.fromEntries(
    ["Commit", "BatchWrite", "UpdateDocument", "CreateDocument", "DeleteDocument",
      "BeginTransaction", "Rollback"].map((m) => [m, method(WRITE_RETRY)])
  ),
};

/** gax clientConfig override: retry only genuinely transient errors. */
export const FIRESTORE_CLIENT_CONFIG = {
  interfaces: {
    "google.firestore.v1.Firestore": {
      retry_codes: {
        [READ_RETRY]: ["DEADLINE_EXCEEDED", "UNAVAILABLE"],
        [WRITE_RETRY]: ["UNAVAILABLE"],
      },
      retry_params: RETRY_PARAMS,
      methods,
    },
  },
};

const MIN_COOLDOWN_MS = 30_000;
const MAX_COOLDOWN_MS = 5 * 60_000;

let openUntil = 0;
let cooldownMs = MIN_COOLDOWN_MS;

export class QuotaExhaustedError extends Error {
  constructor(retryAfterMs) {
    super("The database is over its usage limit right now. Please try again in a few minutes.");
    this.name = "QuotaExhaustedError";
    this.code = "RESOURCE_EXHAUSTED";
    this.status = 503;
    this.expose = true;
    this.retryAfterSec = Math.max(1, Math.ceil(retryAfterMs / 1000));
  }
}

export function isQuotaError(err) {
  if (!err) return false;
  if (err instanceof QuotaExhaustedError) return true;
  if (err.code === 8 || err.code === "RESOURCE_EXHAUSTED") return true;
  return /RESOURCE_EXHAUSTED|Quota exceeded/i.test(String(err.message ?? ""));
}

/** True while the breaker is open (Firestore is known to be out of quota). */
export function quotaBreakerOpen() {
  return Date.now() < openUntil;
}

/** Throw at once instead of calling Firestore while the breaker is open. */
export function assertFirestoreAvailable() {
  const left = openUntil - Date.now();
  if (left > 0) throw new QuotaExhaustedError(left);
}

/** Record the outcome of a Firestore call. Returns true for quota errors. */
export function noteFirestoreError(err) {
  if (!isQuotaError(err)) return false;
  if (!quotaBreakerOpen()) {
    openUntil = Date.now() + cooldownMs;
    console.error(
      `[quota] Firestore quota exhausted — pausing Firestore calls for ${Math.round(cooldownMs / 1000)}s`
    );
    cooldownMs = Math.min(cooldownMs * 2, MAX_COOLDOWN_MS);
  }
  return true;
}

export function noteFirestoreSuccess() {
  if (cooldownMs !== MIN_COOLDOWN_MS && !quotaBreakerOpen()) {
    console.log("[quota] Firestore is answering again");
    cooldownMs = MIN_COOLDOWN_MS;
  }
}

/** Run a Firestore operation behind the breaker. */
export async function guardFirestore(fn) {
  assertFirestoreAvailable();
  try {
    const out = await fn();
    noteFirestoreSuccess();
    return out;
  } catch (err) {
    if (noteFirestoreError(err)) {
      throw new QuotaExhaustedError(Math.max(0, openUntil - Date.now()));
    }
    throw err;
  }
}

/** Test hook. */
export function _resetQuotaBreaker() {
  openUntil = 0;
  cooldownMs = MIN_COOLDOWN_MS;
}
