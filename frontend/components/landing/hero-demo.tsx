"use client";

import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { CalendarClock, Captions, Crop, ScanSearch } from "lucide-react";

import { EditBay, type BayStage } from "@/components/landing/edit-bay";
import { cn } from "@/lib/utils";

const STAGES: { key: BayStage; label: string; icon: typeof Crop; note: string }[] = [
  { key: "find", label: "Find moments", icon: ScanSearch, note: "Every moment in the transcript gets a score. The best three are marked on the timeline." },
  { key: "reframe", label: "Reframe to 9:16", icon: Crop, note: "Each moment is cropped to vertical, with the speaker kept in frame." },
  { key: "caption", label: "Word-by-word captions", icon: Captions, note: "Each word lights up as it is spoken, burned into the render." },
  { key: "schedule", label: "Schedule", icon: CalendarClock, note: "Clips are queued for TikTok, Reels and Shorts at the times you pick." },
];

const STAGE_MS = 4200;
const WORD_MS = 380;

/**
 * Hero product view with a stage switcher: the chips walk through the
 * pipeline on their own, and a click pins the chosen stage. Reduced motion
 * shows the still bay with chips that switch only on click.
 */
export function HeroDemo() {
  const reduce = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [pinned, setPinned] = useState(false);
  const [tick, setTick] = useState(0);
  const [hovered, setHovered] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const o = new IntersectionObserver(([e]) => setVisible(e.isIntersecting));
    o.observe(el);
    return () => o.disconnect();
  }, []);

  const autoplay = !reduce && !pinned && !hovered && visible;

  useEffect(() => {
    if (!autoplay) return;
    const t = setInterval(() => setIndex((i) => (i + 1) % STAGES.length), STAGE_MS);
    return () => clearInterval(t);
  }, [autoplay]);

  const stage = STAGES[index];

  useEffect(() => {
    if (reduce || stage.key !== "caption" || !visible) return;
    const t = setInterval(() => setTick((n) => n + 1), WORD_MS);
    return () => clearInterval(t);
  }, [reduce, stage.key, visible]);

  return (
    <div ref={rootRef} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
      <EditBay stage={stage.key} tick={tick} />

      <div className="mt-6 flex flex-col items-center gap-4">
        <div role="tablist" aria-label="Pipeline stages" className="flex flex-wrap justify-center gap-2">
          {STAGES.map((s, i) => {
            const active = i === index;
            return (
              <button
                key={s.key}
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setIndex(i);
                  setPinned(true);
                }}
                className={cn(
                  "relative flex items-center gap-2 overflow-hidden rounded-full border px-3.5 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "border-foreground/20 bg-foreground/[0.06] text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                )}
              >
                <s.icon className="h-4 w-4" strokeWidth={1.75} />
                {s.label}
                {active && autoplay && (
                  <span
                    key={index}
                    aria-hidden
                    className="absolute inset-x-3 bottom-0 h-px origin-left bg-primary"
                    style={{ animation: `cf-stage-progress ${STAGE_MS}ms linear forwards` }}
                  />
                )}
              </button>
            );
          })}
        </div>
        <p aria-live="polite" className="min-h-[1.5rem] max-w-xl text-center text-sm text-muted-foreground">
          {stage.note}
        </p>
      </div>
    </div>
  );
}
