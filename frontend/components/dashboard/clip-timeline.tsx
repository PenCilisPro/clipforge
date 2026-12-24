"use client";

/**
 * Infinite-canvas timeline: the clip sits anchored at 0:00 and both edges
 * can stretch into the surrounding source material (bounded by a runway
 * that keeps the canvas finite but feels endless while panning).
 */
import { useCallback, useEffect, useRef } from "react";
import { Film, RotateCcw, Type, TextCursorInput } from "lucide-react";

import { cn } from "@/lib/utils";

import { clamp, formatTimecode, rulerTickStep } from "@/lib/timeline";

interface ClipTimelineProps {
  /** Clip length in seconds (the block occupies 0 → clipDuration). */
  duration: number;
  /** How much runway is visible beyond the clip (source seconds). */
  runway?: number;
  /** Playhead position (clip-relative seconds). */
  playhead: number;
  /** Live trim updates while dragging (clip-relative times). */
  onTrim: (start: number, end: number) => void;
  /** Fired on trim-drag start (before any change) — undo snapshot point. */
  onTrimStart?: () => void;
  /** Fired once when a trim drag is released. */
  onTrimCommit?: () => void;
  /** Scrub the playhead (clip-relative seconds). */
  onScrub: (time: number) => void;
  /** Zoom in px per second. */
  pxPerSec: number;
  /** Minimum clip length (matches the pipeline's 3 s floor). */
  minSeconds?: number;
  /** Max total clip length the source allows (start → source end). */
  maxDuration?: number;
  /** Clip name shown on the video block. */
  label?: string;
  /** Caption segments, clip-relative seconds — drawn on their own track. */
  captions?: { start: number; end: number; text: string }[];
  /** Evenly spaced frames across the clip for the filmstrip. */
  thumbnails?: string[];
  /** Index into `captions` of the caption under the playhead (highlighted). */
  activeCaption?: number | null;
  /** Clicking a caption box selects it for editing. */
  onCaptionSelect?: (index: number) => void;
  /** Text overlays, one lane each; start/end = when it is on screen. */
  overlays?: { id: string; text: string; color: string; start?: number; end?: number }[];
  selectedOverlayId?: string | null;
  onOverlaySelect?: (id: string) => void;
  /** Fired once when a caption/overlay drag starts moving — undo snapshot. */
  onRetimeStart?: () => void;
  /** Caption block moved or stretched (CapCut-style). Omit = click only. */
  onCaptionRetime?: (index: number, start: number, end: number) => void;
  /** Overlay block moved or stretched. Omit = click only. */
  onOverlayRetime?: (id: string, start: number, end: number) => void;
  /** Double-click on a caption box (edit it in place). */
  onCaptionDoubleClick?: (index: number) => void;
  /** Split points inside the clip (clip-relative seconds). */
  cutMarks?: number[];
  /** Deleted sections the render skips (clip-relative seconds). */
  removedRanges?: { start: number; end: number }[];
  /** Restore button on a deleted section. */
  onRestoreRange?: (range: { start: number; end: number }) => void;
}

type BlockMode = "move" | "start" | "end";

type Drag =
  | { kind: "scrub" }
  | { kind: "trim"; which: "start" | "end"; originX: number; origStart: number; origEnd: number };

const RULER_H = 26;
const CAPTION_H = 26;
const VIDEO_H = 56;
const GAP = 8;
const OVERLAY_H = 22;
const OVERLAY_GAP = 4;
/** Edges snap to the playhead and clip ends within this many px. */
const SNAP_PX = 6;
const CAPTION_MIN = 0.3;
const OVERLAY_MIN = 0.2;

