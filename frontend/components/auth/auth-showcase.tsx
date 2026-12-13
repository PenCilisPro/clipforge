"use client";

/**
 * Right-hand panel of the auth pages: a looping, wordless demo of what the
 * product does. A long recording's waveform is scanned, three moments light
 * up, and each lifts out as a captioned vertical clip. Always dark, whatever
 * the page theme, so it reads as "the footage" beside the form.
 */
import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

const BARS = 64;
// Deterministic "speech" waveform: no Math.random, so SSR and client agree.
const HEIGHTS = Array.from({ length: BARS }, (_, i) => {
  const v =
    0.55 +
    0.25 * Math.sin(i * 0.61) +
    0.15 * Math.sin(i * 1.73 + 1) +
    0.08 * Math.sin(i * 3.1 + 2);
  return Math.max(0.14, Math.min(1, v));
});

const MOMENTS = [
  { from: 8, to: 15, words: ["Nobody", "tells", "you", "this"], score: 94 },
  { from: 27, to: 34, words: ["I", "quit", "my", "job", "for", "it"], score: 91 },
  { from: 47, to: 54, words: ["Here's", "what", "actually", "worked"], score: 88 },
];

const EASE = [0.22, 1, 0.36, 1] as const;
// Phases: 0 scanning → 1 moments found → 2 clips out → loop.
const PHASE_MS = [2600, 1400, 5200];

function useWordIndex(length: number, active: boolean) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (!active) return;
    setI(0);
    const id = setInterval(() => setI((n) => (n + 1) % length), 420);
    return () => clearInterval(id);
  }, [length, active]);
  return i;
}

function ClipCard({
  moment,
  index,
  active,
  still,
}: {
  moment: (typeof MOMENTS)[number];
  index: number;
  active: boolean;
  still: boolean;
}) {
  const word = useWordIndex(moment.words.length, active && !still);
  const tilt = [-5, 0, 5][index];
  return (
    <motion.div
      initial={still ? false : { opacity: 0, y: 40, scale: 0.9, filter: "blur(8px)" }}
      animate={{ opacity: 1, y: index === 1 ? -14 : 0, scale: 1, rotate: tilt, filter: "blur(0px)" }}
      exit={{ opacity: 0, y: 16, scale: 0.96, filter: "blur(6px)", transition: { duration: 0.35, delay: index * 0.05 } }}
      transition={{ duration: 0.8, ease: EASE, delay: still ? 0 : index * 0.14 }}
      className="relative aspect-[9/16] w-[30%] max-w-[150px] overflow-hidden rounded-2xl border border-white/10 bg-[#141416] shadow-[0_24px_48px_-12px_rgba(0,0,0,0.7)]"
    >
      {/* Abstract footage: a lit subject against a dark set. */}
      <div
        className="absolute inset-0"
        style={{
          background: [
            "radial-gradient(60% 38% at 50% 42%, rgba(255,140,82,0.30), transparent 70%)",
            "radial-gradient(34% 22% at 50% 36%, rgba(255,226,206,0.18), transparent 70%)",
            "linear-gradient(180deg, #1c1c20 0%, #0e0e10 100%)",
          ].join(","),
        }}
      />
      <div className="absolute left-1/2 top-[30%] h-[22%] w-[34%] -translate-x-1/2 rounded-[45%] bg-white/[0.07]" />
      <div className="absolute left-1/2 top-[50%] h-[40%] w-[64%] -translate-x-1/2 rounded-t-[48%] bg-white/[0.05]" />

      <div className="absolute left-2 top-2 rounded-full bg-black/50 px-1.5 py-0.5 font-mono text-[9px] tabular-nums text-white/80 backdrop-blur">
        {moment.score}
      </div>

      <p className="absolute inset-x-2 bottom-[18%] text-balance text-center text-[11px] font-extrabold uppercase leading-tight tracking-tight text-white [text-shadow:0_2px_6px_rgba(0,0,0,0.8)] sm:text-[12px]">
        {moment.words.map((w, i) => (
          <span
            key={i}
            className={
              still || i === word
                ? "text-primary-400 transition-colors duration-150"
                : "transition-colors duration-150"
            }
          >
            {w}{" "}
          </span>
        ))}
      </p>
    </motion.div>
  );
}

