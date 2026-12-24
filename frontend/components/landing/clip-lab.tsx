/* eslint-disable @next/next/no-img-element */
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { Pause, Play, RotateCcw } from "lucide-react";

import { FadeIn, SectionHeading } from "@/components/landing/fade-in";
import { tc } from "@/components/landing/edit-bay";
import { stock, type StockKey } from "@/lib/stock";
import { cn } from "@/lib/utils";

/**
 * Interactive demo of the pipeline on one sample episode:
 * every candidate moment the analysis scored, a score threshold to play
 * with, a 9:16 preview that plays the picked moment with word-synced
 * captions, and a caption style switcher. All sample data, no network.
 */

const SOURCE_SECONDS = 3767; // 1:02:47
const WORD_MS = 340;
const CHUNK = 3;

type Candidate = {
  id: number;
  title: string;
  start: number;
  end: number;
  score: number;
  why: string;
  line: string;
  image: StockKey;
  crop?: string;
};

const CANDIDATES: Candidate[] = [
  {
    id: 1,
    title: "Cold open: the show's premise",
    start: 40,
    end: 71,
    score: 48,
    why: "Clear, but it's setup. Nothing a stranger would stop scrolling for.",
    line: "Today we're talking about hiring, and how the first ten people shape everything after",
    image: "studioWide",
    crop: "crop=focalpoint&fp-x=0.33&fp-y=0.4&fp-z=1.4",
  },
  {
    id: 2,
    title: "The hire I'd undo first",
    start: 872,
    end: 906,
    score: 92,
    why: "Opens on a confession, names a regret, and pays it off inside 30 seconds.",
    line: "I hired for speed instead of judgment and it cost us a full year of rework",
    image: "studioWide",
  },
  {
    id: 3,
    title: "Sponsor read",
    start: 1340,
    end: 1398,
    score: 22,
    why: "An ad break. Skipped no matter where you set the bar.",
    line: "This episode is brought to you by our sponsor, link in the description below",
    image: "headphones",
  },
  {
    id: 4,
    title: "Why our first 100 videos flopped",
    start: 1870,
    end: 1912,
    score: 87,
    why: "A number in the first line and a failure people recognise from their own work.",
    line: "Nobody watched them because we made the video we wanted, not what they searched for",
    image: "studioGuest",
  },
  {
    id: 5,
    title: "Interview question we stopped asking",
    start: 2310,
    end: 2351,
    score: 74,
    why: "Useful and specific, but the hook lands 8 seconds in.",
    line: "We stopped asking where you see yourself in five years because everyone lies",
    image: "duo",
  },
  {
    id: 6,
    title: "The $10M pricing mistake",
    start: 2885,
    end: 2919,
    score: 81,
    why: "A big, concrete stake stated up front, then a clean explanation.",
    line: "We priced per seat when customers wanted per project and that cost us ten million",
    image: "studioWide",
    crop: "crop=focalpoint&fp-x=0.31&fp-y=0.35&fp-z=1.7",
  },
  {
    id: 7,
    title: "Inside joke about the mic",
    start: 3205,
    end: 3229,
    score: 39,
    why: "Funny in the room. Needs the previous 20 minutes to make sense.",
    line: "And that is why Dave is never allowed near the good microphone again",
    image: "laugh",
  },
  {
    id: 8,
    title: "Advice for a first-time founder",
    start: 3560,
    end: 3606,
    score: 68,
    why: "Solid takeaway, but generic. Close to the line.",
    line: "Hire the person who asks the hardest questions in the interview, not the easiest",
    image: "standing",
  },
];

type PresetKey = "classic" | "karaoke" | "bold-pop" | "highlighter" | "neon" | "minimal";

