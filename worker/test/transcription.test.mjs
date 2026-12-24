// Pure logic only, so this runs without installing anything:
//   node --test worker/test/
import assert from "node:assert/strict";
import { test } from "node:test";

import { BYTES_PER_SECOND, planSlices, quietestOffset } from "../src/lib/audioSlices.js";
import { joinWords, segmentsToWords } from "../src/lib/sttWords.js";
import { earliestSlot, limitsFor } from "../src/lib/sttLimits.js";
import { groupWordsIntoCues } from "../src/lib/srt.js";

const tone = (seconds, amplitude) => {
  const b = Buffer.alloc(Math.round(seconds * BYTES_PER_SECOND));
  for (let i = 0; i < b.length; i += 2) b.writeInt16LE(Math.round(Math.sin(i / 20) * amplitude), i);
  return b;
};

test("a cut lands in the pause, not in a word", () => {
  const audio = Buffer.concat([tone(8, 9000), tone(1, 0), tone(11, 9000)]);
  const at = quietestOffset(audio) / BYTES_PER_SECOND;
  assert.ok(at > 8 && at < 9, `cut at ${at}s`);
});

test("slices cover the whole recording once, and none is tiny", async () => {
  for (const seconds of [0.5, 119, 129.9, 131, 600, 3607.25]) {
    const total = Math.round(seconds * 16000) * 2;
    const read = async (offset, length) => Buffer.alloc(Math.min(length, total - offset), 7);
    const slices = await planSlices(read, total);
    assert.equal(slices[0].from, 0);
    assert.equal(slices.at(-1).to, total);
    slices.forEach((s, i) => {
      if (i) assert.equal(s.from, slices[i - 1].to);
      assert.equal(s.from % 2, 0);
      assert.ok(s.to - s.from <= 130 * BYTES_PER_SECOND);
      if (slices.length > 1) assert.ok(s.to - s.from >= 10 * BYTES_PER_SECOND);
    });
  }
});

test("words keep their timing, moved to where the slice starts", () => {
  const words = segmentsToWords(
    [{ text: " Hello, world.", start: 0, end: 2, words: [{ word: " Hello", start: 0.1, end: 0.6 }, { word: " world", start: 0.8, end: 1.4 }] }],
    { language: "en", offset: 120 }
  );
  assert.deepEqual(words, [
    { word: "Hello,", start: 120.1, end: 120.6 },
    { word: "world.", start: 120.8, end: 121.4 },
  ]);
});

test("a segment without word times still gets captions", () => {
  const words = segmentsToWords([{ text: "one three", start: 10, end: 18 }]);
  assert.equal(words.length, 2);
  assert.equal(words[0].start, 10);
  assert.equal(words[1].end, 18);
});

test("text invented over silence is dropped", () => {
  const quiet = { text: "Thanks for watching!", start: 0, end: 2, no_speech_prob: 0.9, avg_logprob: -1.5 };
  const loop = { text: "go go go go go", start: 0, end: 2, compression_ratio: 5 };
  assert.deepEqual(segmentsToWords([quiet, loop]), []);
});

test("Thai fragments become words, and join without spaces", () => {
  // Whisper times pieces of Thai text, often cut inside a word.
  const words = segmentsToWords(
    [{ text: "สวัสดีครับวันนี้", start: 0, end: 1.6, words: [
      { word: "สวั", start: 0, end: 0.3 }, { word: "สดี", start: 0.3, end: 0.6 },
      { word: "ครับวัน", start: 0.6, end: 1.2 }, { word: "นี้", start: 1.2, end: 1.6 },
    ] }],
    { language: "th" }
  );
  assert.deepEqual(words.slice(0, 2).map((w) => w.word), ["สวัสดี", "ครับ"]);
  assert.equal(words[0].start, 0);
  assert.equal(words[0].end, 0.6);
  assert.equal(words.at(-1).end, 1.6);
  assert.equal(joinWords(words.map((w) => w.word)), "สวัสดีครับวันนี้");
  assert.equal(joinWords(["ใช้", "iPhone", "ดี"]), "ใช้ iPhone ดี");
});

test("English inside Thai keeps its spaces, whole or in pieces", () => {
  const cut = (text, parts) =>
    segmentsToWords([{ text, start: 0, end: 4, words: parts.map((word, i) => ({ word, start: i, end: i + 1 })) }], { language: "th" }).map((w) => w.word);
  assert.deepEqual(cut(" ผม I love", ["ผม", "I", "love"]), ["ผม", "I", "love"]);
  assert.deepEqual(cut(" ผม founders", ["ผม", " foun", "ders"]), ["ผม", "founders"]);
  assert.equal(joinWords(["𠮷", "𠮷"]), "𠮷𠮷");
});

