// node --test worker/test/thai.test.mjs   (Node 22.18+, no packages needed)
import test from "node:test";
import assert from "node:assert/strict";
import * as worker from "../src/lib/captionText.js";
import * as editor from "../../frontend/lib/caption-text.ts";
import { attachWordTimings, buildCaptionsForClip, groupWordsIntoCues, parseSrt } from "../src/lib/srt.js";
import { segmentsToWords } from "../src/lib/sttWords.js";
import { fontForText } from "../src/lib/captions.js";

const { cleanMarks, joinWords, lineStarts, matchMarks, splitWords } = worker;

const TEXTS = [
  "สวัสดีครับ วันนี้เราจะมาพูดถึงเรื่องต่างๆ ที่ iPhone 15 Pro ทำได้ค่ะ",
  "ราคา 2,500บาท นะครับ!",
  "ใช้ Manchester United ชนะ",
  "Hello world, how are you?",
  "東京は大きい です",
];
/** Evenly timed words, as the transcriber stores them. */
const say = (text, step = 0.25) =>
  splitWords(text).map((word, i) => ({ word, start: i * step, end: (i + 1) * step }));

test("cutting text into words and joining it again changes nothing", () => {
  for (const text of TEXTS) assert.equal(joinWords(splitWords(text)), text);
  assert.ok(splitWords(TEXTS[0]).length > 12);
  assert.ok(splitWords(TEXTS[0]).includes("ต่างๆ "), "ๆ stays on the word it repeats");
});

test("the editor cuts, joins and marks words exactly like the renderer", () => {
  const marks = [
    { text: "iPhone", highlight: true, emoji: "📱" }, { text: "2,500บาท", highlight: true, emoji: null },
    { text: "he", highlight: true, emoji: null }, { text: "bad", highlight: false, emoji: "x" },
  ];
  assert.deepEqual(editor.cleanMarks(marks), cleanMarks(marks));
  for (const text of TEXTS) {
    const words = splitWords(text);
    assert.deepEqual(editor.splitWords(text), words);
    assert.equal(editor.joinWords(words), joinWords(words));
    assert.deepEqual(editor.matchMarks(words, cleanMarks(marks)), matchMarks(words, cleanMarks(marks)));
  }
  for (const style of ["classic", "highlighter", "royal"]) assert.equal(editor.keywordColor(style), worker.keywordColor(style));
});

test("a mark covers whole words, across several of them if need be", () => {
  const hit = (text, mark) =>
    matchMarks(splitWords(text), cleanMarks([{ text: mark, highlight: true }])).map((h) => (h ? 1 : 0)).join("");
  assert.equal(hit("the man said he won", "he"), "00010");
  assert.equal(hit("I love New York City", "new york"), "00110");
  assert.match(hit("เสียเงินไปสองหมื่นบาทแล้ว", "สองหมื่นบาท"), /^0+1+0+$/);
  assert.equal(hit("ราคามากกว่านั้น", "มา").includes("1"), false, "มา is not in มาก");
});

test("only real emoji survive", () => {
  const kept = (emoji) => cleanMarks([{ text: "a", highlight: true, emoji }])[0].emoji;
  for (const ok of ["💰", "❤️", "👍🏽", "👨‍👩‍👧", "🇹🇭"]) assert.equal(kept(ok), ok);
  for (const bad of ["money", "💰💰", "../x", "1", ""]) assert.equal(kept(bad), null);
});

test("Thai lines break between words, at a phrase end when one is near", () => {
  const words = splitWords("เสียเงินไปสองหมื่นบาท กับความผิดพลาดครั้งนี้");
  const starts = lineStarts(words, worker.visibleLength, 26);
  assert.equal(starts.length, 1);
  assert.equal(words[starts[0]], "กับ");
  assert.deepEqual(lineStarts(["short"], worker.visibleLength, 26), []);
});

test("ordinary Thai speech is not mistaken for a loop", () => {
  const seg = (text, compression_ratio) => ({ text, start: 0, end: 5, no_speech_prob: 0, avg_logprob: -0.2, compression_ratio });
  assert.ok(segmentsToWords([seg("เขาเคยไปถ้ำที่ต่อมารู้จักกัน", 2.7)], { language: "th" }).length > 3);
  assert.equal(segmentsToWords([seg("ขอบคุณครับ ".repeat(12), 8.4)], { language: "th" }).length, 0);
  assert.equal(segmentsToWords([seg("go go go go go", 2.7)]).length, 0);
});

test("phrase ends survive transcription", () => {
  const words = segmentsToWords(
    [{ text: " ไปเที่ยวกัน สนุกมาก", start: 0, end: 4 }, { text: " กลับบ้าน", start: 4, end: 5 }], { language: "th" });
  assert.equal(joinWords(words.map((w) => w.word)), "ไปเที่ยวกัน สนุกมาก กลับบ้าน");
});

test("Thai captions stay short, unbroken and in one piece", () => {
  const text = "วันนี้ผมจะมาเล่าเรื่องที่ผมเสียเงินไปสองหมื่นบาท เพราะเชื่อเพื่อนคนเดียว";
  const cues = groupWordsIntoCues(say(text));
  assert.equal(cues.map((c) => joinWords(c.words.map((w) => w.text))).join("").replaceAll(" ", ""), text.replaceAll(" ", ""));
  for (const c of cues) {
    assert.ok(worker.visibleLength(c.text) <= 30, c.text);
    assert.ok(!c.text.includes(" "), `no space inside "${c.text}"`);
  }
  assert.ok(cues.some((c) => c.text.endsWith("บาท")), "a caption ends where the phrase ends");
});

test("captions saved from the editor get their word timing back", () => {
  const words = say("ผมใช้ iPhone มาสามปีแล้วครับ");
  const { srt } = buildCaptionsForClip({ words }, 0, 5);
  const cues = attachWordTimings(parseSrt(srt), { words }, 0, 5);
  const back = cues.flatMap((c) => c.words);
  assert.equal(back.length, words.length);
  back.forEach((w, i) => assert.ok(Math.abs(w.start - words[i].start) < 0.02, `${w.text} at ${w.start}`));
});

test("Thai never lands in a font without Thai letters", () => {
  assert.equal(fontForText("anton", "สวัสดี"), "kanit");
  assert.equal(fontForText("mitr", "สวัสดี"), "mitr");
  assert.equal(fontForText("anton", "Hello"), "anton");
});

test("a stray letter stays on the word it was cut from", () => {
  assert.deepEqual(splitWords("เรียกว่าเปลือ"), ["เรียก", "ว่า", "เปลือ"]);
  assert.ok(splitWords("ณ วันนี้").length > 1);
});
