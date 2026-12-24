import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

/**
 * Speaker framing — the render side of modal/reframe.py.
 *
 * planReframe() asks the Python tracker where the crop window belongs in every
 * frame of the clip; buildReframeFilter() turns that plan into ffmpeg filters
 * that output an already-framed canvas-sized video. The rest of the render
 * graph (flip, color, b-roll, watermark, captions) runs on it unchanged.
 *
 * Tracking is an extra, never a requirement: with no tracker on this machine,
 * or on any error, the clip renders with the plain middle crop.
 */

const TRACK_TIMEOUT_MS = Number(process.env.REFRAME_TIMEOUT_MS) || 180_000;
const MAX_RUNS = 60;

/** A manual pan, zoom or rotation in the editor always wins over tracking. */
export function wantsReframe(spec) {
  return (
    spec.reframe !== "off" &&
    (spec.videoFit ?? "cover") === "cover" &&
    (Number(spec.videoScale) || 100) === 100 &&
    (Number(spec.videoX) || 0) === 0 &&
    (Number(spec.videoY) || 0) === 0 &&
    (Number(spec.videoRotate) || 0) === 0
  );
}

export function reframeAvailable() {
  return Boolean(process.env.REFRAME_SCRIPT);
}

const STANDARD_RATES = [
  [24000, 1001], [24, 1], [25, 1], [30000, 1001], [30, 1], [50, 1], [60000, 1001], [60, 1],
];

/** The tracker and the render must count the same frames, so pin one rate. */
export function pinFrameRate(raw) {
  const [n, d] = String(raw ?? "").split("/").map(Number);
  const rate = n / (d || 1);
  if (!Number.isFinite(rate) || rate < 10 || rate > 61) return { text: "30/1", value: 30 };
  for (const [a, b] of STANDARD_RATES) {
    if (Math.abs(rate - a / b) / rate < 0.0004) return { text: `${a}/${b}`, value: a / b };
  }
  for (const [a, b] of STANDARD_RATES) {
    if (Math.abs(rate - a / b) / rate < 0.01) return { text: `${a}/${b}`, value: a / b };
  }
  return { text: `${n}/${d || 1}`, value: rate };
}

/** Displayed size of the video: ffmpeg applies phone rotation by itself. */
export function displaySize(stream) {
  let width = Number(stream?.width) || 0;
  let height = Number(stream?.height) || 0;
  const [sn, sd] = String(stream?.sample_aspect_ratio ?? "1:1").split(":").map(Number);
  if (sn > 0 && sd > 0) width = Math.round((width * sn) / sd);
  const side = (stream?.side_data_list ?? []).find((s) => s?.rotation != null);
  const turn = Math.abs(Number(side?.rotation ?? stream?.tags?.rotate ?? stream?.rotation) || 0) % 180;
  return turn === 90 ? { width: height, height: width } : { width, height };
}

function runTracker(jobFile) {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.env.REFRAME_PYTHON || "python3", [process.env.REFRAME_SCRIPT, jobFile], {
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    proc.stderr.on("data", (c) => { stderr = (stderr + c).slice(-2000); });
    const timer = setTimeout(() => proc.kill("SIGKILL"), TRACK_TIMEOUT_MS);
    proc.on("error", (err) => { clearTimeout(timer); reject(err); });
    proc.on("close", (code, signal) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`tracker exited ${code ?? signal}: ${stderr.trim().slice(-400)}`));
    });
  });
}

/**
 * @param stream  the source's ffprobe video stream
 * @param cut     { filter, a, times } of the scene-cut graph, or null
 * @param hook    whether an opening hook will be drawn
 * @returns the plan plus source geometry, or null for "use the middle crop"
 */
