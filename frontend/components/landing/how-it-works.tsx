/* eslint-disable @next/next/no-img-element */
"use client";

import { Link2 } from "lucide-react";

import { FadeIn, SectionHeading } from "@/components/landing/fade-in";
import { ClipFrame, MOMENTS, tc } from "@/components/landing/edit-bay";
import { PlatformIcon } from "@/components/landing/platform-icons";
import { stock } from "@/lib/stock";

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
          captionClassName="text-[10px]"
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

export function HowItWorks() {
  return (
    <section id="how-it-works" className="scroll-mt-16 py-24 md:py-32">
      <div className="container">
        <SectionHeading
          center
          eyebrow="How it works"
          title="From a link to a scheduled post in four steps"
          description="No timeline editing and nothing to install. Paste a link and follow the clip through the pipeline."
        />

        <div className="mt-16 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(({ step, title, description, Visual }, i) => (
            <FadeIn key={step} delay={i * 0.05} className="h-full">
              <div className="flex h-full flex-col overflow-hidden rounded-3xl border bg-card">
                <div className="h-[176px] bg-[#111113] p-5">
                  <Visual />
                </div>
                <div className="flex flex-1 flex-col p-6">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/15 text-sm font-bold text-primary">
                    {step}
                  </span>
                  <h3 className="mt-4 text-lg font-semibold">{title}</h3>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">
                    {description}
                  </p>
                </div>
              </div>
            </FadeIn>
          ))}
        </div>
      </div>
    </section>
  );
}
