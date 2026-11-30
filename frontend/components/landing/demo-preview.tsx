/* eslint-disable @next/next/no-img-element */
"use client";

import { ArrowRight, Check, Minus } from "lucide-react";

import { FadeIn, SectionHeading } from "@/components/landing/fade-in";
import { ClipFrame, MOMENTS } from "@/components/landing/edit-bay";
import { stock } from "@/lib/stock";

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
  return (
    <section id="demo" className="scroll-mt-16 border-t py-24 md:py-32">
      <div className="container">
        <SectionHeading
          center
          eyebrow="Before and after"
          title="The same minute, before and after"
          description="Raw landscape footage on the left. The vertical clip ClipForge cut from it on the right."
        />

        <FadeIn delay={0.05} className="mt-16">
          <div className="grid items-stretch gap-4 lg:grid-cols-[1.5fr_auto_1fr]">
            {/* Before */}
            <div className="flex flex-col rounded-3xl border bg-card p-4 md:p-6">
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
                  <div className="h-full w-[23%] rounded-full bg-white/80" />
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

            <div className="hidden items-center lg:flex">
              <span className="flex h-10 w-10 items-center justify-center rounded-full border bg-card text-muted-foreground">
                <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
              </span>
            </div>

            {/* After */}
            <div className="flex flex-col rounded-3xl border bg-card p-4 md:p-6">
              <div className="flex items-baseline justify-between px-1">
                <span className="text-sm font-medium">After</span>
                <span className="font-mono text-xs text-muted-foreground">
                  9:16 · 00:34
                </span>
              </div>
              <ClipFrame
                moment={MOMENTS[0]}
                width={480}
                className="mx-auto mt-4 w-full max-w-[240px] rounded-2xl"
                captionClassName="text-[28px]"
              />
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
