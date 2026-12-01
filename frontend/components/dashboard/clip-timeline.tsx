"use client";

/**
 * Infinite-canvas timeline: the clip sits anchored at 0:00 and both edges
 * can stretch into the surrounding source material (bounded by a runway
 * that keeps the canvas finite but feels endless while panning).
 */
import { useCallback, useEffect, useRef } from "react";
import { Film, Type, TextCursorInput } from "lucide-react";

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
  /** Text overlays: on screen for the whole clip, one lane each. */
  overlays?: { id: string; text: string; color: string }[];
  selectedOverlayId?: string | null;
  onOverlaySelect?: (id: string) => void;
}

type Drag =
  | { kind: "scrub" }
  | { kind: "trim"; which: "start" | "end"; originX: number; origStart: number; origEnd: number };

const RULER_H = 26;
const CAPTION_H = 26;
const VIDEO_H = 56;
const GAP = 8;
const OVERLAY_H = 22;
const OVERLAY_GAP = 4;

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

          {/* Text overlay lanes — each overlay is on screen for the whole clip */}
          {overlays.map((o, i) => (
            <button
              type="button"
              key={o.id}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => onOverlaySelect?.(o.id)}
              aria-label={`Edit text overlay: ${o.text || "empty"}`}
              aria-pressed={selectedOverlayId === o.id}
              className={cn(
                "absolute left-0 flex cursor-pointer items-center gap-1.5 overflow-hidden rounded-[4px] border px-1.5 text-left text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                selectedOverlayId === o.id
                  ? "border-primary bg-[#2f2a3d] text-white"
                  : "border-white/10 bg-[#25222e] text-zinc-300 hover:border-white/30 hover:bg-[#2c2838]"
              )}
              style={{
                top: overlayTop + i * (OVERLAY_H + OVERLAY_GAP),
                height: OVERLAY_H,
                width: `calc(${clipEndPct}% - 2px)`,
              }}
              title={o.text}
            >
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-white/30"
                style={{ backgroundColor: o.color }}
              />
              <span className="truncate">{o.text || "Empty text"}</span>
            </button>
          ))}

          {/* Caption track */}
          <div
            className="absolute inset-x-0"
            style={{ top: captionTop, height: CAPTION_H }}
            onPointerDown={scrubFromEvent}
          >
            {captions
              .filter((c) => c.end > 0 && c.start < durationRef.current)
              .map((c, i) => (
                <button
                  type="button"
                  key={`${c.start}-${i}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => onCaptionSelect?.(i)}
                  aria-label={`Edit caption: ${c.text}`}
                  aria-pressed={activeCaption === i}
                  className={cn(
                    "absolute inset-y-0 cursor-pointer overflow-hidden rounded-[4px] border px-1.5 text-left text-xs leading-[24px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                    activeCaption === i
                      ? "border-primary bg-[#5a3220] text-white"
                      : "border-white/10 bg-[#3a2a22] text-[#f3d9cb] hover:border-white/30 hover:bg-[#46322a]"
                  )}
                  style={{
                    left: pct(Math.max(c.start, 0)),
                    width: `calc(${pct(Math.min(c.end, durationRef.current) - Math.max(c.start, 0))} - 2px)`,
                  }}
                  title={c.text}
                >
                  <span className="block truncate">{c.text}</span>
                </button>
              ))}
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
