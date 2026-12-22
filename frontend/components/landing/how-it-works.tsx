/* eslint-disable @next/next/no-img-element */
"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useMotionValueEvent } from "framer-motion";
import { Link2 } from "lucide-react";

import { SectionHeading } from "@/components/landing/fade-in";
import { ClipFrame, MOMENTS, tc } from "@/components/landing/edit-bay";
import { PlatformIcon } from "@/components/landing/platform-icons";
import { ScrollStage } from "@/components/landing/scroll-stage";
import { useScrollPlay, type ScrollRange } from "@/components/landing/use-scroll-play";
import { stock } from "@/lib/stock";
import { cn } from "@/lib/utils";

function PasteVisual() {
  return (
    <div className="flex h-full flex-col justify-center gap-3">
      <div className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] p-1 pl-3">
        <Link2 className="h-3.5 w-3.5 shrink-0 text-[#a1a1a6]" />
        <span className="truncate text-xs text-[#ededed]">youtube.com/watch?v=hY7m…</span>
        <span className="ml-auto shrink-0 rounded-full bg-primary px-3 py-1 text-[11px] font-semibold text-white">
          Go
        </span>
      </div>
      <div className="flex items-center gap-3 rounded-xl bg-white/[0.04] p-2">
        <img
          src={stock("studioWide", 160, 90, "crop=entropy")}
          alt=""
          loading="lazy"
          className="h-9 w-16 shrink-0 rounded-md object-cover"
        />
        <div className="min-w-0">
          <p className="truncate text-xs text-[#ededed]">Episode 112</p>
          <p className="font-mono text-[11px] text-[#85858b]">1:02:47 · fetched</p>
        </div>
      </div>
    </div>
  );
}

function ScoreVisual() {
  return (
    <div className="flex h-full flex-col justify-center gap-2">
      {MOMENTS.map((m, i) => (
        <div key={m.n} className="flex items-center gap-3">
          <span className="w-10 shrink-0 font-mono text-[11px] text-[#85858b]">
            {tc(m.start).slice(0, 5)}
          </span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/10">
            <div
              className={i === 0 ? "h-full rounded-full bg-primary" : "h-full rounded-full bg-white/35"}
              style={{ width: `${m.score}%` }}
            />
          </div>
          <span className="w-6 shrink-0 text-right font-mono text-xs text-[#ededed]">
            {m.score}
          </span>
        </div>
      ))}
    </div>
  );
}

function RenderVisual() {
  return (
    <div className="flex h-full items-center justify-center gap-2">
      {MOMENTS.map((m) => (
        <ClipFrame
          key={m.n}
          moment={m}
          width={200}
          className="h-[136px] w-auto rounded-lg"
          captionClassName="text-[11px]"
        />
      ))}
    </div>
  );
}

function ScheduleVisual() {
  const rows = [
    { p: "tiktok" as const, t: "Tue 18:00" },
    { p: "instagram" as const, t: "Wed 12:30" },
    { p: "shorts" as const, t: "Thu 17:00" },
  ];
  return (
    <div className="flex h-full flex-col justify-center gap-2">
      {rows.map((r) => (
        <div
          key={r.t}
          className="flex items-center justify-between rounded-lg bg-white/[0.04] px-3 py-2"
        >
          <span className="flex items-center gap-2 text-xs text-[#ededed]">
            <PlatformIcon name={r.p} className="h-3.5 w-3.5" />
            Scheduled
          </span>
          <span className="font-mono text-[11px] text-[#a1a1a6]">{r.t}</span>
        </div>
      ))}
    </div>
  );
}

const STEPS = [
  {
    step: "1",
    title: "Paste a link or upload",
    description:
      "A YouTube, Zoom or podcast URL, or an MP4 or MOV file. ClipForge fetches the full-length video for you.",
    Visual: PasteVisual,
  },
  {
    step: "2",
    title: "It finds the best moments",
    description:
      "A word-level transcript is scored moment by moment for hook strength, emotion and how well it stands on its own.",
    Visual: ScoreVisual,
  },
  {
    step: "3",
    title: "Clips render with captions",
    description:
      "Each moment is reframed to 9:16 with the speaker centered and animated word-by-word captions burned in.",
    Visual: RenderVisual,
  },
  {
    step: "4",
    title: "Schedule and publish",
    description:
      "Queue clips to TikTok, Instagram Reels, YouTube Shorts and Facebook Reels, and ClipForge posts them on time.",
    Visual: ScheduleVisual,
  },
];

