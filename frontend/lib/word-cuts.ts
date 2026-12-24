/**
 * Editing a clip by its words: which stretch of video goes with a word, and
 * what the captions say once words are cut. Pure, no React.
 *
 * matchWords, timeCues and withoutCutWords are twins of the ones in
 * worker/src/lib/srt.js (timeCues is attachWordTimings there): the preview has to drop the
 * same words from a caption as the finished clip does. worker/test/
 * word-cuts.test.mjs runs both against each other.
 */
import type { SrtCue } from "./srt-client";

export type Range = { start: number; end: number };
export type SpokenWord = { word: string; start: number; end: number };

/** Silence kept beside a cut, so the words around it don't collide (seconds). */
const BREATH = 0.1;
const MIN_CUT = 0.06;

/** Transcript words inside the clip window, in source seconds. */
export function wordsInWindow(
  words: { word: string; start: number; end: number }[] | undefined,
  winStart: number,
  winEnd: number
): SpokenWord[] {
  return (words ?? [])
    .map((w) => ({ word: String(w.word ?? "").trim(), start: Number(w.start), end: Number(w.end) }))
    .filter((w) => w.word && w.end >= w.start)
    // The middle decides, so a word on the window's edge belongs to one side.
    .filter((w) => mid(w) >= winStart && mid(w) < winEnd);
}

const mid = (w: Range) => (w.start + w.end) / 2;

export function isCut(w: Range, cuts: Range[]): boolean {
  const t = mid(w);
  return cuts.some((c) => t >= c.start && t < c.end);
}

/**
 * The stretch of video to cut for words[from..to]. Up to BREATH of the pause on
 * each side stays; where the neighbour is already cut, or there is none, the
 * whole pause goes, so no sliver of silence is left between two cuts.
 */
export function cutForWords(
  words: SpokenWord[],
  from: number,
  to: number,
  cuts: Range[],
  winStart: number,
  winEnd: number
): Range {
  const prev = words[from - 1];
  const next = words[to + 1];
  const first = words[from];
  const last = words[to];
  const breath = (gap: number) => Math.min(BREATH, Math.max(0, gap) / 2);
  const start = !prev
    ? winStart
    : isCut(prev, cuts)
      ? Math.min(prev.end, first.start)
      : Math.min(prev.end + breath(first.start - prev.end), first.start);
  const end = !next
    ? winEnd
    : isCut(next, cuts)
      ? Math.max(next.start, last.end)
      : Math.max(next.start - breath(next.start - last.end), last.end);
  return { start, end: Math.max(end, start + MIN_CUT) };
}

/** The stretch to bring back for words[from..to]; a cut neighbour stays cut. */
export function restoreForWords(
  words: SpokenWord[],
  from: number,
  to: number,
  cuts: Range[],
  winStart: number,
  winEnd: number
): Range {
  const prev = words[from - 1];
  const next = words[to + 1];
  const first = words[from];
  const last = words[to];
  const breath = (gap: number) => Math.min(BREATH, Math.max(0, gap) / 2);
  return {
    start: !prev
      ? winStart
      : isCut(prev, cuts)
        ? Math.max(first.start - breath(first.start - prev.end), prev.end)
        : Math.min(prev.end, first.start),
    end: !next
      ? winEnd
      : isCut(next, cuts)
        ? Math.min(last.end + breath(next.start - last.end), next.start)
        : Math.max(next.start, last.end),
  };
}

/** Take `gone` out of the cut list, splitting a cut that reaches past it. */
export function subtractRange(cuts: Range[], gone: Range): Range[] {
  return cuts.flatMap((r) => {
    if (r.end <= gone.start || r.start >= gone.end) return [r];
    const parts: Range[] = [];
    if (gone.start - r.start > 0.02) parts.push({ start: r.start, end: gone.start });
    if (r.end - gone.end > 0.02) parts.push({ start: gone.end, end: r.end });
    return parts;
  });
}

// ---------------------------------------------------------------- captions

/** Scripts written without spaces between words. */
const NO_SPACES_RE = new RegExp(
  "[\\p{Script=Thai}\\p{Script=Lao}\\p{Script=Khmer}\\p{Script=Myanmar}\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}]",
  "u"
);
type Segmenter = { segment(text: string): Iterable<{ segment: string; isWordLike?: boolean }> };
let segmenter: Segmenter | null | undefined;
function wordSegmenter(): Segmenter | null {
  // Missing only in browsers from before 2024: the caption then moves as one.
  if (segmenter === undefined) {
    const Ctor = (Intl as unknown as { Segmenter?: new (l: string, o: object) => Segmenter }).Segmenter;
    segmenter = Ctor ? new Ctor("th", { granularity: "word" }) : null;
  }
  return segmenter;
}

const NOT_LETTERS_RE = new RegExp("[^\\p{L}\\p{M}\\p{N}']", "gu");
const matchKey = (s: string) => s.toLowerCase().replace(NOT_LETTERS_RE, "");
type Keyed = Range & { key: string };

/**
 * Caption text → its words, each with the index of the transcript word it is
 * (null when it isn't one). Looks at transcript[cursor...] up to `to` seconds.
 * Where the script puts no spaces between words, the transcript's own words say
 * where they end, and a dictionary does for the rest.
 */
