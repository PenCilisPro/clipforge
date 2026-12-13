import { env } from "./env.js";

const CLIP_LENGTH_RULES = {
  "10-14": "Each clip must be 10-14 seconds long.",
  "15-30": "Each clip must be 15-30 seconds long.",
  "31-45": "Each clip must be 31-45 seconds long.",
  "60+": "Each clip must be at least 60 seconds long (60-90 seconds is ideal).",
  ai_optimized: "Each clip must be 15-60 seconds long.",
};

const SYSTEM_PROMPT = `You are a short-form video strategist. You receive the word-level transcript of a long-form video (podcast, webinar, or YouTube video) and must identify the segments most likely to go viral as vertical short-form clips (TikTok / Reels / Shorts).

STRICT RULES:
1. Respond with ONLY a JSON array. No markdown, no code fences, no commentary.
2. Each element must have exactly these keys:
   {"start": <seconds:number>, "end": <seconds:number>, "title": <string>, "hook": <string>, "virality_score": <0-100 number>, "reason": <string>, "hashtags": [<string>, ...]}
3. "start" and "end" are seconds within the video. CLIP_LENGTH_RULE and must not extend beyond the video duration.
4. "end" MUST fall right after a spoken sentence finishes (a word ending with ".", "!" or "?") — never mid-sentence or mid-word. If ending the sentence would exceed the requested length, move "start" later (trim from the front) rather than cutting the sentence short.
5. Choose moments that are self-contained: a complete thought, story, or insight with a strong hook in the first 3 seconds.
6. "title" is a punchy title (max 60 chars). "hook" is a first-line caption for posting (max 100 chars). "hashtags" has 3-5 lowercase items without spaces.
7. Score 90+ only for exceptional, highly shareable moments. Rank clips by virality_score, best first.
8. Return at most the number of clips requested. If the transcript is too short or bland, return fewer clips.`;

// Retry only transient provider failures: rate limits (429) and server
// errors (5xx). Config mistakes (401 invalid key, 400 bad model) and the
// per-call timeout abort immediately — retrying those burns minutes on a
// failure that would repeat identically. Delays are env-tunable for tests.
const RETRY_DELAYS_MS = String(process.env.ZAI_RETRY_DELAYS_MS ?? "2000,6000")
  .split(",")
  .map((n) => Number(n) || 0);

/**
 * One bounded chat completion against the z.ai OpenAI-compatible API.
 * Shared by viral-clip detection and B-roll planning.
 *
 * Two reliability rules the pipeline depends on:
 * 1. max_tokens is ALWAYS sent. GLM's unspecified default output cap is far
 *    below what the multi-candidate JSON responses need — the clip
 *    intelligence finder asks for 8-15 candidates per window and the judge
 *    returns a detailed scorecard per candidate; a response truncated at the
 *    default cap fails JSON parsing, which failed analysis on EVERY video
 *    and silently degraded the product to the evenly spaced placeholder
 *    clips (the 60/65/70/… virality scores).
 * 2. 429/5xx/network errors are retried with a short backoff — the free
 *    tier rate-limits bursts (the finder runs windows 3 at a time) and a
 *    single 429 used to sink the whole analysis into the fallback.
 */
// The model in use. Starts as ZAI_MODEL; switches once, for the life of the
// process, to ZAI_FALLBACK_MODEL if Z.ai says the model doesn't exist (a bad
// model name must not turn every video into placeholder clips).
let activeModel = env.zaiModel;
const MODEL_REJECTED_RE = /model|1211|not (found|exist)/i;

