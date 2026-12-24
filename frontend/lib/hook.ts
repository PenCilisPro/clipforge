/**
 * The opening hook's timing and placement, as the editor previews it.
 *
 * The renderer (worker/src/lib/reframe.js + localRender.js) uses the same
 * numbers; worker/test/reframe.test.mjs fails if the two drift apart.
 */
export interface HookStyle {
  /** Seconds on screen, fades included. */
  seconds: number;
  fade_in: number;
  fade_out: number;
  /** Block center as % of the canvas height; null = placed automatically. */
  y: number | null;
}

export const HOOK_DEFAULTS: HookStyle = { seconds: 3, fade_in: 0, fade_out: 0.2, y: null };
export const HOOK_LIMITS = { minSeconds: 1, maxSeconds: 10, maxFade: 2 };

const num = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Number(v);
  return v == null || v === "" || !Number.isFinite(n) ? fallback : Math.min(max, Math.max(min, n));
};

/** Fill gaps and keep both fades inside the time on screen. */
export function normalizeHookStyle(raw: Partial<HookStyle> | null | undefined): HookStyle {
  const seconds = num(raw?.seconds, HOOK_LIMITS.minSeconds, HOOK_LIMITS.maxSeconds, HOOK_DEFAULTS.seconds);
  const maxFade = Math.min(HOOK_LIMITS.maxFade, seconds / 2);
  return {
    seconds,
    fade_in: num(raw?.fade_in, 0, maxFade, HOOK_DEFAULTS.fade_in),
    fade_out: num(raw?.fade_out, 0, maxFade, Math.min(maxFade, HOOK_DEFAULTS.fade_out)),
    y: raw?.y == null ? null : num(raw.y, 5, 95, 17),
  };
}

/** 0..1 at `t` seconds into the finished clip. */
export function hookOpacity(style: HookStyle, t: number, clipSeconds: number): number {
  const end = Math.min(style.seconds, clipSeconds);
  if (t < 0 || t >= end) return 0;
  const rise = style.fade_in > 0 ? t / style.fade_in : 1;
  const fall = style.fade_out > 0 ? (end - t) / style.fade_out : 1;
  return Math.max(0, Math.min(1, rise, fall));
}

/** Text size in px on the output canvas. */
export const hookFontSize = (width: number, height: number) => (height > width ? 80 : 60);

// Kanit Bold's letter widths in 1/100 em: U+0020–007E, then Thai U+0E01–0E5B.
const LATIN = "21 25 41 72 56 78 68 21 37 37 45 46 25 46 20 48 67 37 53 54 55 53 59 50 61 59 20 25 54 45 54 51 76 75 65 61 68 55 54 66 69 28 45 69 53 78 69 71 62 71 64 56 56 69 75 90 76 71 58 38 50 38 53 52 29 57 61 51 61 56 39 57 61 33 36 61 32 87 61 61 61 61 41 49 38 61 63 79 62 65 50 33 24 33 54".split(" ").map(Number);
const THAI = "64 62 62 65 65 63 58 58 61 62 62 96 98 67 67 63 63 99 96 66 66 64 64 55 64 65 65 65 65 74 74 67 64 64 51 64 61 67 54 68 66 63 62 81 60 64 60 33 0 45 45 0 0 0 0 0 0 0 47 47 47 47 65 33 61 35 32 33 45 65 0 0 0 0 0 0 0 0 59 61 64 73 66 62 62 64 85 63 75 93 116".split(" ").map(Number);
const letterWidth = (ch: string) => {
  const c = ch.codePointAt(0)!;
  if (MARK.test(ch)) return 0;
  return (LATIN[c - 0x20] ?? THAI[c - 0xe01] ?? (c >= 0x2e80 ? 100 : 80)) / 100;
};
const MARK = new RegExp("\\p{M}", "u"); // sits on the letter before it
const NO_SPACES = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff]/;

/**
 * The hook split into evenly long lines. The editor and the renderer both draw
 * exactly these, because neither breaks lines the same way on its own, and the
 * renderer never breaks Thai, which has no spaces between words.
 */
export function hookLines(text: string, width: number, height: number): string[] {
  const em = hookFontSize(width, height) / 1.58;
  const measure = (s: string) => Array.from(s).reduce((sum, ch) => sum + letterWidth(ch) * em, 0);
  const limit = width * 0.76;
  const split = (s: string, granularity: "word" | "grapheme") => Array.from(new Intl.Segmenter("th", { granularity }).segment(s));
  const units: string[] = [];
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
  const fill = (units: string[], max: number) => {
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
  const even = (from: string[]) => {
    for (let max = limit * 0.3; max < limit + 1; max += limit * 0.02) {
      const lines = fill(from, Math.min(max, limit));
      if (lines.length === count && lines.every((l) => measure(l) <= limit)) return lines;
    }
    return null;
  };
  // Breaking at a space beats guessing where a Thai word ends, and lets people
  // choose the break by typing one.
  const phrases: string[] = [];
  for (const unit of units) {
    if (!phrases.length || phrases[phrases.length - 1].endsWith(" ")) phrases.push(unit);
    else phrases[phrases.length - 1] += unit;
  }
  return even(phrases) ?? even(units) ?? fill(units, limit);
}

/** Half the block's height, as a share of the canvas. */
export function hookHalf(text: string, width: number, height: number): number {
  const size = hookFontSize(width, height);
  return (hookLines(text, width, height).length * size + 2 * Math.round(size * 0.24)) / 2 / height;
}

/** Automatic height when no tracker has seen the clip: clear of captions and app buttons. */
export function autoHookY(half: number, captionPosition: string, captionY: number | null): number {
  const captions =
    captionY != null ? [captionY / 100 - 0.07, captionY / 100 + 0.07]
    : captionPosition === "top" ? [0.06, 0.22]
    : captionPosition === "middle" ? [0.41, 0.59]
    : [0.8, 1];
  let best = 0.17;
  let bestCost = Infinity;
  for (let i = 0; i <= 100; i++) {
    const y = 0.09 + half + (i / 100) * (0.78 - 0.09 - 2 * half);
    const over = Math.max(0, Math.min(y + half, captions[1]) - Math.max(y - half, captions[0]));
    const cost = over * 20 + Math.abs(y - 0.17) * 0.15;
    if (cost < bestCost - 1e-9) {
      bestCost = cost;
      best = y;
    }
  }
  return best;
}
