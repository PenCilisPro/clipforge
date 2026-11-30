"use client";

/**
 * Full-screen clip editor (StreamPal-style dark workspace).
 *
 * Layout (Opus Clip / CapCut-style): top bar (name · output format pill ·
 * undo/redo · Export) · left transcript panel (click a line to seek, edit
 * text inline) · center stage with safe zones and a live karaoke caption
 * overlay · inspector for the active tool · vertical tool rail (Captions /
 * Frame / Music / Brand) · edit toolbar + multi-track timeline (text,
 * captions, video) at the bottom.
 *
 * "Render & save" POSTs the same /api/clips/:id/edit payload the pipeline
 * already accepts, extended with caption position/size, output aspect,
 * video zoom/pan, and draggable text overlays.

 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  ChevronLeft,
  Contrast,
  Droplets,
  FlipHorizontal2,
  FlipVertical2,
  Frame as FrameIcon,
  Info,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  Play,
  Redo2,
  RotateCcw,
  RotateCw,
  Scissors,
  Search,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sun,
  Trash2,
  Type as TypeIcon,
  Undo2,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
  Music as MusicIcon,
  AlignLeft,
  Captions,
  Copy,
  Crop,
  Download,
  Palette,
  Plus,
  Wand2,
} from "lucide-react";
import { toast } from "sonner";

import { apiFetch } from "@/lib/api";
import type { Clip, Project } from "@/lib/types";
import { CAPTION_FONTS } from "@/lib/types";
import { cuesToSrtText, parseSrt, type SrtCue } from "@/lib/srt-client";
import { clamp, cuesFromTranscript, MIN_CLIP_SECONDS } from "@/lib/timeline";
import { CAPTION_ANIMS, wordAnimStyle, type CaptionAnimId } from "@/lib/caption-anim";
import { cn, uuid } from "@/lib/utils";
import { ClipTimeline } from "@/components/dashboard/clip-timeline";

type Tab = "frame" | "text" | "brand" | "music";
type CaptionPosition = "top" | "middle" | "bottom";
type OutputAspect = "9:16" | "16:9" | "1:1";

/** Canvas dimensions per output aspect (mirrors worker/src/lib/canvas.js). */
const ASPECT_DIMS: Record<OutputAspect, { w: number; h: number }> = {
  "9:16": { w: 1080, h: 1920 },
  "16:9": { w: 1920, h: 1080 },
  "1:1": { w: 1080, h: 1080 },
};

const PLATFORMS: { key: OutputAspect; label: string; ratio: string }[] = [
  { key: "9:16", label: "TikTok", ratio: "9:16" },
  { key: "9:16", label: "YouTube Shorts", ratio: "9:16" },
  { key: "16:9", label: "X / Twitter", ratio: "16:9" },
  { key: "1:1", label: "Square", ratio: "1:1" },
];

const TEXT_COLORS = [
  "#ffffff", // template default
  "#111111",
  "#ff5d1c",
  "#facc15",
  "#67e8f9",
  "#ec4899",
  "#22c55e",
  "#a78bfa",
];

const MUSIC_MOODS = [
  "upbeat", "chill", "dramatic", "corporate", "energetic", "happy", "epic", "background",
];

interface MusicTrackLite {
  id: string;
  name: string;
  artist: string;
  duration: number;
  audio: string;
  image: string | null;
}

const FRAME_STEP = 1 / 30;

/**
 * A standalone text overlay placed on the canvas (independent of captions).
 * x/y are the block's CENTER as % of the canvas; size is font px on the
 * OUTPUT canvas — the exact model of the caption Size control (20-200), so
 * an overlay at 60px sits at the same rendered size as a 60px caption. The
 * local render mirrors all of it: \fs = size, \an5\pos(x%·W, y%·H), and the
 * Box toggle draws the caption-template box (BorderStyle 3, padding
 * 0.22 × fontSize).
 */
interface TextOverlay {
  id: string;
  text: string;
  font: string;
  x: number;
  y: number;
  /** Font size in px on the output canvas (20-200) — caption Size model. */
  size: number;
  /** Wrap width as % of canvas width (default 90) — same math as the render. */
  width?: number;
  color: string;
  bold: boolean;
  bg: boolean;
}

function formatClock(seconds: number) {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  return `${m}:${rest.toFixed(1).padStart(4, "0")}`;
}

