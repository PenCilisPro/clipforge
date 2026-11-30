"use client";

/**
 * Multi-track, CapCut-style timeline. A fixed header column labels each
 * lane (Text · Captions · Video); the lanes scroll together on an
 * infinite-feeling canvas where the clip sits anchored at 0:00 and both
 * edges stretch into the surrounding source material (bounded by a runway
 * that keeps the canvas finite but feels endless while panning).
 */
import { useCallback, useEffect, useRef } from "react";
import { Captions, Film, Type as TypeIcon } from "lucide-react";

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
  /** Caption lines (clip-relative) drawn as blocks on the captions lane. */
  cues?: { id: string; start: number; end: number; text: string }[];
  /** Id of the caption under the playhead (highlighted). */
  activeCueId?: string | null;
  /** Click a caption block → jump there (clip-relative seconds). */
  onCueClick?: (cue: { id: string; start: number }) => void;
  /** Text overlays — they span the whole clip, one bar each. */
  overlays?: { id: string; text: string }[];
  selectedOverlayId?: string | null;
  onOverlayClick?: (id: string) => void;
  /** Optional poster frame tiled across the video block (filmstrip look). */
  thumbnailUrl?: string | null;
}

type Drag =
  | { kind: "scrub" }
  | { kind: "trim"; which: "start" | "end"; originX: number; origStart: number; origEnd: number };