export async function chatComplete(systemPrompt, userPrompt, { timeoutMs = 120_000, temperature = 0.4, maxTokens } = {}) {
  if (!env.zaiApiKey) {
    throw new Error("ZAI_API_KEY is not configured");
  }
  const maxTokensOut = Math.max(256, Number(maxTokens ?? env.zaiMaxTokens) || 8192);

  let lastError = null;
  let switchedModel = false;
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    if (attempt > 0 && !switchedModel) {
      console.warn(
        `[z.ai] transient failure (attempt ${attempt}/${RETRY_DELAYS_MS.length}) — retrying in ` +
          `${RETRY_DELAYS_MS[attempt - 1]}ms: ${String(lastError?.message ?? lastError).slice(0, 200)}`
      );
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt - 1]));
    }
    try {
      const res = await fetch(`${env.zaiBaseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.zaiApiKey}`,
        },
        body: JSON.stringify({
          model: activeModel,
          temperature,
          max_tokens: maxTokensOut,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
        }),
        // Bound the call — a stalled provider must not wedge the pipeline.
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (res.ok) {
        const data = await res.json();
        return data?.choices?.[0]?.message?.content ?? "";
      }

      const bodyText = (await res.text()).slice(0, 400);
      lastError = new Error(`z.ai API failed (${res.status}, model ${activeModel}): ${bodyText}`);
      // Unknown model → switch to the fallback once and retry right away.
      switchedModel = false;
      if (
        (res.status === 400 || res.status === 404) &&
        MODEL_REJECTED_RE.test(bodyText) &&
        env.zaiFallbackModel &&
        activeModel !== env.zaiFallbackModel
      ) {
        console.error(
          `[z.ai] model "${activeModel}" was rejected (${res.status}: ${bodyText.slice(0, 160)}) — ` +
            `switching to fallback "${env.zaiFallbackModel}". Fix ZAI_MODEL to silence this.`
        );
        activeModel = env.zaiFallbackModel;
        switchedModel = true;
        attempt--;
        continue;
      }
      lastError.status = res.status;
      // 429 (rate limit) and 5xx (provider hiccup) fall through to a retry;
      // everything else is a config error that will repeat identically.
      if (res.status !== 429 && res.status < 500) throw lastError;
    } catch (err) {
      if (err?.name === "AbortError") {
        // The call ran out of its own time budget — not retried (three
        // 240 s timeouts would stall the analyze stage past its job
        // timeout). analyze.js's outer one-retry covers transient stalls.
        throw new Error(
          `z.ai request timed out after ${Math.round(timeoutMs / 1000)}s (model ${activeModel})`
        );
      }
      if (err?.status) throw err; // non-retryable HTTP error, rethrown as-is
      lastError = err; // network-level failure (DNS, reset, fetch failed) — retry
    }
  }
  throw lastError ?? new Error("z.ai request failed");
}