export async function planReframe({ input, stream, seek, duration, cut, width, height, inputFlags = [], name, tmpDir, hook = false }) {
  const src = displaySize(stream);
  if (!src.width || !src.height) return null;
  // Already the right shape (a vertical phone video): nothing to crop, but the
  // opening hook still wants to know where the face is.
  const shaped = Math.abs(src.width / src.height / (width / height) - 1) < 0.02;
  if (shaped && !hook) return null;

  const fps = pinFrameRate(stream.avg_frame_rate);
  const jobFile = path.join(tmpDir, `reframe-${name}.json`);
  const planFile = path.join(tmpDir, `reframe-${name}.plan.json`);
  try {
    await fs.writeFile(jobFile, JSON.stringify({
      ffmpeg: process.env.FFMPEG_PATH_OVERRIDE || "ffmpeg",
      input: String(input),
      inputFlags,
      seek,
      duration: shaped ? Math.min(4, Number(duration)) : duration,
      // Same graph as the render, audio included: concat times each join by
      // its longest stream, so dropping the audio could shift a frame.
      cutFilter: cut ? cut.filter + (cut.a ? `;${cut.a}anullsink` : "") : null,
      cutTimes: cut?.times ?? [],
      srcW: src.width,
      srcH: src.height,
      canvasW: width,
      canvasH: height,
      fps: fps.text,
      fpsValue: fps.value,
      threads: Number(process.env.RENDER_THREADS) || 1,
      out: planFile,
    }));
    await runTracker(jobFile);
    const plan = JSON.parse(await fs.readFile(planFile, "utf8"));
    if (!Array.isArray(plan.shots) || plan.shots.length === 0) return null;
    if (shaped) return { heads: plan.heads, shots: [], src, fps };
    const count = {};
    for (const s of plan.shots) count[s.layout] = (count[s.layout] ?? 0) + 1;
    console.log(`[reframe] ${plan.frames} frames in ${plan.seconds}s — ${JSON.stringify(count)}`);
    return { ...plan, src, fps };
  } finally {
    await fs.rm(jobFile, { force: true });
    await fs.rm(planFile, { force: true });
  }
}

const even = (n) => Math.max(2, Math.round(n / 2) * 2);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/** The blurred-backdrop layout, same recipe as videoFit "contain". */
function fitChain(input, output, id, width, height) {
  const bw = Math.round(width / 8);
  const bh = Math.round(height / 8);
  return (
    `${input}split=2[bgs${id}][fgs${id}];` +
    `[bgs${id}]scale=${bw}:${bh}:force_original_aspect_ratio=increase:flags=lanczos,` +
    `crop=${bw}:${bh},boxblur=luma_radius=6:luma_power=2:chroma_radius=6:chroma_power=2,` +
    `eq=brightness=-0.07,scale=${width}:${height}:flags=bilinear,setsar=1[bg${id}];` +
    `[fgs${id}]scale=${width}:${height}:force_original_aspect_ratio=decrease:flags=lanczos,setsar=1[fg${id}];` +
    `[bg${id}][fg${id}]overlay=(W-w)/2:(H-h)/2,setsar=1,format=yuv420p${output}`
  );
}

/**
 * @returns { filter, out, commands: [{ file, text }] } — write each command
 *          file into the render's cwd before running ffmpeg; or null.
 */
