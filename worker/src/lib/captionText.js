/**
 * How caption words join, split and wrap, in any script. Pure, no I/O.
 *
 * Thai (like Lao, Khmer, Japanese…) puts no space between words, only between
 * phrases. A word that ends a phrase keeps that space ("ครับ "), so the phrase
 * survives being cut into words: joinWords(splitWords(text)) gives text back.
 *
 * frontend/lib/caption-text.ts is the editor's copy; worker/test/thai.test.mjs
 * fails if the two drift apart.
 */

/** Scripts written without spaces between words. */
export const NO_SPACES_RE = /[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
export const THAI_RE = /\p{Script=Thai}/u;

/** What belongs between two neighbouring words: a space or nothing. */
export function wordGap(before, after) {
  const a = String(before ?? "");
  const b = String(after ?? "").trim();
  if (!a.trim() || !b) return "";
  if (/\s$/u.test(a)) return " ";
  const last = [...a].at(-1); // whole characters, not UTF-16 halves
  return NO_SPACES_RE.test(last) && NO_SPACES_RE.test([...b][0]) ? "" : " ";
}

/** Join words the way the language is written. */
export function joinWords(words) {
  let out = "";
  let last = "";
  for (const raw of words) {
    const word = String(raw ?? "");
    if (!word.trim()) continue;
    out += wordGap(last, word) + word.trim();
    last = word;
  }
  return out;
}

const segmenters = new Map();
function segmenter(language) {
  if (!segmenters.has(language)) {
    segmenters.set(language, new Intl.Segmenter(language, { granularity: "word" }));
  }
  return segmenters.get(language);
}

/** A lone consonant is the tail of a name or misheard word the splitter cut ("เปลื|อ", "เลอ|ร์"); ณ and ธ are words. */
const STRAY_RE = /^(?![ณธ])[ก-ฮ]์?$/u;

/** Cut text into the words a viewer would count, punctuation kept on its word. */
export function splitWords(text, language = "th") {
  const out = [];
  for (const token of String(text ?? "").match(/\S+/gu) ?? []) {
    if (out.length && NO_SPACES_RE.test([...token][0]) && NO_SPACES_RE.test([...out.at(-1)].at(-1))) {
      out[out.length - 1] += " "; // a phrase ended here
    }
    if (!NO_SPACES_RE.test(token)) {
      out.push(token);
      continue;
    }
    let first = true;
    for (const { segment, isWordLike } of segmenter(language).segment(token)) {
      // ๆ repeats the word before it, so it never stands alone.
      const attach = !first && (!isWordLike || segment === "ๆ" || STRAY_RE.test(segment) || !gluedTo(out.at(-1), segment));
      if (attach) out[out.length - 1] += segment;
      else out.push(segment);
      first = false;
    }
  }
  return out;
}

/** "iPhone15ครับ" was typed as one piece; keep it one piece unless both sides are space-free scripts. */
function gluedTo(before, after) {
  return NO_SPACES_RE.test([...before].at(-1)) && NO_SPACES_RE.test([...after][0]);
}

export const countWords = (text) => splitWords(text).length;

/** Letters a viewer sees: Thai vowels and tone marks sit on the letter before. */
export const visibleLength = (text) => [...String(text ?? "").replace(/\p{M}/gu, "")].length;

/**
 * Where to start a new line, for text the renderer can't wrap by itself.
 * Returns the indexes of the words that begin a line. Lines fill up to
 * `limit`; a break moves back to the end of a phrase when one is near.
 */
export function lineStarts(words, measure, limit) {
  const starts = [];
  let from = 0;
  const lineOf = (a, b) => measure(joinWords(words.slice(a, b)));
  for (let i = 1; i < words.length; i++) {
    if (lineOf(from, i + 1) <= limit) continue;
    let at = i;
    for (let j = i; j > from + 1 && lineOf(from, j) > limit * 0.6; j--) {
      if (/\s$/u.test(words[j - 1]) || wordGap(words[j - 1], words[j])) {
        at = j;
        break;
      }
    }
    starts.push(at);
    from = at;
  }
  return starts;
}

// ---- keyword highlights and emoji (clips.caption_marks) --------------------
// [{ text, highlight, emoji }] is matched against the caption words, not tied
// to times, so marks survive edited, regrouped and re-timed captions.

export const MAX_MARKS = 30;
/** One emoji: a pictograph with its modifiers and joins, or a flag. */
const EMOJI_RE = /^(?:\p{RI}{2}|\p{Extended_Pictographic}(?:\uFE0F|\p{EMod})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{EMod})?)*)$/u;

export function cleanMarks(raw) {
  const out = [];
  const seen = new Set();
  for (const m of Array.isArray(raw) ? raw : []) {
    const text = String(m?.text ?? "").replace(/\s+/gu, " ").trim().slice(0, 60);
    const key = markKey(text);
    if (!key || seen.has(key)) continue;
    const emoji = String(m?.emoji ?? "").trim();
    const mark = { text, highlight: m?.highlight === true, emoji: EMOJI_RE.test(emoji) ? emoji : null };
    if (!mark.highlight && !mark.emoji) continue;
    seen.add(key);
    out.push(mark);
    if (out.length >= MAX_MARKS) break;
  }
  return out;
}

const markKey = (s) => String(s ?? "").normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");

/**
 * Which mark each word belongs to: an array as long as `words`, holding
 * { mark, first } or null; `first` is true on the word where a mark starts.
 * "he" never matches inside "the": outside space-free scripts a mark has to
 * cover whole words.
 */
export function matchMarks(words, marks) {
  const hits = words.map(() => null);
  let text = "";
  const owner = []; // word index of every UTF-16 unit in `text`
  const begins = new Set();
  const ends = new Set();
  words.forEach((w, i) => {
    const key = markKey(w);
    if (!key) return;
    begins.add(text.length);
    text += key;
    ends.add(text.length);
    for (let k = 0; k < key.length; k++) owner.push(i);
  });
  for (const mark of marks ?? []) {
    const key = markKey(mark.text);
    if (!key) continue;
    // Two cuts of the same Thai text can split words differently, so longer
    // marks may start or end inside a word there.
    const loose = NO_SPACES_RE.test(key) && visibleLength(key) >= 4;
    for (let at = text.indexOf(key); at !== -1; at = text.indexOf(key, at + 1)) {
      const to = at + key.length;
      if (!loose && !(begins.has(at) && ends.has(to))) continue;
      const a = owner[at];
      const b = owner[to - 1];
      if (hits.slice(a, b + 1).some(Boolean)) continue;
      for (let i = a; i <= b; i++) hits[i] = { mark, first: i === a };
    }
  }
  return hits;
}

/** Highlight color per caption style: it has to show on the box and differ from the spoken word. */
export function keywordColor(style) {
  return { highlighter: "#c81e1e", royal: "#86efac" }[style] ?? "#ffe14d";
}