const PRESETS: {
  key: PresetKey;
  label: string;
  font: string;
  box?: string;
  text: string;
  active: string;
  upper?: boolean;
}[] = [
  {
    key: "classic",
    label: "Classic",
    font: "var(--font-caption-anton)",
    text: "text-white [text-shadow:0_2px_10px_rgba(0,0,0,0.7)]",
    active: "text-primary",
    upper: true,
  },
  {
    key: "karaoke",
    label: "Karaoke",
    font: "var(--font-caption-poppins)",
    box: "rounded-lg bg-[rgba(255,93,28,0.92)] px-2.5 py-1.5",
    text: "text-white",
    active: "rounded bg-white px-1 text-primary-600",
  },
  {
    key: "bold-pop",
    label: "Bold Pop",
    font: "var(--font-caption-archivo)",
    box: "rounded-md bg-black/80 px-2.5 py-1.5",
    text: "text-white",
    active: "text-primary-400",
    upper: true,
  },
  {
    key: "highlighter",
    label: "Highlighter",
    font: "var(--font-caption-lato)",
    box: "rounded-md bg-[#facc15] px-2.5 py-1.5",
    text: "text-[#111827]",
    active: "rounded bg-zinc-900 px-1 text-yellow-300",
  },
  {
    key: "neon",
    label: "Neon",
    font: "var(--font-caption-russo)",
    box: "rounded-lg bg-[rgba(3,28,41,0.85)] px-2.5 py-1.5 tracking-wide",
    text: "text-[#67e8f9]",
    active: "text-white",
  },
  {
    key: "minimal",
    label: "Minimal",
    font: "var(--font-caption-bebas)",
    text: "tracking-[0.12em] text-[#e5e7eb] [text-shadow:0_1px_6px_rgba(0,0,0,0.6)]",
    active: "text-primary-400",
    upper: true,
  },
];

const BARS = Array.from({ length: 140 }, (_, i) => {
  const v =
    0.45 +
    0.3 * Math.sin(i * 0.31) * Math.sin(i * 0.13 + 0.7) +
    0.2 * Math.abs(Math.sin(i * 1.73));
  return Math.max(0.15, Math.min(1, v));
});

function scoreTone(score: number, pass: boolean) {
  if (!pass) return "text-[#85858b]";
  return score >= 80 ? "text-primary" : "text-[#ededed]";
}