export function buildReframeFilter(plan, { input, width, height, name }) {
  const { src, fps } = plan;
  // Neighbouring single-window shots share one crop that jumps between them.
  const runs = [];
  for (const shot of plan.shots) {
    const kind = shot.layout === "split" || shot.layout === "fit" ? shot.layout : "window";
    const prev = runs[runs.length - 1];
    if (kind === "window" && prev?.kind === "window") prev.shots.push(shot);
    else runs.push({ kind, shots: [shot] });
  }
  if (runs.length > MAX_RUNS) return null;

  const parts = [];
  const commands = [];
  const heads = runs.map((_, i) => `[rf${i}]`).join("");
  parts.push(
    `${input}fps=${fps.text},setsar=1${runs.length > 1 ? `,split=${runs.length}${heads}` : "[rf0]"}`
  );

  const cover = Math.max(width / src.width, height / src.height);
  runs.forEach((run, i) => {
    const from = run.shots[0].from;
    const last = i === runs.length - 1;
    const to = run.shots[run.shots.length - 1].to;
    // The last run stays open-ended so a rounding difference in the clip's
    // length can never drop its final frame.
    const trim = `trim=start_frame=${from}${last ? "" : `:end_frame=${to}`},setpts=PTS-STARTPTS`;
    const out = `[rs${i}]`;

    if (run.kind === "fit") {
      parts.push(`[rf${i}]${trim}[rt${i}]`);
      parts.push(fitChain(`[rt${i}]`, out, `r${i}`, width, height));
      return;
    }

    if (run.kind === "split") {
      const half = height / 2;
      const pane = (p) => {
        const w = even(clamp(p.w * src.width, 32, src.width));
        const h = even(clamp(p.h * src.height, 32, src.height));
        const x = even(clamp(p.x * src.width, 0, src.width - w) + 2) - 2;
        const y = even(clamp(p.y * src.height, 0, src.height - h) + 2) - 2;
        // Crop in storage pixels: iw/ih may differ from the displayed size.
        return (
          `crop=w='trunc(iw*${(w / src.width).toFixed(5)}/2)*2':h='trunc(ih*${(h / src.height).toFixed(5)}/2)*2'` +
          `:x='iw*${(x / src.width).toFixed(5)}':y='ih*${(y / src.height).toFixed(5)}',` +
          `scale=${width}:${half}:flags=lanczos,setsar=1`
        );
      };
      const [a, b] = run.shots[0].panes;
      parts.push(`[rf${i}]${trim},split=2[pa${i}][pb${i}]`);
      parts.push(`[pa${i}]${pane(a)}[qa${i}]`);
      parts.push(`[pb${i}]${pane(b)}[qb${i}]`);
      parts.push(`[qa${i}][qb${i}]vstack=inputs=2,setsar=1,format=yuv420p${out}`);
      return;
    }

    // window: scale to cover, then slide a canvas-sized crop over it.
    const sw = Math.max(width, even(src.width * cover));
    const sh = Math.max(height, even(src.height * cover));
    const at = (cx, cy) => [
      clamp(Math.round((cx * sw - width / 2) / 2) * 2, 0, sw - width),
      clamp(Math.round((cy * sh - height / 2) / 2) * 2, 0, sh - height),
    ];
    const moves = [];
    for (const shot of run.shots) {
      const steps = shot.layout === "follow" ? shot.path : [[shot.from, 0.5, 0.5]];
      for (const [frame, cx, cy] of steps) {
        const [x, y] = at(cx, cy);
        const prev = moves[moves.length - 1];
        if (!prev || prev.x !== x || prev.y !== y) moves.push({ frame, x, y });
      }
    }
    const target = `crop@rf${i}`;
    let cmd = "";
    if (moves.length > 1) {
      const file = `reframe-${name}-${i}.cmd`;
      // Half a frame early, so the command is in force when its frame arrives.
      const text = moves
        .slice(1)
        .map((m) => {
          const t = Math.max(0, (m.frame - from - 0.5) / fps.value).toFixed(5);
          return `${t} ${target} x ${m.x}, ${target} y ${m.y};`;
        })
        .join("\n");
      commands.push({ file, text: `${text}\n` });
      cmd = `,sendcmd=f=${file}`;
    }
    parts.push(
      `[rf${i}]${trim}${cmd},scale=${sw}:${sh}:flags=lanczos,` +
        `${target}=${width}:${height}:${moves[0].x}:${moves[0].y},setsar=1,format=yuv420p${out}`
    );
  });

  if (runs.length === 1) return { filter: parts.join(";\n"), out: "[rs0]", commands };
  parts.push(`${runs.map((_, i) => `[rs${i}]`).join("")}concat=n=${runs.length}:v=1:a=0[rfout]`);
  return { filter: parts.join(";\n"), out: "[rfout]", commands };
}

// ---- opening hook -----------------------------------------------------------
// frontend/lib/hook.ts previews with the same numbers; keep the two in step
// (worker/test/reframe.test.mjs compares them).

export const hookFontSize = (width, height) => (height > width ? 80 : 60);

// Kanit Bold's letter widths in 1/100 em: U+0020–007E, then Thai U+0E01–0E5B.
const LATIN = "21 25 41 72 56 78 68 21 37 37 45 46 25 46 20 48 67 37 53 54 55 53 59 50 61 59 20 25 54 45 54 51 76 75 65 61 68 55 54 66 69 28 45 69 53 78 69 71 62 71 64 56 56 69 75 90 76 71 58 38 50 38 53 52 29 57 61 51 61 56 39 57 61 33 36 61 32 87 61 61 61 61 41 49 38 61 63 79 62 65 50 33 24 33 54".split(" ").map(Number);
const THAI = "64 62 62 65 65 63 58 58 61 62 62 96 98 67 67 63 63 99 96 66 66 64 64 55 64 65 65 65 65 74 74 67 64 64 51 64 61 67 54 68 66 63 62 81 60 64 60 33 0 45 45 0 0 0 0 0 0 0 47 47 47 47 65 33 61 35 32 33 45 65 0 0 0 0 0 0 0 0 59 61 64 73 66 62 62 64 85 63 75 93 116".split(" ").map(Number);
const letterWidth = (ch) => {
  const c = ch.codePointAt(0);
  if (MARK.test(ch)) return 0;
  return (LATIN[c - 0x20] ?? THAI[c - 0xe01] ?? (c >= 0x2e80 ? 100 : 80)) / 100;
};
const MARK = new RegExp("\\p{M}", "u"); // sits on the letter before it
/** Width in em, by Kanit's letters; close enough for the other caption fonts. */
export const textWidthEm = (text) => Array.from(text).reduce((sum, ch) => sum + letterWidth(ch), 0);
const NO_SPACES = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff]/;

