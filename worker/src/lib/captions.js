/**
 * HTML caption rendering.
 *
 * Shotstack's native `caption` asset accepts no styling on the stage API and
 * ignores timeline fonts, and — critically — the FIRST track in the timeline
 * is the TOPMOST layer (probe-verified), so captions must sit before the
 * video track or a full-screen clip covers them.
 *
 * We therefore render each caption cue as an HTML text clip with a real font
 * file (timeline.fonts expects { src: <ttf url> } entries — CSS like
 * fonts.cdnfonts.com is ignored and falls back to a generic sans).
 *
 * Stage renderer CSS subset (probe-verified by inspecting rendered frames):
 * SUPPORTED — font-family/size/weight, color, solid + rgba backgrounds,
 * padding, border-radius, display:inline-block, text-align, text-transform,
 * letter-spacing. IGNORED — text-shadow, -webkit-text-stroke, border,
 * filter/drop-shadow, <style> blocks / keyframe animations. Template styles
 * therefore use colored text + rounded boxes only.
 *
 * Word-sync highlighting: cues that carry word timings ({words:[{text,start,
 * end}]}) render as one clip per word (≤ MAX_WORD_CLIPS per video — 250+
 * clips validated on stage), swapping which word wears the accent color.
 * Cues without timings fall back to one static clip per cue.
 */

import { splitWords, wordGap } from "./captionText.js";

// All URLs verified reachable; families match the fonts' internal name tables.
export const CAPTION_FONTS = {
  anton: {
    family: "Anton",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/anton/Anton-Regular.ttf",
    label: "Anton",
  },
  "bebas-neue": {
    family: "Bebas Neue",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/bebasneue/BebasNeue-Regular.ttf",
    label: "Bebas Neue",
  },
  "archivo-black": {
    family: "Archivo Black",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/archivoblack/ArchivoBlack-Regular.ttf",
    label: "Archivo Black",
  },
  poppins: {
    family: "Poppins",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/poppins/Poppins-Bold.ttf",
    label: "Poppins Bold",
  },
  bangers: {
    family: "Bangers",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/bangers/Bangers-Regular.ttf",
    label: "Bangers",
  },
  "luckiest-guy": {
    family: "Luckiest Guy",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/apache/luckiestguy/LuckiestGuy-Regular.ttf",
    label: "Luckiest Guy",
  },
  "titan-one": {
    family: "Titan One",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/titanone/TitanOne-Regular.ttf",
    label: "Titan One",
  },
  "russo-one": {
    family: "Russo One",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/russoone/RussoOne-Regular.ttf",
    label: "Russo One",
  },
  righteous: {
    family: "Righteous",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/righteous/Righteous-Regular.ttf",
    label: "Righteous",
  },
  "permanent-marker": {
    family: "Permanent Marker",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/apache/permanentmarker/PermanentMarker-Regular.ttf",
    label: "Permanent Marker",
  },
  lato: {
    family: "Lato",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/lato/Lato-Black.ttf",
    label: "Lato Black",
  },
  bungee: {
    family: "Bungee",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/bungee/Bungee-Regular.ttf",
    label: "Bungee",
  },
  "alfa-slab-one": {
    family: "Alfa Slab One",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/alfaslabone/AlfaSlabOne-Regular.ttf",
    label: "Alfa Slab One",
  },
  "black-ops-one": {
    family: "Black Ops One",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/blackopsone/BlackOpsOne-Regular.ttf",
    label: "Black Ops One",
  },
  pacifico: {
    family: "Pacifico",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/pacifico/Pacifico-Regular.ttf",
    label: "Pacifico",
  },
  lobster: {
    family: "Lobster",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/lobster/Lobster-Regular.ttf",
    label: "Lobster",
  },
  "kanit": {
    family: "Kanit",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/kanit/Kanit-Bold.ttf",
    label: "Kanit Bold",
  },
  "prompt": {
    family: "Prompt",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/prompt/Prompt-Bold.ttf",
    label: "Prompt Bold",
  },
  "mitr": {
    family: "Mitr",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/mitr/Mitr-Bold.ttf",
    label: "Mitr Bold",
  },
  "lilita-one": {
    family: "Lilita One",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/lilitaone/LilitaOne-Regular.ttf",
    label: "Lilita One",
  },
  "chewy": {
    family: "Chewy",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/apache/chewy/Chewy-Regular.ttf",
    label: "Chewy",
  },
  "staatliches": {
    family: "Staatliches",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/staatliches/Staatliches-Regular.ttf",
    label: "Staatliches",
  },
  "rubik-mono-one": {
    family: "Rubik Mono One",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/rubikmonoone/RubikMonoOne-Regular.ttf",
    label: "Rubik Mono One",
  },
  "passion-one": {
    family: "Passion One",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/passionone/PassionOne-Regular.ttf",
    label: "Passion One",
  },
  "dela-gothic-one": {
    family: "Dela Gothic One",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/delagothicone/DelaGothicOne-Regular.ttf",
    label: "Dela Gothic One",
  },
  "sigmar-one": {
    family: "Sigmar One",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/sigmarone/SigmarOne-Regular.ttf",
    label: "Sigmar One",
  },
  "abril-fatface": {
    family: "Abril Fatface",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/abrilfatface/AbrilFatface-Regular.ttf",
    label: "Abril Fatface",
  },
  "shrikhand": {
    family: "Shrikhand",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/shrikhand/Shrikhand-Regular.ttf",
    label: "Shrikhand",
  },
  "press-start-2p": {
    family: "Press Start 2P",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/pressstart2p/PressStart2P-Regular.ttf",
    label: "Press Start 2P",
  },
  "monoton": {
    family: "Monoton",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/monoton/Monoton-Regular.ttf",
    label: "Monoton",
  },
  "caveat-brush": {
    family: "Caveat Brush",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/caveatbrush/CaveatBrush-Regular.ttf",
    label: "Caveat Brush",
  },
  "special-elite": {
    family: "Special Elite",
    src: "https://cdn.jsdelivr.net/gh/google/fonts@main/apache/specialelite/SpecialElite-Regular.ttf",
    label: "Special Elite",
  },
};