export function ClipTimeline({
  duration,
  runway = 120,
  playhead,
  onTrim,
  onTrimStart,
  onTrimCommit,
  onScrub,
  pxPerSec,
  minSeconds = 3,
  maxDuration = Infinity,
  label = "Clip",
  captions = [],
  thumbnails = [],
  activeCaption = null,
  onCaptionSelect,
  overlays = [],
  selectedOverlayId = null,
  onOverlaySelect,
  onRetimeStart,
  onCaptionRetime,
  onOverlayRetime,
  onCaptionDoubleClick,
  cutMarks = [],
  removedRanges = [],
  onRestoreRange,
}: ClipTimelineProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const durationRef = useRef(duration);
  durationRef.current = Math.max(duration, minSeconds);

  // The canvas spans the clip plus runway on both sides (left runway exists
  // because the clip can stretch backwards into the source too — bounded by
  // what the source allows, which the parent enforces on commit).
  const runwayRef = useRef(runway);
  runwayRef.current = runway;

  const total = durationRef.current + runwayRef.current;
  const width = Math.max(total * pxPerSec, 200);

  // Wheel = horizontal pan (native listener, passive:false so
  // preventDefault works — React binds wheel as passive).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.shiftKey || e.ctrlKey) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        el.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const timeAt = useCallback(
    (clientX: number) => {
      const el = scrollRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      const x = clientX - rect.left + el.scrollLeft;
      return clamp(x / pxPerSec, 0, durationRef.current);
    },
    [pxPerSec]
  );

  // Global pointer handlers (imperative — refs don't trigger effects).
  const startDrag = (drag: Drag, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragRef.current = drag;

    const move = (ev: PointerEvent) => {
      if (drag.kind === "scrub") {
        onScrub(timeAt(ev.clientX));
        return;
      }
      const delta = (ev.clientX - drag.originX) / pxPerSec;
      if (drag.which === "start") {
        // Left edge: stretch left into 0..(origEnd - min) — dragging left
        // extends the clip backwards, right shrinks it.
        onTrim(clamp(drag.origStart + delta, 0, drag.origEnd - minSeconds), drag.origEnd);
      } else {
        // Right edge: stretch right into the runway — bounded by maxDuration.
        onTrim(
          drag.origStart,
          clamp(drag.origEnd + delta, drag.origStart + minSeconds, Math.min(durationRef.current + runwayRef.current, maxDuration))
        );
      }
    };
    const up = () => {
      dragRef.current = null;
      if (drag.kind === "trim") onTrimCommit?.();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const beginTrimDrag = (which: "start" | "end") => (e: React.PointerEvent) => {
    onTrimStart?.();
    startDrag({ kind: "trim", which, originX: e.clientX, origStart: 0, origEnd: duration }, e);
  };

  // ---- Caption / overlay blocks: drag body to move, edges to stretch ----
  // Set when a block drag actually moved, so the click that follows the
  // pointerup doesn't also select (and jump the playhead to) the block.
  const blockMovedRef = useRef(false);

  const beginBlockDrag = (
    e: React.PointerEvent,
    mode: BlockMode,
    block: { start: number; end: number; lo: number; hi: number; min: number },
    apply: (start: number, end: number) => void
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    blockMovedRef.current = false;
    const originX = e.clientX;
    const { lo, hi, min } = block;
    const origStart = block.start;
    const origEnd = Math.min(block.end, hi);
    const len = origEnd - origStart;
    const snapTargets = [0, durationRef.current, playhead];
    const snapT = (t: number) => {
      for (const s of snapTargets) if (Math.abs(t - s) * pxPerSec <= SNAP_PX) return s;
      return Math.round(t * 20) / 20; // 0.05 s grid
    };

    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - originX;
      if (!blockMovedRef.current) {
        if (Math.abs(dx) < 3) return;
        blockMovedRef.current = true;
        onRetimeStart?.();
      }
      const raw = origStart + dx / pxPerSec;
      if (mode === "move") {
        // Snap whichever edge lands closer to a target.
        let st = snapT(raw);
        const tail = snapT(raw + len) - len;
        if (Math.abs(tail - raw) < Math.abs(st - raw)) st = tail;
        st = clamp(st, lo, Math.max(lo, hi - len));
        apply(st, st + len);
      } else if (mode === "start") {
        apply(clamp(snapT(raw), lo, origEnd - min), origEnd);
      } else {
        apply(origStart, clamp(snapT(origEnd + dx / pxPerSec), origStart + min, hi));
      }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  /** Swallow the click after a drag; otherwise run the select handler. */
  const clickUnlessDragged = (fn: () => void) => () => {
    if (blockMovedRef.current) {
      blockMovedRef.current = false;
      return;
    }
    fn();
  };

  const scrubFromEvent = (e: React.PointerEvent) => {
    startDrag({ kind: "scrub" }, e);
    // A plain click jumps the playhead too, not only a drag.
    onScrub(timeAt(e.clientX));
  };

  const clipEndPct = Math.min((durationRef.current / total) * 100, 100);
  const tick = rulerTickStep(pxPerSec);
  const ticks: number[] = [];
  for (let t = 0; t <= total + 0.001; t += tick) ticks.push(Number(t.toFixed(2)));

  const pct = (t: number) => `${(t / Math.max(total, 0.001)) * 100}%`;
  const overlayTop = RULER_H + GAP;
  const overlayBlock = overlays.length ? overlays.length * (OVERLAY_H + OVERLAY_GAP) - OVERLAY_GAP + GAP : 0;
  const captionTop = overlayTop + overlayBlock;
  const videoTop = captionTop + CAPTION_H + GAP;
  const height = videoTop + VIDEO_H + GAP + 4;

  return (
    <div className="flex">
      {/* Track headers */}
      <div
        className="w-[68px] shrink-0 border-r border-border text-zinc-400"
        style={{ height }}
        aria-hidden
      >
        <div style={{ height: overlayTop }} />
        {overlays.map((o, i) => (
          <div
            key={o.id}
            className="flex items-center justify-center"
            style={{ height: OVERLAY_H, marginBottom: i < overlays.length - 1 ? OVERLAY_GAP : GAP }}
            title="Text overlay"
          >
            <TextCursorInput className="h-3.5 w-3.5" strokeWidth={1.75} />
          </div>
        ))}
        <div className="flex items-center justify-center" style={{ height: CAPTION_H }} title="Captions">
          <Type className="h-4 w-4" strokeWidth={1.75} />
        </div>
        <div style={{ height: GAP }} />
        <div className="flex items-center justify-center" style={{ height: VIDEO_H }} title="Video">
          <Film className="h-4 w-4" strokeWidth={1.75} />
        </div>
      </div>

      <div
        ref={scrollRef}
        className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <div className="relative select-none" style={{ width, height }}>
          {/* Ruler — 0:00 is the clip's first frame */}
          <div
            className="absolute inset-x-0 top-0 cursor-pointer"
            style={{ height: RULER_H }}
            onPointerDown={scrubFromEvent}
          >
            {ticks.map((t) => (
              <div key={t} className="absolute top-0 h-full" style={{ left: pct(t) }}>
                <span className="absolute left-1.5 top-1 font-mono text-[11px] tabular-nums text-zinc-400">
                  {formatTimecode(t).replace(/\.0$/, "")}
                </span>
                <span className="absolute bottom-0 left-0 h-2 w-px bg-white/20" />
              </div>
            ))}
          </div>

          {/* Text overlay lanes — the block spans the overlay's on-screen time */}
          {overlays.map((o, i) => {
            const clipLen = durationRef.current;
            const oStart = clamp(o.start ?? 0, 0, clipLen);
            const oEnd = clamp(o.end ?? clipLen, oStart, clipLen);
            const drag = (mode: BlockMode) => (e: React.PointerEvent) =>
              onOverlayRetime
                ? beginBlockDrag(
                    e,
                    mode,
                    { start: oStart, end: oEnd, lo: 0, hi: clipLen, min: OVERLAY_MIN },
                    (st, en) => onOverlayRetime(o.id, st, en)
                  )
                : e.stopPropagation();
            return (
            <button
              type="button"
              key={o.id}
              onPointerDown={drag("move")}
              onClick={clickUnlessDragged(() => onOverlaySelect?.(o.id))}
              aria-label={`Edit text overlay: ${o.text || "empty"}`}
              aria-pressed={selectedOverlayId === o.id}
              className={cn(
                "group absolute flex items-center gap-1.5 overflow-hidden rounded-[4px] border px-2 text-left text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                onOverlayRetime ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
                selectedOverlayId === o.id
                  ? "border-primary bg-[#2f2a3d] text-white"
                  : "border-white/10 bg-[#25222e] text-zinc-300 hover:border-white/30 hover:bg-[#2c2838]"
              )}
              style={{
                top: overlayTop + i * (OVERLAY_H + OVERLAY_GAP),
                height: OVERLAY_H,
                left: pct(oStart),
                width: `max(8px, calc(${pct(oEnd - oStart)} - 2px))`,
              }}
              title={`${o.text || "Empty text"} · ${formatTimecode(oStart)} – ${formatTimecode(oEnd)}`}
            >
              <span
                className="pointer-events-none h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-white/30"
                style={{ backgroundColor: o.color }}
              />
              <span className="pointer-events-none truncate">{o.text || "Empty text"}</span>
              {onOverlayRetime && (
                <StretchHandles
                  selected={selectedOverlayId === o.id}
                  onStart={drag("start")}
                  onEnd={drag("end")}
                />
              )}
            </button>
            );
          })}

          {/* Caption track */}
          <div
            className="absolute inset-x-0"
            style={{ top: captionTop, height: CAPTION_H }}
            onPointerDown={scrubFromEvent}
          >
            {captions.map((c, i) => {
                // Keep the index into `captions` (the parent's display cues)
                // even though off-window lines are skipped.
                if (!(c.end > 0 && c.start < durationRef.current)) return null;
                const clipLen = durationRef.current;
                const cStart = Math.max(c.start, 0);
                const cEnd = Math.min(c.end, clipLen);
                // Captions never overlap: drags stop at the neighbours.
                const lo = Math.min(cStart, Math.max(0, i > 0 ? captions[i - 1].end : 0));
                const hi = Math.max(cEnd, Math.min(clipLen, i < captions.length - 1 ? captions[i + 1].start : clipLen));
                const drag = (mode: BlockMode) => (e: React.PointerEvent) =>
                  onCaptionRetime
                    ? beginBlockDrag(
                        e,
                        mode,
                        { start: cStart, end: cEnd, lo, hi, min: CAPTION_MIN },
                        (st, en) => onCaptionRetime(i, st, en)
                      )
                    : e.stopPropagation();
                return (
                <button
                  type="button"
                  key={i}
                  onPointerDown={drag("move")}
                  onClick={clickUnlessDragged(() => onCaptionSelect?.(i))}
                  onDoubleClick={() => onCaptionDoubleClick?.(i)}
                  aria-label={`Edit caption: ${c.text}`}
                  aria-pressed={activeCaption === i}
                  className={cn(
                    "group absolute inset-y-0 overflow-hidden rounded-[4px] border px-2 text-left text-xs leading-[24px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                    onCaptionRetime ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
                    activeCaption === i
                      ? "border-primary bg-[#5a3220] text-white"
                      : "border-white/10 bg-[#3a2a22] text-[#f3d9cb] hover:border-white/30 hover:bg-[#46322a]"
                  )}
                  style={{
                    left: pct(cStart),
                    width: `max(8px, calc(${pct(cEnd - cStart)} - 2px))`,
                  }}
                  title={`${c.text} · ${formatTimecode(cStart)} – ${formatTimecode(cEnd)}`}
                >
                  <span className="pointer-events-none block truncate">{c.text}</span>
                  {onCaptionRetime && (
                    <StretchHandles
                      selected={activeCaption === i}
                      onStart={drag("start")}
                      onEnd={drag("end")}
                    />
                  )}
                </button>
                );
              })}
          </div>

          {/* Video track: runway (source beyond the clip) */}
          <div
            className="absolute inset-x-0 rounded-md bg-white/[0.025]"
            style={{ top: videoTop, height: VIDEO_H }}
            onPointerDown={scrubFromEvent}
          />
          {/* "End of source" marker once runway exceeds maxDuration */}
          {maxDuration !== Infinity && (
            <div
              className="absolute w-px bg-red-500/50"
              style={{ top: videoTop, height: VIDEO_H, left: pct(Math.min(maxDuration, total)) }}
              title="End of source material"
            />
          )}

          {/* The clip block — anchored at 0:00, stretches to the right */}
          <div
            className="absolute left-0 overflow-hidden rounded-md bg-[#26262b] ring-2 ring-inset ring-white/90"
            style={{ top: videoTop, height: VIDEO_H, width: `${clipEndPct}%` }}
            onPointerDown={scrubFromEvent}
          >
            {thumbnails.length > 0 && (
              <div className="absolute inset-0 flex opacity-90">
                {thumbnails.map((src, i) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={i} src={src} alt="" draggable={false} className="h-full min-w-0 flex-1 object-cover" />
                ))}
              </div>
            )}
            <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center gap-1.5 bg-gradient-to-b from-black/70 to-transparent px-4 pb-3 pt-1 text-[11px] font-medium text-white">
              <span className="truncate">{label}</span>
              <span className="shrink-0 font-mono tabular-nums text-white/70">
                {formatTimecode(durationRef.current)}
              </span>
            </div>
            {/* Deleted sections: hatched, skipped by preview and render */}
            {removedRanges.map((r) => {
              const left = (r.start / durationRef.current) * 100;
              const w = ((r.end - r.start) / durationRef.current) * 100;
              return (
                <div
                  key={`${r.start}-${r.end}`}
                  className="absolute inset-y-0 flex items-center justify-center border-x border-white/40 bg-[#0e0e10]/85 [background-image:repeating-linear-gradient(135deg,rgba(255,255,255,0.07)_0_6px,transparent_6px_12px)]"
                  style={{ left: `${left}%`, width: `${w}%` }}
                  title={`Deleted · ${formatTimecode(r.start)} – ${formatTimecode(r.end)}`}
                >
                  {/* Narrow cuts (a deleted word) come back from the Words panel */}
                  {onRestoreRange && (r.end - r.start) * pxPerSec >= 28 && (
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRestoreRange(r);
                      }}
                      aria-label={`Restore deleted section ${formatTimecode(r.start)} – ${formatTimecode(r.end)}`}
                      title="Restore this section"
                      className="flex h-6 items-center gap-1 rounded-md bg-white/10 px-1.5 text-[11px] text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <RotateCcw className="h-3 w-3" />
                      {(r.end - r.start) * pxPerSec >= 80 && <span className="hidden sm:inline">Restore</span>}
                    </button>
                  )}
                </div>
              );
            })}
            {/* Split points */}
            {cutMarks.map((t) => (
              <div
                key={t}
                className="pointer-events-none absolute inset-y-0 w-[2px] -translate-x-1/2 bg-primary"
                style={{ left: `${(t / durationRef.current) * 100}%` }}
              />
            ))}
            {/* Trim handles — both edges stretch the clip */}
            <div
              className="absolute inset-y-0 left-0 flex w-3 cursor-ew-resize items-center justify-center bg-white"
              onPointerDown={beginTrimDrag("start")}
              title="Drag to trim the start"
            >
              <span className="h-5 w-0.5 rounded-full bg-black/50" />
            </div>
            <div
              className="absolute inset-y-0 right-0 flex w-3 cursor-ew-resize items-center justify-center bg-white"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={beginTrimDrag("end")}
              title="Drag to trim the end"
            >
              <span className="h-5 w-0.5 rounded-full bg-black/50" />
            </div>
          </div>

          {/* Playhead — spans ruler and every track */}
          <div
            className="pointer-events-none absolute inset-y-0 z-10 w-0"
            style={{ left: pct(playhead) }}
          >
            <div className="absolute left-0 top-0 h-3 w-[11px] -translate-x-1/2 rounded-b-[3px] rounded-t-[2px] bg-white" />
            <div className="absolute bottom-0 left-0 top-2 w-[2px] -translate-x-1/2 bg-white" />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Edge grips on a caption/overlay block: drag to make it longer or shorter. */
function StretchHandles({
  selected,
  onStart,
  onEnd,
}: {
  selected: boolean;
  onStart: (e: React.PointerEvent) => void;
  onEnd: (e: React.PointerEvent) => void;
}) {
  const bar = cn(
    "h-full w-1 bg-white/90 transition-opacity",
    selected ? "opacity-100" : "opacity-0 group-hover:opacity-100"
  );
  return (
    <>
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 flex w-2.5 cursor-ew-resize"
        onPointerDown={onStart}
      >
        <span className={cn(bar, "rounded-l-[3px]")} />
      </span>
      <span
        aria-hidden
        className="absolute inset-y-0 right-0 flex w-2.5 cursor-ew-resize justify-end"
        onPointerDown={onEnd}
      >
        <span className={cn(bar, "rounded-r-[3px]")} />
      </span>
    </>
  );
}
