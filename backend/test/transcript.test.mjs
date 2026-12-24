// Run with: npm test --workspace backend
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPdf, groupParagraphs } from "../src/lib/transcript-export.js";

const say = (words) => ({ words: words.map((word, i) => ({ word, start: i, end: i + 1 })) });
const project = (words) => ({ title: "ทดสอบ", transcript_json: say(words) });

test("transcripts join words the way the language is written", () => {
  assert.equal(groupParagraphs(say(["Hello", "there."]))[0].text, "Hello there.");
  assert.equal(groupParagraphs(say(["ผม", "ใช้", "iPhone", "ครับ ", "ดี", "มาก "]))[0].text, "ผมใช้ iPhone ครับ ดีมาก");
});

test("a Thai transcript PDF carries a font with Thai letters", async () => {
  assert.match((await buildPdf(project(["สวัสดี", "ครับ"]))).toString("latin1"), /Sarabun/);
});