/** The caption fonts that contain Thai letters; the others would draw boxes. */
const THAI_FONTS = new Set(["kanit", "prompt", "mitr"]);
export function fontForText(key, text) {
  return /[\u0E00-\u0E7F]/.test(String(text ?? "")) && !THAI_FONTS.has(key) ? "kanit" : key;
}

export function captionFont(key) {
  return CAPTION_FONTS[key] ?? CAPTION_FONTS.anton;
}

/**
 * Resolve the caption font size in px: an explicit clip-level size
 * (clips.caption_size, 0 = template default) wins over the template's own
 * size. Used by every provider so the editor's SIZE control renders
 * consistently.
 */
export function resolveCaptionFontSize(style, sizeOverride) {
  const def = RENDER_STYLES[style] ?? RENDER_STYLES.classic;
  const size = Number(sizeOverride);
  if (Number.isFinite(size) && size > 0) return Math.min(Math.round(size), 200);
  return def.fontSize;
}

/**
 * Vertical caption placement → per-provider geometry, shared so all three
 * render providers land the caption block in the same spot:
 *   bottom: 8% above the bottom edge (the historical default)
 *   top:    8% below the top edge
 *   middle: vertically centered
 */
export function captionPlacement(position) {
  switch (position) {
    case "top":
      return { anchor: "top", offset: 0.08 };
    case "middle":
      return { anchor: "center", offset: 0 };
    default:
      return { anchor: "bottom", offset: 0.08 };
  }
}

/**
 * Scale the inline `font-size:NNpx` declarations in a caption template's HTML
 * to the resolved size. The templates hardcode their px sizes; regex
 * substitution keeps them the single source of typography truth.
 */
export function applyCaptionSize(html, fontSize) {
  return String(html).replace(/font-size:\s*\d+px/g, `font-size:${Math.round(fontSize)}px`);
}

