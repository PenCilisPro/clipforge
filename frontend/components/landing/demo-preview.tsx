/* eslint-disable @next/next/no-img-element */
"use client";

import { useState } from "react";
import { ArrowRight, Check, Minus } from "lucide-react";

import { FadeIn, SectionHeading } from "@/components/landing/fade-in";
import { ClipFrame, MOMENTS, tc } from "@/components/landing/edit-bay";
import { PlatformIcon } from "@/components/landing/platform-icons";
import { stock } from "@/lib/stock";
import { cn } from "@/lib/utils";

/** Length of the example source recording (1:02:47). */
const SOURCE_SECONDS = 3767;

/**
 * Optional real renders, keyed by moment number. Drop clips you own the rights
 * to into frontend/public/demo/ and list them here, e.g. { 1: "/demo/clip-1.mp4" };
 * until then the frame shows the illustrated still.
 */
const DEMO_VIDEOS: Partial<Record<number, string>> = {};

const BEFORE = [
  "The best minute is buried in an hour of footage",
  "Landscape, the wrong shape for TikTok and Reels",
  "No captions for people watching on mute",
];

const AFTER = [
  "Opens on the hook, with word-by-word captions",
  "9:16 at 1080×1920, speaker centered",
  "Scheduled to TikTok, Reels and Shorts",
];

export function DemoPreview() {
  const [active, setActive] = useState(0);
  const moment = MOMENTS[active];
  const video = DEMO_VIDEOS[moment.n];

  return (
    <section id="demo" className="scroll-mt-16 border-t py-24 md:py-32">
      <div className="container">
        <SectionHeading
          center
          title="The same minute, before and after"
          description="Raw landscape footage on the left. Pick a moment to see the vertical clip cut from it. Example project, illustrative scores."
        />

        <FadeIn delay={0.05} className="mt-16">
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[1.5fr_auto_1fr]">
            {/* Before */}
            <div className="flex min-w-0 flex-col rounded-3xl border bg-card p-4 md:p-6">
              <div className="flex items-baseline justify-between px-1">
                <span className="text-sm font-medium">Before</span>
                <span className="font-mono text-xs text-muted-foreground">
                  16:9 · 1:02:47
                </span>
              </div>
              <div className="relative mt-4 aspect-video overflow-hidden rounded-2xl bg-[#1a1a1c]">
                <img
                  src={stock("studioWide", 1200, 675, "crop=entropy")}
                  alt="The original landscape recording of the podcast"
                  loading="lazy"
                  className="absolute inset-0 h-full w-full object-cover"
                />
                <div className="absolute inset-x-4 bottom-4 h-1 rounded-full bg-white/25">
                  {MOMENTS.map((m, i) => (
                    <button
                      key={m.n}
                      type="button"
                      onClick={() => setActive(i)}
                      aria-label={`Jump to moment ${m.n}: ${m.title}`}
                      className={cn(
                        "absolute top-1/2 h-3 -translate-y-1/2 rounded-full transition-colors",
                        i === active ? "bg-primary" : "bg-white/80 hover:bg-white"
                      )}
                      style={{
                        left: `${(m.start / SOURCE_SECONDS) * 100}%`,
                        width: `max(6px, ${((m.end - m.start) / SOURCE_SECONDS) * 100}%)`,
                      }}
                    />
                  ))}
                </div>
              </div>
              <ul className="mt-6 space-y-3 px-1 text-sm text-muted-foreground">
                {BEFORE.map((item) => (
                  <li key={item} className="flex items-start gap-3">
                    <Minus className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
                    {item}
                  </li>
                ))}
              </ul>
            </div>

            <div className="hidden items-center self-center lg:flex">
              <span className="flex h-10 w-10 items-center justify-center rounded-full border bg-card text-muted-foreground">
                <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
              </span>
            </div>

            {/* After */}
            <div className="flex min-w-0 flex-col rounded-3xl border bg-card p-4 md:p-6">
              <div className="flex items-baseline justify-between px-1">
                <span className="text-sm font-medium">After</span>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  9:16 · {tc(moment.end - moment.start)}
                </span>
              </div>
              {video ? (
                <div className="relative mx-auto mt-4 aspect-[9/16] w-full max-w-[240px] overflow-hidden rounded-2xl bg-[#1a1a1c]">
                  <video
                    key={video}
                    src={video}
                    autoPlay
                    muted
                    loop
                    playsInline
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                </div>
              ) : (
                <ClipFrame
                  key={moment.n}
                  moment={moment}
                  width={480}
                  className="mx-auto mt-4 w-full max-w-[240px] animate-in fade-in rounded-2xl duration-300"
                  captionClassName="text-[28px]"
                />
              )}

              <div role="tablist" aria-label="Clips from this video" className="mt-5 space-y-1.5">
                {MOMENTS.map((m, i) => (
                  <button
                    key={m.n}
                    type="button"
                    role="tab"
                    aria-selected={i === active}
                    onClick={() => setActive(i)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left text-sm transition-colors",
                      i === active
                        ? "border-primary/50 bg-primary/[0.06]"
                        : "border-transparent hover:bg-muted"
                    )}
                  >
                    <span className="font-mono text-xs tabular-nums text-muted-foreground">
                      {tc(m.start)}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{m.title}</span>
                    <PlatformIcon name={m.platform} className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span className="w-7 shrink-0 text-right font-mono text-xs font-semibold tabular-nums text-primary">
                      {m.score}
                    </span>
                  </button>
                ))}
              </div>
              <ul className="mt-6 space-y-3 px-1 text-sm">
                {AFTER.map((item) => (
                  <li key={item} className="flex items-start gap-3">
                    <Check
                      className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                      strokeWidth={1.75}
                    />
                    <span className="text-foreground/85">{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </FadeIn>
      </div>
    </section>
  );
}
