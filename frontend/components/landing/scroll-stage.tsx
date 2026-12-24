/* eslint-disable @next/next/no-img-element */
"use client";

import { useState } from "react";
import { motion, useMotionValueEvent, useTransform, type MotionValue } from "framer-motion";
import { Link2 } from "lucide-react";

import { Caption, ClipFrame, CropShade, MOMENTS, SOURCE_SECONDS } from "@/components/landing/edit-bay";
import { PlatformIcon } from "@/components/landing/platform-icons";
import { stock } from "@/lib/stock";

/**
 * The picture beside "How it works": one long video turns into three vertical
 * clips as the visitor scrolls. `play` runs 0 to 1 over the four steps, a
 * quarter each. Decorative: the steps' own text says the same thing.
 *
 * Three 9:16 clips are as wide as one 16:9 frame of the same height (with
 * 2.5% gaps), so the wide video can split into them without resizing.
 */

// The 9:16 window over the speaker in the wide shot, in % of its width.
const WINDOW = { left: 30, width: 31.64 };
// Left edge of each clip's slot, in % of the wide video's width.
const SLOTS = [0, 34.18, 68.36];

const BARS = Array.from({ length: 72 }, (_, i) =>
  Math.max(
    0.18,
    0.45 + 0.3 * Math.sin(i * 0.61) * Math.sin(i * 0.19 + 1.3) + 0.2 * Math.abs(Math.sin(i * 1.91))
  )
);

const STATUS: [until: number, text: string][] = [
  [0.07, "Go"],
  [0.2, "Fetched"],
  [0.4, "Scoring"],
  [0.61, "3 moments found"],
  [0.77, "3 clips rendered"],
  [Infinity, "3 clips scheduled"],
];

const SWEEP = [0.18, 0.42];
const BEATS = 12;

function Marker({ play, moment }: { play: MotionValue<number>; moment: (typeof MOMENTS)[number] }) {
  const at = moment.start / SOURCE_SECONDS;
  // Lights up as the playhead reaches it.
  const hit = SWEEP[0] + at * (SWEEP[1] - SWEEP[0]);
  const opacity = useTransform(play, [hit - 0.005, hit + 0.015], [0, 1]);
  const scale = useTransform(play, [hit - 0.005, hit + 0.025], [0.6, 1]);
  return (
    <motion.div
      className="absolute inset-y-0 w-[10px] -translate-x-1/2 rounded-[3px] border border-primary bg-primary/30"
      style={{ left: `${at * 100}%`, opacity }}
    >
      <motion.span
        style={{ scale }}
        className="absolute -top-3 left-1/2 -ml-3 w-6 rounded bg-primary py-0.5 text-center font-mono text-[11px] font-medium leading-none tabular-nums text-white"
      >
        {moment.score}
      </motion.span>
    </motion.div>
  );
}

/** A clip that grows out of its marker on the timeline into its slot. */
function RisingClip({
  play,
  index,
  spoken,
}: {
  play: MotionValue<number>;
  index: number;
  spoken: number;
}) {
  const from = index === 0 ? "23%" : "-24%";
  const range = [0.54, 0.63];
  const x = useTransform(play, range, [from, "0%"]);
  const y = useTransform(play, range, ["66%", "0%"]);
  const scale = useTransform(play, range, [0.1, 1]);
  const opacity = useTransform(play, [0.54, 0.56], [0, 1]);
  return (
    <motion.div
      className="absolute inset-y-0"
      style={{ left: `${SLOTS[index]}%`, width: `${WINDOW.width}%`, x, y, scale, opacity }}
    >
      <ClipFrame
        moment={{ ...MOMENTS[index], spoken }}
        className="h-full w-full"
        captionClassName="text-[14px] sm:text-[20px] lg:text-[22px]"
      />
    </motion.div>
  );
}

function Slot({ play, index }: { play: MotionValue<number>; index: number }) {
  const start = 0.76 + index * 0.02;
  const opacity = useTransform(play, [start, start + 0.03], [0, 1]);
  const y = useTransform(play, [start, start + 0.03], [10, 0]);
  const m = MOMENTS[index];
  return (
    <motion.div
      className="absolute inset-y-0 flex items-center justify-center gap-1.5 rounded-lg bg-white/[0.06] sm:gap-2"
      style={{ left: `${SLOTS[index]}%`, width: `${WINDOW.width}%`, opacity, y }}
    >
      <PlatformIcon name={m.platform} className="h-3.5 w-3.5 shrink-0 text-[#ededed] sm:h-4 sm:w-4" />
      <span className="whitespace-nowrap font-mono text-[11px] tabular-nums text-[#d4d4d8] sm:text-xs">
        {m.when}
      </span>
    </motion.div>
  );
}