/**
 * px geometry of the caption templates on the 1080-wide canvas, shared by the
 * cloud renderer (Creatomate text elements) and the local ffmpeg provider
 * (ASS styles). The HTML templates in STYLES above were tuned for Shotstack's
 * stage CSS subset; these carry the same look.
 */
export const RENDER_STYLES = {
  classic: { fontSize: 64, color: "#ffffff", accent: "color", accentColor: "#ff5d1c" },
  karaoke: {
    fontSize: 60,
    color: "#ffffff",
    accent: "dim",
    background: "rgba(255,93,28,0.92)",
    backgroundXPct: "3%",
    backgroundYPct: "5%",
    radiusPct: "2%",
  },
  "bold-pop": {
    fontSize: 68,
    color: "#ffffff",
    accent: "color",
    accentColor: "#ff5d1c",
    uppercase: true,
    letterSpacingPct: "1.5%",
    lineHeightPct: "110%",
    background: "rgba(0,0,0,0.78)",
    backgroundXPct: "3%",
    backgroundYPct: "5%",
    radiusPct: "1.5%",
  },
  neon: {
    fontSize: 60,
    color: "#67e8f9",
    accent: "color",
    accentColor: "#ffffff",
    letterSpacingPct: "3.3%",
    background: "rgba(3,28,41,0.85)",
    backgroundXPct: "3%",
    backgroundYPct: "5%",
    radiusPct: "2%",
  },
  meme: {
    fontSize: 64,
    color: "#ffffff",
    accent: "color",
    accentColor: "#ff5d1c",
    uppercase: true,
    background: "#000000",
    backgroundXPct: "2.5%",
    backgroundYPct: "4.5%",
    radiusPct: "1.5%",
  },
  "green-screen": {
    fontSize: 64,
    color: "#ffffff",
    accent: "dim",
    uppercase: true,
    background: "rgba(22,163,74,0.95)",
    backgroundXPct: "3%",
    backgroundYPct: "5%",
    radiusPct: "1.5%",
  },
  highlighter: {
    fontSize: 60,
    color: "#111827",
    accent: "dim",
    lineHeightPct: "120%",
    background: "#facc15",
    backgroundXPct: "2.5%",
    backgroundYPct: "4.5%",
    radiusPct: "1.5%",
  },
  ocean: {
    fontSize: 62,
    color: "#e0f2fe",
    accent: "dim",
    letterSpacingPct: "1.6%",
    background: "rgba(29,78,216,0.85)",
    backgroundXPct: "3%",
    backgroundYPct: "5%",
    radiusPct: "2%",
  },
  bubblegum: {
    fontSize: 62,
    color: "#ffffff",
    accent: "dim",
    background: "rgba(236,72,153,0.92)",
    backgroundXPct: "3%",
    backgroundYPct: "5%",
    radiusPct: "2%",
  },
  royal: {
    fontSize: 62,
    color: "#ffffff",
    accent: "dim",
    uppercase: true,
    letterSpacingPct: "1.6%",
    background: "rgba(124,58,237,0.9)",
    backgroundXPct: "3%",
    backgroundYPct: "5%",
    radiusPct: "2%",
  },
  "minimal-mono": {
    fontSize: 56,
    color: "#e5e7eb",
    accent: "color",
    accentColor: "#ff5d1c",
    uppercase: true,
    letterSpacingPct: "5.4%",
    lineHeightPct: "120%",
  },
};

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

