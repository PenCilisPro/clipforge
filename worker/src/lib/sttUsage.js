import { downloadBuffer, upload } from "./r2.js";
import { DAY, earliestSlot, limitsFor } from "./sttLimits.js";

/**
 * Keeps transcription inside each provider's free allowance (sttLimits.js).
 *
 * Every request is written down BEFORE it is sent, so a crash can only make us
 * count too much, never too little. The record lives in R2 because Redis is
 * wiped on every deploy and Firestore's own free quota is what keeps running
 * out. If the record can't be read, the job fails and retries: without it we
 * can't promise that a request is free.
 */

const KEY = "system/stt-usage.json";

let state = null;
let chain = Promise.resolve();

async function load() {
  try {
    const raw = JSON.parse((await downloadBuffer(KEY)).toString("utf8"));
    return { events: raw.events ?? {}, blocked: raw.blocked ?? {} };
  } catch (err) {
    if (err?.$metadata?.httpStatusCode === 404 || err?.name === "NoSuchKey" || err?.name === "NotFound") {
      return { events: {}, blocked: {} };
    }
    const failure = new Error(`Could not read the free-transcription counter: ${err.message}`);
    failure.userMessage = "Transcription couldn't start because our storage didn't answer. Please try again later.";
    throw failure;
  }
}

const save = () => upload(KEY, Buffer.from(JSON.stringify(state)), "application/json");

/** One change at a time: slices run in parallel but share this counter. */
function exclusive(fn) {
  const run = chain.then(fn);
  chain = run.catch(() => {});
  return run;
}

/** Re-read the stored counter. Call once at the start of each job. */
export function refreshUsage() {
  return exclusive(async () => {
    state = await load();
  });
}

function slotFor(provider, seconds, now) {
  const blockedUntil = Number(state.blocked[provider]) || 0;
  const slot = earliestSlot(state.events[provider] ?? [], limitsFor(provider), seconds, now);
  return Math.max(slot, blockedUntil);
}

/** When could a slice of `seconds` go to this provider? (`now` = right away) */
export function nextSlot(provider, seconds, now = Date.now()) {
  return exclusive(async () => {
    state ??= await load();
    return slotFor(provider, seconds, now);
  });
}

/** Book `seconds` of audio. Resolves to null when booked, else the time to wait for. */
export function reserve(provider, seconds, now = Date.now()) {
  return exclusive(async () => {
    // Read the stored counter every time: during a deploy the old and the new
    // worker run side by side for a moment.
    state = await load();
    const at = slotFor(provider, seconds, now);
    if (at > now) return at;
    const recent = (state.events[provider] ?? []).filter(([t]) => t >= now - DAY);
    state.events[provider] = [...recent, [now, Math.ceil(seconds)]];
    try {
      await save();
    } catch (err) {
      state = null; // unsaved booking: read the stored copy again next time
      throw err;
    }
    return null;
  });
}

/** The provider itself said "no more until X". Trust it over our own count. */
export function blockUntil(provider, at) {
  return exclusive(async () => {
    state = await load();
    state.blocked[provider] = at;
    try {
      await save();
    } catch (err) {
      state = null;
      throw err;
    }
  });
}

/** Test hook. */
export function _resetUsage() {
  state = null;
  chain = Promise.resolve();
}
