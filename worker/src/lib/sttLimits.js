/**
 * The free allowances, and when the next request fits inside them. Pure.
 *
 * Checked at the providers' own pages on 2026-12-22:
 *  - Cloudflare Workers AI: 10,000 neurons a day, reset at 00:00 UTC, and
 *    46.63 neurons per audio minute for whisper-large-v3-turbo. On the free
 *    plan calls past that fail; on the $5 Workers Paid plan they are BILLED,
 *    which is why this counter exists and why the cap can't be raised past
 *    the free allowance.
 *    https://developers.cloudflare.com/workers-ai/platform/pricing/
 *  - Modal Starter plan: $30 of compute a month. An hour of Thai takes about
 *    $0.01 of it, so 10 hours a day leaves nearly all of it for rendering.
 *    https://modal.com/pricing
 *  - Groq free plan: 10 requests a minute, 100 a day, 30 min of audio an hour,
 *    2 h a day. Past that it answers 429.
 *    https://console.groq.com/docs/rate-limits
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

const CF_FREE_NEURONS_PER_DAY = 10_000;
const CF_NEURONS_PER_MINUTE = 46.63;

/** Neurons we allow ourselves per day: 95% of the free amount, never above it. */
function cloudflareDailySeconds() {
  const wanted = Number(process.env.STT_CLOUDFLARE_DAILY_NEURONS) || CF_FREE_NEURONS_PER_DAY * 0.95;
  return (Math.min(wanted, CF_FREE_NEURONS_PER_DAY) / CF_NEURONS_PER_MINUTE) * 60;
}

/** Limits per provider. `utcDay` resets at 00:00 UTC; the others roll. */
export function limitsFor(provider) {
  if (provider === "cloudflare") return [{ utcDay: true, seconds: cloudflareDailySeconds() }];
  if (provider === "thai") return [{ windowMs: DAY, seconds: 10 * 3600 }];
  if (provider === "groq") {
    return [
      { windowMs: MINUTE, requests: 9 },
      { windowMs: HOUR, seconds: 1750 },
      { windowMs: DAY, seconds: 7000, requests: 95 },
    ];
  }
  throw new Error(`No free limits known for speech provider "${provider}"`);
}

const startOfUtcDay = (now) => Math.floor(now / DAY) * DAY;
/** A few minutes past midnight UTC, so we never race the provider's own reset. */
export const nextUtcDay = (now) => startOfUtcDay(now) + DAY + 3 * MINUTE;

/**
 * When may a request of `seconds` go out? Returns `now` if it fits every
 * limit, otherwise the first moment it will. Pure, so it can be tested.
 */
export function earliestSlot(events, limits, seconds, now) {
  let at = now;
  for (const limit of limits) {
    const from = limit.utcDay ? startOfUtcDay(now) : now - limit.windowMs;
    const live = events.filter(([t]) => t >= from).sort((a, b) => a[0] - b[0]);
    let used = live.reduce((sum, [, s]) => sum + s, 0);
    let count = live.length;
    const fits = () =>
      (limit.seconds == null || used + seconds <= limit.seconds) &&
      (limit.requests == null || count + 1 <= limit.requests);
    if (fits()) continue;
    if (limit.utcDay) {
      at = Math.max(at, nextUtcDay(now));
      continue;
    }
    // Let the oldest requests roll out of the window until this one fits.
    let freeAt = now + limit.windowMs;
    for (const [t, s] of live) {
      used -= s;
      count -= 1;
      freeAt = t + limit.windowMs + 1000;
      if (fits()) break;
    }
    at = Math.max(at, freeAt);
  }
  return at;
}
