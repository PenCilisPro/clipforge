/**
 * Turns a Whisper response into the word list captions and clip picking use:
 * [{ word, start, end }]. Pure, no I/O.
 */

/** Scripts written without spaces: Whisper times fragments there, not words. */
const NO_SPACES_RE = /[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/** Join words the way the language is written: no spaces between Thai words. */
export function joinWords(words) {
  let out = "";
  let last = ""; // whole characters, not UTF-16 halves
  for (const raw of words) {
    const word = String(raw ?? "").trim();
    if (!word) continue;
    const chars = [...word];
    const glued = NO_SPACES_RE.test(last) && NO_SPACES_RE.test(chars[0]);
    out += out && !glued ? ` ${word}` : word;
    last = chars.at(-1);
  }
  return out;
}

const round = (n) => Math.round(n * 1000) / 1000;
const bare = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");

/**
 * Whisper invents text over silence and music. These are its own three
 * published signals for that; a segment has to look bad on them to be dropped.
 */
function looksInvented(seg) {
  const silent = Number(seg.no_speech_prob) > 0.6 && Number(seg.avg_logprob) < -1;
  const looping = Number(seg.compression_ratio) > 2.4;
  return silent || looping;
}

/** No word times for this segment: share its time out by word length. */
function spread(text, start, end) {
  const parts = text.match(/\S+/gu) ?? [];
  const total = parts.reduce((n, p) => n + p.length, 0) || 1;
  let t = start;
  return parts.map((p, i) => {
    const from = t;
    t += (p.length / total) * Math.max(0, end - start);
    return { word: (i ? " " : "") + p, start: from, end: t };
  });
}

/** Some providers drop punctuation from word entries; take it from the text. */
function restorePunctuation(words, text) {
  const tokens = String(text ?? "").match(/\S+/gu) ?? [];
  let at = 0;
  return words.map((w) => {
    const key = bare(w.word);
    if (!key) return w;
    for (let look = 0; look < 4 && at + look < tokens.length; look++) {
      if (bare(tokens[at + look]) === key) {
        const word = tokens[at + look];
        at += look + 1;
        return { ...w, word };
      }
    }
    return w;
  });
}

/**
 * Re-cut fragments into dictionary words, keeping each word's own timing.
 * Fragments may come without their spaces ("I", "love") or as pieces of one
 * word ("foun", "ders"), so the segment's text decides where a space goes.
 */
function segmentUnspaced(fragments, language, source) {
  let text = "";
  const chars = []; // time span of every UTF-16 unit in `text`
  let at = 0;
  for (const f of fragments) {
    const key = f.word.trim();
    const gap = source.slice(at).match(/^\s*/u)[0].length;
    if (source.startsWith(key, at + gap)) {
      if (gap && text && !/\s$/u.test(text) && !/^\s/u.test(f.word)) {
        text += " ";
        chars.push([f.start, f.start]);
      }
      at += gap + key.length;
    }
    const len = f.word.length || 1;
    for (let i = 0; i < f.word.length; i++) {
      const step = (f.end - f.start) / len;
      chars.push([f.start + i * step, f.start + (i + 1) * step]);
    }
    text += f.word;
  }
  const out = [];
  for (const part of new Intl.Segmenter(language || "th", { granularity: "word" }).segment(text)) {
    const word = part.segment.trim();
    if (!word) continue;
    const lead = part.segment.indexOf(word);
    const start = chars[part.index + lead][0];
    const end = chars[part.index + lead + word.length - 1][1];
    if (!part.isWordLike && out.length) {
      // Punctuation belongs to the word before it.
      out[out.length - 1].word += word;
      out[out.length - 1].end = Math.max(out[out.length - 1].end, end);
    } else {
      out.push({ word, start, end });
    }
  }
  return out;
}

/**
 * @param segments [{ text, start, end, words?: [{word,start,end}], ...signals }]
 * @param offset   seconds to add (where this slice starts in the video)
 */
export function segmentsToWords(segments, { language = null, offset = 0, maxEnd = Infinity } = {}) {
  const out = [];
  for (const seg of segments ?? []) {
    const text = String(seg?.text ?? "");
    if (!text.trim() || looksInvented(seg)) continue;
    let words = (seg.words ?? [])
      .map((w) => ({ word: String(w.word ?? ""), start: Number(w.start), end: Number(w.end) }))
      .filter((w) => w.word.trim() && Number.isFinite(w.start) && Number.isFinite(w.end));
    if (words.length === 0) words = spread(text, Number(seg.start) || 0, Number(seg.end) || 0);

    if (NO_SPACES_RE.test(text)) words = segmentUnspaced(words, language, text);
    else words = restorePunctuation(words, text);

    for (const w of words) {
      const start = Math.min(Math.max(0, w.start), maxEnd);
      const end = Math.min(Math.max(start, w.end), maxEnd);
      out.push({ word: w.word.trim(), start: round(start + offset), end: round(end + offset) });
    }
  }
  return out;
}