test("a pause starts a new caption", () => {
  const cues = groupWordsIntoCues([
    { word: "before", start: 0, end: 0.4 },
    { word: "after", start: 3.4, end: 3.8 },
    { word: "still", start: 3.9, end: 4.2 },
  ]);
  assert.deepEqual(cues.map((c) => c.text), ["before", "after still"]);
});

test("free limits: Cloudflare stops before the daily allowance and reopens after midnight UTC", () => {
  const limits = limitsFor("cloudflare");
  const noon = Date.UTC(2026, 11, 22, 12);
  // 10,000 free neurons at 46.63 a minute is 214 minutes; never book past it.
  const events = [];
  while (earliestSlot(events, limits, 120, noon) === noon) events.push([noon - 1000, 120]);
  const minutes = events.length * 2;
  assert.ok(minutes > 200 && minutes * 46.63 < 10_000, `${minutes} min`);
  assert.equal(earliestSlot(events, limits, 120, noon), Date.UTC(2026, 11, 23, 0, 3));
  const nextDay = Date.UTC(2026, 11, 23, 0, 4);
  assert.equal(earliestSlot(events, limits, 120, nextDay), nextDay);
});

test("free limits: the Cloudflare cap can be lowered but not raised past free", () => {
  process.env.STT_CLOUDFLARE_DAILY_NEURONS = "999999";
  assert.ok((limitsFor("cloudflare")[0].seconds / 60) * 46.63 <= 10_000.01);
  delete process.env.STT_CLOUDFLARE_DAILY_NEURONS;
});

test("free limits: Groq waits for the hour, then the day", () => {
  const limits = limitsFor("groq");
  const now = Date.UTC(2026, 11, 22, 12);
  const min = 60_000;
  const lastHour = Array.from({ length: 14 }, (_, i) => [now - 50 * min + i * min, 120]);
  // 28 min used 50 minutes ago: opens as those roll out of the hour.
  assert.equal(earliestSlot(lastHour, limits, 120, now), now + 10 * min + 1000);
  const allDay = Array.from({ length: 58 }, (_, i) => [now - 20 * 60 * min + i * 5 * min, 120]);
  assert.equal(earliestSlot(allDay, limits, 120, now), now + 4 * 60 * min + 1000);
});

test("Thai goes to the Thai model, also when the language had to be found out", async () => {
  const { registerHooks } = await import("node:module");
  const store = `const m = new Map();
    export const upload = async (k, v) => void m.set(k, v);
    export const downloadBuffer = async (k) => m.get(k) ?? Promise.reject(Object.assign(new Error("none"), { name: "NoSuchKey" }));`;
  const fakes = { "/r2.js": store, "/ffmpeg.js": "export const encodeSpeechMp3 = async (pcm) => pcm;" };
  const hooks = registerHooks({
    resolve(s, c, next) {
      const fake = Object.keys(fakes).find((name) => s.endsWith(name));
      return fake ? { url: `data:text/javascript,${encodeURIComponent(fakes[fake])}`, shortCircuit: true } : next(s, c);
    },
  });
  Object.assign(process.env, {
    MODAL_RENDER_URL: "https://x.modal.run/", MODAL_RENDER_SECRET: "s",
    CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_AI_API_TOKEN: "t", STT_RETRY_DELAYS_MS: "0",
  });
  const { transcribeSlice } = await import("../src/lib/stt.js");
  let modal = 200;
  let spoken = "th";
  let asked = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const isModal = String(url).includes("modal.run/transcribe");
    asked.push(isModal ? "modal" : "cloudflare");
    if (isModal) return Response.json({ segments: [{ text: "สวัสดี", start: 0, end: 1 }] }, { status: modal });
    return Response.json({ result: { segments: [{ text: "ซาวัดดี", start: 0, end: 1 }], transcription_info: { language: spoken } } });
  };
  const run = async (language) => {
    asked = [];
    const out = await transcribeSlice(Buffer.alloc(32000), 1, { language });
    return [asked.join(" "), out.provider, out.language, joinWords(out.words.map((w) => w.word))];
  };
  try {
    assert.deepEqual(await run("th"), ["modal", "thai", "th", "สวัสดี"]);
    assert.deepEqual(await run(null), ["cloudflare modal", "thai", "th", "สวัสดี"]);
    modal = 404; // the Modal app is an older one
    assert.deepEqual(await run("th"), ["modal cloudflare", "cloudflare", "th", "ซาวัดดี"]);
    assert.deepEqual(await run(null), ["cloudflare modal", "cloudflare", "th", "ซาวัดดี"]);
    spoken = "en";
    assert.equal((await run(null))[0], "cloudflare");
    assert.equal((await run("en"))[0], "cloudflare");
  } finally {
    globalThis.fetch = real;
    hooks.deregister();
  }
});
