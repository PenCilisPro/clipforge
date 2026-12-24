"use client";

/**
 * Full-screen clip editor (StreamPal-style dark workspace).
 *
 * Layout: top bar (name + Render & save) · video preview with safe zones and
 * a live karaoke caption overlay · right panel with Frame / Text / Music /
 * Brand tabs · toolbar + trim timeline at the bottom.
 *
 * "Render & save" POSTs the same /api/clips/:id/edit payload the pipeline
 * already accepts, extended with caption position/size, output aspect,
 * video zoom/pan, and draggable text overlays.

 */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  ChevronLeft,
  Columns2,
  Combine,
  Delete as DeleteIcon,
  PencilLine,
  SquareSplitHorizontal,
  TextCursor,
  Copy,
  Contrast,
  Droplets,
  FlipHorizontal2,
  FlipVertical2,
  Frame as FrameIcon,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  Play,
  Redo2,
  RotateCcw,
  RotateCw,
  Scissors,
  ScrollText,
  Search,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sun,
  Trash2,
  Type as TypeIcon,
  Undo2,
  Upload,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
  Music as MusicIcon,
  Stamp,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";

import { apiFetch } from "@/lib/api";
import type { Clip, Project } from "@/lib/types";
import { CAPTION_FONTS } from "@/lib/types";
import { cuesToSrtText, parseSrt, type SrtCue } from "@/lib/srt-client";
import { clamp, cuesFromTranscript, MIN_CLIP_SECONDS } from "@/lib/timeline";
import { CAPTION_ANIMS, wordAnimStyle, type CaptionAnimId } from "@/lib/caption-anim";
import {
  cleanMarks,
  joinWords,
  keywordColor,
  matchMarks,
  splitWords,
  THAI_RE,
  wordGap,
  type CaptionMark,
} from "@/lib/caption-text";
import { CaptionMarksEditor } from "@/components/dashboard/caption-marks-editor";
import {
  autoHookY,
  HOOK_DEFAULTS,
  HOOK_LIMITS,
  hookFontSize,
  hookHalf,
  hookLines,
  hookOpacity,
  normalizeHookStyle,
  type HookStyle,
} from "@/lib/hook";
import { cn, uuid } from "@/lib/utils";
import {
  cutForWords,
  restoreForWords,
  subtractRange,
  timeCues,
  withoutCutWords,
  wordsInWindow,
  type Range,
} from "@/lib/word-cuts";
import { ClipTimeline } from "@/components/dashboard/clip-timeline";
import { ColorPicker } from "@/components/dashboard/color-picker";
import { TranscriptPanel } from "@/components/dashboard/transcript-panel";
import { useFilmstrip } from "@/components/dashboard/use-filmstrip";
import {
  SAFE_ZONE_OPTIONS,
  SafeZoneOverlay,
  type SafeZonePlatform,
} from "@/components/dashboard/safe-zone-overlay";
import { PlatformIcon } from "@/components/landing/platform-icons";

type Tab = "words" | "frame" | "text" | "brand" | "music";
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
  /** On-screen window, clip-relative seconds (timeline lane). Absent on
   *  overlays saved before timing existed = visible for the whole clip. */
  start?: number;
  end?: number;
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
    const raw = splitWords(c.text);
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
      text: joinWords(chunk.map((w) => w.word)),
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
        <span className="text-[13px] font-semibold text-zinc-200">{title}</span>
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

/** Removed material inside [winStart, winEnd] given the kept ranges. `min` =
 *  the shortest gap that counts as a cut (mirrors the worker's sanitizeSegments). */
function gapsFromSegments(segs: unknown, winStart: number, winEnd: number, min: number): Range[] {
  if (!Array.isArray(segs) || segs.length === 0) return [];
  const ranges = (segs as { start?: unknown; end?: unknown }[])
    .map((r) => ({ start: Number(r?.start), end: Number(r?.end) }))
    .filter((r) => Number.isFinite(r.start) && Number.isFinite(r.end) && r.end > r.start)
    .sort((a, b) => a.start - b.start);
  if (ranges.length === 0) return [];
  const gaps: Range[] = [];
  let cursor = winStart;
  for (const r of ranges) {
    const st = Math.min(winEnd, Math.max(winStart, r.start));
    const en = Math.min(winEnd, Math.max(winStart, r.end));
    if (st > cursor + min) gaps.push({ start: cursor, end: Math.min(st, winEnd) });
    cursor = Math.max(cursor, en);
  }
  if (cursor < winEnd - min) gaps.push({ start: cursor, end: winEnd });
  return gaps;
}

/** Sorted, merged ranges clipped to the window. */
function normalizeRanges(ranges: Range[], winStart: number, winEnd: number): Range[] {
  const out: Range[] = [];
  for (const r of [...ranges].sort((a, b) => a.start - b.start)) {
    const st = Math.max(winStart, r.start);
    const en = Math.min(winEnd, r.end);
    if (en - st < 0.05) continue;
    const last = out[out.length - 1];
    if (last && st <= last.end + 0.01) last.end = Math.max(last.end, en);
    else out.push({ start: st, end: en });
  }
  return out;
}

/** New text for a cue; keeps word timings only while the word count holds. */
function withCueText(cue: SrtCue, text: string): SrtCue {
  const next = splitWords(text);
  if (cue.words && cue.words.length === next.length) {
    return { ...cue, text, words: cue.words.map((w, i) => ({ ...w, word: next[i] })) };
  }
  return { ...cue, text, words: undefined };
}

const RAIL: { key: Tab; label: string; title: string; icon: LucideIcon }[] = [
  { key: "words", label: "Words", title: "Edit by words", icon: ScrollText },
  { key: "frame", label: "Frame", title: "Frame and canvas", icon: FrameIcon },
  { key: "text", label: "Text", title: "Captions and text", icon: TypeIcon },
  { key: "music", label: "Audio", title: "Music", icon: MusicIcon },
  { key: "brand", label: "Brand", title: "Brand", icon: Stamp },
];

