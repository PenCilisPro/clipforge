"use client";

/**
 * Infinite-canvas timeline: the clip sits anchored at 0:00 and both edges
 * can stretch into the surrounding source material (bounded by a runway
 * that keeps the canvas finite but feels endless while panning).
 */
import { useCallback, useEffect, useRef } from "react";

import { clamp, formatTimecode, rulerTickStep } from "@/lib/timeline";
import { cn } from "@/lib/utils";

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
  /** Extra tracks under the clip (text overlays, captions): CapCut-style
   *  blocks that move by dragging the body and stretch by their edges. */
  lanes?: TimelineLane[];
}

/** One block on a lane, clip-relative seconds. */
export interface TimelineItem {
  id: string;
  start: number;
  end: number;
  label: string;
}

export interface TimelineLane {
  key: string;
  label: string;
  tone: "text" | "caption";
  items: TimelineItem[];
  selectedId?: string | null;
  /** Items may not overlap (captions): drags stop at the neighbours. Free
   *  lanes (text) stack overlapping blocks on extra rows instead. */
  exclusive?: boolean;
  /** Shortest block, seconds (default 0.3). */
  minLength?: number;
  onSelect?: (id: string) => void;
  /** Fired once when a drag actually starts moving — undo snapshot point. */
  onChangeStart?: () => void;
  onChange: (id: string, start: number, end: number) => void;
}

type Drag =
  | { kind: "scrub" }
  | { kind: "trim"; which: "start" | "end"; originX: number; origStart: number; origEnd: number };

const RULER_H = 28;
const TRACK_H = 44;
const LANE_ROW_H = 26;
const SNAP_PX = 6;

const LANE_TONES = {
  text: {
    base: "bg-[#ff7029]/25 ring-[#ff7029]/50 text-orange-100",
    selected: "bg-[#ff7029]/45 ring-[#ff7029] text-white",
    handle: "bg-[#ff7029]",
  },
  caption: {
    base: "bg-sky-500/20 ring-sky-400/40 text-sky-100",
    selected: "bg-sky-500/40 ring-sky-300 text-white",
    handle: "bg-sky-300",
  },
} as const;

/** Greedy row packing so overlapping free-lane blocks don't hide each other. */
function packRows(items: TimelineItem[]) {
  const sorted = [...items].sort((a, b) => a.start - b.start);
  const rowEnds: number[] = [];
  const rowOf = new Map<string, number>();
  for (const it of sorted) {
    let row = rowEnds.findIndex((end) => end <= it.start + 0.001);
    if (row === -1) {
      row = rowEnds.length;
      rowEnds.push(it.end);
    } else rowEnds[row] = it.end;
    rowOf.set(it.id, row);
  }
  return { rowOf, rows: Math.max(1, rowEnds.length) };
}

