// node --test worker/test/reframe.test.mjs   (no packages needed)
import test from "node:test";
import assert from "node:assert/strict";
import { buildReframeFilter, displaySize, pinFrameRate, placeHook, wantsReframe } from "../src/lib/reframe.js";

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

test("the hook avoids captions, faces and the app's own buttons", () => {
  assert.equal(placeHook({}), 0.17);
  assert.equal(placeHook({ splitScreen: true, heads: [[0.5, 0.22, 0.3, 0.2], [0.5, 0.72, 0.3, 0.2]] }), 0.5);
  assert.ok(placeHook({ heads: [[0.5, 0.2, 0.4, 0.3]] }) > 0.5, "face at the top");
  assert.ok(placeHook({ captionPosition: "top" }) > 0.25, "captions at the top");
  for (const captionPosition of ["top", "middle", "bottom"]) {
    const y = placeHook({ captionPosition, heads: [[0.5, 0.35, 0.5, 0.4]] });
    assert.ok(y >= 0.15 && y <= 0.7, `${captionPosition}: ${y}`);
  }
});
