import { env } from "./env.js";
import { encodeSpeechMp3 } from "./ffmpeg.js";
import { nextUtcDay } from "./sttLimits.js";
import { blockUntil, nextSlot, refreshUsage, reserve } from "./sttUsage.js";
import { LOOP_RATIO_UNSPACED, segmentsToWords } from "./sttWords.js";

/**
 * Speech to text on free allowances only.
 *
 * Thai goes to a model made for Thai, on our own Modal app (modal/thai_stt.py):
 * it gets about half as many words wrong as Whisper. Everything else, and Thai
 * when that isn't there, goes to Whisper large v3 on Cloudflare Workers AI or
 * Groq's free plan. All of them give word timings. When every allowance is used
 * up, transcribeSlice throws FreeLimitError with the time the next one opens;
 * the worker parks the job until then. Nothing here can fall back to a paid
 * service.
 */

/** Every free allowance is used up until `retryAt` (ms). */
export class FreeLimitError extends Error {
  constructor(retryAt) {
    super(`Free transcription is used up until ${new Date(retryAt).toISOString()}`);
    this.name = "FreeLimitError";
    this.retryAt = retryAt;
  }
}

class LimitReached extends Error {
  constructor(message, retryAt) {
    super(message);
    this.retryAt = retryAt;
  }
}

function httpError(provider, status, body) {
  const err = new Error(`${provider} transcription failed (${status}): ${String(body).slice(0, 300)}`);
  err.status = status;
  // Busy, timed out or broken on their side: worth another go. The rest
  // (bad key, bad request) would fail the same way every time.
  err.transient = status === 408 || status === 429 || status >= 500;
  return err;
}

const REQUEST_TIMEOUT_MS = Number(process.env.STT_TIMEOUT_MS) || 180_000;
const RETRY_DELAYS_MS = String(process.env.STT_RETRY_DELAYS_MS ?? "2000,8000").split(",").map(Number);
/** Waits up to this long are slept through; longer ones park the job. */
const SHORT_WAIT_MS = 90_000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Groq answers with English language names; everything else here uses codes. */
const LANGUAGE_CODES = {
  english: "en", thai: "th", chinese: "zh", japanese: "ja", korean: "ko", lao: "lo", khmer: "km",
  myanmar: "my", vietnamese: "vi", indonesian: "id", malay: "ms", tagalog: "tl", hindi: "hi",
  spanish: "es", portuguese: "pt", french: "fr", german: "de", italian: "it", dutch: "nl",
  russian: "ru", ukrainian: "uk", polish: "pl", turkish: "tr", arabic: "ar", hebrew: "he",
  swedish: "sv", danish: "da", norwegian: "no", finnish: "fi", greek: "el", czech: "cs",
  romanian: "ro", hungarian: "hu",
};
function languageCode(raw) {
  const s = String(raw ?? "").trim().toLowerCase();
  return /^[a-z]{2,3}$/.test(s) ? s : LANGUAGE_CODES[s] ?? null;
}

/** Languages written without spaces, see LOOP_RATIO_UNSPACED. */
const UNSPACED_LANGUAGES = new Set(["th", "lo", "km", "my", "ja", "zh"]);

const PROVIDERS = {
  thai: {
    ready: () => Boolean(env.modalRenderUrl && env.modalRenderSecret),
    raw: true, // takes the PCM itself: nothing to encode, nothing lost
    async call(pcm) {
      const res = await fetch(`${env.modalRenderUrl.trim().replace(/\/+$/, "")}/transcribe`, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream", "X-Render-Secret": env.modalRenderSecret },
        body: pcm,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const body = await res.text();
      // 404: the Modal app was deployed before it could transcribe.
      if (!res.ok) throw httpError("Modal", res.status, body);
      return { segments: JSON.parse(body).segments ?? [], language: "th" };
    },
  },

  cloudflare: {
    ready: () => Boolean(env.cloudflareAccountId && env.cloudflareAiToken),
    async call(mp3, language) {
      const res = await fetch(
        `${env.cloudflareApiBase}/accounts/${env.cloudflareAccountId}/ai/run/@cf/openai/whisper-large-v3-turbo`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${env.cloudflareAiToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            audio: mp3.toString("base64"),
            task: "transcribe",
            vad_filter: true,
            // Carrying text over makes Whisper repeat itself after silence.
            condition_on_previous_text: false,
            ...(language ? { language } : {}),
            // Otherwise correct speech is taken for a loop and guessed again.
            ...(UNSPACED_LANGUAGES.has(language) ? { compression_ratio_threshold: LOOP_RATIO_UNSPACED } : {}),
          }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        }
      );
      const body = await res.text();
      if (!res.ok) {
        // 3036: the day's free neurons are gone.
        if (res.status === 429 && (/"code"\s*:\s*3036/.test(body) || /daily free allocation/i.test(body))) {
          throw new LimitReached("Cloudflare's free daily allowance is used up", nextUtcDay(Date.now()));
        }
        throw httpError("Cloudflare", res.status, body);
      }
      const { result } = JSON.parse(body);
      const segments = result?.segments ?? [];
      if (!segments.length && result?.text?.trim()) {
        const words = (result.words ?? []).length ? result.words : undefined;
        segments.push({ text: result.text, start: 0, end: Number(result.transcription_info?.duration) || 0, words });
      }
      return { segments, language: languageCode(result?.transcription_info?.language) };
    },
  },

  groq: {
    ready: () => Boolean(env.groqApiKey),
    async call(mp3, language) {
      const form = new FormData();
      form.append("file", new Blob([mp3], { type: "audio/mpeg" }), "slice.mp3");
      // Same free limits for both models.
      form.append("model", UNSPACED_LANGUAGES.has(language) ? "whisper-large-v3" : "whisper-large-v3-turbo");
      form.append("response_format", "verbose_json");
      form.append("timestamp_granularities[]", "word");
      form.append("timestamp_granularities[]", "segment");
      form.append("temperature", "0");
      if (language) form.append("language", language);
      const res = await fetch(`${env.groqApiBase}/audio/transcriptions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${env.groqApiKey}` },
        body: form,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const body = await res.text();
      if (!res.ok) {
        const waitMs = Number(res.headers.get("retry-after")) * 1000;
        if (res.status === 429 && waitMs > 0) {
          throw new LimitReached("Groq's free limit is reached", Date.now() + waitMs + 1000);
        }
        throw httpError("Groq", res.status, body);
      }
      const data = JSON.parse(body);
      const words = data.words ?? [];
      // Groq lists words beside the segments, not inside them.
      const segments = (data.segments ?? []).map((seg, i, all) => {
        const from = i === 0 ? -Infinity : seg.start;
        const to = i === all.length - 1 ? Infinity : all[i + 1].start;
        return { ...seg, words: words.filter((w) => w.start >= from && w.start < to) };
      });
      if (!segments.length && data.text?.trim()) {
        segments.push({ text: data.text, start: 0, end: Number(data.duration) || 0, words });
      }
      return { segments, language: languageCode(data.language) };
    },
  },
};