function LaneTrack({
  lane,
  duration,
  pxPerSec,
  playhead,
}: {
  lane: TimelineLane;
  duration: number;
  pxPerSec: number;
  playhead: number;
}) {
  const tone = LANE_TONES[lane.tone];
  const minLen = lane.minLength ?? 0.3;
  const visible = lane.items.filter((it) => it.start < duration && it.end > 0);
  const { rowOf, rows } = lane.exclusive
    ? { rowOf: new Map<string, number>(), rows: 1 }
    : packRows(visible);

  const begin = (
    e: React.PointerEvent,
    item: TimelineItem,
    mode: "move" | "start" | "end"
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    lane.onSelect?.(item.id);

    // Neighbour bounds for exclusive lanes (captions never overlap).
    let lo = 0;
    let hi = duration;
    if (lane.exclusive) {
      const others = lane.items.filter((o) => o.id !== item.id);
      for (const o of others) {
        if (o.end <= item.start + 0.001) lo = Math.max(lo, o.end);
        if (o.start >= item.end - 0.001) hi = Math.min(hi, o.start);
      }
    }
    const origStart = item.start;
    const origEnd = Math.min(item.end, duration);
    const len = origEnd - origStart;
    const originX = e.clientX;
    let started = false;

    // Snap edges to the playhead (and the clip ends) within a few px.
    const snapTargets = [0, duration, playhead];
    const snapT = (t: number) => {
      for (const s of snapTargets) if (Math.abs(t - s) * pxPerSec <= SNAP_PX) return s;
      return Math.round(t * 20) / 20; // 0.05 s grid
    };

    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - originX;
      if (!started) {
        if (Math.abs(dx) < 3) return;
        started = true;
        lane.onChangeStart?.();
      }
      const delta = dx / pxPerSec;
      if (mode === "move") {
        let s = snapT(origStart + delta);
        // Snap the tail too when it is the closer edge.
        const tail = snapT(origStart + delta + len) - len;
        if (Math.abs(tail - (origStart + delta)) < Math.abs(s - (origStart + delta))) s = tail;
        s = clamp(s, lo, Math.max(lo, hi - len));
        lane.onChange(item.id, s, s + len);
      } else if (mode === "start") {
        const s = clamp(snapT(origStart + delta), lo, origEnd - minLen);
        lane.onChange(item.id, s, origEnd);
      } else {
        const en = clamp(snapT(origEnd + delta), origStart + minLen, hi);
        lane.onChange(item.id, origStart, en);
      }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return (
    <div className="relative" style={{ height: rows * LANE_ROW_H + 6 }}>
      {/* Lane background spans the clip only */}
      <div
        className="absolute inset-y-[3px] left-0 rounded-md bg-white/[0.02] ring-1 ring-inset ring-white/[0.04]"
        style={{ width: duration * pxPerSec }}
      />
      {/* Lane name — sits under the blocks, visible wherever the lane is empty */}
      <span className="pointer-events-none sticky left-1 top-0 z-[1] inline-block translate-y-[8px] px-1.5 text-[9px] font-semibold uppercase tracking-wider text-zinc-600">
        {lane.label}
      </span>
      {visible.map((it) => {
        const start = Math.max(0, it.start);
        const end = Math.min(it.end, duration);
        const selected = lane.selectedId === it.id;
        const row = rowOf.get(it.id) ?? 0;
        const w = Math.max(6, (end - start) * pxPerSec);
        return (
          <div
            key={it.id}
            className={cn(
              "group absolute flex cursor-grab items-center overflow-hidden rounded-[5px] ring-1 ring-inset active:cursor-grabbing",
              selected ? tone.selected : tone.base
            )}
            style={{
              left: start * pxPerSec,
              width: w,
              top: 3 + row * LANE_ROW_H + 1,
              height: LANE_ROW_H - 2,
              zIndex: selected ? 3 : 2,
            }}
            title={`${it.label || "(empty)"} · ${formatTimecode(start)} – ${formatTimecode(end)}`}
            onPointerDown={(e) => begin(e, it, "move")}
          >
            <span className="pointer-events-none truncate px-2.5 text-[10px] font-medium leading-none">
              {it.label || "…"}
            </span>
            {/* Stretch handles — wider hit area than the visible bar */}
            <div
              className="absolute inset-y-0 left-0 flex w-2.5 cursor-ew-resize items-center"
              onPointerDown={(e) => begin(e, it, "start")}
            >
              <span
                className={cn(
                  "h-full w-1 rounded-l-[5px] transition-opacity",
                  tone.handle,
                  selected ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                )}
              />
            </div>
            <div
              className="absolute inset-y-0 right-0 flex w-2.5 cursor-ew-resize items-center justify-end"
              onPointerDown={(e) => begin(e, it, "end")}
            >
              <span
                className={cn(
                  "h-full w-1 rounded-r-[5px] transition-opacity",
                  tone.handle,
                  selected ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                )}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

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
  lanes = [],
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

  return (
    <div
      ref={scrollRef}
      className="overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      <div className="relative select-none" style={{ width }}>
        {/* Ruler — 0:00 is the clip's first frame */}
        <div
          className="relative cursor-pointer border-b border-white/10"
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

        {/* Track */}
        <div className="relative py-3" style={{ height: TRACK_H + 24 }}>
          {/* Runway (source material beyond the clip) */}
          <div
            className="absolute inset-y-3 left-0 rounded-l-md bg-[#0f0f12] ring-1 ring-inset ring-white/5"
            style={{ width: "100%" }}
          />
          {/* "End of source" marker once runway exceeds maxDuration */}
          {maxDuration !== Infinity && (
            <div
              className="absolute inset-y-3 w-px bg-red-500/40"
              style={{ left: `${(Math.min(maxDuration, total) / total) * 100}%` }}
              title="End of source material"
            />
          )}

          {/* The clip block — anchored at 0:00, stretches to the right */}
          <div
            className="absolute inset-y-3 left-0 rounded-md bg-gradient-to-b from-[#7c3aed] to-[#6d28d9] shadow-[inset_0_1px_0_rgba(255,255,255,0.15)] ring-1 ring-white/10"
            style={{ width: `${clipEndPct}%` }}
            onPointerDown={scrubFromEvent}
          >
            {/* Trim handles — both edges stretch the clip */}
            <div
              className="absolute inset-y-0 left-0 flex w-3 cursor-ew-resize items-center justify-start"
              onPointerDown={beginTrimDrag("start")}
            >
              <span className="h-full w-1.5 rounded-l-md bg-white/90" />
            </div>
            <div
              className="absolute inset-y-0 right-0 flex w-3 cursor-ew-resize items-center justify-end"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={beginTrimDrag("end")}
            >
              <span className="h-full w-1.5 rounded-r-md bg-white/90" />
            </div>
          </div>

        </div>

        {/* Text / caption lanes — drag a block to move it, its edges to
            stretch or shorten how long it stays on screen. */}
        {lanes.length > 0 && (
          <div className="space-y-1 pb-1">
            {lanes.map((lane) => (
              <LaneTrack
                key={lane.key}
                lane={lane}
                duration={durationRef.current}
                pxPerSec={pxPerSec}
                playhead={playhead}
              />
            ))}
          </div>
        )}

        {/* Playhead — spans the clip track and every lane */}
        <div
          className="pointer-events-none absolute bottom-0 z-10"
          style={{ top: RULER_H, left: `${(playhead / Math.max(total, 0.001)) * 100}%` }}
        >
          <div className="absolute inset-y-0 w-[2px] -translate-x-1/2 bg-white" />
          <div className="absolute -top-1 h-2.5 w-2.5 -translate-x-1/2 rotate-45 rounded-[2px] bg-white" />
        </div>
      </div>
    </div>
  );
}