function matchWords(text: string, transcript: Keyed[], cursor: number, to: number) {
  const out: { word: string; hit: number | null }[] = [];
  const find = (fits: (key: string) => boolean): number | null => {
    for (let k = cursor; k <= cursor + 4 && k < transcript.length && transcript[k].start < to; k++) {
      if (fits(transcript[k].key)) {
        cursor = k + 1;
        return k;
      }
    }
    return null;
  };
  for (const token of text.trim().split(/\s+/).filter(Boolean)) {
    if (!NO_SPACES_RE.test(token)) {
      const key = matchKey(token);
      out.push({ word: token, hit: find((k) => k === key) });
      continue;
    }
    let rest = token;
    while (rest) {
      const now = rest;
      const hit = find((k) => now.toLowerCase().startsWith(k));
      let size = hit == null ? rest.length : transcript[hit].key.length;
      if (hit == null) {
        const parts = wordSegmenter()?.segment(rest);
        if (parts) size = Array.from(parts)[0].segment.length;
      }
      // Punctuation stays with the word before it.
      while (size < rest.length && !matchKey(rest[size])) size++;
      out.push({ word: rest.slice(0, size), hit });
      rest = rest.slice(size);
    }
  }
  return { words: out, cursor };
}

type MaybeTimed = { word: string; start: number | null; end: number | null };

/**
 * Matched words keep their spoken time; the others share the gap they sit in,
 * by length. A word typed in where there is no gap takes part of the time of
 * the word before it (or after, at the start), or it would never be drawn.
 */
function shareTimes(matches: MaybeTimed[], cueStart: number, cueEnd: number): SpokenWord[] {
  const timed: SpokenWord[] = [];
  let prevEnd = cueStart;
  for (let i = 0; i < matches.length; i++) {
    if (matches[i].start != null) {
      timed.push(matches[i] as SpokenWord);
      prevEnd = matches[i].end as number;
      continue;
    }
    let j = i;
    while (j < matches.length && matches[j].start == null) j++;
    const run = matches.slice(i, j);
    let from = prevEnd;
    let to = matches[j]?.start ?? cueEnd;
    if (to - from < 0.08 * run.length) {
      const before = timed.pop();
      if (before) {
        run.unshift(before);
        from = before.start;
      } else if (j < matches.length) {
        run.push(matches[j]);
        to = matches[j++].end as number;
      }
    }
    const chars = run.reduce((n, w) => n + w.word.length, 0) || 1;
    const each = Math.max(0, to - from) / chars;
    for (const w of run) {
      timed.push({ word: w.word, start: from, end: from + w.word.length * each });
      from += w.word.length * each;
    }
    prevEnd = Math.max(prevEnd, from);
    i = j - 1;
  }
  return timed;
}

/** Give every cue word times (clip-relative); cues that have them keep them. */
export function timeCues(cues: SrtCue[], spoken: SpokenWord[], clipStart: number): SrtCue[] {
  const transcript: Keyed[] = spoken
    .map((w) => ({ key: matchKey(w.word), start: w.start, end: w.end }))
    .filter((w) => w.key && w.end > w.start);
  let cursor = 0;
  return cues.map((cue) => {
    if (cue.words?.length) return cue;
    const from = cue.start + clipStart;
    const to = cue.end + clipStart;
    // A line added just now sits at the end of the list, out of order.
    if (cursor > 0 && transcript[cursor - 1].start > to) cursor = 0;
    while (cursor < transcript.length && transcript[cursor].end <= from) cursor++;
    const found = matchWords(cue.text, transcript, cursor, to);
    cursor = found.cursor;
    const matches = found.words.map(({ word, hit }) => ({
      word,
      start: hit == null ? null : transcript[hit].start,
      end: hit == null ? null : transcript[hit].end,
    }));
    const timed = shareTimes(matches, from, to);
    const words = timed
      .map((w) => ({
        word: w.word,
        start: Math.max(cue.start, w.start - clipStart),
        end: Math.min(cue.end, w.end - clipStart),
      }))
      .filter((w) => w.end > w.start);
    return words.length ? { ...cue, words } : cue;
  });
}

/**
 * The cue without the words that were cut, or null when none are left. The rest
 * of its text stays as typed, spacing and punctuation included.
 */
export function withoutCutWords(cue: SrtCue, cuts: Range[]): SrtCue | null {
  const words = cue.words ?? [];
  const kept = words.filter((w) => !isCut(w, cuts));
  if (words.length === 0 || kept.length === words.length) return cue;
  if (kept.length === 0) return null;
  let text = "";
  let at = 0;
  for (const w of words) {
    const i = cue.text.indexOf(w.word, at);
    if (i < 0) return { ...cue, words: kept, text: kept.map((k) => k.word).join(" ") };
    text += cue.text.slice(at, i);
    if (kept.includes(w)) text += w.word;
    at = i + w.word.length;
  }
  return { ...cue, words: kept, text: (text + cue.text.slice(at)).replace(/\s+/g, " ").trim() };
}