// Each template = container markup + the accent applied to the currently-
// spoken word. `render(family, inner, textColor)` keeps the static (no-accent)
// output byte-identical to the original templates. `underlay(family, text,
// color)` reproduces the exact same typography and padding WITHOUT the
// background — used for the stroke/shadow underlay tracks (the stage renderer
// ignores text-shadow/-webkit-text-stroke, so effects are layered clips
// beneath the caption track: verified mechanics — track order, clip offset,
// clip opacity).
//
// `color` is the template's default text color; callers pass the user-chosen
// caption_color instead unless it is '#ffffff', which keeps the template
// default (white is a poor choice on light templates like highlighter).
const STYLES = {
  classic: {
    color: "#ffffff",
    accent: "color:#ff5d1c",
    render: (family, inner, tc) =>
      `<div style="font-family:'${family}';font-size:64px;line-height:1.15;font-weight:700;color:${tc};text-align:center;text-shadow:0 3px 10px rgba(0,0,0,.9),0 0 4px rgba(0,0,0,.8);padding:0 12px;">${inner}</div>`,
    underlay: (family, text, color) =>
      `<div style="font-family:'${family}';font-size:64px;line-height:1.15;font-weight:700;color:${color};text-align:center;padding:0 12px;">${text}</div>`,
  },
  karaoke: {
    color: "#ffffff",
    accent: "background:#ffffff;color:#ff5d1c;padding:0 8px;border-radius:8px;",
    render: (family, inner, tc) =>
      `<div style="font-family:'${family}';font-size:60px;line-height:1.15;font-weight:800;color:${tc};background:rgba(255,93,28,.92);padding:14px 30px;border-radius:16px;text-align:center;">${inner}</div>`,
    underlay: (family, text, color) =>
      `<div style="font-family:'${family}';font-size:60px;line-height:1.15;font-weight:800;color:${color};padding:14px 30px;text-align:center;">${text}</div>`,
  },
  "bold-pop": {
    color: "#ffffff",
    accent: "color:#ff5d1c",
    render: (family, inner, tc) =>
      `<div style="font-family:'${family}';font-size:68px;line-height:1.1;font-weight:900;color:${tc};background:rgba(0,0,0,.78);padding:16px 30px;border-radius:14px;text-transform:uppercase;letter-spacing:1px;text-align:center;">${inner}</div>`,
    underlay: (family, text, color) =>
      `<div style="font-family:'${family}';font-size:68px;line-height:1.1;font-weight:900;color:${color};padding:16px 30px;text-transform:uppercase;letter-spacing:1px;text-align:center;">${text}</div>`,
  },
  // Neon sign: light-cyan text on a dark translucent slab (glow effects are
  // ignored by the stage renderer — see capability notes above).
  neon: {
    color: "#67e8f9",
    accent: "color:#ffffff",
    render: (family, inner, tc) =>
      `<div style="font-family:'${family}';font-size:60px;line-height:1.15;font-weight:800;color:${tc};background:rgba(3,28,41,.85);padding:14px 30px;border-radius:16px;letter-spacing:2px;text-align:center;">${inner}</div>`,
    underlay: (family, text, color) =>
      `<div style="font-family:'${family}';font-size:60px;line-height:1.15;font-weight:800;color:${color};padding:14px 30px;letter-spacing:2px;text-align:center;">${text}</div>`,
  },
  // Meme look without text-stroke (unsupported): heavy uppercase white on a
  // solid black chip that hugs the text.
  meme: {
    color: "#ffffff",
    accent: "color:#ff5d1c",
    render: (family, inner, tc) =>
      `<div style="text-align:center;"><span style="font-family:'${family}';font-size:64px;line-height:1.15;font-weight:900;color:${tc};background:#000000;padding:12px 28px;border-radius:10px;display:inline-block;text-transform:uppercase;">${inner}</span></div>`,
    underlay: (family, text, color) =>
      `<div style="text-align:center;"><span style="font-family:'${family}';font-size:64px;line-height:1.15;font-weight:900;color:${color};padding:12px 28px;display:inline-block;text-transform:uppercase;">${text}</span></div>`,
  },
  // Green-screen look (chroma-key friendly): white text on a solid green box.
  "green-screen": {
    color: "#ffffff",
    accent: "background:#000000;color:#ffffff;padding:0 8px;border-radius:8px;",
    render: (family, inner, tc) =>
      `<div style="font-family:'${family}';font-size:64px;line-height:1.15;font-weight:900;color:${tc};background:rgba(22,163,74,.95);padding:14px 30px;border-radius:14px;text-transform:uppercase;text-align:center;">${inner}</div>`,
    underlay: (family, text, color) =>
      `<div style="font-family:'${family}';font-size:64px;line-height:1.15;font-weight:900;color:${color};padding:14px 30px;text-transform:uppercase;text-align:center;">${text}</div>`,
  },
  // Marker highlight: near-black text on a highlighter-yellow box.
  highlighter: {
    color: "#111827",
    accent: "background:#111111;color:#facc15;padding:0 8px;border-radius:8px;",
    render: (family, inner, tc) =>
      `<div style="text-align:center;"><span style="font-family:'${family}';font-size:60px;line-height:1.2;font-weight:800;color:${tc};background:#facc15;padding:12px 26px;border-radius:10px;display:inline-block;">${inner}</span></div>`,
    underlay: (family, text, color) =>
      `<div style="text-align:center;"><span style="font-family:'${family}';font-size:60px;line-height:1.2;font-weight:800;color:${color};padding:12px 26px;display:inline-block;">${text}</span></div>`,
  },
  // Deep-sea slab: ice-white text on a deep blue slab.
  ocean: {
    color: "#e0f2fe",
    accent: "background:#ffffff;color:#1d4ed8;padding:0 8px;border-radius:8px;",
    render: (family, inner, tc) =>
      `<div style="font-family:'${family}';font-size:62px;line-height:1.15;font-weight:800;color:${tc};background:rgba(29,78,216,.85);padding:14px 30px;border-radius:16px;letter-spacing:1px;text-align:center;">${inner}</div>`,
    underlay: (family, text, color) =>
      `<div style="font-family:'${family}';font-size:62px;line-height:1.15;font-weight:800;color:${color};padding:14px 30px;letter-spacing:1px;text-align:center;">${text}</div>`,
  },
  // Hot-pink pop: white text on a bubblegum-pink box.
  bubblegum: {
    color: "#ffffff",
    accent: "background:#ffffff;color:#db2777;padding:0 8px;border-radius:8px;",
    render: (family, inner, tc) =>
      `<div style="font-family:'${family}';font-size:62px;line-height:1.15;font-weight:900;color:${tc};background:rgba(236,72,153,.92);padding:14px 30px;border-radius:20px;text-align:center;">${inner}</div>`,
    underlay: (family, text, color) =>
      `<div style="font-family:'${family}';font-size:62px;line-height:1.15;font-weight:900;color:${color};padding:14px 30px;text-align:center;">${text}</div>`,
  },
  // Royal purple: white text on a violet box, yellow accent chip.
  royal: {
    color: "#ffffff",
    accent: "background:#fde047;color:#6d28d9;padding:0 8px;border-radius:8px;",
    render: (family, inner, tc) =>
      `<div style="font-family:'${family}';font-size:62px;line-height:1.15;font-weight:900;color:${tc};background:rgba(124,58,237,.9);padding:14px 30px;border-radius:16px;text-transform:uppercase;text-align:center;">${inner}</div>`,
    underlay: (family, text, color) =>
      `<div style="font-family:'${family}';font-size:62px;line-height:1.15;font-weight:900;color:${color};padding:14px 30px;text-transform:uppercase;text-align:center;">${text}</div>`,
  },
  // Minimal mono: quiet uppercase tracking, no box at all.
  "minimal-mono": {
    color: "#e5e7eb",
    accent: "color:#ff5d1c",
    render: (family, inner, tc) =>
      `<div style="font-family:'${family}';font-size:56px;line-height:1.2;font-weight:600;color:${tc};letter-spacing:3px;text-transform:uppercase;text-align:center;padding:0 12px;">${inner}</div>`,
    underlay: (family, text, color) =>
      `<div style="font-family:'${family}';font-size:56px;line-height:1.2;font-weight:600;color:${color};letter-spacing:3px;text-transform:uppercase;text-align:center;padding:0 12px;">${text}</div>`,
  },
};