export function AuthShowcase() {
  const reduce = useReducedMotion() ?? false;
  const [phase, setPhase] = useState(reduce ? 2 : 0);

  useEffect(() => {
    if (reduce) {
      setPhase(2);
      return;
    }
    const t = setTimeout(() => setPhase((p) => (p + 1) % 3), PHASE_MS[phase]);
    return () => clearTimeout(t);
  }, [phase, reduce]);

  const inMoment = (i: number) => MOMENTS.some((m) => i >= m.from && i <= m.to);

  return (
    <div className="relative flex h-full flex-col overflow-hidden rounded-[28px] bg-[#0b0b0c] text-white ring-1 ring-inset ring-white/[0.07] dark:bg-[#111113]">
      {/* Ember glow, low in the frame. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 h-3/4"
        style={{
          background:
            "radial-gradient(70% 60% at 50% 100%, rgba(255,112,41,0.38), rgba(255,112,41,0.08) 55%, transparent 80%)",
        }}
      />

      <div className="relative flex flex-1 flex-col items-center justify-center px-8 pt-10" aria-hidden>
        {/* The long recording */}
        <div className="w-full max-w-[440px] rounded-2xl border border-white/10 bg-white/[0.03] p-4 backdrop-blur-sm">
          <div className="mb-3 flex items-center justify-between font-mono text-[10px] text-white/45">
            <span>episode-142.mp4</span>
            <span className="tabular-nums">1:12:08</span>
          </div>
          <div className="relative flex h-14 items-center gap-[2px]">
            {HEIGHTS.map((h, i) => {
              const lit = phase >= 1 && inMoment(i);
              return (
                <span
                  key={i}
                  className="flex-1 rounded-full transition-[background-color,transform] duration-500"
                  style={{
                    height: `${h * 100}%`,
                    backgroundColor: lit ? "#FF7029" : "rgba(255,255,255,0.22)",
                    transitionDelay: lit ? `${(i % 8) * 25}ms` : "0ms",
                  }}
                />
              );
            })}
            {phase === 0 && !reduce && (
              <motion.span
                className="absolute inset-y-[-6px] w-px bg-white shadow-[0_0_12px_2px_rgba(255,255,255,0.5)]"
                initial={{ left: "0%" }}
                animate={{ left: "100%" }}
                transition={{ duration: PHASE_MS[0] / 1000, ease: "linear" }}
              />
            )}
          </div>
          <div className="mt-3 h-4 font-mono text-[10px] text-white/55">
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={phase === 0 ? "scan" : "found"}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.25, ease: EASE }}
                className="block"
              >
                {phase === 0 ? "Finding the best moments…" : "3 moments found"}
              </motion.span>
            </AnimatePresence>
          </div>
        </div>

        {/* The clips it becomes */}
        <div className="mt-8 flex h-[260px] w-full max-w-[440px] items-end justify-center gap-3">
          <AnimatePresence>
            {phase === 2 &&
              MOMENTS.map((m, i) => (
                <ClipCard key={m.from} moment={m} index={i} active={phase === 2} still={reduce} />
              ))}
          </AnimatePresence>
        </div>
      </div>

      <div className="relative px-10 pb-10 pt-6">
        <p className="max-w-[22ch] text-balance text-[28px] font-semibold leading-[1.1] tracking-[-0.02em]">
          One long video in. A week of clips out.
        </p>
        <p className="mt-3 max-w-[40ch] text-sm leading-relaxed text-white/60">
          ClipForge finds the moments worth posting, reframes them to vertical and
          captions every word.
        </p>
      </div>
    </div>
  );
}
