// node --test worker/test/reframe.test.mjs   (Node 22.18+, no packages needed)
import test from "node:test";
import assert from "node:assert/strict";
import {
  buildReframeFilter, displaySize, hookFontSize, hookHalf, hookLines, normalizeHookStyle, pinFrameRate, placeHook, wantsReframe,
} from "../src/lib/reframe.js";
import * as editor from "../../frontend/lib/hook.ts";

const HD = { src: { width: 1920, height: 1080 }, fps: { text: "25/1", value: 25 } };
const build = (shots) =>
  buildReframeFilter({ ...HD, shots }, { input: "[0:v]", width: 1080, height: 1920, name: "t" });

test("a manual pan, zoom, rotation or layout switches tracking off", () => {
  assert.equal(wantsReframe({}), true);
  for (const manual of [
    { reframe: "off" }, { videoScale: 140 }, { videoX: 5 }, { videoY: -3 }, { videoRotate: 90 }, { videoFit: "contain" },
  ]) assert.equal(wantsReframe(manual), false, JSON.stringify(manual));
});

test("a still camera needs no commands and centers on the speaker", () => {
  const out = build([{ from: 0, to: 100, layout: "follow", path: [[0, 0.7, 0.5]] }]);
  assert.equal(out.commands.length, 0);
  // 1080 high → 1920 high makes the frame 3414 wide; 0.7 of it minus half a canvas.
  assert.match(out.filter, /scale=3414:1920.*crop@rf0=1080:1920:1850:0/);
});

test("the window never leaves the picture", () => {
  const out = build([{ from: 0, to: 9, layout: "follow", path: [[0, 0.99, 0.5], [5, 0.01, 0.5]] }]);
  assert.match(out.filter, /crop@rf0=1080:1920:2334:0/);
  assert.match(out.commands[0].text, /^0\.18000 crop@rf0 x 0, crop@rf0 y 0;/);
});

test("layout changes are trimmed on exact frames and joined in order", () => {
  const pane = { x: 0, y: 0, w: 0.4, h: 0.63 };
  const out = build([
    { from: 0, to: 50, layout: "center" },
    { from: 50, to: 80, layout: "split", panes: [pane, { ...pane, x: 0.6 }] },
    { from: 80, to: 120, layout: "fit" },
  ]);
  assert.match(out.filter, /start_frame=0:end_frame=50/);
  assert.match(out.filter, /start_frame=50:end_frame=80/);
  assert.match(out.filter, /start_frame=80,/);
  assert.match(out.filter, /\[rs0\]\[rs1\]\[rs2\]concat=n=3/);
});

test("frame rates are pinned to a standard one", () => {
  assert.equal(pinFrameRate("30000/1001").text, "30000/1001");
  assert.equal(pinFrameRate("24000/1001").text, "24000/1001");
  assert.equal(pinFrameRate("2997/100").text, "30000/1001");
  assert.equal(pinFrameRate("0/0").text, "30/1");
  assert.equal(pinFrameRate("1000/1").text, "30/1");
});

test("rotated phone video reports its displayed size", () => {
  assert.deepEqual(displaySize({ width: 1920, height: 1080, side_data_list: [{ rotation: -90 }] }), { width: 1080, height: 1920 });
  assert.deepEqual(displaySize({ width: 1440, height: 1080, sample_aspect_ratio: "4:3" }), { width: 1920, height: 1080 });
});

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.02, `${msg ?? ""} got ${a}, wanted about ${b}`);

test("the hook sits near the top until something is in the way", () => {
  near(placeHook({}), 0.17);
  near(placeHook({ splitScreen: true, heads: [[0.5, 0.22, 0.3, 0.2], [0.5, 0.72, 0.3, 0.2]] }), 0.5);
  assert.ok(placeHook({ captionPosition: "top" }) > 0.25);
});

test("the hook stays off heads, hair included", () => {
  // A close-up: forehead to chin fills 18% to 62% of the frame.
  const y = placeHook({ heads: [[0.5, 0.4, 0.8, 0.44]] });
  assert.ok(y - 0.052 >= 0.62, `below the chin, got ${y}`);
  // A smaller face lower down leaves the top free.
  near(placeHook({ heads: [[0.5, 0.5, 0.3, 0.2]] }), 0.17);
});

test("the hook always stays inside the area the apps leave free", () => {
  for (const captionPosition of ["top", "middle", "bottom"]) {
    for (const cy of [0.2, 0.35, 0.5, 0.7]) {
      const y = placeHook({ captionPosition, heads: [[0.5, cy, 0.6, 0.4]] });
      assert.ok(y - 0.052 >= 0.089 && y + 0.052 <= 0.781, `${captionPosition} ${cy}: ${y}`);
    }
  }
});

test("hook timing defaults to 3 seconds and fades never outlast it", () => {
  assert.deepEqual(normalizeHookStyle(null), { seconds: 3, fade_in: 0, fade_out: 0.2, y: null });
  assert.deepEqual(normalizeHookStyle({ seconds: 1, fade_in: 2, fade_out: 2, y: 40 }), { seconds: 1, fade_in: 0.5, fade_out: 0.5, y: 40 });
  assert.equal(normalizeHookStyle({ seconds: 99 }).seconds, 10);
});

test("hook lines are even, lose no letters and break Thai between words", () => {
  assert.deepEqual(hookLines("She waited ten years to say this out loud", 1080, 1920), ["She waited ten years", "to say this out loud"]);
  assert.deepEqual(hookLines("Short one", 1080, 1920), ["Short one"]);
  const thai = "ทำไมเธอถึงรอมานานสิบปีกว่าจะกล้าพูดเรื่องนี้ออกมา";
  const lines = hookLines(thai, 1080, 1920);
  assert.equal(lines.length, 2);
  assert.equal(lines.join(""), thai);
  assert.equal(hookLines("x".repeat(80), 1080, 1920).join(""), "x".repeat(80));
  assert.deepEqual(hookLines("", 1080, 1920), [""]);
});

test("the editor previews exactly what the renderer draws", () => {
  for (const raw of [null, {}, { seconds: 1, fade_in: 2 }, { seconds: 7.5, fade_in: 0.4, fade_out: 1.9, y: 3 }, { seconds: "x", y: null }]) {
    assert.deepEqual(editor.normalizeHookStyle(raw), normalizeHookStyle(raw));
  }
  for (const text of ["Short", "A hook that runs over two lines easily", "x".repeat(80), "ทำไมเธอถึงรอมานานสิบปี กว่าจะกล้าพูดเรื่องนี้ออกมา?"]) {
    for (const [w, h] of [[1080, 1920], [1080, 1080], [1920, 1080]]) {
      assert.equal(editor.hookFontSize(w, h), hookFontSize(w, h));
      assert.deepEqual(editor.hookLines(text, w, h), hookLines(text, w, h));
      const half = hookHalf(text, w, h);
      assert.equal(editor.hookHalf(text, w, h), half);
      for (const captionPosition of ["top", "middle", "bottom"]) {
        for (const captionY of [null, 20, 60]) {
          assert.equal(editor.autoHookY(half, captionPosition, captionY), placeHook({ captionPosition, captionY, half }));
        }
      }
    }
  }
});