export function ClipLab() {
  const reduce = useReducedMotion();
  const [threshold, setThreshold] = useState(70);
  const [selectedId, setSelectedId] = useState(2);
  const [presetKey, setPresetKey] = useState<PresetKey>("classic");
  const [wordIndex, setWordIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const inView = useRef(false);
  const root = useRef<HTMLDivElement>(null);

  const passing = useMemo(
    () => CANDIDATES.filter((c) => c.score >= threshold),
    [threshold]
  );
  const selected = CANDIDATES.find((c) => c.id === selectedId) ?? CANDIDATES[1];
  const words = useMemo(() => selected.line.split(" "), [selected]);
  const preset = PRESETS.find((p) => p.key === presetKey) ?? PRESETS[0];
  const chunkStart = Math.floor(wordIndex / CHUNK) * CHUNK;
  const chunk = words.slice(chunkStart, chunkStart + CHUNK);
  const clipLength = selected.end - selected.start;
  const progress = words.length > 1 ? wordIndex / (words.length - 1) : 0;
  const finished = wordIndex >= words.length - 1 && !playing;

  // Start playing once the demo scrolls into view (not under reduced motion).
  useEffect(() => {
    if (reduce || !root.current) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !inView.current) {
          inView.current = true;
          setPlaying(true);
        }
        if (!entry.isIntersecting) setPlaying(false);
      },
      { threshold: 0.4 }
    );
    io.observe(root.current);
    return () => io.disconnect();
  }, [reduce]);

  useEffect(() => {
    if (!playing) return;
    if (wordIndex >= words.length - 1) {
      // Hold the last word a beat, then stop.
      const t = setTimeout(() => setPlaying(false), WORD_MS);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setWordIndex((i) => i + 1), WORD_MS);
    return () => clearTimeout(t);
  }, [playing, wordIndex, words.length]);

  const pick = (id: number) => {
    setSelectedId(id);
    setWordIndex(0);
    setPlaying(!reduce);
  };

  const togglePlay = () => {
    if (finished) setWordIndex(0);
    setPlaying((p) => !p);
  };

  return (
    <section id="demo" className="scroll-mt-16 border-t py-24 md:py-32">
      <div className="container">
        <SectionHeading
          center
          title="Play with one episode"
          description="These are the eight moments ClipForge scored in a sample hour-long podcast. Set a score cutoff, pick a moment, change the captions."
        />

        <FadeIn delay={0.05} className="mt-14">
          <div
            ref={root}
            className="overflow-hidden rounded-3xl border border-white/[0.08] bg-[#111113] p-3 text-[#ededed] shadow-[0_40px_120px_-40px_rgba(0,0,0,0.8)] md:p-4"
          >
            <div className="grid gap-3 md:gap-4 lg:grid-cols-[1.45fr_1fr]">
              {/* Source + scoring */}
              <div className="flex min-w-0 flex-col rounded-2xl bg-[#18181a] p-4 md:p-5">
                <div className="flex items-baseline justify-between gap-4">
                  <span className="truncate text-sm">
                    Episode 112 · Hiring your first ten people
                  </span>
                  <span className="shrink-0 font-mono text-xs tabular-nums text-[#a1a1a6]">
                    {tc(SOURCE_SECONDS)}
                  </span>
                </div>

                {/* Timeline: waveform + every scored candidate */}
                <div className="relative mt-4 flex h-16 items-center gap-[2px] rounded-lg bg-white/[0.04] px-2">
                  {BARS.map((h, i) => (
                    <span
                      key={i}
                      className="flex-1 rounded-full bg-[#3d3d43]"
                      style={{ height: `${Math.round(h * 40)}px` }}
                    />
                  ))}
                  {CANDIDATES.map((c) => {
                    const pass = c.score >= threshold;
                    const isSel = c.id === selected.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => pick(c.id)}
                        aria-label={`${c.title}, score ${c.score}`}
                        aria-pressed={isSel}
                        className={cn(
                          "absolute inset-y-1 min-w-[12px] rounded-[4px] border transition-[background-color,border-color,opacity] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white",
                          pass
                            ? "border-primary bg-primary/30 hover:bg-primary/50"
                            : "border-white/25 bg-white/[0.06] opacity-60 hover:opacity-100",
                          isSel && "bg-primary/60 ring-2 ring-primary/40"
                        )}
                        style={{
                          left: `${(c.start / SOURCE_SECONDS) * 100}%`,
                          width: `${((c.end - c.start) / SOURCE_SECONDS) * 100}%`,
                        }}
                      />
                    );
                  })}
                </div>
                <div className="mt-2 flex justify-between font-mono text-[11px] text-[#85858b]">
                  <span>00:00</span>
                  <span>30:00</span>
                  <span>{tc(SOURCE_SECONDS)}</span>
                </div>

                {/* Threshold */}
                <div className="mt-6 rounded-xl border border-white/[0.06] p-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <label htmlFor="lab-threshold" className="text-sm">
                      Keep moments scoring
                      <span className="ml-1.5 font-mono tabular-nums text-primary">
                        {threshold}+
                      </span>
                    </label>
                    <span className="font-mono text-xs tabular-nums text-[#a1a1a6]">
                      {passing.length} of {CANDIDATES.length} become clips
                    </span>
                  </div>
                  <input
                    id="lab-threshold"
                    type="range"
                    min={20}
                    max={95}
                    step={1}
                    value={threshold}
                    onChange={(e) => setThreshold(Number(e.target.value))}
                    className="mt-3 w-full accent-[hsl(var(--primary))]"
                  />
                </div>

                {/* Ranked list */}
                <ul className="mt-4 divide-y divide-white/[0.06]">
                  {[...CANDIDATES]
                    .sort((a, b) => b.score - a.score)
                    .map((c) => {
                      const pass = c.score >= threshold;
                      const isSel = c.id === selected.id;
                      return (
                        <li key={c.id}>
                          <button
                            type="button"
                            onClick={() => pick(c.id)}
                            aria-pressed={isSel}
                            className={cn(
                              "grid w-full grid-cols-[2.25rem_1fr_auto] items-center gap-3 rounded-lg px-2 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                              isSel ? "bg-white/[0.06]" : "hover:bg-white/[0.03]",
                              !pass && "opacity-45"
                            )}
                          >
                            <span
                              className={cn(
                                "font-mono text-sm font-medium tabular-nums",
                                scoreTone(c.score, pass)
                              )}
                            >
                              {c.score}
                            </span>
                            <span className="min-w-0">
                              <span className="block truncate text-sm">{c.title}</span>
                              <span className="mt-1 block h-1 overflow-hidden rounded-full bg-white/[0.06]">
                                <span
                                  className={cn(
                                    "block h-full rounded-full transition-[width] duration-300",
                                    pass ? "bg-primary" : "bg-white/25"
                                  )}
                                  style={{ width: `${c.score}%` }}
                                />
                              </span>
                            </span>
                            <span className="font-mono text-[11px] tabular-nums text-[#85858b]">
                              {tc(c.start)}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                </ul>
              </div>

              {/* Clip preview */}
              <div className="flex min-w-0 flex-col rounded-2xl bg-[#18181a] p-4 md:p-5">
                <div className="mx-auto w-full max-w-[280px]">
                  <div className="relative aspect-[9/16] overflow-hidden rounded-2xl bg-[#1a1a1c]">
                    <img
                      key={selected.id}
                      src={stock(selected.image, 560, 996, selected.crop)}
                      alt=""
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                    <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/70 to-transparent" />
                    <span className="absolute left-3 top-3 rounded-md bg-primary px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-white">
                      {selected.score}
                    </span>
                    {selected.score < threshold && (
                      <span className="absolute right-3 top-3 rounded-md bg-black/70 px-2 py-0.5 text-[11px] text-[#d4d4d8]">
                        Below cutoff
                      </span>
                    )}

                    {/* Word-synced caption */}
                    <div
                      className="absolute inset-x-3 bottom-[16%] flex justify-center"
                      aria-live="off"
                    >
                      <p
                        className={cn(
                          "flex flex-wrap justify-center gap-x-[0.28em] text-center text-[24px] leading-[1.1]",
                          preset.box,
                          preset.text,
                          preset.upper && "uppercase"
                        )}
                        style={{ fontFamily: preset.font }}
                      >
                        {chunk.map((w, i) => (
                          <span
                            key={`${chunkStart}-${i}`}
                            className={cn(
                              "transition-colors duration-100",
                              chunkStart + i === wordIndex && preset.active
                            )}
                          >
                            {w}
                          </span>
                        ))}
                      </p>
                    </div>

                    {/* Scrub bar */}
                    <div className="absolute inset-x-3 bottom-3 h-1 rounded-full bg-white/25">
                      <div
                        className="h-full rounded-full bg-white transition-[width] duration-300 ease-linear"
                        style={{ width: `${progress * 100}%` }}
                      />
                    </div>
                  </div>

                  <div className="mt-3 flex items-center gap-3">
                    <button
                      type="button"
                      onClick={togglePlay}
                      aria-label={playing ? "Pause clip" : finished ? "Replay clip" : "Play clip"}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#111113] transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-95"
                    >
                      {playing ? (
                        <Pause className="h-4 w-4" fill="currentColor" />
                      ) : finished ? (
                        <RotateCcw className="h-4 w-4" />
                      ) : (
                        <Play className="ml-0.5 h-4 w-4" fill="currentColor" />
                      )}
                    </button>
                    <div className="min-w-0">
                      <p className="truncate text-sm">{selected.title}</p>
                      <p className="font-mono text-[11px] tabular-nums text-[#85858b]">
                        {tc(selected.start)} · {tc(clipLength)} · 9:16
                      </p>
                    </div>
                  </div>
                </div>

                <p className="mt-5 text-sm leading-6 text-[#a1a1a6]">
                  <span className="text-[#ededed]">Why {selected.score}: </span>
                  {selected.why}
                </p>

                <div className="mt-auto pt-6" role="group" aria-labelledby="lab-style">
                  <p id="lab-style" className="text-sm">Caption style</p>
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    {PRESETS.map((p) => (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() => setPresetKey(p.key)}
                        aria-pressed={p.key === presetKey}
                        className={cn(
                          "rounded-lg border px-2 py-2 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                          p.key === presetKey
                            ? "border-primary bg-primary/10 text-white"
                            : "border-white/[0.08] text-[#a1a1a6] hover:border-white/20 hover:text-white"
                        )}
                        style={{ fontFamily: p.font }}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </FadeIn>
      </div>
    </section>
  );
}
