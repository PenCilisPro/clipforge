// node --test worker/test/word-cuts.test.mjs   (Node 22.18+, no packages needed)
import test from "node:test";
import assert from "node:assert/strict";
import {
  attachWordTimings, buildCaptionsForClip, cuesToSrt, EXACT_CUTS, matchWords, parseSrt,
  remapCuesToSegments, sanitizeSegments,
} from "../src/lib/srt.js";
import { buildSegmentCutFilter } from "../src/lib/localRender.js";
import * as editor from "../../frontend/lib/word-cuts.ts";

const START = 10;
const END = 20;
const say = (list, at = START) =>
  list.map(([word, len = 0.3, gap = 0.1]) => {
    const w = { word, start: at, end: at + len };
    at = Math.round((at + len + gap) * 1000) / 1000;
    return w;
  });
const EN = say([["So"], ["um", 0.2, 0.4], ["I"], ["really", 0.4], ["like"], ["this", 0.3, 0.6], ["one."], ["Buy"], ["it", 0.1], ["now", 0.4]]);
const TH = say([["วันนี้"], ["เรา"], ["จะ"], ["พูด"], ["เรื่อง"], ["ฟุตบอล", 0.5], ["กัน"], ["ครับ"]]);

/** What the editor saves after deleting words[from..to], then what renders. */
function edit(words, deletes, text) {
  let cuts = [];
  for (const [from, to] of deletes) {
    cuts = [...cuts, editor.cutForWords(words, from, to, cuts, START, END)].sort((a, b) => a.start - b.start);
  }
  const kept = [];
  let at = START;
  for (const c of cuts) {
    if (c.start > at + 0.01) kept.push({ start: at, end: c.start });
    at = Math.max(at, c.end);
  }
  if (END > at + 0.01) kept.push({ start: at, end: END });
  const segments = sanitizeSegments(kept, START, END, EXACT_CUTS);
  const srt = text ? cuesToSrt(text) : cuesToSrt(buildCaptionsForClip({ words }, START, END).cues);
  const timed = attachWordTimings(parseSrt(srt), { words }, START, END);
  const rendered = remapCuesToSegments(timed, segments, START);
  const local = cuts.map((c) => ({ start: c.start - START, end: c.end - START }));
  const preview = editor
    .timeCues(parseSrt(srt), editor.wordsInWindow(words, START, END), START)
    .flatMap((c) => editor.withoutCutWords(c, local) ?? []);
  return { cuts, segments, rendered, preview };
}

test("one short word leaves the video and the caption", () => {
  const { segments, rendered } = edit(EN, [[1, 1]]);
  assert.equal(segments.length, 2);
  const removed = END - START - segments.reduce((n, s) => n + s.end - s.start, 0);
  assert.ok(removed > 0.2 && removed < 0.7, `${removed}`);
  const said = rendered.map((c) => c.text).join(" ");
  assert.ok(!/\bum\b/.test(said), said);
  assert.match(said, /^So I really like this one\. Buy it now$/);
});

test("the AI's own list keeps its coarse rules", () => {
  assert.equal(sanitizeSegments([{ start: 10, end: 14 }, { start: 14.3, end: 20 }], START, END), null);
});

test("a cut never touches the words beside it", () => {
  for (let i = 0; i < EN.length; i++) {
    const { cuts: [c] } = edit(EN, [[i, i]]);
    assert.ok(c.start <= EN[i].start && c.end >= EN[i].end, EN[i].word);
    if (EN[i - 1]) assert.ok(c.start >= EN[i - 1].end, EN[i].word);
    if (EN[i + 1]) assert.ok(c.end <= EN[i + 1].start, EN[i].word);
  }
});

test("words deleted one by one leave no silence between them, in any order", () => {
  const whole = edit(EN, [[3, 5]]).segments;
  for (const order of [[[3, 3], [4, 4], [5, 5]], [[5, 5], [3, 3], [4, 4]]]) {
    const got = edit(EN, order).segments;
    assert.equal(got.length, whole.length);
    got.forEach((s, i) => assert.ok(Math.abs(s.start - whole[i].start) < 0.04 && Math.abs(s.end - whole[i].end) < 0.04));
  }
});

test("deleting the first and last words trims the ends", () => {
  const { segments } = edit(EN, [[0, 1], [9, 9]]);
  assert.equal(segments.length, 1);
  assert.ok(segments[0].start > EN[1].end && segments[0].start <= EN[2].start);
});

test("restoring brings back exactly what was cut", () => {
  let cuts = [editor.cutForWords(EN, 2, 4, [], START, END)];
  cuts = editor.subtractRange(cuts, editor.restoreForWords(EN, 3, 3, cuts, START, END));
  assert.deepEqual(EN.map((w) => editor.isCut(w, cuts)).flatMap((c, i) => (c ? [i] : [])), [2, 4]);
  for (const i of [2, 4]) cuts = editor.subtractRange(cuts, editor.restoreForWords(EN, i, i, cuts, START, END));
  assert.deepEqual(cuts, []);
});