/** Parse a JSON array out of a model response, tolerating code fences. */
export function parseJsonArray(content) {
  const cleaned = content.replace(/```(?:json)?/gi, "").trim();
  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  if (start === -1 || end === -1) {
    throw new Error("response did not contain a JSON array");
  }
  const parsed = JSON.parse(cleaned.slice(start, end + 1));
  if (!Array.isArray(parsed)) throw new Error("response was not a JSON array");
  return parsed;
}

/**
 * Ask z.ai (Zhipu GLM, OpenAI-compatible API) for clip suggestions.
 * Returns a validated array of clip segments.
 */
export async function detectViralClips({
  transcriptJson,
  durationSeconds,
  maxClips,
  clipLengthPref = "ai_optimized",
}) {
  const lengthRule = CLIP_LENGTH_RULES[clipLengthPref] ?? CLIP_LENGTH_RULES.ai_optimized;
  const systemPrompt = SYSTEM_PROMPT.replace("CLIP_LENGTH_RULE", lengthRule);

  const words = transcriptJson?.words ?? [];
  const transcriptText = words
    .map((w) => `[${Number(w.start).toFixed(1)}s] ${w.word}`)
    .join(" ")
    .slice(0, 180_000); // stay comfortably under the context window

  const userPrompt = `Video duration: ${Math.round(durationSeconds)} seconds.
Find up to ${maxClips} clips — return the full ${maxClips} unless the video genuinely has fewer distinct moments.

Transcript with word timestamps:
${transcriptText}`;

  const content = await chatComplete(systemPrompt, userPrompt, { timeoutMs: 240_000 });
  return parseClipJson(content, durationSeconds, maxClips, clipLengthPref, words);
}

function prefBounds(clipLengthPref) {
  switch (clipLengthPref) {
    case "10-14": return { min: 8, max: 16 };
    case "15-30": return { min: 13, max: 32 };
    case "31-45": return { min: 28, max: 47 };
    case "60+": return { min: 55, max: 120 };
    default: return { min: 8, max: 62 };
  }
}

const SENTENCE_END_RE = /[.!?…]["')\]»]*$/;

export { snapToBounds };

/**
 * Snap a suggested clip onto the word-level transcript so it ends on a
 * completed word — and, within a few seconds' grace, on a completed sentence:
 * - `end` never cuts a word. If the sentence runs a little past the suggested
 *   end, `end` stretches to the sentence's last word.
 * - Stretching may push the clip past the requested max length; the FRONT is
 *   then clipped shorter (start moves later) so the ending always survives —
 *   an unfinished sentence is worse than a trimmed intro.
 * - `start` snaps back to the beginning of the word it lands in, so the first
 *   word isn't cut mid-word either.
 */
function snapToBounds(clip, words, { min, max }) {
  if (!Array.isArray(words) || words.length === 0) return clip;

  const GRACE = 5; // seconds `end` may hunt forward for a sentence end

  // Last word that starts inside the clip window.
  let lastIdx = -1;
  for (let i = 0; i < words.length; i++) {
    if (Number(words[i].start) < clip.end) lastIdx = i;
    else break;
  }
  if (lastIdx === -1) return clip;

  // 1. Never end mid-word.
  let end = Math.max(clip.end, Number(words[lastIdx].end));

  // 2. If the suggested end lands mid-sentence, stretch to the next
  //    sentence-ending word within the grace window.
  if (!SENTENCE_END_RE.test(String(words[lastIdx].word))) {
    let stretched = false;
    for (let i = lastIdx + 1; i < words.length; i++) {
      const w = words[i];
      if (Number(w.start) > clip.end + GRACE) break;
      if (Number(w.end) - clip.start > max + GRACE) break;
      if (SENTENCE_END_RE.test(String(w.word))) {
        end = Math.max(end, Number(w.end));
        stretched = true;
        break;
      }
    }
    // No sentence finishes just ahead? Fall back to ending on the last
    // completed sentence BEFORE the suggested end — a slightly shorter clip
    // still beats one that cuts a sentence in half.
    if (!stretched) {
      for (let i = lastIdx; i >= 0; i--) {
        const w = words[i];
        if (!SENTENCE_END_RE.test(String(w.word))) continue;
        if (Number(w.end) - clip.start < min) break; // earlier ones are shorter
        end = Number(w.end);
        break;
      }
    }
  }

  // 3. Over the requested length now? Shorten from the front.
  let start = clip.start;
  if (end - start > max) start = end - max;

  // 4. Don't cut the first word in half: pull the start back to the start of
  //    the word containing it (or skip that word when pulling would overgrow
  //    the clip again).
  for (let i = 0; i < words.length; i++) {
    const wStart = Number(words[i].start);
    const wEnd = Number(words[i].end);
    if (wStart <= start && start < wEnd) {
      if (end - Math.max(0, wStart) <= max + 1.5) start = Math.max(0, wStart);
      else start = wEnd;
      break;
    }
    if (wStart > start) break;
  }

  // 5. Length sanity: keep at least `min` seconds of content.
  start = Math.max(0, start);
  if (end - start < min) end = start + min;

  return { ...clip, start, end };
}

function parseClipJson(content, durationSeconds, maxClips, clipLengthPref, words = []) {
  let parsed;
  try {
    parsed = parseJsonArray(content);
  } catch {
    throw new Error("z.ai returned malformed JSON");
  }

  const { min, max } = prefBounds(clipLengthPref);

  const clips = parsed
    .map((c) => ({
      start: Math.max(0, Number(c.start ?? 0)),
      end: Number(c.end ?? 0),
      title: String(c.title ?? "Untitled clip").slice(0, 80),
      hook: String(c.hook ?? "").slice(0, 160),
      virality_score: Math.min(100, Math.max(0, Number(c.virality_score ?? 50))),
      reason: String(c.reason ?? "").slice(0, 500),
      hashtags: Array.isArray(c.hashtags)
        ? c.hashtags.slice(0, 5).map((t) => String(t).replace(/^#/, "").trim()).filter(Boolean)
        : [],
    }))
    .filter((c) => c.end > c.start)
    // Respect the requested clip length (with a little tolerance), nudging
    // near-misses into range instead of discarding them.
    .map((c) => {
      const dur = c.end - c.start;
      if (dur > max) c.end = c.start + max;
      else if (dur < min) {
        const extended = c.start + min;
        if (!durationSeconds || extended <= durationSeconds) c.end = extended;
      }
      return c;
    })
    // Land the boundaries on real words / finished sentences.
    .map((c) => snapToBounds(c, words, { min, max }))
    .filter((c) => c.end - c.start >= Math.min(min, 8))
    .map((c) => ({
      ...c,
      end: Math.min(c.end, durationSeconds || c.end),
      start: Math.min(c.start, Math.max(0, (durationSeconds || c.end) - 8)),
    }))
    .slice(0, maxClips);

  if (clips.length === 0) {
    throw new Error("z.ai returned no usable clips");
  }
  return clips;
}