export function ScrollStage({ play }: { play: MotionValue<number> }) {
  const [status, setStatus] = useState(STATUS[STATUS.length - 1][1]);
  const [beat, setBeat] = useState(BEATS - 1);

  useMotionValueEvent(play, "change", (v) => {
    setStatus((STATUS.find(([until]) => v < until) ?? STATUS[STATUS.length - 1])[1]);
    const t = (v - 0.61) / 0.13;
    setBeat(Math.max(0, Math.min(BEATS - 1, Math.floor(t * BEATS))));
  });
  const spoken = (words: string[]) => Math.floor((beat / BEATS) * words.length);

  // Step 1: the link is pasted and the long video arrives.
  const link = useTransform(play, [0, 0.05], ["inset(0% 100% 0% 0%)", "inset(0% 0% 0% 0%)"]);
  const video = useTransform(play, [0.06, 0.11], [0, 1]);
  // Step 2: the playhead reads the whole timeline.
  const playhead = useTransform(play, SWEEP, ["0%", "100%"]);
  const playheadOpacity = useTransform(play, [SWEEP[0] - 0.01, SWEEP[0], SWEEP[1], SWEEP[1] + 0.02], [0, 1, 1, 0]);
  // Step 3: the 9:16 window finds the speaker, then the frame is cut to it.
  const wideLabel = useTransform(play, [0.45, 0.48], [1, 0]);
  const windowX = useTransform(play, [0.46, 0.53], ["-80%", "0%"]);
  const windowOpacity = useTransform(play, [0.45, 0.47, 0.6, 0.63], [0, 1, 1, 0]);
  const cut = useTransform(
    play,
    [0.54, 0.62],
    [
      "inset(0% 0% 0% 0% round 12px)",
      `inset(0% ${100 - WINDOW.left - WINDOW.width}% 0% ${WINDOW.left}% round 12px)`,
    ]
  );
  const cutX = useTransform(play, [0.54, 0.62], ["0%", `${SLOTS[1] - WINDOW.left}%`]);
  const overlay = useTransform(play, [0.59, 0.63], [0, 1]);
  // Step 4: the timeline makes room for the schedule.
  const timeline = useTransform(play, [0.74, 0.77], [1, 0]);

  const middle = MOMENTS[1];

  return (
    <div
      aria-hidden
      className="relative aspect-[1.08] w-full select-none overflow-hidden rounded-3xl border border-white/[0.08] bg-[#111113] text-[#ededed] lg:shadow-[0_40px_120px_-40px_rgba(0,0,0,0.8)]"
    >
      {/* The pasted link, and what has happened to it so far */}
      <div className="absolute inset-x-[4%] top-[3.5%] flex h-[9.5%] items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] pl-3 pr-1 sm:pl-4 sm:pr-1.5">
        <Link2 className="h-3.5 w-3.5 shrink-0 text-[#a1a1a6]" />
        <motion.span style={{ clipPath: link }} className="min-w-0 truncate text-xs sm:text-sm">
          youtube.com/watch?v=hY7m…
        </motion.span>
        <span className="ml-auto flex h-[78%] shrink-0 items-center rounded-full bg-primary px-3 text-[11px] font-semibold text-white sm:px-4 sm:text-xs">
          {status}
        </span>
      </div>

      <div className="absolute inset-x-[4%] top-[17%] aspect-video">
        <motion.div className="absolute inset-0 bg-[#1a1a1c]" style={{ clipPath: cut, x: cutX }}>
          <motion.div className="absolute inset-0" style={{ opacity: video }}>
            <img
              src={stock("studioGuest", 960, 540, "crop=entropy")}
              alt=""
              loading="lazy"
              className="absolute inset-0 h-full w-full object-cover"
            />
            <motion.span
              style={{ opacity: wideLabel }}
              className="absolute left-3 top-3 rounded-md bg-black/60 px-2 py-1 font-mono text-[11px] text-white"
            >
              16:9 · 1:02:47
            </motion.span>
            <motion.div
              className="absolute inset-y-0 border-2 border-primary"
              style={{
                left: `${WINDOW.left}%`,
                width: `${WINDOW.width}%`,
                x: windowX,
                opacity: windowOpacity,
              }}
            >
              <CropShade />
            </motion.div>
            {/* What the finished clip carries: score and captions */}
            <motion.div
              className="absolute inset-y-0"
              style={{ left: `${WINDOW.left}%`, width: `${WINDOW.width}%`, opacity: overlay }}
            >
              <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/70 to-transparent" />
              <span className="absolute left-2 top-2 rounded-md bg-primary px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-white">
                {middle.score}
              </span>
              <Caption
                words={middle.words}
                spoken={spoken(middle.words)}
                className="absolute inset-x-2 bottom-[14%] text-[14px] sm:text-[20px] lg:text-[22px]"
              />
            </motion.div>
          </motion.div>
        </motion.div>
        <RisingClip play={play} index={0} spoken={spoken(MOMENTS[0].words)} />
        <RisingClip play={play} index={2} spoken={spoken(MOMENTS[2].words)} />
      </div>

      <div className="absolute inset-x-[4%] top-[79%] h-[11%]">
        <motion.div className="absolute inset-0" style={{ opacity: timeline }}>
          <div className="absolute inset-0 flex items-center gap-[2px] overflow-hidden rounded-lg bg-white/[0.04]">
            {BARS.map((h, i) => (
              <span
                key={i}
                className="flex-1 rounded-full bg-[#3d3d43]"
                style={{ height: `${Math.round(h * 80)}%` }}
              />
            ))}
            <motion.div className="absolute inset-0" style={{ x: playhead, opacity: playheadOpacity }}>
              <div className="h-full w-0.5 bg-white" />
            </motion.div>
          </div>
          {MOMENTS.map((m) => (
            <Marker key={m.n} play={play} moment={m} />
          ))}
          <div className="absolute inset-x-0 top-full mt-1 flex justify-between font-mono text-[11px] leading-none text-[#85858b]">
            <span>00:00</span>
            <span>30:00</span>
            <span>1:02:47</span>
          </div>
        </motion.div>
        {MOMENTS.map((m, i) => (
          <Slot key={m.n} play={play} index={i} />
        ))}
      </div>
    </div>
  );
}
