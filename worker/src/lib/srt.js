/**
 * Transcript helpers — convert word-level Speech-to-Text output into
 * SRT captions and render-provider-friendly caption data.
 */

import { NO_SPACES_RE, joinWords, splitWords, visibleLength } from "./captionText.js";

/** Silence between two words that starts a new caption (seconds). */
const CAPTION_PAUSE = 0.6;

function formatSrtTime(seconds) {
  // Whole milliseconds first: rounding them last can print ",1000", a line that
  // parseSrt then drops.
  const all = Math.round(Math.max(0, seconds) * 1000);
  const total = Math.floor(all / 1000);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const ms = all % 1000;
  const pad = (n, len = 2) => n.toString().padStart(len, "0");
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)},${pad(ms, 3)}`;
}

/**
 * Group words into caption lines of at most `maxWords` words / `maxChars`
 * characters, broken at natural pauses. Times are shifted relative to the
 * clip start (clip-local).
 */
export function groupWordsIntoCues(words, { startOffset = 0, maxWords = 4, maxChars = 24 } = {}) {
  const cues = [];
  let current = { words: [], start: null, end: null };

  const flush = () => {
    if (current.words.length > 0 && current.start != null) {
      cues.push({
        start: Math.max(0, current.start - startOffset),
        end: Math.max(0, current.end - startOffset),
        text: joinWords(current.words.map((w) => w.text)),
        // Word timings relative to the clip start — used for word-sync
        // caption highlighting.
        words: current.words.map((w) => ({
          text: w.text,
          start: Math.max(0, w.start - startOffset),
          end: Math.max(0, w.end - startOffset),
        })),
      });
    }
    current = { words: [], start: null, end: null };
  };

  for (const [i, word] of words.entries()) {
    const text = String(word.word ?? "").trimStart(); // a trailing space ends a Thai phrase
    if (!text) continue;
    const wStart = Number(word.start ?? 0);
    const wEnd = Number(word.end ?? wStart + 0.2);

    if (current.start == null) current.start = wStart;
    current.words.push({ text, start: wStart, end: wEnd });
    current.end = wEnd;

    const chars = visibleLength(joinWords(current.words.map((w) => w.text)));
    // Dictionary words are shorter in scripts without spaces, and a caption
    // that ends where the phrase ends reads better than a full one.
    const unspaced = NO_SPACES_RE.test(text);
    const limit = unspaced ? maxWords + 2 : maxWords;
    const phraseEnd = unspaced && /\s$/u.test(text) && chars >= maxChars / 3;
    const pauseAfter = Number(words[i + 1]?.start ?? wEnd) - wEnd > CAPTION_PAUSE;
    const isSentenceEnd = /[.!?]$/.test(text);

    if (current.words.length >= limit || chars >= maxChars || pauseAfter || phraseEnd || isSentenceEnd) {
      flush();
    }
  }
  flush();

  return cues;
}

/** Build an SRT string from grouped cues. */
export function cuesToSrt(cues) {
  return cues
    .map(
      (cue, i) =>
        `${i + 1}\n${formatSrtTime(cue.start)} --> ${formatSrtTime(
          Math.max(cue.end, cue.start + 0.4)
        )}\n${cue.text}\n`
    )
    .join("\n");
}

/**
 * Full pipeline helper: transcript JSON (as stored in projects.transcript_json)
 * + clip window → { cues, srt }.
 */
export function buildCaptionsForClip(transcriptJson, clipStart, clipEnd) {
  const words = (transcriptJson?.words ?? []).filter(
    (w) => Number(w.end) > clipStart && Number(w.start) < clipEnd
  );
  const cues = groupWordsIntoCues(words, { startOffset: clipStart });
  return { cues, srt: cuesToSrt(cues) };
}

const matchKey = (s) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{M}\p{N}']/gu, "");

/**
 * Caption text → its words, each with the index of the transcript word it is
 * (null when it isn't one). Looks at transcript[cursor...] up to `to` seconds.
 * Where the script puts no spaces between words, the transcript's own words say
 * where they end, and a dictionary does for the rest.
 */
export function matchWords(text, transcript, cursor = 0, to = Infinity) {
  const out = [];
  const find = (fits) => {
    for (let k = cursor; k <= cursor + 4 && k < transcript.length && transcript[k].start < to; k++) {
      if (transcript[k].key && fits(transcript[k].key)) {
        cursor = k + 1;
        return k;
      }
    }
    return null;
  };
  for (const token of String(text ?? "").trim().split(/\s+/).filter(Boolean)) {
    // A phrase ended here: its last word keeps the space (see captionText.js).
    if (out.length && NO_SPACES_RE.test([...token][0]) && NO_SPACES_RE.test([...out.at(-1).text].at(-1))) out.at(-1).text += " ";
    if (!NO_SPACES_RE.test(token)) {
      const key = matchKey(token);
      out.push({ text: token, hit: find((k) => k === key) });
      continue;
    }
    let rest = token;
    while (rest) {
      const hit = find((k) => rest.toLowerCase().startsWith(k));
      let size = hit == null ? splitWords(rest)[0].length : transcript[hit].key.length;
      // Punctuation stays with the word before it.
      while (size < rest.length && !matchKey(rest[size])) size++;
      out.push({ text: rest.slice(0, size), hit });
      rest = rest.slice(size);
    }
  }
  return { words: out, cursor };
}

/**
 * Matched words keep their spoken time; the others share the gap they sit in,
 * by length. A word typed in where there is no gap takes part of the time of
 * the word before it (or after, at the start), or it would never be drawn.
 */
function shareTimes(matches, cueStart, cueEnd) {
  const timed = [];
  let prevEnd = cueStart;
  for (let i = 0; i < matches.length; i++) {
    if (matches[i].start != null) {
      timed.push(matches[i]);
      prevEnd = matches[i].end;
      continue;
    }
    let j = i;
    while (j < matches.length && matches[j].start == null) j++;
    const run = matches.slice(i, j);
    let from = prevEnd;
    let to = matches[j]?.start ?? cueEnd;
    if (to - from < 0.08 * run.length) {
      if (timed.length) {
        run.unshift(timed.pop());
        from = run[0].start;
      } else if (j < matches.length) {
        run.push(matches[j]);
        to = matches[j++].end;
      }
    }
    const chars = run.reduce((n, w) => n + w.text.length, 0) || 1;
    const each = Math.max(0, to - from) / chars;
    for (const w of run) {
      timed.push({ text: w.text, start: from, end: from + w.text.length * each });
      from += w.text.length * each;
    }
    prevEnd = Math.max(prevEnd, from);
    i = j - 1;
  }
  return timed;
}

/**
 * Attach clip-local word timings to cues parsed from a manual SRT override.
 *
 * Transcript words spoken during the cue are matched against its text in order
 * (punctuation and case insensitive); see shareTimes for the rest. Every cue leaves
 * with a `words: [{text, start, end}]` array so renders can highlight the
 * currently-spoken word. Twin of timeCues in frontend/lib/word-cuts.ts.
 */
export function attachWordTimings(cues, transcriptJson, clipStart, clipEnd) {
  const transcript = (transcriptJson?.words ?? [])
    .map((w) => ({ key: matchKey(w.word), start: Number(w.start), end: Number(w.end) }))
    .filter((w) => w.key && w.end > w.start && w.end > clipStart && w.start < clipEnd);
  let cursor = 0;

  for (const cue of cues) {
    // A deleted or retyped caption leaves its words behind in the transcript.
    while (cursor < transcript.length && transcript[cursor].end <= Number(cue.start) + clipStart) cursor++;
    const found = matchWords(cue.text, transcript, cursor, Number(cue.end) + clipStart);
    cursor = found.cursor;
    const matches = found.words.map(({ text, hit }) => ({
      text,
      start: hit == null ? null : transcript[hit].start,
      end: hit == null ? null : transcript[hit].end,
    }));

    const timed = shareTimes(matches, Number(cue.start) + clipStart, Number(cue.end) + clipStart);
    cue.words = timed
      .map((w) => ({
        text: w.text,
        start: Math.max(Number(cue.start), w.start - clipStart),
        end: Math.min(Number(cue.end), w.end - clipStart),
      }))
      .filter((w) => w.end > w.start);
  }

  return cues;
}

/**
 * Parse SRT text back into cues [{start, end, text}] (clip-local seconds).
 * Used for caption overrides saved from the clip editor.
 */
export function parseSrt(srt) {
  const cues = [];
  for (const block of String(srt ?? "").replace(/\r/g, "").split(/\n\s*\n/)) {
    const lines = block.split("\n").filter((l) => l.trim() !== "");
    const timeLine = lines.find((l) => l.includes("-->"));
    if (!timeLine) continue;
    const [rawStart, rawEnd] = timeLine.split("-->");
    const start = parseSrtSeconds(rawStart);
    const end = parseSrtSeconds(rawEnd);
    if (start == null || end == null) continue;
    const text = lines
      .slice(lines.indexOf(timeLine) + 1)
      .join(" ")
      .trim();
    if (!text) continue;
    cues.push({ start, end, text });
  }
  return cues.sort((a, b) => a.start - b.start);
}

function parseSrtSeconds(raw) {
  const m = String(raw ?? "").trim().match(/^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})$/);
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, "0")) / 1000;
}

// ---------------------------------------------------------------------------
// Scene cuts — the AI may keep several source ranges inside a clip window and
// skip what it judged boring in between (clip_intel edit list). These helpers
// sanitize that list against the clip window and re-time clip-local caption
// / b-roll windows onto the merged (output) timeline, where removed material
// collapses. Everything here is pure so the render pipeline stays testable.
// ---------------------------------------------------------------------------

/** Total removed seconds across the sanitized cut list. */
function segmentsRemovedSec(segments, winStart, winEnd) {
  const kept = segments.reduce((s, seg) => s + (seg.end - seg.start), 0);
  return Math.max(0, winEnd - winStart - kept);
}

/**
 * Validate + normalize an edit decision list (absolute source seconds) against
 * the clip window [winStart, winEnd]:
 * - coerces numbers, clamps to the window, drops inverted/empty ranges,
 * - sorts, resolves overlaps by clipping later segments,
 * - merges ranges separated by less than MERGE_GAP (sub-perceptual cuts),
 * - returns null when the list is unusable or cuts so little that rendering
 *   the contiguous window is indistinguishable (keeps old clips byte-stable),
 * - puts every edge on the renderer's frame grid, so captions timed against
 *   these ranges can't drift from the video over many cuts.
 *
 * The defaults suit the AI's list. Cuts a person made pass EXACT_CUTS: one
 * short word deleted in the editor has to go, and one short word left between
 * two deleted ones has to stay.
 */
export const EXACT_CUTS = { minTotalCut: 0.03, mergeGap: 0.01, minKept: 0.05 };
const FRAME = 1 / 30; // buildSegmentCutFilter's grid

export function sanitizeSegments(rawSegments, winStart, winEnd, { minTotalCut = 1.0, mergeGap = 0.5, minKept = 0.2 } = {}) {
  if (!Array.isArray(rawSegments) || rawSegments.length === 0) return null;
  if (!(Number.isFinite(winStart) && Number.isFinite(winEnd)) || winEnd - winStart < 3) return null;

  let ranges = rawSegments
    .map((s) => ({ start: Number(s?.start), end: Number(s?.end) }))
    .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end - s.start > minKept)
    .map((s) => ({
      start: Math.min(winEnd, Math.max(winStart, s.start)),
      end: Math.min(winEnd, Math.max(winStart, s.end)),
    }))
    .filter((s) => s.end - s.start > minKept)
    .sort((a, b) => a.start - b.start);

  // Resolve overlaps / touching ranges by extending the earlier one.
  const merged = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r.start <= last.end + mergeGap) last.end = Math.max(last.end, r.end);
    else merged.push({ ...r });
  }
  ranges = merged;

  if (ranges.length === 0) return null;
  // A single range that covers the whole window is a no-op; a single shorter
  // range is just a trim — both are below "the AI skipped a scene" territory
  // only when almost nothing was removed, in which case skip the cutting.
  if (segmentsRemovedSec(ranges, winStart, winEnd) < minTotalCut) return null;
  if (ranges.reduce((s, r) => s + (r.end - r.start), 0) < 3) return null;
  const origin = ranges[0].start;
  const snap = (t) => origin + Math.round((t - origin) / FRAME) * FRAME;
  return ranges
    .map((r) => ({ start: snap(r.start), end: snap(r.end) }))
    .filter((r) => r.end > r.start);
}

/**
 * Map one clip-local time onto the merged (output) timeline. Times inside a
 * removed gap collapse to the end of the previous kept range (the exact
 * cut point), so captions land at the seam instead of drifting.
 */
function clipLocalToOutput(t, segments, clipStart) {
  let out = 0;
  for (const seg of segments) {
    const s = Math.max(0, seg.start - clipStart);
    const e = Math.max(0, seg.end - clipStart);
    if (t < s) return out; // inside the gap before this segment -> seam
    if (t <= e) return out + (t - s);
    out += e - s;
  }
  return out;
}

/**
 * The cue without the words that were cut, or null when none are left. The rest
 * of its text stays as typed, spacing and punctuation included. Twin of
 * withoutCutWords in frontend/lib/word-cuts.ts.
 */
export function withoutCutWords(cue, isCut) {
  const words = Array.isArray(cue.words) ? cue.words : [];
  const kept = words.filter((w) => !isCut((Number(w.start) + Number(w.end)) / 2));
  if (words.length === 0 || kept.length === words.length) return cue;
  if (kept.length === 0) return null;
  let text = "";
  let at = 0;
  for (const w of words) {
    const word = w.text.trim(); // its phrase space stays in the text
    const i = cue.text.indexOf(word, at);
    if (i < 0) return { ...cue, words: kept, text: joinWords(kept.map((k) => k.text)) };
    text += cue.text.slice(at, i);
    if (kept.includes(w)) text += word;
    at = i + word.length;
  }
  return { ...cue, words: kept, text: (text + cue.text.slice(at)).replace(/\s+/g, " ").trim() };
}

/**
 * Re-time caption cues (clip-local, built against the contiguous window) onto
 * the merged output timeline. Cues that fall entirely inside a removed gap are
 * dropped; cues that straddle a cut are clamped to the seam. A word goes when
 * its middle was cut, from the timings and from the caption's text alike.
 */
export function remapCuesToSegments(cues, segments, clipStart) {
  if (!Array.isArray(cues) || !Array.isArray(segments) || segments.length === 0) return cues ?? [];
  const out = [];
  const isCut = (t) => !segments.some((s) => t >= s.start - clipStart && t < s.end - clipStart);
  for (const raw of cues) {
    const cue = withoutCutWords(raw, isCut);
    if (!cue) continue;
    const start = clipLocalToOutput(Number(cue.start), segments, clipStart);
    const end = clipLocalToOutput(Number(cue.end), segments, clipStart);
    if (end - start < (cue.words?.length ? 0.04 : 0.15)) continue; // entirely (or almost) inside a removed gap

    const words = Array.isArray(cue.words)
      ? cue.words
          .map((w) => ({
            ...w,
            start: clipLocalToOutput(Number(w.start), segments, clipStart),
            end: clipLocalToOutput(Number(w.end), segments, clipStart),
          }))
          .filter((w) => w.end > w.start)
      : undefined;

    out.push({
      ...cue,
      start: Math.round(start * 1000) / 1000,
      end: Math.round(end * 1000) / 1000,
      ...(words ? { words } : {}),
    });
  }
  return out;
}

/**
 * Re-time a b-roll / overlay window (clip-local [start, end]) onto the merged
 * output timeline. Returns null when the window falls entirely inside removed
 * material; straddling windows are clamped to the seam (shortened, never
 * stretched). The stock clip's own seek offset is not touched — only where it
 * appears on the output timeline.
 */
export function remapWindowToSegments(start, end, segments, clipStart) {
  if (!Array.isArray(segments) || segments.length === 0) return { start, end };
  const s = clipLocalToOutput(Number(start), segments, clipStart);
  const e = clipLocalToOutput(Number(end), segments, clipStart);
  if (e - s < 0.3) return null;
  return { start: Math.round(s * 1000) / 1000, end: Math.round(e * 1000) / 1000 };
}