test("a caption the person retyped still loses the deleted word", () => {
  const { rendered } = edit(EN, [[3, 3]], [{ start: 0, end: 3.1, text: "So, um... I REALLY love this one!" }]);
  assert.equal(rendered[0].text, "So, um... I love this one!");
});

test("a word typed in where nobody paused is still drawn", () => {
  const tight = say([["I", 0.2, 0], ["really", 0.4, 0], ["like", 0.3, 0], ["it", 0.2, 0], ["a", 0.1, 0], ["lot", 0.3, 0]]);
  for (const [text, drop, want] of [
    ["I really truly like it a lot", [2, 2], "I really truly it a lot"],
    ["Yes I really like it a lot", [0, 0], "really like it a lot"],
    ["I really like it a lot folks", [4, 4], "I really like it lot folks"],
  ]) {
    const cue = [{ start: 0, end: 1.5, text }];
    const [timed] = attachWordTimings(structuredClone(cue), { words: tight }, START, END);
    assert.equal(timed.words.map((w) => w.text).join(" "), text);
    const { segments, rendered, preview } = edit([...tight, ...say([["end", 0.5]], 19)], [drop], cue);
    assert.ok(segments);
    assert.equal(rendered[0].words.map((w) => w.text).join(" "), want);
    assert.equal(rendered[0].text, want);
    assert.equal(preview[0].text, want);
  }
});

test("Thai: a word goes with or without spaces in the caption", () => {
  const heard = TH.map((w) => ({ key: w.word, start: w.start, end: w.end }));
  const { words } = matchWords("วันนี้เราก็จะพูดเรื่องฟุตบอล!", heard);
  assert.deepEqual(words.map((w) => w.text), ["วันนี้", "เรา", "ก็", "จะ", "พูด", "เรื่อง", "ฟุตบอล!"]);
  assert.deepEqual(words.map((w) => w.hit), [0, 1, null, 2, 3, 4, 5]);
  const end = TH.at(-1).end - START;
  for (const glue of ["", " "]) {
    const text = TH.map((w) => w.word).join(glue);
    const { rendered } = edit(TH, [[4, 4]], [{ start: 0, end, text }]);
    assert.equal(rendered[0].text, TH.filter((_, i) => i !== 4).map((w) => w.word).join(glue));
  }
});

test("the preview and the finished clip show the same words", () => {
  for (const words of [EN, TH]) {
    for (let a = 0; a < words.length; a++) {
      for (const deletes of [[[a, a]], [[a, Math.min(a + 2, words.length - 1)]], [[0, 0], [a, a]]]) {
        const { segments, rendered, preview } = edit(words, deletes);
        if (!segments) continue; // under 3 s left: the editor refuses it
        assert.deepEqual(preview.map((c) => c.text), rendered.map((c) => c.text), JSON.stringify(deletes));
        assert.deepEqual(preview.map((c) => c.words.map((w) => w.word)), rendered.map((c) => c.words.map((w) => w.text)));
      }
    }
  }
});

test("caption times stay on the frame grid over many cuts", () => {
  const raw = Array.from({ length: 60 }, (_, i) => ({ start: 10.007 + i * 1.013, end: 10.007 + i * 1.013 + 0.71 }));
  const segs = sanitizeSegments(raw, 10, 75, EXACT_CUTS);
  const origin = segs[0].start;
  for (const s of segs) for (const t of [s.start, s.end]) assert.ok(Math.abs(((t - origin) * 30) % 1) < 1e-6 || Math.abs(((t - origin) * 30) % 1) > 1 - 1e-6);
  const cut = buildSegmentCutFilter(segs.map((s) => ({ start: s.start - origin, end: s.end - origin })));
  assert.equal(cut.times.length, 0); // 0.3 s holes: still the same shot
  assert.equal((cut.filter.match(/select=/g) ?? []).length, 1);
});

test("SRT times never print a fourth millisecond digit", () => {
  assert.equal(parseSrt(cuesToSrt([{ start: 1.9996, end: 59.9999, text: "a" }])).length, 1);
});

test("Thai: a deleted word takes no phrase space with it", () => {
  // "ครับ " ends a phrase, the way transcripts store it.
  const spoken = say([["วันนี้"], ["เรา"], ["จะ"], ["ดู"], ["บอล"], ["ครับ "], ["ใคร"], ["ชนะ"], ["บ้าง", 0.4]]);
  for (const [drop, want] of [
    [[5, 5], "วันนี้เราจะดูบอล ใครชนะบ้าง"],
    [[1, 1], "วันนี้จะดูบอลครับ ใครชนะบ้าง"],
    [[6, 6], "วันนี้เราจะดูบอลครับ ชนะบ้าง"],
  ]) {
    const { rendered, preview } = edit(spoken, [drop], [{ start: 0, end: 3.7, text: "วันนี้เราจะดูบอลครับ ใครชนะบ้าง" }]);
    assert.equal(rendered[0].text, want);
    assert.equal(preview[0].text, want);
    assert.deepEqual(preview[0].words.map((w) => w.word), rendered[0].words.map((w) => w.text));
  }
});