/**
 * Resolve the text color for a template: '#ffffff' (the column default) means
 * "keep the template's own default" — white would be unreadable on light
 * templates like highlighter.
 */
function templateTextColor(style, textColor) {
  const def = STYLES[style] ?? STYLES.classic;
  return textColor && textColor.toLowerCase() !== "#ffffff" ? textColor : def.color;
}

const MAX_WORD_CLIPS = 400;

/**
 * Underlay track clips for the stroke/shadow caption effects: one clip per
 * cue (static full-cue text, no accent — it sits beneath the word-sync
 * caption clips which only differ by the accented word). Offset is relative
 * to the frame (0-1); dx/dy shift the copy so stacked tracks form an outline
 * or drop shadow.
 */
export function captionUnderlayClips(cues, { fontKey, style, dx = 0, dy = 0, color = "#000000", opacity, position = "bottom", size = 0 }) {
  if (!Array.isArray(cues) || cues.length === 0) return [];
  const family = captionFont(fontKey).family;
  const def = STYLES[style] ?? STYLES.classic;
  const fontSize = resolveCaptionFontSize(style, size);
  const placement = captionPlacement(position);

  const offset = {};
  if (dx) offset.x = Math.round(dx * 10000) / 10000;
  const baseY = placement.offset + dy;
  if (baseY || dx) offset.y = Math.round(baseY * 10000) / 10000;

  return cues.slice(0, 150).map((cue) => ({
    asset: {
      type: "html",
      html: applyCaptionSize(def.underlay(family, escapeHtml(cue.text), color), fontSize),
      width: 980,
      height: 260,
    },
    start: Math.max(0, Number(cue.start) || 0),
    length: Math.max(0.3, Number(cue.end) - Number(cue.start)),
    position: placement.anchor,
    ...(Object.keys(offset).length > 0 ? { offset } : {}),
    ...(opacity != null ? { opacity } : {}),
  }));
}