/**
 * The hook split into evenly long lines. The editor and the renderer both draw
 * exactly these, because neither breaks lines the same way on its own, and the
 * renderer never breaks Thai, which has no spaces between words.
 */
export function hookLines(text, width, height) {
  const em = hookFontSize(width, height) / 1.58;
  const measure = (s) => Array.from(s).reduce((sum, ch) => sum + letterWidth(ch) * em, 0);
  const limit = width * 0.76;
  const split = (s, granularity) => Array.from(new Intl.Segmenter("th", { granularity }).segment(s));
  const units = [];
  let prevWord = false;
  for (const { segment, isWordLike } of split(text.replace(/\s+/g, " ").trim(), "word")) {
    const last = units.length - 1;
    const breakable = last < 0 || units[last].endsWith(" ") || (prevWord && isWordLike && NO_SPACES.test(segment));
    // A single word wider than the screen has to split somewhere.
    if (measure(segment) > limit) {
      for (const { segment: g } of split(segment, "grapheme")) units.push(g);
    } else if (breakable) units.push(segment);
    else units[last] += segment;
    prevWord = Boolean(isWordLike);
  }
  const fill = (units, max) => {
    const lines = [""];
    for (const unit of units) {
      const last = lines.length - 1;
      if (lines[last] && measure((lines[last] + unit).trimEnd()) > max) lines.push(unit);
      else lines[last] += unit;
    }
    return lines.map((l) => l.trim());
  };
  // Fewest lines that fit, then the narrowest width that still needs no more.
  const count = fill(units, limit).length;
  const even = (from) => {
    for (let max = limit * 0.3; max < limit + 1; max += limit * 0.02) {
      const lines = fill(from, Math.min(max, limit));
      if (lines.length === count && lines.every((l) => measure(l) <= limit)) return lines;
    }
    return null;
  };
  // Breaking at a space beats guessing where a Thai word ends, and lets people
  // choose the break by typing one.
  const phrases = [];
  for (const unit of units) {
    if (!phrases.length || phrases[phrases.length - 1].endsWith(" ")) phrases.push(unit);
    else phrases[phrases.length - 1] += unit;
  }
  return even(phrases) ?? even(units) ?? fill(units, limit);
}

/** Half the block's height as a share of the canvas. */
export function hookHalf(text, width, height) {
  const size = hookFontSize(width, height);
  return (hookLines(text, width, height).length * size + 2 * Math.round(size * 0.24)) / 2 / height;
}

/** clips.hook_style → safe numbers; both fades always fit the time on screen. */
export function normalizeHookStyle(raw) {
  const num = (v, min, max, fallback) =>
    v == null || v === "" || !Number.isFinite(Number(v)) ? fallback : Math.min(max, Math.max(min, Number(v)));
  const seconds = num(raw?.seconds, 1, 10, 3);
  const maxFade = Math.min(2, seconds / 2);
  return {
    seconds,
    fade_in: num(raw?.fade_in, 0, maxFade, 0),
    fade_out: num(raw?.fade_out, 0, maxFade, Math.min(maxFade, 0.2)),
    y: raw?.y == null ? null : num(raw.y, 5, 95, 17),
  };
}

/**
 * Vertical center (0..1) for the hook while the user hasn't placed it: near
 * the top, unless that lands on the captions or on somebody's head. TikTok,
 * Reels and Shorts cover about the top 9% and the bottom 22%.
 */
export function placeHook({ heads = [], splitScreen = false, captionPosition = "bottom", captionY = null, half = 0.052 }) {
  const captions =
    captionY != null ? [captionY / 100 - 0.07, captionY / 100 + 0.07]
    : captionPosition === "top" ? [0.06, 0.22]
    : captionPosition === "middle" ? [0.41, 0.59]
    : [0.8, 1];
  const overlap = (a, b) => Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0]));
  const home = splitScreen ? 0.5 : 0.17;
  let best = home;
  let bestCost = Infinity;
  for (let i = 0; i <= 100; i++) {
    const y = 0.09 + half + (i / 100) * (0.78 - 0.09 - 2 * half);
    const band = [y - half, y + half];
    // The detector's box runs from forehead to chin, so add the hair above it.
    const onHeads = heads.reduce(
      (sum, [, cy, , h]) => sum + overlap(band, [cy - h / 2, cy + h / 2]) * 10 + overlap(band, [cy - h * 0.9, cy - h / 2]) * 6,
      0
    ) / (heads.length || 1);
    const cost = overlap(band, captions) * 20 + onHeads + Math.abs(y - home) * 0.15;
    if (cost < bestCost - 1e-9) { bestCost = cost; best = y; }
  }
  return best;
}