/** Short m:ss for badges and the meta line. */
function formatShort(seconds: number) {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, "0")}`;
}

/**
 * "Words per screen" — flatten every cue into timed words (cues without word
 * timings get times spread proportionally to word length) and re-chunk into
 * groups of N words. Display-only: the edited cue text is untouched and the
 * renderer regroups the same way from caption_words.
 */
function regroupCuesForDisplay(cues: SrtCue[], n: number): SrtCue[] {
  if (!Number.isFinite(n) || n < 1) return cues;
  const words: { word: string; start: number; end: number }[] = [];
  for (const c of cues) {
    const raw = c.text.trim().split(/\s+/).filter(Boolean);
    if (raw.length === 0) continue;
    const timed =
      Array.isArray(c.words) && c.words.length > 0
        ? c.words.map((w) => ({ word: w.word, start: w.start, end: w.end }))
        : [];
    if (timed.length > 0) {
      words.push(...timed);
    } else {
      const start = Math.max(0, c.start);
      const dur = Math.max(0.3, c.end - start);
      const total = raw.reduce((s, w) => s + w.length, 0) || 1;
      let t = start;
      for (const w of raw) {
        const d = (w.length / total) * dur;
        words.push({ word: w, start: t, end: t + d });
        t += d;
      }
    }
  }
  const out: SrtCue[] = [];
  for (let i = 0; i < words.length; i += n) {
    const chunk = words.slice(i, i + n);
    if (chunk.length === 0) continue;
    out.push({
      id: `grp-${i}`,
      start: chunk[0].start,
      end: chunk[chunk.length - 1].end,
      text: chunk.map((w) => w.word).join(" "),
      words: chunk,
    });
  }
  return out.length > 0 ? out : cues;
}

// Collapsible drawer for the Text tab — tap the header to expand/collapse
// the size & spacing controls underneath it.
function CollapsibleSection({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b border-white/[0.06] pb-3">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between py-2.5 text-left transition-colors hover:text-white"
      >
        <span className="flex items-center gap-2 text-[13px] font-bold uppercase tracking-widest text-zinc-200">
          <span className="h-3 w-[3px] rounded-full bg-gradient-to-b from-[#ff7029] to-[#ff8a3d]" />
          {title}
        </span>
        <ChevronDown
          className={cn(
            "h-4 w-4 text-zinc-400 transition-transform duration-200",
            open && "rotate-180 text-primary-400"
          )}
        />
      </button>
      {open && <div className="space-y-5 pt-1">{children}</div>}
    </div>
  );
}

/** Editor tools — one entry per inspector panel, shown in the vertical rail. */
const TOOL_TABS: { key: Tab; label: string; title: string; hint: string; icon: typeof TypeIcon }[] = [
  { key: "text", label: "Captions", title: "Captions & text", hint: "Style, position, overlays", icon: Captions },
  { key: "frame", label: "Frame", title: "Frame & adjust", hint: "Fit, zoom, color", icon: Crop },
  { key: "music", label: "Music", title: "Music", hint: "Background tracks", icon: MusicIcon },
  { key: "brand", label: "Brand", title: "Brand kit", hint: "Stroke, shadow, look", icon: Palette },
];

/** Compact icon button for the bottom edit toolbar (CapCut-style). */
function ToolbarButton({
  label,
  shortcut,
  onClick,
  disabled,
  active,
  className,
  children,
}: {
  label: string;
  shortcut?: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={shortcut ? `${label} (${shortcut})` : label}
      className={cn(
        "flex h-8 w-8 items-center justify-center rounded-lg transition-colors disabled:pointer-events-none disabled:opacity-35",
        active ? "bg-primary-500/15 text-primary-300" : "text-zinc-300 hover:bg-white/[0.07] hover:text-white",
        className
      )}
    >
      {children}
    </button>
  );
}

export function ClipEditor({ projectId, clipId }: { projectId: string; clipId: string }) {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [clip, setClip] = useState<Clip | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [sourceVideoUrl, setSourceVideoUrl] = useState<string | null>(null);
  const [sourceDuration, setSourceDuration] = useState(0);
  const [saving, setSaving] = useState(false);

  // Editor state
  const [name, setName] = useState("");
  const [startTime, setStartTime] = useState(0);
  const [endTime, setEndTime] = useState(0);
  const [cues, setCues] = useState<SrtCue[]>([]);
  const [resetSrt, setResetSrt] = useState(false);
  const [font, setFont] = useState("anton");
  const [textColor, setTextColor] = useState("#ffffff");
  const [captionAnim, setCaptionAnim] = useState<CaptionAnimId>("pop");
  const [capX, setCapX] = useState<number | null>(null); // % across, null = preset mode
  const [capY, setCapY] = useState<number | null>(null); // % down, null = preset mode
  const [dragging, setDragging] = useState(false);
  const [scaling, setScaling] = useState(false);
  const [capHover, setCapHover] = useState(false);
  const dragRef = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const canvasBoxRef = useRef<HTMLDivElement | null>(null);
  const pendingRef = useRef<{ x: number; y: number; gx: boolean; gy: boolean; sh: boolean } | null>(null);
  const rafRef = useRef<number | null>(null);
  const scaleRef = useRef<{ size0: number; d0: number } | null>(null);
  const pendingSizeRef = useRef<number | null>(null);
  const rafSizeRef = useRef<number | null>(null);
  const [guides, setGuides] = useState({ shift: false, x: false, y: false });
  const snapRef = useRef({ x: false, y: false });
  const [position, setPosition] = useState<CaptionPosition>("bottom");
  const [size, setSize] = useState(0); // 0 = template default
  // "Words per screen": regroup caption words into blocks of N words
  // (0 = off — show each caption line as edited). Preview and the local
  // render regroup identically from the saved caption_words field.
  const [wordsPerCue, setWordsPerCue] = useState(0);
  // Caption wrap width as % of canvas width (CapCut-style wider text box).
  const [capWidth, setCapWidth] = useState(90);
  // Letter spacing for captions, as % of the caption font size (CapCut-style
  // "Spacing"). 0 = off — the caption style keeps its own default spacing.
  const [letterSpacing, setLetterSpacing] = useState(0);
  // Word spacing for captions: extra literal spaces between words (0-5).
  // ASS has no word-spacing property, so the preview and the local render
  // both join words with repeated spaces — identical on both sides.
  const [wordSpacing, setWordSpacing] = useState(0);
  const [aspect, setAspect] = useState<OutputAspect>("9:16");
  const [videoFit, setVideoFit] = useState<"cover" | "contain">("cover");
  const [blur, setBlur] = useState(true);
  const [stroke, setStroke] = useState(false);
  const [strokeColor, setStrokeColor] = useState("#000000");
  const [strokeSize, setStrokeSize] = useState(4);
  const [shadow, setShadow] = useState(false);
  const [shadowColor, setShadowColor] = useState("#000000");
  const [shadowSize, setShadowSize] = useState(6);

  // Video transform (CapCut-style zoom & pan). videoScale is 50-300 (%);
  // videoX/videoY are pan offsets in % of the canvas. Panning is clamped so
  // the frame never reveals black past the edges unless zoomed below 100%.
  const [videoScale, setVideoScale] = useState(100);
  const [videoX, setVideoX] = useState(0);
  const [videoY, setVideoY] = useState(0);
  const [panning, setPanning] = useState(false);

  // Video adjust (CapCut-style "Adjust" panel). videoVolume is 0-2 (1 =
  // unchanged, 0 = muted); rotate is 0/90/180/270; flip is none/h/v;
  // brightness/contrast are -50..50 and saturation -100..100 (rendered by
  // the local/Modal eq filter; volume applies on every provider).
  const [videoVolume, setVideoVolume] = useState(1);
  const [videoRotate, setVideoRotate] = useState(0);
  const [videoFlip, setVideoFlip] = useState<"none" | "h" | "v">("none");
  const [videoBrightness, setVideoBrightness] = useState(0);
  const [videoContrast, setVideoContrast] = useState(0);
  const [videoSaturation, setVideoSaturation] = useState(0);

  // ---------- UNDO / REDO ----------
  // Snapshot-based history: pushHistory() captures every editable field
  // BEFORE a discrete user mutation (drag start, button click, slider grab).
  // Undo/redo swap snapshots; capped at 50 entries.
  const [historyLen, setHistoryLen] = useState({ past: 0, future: 0 });
  const historyRef = useRef<{ past: object[]; future: object[] }>({ past: [], future: [] });

  function snapshot() {
    return {
      cues: cues.map((c) => ({ ...c })),
      overlays: overlays.map((o) => ({ ...o })),
      selectedOverlayId,
      videoScale,
      videoX,
      videoY,
      videoVolume,
      videoRotate,
      videoFlip,
      videoBrightness,
      videoContrast,
      videoSaturation,
      font,
      textColor,
      captionAnim,
      position,
      size,
      wordsPerCue,
      capWidth,
      letterSpacing,
      wordSpacing,
      capX,
      capY,
      stroke,
      strokeColor,
      strokeSize,
      shadow,
      shadowColor,
      shadowSize,
      aspect,
      videoFit,
      blur,
      startTime,
      endTime,
    };
  }

  function pushHistory() {
    const state = historyRef.current;
    const snap = snapshot();
    const last = state.past[state.past.length - 1];
    // Skip no-op pushes (e.g. repeated slider events with unchanged values).
    if (last && JSON.stringify(last) === JSON.stringify(snap)) return;
    state.past = [...state.past.slice(-49), snap];
    state.future = [];
    setHistoryLen({ past: state.past.length, future: 0 });
  }

  function applySnapshot(s: ReturnType<typeof snapshot>) {
    setCues(s.cues);
    setOverlays(s.overlays);
    setSelectedOverlayId(s.selectedOverlayId);
    setVideoScale(s.videoScale);
    setVideoX(s.videoX);
    setVideoY(s.videoY);
    setVideoVolume(s.videoVolume);
    setVideoRotate(s.videoRotate);
    setVideoFlip(s.videoFlip);
    setVideoBrightness(s.videoBrightness);
    setVideoContrast(s.videoContrast);
    setVideoSaturation(s.videoSaturation);
    setFont(s.font);
    setTextColor(s.textColor);
    setCaptionAnim(s.captionAnim);
    setPosition(s.position);
    setSize(s.size);
    setWordsPerCue(s.wordsPerCue);
    setCapWidth(s.capWidth);
    setLetterSpacing(s.letterSpacing);
    setWordSpacing(s.wordSpacing);
    setCapX(s.capX);
    setCapY(s.capY);
    setStroke(s.stroke);
    setStrokeColor(s.strokeColor);
    setStrokeSize(s.strokeSize);
    setShadow(s.shadow);
    setShadowColor(s.shadowColor);
    setShadowSize(s.shadowSize);
    setAspect(s.aspect);
    setVideoFit(s.videoFit);
    setBlur(s.blur);
    setStartTime(s.startTime);
    setEndTime(s.endTime);
  }

  function undo() {
    const state = historyRef.current;
    const prev = state.past[state.past.length - 1];
    if (!prev) return;
    state.past = state.past.slice(0, -1);
    state.future = [...state.future, snapshot()];
    applySnapshot(prev as ReturnType<typeof snapshot>);
    setHistoryLen({ past: state.past.length, future: state.future.length });
  }

  function redo() {
    const state = historyRef.current;
    const next = state.future[state.future.length - 1];
    if (!next) return;
    state.future = state.future.slice(0, -1);
    state.past = [...state.past, snapshot()];
    applySnapshot(next as ReturnType<typeof snapshot>);
    setHistoryLen({ past: state.past.length, future: state.future.length });
  }
  // Which preview element's selection box is pinned (tap = press once, not hold).
  const [activeBox, setActiveBox] = useState<"caption" | "frame" | null>(null);
  const panRef = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const pendingPanRef = useRef<{ x: number; y: number; gx: boolean; gy: boolean; sh: boolean } | null>(null);
  const rafPanRef = useRef<number | null>(null);
  const panMovedRef = useRef(false);

  // Custom text overlays: draggable blocks rendered above the captions.
  const [overlays, setOverlays] = useState<TextOverlay[]>([]);
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(null);
  const [ovDragging, setOvDragging] = useState(false);
  const ovDragRef = useRef<{ id: string; px: number; py: number; x: number; y: number } | null>(null);
  const pendingOvRef = useRef<{ id: string; x: number; y: number; gx: boolean; gy: boolean; sh: boolean } | null>(null);
  const rafOvRef = useRef<number | null>(null);
  // Live canvas box size — overlay font sizes are % of canvas height.
  const [canvasPx, setCanvasPx] = useState({ w: 0, h: 0 });

  // UI state
  const [tab, setTab] = useState<Tab>("text");
  const [transcriptQuery, setTranscriptQuery] = useState("");
  const transcriptListRef = useRef<HTMLDivElement | null>(null);
  const [safeZones, setSafeZones] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [clipTime, setClipTime] = useState(0); // clip-relative preview time
  const [playheadSource, setPlayheadSource] = useState(0); // timeline (source seconds)
  const [zoom, setZoom] = useState(24); // px per second
  const [fullscreen, setFullscreen] = useState(false);
  const [previewWidth, setPreviewWidth] = useState(0);

  // Music tab state
  const [musicTabMood, setMusicTabMood] = useState("background");
  const [musicTracks, setMusicTracks] = useState<MusicTrackLite[] | null>(null);
  const [musicLoading, setMusicLoading] = useState(false);
  const [musicPlaying, setMusicPlaying] = useState<string | null>(null);
  const [musicQuery, setMusicQuery] = useState("");
  const [aiMusicBusy, setAiMusicBusy] = useState(false);
  const audioPreviewRef = useRef<HTMLAudioElement | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const previewBoxRef = useRef<HTMLDivElement | null>(null);
  const nameDirtyRef = useRef(false);

  // Derived geometry (needed by the effects below).
  const clipDuration = Math.max(MIN_CLIP_SECONDS, endTime - startTime);
  const dims = ASPECT_DIMS[aspect];
  const timelineDuration = sourceDuration || Math.max(endTime, clipDuration);
  // Preview plays the SOURCE video so trim edits are visible live; split
  // uploads have no source URL — the timeline still handles trimming.
  const previewSrc = sourceVideoUrl;

  // ---------- SCENE CUTS (clip intelligence) ----------
  // The AI may keep several source ranges inside the clip window and skip the
  // boring material between them (scene stitching + dead-air cuts). The
  // export concat-keeps those ranges, so the preview must skip them too —
  // otherwise it would show footage the exported clip does not contain.
  const removedGaps = useMemo(() => {
    const segs = (clip as any)?.intel_json?.edit?.segments;
    if (!Array.isArray(segs) || segs.length === 0) return [] as { start: number; end: number }[];
    const ranges = segs
      .map((s: any) => ({ start: Number(s?.start), end: Number(s?.end) }))
      .filter((s: any) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start)
      .sort((a: any, b: any) => a.start - b.start);
    if (ranges.length === 0) return [] as { start: number; end: number }[];
    // Everything inside the trim window that no kept range covers = removed.
    const gaps: { start: number; end: number }[] = [];
    let cursor = startTime;
    for (const r of ranges) {
      const s = Math.min(endTime, Math.max(startTime, r.start));
      const e = Math.min(endTime, Math.max(startTime, r.end));
      if (s > cursor + 0.35) gaps.push({ start: cursor, end: Math.min(s, endTime) });
      cursor = Math.max(cursor, e);
    }
    if (cursor < endTime - 0.35) gaps.push({ start: cursor, end: endTime });
    return gaps;
  }, [clip, startTime, endTime]);
  const cutsRef = useRef<{ start: number; end: number }[]>([]);
  cutsRef.current = removedGaps;

  // Snap a source time out of removed material (to the next kept frame).
  const skipOutOfCut = (t: number): number => {
    for (const g of cutsRef.current) {
      if (t >= g.start - 0.02 && t < g.end - 0.02) return g.end;
    }
    return t;
  };

  // ---------- Load ----------
  useEffect(() => {
    (async () => {
      try {
        const { project: loaded } = await apiFetch<{
          project: { clips: Clip[] } & Project;
        }>(`/api/projects/${projectId}`);
        const found = (loaded.clips as Clip[]).find((c) => c.id === clipId);
        if (!found) throw new Error("Clip not found");
        setClip(found);
        setProject(loaded);
        setName(found.title ?? "");
        setStartTime(Number(found.start_time));
        setEndTime(Number(found.end_time));
        setPlayheadSource(Number(found.start_time));
        setFont(found.caption_font ?? "anton");
        setTextColor(found.caption_color ?? "#ffffff");
        setCaptionAnim((found.caption_anim as CaptionAnimId) ?? "pop");
        setPosition((found.caption_position as CaptionPosition) ?? "bottom");
        setCapX((found as any).caption_x != null ? Number((found as any).caption_x) : null);
        setCapY((found as any).caption_y != null ? Number((found as any).caption_y) : null);
        // Self-heal tiny saved sizes: below ~20px on the 1080-wide canvas the
        // caption is unreadable in renders (usually an accidental inward drag
        // of the corner scale handle). 0 stays "Auto" (style-preset default).
        const savedSize = Number(found.caption_size) || 0;
        setSize(savedSize === 0 ? 0 : Math.max(20, savedSize));
        setWordsPerCue(
          Math.min(12, Math.max(0, Math.round(Number((found as any).caption_words) || 0)))
        );
        setCapWidth(clamp(Number((found as any).caption_width) || 90, 20, 100));
        setLetterSpacing(
          Math.max(-10, Math.min(100, Math.round(Number((found as any).caption_letter_spacing) || 0)))
        );
        setWordSpacing(Math.max(0, Math.min(5, Math.round(Number((found as any).caption_word_spacing) || 0))));
        setAspect((found.output_aspect as OutputAspect) ?? "9:16");
        setVideoFit(found.video_fit === "contain" ? "contain" : "cover");
        setBlur(found.video_background_blur !== false);
        setStroke(found.caption_stroke === true);
        setStrokeColor(found.caption_stroke_color ?? "#000000");
        setStrokeSize(Number(found.caption_stroke_size) || 4);
        setShadow(found.caption_shadow === true);
        setShadowColor(found.caption_shadow_color ?? "#000000");
        setShadowSize(Number(found.caption_shadow_size) || 6);
        setVideoScale(clamp(Number((found as any).video_scale) || 100, 50, 300));
        setVideoX(clamp(Number((found as any).video_x) || 0, -50, 50));
        setVideoY(clamp(Number((found as any).video_y) || 0, -50, 50));
        setVideoVolume(clamp(Number((found as any).video_volume ?? 1), 0, 2));
        setVideoRotate([90, 180, 270].includes(Number((found as any).video_rotate)) ? Number((found as any).video_rotate) : 0);
        setVideoFlip(
          (found as any).video_flip === "h" || (found as any).video_flip === "v"
            ? (found as any).video_flip
            : "none"
        );
        setVideoBrightness(clamp(Number((found as any).video_brightness) || 0, -50, 50));
        setVideoContrast(clamp(Number((found as any).video_contrast) || 0, -50, 50));
        setVideoSaturation(clamp(Number((found as any).video_saturation) || 0, -100, 100));
        const loadedOverlays = (found as any).text_overlays;
        setOverlays(
          Array.isArray(loadedOverlays)
            ? loadedOverlays.slice(0, 10).map((o: any, i: number): TextOverlay => ({
                id: typeof o?.id === "string" && o.id ? o.id : `ov-${i}-${Date.now()}`,
                text: String(o?.text ?? "").slice(0, 200),
                font: typeof o?.font === "string" && o.font ? o.font : "poppins",
                x: clamp(Number(o?.x) || 50, 2, 98),
                y: clamp(Number(o?.y) || 50, 2, 98),
                size: clamp(Math.round(Number(o?.size)) || 60, 20, 200),
                width: clamp(Number(o?.width) || 90, 20, 100),
                color: typeof o?.color === "string" && o.color ? o.color : "#ffffff",
                bold: o?.bold !== false,
                bg: o?.bg === true,
              }))
            : []
        );

        if (found.srt_override) setCues(parseSrt(found.srt_override));

        // Source video powers both the preview and the timeline (split
        // uploads: null — the timeline still works via the clip duration).
        try {
          const src = await apiFetch<{
            video_url: string | null;
            split: boolean;
            duration: number | null;
          }>(`/api/clips/${clipId}/source-playback`);
          setSourceVideoUrl(src.video_url);
          setSourceDuration(src.duration ?? 0);
        } catch {
          // Non-fatal — trimming still works from the clip's own window.
        }

        // Manual overrides show up directly; otherwise fetch the stored SRT.
                // Manual overrides show up directly; otherwise prefer word-timed
        // transcript auto-fill over the flat stored SRT.
        if (!found.srt_override && !loaded.transcript_json?.words?.length) {
          try {
            const playback = await apiFetch<{ srt_url: string | null }>(
              `/api/clips/${clipId}/playback`
            );
            if (playback.srt_url) {
              const res = await fetch(playback.srt_url);
              if (res.ok) setCues(parseSrt(await res.text()));
            }
          } catch {
            // Captions stay empty — the auto-fill effect covers it.
          }
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to load clip");
      } finally {
        setLoading(false);
      }
    })();
  }, [projectId, clipId]);

  // ---------- AUTO-CAPTIONS ----------
  // When no override and no stored SRT loaded, auto-fill from the transcript
  // so the overlay always has captions (mirrors the auto-fill button).
  useEffect(() => {
    if (loading) return;
    if (cues.length > 0) return;
    if (!project?.transcript_json?.words?.length) return;
    if (!endTime || endTime <= startTime) return;
    const words = project.transcript_json.words;
    const next = cuesFromTranscript(words, startTime, endTime);
    if (next.length > 0) {
      setCues(next);
      setResetSrt(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, cues.length, startTime, endTime]);

  // ---------- SEEK TO CLIP START ON LOAD ----------
  // The preview video starts at the clip's first frame (CapCut-style), not
  // at the original video's 0:00.
  useEffect(() => {
    const video = videoRef.current;
    if (loading || !video || !sourceVideoUrl) return;
    if (!endTime || endTime <= startTime) return;
    const seek = () => {
      if (video.readyState >= 1) {
        video.currentTime = startTime;
      } else {
        video.addEventListener("loadedmetadata", () => {
          video.currentTime = startTime;
        }, { once: true });
      }
    };
    seek();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, sourceVideoUrl, startTime]);

  // Track preview box width for the caption overlay's px-accurate scaling.
  useEffect(() => {
    const el = previewBoxRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) setPreviewWidth(entry.contentRect.width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [loading]);

  // Track the canvas box itself — text overlay font sizes are % of its height.
  useEffect(() => {
    const el = canvasBoxRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setCanvasPx({ w: entry.contentRect.width, h: entry.contentRect.height });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [loading]);

  // Fullscreen state sync.
  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // Sync volume/mute to the element. The saved Adjust volume seeds the
  // preview slider on load (rendered volume = preview volume unless the
  // user moves the slider).
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = volume;
    video.muted = muted;
  }, [volume, muted]);

  // Seed the preview volume slider from the clip's saved Adjust volume.
  useEffect(() => {
    setVolume(clamp(videoVolume, 0, 1));
    setMuted(videoVolume === 0);
    // Only on load — user slider moves after that are preview-local.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clip?.id]);

  // ---------- Handlers ----------
  // Fresh-window refs: the tick always reads current values, and the
  // ref-callback binding survives video element replacement.
  const windowRef = useRef({ start: 0, end: 0, dur: 0 });
  windowRef.current = { start: startTime, end: endTime, dur: clipDuration };

  const handleTimeUpdate = () => {
    const video = videoRef.current;
    if (!video) return;
    const { start, end, dur } = windowRef.current;
    let t = video.currentTime;
    if (t < start - 0.05 || t >= end) {
      video.currentTime = start;
      t = start;
    }
    // Jump over AI-cut material so the preview matches the exported clip.
    const skipped = skipOutOfCut(t);
    if (skipped !== t) {
      video.currentTime = skipped;
      t = skipped;
    }
    setClipTime(clamp(t - start, 0, dur));
    setPlayheadSource(clamp(t, start, end));
  };

  const videoRefCallback = (el: HTMLVideoElement | null) => {
    videoRef.current = el;
    if (el) {
      // (re)bind on every element swap — old listeners die with the old node
      el.addEventListener("timeupdate", handleTimeUpdate);
    }
  };

  const scrub = useCallback(
    (t: number) => {
      const clamped = skipOutOfCut(clamp(t, startTime, endTime));
      setPlayheadSource(clamped);
      setClipTime(clamp(clamped - startTime, 0, clipDuration));
      const video = videoRef.current;
      if (video) video.currentTime = clamped;
    },
    [startTime, endTime, clipDuration]
  );

  const trim = useCallback((start: number, end: number) => {
    setStartTime(start);
    setEndTime(end);
    setPlayheadSource((prev) => clamp(prev, start, end));
  }, []);

  function togglePlay() {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  }

  // ---------- Caption drag & scale (CapCut-style) ----------
  // Drag: pointer capture + rAF-throttled state (one render per frame
  // instead of one per mousemove — that was the lag).
  function onCaptionPointerDown(e: React.PointerEvent<HTMLSpanElement>) {
    e.stopPropagation();
    pushHistory();
    e.currentTarget.setPointerCapture(e.pointerId);
    const y0 = capY ?? (position === "top" ? 12 : position === "middle" ? 50 : 90);
    dragRef.current = { px: e.clientX, py: e.clientY, x: capX ?? 50, y: y0 };
    setCapX(capX ?? 50);
    setCapY(y0);
    setDragging(true);
    setActiveBox("caption");
    snapRef.current = { x: false, y: false };
  }

  function onCaptionPointerMove(e: React.PointerEvent<HTMLSpanElement>) {
    const d = dragRef.current;
    const box = canvasBoxRef.current?.getBoundingClientRect();
    if (!d || !box) return;
    const nx = clamp(d.x + ((e.clientX - d.px) / box.width) * 100, 4, 96);
    const ny = clamp(d.y + ((e.clientY - d.py) / box.height) * 100, 4, 96);
    // Shift = CapCut-style center guides: magnetic snap to the middle axes
    // with a wider release threshold so the lock never flickers at the edge.
    const SNAP = 1.2;
    const RELEASE = 2.6;
    let ux = nx;
    let uy = ny;
    let gx = false;
    let gy = false;
    if (e.shiftKey) {
      const thrX = snapRef.current.x ? RELEASE : SNAP;
      const thrY = snapRef.current.y ? RELEASE : SNAP;
      if (Math.abs(nx - 50) <= thrX) { ux = 50; gx = true; }
      if (Math.abs(ny - 50) <= thrY) { uy = 50; gy = true; }
    }
    snapRef.current = { x: gx, y: gy };
    pendingRef.current = { x: ux, y: uy, gx, gy, sh: e.shiftKey };
    if (rafRef.current == null) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        const p = pendingRef.current;
        if (!p) return;
        setCapX(p.x);
        setCapY(p.y);
        setGuides({ shift: p.sh, x: p.gx, y: p.gy });
      });
    }
  }

  function onCaptionPointerUp() {
    dragRef.current = null;
    setDragging(false);
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const p = pendingRef.current;
    pendingRef.current = null;
    if (p) {
      setCapX(p.x);
      setCapY(p.y);
    }
    setGuides({ shift: false, x: false, y: false });
    snapRef.current = { x: false, y: false };
  }

  // Scale: drag the white handle — distance from the caption's anchor point
  // maps to caption size (20–160), so it saves & renders with zero new wiring.
  function captionAnchor() {
    const box = canvasBoxRef.current?.getBoundingClientRect();
    if (!box) return null;
    const ax = capX ?? 50;
    const ay = capY ?? (position === "top" ? 12 : position === "middle" ? 50 : 88);
    return {
      cx: box.left + box.width * (ax / 100),
      cy: box.top + box.height * (ay / 100),
    };
  }

  function onScalePointerDown(e: React.PointerEvent<HTMLSpanElement>) {
    e.stopPropagation();
    e.preventDefault();
    pushHistory();
    e.currentTarget.setPointerCapture(e.pointerId);
    const a = captionAnchor();
    if (!a) return;
    scaleRef.current = {
      size0: size > 0 ? size : 60,
      d0: Math.max(24, Math.hypot(e.clientX - a.cx, e.clientY - a.cy)),
    };
    setScaling(true);
  }

  function onScalePointerMove(e: React.PointerEvent<HTMLSpanElement>) {
    const s = scaleRef.current;
    const a = captionAnchor();
    if (!s || !a) return;
    const d = Math.hypot(e.clientX - a.cx, e.clientY - a.cy);
    pendingSizeRef.current = clamp(Math.round(s.size0 * (d / s.d0)), 20, 200);
    if (rafSizeRef.current == null) {
      rafSizeRef.current = requestAnimationFrame(() => {
        rafSizeRef.current = null;
        if (pendingSizeRef.current == null) return;
        setSize(pendingSizeRef.current);
      });
    }
  }

  function onScalePointerUp() {
    scaleRef.current = null;
    setScaling(false);
    if (rafSizeRef.current != null) {
      cancelAnimationFrame(rafSizeRef.current);
      rafSizeRef.current = null;
    }
    if (pendingSizeRef.current != null) {
      setSize(pendingSizeRef.current);
      pendingSizeRef.current = null;
    }
  }

  // ---------- Video zoom & pan (CapCut-style) ----------
  // Pan: drag the video itself — pointer capture + rAF throttle, same trick
  // that fixed the caption drag lag. Max pan grows with zoom: a 2x-zoomed
  // frame can slide ±50%, while 100% is locked (nothing outside to reveal).
  function videoMaxPan() {
    return videoScale >= 100 ? Math.max(0, (videoScale - 100) / 2) : 50;
  }

  function onVideoPointerDown(e: React.PointerEvent<HTMLVideoElement>) {
    if (e.button !== 0) return;
    pushHistory();
    e.currentTarget.setPointerCapture(e.pointerId);
    panRef.current = { px: e.clientX, py: e.clientY, x: videoX, y: videoY };
    panMovedRef.current = false;
    setPanning(true);
    setActiveBox("frame");
    snapRef.current = { x: false, y: false };
  }

  function onVideoPointerMove(e: React.PointerEvent<HTMLVideoElement>) {
    const p = panRef.current;
    const box = canvasBoxRef.current?.getBoundingClientRect();
    if (!p || !box) return;
    if (!panMovedRef.current && Math.hypot(e.clientX - p.px, e.clientY - p.py) > 4) {
      panMovedRef.current = true;
    }
    const mp = videoMaxPan();
    const nx = clamp(p.x + ((e.clientX - p.px) / box.width) * 100, -mp, mp);
    const ny = clamp(p.y + ((e.clientY - p.py) / box.height) * 100, -mp, mp);
    // Shift = same magnetic center snap the captions use. The video's rest
    // point is 0 (pan offsets are relative to the centered frame), not 50.
    const SNAP = 1.2;
    const RELEASE = 2.6;
    let ux = nx;
    let uy = ny;
    let gx = false;
    let gy = false;
    if (e.shiftKey) {
      const thrX = snapRef.current.x ? RELEASE : SNAP;
      const thrY = snapRef.current.y ? RELEASE : SNAP;
      if (Math.abs(nx) <= thrX) { ux = 0; gx = true; }
      if (Math.abs(ny) <= thrY) { uy = 0; gy = true; }
    }
    snapRef.current = { x: gx, y: gy };
    pendingPanRef.current = { x: ux, y: uy, gx, gy, sh: e.shiftKey };
    if (rafPanRef.current == null) {
      rafPanRef.current = requestAnimationFrame(() => {
        rafPanRef.current = null;
        const q = pendingPanRef.current;
        if (!q) return;
        setVideoX(q.x);
        setVideoY(q.y);
        setGuides({ shift: q.sh, x: q.gx, y: q.gy });
      });
    }
  }

  function onVideoPointerUp() {
    panRef.current = null;
    setPanning(false);
    if (rafPanRef.current != null) {
      cancelAnimationFrame(rafPanRef.current);
      rafPanRef.current = null;
    }
    const q = pendingPanRef.current;
    pendingPanRef.current = null;
    if (q) {
      setVideoX(q.x);
      setVideoY(q.y);
    }
    setGuides({ shift: false, x: false, y: false });
    snapRef.current = { x: false, y: false };
  }

  // Click-to-pause still works — a drag swallows the click that follows it.
  function onVideoClick() {
    if (panMovedRef.current) {
      panMovedRef.current = false;
      return;
    }
    togglePlay();
  }

  // Re-clamp the pan whenever the zoom level changes.
  useEffect(() => {
    const mp = videoMaxPan();
    setVideoX((x) => clamp(x, -mp, mp));
    setVideoY((y) => clamp(y, -mp, mp));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoScale]);

  // ---------- Text overlay drag (Shift snaps to center, like captions) ----------
  function onOverlayPointerDown(e: React.PointerEvent<HTMLSpanElement>, id: string) {
    e.stopPropagation();
    pushHistory();
    e.currentTarget.setPointerCapture(e.pointerId);
    const ov = overlays.find((o) => o.id === id);
    if (!ov) return;
    ovDragRef.current = { id, px: e.clientX, py: e.clientY, x: ov.x, y: ov.y };
    setSelectedOverlayId(id);
    setOvDragging(true);
    snapRef.current = { x: false, y: false };
  }

  function onOverlayPointerMove(e: React.PointerEvent<HTMLSpanElement>) {
    const d = ovDragRef.current;
    const box = canvasBoxRef.current?.getBoundingClientRect();
    if (!d || !box) return;
    const nx = clamp(d.x + ((e.clientX - d.px) / box.width) * 100, 2, 98);
    const ny = clamp(d.y + ((e.clientY - d.py) / box.height) * 100, 2, 98);
    const SNAP = 1.2;
    const RELEASE = 2.6;
    let ux = nx;
    let uy = ny;
    let gx = false;
    let gy = false;
    if (e.shiftKey) {
      const thrX = snapRef.current.x ? RELEASE : SNAP;
      const thrY = snapRef.current.y ? RELEASE : SNAP;
      if (Math.abs(nx - 50) <= thrX) { ux = 50; gx = true; }
      if (Math.abs(ny - 50) <= thrY) { uy = 50; gy = true; }
    }
    snapRef.current = { x: gx, y: gy };
    pendingOvRef.current = { id: d.id, x: ux, y: uy, gx, gy, sh: e.shiftKey };
    if (rafOvRef.current == null) {
      rafOvRef.current = requestAnimationFrame(() => {
        rafOvRef.current = null;
        const p = pendingOvRef.current;
        if (!p) return;
        setOverlays((prev) => prev.map((o) => (o.id === p.id ? { ...o, x: p.x, y: p.y } : o)));
        setGuides({ shift: p.sh, x: p.gx, y: p.gy });
      });
    }
  }

  function onOverlayPointerUp() {
    ovDragRef.current = null;
    setOvDragging(false);
    if (rafOvRef.current != null) {
      cancelAnimationFrame(rafOvRef.current);
      rafOvRef.current = null;
    }
    const p = pendingOvRef.current;
    pendingOvRef.current = null;
    if (p) {
      setOverlays((prev) => prev.map((o) => (o.id === p.id ? { ...o, x: p.x, y: p.y } : o)));
    }
    setGuides({ shift: false, x: false, y: false });
    snapRef.current = { x: false, y: false };
  }

  // ---------- Text overlay ops ----------
  function addTextOverlay() {
    const ov: TextOverlay = {
      id: uuid(),
      text: "New text",
      font: "poppins",
      x: 50,
      y: 50,
      size: 60, // px on the output canvas — the caption Size default (Auto ≈ 60px)
      color: "#ffffff",
      bold: true,
      bg: false,
    };
    setOverlays((prev) => [...prev, ov].slice(-10));
    setSelectedOverlayId(ov.id);
  }

  function patchOverlay(id: string, patch: Partial<TextOverlay>) {
    setOverlays((prev) => prev.map((o) => (o.id === id ? { ...o, ...patch } : o)));
  }

  function removeTextOverlay(id: string) {
    setOverlays((prev) => prev.filter((o) => o.id !== id));
    setSelectedOverlayId((sel) => (sel === id ? null : sel));
  }

  function stepFrame(dir: 1 | -1) {
    const video = videoRef.current;
    if (!video) return;
    video.pause();
    video.currentTime = skipOutOfCut(clamp(video.currentTime + dir * FRAME_STEP, startTime, endTime));
  }

  function restart() {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = skipOutOfCut(startTime);
  }

  /** Switch inspector tool; the music catalog loads lazily on first open. */
  function selectTab(key: Tab) {
    setTab(key);
    if (key === "music" && musicTracks === null) void loadMusicCatalog(musicTabMood);
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void document.documentElement.requestFullscreen().catch(() => {});
    }
  }

  // ---------- Music ops ----------
  async function loadMusicCatalog(m: string) {
    setMusicLoading(true);
    try {
      const data = await apiFetch<{ configured: boolean; tracks: MusicTrackLite[] }>(
        `/api/music?mood=${encodeURIComponent(m)}`
      );
      setMusicTracks(data.tracks);
    } catch {
      setMusicTracks([]);
    } finally {
      setMusicLoading(false);
    }
  }

  function previewMusicTrack(track: MusicTrackLite) {
    if (audioPreviewRef.current) {
      audioPreviewRef.current.pause();
      audioPreviewRef.current = null;
    }
    if (musicPlaying === track.id) {
      setMusicPlaying(null);
      return;
    }
    const audio = new Audio(track.audio);
    audioPreviewRef.current = audio;
    audio.play().catch(() => toast.error("Preview failed"));
    setMusicPlaying(track.id);
    audio.onended = () => setMusicPlaying(null);
  }

  async function applyMusicTrack(track: MusicTrackLite) {
    if (!clip) return;
    try {
      await apiFetch(`/api/projects/${clip.project_id}/music`, {
        method: "POST",
        body: {
          music_url: track.audio,
          music_title: track.name,
          music_artist: track.artist,
          music_mood: musicTabMood,
        },
      });
      setProject((p) =>
        p ? { ...p, music_title: track.name, music_artist: track.artist, music_mood: musicTabMood } : p
      );
      toast.success(`"${track.name}" set — re-render this clip to hear it`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to set music");
    }
  }

  async function aiPickMusic() {
    if (!clip || aiMusicBusy) return;
    setAiMusicBusy(true);
    try {
      const res = await apiFetch<{
        track: { name: string; artist: string; audio: string; mood: string };
      }>(`/api/clips/${clipId}/music/ai`, { method: "POST" });
      setProject((p) =>
        p ? { ...p, music_title: res.track.name, music_artist: res.track.artist, music_mood: res.track.mood } : p
      );
      toast.success(`AI picked "${res.track.name}" — re-render to hear it`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "AI music pick failed");
    } finally {
      setAiMusicBusy(false);
    }
  }

  // Stop preview audio when leaving the editor.
  useEffect(() => () => audioPreviewRef.current?.pause(), []);

  // ---------- Caption ops ----------
  function updateActiveCue(text: string) {
    if (!activeCue) return;
    setCues((prev) => prev.map((c) => (c.id === activeCue.id ? { ...c, text } : c)));
    setResetSrt(false);
  }

  function addCaptionHere() {
    pushHistory();
    const start = clamp(clipTime, 0, Math.max(0, clipDuration - 1));
    const end = Math.min(start + 2, clipDuration);
    setCues((prev) =>
      [...prev, { id: uuid(), start, end, text: "" }].sort((a, b) => a.start - b.start)
    );
    setResetSrt(false);
  }

  /** Delete the caption line at the playhead (the Text tab's trash button). */
  function deleteActiveCue() {
    if (!activeCue) return;
    pushHistory();
    setCues((prev) => prev.filter((c) => c.id !== activeCue.id));
    setResetSrt(false);
  }

  function autoFillCaptions() {
    const words = project?.transcript_json?.words ?? [];
    const next = cuesFromTranscript(words, startTime, endTime);
    if (next.length === 0) {
      toast.error("No transcript words inside this window");
      return;
    }
    setCues(next);
    setResetSrt(false);
    toast.success(
      `Filled ${next.length} caption line${next.length === 1 ? "" : "s"} from the transcript`
    );
  }

  // ---------- Split / Duplicate ----------
  async function handleSplit() {
    if (!clip || saving) return;
    const at = clamp(playheadSource, startTime + MIN_CLIP_SECONDS, endTime - MIN_CLIP_SECONDS);
    if (at - startTime < MIN_CLIP_SECONDS || endTime - at < MIN_CLIP_SECONDS) {
      toast.error("Both parts must be at least 3 seconds long");
      return;
    }

    const boundary = Number((at - startTime).toFixed(1));
    const part1: SrtCue[] = [];
    const part2: SrtCue[] = [];
    for (const c of cues) {
      if (c.end <= boundary) part1.push(c);
      else if (c.start >= boundary) {
        part2.push({
          ...c,
          id: uuid(),
          start: Number((c.start - boundary).toFixed(1)),
          end: Number((c.end - boundary).toFixed(1)),
        });
      } else {
        if (boundary - c.start >= 0.3) part1.push({ ...c, end: boundary });
        if (c.end - boundary >= 0.3) {
          part2.push({ ...c, id: uuid(), start: 0, end: Number((c.end - boundary).toFixed(1)) });
        }
      }
    }

    setSaving(true);
    try {
      await apiFetch(`/api/clips/${clip.id}/split`, {
        method: "POST",
        body: { at, srt_part1: cuesToSrtText(part1), srt_part2: cuesToSrtText(part2) },
      });
      toast.success("Clip split — both parts are re-rendering");
      router.push(`/dashboard/projects/${projectId}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to split clip");
      setSaving(false);
    }
  }

  async function handleDuplicate() {
    if (!clip || saving) return;
    setSaving(true);
    try {
      await apiFetch(`/api/clips/${clip.id}/duplicate`, { method: "POST" });
      toast.success("Clip duplicated — rendering the copy");
      router.push(`/dashboard/projects/${projectId}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to duplicate clip");
      setSaving(false);
    }
  }

  // ---------- Save ----------
  async function save() {
    if (!clip || saving) return;
    if (endTime - startTime < MIN_CLIP_SECONDS) {
      toast.error("Clip must be at least 3 seconds long");
      return;
    }
    // Caption times are clip-relative — lines outside the trim window are
    // dropped (the pipeline regenerates captions when the override is empty).
    const winLen = endTime - startTime;
    const inWindow = cues.filter((c) => c.end > 0.05 && c.start < winLen - 0.05);
    const dropped = cues.length - inWindow.length;
    if (!resetSrt) {
      for (const cue of inWindow) {
        if (!cue.text.trim()) {
          toast.error("Caption lines can't be empty — delete the line instead");
          return;
        }
      }
    }

    setSaving(true);
    try {
      await apiFetch(`/api/clips/${clip.id}/edit`, {
        method: "POST",
        body: {
          ...(nameDirtyRef.current ? { title: name.trim().slice(0, 200) } : {}),
          caption_font: font,
          caption_color: textColor,
          caption_anim: captionAnim,
          caption_position: position,
          ...(capX != null && capY != null
            ? { caption_x: Number(capX.toFixed(2)), caption_y: Number(capY.toFixed(2)) }
            : {}),
          caption_size: size,
          caption_words: wordsPerCue,
          caption_width: capWidth,
          caption_letter_spacing: letterSpacing,
          caption_word_spacing: wordSpacing,
          video_scale: videoScale,
          video_x: Number(videoX.toFixed(2)),
          video_y: Number(videoY.toFixed(2)),
          video_volume: Number(videoVolume.toFixed(2)),
          video_rotate: videoRotate,
          video_flip: videoFlip,
          video_brightness: videoBrightness,
          video_contrast: videoContrast,
          video_saturation: videoSaturation,
          text_overlays: overlays.map((o) => ({
            ...o,
            x: Number(o.x.toFixed(2)),
            y: Number(o.y.toFixed(2)),
            size: Number(o.size.toFixed(2)),
            width: Number((o.width ?? 90).toFixed(2)),
          })),
          output_aspect: aspect,
          video_fit: videoFit,
          video_background_blur: blur,
          caption_stroke: stroke,
          caption_stroke_color: strokeColor,
          caption_stroke_size: strokeSize,
          caption_shadow: shadow,
          caption_shadow_color: shadowColor,
          caption_shadow_size: shadowSize,
          start_time: startTime,
          end_time: endTime,
          ...(resetSrt
            ? { srt_content: "" } // clear override → pipeline regenerates
            : inWindow.length > 0
              ? { srt_content: cuesToSrtText(inWindow) }
              : cues.length > 0
                ? { srt_content: "" } // every line drifted out of the window
                : { srt_content: cuesToSrtText(cues) }),
        },
      });
      toast.success("Saved — re-render started", {
        description:
          dropped > 0
            ? `${dropped} caption line${dropped === 1 ? "" : "s"} outside the trim window will be regenerated.`
            : "Keep editing — progress shows on the project page.",
      });
      // Stay in the editor: the clip re-renders server-side while you keep
      // working. The local preview keeps playing the previous render until
      // the new one lands on the project page.
      setClip((c) => (c ? { ...c, status: "queued" } : c));
      setSaving(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save clip");
      setSaving(false);
    }
  }

  // A tap (press, not hold) pins the box on the video or caption — clicking
  // anywhere that isn't the video/caption clears it again.
  useEffect(() => {
    const onDocDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && t.closest("[data-selectable]")) return;
      setActiveBox(null);
    };
    window.addEventListener("pointerdown", onDocDown);
    return () => window.removeEventListener("pointerdown", onDocDown);
  }, []);

  // Editor-wide keyboard shortcuts (ignored while typing):
  //   S = split · Space = play/pause · ←/→ = frame step ·
  //   Delete/Backspace = remove selected overlay · Cmd/Ctrl+Z / +Shift = undo/redo
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target &&
        (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable);
      if (typing) return;

      const meta = e.metaKey || e.ctrlKey;
      if (meta && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepFrame(-1);
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        stepFrame(1);
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && selectedOverlayId) {
        e.preventDefault();
        pushHistory();
        setOverlays((prev) => prev.filter((o) => o.id !== selectedOverlayId));
        setSelectedOverlayId(null);
        return;
      }
      if (e.key.toLowerCase() === "s" && !meta) {
        e.preventDefault();
        void handleSplit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playheadSource, startTime, endTime, cues, clip, saving, selectedOverlayId, overlays]);
  const activeCue = useMemo(() => {
    const t = clipTime;
    return cues.find((c) => t >= c.start - 0.05 && t <= c.end + 0.05) ?? null;
  }, [cues, clipTime]);
  // Keep the transcript row under the playhead in view (while not typing).
  useEffect(() => {
    const list = transcriptListRef.current;
    if (!list || !activeCue) return;
    if (list.contains(document.activeElement)) return;
    const row = list.querySelector<HTMLElement>(`[data-cue-id="${activeCue.id}"]`);
    row?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [activeCue]);

  // Words-per-screen display cues (see regroupCuesForDisplay) — only the
  // live caption overlay uses these; the caption editor keeps the original
  // lines so text edits stay per-line.
  const displayCues = useMemo(
    () => (wordsPerCue > 0 ? regroupCuesForDisplay(cues, wordsPerCue) : cues),
    [cues, wordsPerCue]
  );
  const displayCue = useMemo(() => {
    if (wordsPerCue <= 0) return activeCue;
    return (
      displayCues.find((c) => clipTime >= c.start - 0.05 && clipTime <= c.end + 0.05) ?? null
    );
  }, [displayCues, activeCue, clipTime, wordsPerCue]);

  // Music search filter (client-side over the loaded catalog page).
  const musicFiltered = useMemo(() => {
    const q = musicQuery.trim().toLowerCase();
    if (!q) return musicTracks ?? [];
    return (musicTracks ?? []).filter(
      (t) => t.name.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q)
    );
  }, [musicTracks, musicQuery]);

  const fontDef = CAPTION_FONTS.find((f) => f.key === font) ?? CAPTION_FONTS[0];

  const selectedOverlay = overlays.find((o) => o.id === selectedOverlayId) ?? null;

  /** Caption font size scaled from the 1080px canvas to the preview box.
   *  Scale basis is the REAL 9:16 canvas box (canvasPx), not the outer
   *  panel — the panel is wider, which made previews look bigger than
   *  the final render. Same ratio the renderer uses, so they match. */
  const previewFontSize = useMemo(() => {
    const canvasSize = size > 0 ? size : 60; // template default ≈ 60px
    const scale = canvasPx.w > 0 ? canvasPx.w / dims.w : 0.25;
    return canvasSize * scale;
  }, [size, canvasPx.w, dims.w]);

  /** Preview box → output canvas ratio. Text overlays scale with the SAME
   *  ratio as captions (slider px on the output canvas, drawn scaled here) —
   *  an overlay at 60px is exactly as big as a 60px caption, in the preview
   *  and in the render. */
  const previewScale = canvasPx.w > 0 ? canvasPx.w / dims.w : 0.25;

  // ---------- Render ----------
  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#0b0b0f] text-zinc-400">
        <div className="flex items-center gap-3 rounded-full border border-white/10 bg-white/[0.03] px-5 py-2.5 text-sm shadow-2xl backdrop-blur">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary-500/30 border-t-primary-400" />
          Loading editor…
        </div>
      </div>
    );
  }

  if (!clip) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4 bg-[#0b0b0f]">
        <p className="text-sm text-zinc-400">Clip not found</p>
        <Link
          href={`/dashboard/projects/${projectId}`}
          className="rounded-full bg-gradient-to-r from-[#ff7029] to-[#ff8a3d] px-5 py-2 text-sm font-semibold text-white shadow-lg shadow-primary-500/25 transition-all hover:shadow-primary-500/40 hover:brightness-110"
        >
          Back to project
        </Link>
      </div>
    );
  }

  const sourceName = clip.title
    ? `${clip.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "clip"}.mp4`
    : "clip.mp4";

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#0a0a0a] text-zinc-100">
      {/* ---------- Top bar (Opus-style: identity · format · actions) ---------- */}
      <header className="relative flex h-14 shrink-0 items-center justify-between gap-3 border-b border-white/[0.06] bg-[#0f0f10] px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <Link
            href={`/dashboard/projects/${projectId}`}
            aria-label="Back to project"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.07] hover:text-white"
          >
            <ChevronLeft className="h-5 w-5" />
          </Link>
          <div className="min-w-0">
            <input
              value={name}
              onChange={(e) => {
                nameDirtyRef.current = true;
                setName(e.target.value);
              }}
              placeholder="Untitled clip"
              aria-label="Clip name"
              className="w-56 max-w-full truncate rounded-md bg-transparent px-1.5 py-0.5 text-sm font-semibold text-zinc-100 outline-none transition-colors placeholder:text-zinc-500 hover:bg-white/[0.04] focus:bg-white/[0.06] sm:w-72"
            />
            <div className="flex items-center gap-1.5 px-1.5 text-[11px] text-zinc-500">
              <span className="max-w-40 truncate">{sourceName}</span>
              <span className="text-zinc-700">•</span>
              <span className="tabular-nums">{formatShort(clipDuration)}</span>
              {clip.status === "queued" && !saving && (
                <>
                  <span className="text-zinc-700">•</span>
                  <span className="flex items-center gap-1 text-primary-300">
                    <Loader2 className="h-3 w-3 animate-spin" /> Rendering
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Output format — centered segmented pill */}
        <div className="absolute left-1/2 hidden -translate-x-1/2 items-center rounded-full border border-white/[0.07] bg-white/[0.03] p-1 md:flex">
          {(["9:16", "1:1", "16:9"] as const).map((r) => (
            <button
              key={r}
              onClick={() => {
                pushHistory();
                setAspect(r);
              }}
              className={cn(
                "flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors",
                aspect === r ? "bg-white text-black" : "text-zinc-400 hover:text-white"
              )}
            >
              <span
                className={cn(
                  "inline-block rounded-[2px] border-[1.5px] border-current",
                  r === "9:16" ? "h-3 w-[7px]" : r === "16:9" ? "h-[7px] w-3" : "h-2.5 w-2.5"
                )}
              />
              {r}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={undo}
            disabled={historyLen.past === 0}
            aria-label="Undo"
            title="Undo (⌘Z)"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-300 transition-colors hover:bg-white/[0.07] hover:text-white disabled:pointer-events-none disabled:opacity-35"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            onClick={redo}
            disabled={historyLen.future === 0}
            aria-label="Redo"
            title="Redo (⌘⇧Z)"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-300 transition-colors hover:bg-white/[0.07] hover:text-white disabled:pointer-events-none disabled:opacity-35"
          >
            <Redo2 className="h-4 w-4" />
          </button>
          <button
            onClick={toggleFullscreen}
            aria-label="Toggle fullscreen"
            title="Fullscreen"
            className="hidden h-8 w-8 items-center justify-center rounded-lg text-zinc-300 transition-colors hover:bg-white/[0.07] hover:text-white sm:flex"
          >
            {fullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
          </button>
          <span className="mx-1 hidden h-5 w-px bg-white/10 sm:block" />
          <button
            onClick={() => void save()}
            disabled={saving}
            className="flex items-center gap-2 rounded-lg bg-primary-500 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-primary-500/20 transition-all hover:brightness-110 disabled:opacity-60"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            {saving ? "Saving…" : "Export"}
          </button>
        </div>
      </header>


      {/* ---------- Main: transcript · stage · inspector · tool rail ---------- */}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Transcript (Opus-style: edit the video by editing its words) */}
        <aside className="hidden w-[300px] shrink-0 flex-col border-r border-white/[0.06] bg-[#111112] lg:flex xl:w-[340px]">
          <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
            <div className="flex items-center gap-2">
              <AlignLeft className="h-4 w-4 text-zinc-400" />
              <h2 className="text-sm font-semibold">Transcript</h2>
              <span className="rounded-full bg-white/[0.06] px-1.5 py-px text-[10px] tabular-nums text-zinc-400">
                {cues.length}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={() => {
                  pushHistory();
                  autoFillCaptions();
                }}
                title="Rebuild captions from the transcript"
                className="flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.07] hover:text-white"
              >
                <Wand2 className="h-3.5 w-3.5" /> Auto
              </button>
              <button
                onClick={addCaptionHere}
                title="Add a caption line at the playhead"
                aria-label="Add caption line"
                className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-300 transition-colors hover:bg-white/[0.07] hover:text-white"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </div>
          <div className="relative border-b border-white/[0.06] px-3 py-2">
            <Search className="pointer-events-none absolute left-5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              value={transcriptQuery}
              onChange={(e) => setTranscriptQuery(e.target.value)}
              placeholder="Search transcript"
              className="w-full rounded-lg border border-white/[0.06] bg-white/[0.03] py-1.5 pl-8 pr-2 text-xs outline-none placeholder:text-zinc-600 focus:border-primary-500/50"
            />
          </div>
          <div ref={transcriptListRef} className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
            {cues.length === 0 ? (
              <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
                <AlignLeft className="h-6 w-6 text-zinc-600" />
                <p className="text-xs leading-relaxed text-zinc-500">
                  No caption lines yet. Pull them from the transcript or add one at the playhead.
                </p>
                <button
                  onClick={() => {
                    pushHistory();
                    autoFillCaptions();
                  }}
                  className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black hover:bg-zinc-200"
                >
                  Generate from transcript
                </button>
              </div>
            ) : (
              cues
                .filter((c) =>
                  transcriptQuery.trim()
                    ? c.text.toLowerCase().includes(transcriptQuery.trim().toLowerCase())
                    : true
                )
                .map((c) => {
                  const active = activeCue?.id === c.id;
                  return (
                    <div
                      key={c.id}
                      data-cue-id={c.id}
                      onClick={() => scrub(startTime + c.start + 0.01)}
                      className={cn(
                        "group relative mb-0.5 flex cursor-pointer gap-3 rounded-lg px-2.5 py-2 transition-colors",
                        active ? "bg-primary-500/[0.12]" : "hover:bg-white/[0.04]"
                      )}
                    >
                      {active && (
                        <span className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-primary-500" />
                      )}
                      <span
                        className={cn(
                          "w-9 shrink-0 pt-[3px] text-[10px] tabular-nums",
                          active ? "text-primary-300" : "text-zinc-500"
                        )}
                      >
                        {formatClock(c.start)}
                      </span>
                      <textarea
                        value={c.text}
                        rows={1}
                        onFocus={pushHistory}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          const text = e.target.value.slice(0, 120);
                          setCues((prev) => prev.map((x) => (x.id === c.id ? { ...x, text } : x)));
                          setResetSrt(false);
                        }}
                        placeholder="Empty line"
                        className={cn(
                          "min-w-0 flex-1 resize-none overflow-hidden bg-transparent text-[13px] leading-5 outline-none [field-sizing:content] placeholder:text-zinc-600",
                          active ? "text-white" : "text-zinc-300"
                        )}
                      />
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          pushHistory();
                          setCues((prev) => prev.filter((x) => x.id !== c.id));
                          setResetSrt(false);
                        }}
                        aria-label="Delete line"
                        title="Delete line"
                        className="h-6 w-6 shrink-0 items-center justify-center rounded-md text-zinc-500 opacity-0 transition-opacity hover:bg-white/10 hover:text-red-400 group-hover:opacity-100 flex"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })
            )}
          </div>
        </aside>

        {/* Preview */}
        <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#0a0a0a] bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.035)_1px,transparent_1px)] [background-size:22px_22px] px-3 sm:px-6">
          <div className="hidden items-center justify-between py-2.5 text-[11px] text-zinc-500 sm:flex">
            <span className="flex items-center gap-2 tabular-nums">
              <span className="rounded-md border border-white/[0.07] bg-black/40 px-2 py-0.5 font-medium text-zinc-300">
                {aspect}
              </span>
              {dims.w} × {dims.h}
            </span>
            <label className="flex cursor-pointer items-center gap-2 rounded-md border border-white/[0.07] bg-black/40 px-2 py-1">
              <span>Safe zones</span>
              <Info className="h-3.5 w-3.5 text-zinc-500" aria-hidden />
              <button
                role="switch"
                aria-checked={safeZones}
                onClick={() => setSafeZones((v) => !v)}
                className={cn(
                  "relative h-5 w-9 rounded-full transition-colors",
                  safeZones ? "bg-primary-500" : "bg-zinc-700"
                )}
              >
                <span
                  className={cn(
                    "absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all",
                    safeZones ? "left-[18px]" : "left-0.5"
                  )}
                />
              </button>
            </label>
          </div>

          <div
            ref={previewBoxRef}
            className="relative flex min-h-0 flex-1 items-center justify-center"
          >
            <div
              ref={canvasBoxRef}
              className="relative overflow-hidden rounded-xl bg-black shadow-[0_0_0_1px_rgba(255,255,255,0.07),0_30px_90px_-20px_rgba(0,0,0,0.95)]"
              style={{
                aspectRatio: `${dims.w} / ${dims.h}`,
                maxWidth: "100%",
                height: "100%",
              }}
            >
              {previewSrc ? (
                <>
                  {/* Blurred backdrop for "Blur fill" — mimics the render's
                      boxblur+scale backdrop so the preview matches the output */}
                  {videoFit === "contain" && blur && (
                    <video
                      src={previewSrc}
                      playsInline
                      muted
                      aria-hidden
                      className="absolute inset-0 h-full w-full scale-125 object-cover blur-2xl brightness-[0.93]"
                      onLoadedMetadata={(e) => {
                        e.currentTarget.currentTime = startTime;
                      }}
                      onTimeUpdate={(e) => {
                        e.currentTarget.currentTime = videoRef.current?.currentTime ?? 0;
                      }}
                    />
                  )}
                  <video
                    ref={videoRefCallback}
                    src={previewSrc}
                    playsInline
                    className={cn(
                      "relative h-full w-full touch-none",
                      videoFit === "contain" ? "object-contain" : "object-cover",
                      panning ? "cursor-grabbing" : "cursor-grab"
                    )}
                    style={{
                      // Right-to-left = render order: flip → rotate → fit/zoom → pan.
                      transform: `translate(${videoX.toFixed(2)}%, ${videoY.toFixed(2)}%) scale(${
                        videoScale / 100
                      }) rotate(${videoRotate}deg) scaleX(${videoFlip === "h" ? -1 : 1}) scaleY(${
                        videoFlip === "v" ? -1 : 1
                      })`,
                      // Adjust panel's color controls mirror the local/Modal eq stage.
                      ...(videoBrightness !== 0 || videoContrast !== 0 || videoSaturation !== 0
                        ? {
                            filter: `brightness(${(1 + videoBrightness / 100).toFixed(3)}) contrast(${(
                              1 +
                              videoContrast / 100
                            ).toFixed(3)}) saturate(${(1 + videoSaturation / 100).toFixed(3)})`,
                          }
                        : {}),
                    }}
                    onLoadedMetadata={(e) => {
                      e.currentTarget.currentTime = startTime;
                    }}
                    onPlay={() => setPlaying(true)}
                    onPause={() => setPlaying(false)}
                    onPointerDown={onVideoPointerDown}
                    onPointerMove={onVideoPointerMove}
                    onPointerUp={onVideoPointerUp}
                    data-selectable="true"
                    onClick={onVideoClick}
                  />
                </>
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-xs text-zinc-500">
                  <Scissors className="h-5 w-5" />
                  Preview isn't available for split uploads — trimming still works below
                </div>
              )}

              {/* Center guide lines — hold Shift while dragging to snap */}
              {(dragging || ovDragging || panning) && guides.shift && (
                <>
                  <div
                    className={cn(
                      "pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 transition-colors duration-100",
                      guides.x
                        ? "bg-primary-400 shadow-[0_0_8px_rgba(255,93,28,0.9)]"
                        : "bg-white/25"
                    )}
                  />
                  <div
                    className={cn(
                      "pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 transition-colors duration-100",
                      guides.y
                        ? "bg-primary-400 shadow-[0_0_8px_rgba(255,93,28,0.9)]"
                        : "bg-white/25"
                    )}
                  />
                </>
              )}
              {/* Selection box around the frame while dragging the video —
                  same corner brackets the captions show */}
              {(panning || activeBox === "frame") && (
                <>
                  <span className="pointer-events-none absolute left-0 top-0 h-5 w-5 border-l-[3px] border-t-[3px] border-white/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]" />
                  <span className="pointer-events-none absolute right-0 top-0 h-5 w-5 border-r-[3px] border-t-[3px] border-white/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]" />
                  <span className="pointer-events-none absolute bottom-0 left-0 h-5 w-5 border-b-[3px] border-l-[3px] border-white/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]" />
                  <span className="pointer-events-none absolute bottom-0 right-0 h-5 w-5 border-b-[3px] border-r-[3px] border-white/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]" />
                </>
              )}
              {/* Live caption overlay — karaoke with word animations, fully
                  draggable + scalable CapCut-style (box appears on hover) */}
              {displayCue?.text.trim() && (
                <div
                  key={displayCue.id}
                  className="pointer-events-none absolute inset-x-0 flex justify-center text-center"
                  style={{
                    fontFamily: fontDef.cssVar,
                    ...(captionAnim === "slideUp"
                      ? { animation: "cfSlideUp 200ms ease-out" }
                      : {}),
                    ...(capY == null
                      ? position === "top"
                        ? { top: "8%" }
                        : position === "middle"
                          ? { top: "50%", transform: "translateY(-50%)" }
                          : { bottom: "8%" }
                      : {
                          left: `${capX}%`,
                          right: "auto",
                          top: `${capY}%`,
                          bottom: "auto",
                          transform: "translate(-50%, -50%)",
                          // Fixed wrap width — the row keeps the caption_width
                          // band wherever it sits. Without this the abspos
                          // row shrink-to-fits against `left: capX%`, so the
                          // text re-wrapped while dragging (narrower as the
                          // available space shrank): the "moves left → gets
                          // shorter, right → gets wider" bug. The render side
                          // wraps at MarginL/R (= caption_width %) and just
                          // centers the block at \pos — this matches it.
                          width: `${capWidth}%`,
                        }),
                  }}
                >
                  <span
                    onPointerDown={onCaptionPointerDown}
                    onPointerMove={onCaptionPointerMove}
                    onPointerUp={onCaptionPointerUp}
                    data-selectable="true"
                    onMouseEnter={() => setCapHover(true)}
                    onMouseLeave={() => setCapHover(false)}
                    className={cn(
                      "pointer-events-auto relative inline-block touch-none select-none",
                      dragging || scaling ? "cursor-grabbing" : "cursor-grab"
                    )}
                    style={{
                      fontSize: `${previewFontSize}px`,
                      maxWidth:
                        canvasPx.w > 0
                          ? `${((capWidth / 100) * canvasPx.w).toFixed(1)}px`
                          : `${capWidth}%`,
                      letterSpacing: `${(letterSpacing / 100) * previewFontSize}px`,
                      marginRight: `${(-letterSpacing / 100) * previewFontSize}px`,
                      lineHeight: 1.15,
                      fontWeight: 800,
                      whiteSpace: "pre-wrap",
                      ...(stroke
                        ? {
                            WebkitTextStroke: `${((strokeSize * previewFontSize) / 64) / 4}px ${strokeColor}`,
                          }
                        : {}),
                      ...(shadow
                        ? {
                            textShadow: `0 ${((shadowSize * previewFontSize) / 64) / 3}px 8px ${shadowColor}`,
                          }
                        : {}),
                    }}
                  >
                    {(() => {
                      const cueWords =
                        Array.isArray(displayCue.words) && displayCue.words.length > 0
                          ? displayCue.words
                          : null;
                      if (!cueWords) {
                        return wordSpacing > 0
                          ? displayCue.text.split(" ").join(" ".repeat(1 + wordSpacing))
                          : displayCue.text;
                      }
                      const activeIdx = cueWords.findIndex(
                        (w) => clipTime >= w.start - 0.05 && clipTime <= w.end + 0.05
                      );
                      return cueWords.map((w, i) => (
                        <span
                          key={i}
                          style={{
                            color:
                              i === activeIdx
                                ? "#ff5d1c"
                                : textColor.toLowerCase() === "#ffffff"
                                  ? "#d9d9d9"
                                  : textColor,
                            ...wordAnimStyle(captionAnim, i === activeIdx, activeIdx !== -1),
                          }}
                        >
                          {w.word}
                          {i < cueWords.length - 1 ? " ".repeat(1 + wordSpacing) : ""}
                        </span>
                      ));
                    })()}
                    {(capHover || dragging || scaling || activeBox === "caption") && (
                      <>
                        <span className="pointer-events-none absolute left-0 top-0 h-3.5 w-3.5 border-l-[3px] border-t-[3px] border-white/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]" />
                        <span className="pointer-events-none absolute right-0 top-0 h-3.5 w-3.5 border-r-[3px] border-t-[3px] border-white/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]" />
                        <span className="pointer-events-none absolute bottom-0 left-0 h-3.5 w-3.5 border-b-[3px] border-l-[3px] border-white/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]" />
                        <span className="pointer-events-none absolute bottom-0 right-0 h-3.5 w-3.5 border-b-[3px] border-r-[3px] border-white/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]" />
                        <span
                          onPointerDown={onScalePointerDown}
                          onPointerMove={onScalePointerMove}
                          onPointerUp={onScalePointerUp}
                          className="pointer-events-auto absolute -bottom-2.5 -right-2.5 h-4 w-4 rounded-full border-2 border-black/70 bg-white shadow-md touch-none"
                          style={{ cursor: "nwse-resize" }}
                        />
                      </>
                    )}
                  </span>
                </div>
              )}

              {/* Custom text overlays — draggable, Shift snaps to center.
                  Scaling/box mirror the caption overlay exactly: size is px
                  on the output canvas × the same preview ratio captions use,
                  and the Box toggle draws the caption-template box geometry
                  (padding 0.22 × fontSize, square corners — the ASS render's
                  BorderStyle 3 recipe) instead of a free-form rounded chip. */}
              {overlays.map((ov) => {
                const ovFs = ov.size * previewScale;
                const ovPad = ov.bg
                  ? Math.max(6, Math.round(ov.size * 0.22)) * previewScale
                  : 0;
                return (
                <div
                  key={ov.id}
                  className="pointer-events-none absolute flex justify-center"
                  style={{
                    left: `${ov.x}%`,
                    top: `${ov.y}%`,
                    transform: "translate(-50%, -50%)",
                    // Fixed wrap width (caption parity): without it the abspos
                    // row shrink-to-fits against `left: x%` and the text
                    // re-wraps while dragging. The ASS render wraps at the
                    // symmetric margin band and centers at \pos — same here.
                    // flex centers the block inside the band like \an5 does.
                    width: `${ov.width ?? 90}%`,
                  }}
                >
                  <span
                    onPointerDown={(e) => onOverlayPointerDown(e, ov.id)}
                    onPointerMove={onOverlayPointerMove}
                    onPointerUp={onOverlayPointerUp}
                    onClick={() => {
                      setSelectedOverlayId(ov.id);
                      setTab("text");
                    }}
                    className={cn(
                      "pointer-events-auto inline-block whitespace-pre-wrap touch-none select-none",
                      ovDragging && selectedOverlayId === ov.id
                        ? "cursor-grabbing"
                        : "cursor-grab",
                      selectedOverlayId === ov.id
                        ? "ring-2 ring-primary-400/90"
                        : "ring-1 ring-transparent hover:ring-white/40"
                    )}
                    style={{
                      fontFamily: (
                        CAPTION_FONTS.find((f) => f.key === ov.font) ?? CAPTION_FONTS[0]
                      ).cssVar,
                      fontSize: `${ovFs}px`,
                      maxWidth:
                        canvasPx.w > 0
                          ? `${(((ov.width ?? 90) / 100) * canvasPx.w).toFixed(1)}px`
                          : `${ov.width ?? 90}%`,
                      // \an5 centers every wrapped line — captions do the
                      // same via their text-center row; overlays match here.
                      textAlign: "center",
                      lineHeight: 1.15,
                      fontWeight: ov.bold ? 800 : 500,
                      color: ov.color,
                      ...(ov.bg
                        ? {
                            // Caption-template box: square, padding scaled
                            // with the font — the exact geometry the local
                            // render paints (BorderStyle 3, Outline padding).
                            background: "rgba(0,0,0,0.72)",
                            borderRadius: 0,
                            padding: `${ovPad.toFixed(1)}px`,
                          }
                        : {
                            // Caption shadow recipe (default size 6):
                            // offset = 6 × fontSize / 192, both sides.
                            textShadow: `0 ${((6 * ovFs) / 192).toFixed(2)}px 8px rgba(0,0,0,0.8)`,
                          }),
                    }}
                  >
                    {ov.text || "Text"}
                  </span>
                </div>
                );
              })}

              {/* Safe zones overlay */}
              {safeZones && (
                <div className="pointer-events-none absolute inset-0">
                  <div className="absolute inset-x-0 top-0 h-[12%] bg-primary-500/15 ring-1 ring-inset ring-primary-500/40" />
                  <div className="absolute inset-x-0 bottom-0 h-[18%] bg-primary-500/15 ring-1 ring-inset ring-primary-500/40" />
                  <div className="absolute inset-y-0 left-0 w-[6%] bg-primary-500/10 ring-1 ring-inset ring-primary-500/30" />
                  <div className="absolute inset-y-0 right-0 w-[6%] bg-primary-500/10 ring-1 ring-inset ring-primary-500/30" />
                </div>
              )}
            </div>
          </div>


          <div className="h-2 shrink-0 sm:h-4" />
        </section>


        {/* ---------- Inspector (properties of the active tool) ---------- */}
        <aside className="flex max-h-[34vh] w-full shrink-0 flex-col overflow-hidden border-t border-white/[0.06] bg-[#111112] md:max-h-none md:w-[340px] md:border-l md:border-t-0">
          <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
            <h2 className="text-sm font-semibold">{TOOL_TABS.find((t) => t.key === tab)?.title}</h2>
            <span className="text-[11px] text-zinc-500">{TOOL_TABS.find((t) => t.key === tab)?.hint}</span>
          </div>
          {/* Mobile: horizontal tool switcher (the vertical rail is md+) */}
          <div className="flex gap-1 overflow-x-auto border-b border-white/[0.06] px-2 py-1.5 md:hidden">
            {TOOL_TABS.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                onClick={() => selectTab(key)}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium",
                  tab === key ? "bg-white/[0.09] text-white" : "text-zinc-400"
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          {/* pushHistory on capture: every panel button/slider/picker press
              snapshots the pre-change state (deduped inside pushHistory). */}
          <div
            className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
            onPointerDownCapture={pushHistory}
          >
            {tab === "frame" && (
              <div className="space-y-5">
                <div>
                  <p className="pb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Platform
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {PLATFORMS.map((p, i) => {
                      const selected = aspect === p.key;
                      const first = i === 0 || PLATFORMS[i - 1].key !== p.key;
                      return first ? (
                        <button
                          key={p.label}
                          onClick={() => setAspect(p.key)}
                          className={cn(
                            "rounded-xl border p-3 text-left transition-colors",
                            selected
                              ? "border-primary-500 bg-primary-500/10"
                              : "border-white/10 bg-white/[0.03] hover:border-white/20"
                          )}
                        >
                          <span className="block text-sm font-medium">{p.label}</span>
                          <span className="mt-1 flex items-center gap-1.5 text-[11px] text-zinc-500">
                            <span
                              className={cn(
                                "inline-block border border-current",
                                p.key === "9:16"
                                  ? "h-3 w-1.5"
                                  : p.key === "16:9"
                                    ? "h-1.5 w-3"
                                    : "h-2.5 w-2.5"
                              )}
                            />
                            {p.ratio}
                          </span>
                        </button>
                      ) : (
                        <span key={p.label} className="hidden" aria-hidden />
                      );
                    })}
                  </div>
                </div>

                <div>
                  <p className="pb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Fit ({aspect})
                  </p>
                  <div className="grid grid-cols-4 gap-2">
                    {(
                      [
                        { key: "blur", label: "Blur fill", fit: "contain", blur: true },
                        { key: "crop", label: "Crop fill", fit: "cover", blur: false },
                        { key: "bars", label: "Black bars", fit: "contain", blur: false },
                      ] as const
                    ).map(({ key, label, fit, blur: b }) => {
                      const selected = videoFit === fit && blur === b;
                      return (
                        <button
                          key={key}
                          onClick={() => {
                            setVideoFit(fit);
                            setBlur(b);
                          }}
                          className="group text-center"
                        >
                          <span
                            className={cn(
                              "mb-1.5 block h-14 w-full overflow-hidden rounded-lg border p-1",
                              selected
                                ? "border-primary-500"
                                : "border-white/10 group-hover:border-white/25"
                            )}
                          >
                            <span
                              className={cn(
                                "block h-full w-full rounded-sm",
                                fit === "cover"
                                  ? "bg-zinc-600"
                                  : b
                                    ? "bg-zinc-700 ring-2 ring-zinc-500 ring-inset"
                                    : "bg-black ring-2 ring-zinc-600 ring-inset"
                              )}
                            />
                          </span>
                          <span className="block text-[10px] leading-tight text-zinc-400">
                            {label}
                          </span>
                        </button>
                      );
                    })}
                    <button
                      disabled
                      title="Coming soon"
                      className="group cursor-not-allowed text-center opacity-50"
                    >
                      <span className="mb-1.5 block h-14 w-full overflow-hidden rounded-lg border border-white/10 p-1">
                        <span className="flex h-full w-full items-center justify-center rounded-sm bg-zinc-800 text-[8px] text-zinc-500">
                          ⧉⧉
                        </span>
                      </span>
                      <span className="block text-[10px] leading-tight text-zinc-400">
                        Split screen
                      </span>
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex overflow-hidden rounded-lg border border-white/10">
                    {(["Fill bars", "Whole frame"] as const).map((label, i) => {
                      const selected = i === 0 ? videoFit === "contain" : videoFit === "cover";
                      return (
                        <button
                          key={label}
                          onClick={() => setVideoFit(i === 0 ? "contain" : "cover")}
                          className={cn(
                            "flex-1 py-2 text-xs font-medium transition-colors",
                            selected ? "bg-white/10 text-white" : "text-zinc-400 hover:bg-white/5"
                          )}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="flex items-baseline justify-between pb-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      Zoom & pan
                    </p>
                    <span className="text-[10px] tabular-nums text-zinc-500">{videoScale}%</span>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={300}
                    step={5}
                    value={videoScale}
                    onChange={(e) => setVideoScale(Number(e.target.value))}
                    className="h-1 w-full accent-primary-500"
                    aria-label="Video zoom"
                  />
                  <div className="flex items-center justify-between pt-1.5">
                    <p className="text-[10px] text-zinc-600">
                      {videoScale === 100
                        ? "Zoom in, then drag the video on the canvas to move it"
                        : "Drag the video on the canvas to move it"}
                    </p>
                    <button
                      onClick={() => {
                        setVideoScale(100);
                        setVideoX(0);
                        setVideoY(0);
                      }}
                      disabled={videoScale === 100 && videoX === 0 && videoY === 0}
                      className="ml-2 shrink-0 rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-medium text-zinc-200 hover:bg-white/15 disabled:opacity-40"
                    >
                      Reset
                    </button>
                  </div>
                </div>

                {/* CapCut-style Adjust: volume (all providers) + rotate/flip/color */}
                <div className="border-t border-white/10 pt-4">
                  <div className="flex items-center justify-between pb-3">
                    <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      <SlidersHorizontal className="h-3.5 w-3.5" /> Adjust
                    </p>
                    <button
                      onClick={() => {
                        setVideoVolume(1);
                        setVideoRotate(0);
                        setVideoFlip("none");
                        setVideoBrightness(0);
                        setVideoContrast(0);
                        setVideoSaturation(0);
                      }}
                      disabled={
                        videoVolume === 1 &&
                        videoRotate === 0 &&
                        videoFlip === "none" &&
                        videoBrightness === 0 &&
                        videoContrast === 0 &&
                        videoSaturation === 0
                      }
                      className="rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-medium text-zinc-200 hover:bg-white/15 disabled:opacity-40"
                    >
                      Reset all
                    </button>
                  </div>

                  <div className="space-y-4">
                    {/* Volume + mute */}
                    <div>
                      <div className="flex items-center gap-2 pb-2">
                        <button
                          onClick={() => setVideoVolume((v) => (v === 0 ? 1 : 0))}
                          aria-label={videoVolume === 0 ? "Unmute video" : "Mute video"}
                          className="rounded-md p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
                        >
                          {videoVolume === 0 ? (
                            <VolumeX className="h-3.5 w-3.5" />
                          ) : (
                            <Volume2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <span className="text-xs text-zinc-300">Volume</span>
                        <span className="ml-auto text-[10px] tabular-nums text-zinc-500">
                          {Math.round(videoVolume * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={200}
                        step={5}
                        value={Math.round(videoVolume * 100)}
                        onChange={(e) => setVideoVolume(Number(e.target.value) / 100)}
                        className="h-1 w-full accent-primary-500"
                        aria-label="Video volume"
                      />
                    </div>

                    {/* Rotate + flip */}
                    <div>
                      <p className="pb-2 text-xs text-zinc-300">Rotate & flip</p>
                      <div className="grid grid-cols-4 gap-1.5">
                        <button
                          onClick={() => setVideoRotate((r) => (r + 270) % 360)}
                          className={cn(
                            "flex items-center justify-center gap-1 rounded-lg border py-2 text-[10px] transition-colors",
                            videoRotate === 90
                              ? "border-primary-500/70 bg-primary-500/15 text-white"
                              : "border-white/10 text-zinc-400 hover:bg-white/5"
                          )}
                          title="Rotate 90° counter-clockwise"
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> 90°
                        </button>
                        <button
                          onClick={() => setVideoRotate((r) => (r + 90) % 360)}
                          className={cn(
                            "flex items-center justify-center gap-1 rounded-lg border py-2 text-[10px] transition-colors",
                            videoRotate === 270
                              ? "border-primary-500/70 bg-primary-500/15 text-white"
                              : "border-white/10 text-zinc-400 hover:bg-white/5"
                          )}
                          title="Rotate 90° clockwise"
                        >
                          <RotateCw className="h-3.5 w-3.5" /> 90°
                        </button>
                        <button
                          onClick={() => setVideoFlip((f) => (f === "h" ? "none" : "h"))}
                          className={cn(
                            "flex items-center justify-center gap-1 rounded-lg border py-2 text-[10px] transition-colors",
                            videoFlip === "h"
                              ? "border-primary-500/70 bg-primary-500/15 text-white"
                              : "border-white/10 text-zinc-400 hover:bg-white/5"
                          )}
                          title="Flip horizontally"
                        >
                          <FlipHorizontal2 className="h-3.5 w-3.5" /> Flip
                        </button>
                        <button
                          onClick={() => setVideoFlip((f) => (f === "v" ? "none" : "v"))}
                          className={cn(
                            "flex items-center justify-center gap-1 rounded-lg border py-2 text-[10px] transition-colors",
                            videoFlip === "v"
                              ? "border-primary-500/70 bg-primary-500/15 text-white"
                              : "border-white/10 text-zinc-400 hover:bg-white/5"
                          )}
                          title="Flip vertically"
                        >
                          <FlipVertical2 className="h-3.5 w-3.5" /> Flip
                        </button>
                      </div>
                    </div>

                    {/* Color adjust sliders */}
                    <div className="space-y-3">
                      {(
                        [
                          { label: "Brightness", icon: Sun, value: videoBrightness, set: setVideoBrightness, min: -50, max: 50 },
                          { label: "Contrast", icon: Contrast, value: videoContrast, set: setVideoContrast, min: -50, max: 50 },
                          { label: "Saturation", icon: Droplets, value: videoSaturation, set: setVideoSaturation, min: -100, max: 100 },
                        ] as const
                      ).map((row) => (
                        <div key={row.label}>
                          <div className="flex items-center gap-2 pb-1.5">
                            <row.icon className="h-3.5 w-3.5 text-zinc-500" />
                            <span className="text-xs text-zinc-300">{row.label}</span>
                            <span className="ml-auto text-[10px] tabular-nums text-zinc-500">
                              {row.value > 0 ? `+${row.value}` : row.value}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={row.min}
                            max={row.max}
                            step={1}
                            value={row.value}
                            onChange={(e) => row.set(Number(e.target.value))}
                            className="h-1 w-full accent-primary-500"
                            aria-label={row.label}
                          />
                        </div>
                      ))}
                    </div>

                    <p className="text-[10px] leading-relaxed text-zinc-600">
                      Volume applies on every render provider. Rotate, flip and
                      color adjust are baked in by the Local/Modal renderer.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {tab === "text" && (
              <div className="space-y-5">
                <div>
                  <div className="flex items-baseline justify-between pb-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      Caption text
                    </p>
                    <span className="text-[10px] tabular-nums text-zinc-600">
                      {(activeCue?.text ?? "").length}/120
                    </span>
                  </div>
                  <input
                    value={activeCue?.text ?? ""}
                    onChange={(e) => updateActiveCue(e.target.value.slice(0, 120))}
                    disabled={!activeCue}
                    maxLength={120}
                    placeholder={activeCue ? "On-video text" : "No caption at this moment"}
                    className="w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-sm outline-none placeholder:text-zinc-600 focus:border-primary-500/60 disabled:opacity-60"
                  />
                  {activeCue && (
                    <button
                      onClick={deleteActiveCue}
                      className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-white/[0.06] px-2 py-1 text-[10px] font-medium text-zinc-300 transition-colors hover:bg-destructive/20 hover:text-destructive"
                      title="Delete this caption line"
                    >
                      <Trash2 className="h-3 w-3" /> Delete this line
                    </button>
                  )}
                  {activeCue ? (
                    <p className="pt-1.5 text-[10px] text-zinc-600">
                      Editing the caption at the playhead · {formatClock(activeCue.start)} –{" "}
                      {formatClock(activeCue.end)}
                    </p>
                  ) : (
                    <div className="flex gap-2 pt-2">
                      <button
                        onClick={addCaptionHere}
                        className="rounded-md bg-white/10 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-white/15"
                      >
                        Add caption here
                      </button>
                      <button
                        onClick={autoFillCaptions}
                        className="rounded-md bg-primary-500/20 px-2.5 py-1 text-[11px] font-medium text-primary-300 hover:bg-primary-500/30"
                      >
                        Auto-fill from transcript
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <p className="pb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Font
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {CAPTION_FONTS.map((f) => (
                      <button
                        key={f.key}
                        onClick={() => setFont(f.key)}
                        style={{ fontFamily: f.cssVar }}
                        className={cn(
                          "truncate rounded-lg border px-3 py-2 text-sm transition-colors",
                          font === f.key
                            ? "border-primary-500 bg-primary-500/10 text-primary-200"
                            : "border-white/10 bg-white/[0.03] text-zinc-300 hover:border-white/20"
                        )}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="pb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Position
                  </p>
                  <div className="flex overflow-hidden rounded-lg border border-white/10">
                    {(
                      [
                        ["top", "Top"],
                        ["middle", "Middle"],
                        ["bottom", "Bottom"],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        onClick={() => setPosition(key)}
                        className={cn(
                          "flex-1 py-2 text-xs font-medium transition-colors",
                          position === key
                            ? "bg-white/10 text-white"
                            : "text-zinc-400 hover:bg-white/5"
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <CollapsibleSection title="Text">
                <div>
                  <div className="flex items-baseline justify-between pb-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      Size
                    </p>
                    <span className="text-[10px] tabular-nums text-zinc-500">
                      {size > 0 ? `${size}px` : "Auto"}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={20}
                    max={200}
                    step={1}
                    value={size > 0 ? size : 60}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setSize(v === 60 ? 0 : v);
                    }}
                    onDoubleClick={() => setSize(0)}
                    className="h-1 w-full accent-primary-500"
                    aria-label="Caption size"
                  />
                </div>

                <div>
                  <div className="flex items-baseline justify-between pb-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      Words per screen
                    </p>
                    <span className="text-[10px] tabular-nums text-zinc-500">
                      {wordsPerCue > 0 ? `${wordsPerCue} word${wordsPerCue === 1 ? "" : "s"}` : "Off"}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={12}
                    step={1}
                    value={wordsPerCue > 0 ? wordsPerCue : 1}
                    onChange={(e) => setWordsPerCue(Number(e.target.value))}
                    onDoubleClick={() => setWordsPerCue(0)}
                    className="h-1 w-full accent-primary-500"
                    aria-label="Words per screen"
                  />
                  <p className="pt-1 text-[10px] leading-snug text-zinc-600">
                    Show N words at a time · double-click the slider to turn off
                  </p>
                </div>

                <div>
                  <div className="flex items-baseline justify-between pb-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      Caption width
                    </p>
                    <span className="text-[10px] tabular-nums text-zinc-500">{capWidth}%</span>
                  </div>
                  <input
                    type="range"
                    min={30}
                    max={100}
                    step={5}
                    value={capWidth}
                    onChange={(e) => setCapWidth(Number(e.target.value))}
                    className="h-1 w-full accent-primary-500"
                    aria-label="Caption width"
                  />
                  <p className="pt-1 text-[10px] leading-snug text-zinc-600">
                    How wide the caption box gets before text wraps
                  </p>
                </div>

                <div>
                  <div className="flex items-baseline justify-between pb-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      Letter spacing
                    </p>
                    <span className="text-[10px] tabular-nums text-zinc-500">
                      {letterSpacing === 0 ? "Off" : `${letterSpacing}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-10}
                    max={100}
                    step={5}
                    value={letterSpacing}
                    onChange={(e) => setLetterSpacing(Number(e.target.value))}
                    onDoubleClick={() => setLetterSpacing(0)}
                    className="h-1 w-full accent-primary-500"
                    aria-label="Letter spacing"
                  />
                  <p className="pt-1 text-[10px] leading-snug text-zinc-600">
                    Space between caption letters · double-click the slider to reset
                  </p>
                </div>

                <div>
                  <div className="flex items-baseline justify-between pb-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      Word spacing
                    </p>
                    <span className="text-[10px] tabular-nums text-zinc-500">
                      {wordSpacing === 0 ? "Off" : `+${wordSpacing}`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={5}
                    step={1}
                    value={wordSpacing}
                    onChange={(e) => setWordSpacing(Number(e.target.value))}
                    onDoubleClick={() => setWordSpacing(0)}
                    className="h-1 w-full accent-primary-500"
                    aria-label="Word spacing"
                  />
                  <p className="pt-1 text-[10px] leading-snug text-zinc-600">
                    Extra space between words · double-click the slider to turn off
                  </p>
                </div>
                </CollapsibleSection>

                <div>
                  <p className="pb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Text colour
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {TEXT_COLORS.map((c) => (
                      <button
                        key={c}
                        onClick={() => setTextColor(c)}
                        aria-label={c === "#ffffff" ? "Template default" : c}
                        className={cn(
                          "h-7 w-7 rounded-full border transition-transform",
                          textColor.toLowerCase() === c.toLowerCase()
                            ? "scale-110 border-primary-500 ring-2 ring-primary-500/40"
                            : "border-white/20 hover:scale-105"
                        )}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                  <p className="pt-1.5 text-[10px] text-zinc-600">
                    White keeps the caption template's own default colour
                  </p>
                </div>
                <div>
                  <p className="pb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Animation
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {CAPTION_ANIMS.map((a) => (
                      <button
                        key={a.id}
                        onClick={() => setCaptionAnim(a.id)}
                        className={cn(
                          "rounded-full border px-2.5 py-1 text-[10px] font-medium transition-colors",
                          captionAnim === a.id
                            ? "border-primary-500 bg-primary-500/10 text-primary-200"
                            : "border-white/10 bg-white/[0.03] text-zinc-300 hover:border-white/20"
                        )}
                      >
                        {a.label}
                      </button>
                    ))}
                  </div>
                  <p className="pt-1.5 text-[10px] text-zinc-600">
                    How caption words behave while they are spoken
                  </p>
                </div>

                <div className="border-t border-white/10 pt-4">
                  <div className="flex items-center justify-between pb-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      Text overlays
                    </p>
                    <button
                      onClick={addTextOverlay}
                      disabled={overlays.length >= 10}
                      className="rounded-md bg-primary-500/20 px-2.5 py-1 text-[11px] font-medium text-primary-200 hover:bg-primary-500/30 disabled:opacity-40"
                    >
                      + Add text
                    </button>
                  </div>
                  {overlays.length === 0 ? (
                    <p className="text-[10px] leading-relaxed text-zinc-600">
                      Add standalone text — titles, labels, callouts. Drag it anywhere on the
                      video, pick the font, size and colour, and it renders exactly where you
                      placed it.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex flex-wrap gap-1.5">
                        {overlays.map((ov, i) => (
                          <button
                            key={ov.id}
                            onClick={() => setSelectedOverlayId(ov.id)}
                            className={cn(
                              "max-w-[140px] truncate rounded-full border px-2.5 py-1 text-[10px] font-medium transition-colors",
                              selectedOverlayId === ov.id
                                ? "border-primary-500 bg-primary-500/10 text-primary-200"
                                : "border-white/10 bg-white/[0.03] text-zinc-300 hover:border-white/20"
                            )}
                          >
                            {i + 1}. {ov.text || "Text"}
                          </button>
                        ))}
                      </div>
                      {selectedOverlay && (
                        <div className="space-y-3 rounded-lg border border-white/10 bg-white/[0.03] p-3">
                          <textarea
                            value={selectedOverlay.text}
                            onChange={(e) =>
                              patchOverlay(selectedOverlay.id, { text: e.target.value.slice(0, 200) })
                            }
                            rows={2}
                            maxLength={200}
                            placeholder="Overlay text — Enter for a new line"
                            className="w-full resize-none rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-sm outline-none placeholder:text-zinc-600 focus:border-primary-500/60"
                          />
                          <div className="grid grid-cols-3 gap-1.5">
                            {CAPTION_FONTS.slice(0, 9).map((f) => (
                              <button
                                key={f.key}
                                onClick={() => patchOverlay(selectedOverlay.id, { font: f.key })}
                                style={{ fontFamily: f.cssVar }}
                                className={cn(
                                  "truncate rounded-md border px-2 py-1 text-[10px] transition-colors",
                                  selectedOverlay.font === f.key
                                    ? "border-primary-500 bg-primary-500/10 text-primary-200"
                                    : "border-white/10 text-zinc-300 hover:border-white/25"
                                )}
                              >
                                {f.label}
                              </button>
                            ))}
                          </div>
                          <div>
                            <div className="flex items-baseline justify-between pb-1">
                              <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                                Size
                              </p>
                              <span className="text-[10px] tabular-nums text-zinc-500">
                                {selectedOverlay.size}px
                              </span>
                            </div>
                            <input
                              type="range"
                              min={20}
                              max={200}
                              step={1}
                              value={selectedOverlay.size}
                              onChange={(e) =>
                                patchOverlay(selectedOverlay.id, { size: Number(e.target.value) })
                              }
                              onDoubleClick={() => patchOverlay(selectedOverlay.id, { size: 60 })}
                              className="h-1 w-full accent-primary-500"
                              aria-label="Overlay size"
                            />
                            <p className="pt-1 text-[10px] leading-snug text-zinc-600">
                              Same px scale as the caption Size slider — 60px overlay = 60px caption
                            </p>
                          </div>

                          <div>
                            <div className="flex items-baseline justify-between pb-1">
                              <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                                Width
                              </p>
                              <span className="text-[10px] tabular-nums text-zinc-500">
                                {selectedOverlay.width ?? 90}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={20}
                              max={100}
                              step={5}
                              value={selectedOverlay.width ?? 90}
                              onChange={(e) =>
                                patchOverlay(selectedOverlay.id, { width: Number(e.target.value) })
                              }
                              className="h-1 w-full accent-primary-500"
                              aria-label="Overlay width"
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {TEXT_COLORS.map((c) => (
                              <button
                                key={c}
                                onClick={() => patchOverlay(selectedOverlay.id, { color: c })}
                                aria-label={`Overlay colour ${c}`}
                                className={cn(
                                  "h-6 w-6 rounded-full border transition-transform",
                                  selectedOverlay.color.toLowerCase() === c.toLowerCase()
                                    ? "scale-110 border-primary-500 ring-2 ring-primary-500/40"
                                    : "border-white/20 hover:scale-105"
                                )}
                                style={{ backgroundColor: c }}
                              />
                            ))}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              onClick={() => patchOverlay(selectedOverlay.id, { bold: !selectedOverlay.bold })}
                              className={cn(
                                "rounded-full border px-2.5 py-1 text-[10px] font-medium transition-colors",
                                selectedOverlay.bold
                                  ? "border-primary-500 bg-primary-500/15 text-primary-200"
                                  : "border-white/10 text-zinc-400 hover:border-white/25"
                              )}
                            >
                              Bold
                            </button>
                            <button
                              onClick={() => patchOverlay(selectedOverlay.id, { bg: !selectedOverlay.bg })}
                              className={cn(
                                "rounded-full border px-2.5 py-1 text-[10px] font-medium transition-colors",
                                selectedOverlay.bg
                                  ? "border-primary-500 bg-primary-500/15 text-primary-200"
                                  : "border-white/10 text-zinc-400 hover:border-white/25"
                              )}
                            >
                              Box
                            </button>
                            <button
                              onClick={() => patchOverlay(selectedOverlay.id, { x: 50 })}
                              className="rounded-full border border-white/10 px-2.5 py-1 text-[10px] font-medium text-zinc-400 hover:border-white/25"
                            >
                              Center H
                            </button>
                            <button
                              onClick={() => patchOverlay(selectedOverlay.id, { y: 50 })}
                              className="rounded-full border border-white/10 px-2.5 py-1 text-[10px] font-medium text-zinc-400 hover:border-white/25"
                            >
                              Center V
                            </button>
                            <button
                              onClick={() => removeTextOverlay(selectedOverlay.id)}
                              className="ml-auto rounded-full border border-red-500/40 px-2.5 py-1 text-[10px] font-medium text-red-300 hover:bg-red-500/15"
                            >
                              Delete
                            </button>
                          </div>
                          <p className="text-[10px] text-zinc-600">
                            Drag the text on the video to move it · hold Shift while dragging to
                            snap to the center lines
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === "music" && (
              <div className="space-y-4">
                <div className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Current track
                  </p>
                  <p className="pt-1 text-sm text-zinc-200">
                    {project?.music_title
                      ? `${project.music_title}${project.music_artist ? ` — ${project.music_artist}` : ""}`
                      : "No music set"}
                  </p>
                </div>

                <button
                  onClick={() => void aiPickMusic()}
                  disabled={aiMusicBusy}
                  className="w-full rounded-lg bg-primary-500/20 px-3 py-2 text-xs font-semibold text-primary-200 hover:bg-primary-500/30 disabled:opacity-50"
                >
                  {aiMusicBusy ? "Picking…" : "AI pick from transcript (10 credits)"}
                </button>

                <div>
                  <p className="pb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Mood
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {MUSIC_MOODS.map((m) => (
                      <button
                        key={m}
                        onClick={() => {
                          setMusicTabMood(m);
                          void loadMusicCatalog(m);
                        }}
                        className={cn(
                          "rounded-full border px-2.5 py-1 text-[10px] font-medium capitalize transition-colors",
                          musicTabMood === m
                            ? "border-primary-500 bg-primary-500/15 text-primary-200"
                            : "border-white/10 text-zinc-400 hover:border-white/25"
                        )}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                  <input
                    value={musicQuery}
                    onChange={(e) => setMusicQuery(e.target.value)}
                    placeholder="Search tracks or artists…"
                    className="w-full rounded-lg border border-white/10 bg-white/[0.04] py-2 pl-8 pr-3 text-xs text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-primary-500/60"
                  />
                </div>

                <div className="space-y-2">
                  {musicLoading && <p className="text-xs text-zinc-500">Loading catalog…</p>}
                  {musicFiltered.map((track) => (
                    <div
                      key={track.id}
                      className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] p-2 transition-colors hover:border-white/20"
                    >
                      <button
                        onClick={() => previewMusicTrack(track)}
                        aria-label="Preview"
                        className="shrink-0 rounded-full bg-white/10 p-1.5 text-zinc-200 hover:bg-white/20"
                      >
                        {musicPlaying === track.id ? (
                          <Pause className="h-3.5 w-3.5" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs text-zinc-200">{track.name}</p>
                        <p className="truncate text-[10px] text-zinc-500">{track.artist}</p>
                      </div>
                      <button
                        onClick={() => void applyMusicTrack(track)}
                        className="shrink-0 rounded-full bg-white px-2.5 py-1 text-[10px] font-semibold text-black hover:bg-zinc-200"
                      >
                        Use
                      </button>
                    </div>
                  ))}
                  {!musicLoading && musicFiltered.length === 0 && musicTracks !== null && (
                    <p className="text-xs text-zinc-500">
                      No tracks match{musicQuery ? ` "${musicQuery}"` : " this mood"} — try
                      another mood.
                    </p>
                  )}
                </div>

                <p className="text-[10px] leading-relaxed text-zinc-600">
                  Applies to the project's background music. Re-render this clip to hear the
                  new track.
                </p>
              </div>
            )}

            {tab === "brand" && (
              <div className="space-y-6">
                <div>
                  <div className="flex items-center justify-between pb-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      Stroke
                    </p>
                    <button
                      role="switch"
                      aria-checked={stroke}
                      onClick={() => setStroke((v) => !v)}
                      className={cn(
                        "relative h-5 w-9 rounded-full transition-colors",
                        stroke ? "bg-primary-500" : "bg-zinc-700"
                      )}
                    >
                      <span
                        className={cn(
                          "absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all",
                          stroke ? "left-[18px]" : "left-0.5"
                        )}
                      />
                    </button>
                  </div>
                  <div className={cn("space-y-3", !stroke && "pointer-events-none opacity-40")}>
                    <div className="flex flex-wrap gap-2">
                      {["#000000", "#ffffff", "#ff5d1c", "#111111"].map((c) => (
                        <button
                          key={c}
                          onClick={() => setStrokeColor(c)}
                          aria-label={`Stroke ${c}`}
                          className={cn(
                            "h-6 w-6 rounded-full border",
                            strokeColor.toLowerCase() === c.toLowerCase()
                              ? "border-primary-500 ring-2 ring-primary-500/40"
                              : "border-white/20"
                          )}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="w-10 text-[10px] text-zinc-500">{strokeSize}px</span>
                      <input
                        type="range"
                        min={1}
                        max={10}
                        value={strokeSize}
                        onChange={(e) => setStrokeSize(Number(e.target.value))}
                        className="h-1 flex-1 accent-primary-500"
                        aria-label="Stroke size"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between pb-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      Drop shadow
                    </p>
                    <button
                      role="switch"
                      aria-checked={shadow}
                      onClick={() => setShadow((v) => !v)}
                      className={cn(
                        "relative h-5 w-9 rounded-full transition-colors",
                        shadow ? "bg-primary-500" : "bg-zinc-700"
                      )}
                    >
                      <span
                        className={cn(
                          "absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all",
                          shadow ? "left-[18px]" : "left-0.5"
                        )}
                      />
                    </button>
                  </div>
                  <div className={cn("space-y-3", !shadow && "pointer-events-none opacity-40")}>
                    <div className="flex flex-wrap gap-2">
                      {["#000000", "#ffffff", "#1e1b4b", "#111111"].map((c) => (
                        <button
                          key={c}
                          onClick={() => setShadowColor(c)}
                          aria-label={`Shadow ${c}`}
                          className={cn(
                            "h-6 w-6 rounded-full border",
                            shadowColor.toLowerCase() === c.toLowerCase()
                              ? "border-primary-500 ring-2 ring-primary-500/40"
                              : "border-white/20"
                          )}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="w-10 text-[10px] text-zinc-500">{shadowSize}px</span>
                      <input
                        type="range"
                        min={1}
                        max={10}
                        value={shadowSize}
                        onChange={(e) => setShadowSize(Number(e.target.value))}
                        className="h-1 flex-1 accent-primary-500"
                        aria-label="Shadow size"
                      />
                    </div>
                  </div>
                </div>

                <p className="text-[10px] leading-relaxed text-zinc-600">
                  Brand effects render with your caption template and apply to every
                  word-synced caption in this clip.
                </p>
              </div>
            )}
          </div>
        </aside>

        {/* Tool rail (CapCut / Opus-style vertical icon dock) */}
        <nav className="hidden w-[72px] shrink-0 flex-col items-center gap-1 border-l border-white/[0.06] bg-[#0f0f10] py-3 md:flex">
          {TOOL_TABS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              onClick={() => selectTab(key)}
              aria-pressed={tab === key}
              className={cn(
                "group flex w-14 flex-col items-center gap-1 rounded-xl py-2 text-[10px] font-medium transition-colors",
                tab === key ? "bg-white/[0.08] text-white" : "text-zinc-500 hover:bg-white/[0.04] hover:text-zinc-200"
              )}
            >
              <span
                className={cn(
                  "flex h-8 w-8 items-center justify-center rounded-lg transition-colors",
                  tab === key ? "bg-primary-500 text-white shadow-md shadow-primary-500/30" : ""
                )}
              >
                <Icon className="h-[18px] w-[18px]" />
              </span>
              {label}
            </button>
          ))}
        </nav>
      </div>

      {/* ---------- Toolbar: edit tools · transport · zoom ---------- */}
      <div className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-t border-white/[0.06] bg-[#0f0f10] px-2 py-1.5 sm:px-4">
        <div className="flex items-center gap-0.5">
          <ToolbarButton
            label={`Split at ${formatClock(clamp(playheadSource - startTime, 0, clipDuration))}`}
            shortcut="S"
            onClick={() => void handleSplit()}
            disabled={saving}
          >
            <Scissors className="h-4 w-4" />
          </ToolbarButton>
          <ToolbarButton label="Duplicate clip" onClick={() => void handleDuplicate()} disabled={saving}>
            <Copy className="h-4 w-4" />
          </ToolbarButton>
          <ToolbarButton label="Delete caption at playhead" onClick={deleteActiveCue} disabled={!activeCue}>
            <Trash2 className="h-4 w-4" />
          </ToolbarButton>
          <span className="mx-1 hidden h-5 w-px bg-white/10 sm:block" />
          <ToolbarButton
            label="Add text"
            onClick={() => {
              addTextOverlay();
              setTab("text");
            }}
            className="hidden sm:flex"
          >
            <TypeIcon className="h-4 w-4" />
          </ToolbarButton>
        </div>

        <div className="flex items-center gap-1">
          <ToolbarButton label="Previous frame (←)" onClick={() => stepFrame(-1)} className="hidden sm:flex">
            <SkipBack className="h-4 w-4" />
          </ToolbarButton>
          <button
            onClick={togglePlay}
            aria-label={playing ? "Pause" : "Play"}
            title="Play / pause (Space)"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-black transition-transform hover:scale-105"
          >
            {playing ? <Pause className="h-4 w-4 fill-current" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}
          </button>
          <ToolbarButton label="Next frame (→)" onClick={() => stepFrame(1)} className="hidden sm:flex">
            <SkipForward className="h-4 w-4" />
          </ToolbarButton>
          <span className="ml-2 font-mono text-xs tabular-nums text-zinc-300">
            {formatClock(clipTime)}
            <span className="text-zinc-600"> / {formatClock(clipDuration)}</span>
          </span>
        </div>

        <div className="flex items-center justify-end gap-2">
          <div className="hidden items-center gap-1.5 lg:flex">
            <button
              onClick={() => setMuted((v) => !v)}
              aria-label={muted ? "Unmute" : "Mute"}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.07] hover:text-white"
            >
              {muted || volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => {
                setVolume(Number(e.target.value));
                setMuted(Number(e.target.value) === 0);
              }}
              className="h-1 w-20 accent-white"
              aria-label="Preview volume"
            />
            <span className="mx-1 h-5 w-px bg-white/10" />
          </div>
          <button
            onClick={() => setZoom((z) => clamp(z / 1.5, 4, 160))}
            aria-label="Zoom out"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.07] hover:text-white"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <input
            type="range"
            min={4}
            max={160}
            step={1}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="hidden h-1 w-24 accent-white sm:block"
            aria-label="Timeline zoom"
          />
          <button
            onClick={() => setZoom((z) => clamp(z * 1.5, 4, 160))}
            aria-label="Zoom in"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.07] hover:text-white"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* ---------- Multi-track timeline ---------- */}
      <div className="shrink-0 border-t border-white/[0.06] bg-[#0b0b0c] pb-1 pt-0.5">
        <ClipTimeline
          duration={clipDuration}
          runway={120}
          playhead={clipTime}
          onTrim={(s, e) => trim(s + startTime, e + startTime)}
          onTrimStart={pushHistory}
          onScrub={(t) => scrub(t + startTime)}
          pxPerSec={zoom}
          maxDuration={sourceDuration - startTime || undefined}
          cues={cues}
          activeCueId={activeCue?.id ?? null}
          onCueClick={(c) => {
            scrub(startTime + c.start + 0.01);
            setTab("text");
          }}
          overlays={overlays}
          selectedOverlayId={selectedOverlayId}
          onOverlayClick={(id) => {
            setSelectedOverlayId(id);
            setTab("text");
          }}
        />
      </div>
    </div>
  );
}