/**
 * Build the caption track clips. Cues with word timings render as one clip
 * per word with the spoken word accented (word-sync highlight); cues without
 * timings render as one static clip each. Returns [] when there are no cues.
 */
export function captionTrackClips(cues, { fontKey, style, textColor, position = "bottom", size = 0 }) {
  if (!Array.isArray(cues) || cues.length === 0) return [];
  const family = captionFont(fontKey).family;
  const def = STYLES[style] ?? STYLES.classic;
  const tc = templateTextColor(style, textColor);
  const fontSize = resolveCaptionFontSize(style, size);
  const placement = captionPlacement(position);

  const cueHtml = (cue, activeIndex) => {
    const words =
      Array.isArray(cue.words) && cue.words.length > 0
        ? cue.words.map((w) => String(w.text))
        : splitWords(cue.text);
    return applyCaptionSize(
      def.render(
        family,
        words
          .map((raw, i) => {
            const word = escapeHtml(raw.trim());
            const gap = i ? wordGap(words[i - 1], raw) : "";
            return gap + (i === activeIndex ? `<span style="${def.accent}">${word}</span>` : word);
          })
          .join(""),
        tc
      ),
      fontSize
    );
  };

  const clip = (html, start, length) => ({
    asset: { type: "html", html, width: 980, height: 260 },
    start: Math.max(0, start),
    length: Math.max(0.08, length),
    position: placement.anchor,
    ...(placement.offset ? { offset: { y: placement.offset } } : {}),
  });

  const usableCues = cues.slice(0, 400);
  const wordClipTotal = usableCues.reduce(
    (sum, cue) => sum + (Array.isArray(cue.words) ? cue.words.length : 0),
    0
  );
  const wordSync = wordClipTotal > 0 && wordClipTotal <= MAX_WORD_CLIPS;

  const clips = [];
  for (const cue of usableCues) {
    if (!wordSync || !Array.isArray(cue.words) || cue.words.length === 0) {
      clips.push(clip(cueHtml(cue, -1), Number(cue.start) || 0, Number(cue.end) - Number(cue.start)));
      continue;
    }
    for (let i = 0; i < cue.words.length; i++) {
      const w = cue.words[i];
      const start = Math.max(0, Number(w.start) || 0);
      const end = Math.max(start + 0.08, Math.min(Number(w.end) || start + 0.2, Number(cue.end)));
      clips.push(clip(cueHtml(cue, i), start, end - start));
    }
  }
  return clips;
}