// Where on the screen a step's text is read: the middle on a computer, and
// below the pinned picture on a phone.
const READ_AT: Record<"wide" | "narrow", ScrollRange> = {
  wide: ["start 0.5", "end 0.5"],
  narrow: ["start 0.72", "end 0.72"],
};

/**
 * The four steps beside a picture that stays in place and plays them out as
 * the page scrolls. With motion off, or on a very short screen, the same
 * steps are four plain cards, each with its own still.
 */
export function HowItWorks() {
  const list = useRef<HTMLOListElement>(null);
  const [layout, setLayout] = useState<keyof typeof READ_AT>("wide");
  const [active, setActive] = useState<number | null>(null);
  const play = useScrollPlay(list, READ_AT[layout]);

  useEffect(() => {
    const wide = window.matchMedia("(min-width: 1024px)");
    const sync = () => setLayout(wide.matches ? "wide" : "narrow");
    sync();
    wide.addEventListener("change", sync);
    return () => wide.removeEventListener("change", sync);
  }, []);

  useMotionValueEvent(play, "change", (v) =>
    setActive(Math.min(STEPS.length - 1, Math.floor(v * STEPS.length)))
  );

  return (
    <section id="how-it-works" className="scroll-mt-16 py-24 md:py-32">
      <div className="container">
        <SectionHeading
          center
          title="From a link to a scheduled post in four steps"
          description="No timeline editing and nothing to install. Paste a link and follow the clip through the pipeline."
        />

        <div className="mt-16 story:mt-8 story:lg:grid story:lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] story:lg:gap-16">
          <div className="hidden story:sticky story:top-16 story:z-10 story:-mx-6 story:block story:bg-background story:px-6 story:py-3 story:lg:order-2 story:lg:mx-0 story:lg:flex story:lg:h-[calc(100vh-4rem)] story:lg:items-center story:lg:bg-transparent story:lg:p-0">
            <div className="mx-auto w-full max-w-[52vh] lg:max-w-[min(100%,88vh)]">
              <ScrollStage play={play} />
            </div>
            {/* steps fade out under the picture on a phone */}
            <div className="pointer-events-none absolute inset-x-0 top-full h-8 bg-gradient-to-b from-background to-transparent lg:hidden" />
          </div>

          <ol
            ref={list}
            className="relative grid gap-4 sm:grid-cols-2 lg:grid-cols-4 story:block"
          >
            <div
              aria-hidden
              className="absolute inset-y-0 left-[15px] hidden w-0.5 bg-border [mask-image:linear-gradient(transparent,#000_8%,#000_92%,transparent)] story:block"
            >
              <motion.div className="h-full origin-top bg-primary" style={{ scaleY: play }} />
            </div>

            {STEPS.map(({ step, title, description, Visual }, i) => (
              <li
                key={step}
                className="relative flex h-full flex-col overflow-hidden rounded-3xl border bg-card story:h-auto story:min-h-[62vh] story:justify-center story:overflow-visible story:rounded-none story:border-0 story:bg-transparent story:lg:min-h-[78vh]"
              >
                <div className="h-[176px] bg-[#111113] p-5 story:hidden">
                  <Visual />
                </div>
                <div className="flex flex-1 flex-col p-6 story:flex-none story:flex-row story:gap-5 story:p-0 story:lg:gap-7">
                  <span
                    className={cn(
                      "flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-sm font-bold text-primary transition-colors duration-300 story:ring-8 story:ring-background",
                      active !== null && active >= i
                        ? "story:bg-primary story:text-primary-foreground"
                        : "story:bg-secondary story:text-muted-foreground"
                    )}
                  >
                    {step}
                  </span>
                  <div className="mt-4 story:mt-0">
                    <h3
                      className={cn(
                        "text-lg font-semibold transition-colors duration-300 story:text-xl story:lg:text-[32px] story:lg:font-bold story:lg:leading-[1.15] story:lg:tracking-[-0.02em]",
                        active !== null && active !== i && "story:text-muted-foreground"
                      )}
                    >
                      {title}
                    </h3>
                    <p className="mt-2 text-sm leading-6 text-muted-foreground story:text-[15px] story:lg:mt-4 story:lg:max-w-md story:lg:text-lg story:lg:leading-8">
                      {description}
                    </p>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