/** Icon-only timeline tool with a tooltip that names the action and key. */
function ToolButton({
  label,
  shortcut,
  onClick,
  disabled,
  children,
}: {
  label: string;
  shortcut?: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={shortcut ? `${label} (${shortcut})` : label}
      title={shortcut ? `${label}  ${shortcut}` : label}
      className="grid h-8 w-8 place-items-center rounded-md text-zinc-300 transition-colors hover:bg-white/[0.07] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35"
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
  // Timeline cuts (absolute source seconds): split points, and the sections
  // deleted between them. Deleted middle sections render as skipped ranges.
  const [removedRanges, setRemovedRanges] = useState<Range[]>([]);
  const [cutPoints, setCutPoints] = useState<number[]>([]);
  // Caption line being edited in place on the preview (double-click).
  const [editingCueId, setEditingCueId] = useState<string | null>(null);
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
  // Follow the speaker (applied by the render; a manual zoom or rotation wins).
  const [followSpeaker, setFollowSpeaker] = useState(true);
  // On-screen hook for the opening seconds. hookIdeas = what the AI wrote.
  const [hookOn, setHookOn] = useState(false);
  const [hookText, setHookText] = useState("");
  const [hookIdeas, setHookIdeas] = useState<string[]>([]);
  // Time on screen, fades and height (y null = placed by the renderer).
  const [hookStyle, setHookStyle] = useState<HookStyle>(HOOK_DEFAULTS);
  // Keywords in color and the emoji shown with them.
  const [marks, setMarks] = useState<CaptionMark[]>([]);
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
      followSpeaker,
      hookOn,
      hookText,
      hookStyle: { ...hookStyle },
      marks,
      startTime,
      endTime,
      removedRanges: removedRanges.map((r) => ({ ...r })),
      cutPoints: [...cutPoints],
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
    setFollowSpeaker(s.followSpeaker);
    setHookOn(s.hookOn);
    setHookText(s.hookText);
    setHookStyle(s.hookStyle);
    setMarks(s.marks);
    setStartTime(s.startTime);
    setEndTime(s.endTime);
    setRemovedRanges(s.removedRanges);
    setCutPoints(s.cutPoints);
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
  const captionInputRef = useRef<HTMLInputElement | null>(null);
  const overlayPanelRef = useRef<HTMLDivElement | null>(null);
  const [ovDragging, setOvDragging] = useState(false);
  const ovDragRef = useRef<{ id: string; px: number; py: number; x: number; y: number } | null>(null);
  const pendingOvRef = useRef<{ id: string; x: number; y: number; gx: boolean; gy: boolean; sh: boolean } | null>(null);
  const rafOvRef = useRef<number | null>(null);
  // Live canvas box size — overlay font sizes are % of canvas height.
  const [canvasPx, setCanvasPx] = useState({ w: 0, h: 0 });

  // UI state
  const [tab, setTab] = useState<Tab>("text");
  const [safeZone, setSafeZoneState] = useState<SafeZonePlatform | null>(null);
  // Remember the last platform across clips.
  useEffect(() => {
    const saved = localStorage.getItem("cf-safe-zone");
    if (saved === "tiktok" || saved === "reels" || saved === "shorts") setSafeZoneState(saved);
  }, []);
  const setSafeZone = (next: SafeZonePlatform | null) => {
    setSafeZoneState(next);
    if (next) localStorage.setItem("cf-safe-zone", next);
    else localStorage.removeItem("cf-safe-zone");
  };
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
  const removedGaps = useMemo(
    () => normalizeRanges(removedRanges, startTime, endTime),
    [removedRanges, startTime, endTime]
  );
  // What the render keeps: the window minus deleted sections.
  const keptRanges = useMemo(() => {
    const out: Range[] = [];
    let cursor = startTime;
    for (const g of removedGaps) {
      if (g.start > cursor + 0.01) out.push({ start: cursor, end: g.start });
      cursor = Math.max(cursor, g.end);
    }
    if (endTime > cursor + 0.01) out.push({ start: cursor, end: endTime });
    return out;
  }, [removedGaps, startTime, endTime]);
  const keptDuration = keptRanges.reduce((sum, r) => sum + (r.end - r.start), 0);
  // Section boundaries: clip edges, split points and deleted-range edges.
  const sectionBounds = useMemo(() => {
    const pts = [startTime, endTime];
    for (const p of cutPoints) if (p > startTime + 0.05 && p < endTime - 0.05) pts.push(p);
    for (const g of removedGaps) pts.push(g.start, g.end);
    return Array.from(new Set(pts.map((p) => Number(p.toFixed(3))))).sort((x, y) => x - y);
  }, [startTime, endTime, cutPoints, removedGaps]);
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
        // An editor-saved edit list wins over the AI's scene cuts.
        setRemovedRanges(
          gapsFromSegments(
            (found as any).segments ?? (found as any).intel_json?.edit?.segments,
            Number(found.start_time),
            Number(found.end_time),
            (found as any).segments ? 0.03 : 0.5
          )
        );
        setCutPoints([]);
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
        setFollowSpeaker((found.video_reframe ?? loaded.video_reframe) !== "off");
        const ideas: string[] = ((found as any).intel_json?.hook_captions ?? []).filter(
          (h: unknown) => typeof h === "string" && h.trim()
        );
        const savedHook =
          found.hook_caption ?? (loaded.show_hook === false ? "" : (ideas[0] ?? ""));
        setHookIdeas(ideas);
        setHookText(savedHook);
        setHookOn(savedHook.trim() !== "");
        setHookStyle(normalizeHookStyle(found.hook_style));
        setMarks(cleanMarks(found.caption_marks));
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
                ...(o?.start != null &&
                o?.end != null &&
                Number.isFinite(Number(o.start)) &&
                Number.isFinite(Number(o.end))
                  ? { start: Math.max(0, Number(o.start)), end: Math.max(0.1, Number(o.end)) }
                  : {}),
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
    // Jump over cut material so the preview matches the exported clip.
    let skipped = skipOutOfCut(t);
    if (skipped >= end - 0.02) skipped = skipOutOfCut(start); // the ending was cut: loop
    if (skipped !== t && !video.seeking) {
      video.currentTime = skipped;
      t = skipped;
    }
    setClipTime(clamp(t - start, 0, dur));
    setPlayheadSource(clamp(t, start, end));
  };

  // timeupdate fires about 4 times a second, long enough to hear a deleted
  // word. While playing, look for the next cut on every frame instead.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const watch = () => {
      const video = videoRef.current;
      if (video && !video.seeking && skipOutOfCut(video.currentTime) !== video.currentTime) handleTimeUpdate();
      raf = requestAnimationFrame(watch);
    };
    raf = requestAnimationFrame(watch);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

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

  // The captions as they were when a trim drag began: they are timed from the
  // clip's start, so moving that start has to move them too.
  const trimFromRef = useRef<{ start: number; cues: SrtCue[]; overlays: TextOverlay[] } | null>(null);
  const trim = useCallback((start: number, end: number) => {
    const from = trimFromRef.current;
    if (from) shiftClipLocal(start - from.start, from);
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
    // CapCut default: a 3 s block starting at the playhead (pulled back if
    // the playhead sits near the end so the block still fits).
    const len = Math.min(3, clipDuration);
    const start = clamp(clipTime, 0, Math.max(0, clipDuration - len));
    const ov: TextOverlay = {
      start: Number(start.toFixed(2)),
      end: Number((start + len).toFixed(2)),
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

  // ---------- Timeline lanes (CapCut-style stretchable blocks) ----------
  /** Move/stretch a caption line; its word timings scale along so the
   *  karaoke word-pop stays in step with the new window. */
  function retimeCue(id: string, start: number, end: number) {
    setCues((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const k = (end - start) / Math.max(0.001, c.end - c.start);
        return {
          ...c,
          start,
          end,
          words: c.words?.map((w) => ({
            ...w,
            start: start + (w.start - c.start) * k,
            end: start + (w.end - c.start) * k,
          })),
        };
      })
    );
    setResetSrt(false);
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

  // ---------- Opening hook ----------
  // Its clock is the finished clip's: material cut from the opening doesn't
  // count, so fades land where the export has them.
  const outputTime = (source: number) =>
    keptRanges.reduce((sum, k) => sum + Math.max(0, Math.min(source, k.end) - k.start), 0);

  /** Bring the hook into view while it is being changed. */
  function peekHook(style: HookStyle) {
    const video = videoRef.current;
    if (hookOpacity(style, outputTime(playheadSource), keptDuration) > 0) return;
    video?.pause();
    scrub(startTime + style.fade_in + 0.05);
  }

  function changeHookStyle(patch: Partial<HookStyle>) {
    const next = normalizeHookStyle({ ...hookStyle, ...patch });
    setHookStyle(next);
    peekHook(next);
  }

  const hookRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = hookRef.current;
    if (!el) return;
    let raf = 0;
    // timeupdate fires about 4 times a second, far too coarse for a fade, so
    // follow the video itself while it plays.
    const paint = () => {
      const source = playing && videoRef.current ? videoRef.current.currentTime : playheadSource;
      const opacity = hookOpacity(hookStyle, outputTime(source), keptDuration);
      el.style.opacity = String(opacity);
      el.style.visibility = opacity > 0 ? "visible" : "hidden";
      if (playing) raf = requestAnimationFrame(paint);
    };
    paint();
    return () => cancelAnimationFrame(raf);
  });

  // The renderer's own choice is only still true while nothing it depends on
  // has changed since that render.
  const renderedHookY =
    clip?.hook_auto_y != null &&
    startTime === Number(clip.start_time) &&
    position === (clip.caption_position ?? "bottom") &&
    capY === (clip.caption_y != null ? Number(clip.caption_y) : null)
      ? Number(clip.hook_auto_y)
      : null;
  const shownHookY =
    hookStyle.y ??
    renderedHookY ??
    autoHookY(hookHalf(hookText, dims.w, dims.h), position, capY) * 100;

  const hookDragRef = useRef<{ py: number; y: number } | null>(null);
  function onHookPointerDown(e: React.PointerEvent<HTMLSpanElement>) {
    if (e.button !== 0) return;
    pushHistory();
    e.currentTarget.setPointerCapture(e.pointerId);
    hookDragRef.current = { py: e.clientY, y: shownHookY };
    setTab("text");
  }
  function onHookPointerMove(e: React.PointerEvent<HTMLSpanElement>) {
    const start = hookDragRef.current;
    const box = canvasBoxRef.current?.getBoundingClientRect();
    if (!start || !box || Math.abs(e.clientY - start.py) < 3) return;
    const y = clamp(start.y + ((e.clientY - start.py) / box.height) * 100, 5, 95);
    setHookStyle((prev) => ({ ...prev, y: Number(y.toFixed(1)) }));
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
    setCues((prev) => prev.map((c) => (c.id === activeCue.id ? withCueText(activeCue, text) : c)));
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

  // ---------- Timeline cut tools ----------
  /** The kept section under source time t (null if t sits in a deleted range). */
  function sectionAt(t: number): Range | null {
    for (let i = 0; i < sectionBounds.length - 1; i++) {
      const a = sectionBounds[i];
      const b = sectionBounds[i + 1];
      const last = i === sectionBounds.length - 2;
      if (t >= a - 0.001 && (t < b - 0.001 || (last && t <= b + 0.001))) {
        const removed = removedGaps.some((g) => g.start <= a + 0.01 && g.end >= b - 0.01);
        return removed ? null : { start: a, end: b };
      }
    }
    return null;
  }

  /** Split the clip at the playhead (adds a cut; the clip stays one clip). */
  function splitAtPlayhead() {
    const t = playheadSource;
    if (t <= startTime + 0.5 || t >= endTime - 0.5) {
      toast.error("Move the playhead inside the clip to split it");
      return;
    }
    if (sectionBounds.some((p) => Math.abs(p - t) < 0.5)) {
      toast.error("Too close to another cut — move the playhead at least 0.5 s away");
      return;
    }
    pushHistory();
    setCutPoints((prev) => [...prev, t].sort((x, y) => x - y));
  }

  /** Shift clip-relative cues/overlays when the clip start moves by delta. */
  function shiftClipLocal(delta: number, from = { cues, overlays }) {
    setCues(
      from.cues
        .map((c) => ({
          ...c,
          start: Math.max(0, c.start - delta),
          end: c.end - delta,
          words: c.words?.map((w) => ({ ...w, start: w.start - delta, end: w.end - delta })),
        }))
        .filter((c) => c.end > 0.05)
    );
    setOverlays(
      from.overlays.map((o) =>
        o.start != null && o.end != null
          ? { ...o, start: Math.max(0, o.start - delta), end: Math.max(0.2, o.end - delta) }
          : o
      )
    );
  }

  /** Delete the section under the playhead. Edge sections trim the clip. */
  function deleteSection() {
    const sec = sectionAt(playheadSource);
    if (!sec) return;
    if (sectionBounds.length <= 2) {
      toast.error("Split the clip first (S), then delete the part you don't want");
      return;
    }
    if (keptDuration - (sec.end - sec.start) < MIN_CLIP_SECONDS) {
      toast.error("A clip needs at least 3 seconds left");
      return;
    }
    pushHistory();
    videoRef.current?.pause();
    if (sec.start <= startTime + 0.01) {
      shiftClipLocal(sec.end - startTime);
      setStartTime(sec.end);
      setCutPoints((prev) => prev.filter((p) => p > sec.end + 0.01));
      scrub(sec.end);
    } else if (sec.end >= endTime - 0.01) {
      setEndTime(sec.start);
      setCutPoints((prev) => prev.filter((p) => p < sec.start - 0.01));
      scrub(sec.start);
    } else {
      setRemovedRanges((prev) => [...prev, sec]);
    }
    setResetSrt(false);
  }

  /** Bring a deleted middle section back (the timeline's Restore button). */
  function restoreSection(range: Range) {
    pushHistory();
    setRemovedRanges((prev) =>
      prev.flatMap((r) => {
        if (r.end <= range.start + 0.01 || r.start >= range.end - 0.01) return [r];
        const parts: Range[] = [];
        if (range.start - r.start > 0.05) parts.push({ start: r.start, end: range.start });
        if (r.end - range.end > 0.05) parts.push({ start: range.end, end: r.end });
        return parts;
      })
    );
  }

  // ---------- Edit by words ----------
  const spokenWords = useMemo(
    () => wordsInWindow(project?.transcript_json?.words, startTime, endTime),
    [project?.transcript_json, startTime, endTime]
  );

  /** Cut the video under words[from..to]. */
  function deleteWords(from: number, to: number): boolean {
    const next = normalizeRanges(
      [...removedRanges, cutForWords(spokenWords, from, to, removedGaps, startTime, endTime)],
      startTime,
      endTime
    );
    const left = endTime - startTime - next.reduce((sum, r) => sum + (r.end - r.start), 0);
    if (left < MIN_CLIP_SECONDS) {
      toast.error("A clip needs at least 3 seconds left");
      return false;
    }
    if (next.length >= 200) {
      toast.error("That is the most cuts one clip can have");
      return false;
    }
    pushHistory();
    setRemovedRanges(next);
    return true;
  }

  function restoreWords(from: number, to: number) {
    pushHistory();
    setRemovedRanges(
      subtractRange(removedGaps, restoreForWords(spokenWords, from, to, removedGaps, startTime, endTime))
    );
  }

  // ---------- Caption line tools ----------
  /** Split the caption at the playhead into two lines. */
  function splitCaption() {
    const c = activeCue;
    const t = clipTime;
    if (!c) {
      toast.error("No caption at the playhead");
      return;
    }
    if (t <= c.start + 0.2 || t >= c.end - 0.2) {
      toast.error("Move the playhead further inside the caption to split it");
      return;
    }
    let firstText: string;
    let secondText: string;
    let w1: SrtCue["words"];
    let w2: SrtCue["words"];
    if (c.words && c.words.length >= 2) {
      const firstAfter = c.words.findIndex((w) => w.start >= t);
      const k = clamp(firstAfter === -1 ? c.words.length - 1 : firstAfter, 1, c.words.length - 1);
      w1 = c.words.slice(0, k);
      w2 = c.words.slice(w1.length);
      firstText = joinWords(w1.map((w) => w.word));
      secondText = joinWords(w2.map((w) => w.word));
    } else {
      const words = splitWords(c.text);
      if (words.length < 2) {
        toast.error("A one-word caption can't be split");
        return;
      }
      const k = clamp(Math.round((words.length * (t - c.start)) / (c.end - c.start)), 1, words.length - 1);
      firstText = joinWords(words.slice(0, k));
      secondText = joinWords(words.slice(k));
    }
    pushHistory();
    setCues((prev) =>
      prev.flatMap((x) =>
        x.id === c.id
          ? [
              { ...x, end: t, text: firstText, words: w1 },
              { ...x, id: uuid(), start: t, text: secondText, words: w2 },
            ]
          : [x]
      )
    );
    setResetSrt(false);
  }

  /** Merge the caption at the playhead with the one after it. */
  function mergeCaption() {
    const c = activeCue;
    if (!c) {
      toast.error("No caption at the playhead");
      return;
    }
    const sorted = [...shownCues].sort((a, b) => a.start - b.start);
    const next = sorted[sorted.findIndex((x) => x.id === c.id) + 1];
    if (!next) {
      toast.error("This is the last caption — nothing to merge with");
      return;
    }
    pushHistory();
    const merged: SrtCue = {
      ...c,
      end: Math.max(c.end, next.end),
      text: joinWords([c.text.trim(), next.text.trim()]),
      words: c.words && next.words ? [...c.words, ...next.words] : undefined,
    };
    setCues((prev) => prev.filter((x) => x.id !== next.id).map((x) => (x.id === c.id ? merged : x)));
    setResetSrt(false);
  }

  /** Open the in-place editor on the caption at the playhead. */
  function editCaptionInPlace(cue: SrtCue | null = activeCue) {
    if (!cue) {
      toast.error("No caption at the playhead");
      return;
    }
    videoRef.current?.pause();
    setEditingCueId(cue.id);
  }

  function commitCaptionEdit(text: string) {
    const id = editingCueId;
    setEditingCueId(null);
    if (!id) return;
    const cue = shownCues.find((c) => c.id === id);
    const value = text.replace(/\s+/g, " ").trim().slice(0, 120);
    if (!cue || value === cue.text.trim()) return;
    if (!value) {
      toast.error("Caption can't be empty — use the trash button to delete the line");
      return;
    }
    pushHistory();
    setCues((prev) => prev.map((c) => (c.id === id ? withCueText(cue, value) : c)));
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
            ...(o.start != null && o.end != null
              ? { start: Number(o.start.toFixed(2)), end: Number(o.end.toFixed(2)) }
              : {}),
          })),
          output_aspect: aspect,
          video_fit: videoFit,
          video_background_blur: blur,
          video_reframe: followSpeaker ? "auto" : "off",
          hook_caption: hookOn ? hookText.trim() : "",
          hook_style: hookStyle,
          caption_marks: marks,
          caption_stroke: stroke,
          caption_stroke_color: strokeColor,
          caption_stroke_size: strokeSize,
          caption_shadow: shadow,
          caption_shadow_color: shadowColor,
          caption_shadow_size: shadowSize,
          start_time: startTime,
          end_time: endTime,
          // Kept ranges; one full-window range clears earlier cuts.
          segments: keptRanges.map((r) => ({
            start: Number(r.start.toFixed(3)),
            end: Number(r.end.toFixed(3)),
          })),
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

  // The lines as the finished clip has them: timed word by word, without the
  // words that were cut. `cues` keeps those words, so restoring brings them back.
  const shownCues = useMemo(() => {
    const cuts = removedGaps.map((g) => ({ start: g.start - startTime, end: g.end - startTime }));
    return timeCues(cues, spokenWords, startTime).flatMap((c) => withoutCutWords(c, cuts) ?? []);
  }, [cues, spokenWords, removedGaps, startTime]);

  const activeCue = useMemo(() => {
    const t = clipTime;
    return shownCues.find((c) => t >= c.start - 0.05 && t <= c.end + 0.05) ?? null;
  }, [shownCues, clipTime]);

  // Editor-wide keyboard shortcuts (ignored while typing):
  //   S = split at playhead · Delete/Backspace = remove selected overlay,
  //   else delete the section under the playhead · C = split caption ·
  //   M = merge caption with next · E/Enter = edit caption in place ·
  //   Space = play/pause · ←/→ = frame step · Cmd/Ctrl+Z / +Shift = undo/redo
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
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        deleteSection();
        return;
      }
      if (meta || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === "s") {
        e.preventDefault();
        splitAtPlayhead();
      } else if (key === "c") {
        e.preventDefault();
        splitCaption();
      } else if (key === "m") {
        e.preventDefault();
        mergeCaption();
      } else if (key === "e" || e.key === "Enter") {
        e.preventDefault();
        editCaptionInPlace();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    playheadSource,
    startTime,
    endTime,
    cues,
    clip,
    saving,
    selectedOverlayId,
    overlays,
    sectionBounds,
    removedGaps,
    activeCue,
    clipTime,
  ]);
  // Words-per-screen display cues (see regroupCuesForDisplay) — only the
  // live caption overlay uses these; the caption editor keeps the original
  // lines so text edits stay per-line.
  const displayCues = useMemo(
    () => (wordsPerCue > 0 ? regroupCuesForDisplay(shownCues, wordsPerCue) : shownCues),
    [shownCues, wordsPerCue]
  );
  // Marked words per caption, and the one caption where each mark's emoji shows.
  const markHits = useMemo(() => {
    const lines = displayCues.map((c) => (c.words?.length ? c.words.map((w) => w.word) : splitWords(c.text)));
    const hits = matchMarks(lines.flat(), marks);
    const used = new Set<CaptionMark>();
    const byCue = new Map<string, { keyword: boolean; emoji: string | null }[]>();
    let at = 0;
    displayCues.forEach((c, i) => {
      byCue.set(
        c.id,
        hits.slice(at, (at += lines[i].length)).map((hit) => {
          const emoji = hit?.mark.emoji && !used.has(hit.mark) ? hit.mark.emoji : null;
          if (hit && emoji) used.add(hit.mark);
          return { keyword: Boolean(hit?.mark.highlight), emoji };
        })
      );
    });
    return byCue;
  }, [displayCues, marks]);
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

  // Only three caption fonts have Thai letters; the render switches the same way.
  const shownFont =
    cues.some((c) => THAI_RE.test(c.text)) && !["kanit", "prompt", "mitr"].includes(font) ? "kanit" : font;
  const fontDef = CAPTION_FONTS.find((f) => f.key === shownFont) ?? CAPTION_FONTS[0];
  const editingCue = editingCueId ? shownCues.find((c) => c.id === editingCueId) ?? null : null;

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

  // Timeline tracks: caption segments (clip-relative) and a filmstrip.
  const timelineCaptions = useMemo(
    () => displayCues.map((c) => ({ start: c.start, end: c.end, text: c.text })),
    [displayCues]
  );
  const filmstrip = useFilmstrip(previewSrc, startTime, endTime);
  const activeCaptionIndex = useMemo(() => {
    const i = displayCues.findIndex((c) => clipTime >= c.start - 0.05 && clipTime <= c.end + 0.05);
    return i >= 0 ? i : null;
  }, [displayCues, clipTime]);
  const timelineOverlays = useMemo(
    () =>
      overlays.map((o) => ({
        id: o.id,
        text: o.text,
        color: o.color,
        // Untimed overlays (saved before timing) span the whole clip.
        start: o.start ?? 0,
        end: o.end ?? clipDuration,
      })),
    [overlays, clipDuration]
  );

  /** Caption block dragged/stretched on the timeline. Only when the track
   *  shows the stored lines 1:1 — with "words per screen" on, the blocks
   *  are regrouped previews and have no single line to retime. */
  const retimeCaptionFromTimeline =
    wordsPerCue > 0
      ? undefined
      : (index: number, start: number, end: number) => {
          const cue = displayCues[index];
          if (cue) retimeCue(cue.id, start, end);
        };

  /** Timeline caption double-clicked: jump into it and edit on the preview. */
  function editCaptionFromTimeline(index: number) {
    const cue = displayCues[index];
    if (!cue) return;
    const mid = Math.min(cue.start + 0.06, (cue.start + cue.end) / 2);
    scrub(startTime + mid);
    const line = shownCues.find((c) => mid >= c.start - 0.05 && mid <= c.end + 0.05) ?? null;
    editCaptionInPlace(line);
  }

  /** Timeline caption box clicked: jump into it and open its text for editing. */
  function selectCaptionFromTimeline(index: number) {
    const cue = displayCues[index];
    if (!cue) return;
    videoRef.current?.pause();
    // A hair past the start, so the cue under the playhead is this one and
    // not the previous cue that ends on the same frame.
    scrub(startTime + Math.min(cue.start + 0.06, (cue.start + cue.end) / 2));
    setSelectedOverlayId(null);
    setTab("text");
    requestAnimationFrame(() => {
      const input = captionInputRef.current;
      input?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      input?.focus({ preventScroll: true });
      input?.select();
    });
  }

  /** Timeline overlay lane clicked: select that overlay in the Text panel. */
  function selectOverlayFromTimeline(id: string) {
    setSelectedOverlayId(id);
    setTab("text");
    // Bring a timed block on screen so it is visible while editing.
    const ov = overlays.find((o) => o.id === id);
    if (ov?.start != null && ov.end != null && (clipTime < ov.start || clipTime > ov.end))
      scrub(startTime + ov.start + 0.01);
    requestAnimationFrame(() =>
      overlayPanelRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" })
    );
  }

  // ---------- Render ----------
  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background text-zinc-400">
        <div className="flex items-center gap-3 rounded-full border border-white/10 bg-white/[0.03] px-5 py-2.5 text-sm shadow-2xl backdrop-blur">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary-500/30 border-t-primary-400" />
          Loading editor…
        </div>
      </div>
    );
  }

  if (!clip) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4 bg-background">
        <p className="text-sm text-zinc-400">Clip not found</p>
        <Link
          href={`/dashboard/projects/${projectId}`}
          className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-600"
        >
          Back to project
        </Link>
      </div>
    );
  }

  const sourceName = clip.title
    ? `${clip.title.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "clip"}.mp4`
    : "clip.mp4";

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#0b0b0f] text-zinc-100">
      {/* ---------- Top bar ---------- */}
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border bg-card px-2 sm:px-3">
        <Link
          href={`/dashboard/projects/${projectId}`}
          aria-label="Back to project"
          title="Back to project"
          className="grid h-8 w-8 place-items-center rounded-md text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white"
        >
          <ChevronLeft className="h-5 w-5" />
        </Link>
        <span className="h-5 w-px bg-border" aria-hidden />
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <label htmlFor="clip-name" className="sr-only">
            Clip name
          </label>
          <input
            id="clip-name"
            value={name}
            onChange={(e) => {
              nameDirtyRef.current = true;
              setName(e.target.value);
            }}
            placeholder="Name this clip (used as the file name)"
            className="h-8 w-64 min-w-0 max-w-full rounded-md border border-transparent bg-transparent px-2 text-sm font-medium text-zinc-100 outline-none transition-colors placeholder:text-zinc-400 hover:border-white/10 focus:border-primary/60 focus:bg-white/[0.03]"
          />
          <div className="hidden min-w-0 items-center gap-1.5 text-xs text-zinc-400 lg:flex">
            <span className="max-w-56 truncate">{sourceName}</span>
            <span aria-hidden>·</span>
            <span className="tabular-nums">{formatShort(keptDuration)}</span>
            <span aria-hidden>·</span>
            <Link
              href={`/dashboard/projects/${projectId}`}
              className="text-zinc-400 underline-offset-4 hover:text-white hover:underline"
            >
              Replace
            </Link>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {clip.status === "queued" && !saving && (
            <span className="hidden items-center gap-1.5 text-xs text-zinc-400 sm:flex">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" /> Rendering…
            </span>
          )}
          <button
            onClick={toggleFullscreen}
            aria-label="Toggle fullscreen"
            title={fullscreen ? "Exit fullscreen" : "Fullscreen"}
            className="grid h-8 w-8 place-items-center rounded-md text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            {fullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
          </button>
          <button
            onClick={() => void save()}
            disabled={saving}
            className="inline-flex h-8 items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Saving…
              </>
            ) : (
              <>
                <Upload className="h-4 w-4" />
                <span className="sm:hidden">Save</span>
                <span className="hidden sm:inline">Render &amp; save</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* ---------- Main: rail + panel | preview (stacks on mobile) ---------- */}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Tool rail */}
        <nav
          aria-label="Editor tools"
          className="order-2 flex shrink-0 gap-1 border-t border-border bg-card p-1.5 md:order-1 md:w-[68px] md:flex-col md:border-r md:border-t-0 md:py-2"
        >
          {RAIL.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              onClick={() => {
                setTab(key);
                if (key === "music" && musicTracks === null) void loadMusicCatalog(musicTabMood);
              }}
              aria-pressed={tab === key}
              className={cn(
                "flex flex-1 flex-col items-center justify-center gap-1 rounded-md py-2 text-[11px] font-medium transition-colors md:flex-none",
                tab === key
                  ? "bg-white/[0.07] text-white"
                  : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
              )}
            >
              <Icon className={cn("h-5 w-5", tab === key && "text-primary")} strokeWidth={1.75} />
              {label}
            </button>
          ))}
        </nav>

        {/* ---------- Tool panel ---------- */}
        <aside className="order-3 flex max-h-[32vh] w-full shrink-0 flex-col overflow-hidden border-t border-border bg-card md:order-2 md:max-h-none md:w-[340px] md:border-r md:border-t-0">
          <div className="hidden h-11 shrink-0 items-center border-b border-border px-4 md:flex">
            <h2 className="text-sm font-semibold text-zinc-100">
              {RAIL.find((r) => r.key === tab)?.title}
            </h2>
          </div>
          {/* pushHistory on capture: every panel button/slider/picker press
              snapshots the pre-change state (deduped inside pushHistory). */}
          <div
            className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
            onPointerDownCapture={tab === "words" ? undefined : pushHistory}
          >
            {tab === "words" && (
              <TranscriptPanel
                words={spokenWords}
                cuts={removedGaps}
                clipStart={startTime}
                keptSeconds={keptDuration}
                playing={playing}
                playhead={playheadSource}
                videoRef={videoRef}
                onSeek={scrub}
                onDelete={deleteWords}
                onRestore={restoreWords}
              />
            )}
            {tab === "frame" && (
              <div className="space-y-5">
                <div>
                  <p className="pb-2 text-xs font-medium text-zinc-400">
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
                          <span className="mt-1 flex items-center gap-1.5 text-[11px] text-zinc-400">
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
                  <p className="pb-2 text-xs font-medium text-zinc-400">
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
                          <span className="block text-[11px] leading-tight text-zinc-400">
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
                        <span className="flex h-full w-full items-center justify-center rounded-sm bg-zinc-800 text-zinc-400">
                          <Columns2 className="h-4 w-4" />
                        </span>
                      </span>
                      <span className="block text-[11px] leading-tight text-zinc-400">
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

                {videoFit === "cover" && (
                  <div>
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-medium text-zinc-400">Follow the speaker</p>
                      <button
                        role="switch"
                        aria-checked={followSpeaker}
                        aria-label="Follow the speaker"
                        onClick={() => {
                          pushHistory();
                          setFollowSpeaker((v) => !v);
                        }}
                        className={cn(
                          "relative h-5 w-9 rounded-full transition-colors",
                          followSpeaker ? "bg-primary-500" : "bg-zinc-700"
                        )}
                      >
                        <span
                          className={cn(
                            "absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all",
                            followSpeaker ? "left-[18px]" : "left-0.5"
                          )}
                        />
                      </button>
                    </div>
                    <p className="pt-1.5 text-xs text-zinc-400">
                      {!followSpeaker
                        ? "The export shows the middle of the frame"
                        : videoScale !== 100 || videoRotate !== 0
                          ? "Paused: your own zoom or rotation is used instead"
                          : "Added when the clip renders. This preview shows the middle of the frame"}
                    </p>
                  </div>
                )}

                <div>
                  <div className="flex items-baseline justify-between pb-2">
                    <p className="text-xs font-medium text-zinc-400">
                      Zoom & pan
                    </p>
                    <span className="text-[11px] tabular-nums text-zinc-400">{videoScale}%</span>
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
                    <p className="text-xs text-zinc-400">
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
                      className="ml-2 shrink-0 rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-medium text-zinc-200 hover:bg-white/15 disabled:opacity-40"
                    >
                      Reset
                    </button>
                  </div>
                </div>

                {/* CapCut-style Adjust: volume (all providers) + rotate/flip/color */}
                <div className="border-t border-white/10 pt-4">
                  <div className="flex items-center justify-between pb-3">
                    <p className="flex items-center gap-1.5 text-xs font-medium text-zinc-400">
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
                      className="rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-medium text-zinc-200 hover:bg-white/15 disabled:opacity-40"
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
                        <span className="ml-auto text-[11px] tabular-nums text-zinc-400">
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
                            "flex items-center justify-center gap-1 rounded-lg border py-2 text-[11px] transition-colors",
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
                            "flex items-center justify-center gap-1 rounded-lg border py-2 text-[11px] transition-colors",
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
                            "flex items-center justify-center gap-1 rounded-lg border py-2 text-[11px] transition-colors",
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
                            "flex items-center justify-center gap-1 rounded-lg border py-2 text-[11px] transition-colors",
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
                            <row.icon className="h-3.5 w-3.5 text-zinc-400" />
                            <span className="text-xs text-zinc-300">{row.label}</span>
                            <span className="ml-auto text-[11px] tabular-nums text-zinc-400">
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

                    <p className="text-xs leading-relaxed text-zinc-400">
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
                    <p className="text-xs font-medium text-zinc-400">
                      Caption text
                    </p>
                    <span className="text-[11px] tabular-nums text-zinc-400">
                      {(activeCue?.text ?? "").length}/120
                    </span>
                  </div>
                  <input
                    ref={captionInputRef}
                    value={activeCue?.text ?? ""}
                    onChange={(e) => updateActiveCue(e.target.value.slice(0, 120))}
                    disabled={!activeCue}
                    maxLength={120}
                    placeholder={activeCue ? "On-video text" : "No caption at this moment"}
                    className="w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-sm outline-none placeholder:text-zinc-400 focus:border-primary-500/60 disabled:opacity-60"
                  />
                  {activeCue && (
                    <button
                      onClick={deleteActiveCue}
                      className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-white/[0.06] px-2 py-1 text-[11px] font-medium text-zinc-300 transition-colors hover:bg-destructive/20 hover:text-destructive"
                      title="Delete this caption line"
                    >
                      <Trash2 className="h-3 w-3" /> Delete this line
                    </button>
                  )}
                  {activeCue ? (
                    <p className="pt-1.5 text-xs text-zinc-400">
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
                  <p className="pb-2 text-xs font-medium text-zinc-400">
                    Font
                  </p>
                  <div className="grid max-h-64 grid-cols-2 gap-2 overflow-y-auto pr-1">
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
                  <p className="pb-2 text-xs font-medium text-zinc-400">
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
                    <p className="text-xs font-medium text-zinc-400">
                      Size
                    </p>
                    <span className="text-[11px] tabular-nums text-zinc-400">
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
                    <p className="text-xs font-medium text-zinc-400">
                      Words per screen
                    </p>
                    <span className="text-[11px] tabular-nums text-zinc-400">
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
                  <p className="pt-1 text-xs leading-snug text-zinc-400">
                    Show N words at a time · double-click the slider to turn off
                  </p>
                </div>

                <div>
                  <div className="flex items-baseline justify-between pb-2">
                    <p className="text-xs font-medium text-zinc-400">
                      Caption width
                    </p>
                    <span className="text-[11px] tabular-nums text-zinc-400">{capWidth}%</span>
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
                  <p className="pt-1 text-xs leading-snug text-zinc-400">
                    How wide the caption box gets before text wraps
                  </p>
                </div>

                <div>
                  <div className="flex items-baseline justify-between pb-2">
                    <p className="text-xs font-medium text-zinc-400">
                      Letter spacing
                    </p>
                    <span className="text-[11px] tabular-nums text-zinc-400">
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
                  <p className="pt-1 text-xs leading-snug text-zinc-400">
                    Space between caption letters · double-click the slider to reset
                  </p>
                </div>

                <div>
                  <div className="flex items-baseline justify-between pb-2">
                    <p className="text-xs font-medium text-zinc-400">
                      Word spacing
                    </p>
                    <span className="text-[11px] tabular-nums text-zinc-400">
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
                  <p className="pt-1 text-xs leading-snug text-zinc-400">
                    Extra space between words · double-click the slider to turn off
                  </p>
                </div>
                </CollapsibleSection>

                <div>
                  <p className="pb-2 text-xs font-medium text-zinc-400">
                    Text colour
                  </p>
                  <ColorPicker
                    value={textColor}
                    onChange={setTextColor}
                    label="Caption colour"
                    defaultHint="#ffffff"
                  />
                  <p className="pt-1.5 text-xs text-zinc-400">
                    White keeps the caption template's own default colour
                  </p>
                </div>
                <div>
                  <p className="pb-2 text-xs font-medium text-zinc-400">
                    Animation
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {CAPTION_ANIMS.map((a) => (
                      <button
                        key={a.id}
                        onClick={() => setCaptionAnim(a.id)}
                        className={cn(
                          "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                          captionAnim === a.id
                            ? "border-primary-500 bg-primary-500/10 text-primary-200"
                            : "border-white/10 bg-white/[0.03] text-zinc-300 hover:border-white/20"
                        )}
                      >
                        {a.label}
                      </button>
                    ))}
                  </div>
                  <p className="pt-1.5 text-xs text-zinc-400">
                    How caption words behave while they are spoken
                  </p>
                </div>

                <div className="border-t border-white/10 pt-4">
                  <div className="flex items-center justify-between pb-2">
                    <p className="text-xs font-medium text-zinc-400">Hook text</p>
                    <button
                      role="switch"
                      aria-checked={hookOn}
                      aria-label="Hook text"
                      onClick={() => {
                        pushHistory();
                        if (!hookOn && !hookText) setHookText(hookIdeas[0] ?? "");
                        if (!hookOn) peekHook(hookStyle);
                        setHookOn((v) => !v);
                      }}
                      className={cn(
                        "relative h-5 w-9 rounded-full transition-colors",
                        hookOn ? "bg-primary-500" : "bg-zinc-700"
                      )}
                    >
                      <span
                        className={cn(
                          "absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all",
                          hookOn ? "left-[18px]" : "left-0.5"
                        )}
                      />
                    </button>
                  </div>
                  {hookOn && (
                    <div className="space-y-2 pb-1.5">
                      <input
                        value={hookText}
                        onFocus={() => {
                          pushHistory();
                          peekHook(hookStyle);
                        }}
                        onChange={(e) => setHookText(e.target.value)}
                        maxLength={80}
                        placeholder="A few words that make people stop"
                        aria-label="Hook text to show"
                        className="w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-sm outline-none placeholder:text-zinc-400 focus:border-primary-500/60"
                      />
                      {hookIdeas
                        .filter((idea) => idea !== hookText)
                        .map((idea) => (
                          <button
                            key={idea}
                            onClick={() => {
                              pushHistory();
                              setHookText(idea);
                            }}
                            className="block w-full rounded-lg border border-white/10 px-3 py-1.5 text-left text-xs text-zinc-300 transition-colors hover:bg-white/5"
                          >
                            {idea}
                          </button>
                        ))}
                      <div className="space-y-3 pt-2">
                        {(
                          [
                            { key: "seconds", label: "On screen", min: HOOK_LIMITS.minSeconds, max: HOOK_LIMITS.maxSeconds, step: 0.5 },
                            { key: "fade_in", label: "Fade in", min: 0, max: Math.min(HOOK_LIMITS.maxFade, hookStyle.seconds / 2), step: 0.1 },
                            { key: "fade_out", label: "Fade out", min: 0, max: Math.min(HOOK_LIMITS.maxFade, hookStyle.seconds / 2), step: 0.1 },
                          ] as const
                        ).map(({ key, label, min, max, step }) => (
                          <div key={key} className="flex items-center gap-3">
                            <span className="w-16 shrink-0 text-xs text-zinc-300">{label}</span>
                            <input
                              type="range"
                              min={min}
                              max={max}
                              step={step}
                              value={hookStyle[key]}
                              onPointerDown={pushHistory}
                              onChange={(e) => changeHookStyle({ [key]: Number(e.target.value) })}
                              className="h-1 min-w-0 flex-1 accent-primary-500"
                              aria-label={`Hook ${label.toLowerCase()}, seconds`}
                            />
                            <span className="w-9 shrink-0 text-right text-[11px] tabular-nums text-zinc-400">
                              {hookStyle[key] === 0 ? "Off" : `${Number(hookStyle[key].toFixed(1))} s`}
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="flex gap-2 pt-1">
                        <button
                          onClick={() => {
                            restart();
                            void videoRef.current?.play();
                          }}
                          className="flex-1 rounded-md bg-white/10 px-2 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-white/15"
                        >
                          Play opening
                        </button>
                        <button
                          onClick={() => {
                            pushHistory();
                            changeHookStyle({ y: null });
                          }}
                          disabled={hookStyle.y == null}
                          className="flex-1 rounded-md bg-white/10 px-2 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-white/15 disabled:opacity-40"
                        >
                          Place automatically
                        </button>
                      </div>
                    </div>
                  )}
                  <p className="text-xs text-zinc-400">
                    {!hookOn
                      ? "A few words on screen while the clip opens"
                      : hookStyle.y != null
                        ? "Stays where you dragged it"
                        : renderedHookY != null
                          ? "Placed clear of faces and captions. Drag it to move it"
                          : "The render moves it off faces. Drag it to choose the spot yourself"}
                  </p>
                </div>

                <CaptionMarksEditor
                  marks={marks}
                  captionStyle={clip?.caption_style ?? "classic"}
                  isInCaptions={(text) =>
                    matchMarks(splitWords(joinWords(shownCues.map((c) => c.text))), [{ text, highlight: true, emoji: null }]).some(Boolean)
                  }
                  onChange={(next) => {
                    pushHistory();
                    setMarks(next);
                  }}
                />

                <div ref={overlayPanelRef} className="scroll-mt-4 border-t border-white/10 pt-4">
                  <div className="flex items-center justify-between pb-2">
                    <p className="text-xs font-medium text-zinc-400">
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
                    <p className="text-xs leading-relaxed text-zinc-400">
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
                              "max-w-[140px] truncate rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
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
                            className="w-full resize-none rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-sm outline-none placeholder:text-zinc-400 focus:border-primary-500/60"
                          />
                          <div className="grid max-h-40 grid-cols-3 gap-1.5 overflow-y-auto pr-1">
                            {CAPTION_FONTS.map((f) => (
                              <button
                                key={f.key}
                                onClick={() => patchOverlay(selectedOverlay.id, { font: f.key })}
                                style={{ fontFamily: f.cssVar }}
                                className={cn(
                                  "truncate rounded-md border px-2 py-1 text-[11px] transition-colors",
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
                              <p className="text-xs font-medium text-zinc-400">
                                Size
                              </p>
                              <span className="text-[11px] tabular-nums text-zinc-400">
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
                            <p className="pt-1 text-xs leading-snug text-zinc-400">
                              Same px scale as the caption Size slider — 60px overlay = 60px caption
                            </p>
                          </div>

                          <div>
                            <div className="flex items-baseline justify-between pb-1">
                              <p className="text-xs font-medium text-zinc-400">
                                Width
                              </p>
                              <span className="text-[11px] tabular-nums text-zinc-400">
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
                          <div>
                            <p className="pb-2 text-xs font-medium text-zinc-400">Colour</p>
                            <ColorPicker
                              size="sm"
                              value={selectedOverlay.color}
                              onChange={(color) => patchOverlay(selectedOverlay.id, { color })}
                              label="Overlay colour"
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              onClick={() => patchOverlay(selectedOverlay.id, { bold: !selectedOverlay.bold })}
                              className={cn(
                                "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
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
                                "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                                selectedOverlay.bg
                                  ? "border-primary-500 bg-primary-500/15 text-primary-200"
                                  : "border-white/10 text-zinc-400 hover:border-white/25"
                              )}
                            >
                              Box
                            </button>
                            <button
                              onClick={() => patchOverlay(selectedOverlay.id, { x: 50 })}
                              className="rounded-full border border-white/10 px-2.5 py-1 text-[11px] font-medium text-zinc-400 hover:border-white/25"
                            >
                              Center H
                            </button>
                            <button
                              onClick={() => patchOverlay(selectedOverlay.id, { y: 50 })}
                              className="rounded-full border border-white/10 px-2.5 py-1 text-[11px] font-medium text-zinc-400 hover:border-white/25"
                            >
                              Center V
                            </button>
                            <button
                              onClick={() => removeTextOverlay(selectedOverlay.id)}
                              className="ml-auto rounded-full border border-red-500/40 px-2.5 py-1 text-[11px] font-medium text-red-300 hover:bg-red-500/15"
                            >
                              Delete
                            </button>
                          </div>
                          <p className="text-xs text-zinc-400">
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
                  <p className="text-xs font-medium text-zinc-400">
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
                  <p className="pb-2 text-xs font-medium text-zinc-400">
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
                          "rounded-full border px-2.5 py-1 text-[11px] font-medium capitalize transition-colors",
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
                  <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                  <input
                    value={musicQuery}
                    onChange={(e) => setMusicQuery(e.target.value)}
                    placeholder="Search tracks or artists…"
                    className="w-full rounded-lg border border-white/10 bg-white/[0.04] py-2 pl-8 pr-3 text-xs text-zinc-100 outline-none placeholder:text-zinc-400 focus:border-primary-500/60"
                  />
                </div>

                <div className="space-y-2">
                  {musicLoading && <p className="text-xs text-zinc-400">Loading catalog…</p>}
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
                        <p className="truncate text-xs text-zinc-400">{track.artist}</p>
                      </div>
                      <button
                        onClick={() => void applyMusicTrack(track)}
                        className="shrink-0 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-black hover:bg-zinc-200"
                      >
                        Use
                      </button>
                    </div>
                  ))}
                  {!musicLoading && musicFiltered.length === 0 && musicTracks !== null && (
                    <p className="text-xs text-zinc-400">
                      No tracks match{musicQuery ? ` "${musicQuery}"` : " this mood"} — try
                      another mood.
                    </p>
                  )}
                </div>

                <p className="text-xs leading-relaxed text-zinc-400">
                  Applies to the project's background music. Re-render this clip to hear the
                  new track.
                </p>
              </div>
            )}

            {tab === "brand" && (
              <div className="space-y-6">
                <div>
                  <div className="flex items-center justify-between pb-2">
                    <p className="text-xs font-medium text-zinc-400">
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
                    <ColorPicker size="sm" value={strokeColor} onChange={setStrokeColor} label="Stroke colour" />
                    <div className="flex items-center gap-3">
                      <span className="w-10 text-[11px] text-zinc-400">{strokeSize}px</span>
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
                    <p className="text-xs font-medium text-zinc-400">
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
                    <ColorPicker size="sm" value={shadowColor} onChange={setShadowColor} label="Shadow colour" />
                    <div className="flex items-center gap-3">
                      <span className="w-10 text-[11px] text-zinc-400">{shadowSize}px</span>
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

                <p className="text-xs leading-relaxed text-zinc-400">
                  Brand effects render with your caption template and apply to every
                  word-synced caption in this clip.
                </p>
              </div>
            )}
          </div>
        </aside>

        {/* Preview */}
        <section className="order-1 flex min-h-0 min-w-0 flex-1 flex-col bg-background md:order-3">
          <div className="flex h-11 shrink-0 items-center justify-between px-4 text-xs text-zinc-400">
            <span className="rounded-md border border-border px-2 py-1 tabular-nums text-zinc-300">
              {aspect} · {dims.w} × {dims.h}
            </span>
<div className="flex items-center gap-2">
              <span className="hidden sm:inline" id="safe-zone-label">
                Safe zones
              </span>
              <div
                role="radiogroup"
                aria-labelledby="safe-zone-label"
                aria-label="Safe zones"
                className="flex items-center rounded-md border border-border p-0.5"
              >
                {[{ key: null, label: "Off" } as const, ...SAFE_ZONE_OPTIONS].map((opt) => {
                  const selected = (aspect === "9:16" ? safeZone : null) === opt.key;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      title={
                        aspect !== "9:16" && opt.key
                          ? "Safe zones are for 9:16 clips"
                          : opt.key
                            ? `Preview the ${opt.label} interface over the clip`
                            : "Hide safe zones"
                      }
                      disabled={aspect !== "9:16" && opt.key !== null}
                      onClick={() => setSafeZone(opt.key)}
                      className={cn(
                        "flex h-7 items-center gap-1.5 rounded px-2 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-40",
                        selected
                          ? "bg-white/[0.1] text-white"
                          : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100"
                      )}
                    >
                      {"icon" in opt && <PlatformIcon name={opt.icon} className="h-3.5 w-3.5" />}
                      <span className={cn("icon" in opt && "hidden lg:inline")}>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div
            ref={previewBoxRef}
            className="relative flex min-h-0 flex-1 items-center justify-center px-4"
          >
            <div
              ref={canvasBoxRef}
              className="relative overflow-hidden rounded-sm bg-black shadow-[0_0_0_1px_rgba(255,255,255,0.06),0_24px_60px_-24px_rgba(0,0,0,0.9)]"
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
                    ref={videoRef}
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
                    onTimeUpdate={handleTimeUpdate}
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
                <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-xs text-zinc-400">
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
              {(editingCue || displayCue?.text.trim()) && (
                <div
                  key={editingCue?.id ?? displayCue?.id}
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
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setDragging(false);
                      editCaptionInPlace();
                    }}
                    title={editingCue ? undefined : "Double-click to edit"}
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
                    {editingCue ? (
                      <textarea
                        autoFocus
                        defaultValue={editingCue.text}
                        maxLength={120}
                        rows={Math.min(3, Math.max(1, Math.ceil(editingCue.text.length / 22)))}
                        aria-label="Edit caption text"
                        onFocus={(e) => e.currentTarget.select()}
                        onPointerDown={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            commitCaptionEdit(e.currentTarget.value);
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            setEditingCueId(null);
                          }
                        }}
                        onBlur={(e) => commitCaptionEdit(e.currentTarget.value)}
                        className="block w-full min-w-[8ch] select-text resize-none rounded-md bg-black/55 px-2 py-1 text-center caret-primary outline-none ring-2 ring-primary"
                        style={{
                          font: "inherit",
                          letterSpacing: "inherit",
                          lineHeight: 1.15,
                          color: textColor,
                          width:
                            canvasPx.w > 0
                              ? `${((capWidth / 100) * canvasPx.w).toFixed(1)}px`
                              : "16em",
                        }}
                      />
                    ) : displayCue ? (() => {
                      const timed = displayCue.words?.length ? displayCue.words : null;
                      const words = timed?.map((w) => w.word) ?? splitWords(displayCue.text);
                      const cueMarks = markHits.get(displayCue.id) ?? [];
                      const activeIdx = timed
                        ? timed.findIndex((w) => clipTime >= w.start - 0.05 && clipTime <= w.end + 0.05)
                        : -1;
                      const emojiIdx = cueMarks.findIndex((m) => m.emoji);
                      const emojiShows = emojiIdx >= 0 && (!timed || clipTime >= timed[emojiIdx].start - 0.05);
                      return (
                        <>
                          {emojiShows && (
                            <span
                              aria-hidden
                              className={cn(
                                "pointer-events-none absolute left-1/2 -translate-x-1/2 leading-none",
                                position === "top" && capY == null ? "top-full mt-[0.2em]" : "bottom-full mb-[0.2em]"
                              )}
                              style={{ fontSize: "1.6em", fontFamily: "sans-serif", WebkitTextStroke: 0, letterSpacing: 0 }}
                            >
                              {cueMarks[emojiIdx].emoji}
                            </span>
                          )}
                          {words.map((word, i) => {
                            const plain = textColor.toLowerCase() !== "#ffffff" ? textColor : timed ? "#d9d9d9" : undefined;
                            const gap = i < words.length - 1 ? wordGap(word, words[i + 1]) + " ".repeat(wordSpacing) : "";
                            return (
                              <Fragment key={i}>
                                <span
                                  style={{
                                    color: cueMarks[i]?.keyword
                                      ? keywordColor(clip?.caption_style ?? "classic")
                                      : i === activeIdx
                                        ? "#ff5d1c"
                                        : plain,
                                    ...(timed ? wordAnimStyle(captionAnim, i === activeIdx, activeIdx !== -1) : {}),
                                  }}
                                >
                                  {word.trimEnd()}
                                  {gap}
                                </span>
                                {/* Lets a line break between Thai words. */}
                                <wbr />
                              </Fragment>
                            );
                          })}
                        </>
                      );
                    })() : null}
                    {!editingCue && (capHover || dragging || scaling || activeBox === "caption") && (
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
                // Timed overlays only appear inside their timeline window.
                if (
                  ov.start != null &&
                  ov.end != null &&
                  (clipTime < ov.start - 0.02 || clipTime > ov.end + 0.02)
                )
                  return null;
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

              {/* Opening hook, drawn like the render: Kanit on white boxes, same
                  size, line height and padding. Opacity is set by the effect
                  that follows the video. */}
              {hookOn && hookText.trim() && (
                <div
                  ref={hookRef}
                  className="pointer-events-none absolute inset-x-0 -translate-y-1/2 whitespace-nowrap text-center opacity-0"
                  style={{
                    top: `${shownHookY}%`,
                    fontFamily: "var(--font-caption-kanit)",
                    fontWeight: 700,
                    // ASS sizes a line, CSS sizes the em: to the renderer, Kanit's
                    // line is 1.58 em (the font's Windows metrics, not 1.495).
                    fontSize: `${((hookFontSize(dims.w, dims.h) * previewScale) / 1.58).toFixed(2)}px`,
                    lineHeight: 1.58,
                  }}
                >
                  <span
                    onPointerDown={onHookPointerDown}
                    onPointerMove={onHookPointerMove}
                    onPointerUp={() => (hookDragRef.current = null)}
                    onPointerCancel={() => (hookDragRef.current = null)}
                    data-selectable="true"
                    title="Drag up or down"
                    className="pointer-events-auto cursor-grab touch-none select-none bg-white box-decoration-clone px-[0.38em] pb-[0.385em] pt-[0.46em] text-[#111111] active:cursor-grabbing"
                  >
                    {hookLines(hookText, dims.w, dims.h).map((line, i) => (
                      <Fragment key={i}>
                        {i > 0 && <br />}
                        {line}
                      </Fragment>
                    ))}
                  </span>
                </div>
              )}

              {/* Platform safe zone (TikTok / Reels / Shorts interface ghost) */}
              {safeZone && aspect === "9:16" && <SafeZoneOverlay platform={safeZone} />}
            </div>
          </div>


          {/* Player bar: time left, transport centred, volume right */}
          <div className="grid h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 px-4">
            <span className="font-mono text-xs tabular-nums text-zinc-400">
              <span className="text-zinc-100">{formatClock(clipTime)}</span>
              <span className="mx-1.5 text-zinc-400">/</span>
              {formatClock(clipDuration)}
            </span>
            <div className="flex items-center gap-1">
              <button
                onClick={restart}
                aria-label="Restart"
                title="Restart"
                className="grid h-8 w-8 place-items-center rounded-md text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
              <button
                onClick={() => stepFrame(-1)}
                aria-label="Previous frame"
                title="Previous frame"
                className="grid h-8 w-8 place-items-center rounded-md text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white"
              >
                <SkipBack className="h-4 w-4" />
              </button>
              <button
                onClick={togglePlay}
                aria-label={playing ? "Pause" : "Play"}
                title={playing ? "Pause (Space)" : "Play (Space)"}
                className="grid h-9 w-9 place-items-center rounded-full bg-white text-black transition-transform duration-150 hover:scale-105 active:scale-95"
              >
                {playing ? (
                  <Pause className="h-4 w-4" fill="currentColor" />
                ) : (
                  <Play className="ml-0.5 h-4 w-4" fill="currentColor" />
                )}
              </button>
              <button
                onClick={() => stepFrame(1)}
                aria-label="Next frame"
                title="Next frame"
                className="grid h-8 w-8 place-items-center rounded-md text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white"
              >
                <SkipForward className="h-4 w-4" />
              </button>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                onClick={() => setMuted((v) => !v)}
                aria-label={muted ? "Unmute" : "Mute"}
                title={muted ? "Unmute" : "Mute"}
                className="grid h-8 w-8 place-items-center rounded-md text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white"
              >
                {muted || volume === 0 ? (
                  <VolumeX className="h-4 w-4" />
                ) : (
                  <Volume2 className="h-4 w-4" />
                )}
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
                className="hidden h-1 w-20 accent-primary sm:block"
                aria-label="Volume"
              />
            </div>
          </div>
        </section>


      </div>

      {/* ---------- Timeline toolbar ---------- */}
      <div className="flex h-10 shrink-0 items-center gap-1 border-t border-border bg-card px-2">
        <ToolButton label="Undo" shortcut="⌘Z" onClick={undo} disabled={historyLen.past === 0}>
          <Undo2 className="h-4 w-4" />
        </ToolButton>
        <ToolButton label="Redo" shortcut="⌘⇧Z" onClick={redo} disabled={historyLen.future === 0}>
          <Redo2 className="h-4 w-4" />
        </ToolButton>
        <span className="mx-1 h-5 w-px bg-border" aria-hidden />
        <ToolButton
          label={`Split at ${formatClock(clamp(playheadSource - startTime, 0, clipDuration))}`}
          shortcut="S"
          onClick={splitAtPlayhead}
        >
          <Scissors className="h-4 w-4" />
        </ToolButton>
        <ToolButton
          label="Delete section at playhead"
          shortcut="Del"
          onClick={deleteSection}
          disabled={sectionBounds.length <= 2}
        >
          <DeleteIcon className="h-4 w-4" />
        </ToolButton>
        <span className="mx-1 h-5 w-px bg-border" aria-hidden />
        <ToolButton
          label="Edit caption (or double-click it)"
          shortcut="E"
          onClick={() => editCaptionInPlace()}
          disabled={!activeCue}
        >
          <PencilLine className="h-4 w-4" />
        </ToolButton>
        <ToolButton label="Split caption at playhead" shortcut="C" onClick={splitCaption} disabled={!activeCue}>
          <TextCursor className="h-4 w-4" />
        </ToolButton>
        <ToolButton label="Merge caption with next" shortcut="M" onClick={mergeCaption} disabled={!activeCue}>
          <Combine className="h-4 w-4" />
        </ToolButton>
        <span className="mx-1 h-5 w-px bg-border" aria-hidden />
        <ToolButton
          label="Split into two separate clips"
          onClick={() => void handleSplit()}
          disabled={saving}
        >
          <SquareSplitHorizontal className="h-4 w-4" />
        </ToolButton>
        <ToolButton label="Duplicate clip" onClick={() => void handleDuplicate()} disabled={saving}>
          <Copy className="h-4 w-4" />
        </ToolButton>
        {(cutPoints.length > 0 || removedGaps.length > 0) && (
          <span className="ml-2 hidden font-mono text-[11px] tabular-nums text-zinc-400 md:inline">
            {formatClock(keptDuration)} kept
          </span>
        )}

        <div className="ml-auto flex items-center gap-1">
          <ToolButton label="Zoom out" onClick={() => setZoom((z) => clamp(z / 1.5, 4, 160))}>
            <ZoomOut className="h-4 w-4" />
          </ToolButton>
          <input
            type="range"
            min={4}
            max={160}
            step={1}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="h-1 w-20 accent-primary sm:w-32"
            aria-label="Timeline zoom"
          />
          <ToolButton label="Zoom in" onClick={() => setZoom((z) => clamp(z * 1.5, 4, 160))}>
            <ZoomIn className="h-4 w-4" />
          </ToolButton>
        </div>
      </div>

      {/* ---------- Timeline ---------- */}
      <div className="shrink-0 border-t border-border bg-card">
        <ClipTimeline
          duration={clipDuration}
          runway={120}
          playhead={clipTime}
          onTrim={(s, e) => trim(s + startTime, e + startTime)}
          onTrimStart={() => {
            pushHistory();
            trimFromRef.current = { start: startTime, cues, overlays };
          }}
          onScrub={(t) => scrub(t + startTime)}
          pxPerSec={zoom}
          maxDuration={sourceDuration - startTime || undefined}
          label={name || "Clip"}
          captions={timelineCaptions}
          thumbnails={filmstrip}
          activeCaption={activeCaptionIndex}
          onCaptionSelect={selectCaptionFromTimeline}
          overlays={timelineOverlays}
          selectedOverlayId={selectedOverlayId}
          onOverlaySelect={selectOverlayFromTimeline}
          onRetimeStart={pushHistory}
          onCaptionRetime={retimeCaptionFromTimeline}
          onOverlayRetime={(id, start, end) => patchOverlay(id, { start, end })}
          onCaptionDoubleClick={editCaptionFromTimeline}
          cutMarks={cutPoints
            .filter((p) => p > startTime && p < endTime)
            .map((p) => p - startTime)}
          removedRanges={removedGaps.map((g) => ({ start: g.start - startTime, end: g.end - startTime }))}
          onRestoreRange={(r) => restoreSection({ start: r.start + startTime, end: r.end + startTime })}
        />
      </div>
    </div>
  );
}