const RULER_H = 26;
const VIDEO_H = 52;
const CAPTION_H = 30;
const OVERLAY_H = 24;
const LANE_GAP = 6;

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
  cues,
  activeCueId,
  onCueClick,
  overlays,
  selectedOverlayId,
  onOverlayClick,
  thumbnailUrl,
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
  };

  const clipEndPct = Math.min((durationRef.current / total) * 100, 100);
  const tick = rulerTickStep(pxPerSec);
  const ticks: number[] = [];
  for (let t = 0; t <= total + 0.001; t += tick) ticks.push(Number(t.toFixed(2)));

  const showOverlays = (overlays?.length ?? 0) > 0;
  const showCaptions = cues !== undefined;
  const lanesH =
    (showOverlays ? overlays!.length * (OVERLAY_H + 4) - 4 + LANE_GAP : 0) +
    (showCaptions ? CAPTION_H + LANE_GAP : 0) +
    VIDEO_H;
  const pct = (t: number) => `${(t / Math.max(total, 0.001)) * 100}%`;

  return (
    <div className="flex">
      {/* Track headers (fixed) */}
      <div className="w-[92px] shrink-0 border-r border-white/[0.06] pr-2 text-[10px] font-medium text-zinc-500 sm:w-[112px]">
        <div style={{ height: RULER_H }} />
        <div className="flex flex-col pt-2.5" style={{ gap: LANE_GAP }}>
          {showOverlays &&
            overlays!.map((o, i) => (
              <div
                key={o.id}
                className="flex items-center gap-1.5 pl-2"
                style={{ height: OVERLAY_H, marginTop: i === 0 ? 0 : 4 - LANE_GAP }}
              >
                {i === 0 && (
                  <>
                    <TypeIcon className="h-3 w-3" /> Text
                  </>
                )}
              </div>
            ))}
          {showCaptions && (
            <div className="flex items-center gap-1.5 pl-2" style={{ height: CAPTION_H }}>
              <Captions className="h-3 w-3" /> Captions
            </div>
          )}
          <div className="flex items-center gap-1.5 pl-2" style={{ height: VIDEO_H }}>
            <Film className="h-3 w-3" /> Video
          </div>
        </div>
      </div>

      <div
        ref={scrollRef}
        className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <div className="relative select-none" style={{ width }}>
          {/* Ruler — 0:00 is the clip's first frame */}
          <div
            className="relative cursor-pointer border-b border-white/[0.06]"
            style={{ height: RULER_H }}
            onPointerDown={scrubFromEvent}
          >
            {ticks.map((t) => (
              <div key={t} className="absolute top-0 h-full" style={{ left: t * pxPerSec }}>
                <span className="absolute left-1 top-1 text-[10px] tabular-nums text-zinc-500">
                  {formatTimecode(t).replace(/\.0$/, "")}
                </span>
                <span className="absolute bottom-0 left-0 h-1.5 w-px bg-white/15" />
              </div>
            ))}
          </div>

          {/* Lanes */}
          <div
            className="relative flex flex-col pb-2.5 pt-2.5"
            style={{ gap: LANE_GAP, height: lanesH + 20 }}
            onPointerDown={scrubFromEvent}
          >
            {/* Text overlays lane(s) */}
            {showOverlays &&
              overlays!.map((o, i) => (
                <div
                  key={o.id}
                  className="relative"
                  style={{ height: OVERLAY_H, marginTop: i === 0 ? 0 : 4 - LANE_GAP }}
                >
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => onOverlayClick?.(o.id)}
                    className={cn(
                      "absolute inset-y-0 left-0 flex items-center gap-1 truncate rounded-md px-2 text-left text-[10px] font-medium transition-colors",
                      selectedOverlayId === o.id
                        ? "bg-sky-500/35 text-white ring-1 ring-sky-300/80"
                        : "bg-sky-500/20 text-sky-100 ring-1 ring-sky-400/25 hover:bg-sky-500/30"
                    )}
                    style={{ width: pct(durationRef.current) }}
                  >
                    <TypeIcon className="h-3 w-3 shrink-0 opacity-70" />
                    <span className="truncate">{o.text || "Text"}</span>
                  </button>
                </div>
              ))}

            {/* Captions lane */}
            {showCaptions && (
              <div className="relative" style={{ height: CAPTION_H }}>
                <div
                  className="absolute inset-y-0 left-0 rounded-md bg-white/[0.02] ring-1 ring-inset ring-white/[0.04]"
                  style={{ width: pct(durationRef.current) }}
                />
                {cues!.map((c) => {
                  const w = Math.max((c.end - c.start) * pxPerSec - 2, 6);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      title={c.text}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => onCueClick?.(c)}
                      className={cn(
                        "absolute inset-y-0 overflow-hidden truncate rounded-[5px] px-1.5 text-left text-[10px] leading-[30px] transition-colors",
                        activeCueId === c.id
                          ? "bg-amber-400/40 text-white ring-1 ring-amber-200/80"
                          : "bg-amber-400/[0.16] text-amber-100/90 ring-1 ring-amber-300/20 hover:bg-amber-400/25"
                      )}
                      style={{ left: c.start * pxPerSec + 1, width: w }}
                    >
                      {c.text || "…"}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Video lane */}
            <div className="relative" style={{ height: VIDEO_H }}>
              {/* Runway (source material beyond the clip) */}
              <div
                className="absolute inset-0 rounded-md bg-[repeating-linear-gradient(135deg,rgba(255,255,255,0.025)_0_6px,transparent_6px_12px)] ring-1 ring-inset ring-white/[0.05]"
              />
              {/* "End of source" marker once runway exceeds maxDuration */}
              {maxDuration !== Infinity && (
                <div
                  className="absolute inset-y-0 w-px bg-red-500/50"
                  style={{ left: pct(Math.min(maxDuration, total)) }}
                  title="End of source material"
                />
              )}

              {/* The clip block — anchored at 0:00, stretches to the right */}
              <div
                className="absolute inset-y-0 left-0 overflow-hidden rounded-md bg-[#2a1a12] ring-2 ring-primary-500/90"
                style={{
                  width: `${clipEndPct}%`,
                  ...(thumbnailUrl
                    ? {
                        backgroundImage: `url(${thumbnailUrl})`,
                        backgroundSize: `auto 100%`,
                        backgroundRepeat: "repeat-x",
                      }
                    : {}),
                }}
              >
                {!thumbnailUrl && (
                  <div className="absolute inset-0 bg-[repeating-linear-gradient(90deg,rgba(255,112,41,0.22)_0_28px,rgba(255,112,41,0.12)_28px_30px)]" />
                )}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/0 via-black/0 to-black/40" />
                <span className="pointer-events-none absolute bottom-1 left-4 rounded bg-black/55 px-1.5 py-px text-[10px] font-medium tabular-nums text-white/90">
                  {formatTimecode(durationRef.current)}
                </span>
                {/* Trim handles — both edges stretch the clip */}
                <div
                  className="absolute inset-y-0 left-0 flex w-3 cursor-ew-resize items-center justify-center bg-primary-500"
                  onPointerDown={beginTrimDrag("start")}
                >
                  <span className="h-4 w-0.5 rounded-full bg-white/90" />
                </div>
                <div
                  className="absolute inset-y-0 right-0 flex w-3 cursor-ew-resize items-center justify-center bg-primary-500"
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={beginTrimDrag("end")}
                >
                  <span className="h-4 w-0.5 rounded-full bg-white/90" />
                </div>
              </div>
            </div>
          </div>

          {/* Playhead — spans ruler + every lane */}
          <div
            className="pointer-events-none absolute bottom-0 top-0 z-10"
            style={{ left: pct(playhead) }}
          >
            <div className="absolute top-0 h-3 w-3 -translate-x-1/2 rounded-b-[3px] rounded-t-sm bg-white shadow" />
            <div className="absolute bottom-0 top-2 w-[2px] -translate-x-1/2 bg-white shadow-[0_0_6px_rgba(0,0,0,0.6)]" />
          </div>
        </div>
      </div>
    </div>
  );
}