/**
 * Configured providers, in the order they are used. OpenAI's turbo model, the
 * only one Cloudflare has, lost accuracy on Thai, so where the Thai model isn't
 * set up Groq's full model goes first, if there is a key for it.
 */
export function sttProviders(language = null) {
  const names = UNSPACED_LANGUAGES.has(language) ? ["groq", "cloudflare"] : ["cloudflare", "groq"];
  if (language === "th") names.unshift("thai");
  const wanted = env.sttProvider && env.sttProvider !== "auto" ? [env.sttProvider] : names;
  return wanted.filter((name) => PROVIDERS[name]?.ready());
}

/**
 * Call before touching the video. Throws when nothing is set up, and
 * FreeLimitError when no allowance has room for even one slice right now.
 */
export async function assertSttAvailable(sliceSeconds, language = null) {
  const names = sttProviders(language);
  if (names.length === 0) {
    const err = new Error(
      "Transcription isn't set up on the server: CLOUDFLARE_AI_API_TOKEN (or GROQ_API_KEY) is missing."
    );
    err.unrecoverable = true;
    err.userMessage = "Transcription isn't set up on our side yet, so this video wasn't processed.";
    throw err;
  }
  await refreshUsage();
  const now = Date.now();
  const slots = await Promise.all(names.map((name) => nextSlot(name, sliceSeconds, now)));
  const soonest = Math.min(...slots);
  if (soonest - now > SHORT_WAIT_MS) throw new FreeLimitError(soonest);
}

/** Book the audio, sleeping through short waits. Null = booked, else when to come back. */
async function book(name, seconds) {
  for (;;) {
    const at = await reserve(name, seconds);
    if (at == null) return null;
    if (at - Date.now() > SHORT_WAIT_MS) return at;
    await sleep(Math.max(250, at - Date.now()));
  }
}

/**
 * Transcribe one slice of raw 16 kHz mono PCM.
 * @returns {{ words: {word,start,end}[], language: string|null, provider: string }}
 */
export async function transcribeSlice(pcm, seconds, { offset = 0, language = null } = {}) {
  const heard = await runSlice(sttProviders(language), pcm, seconds, { offset, language });
  if (language || heard.language !== "th" || sttProviders("th")[0] !== "thai") return heard;
  // Whisper found out that it's Thai; now let the Thai model write it down.
  return runSlice(["thai"], pcm, seconds, { offset, language: "th" }).catch((err) => {
    console.warn(`[stt] keeping Whisper's Thai for this part: ${err.message}`);
    return heard;
  });
}

async function runSlice(providers, pcm, seconds, { offset, language }) {
  let mp3 = null;
  const waits = [];
  let lastError = null;

  for (const name of providers) {
    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
      if (attempt > 0) await sleep(RETRY_DELAYS_MS[attempt - 1]);
      const wait = await book(name, seconds);
      if (wait != null) {
        waits.push(wait);
        break;
      }
      try {
        const { raw, call } = PROVIDERS[name];
        const out = await call(raw ? pcm : (mp3 ??= await encodeSpeechMp3(pcm)), language);
        const spoken = language ?? out.language;
        return {
          words: segmentsToWords(out.segments, { language: spoken, offset, maxEnd: seconds }),
          language: spoken,
          provider: name,
        };
      } catch (err) {
        if (err instanceof LimitReached) {
          await blockUntil(name, err.retryAt);
          console.warn(`[stt] ${err.message} until ${new Date(err.retryAt).toISOString()}`);
          const short = err.retryAt - Date.now() <= SHORT_WAIT_MS;
          if (short && attempt < RETRY_DELAYS_MS.length) continue; // book() sleeps it off
          waits.push(err.retryAt);
          break;
        }
        lastError = err;
        // fetch() failures and timeouts carry no status; they are transient too.
        const transient = err.transient ?? err.status == null;
        console.warn(`[stt] ${name} attempt ${attempt + 1} failed: ${err.message}`);
        if (!transient) break;
      }
    }
  }

  if (waits.length) throw new FreeLimitError(Math.min(...waits));
  const failure = lastError ?? new Error("Transcription failed");
  failure.userMessage = "The transcription service didn't work for this video. Please try again later.";
  throw failure;
}
