/* eslint-disable @next/next/no-img-element */
"use client";

import { Cloud, Palette } from "lucide-react";

import { FadeIn, SectionHeading } from "@/components/landing/fade-in";
import { ClipFrame, MOMENTS, tc } from "@/components/landing/edit-bay";
import { PlatformIcon, type Platform } from "@/components/landing/platform-icons";
import { stock } from "@/lib/stock";
import { cn } from "@/lib/utils";

function MediaCard({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <FadeIn className={cn("h-full", className)}>
      <div className="flex h-full flex-col overflow-hidden rounded-3xl border bg-card">
        <div className="p-6 md:p-8">
          <h3 className="text-xl font-semibold">{title}</h3>
          <p className="mt-2 max-w-md text-[15px] leading-6 text-muted-foreground">
            {description}
          </p>
        </div>
        <div className="relative mt-auto min-h-[320px] flex-1 overflow-hidden bg-[#111113]">
          {children}
        </div>
      </div>
    </FadeIn>
  );
}

/** Ranked moments, best first. */
function MomentsMedia() {
  return (
    <div className="absolute inset-0 flex flex-col justify-center gap-2 p-6 md:p-8">
      {MOMENTS.map((m, i) => (
        <div
          key={m.n}
          className={cn(
            "flex items-center gap-3 rounded-xl border border-white/[0.06] p-2 pr-4 sm:gap-4",
            i === 0 ? "bg-white/[0.06]" : "bg-white/[0.02]"
          )}
        >
          <img
            src={stock(m.image, 160, 96, m.crop)}
            alt=""
            loading="lazy"
            className="h-12 w-20 shrink-0 rounded-lg object-cover"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm text-[#ededed]">{m.title}</p>
            <p className="font-mono text-[11px] tabular-nums text-[#85858b]">
              {tc(m.start)} → {tc(m.end)}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:w-24">
            <div className="hidden h-1 flex-1 overflow-hidden rounded-full bg-white/10 sm:block">
              <div
                className={cn("h-full rounded-full", i === 0 ? "bg-primary" : "bg-white/40")}
                style={{ width: `${m.score}%` }}
              />
            </div>
            <span className="font-mono text-xs tabular-nums text-[#ededed]">
              {m.score}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

/** One clip close up, with the caption presets beside it. */
function CaptionsMedia() {
  const presets = ["Classic", "Karaoke", "Bold Pop"];
  return (
    <div className="absolute inset-0 flex items-center justify-center gap-6 p-6">
      <ClipFrame
        moment={{ ...MOMENTS[1], image: "headphones", crop: undefined }}
        className="h-[240px] w-auto shadow-[0_24px_48px_-16px_rgba(0,0,0,0.6)]"
        captionClassName="text-[20px]"
      />
      <div className="flex flex-col gap-2">
        {presets.map((p, i) => (
          <span
            key={p}
            className={cn(
              "rounded-lg border px-3 py-2 text-xs",
              i === 1
                ? "border-white/20 bg-white/10 text-[#ededed]"
                : "border-white/[0.06] text-[#a1a1a6]"
            )}
          >
            {p}
          </span>
        ))}
      </div>
    </div>
  );
}

/** A wide frame with the vertical crop box over the speaker. */
function ReframeMedia() {
  return (
    <div className="absolute inset-0 flex items-center justify-center p-6 md:p-8">
      <div className="relative aspect-video w-full max-w-[480px] overflow-hidden rounded-xl">
        <img
          src={stock("studioGuest", 960, 540, "crop=entropy")}
          alt="A podcast guest speaking into a microphone"
          loading="lazy"
          className="absolute inset-0 h-full w-full object-cover"
        />
        {/* dim everything outside the 9:16 window */}
        <div className="absolute inset-y-0 left-0 w-[30%] bg-black/65" />
        <div className="absolute inset-y-0 right-0 w-[38.4%] bg-black/65" />
        <div className="absolute inset-y-0 left-[30%] w-[31.6%] rounded-sm border-2 border-primary" />
        <span className="absolute bottom-2 left-[30%] ml-2 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[10px] text-white">
          1080×1920
        </span>
      </div>
    </div>
  );
}

const WEEK: { day: string; posts: { m: number; p: Platform; t: string }[] }[] = [
  { day: "Mon", posts: [] },
  { day: "Tue", posts: [{ m: 0, p: "tiktok", t: "18:00" }] },
  { day: "Wed", posts: [{ m: 1, p: "instagram", t: "12:30" }] },
  { day: "Thu", posts: [{ m: 2, p: "shorts", t: "17:00" }] },
  { day: "Fri", posts: [{ m: 0, p: "facebook", t: "09:00" }] },
];

/** A week of scheduled clips. */
function ScheduleMedia() {
  return (
    <div className="absolute inset-0 grid grid-cols-5 gap-2 p-6 md:p-8">
      {WEEK.map((d) => (
        <div
          key={d.day}
          className="flex flex-col rounded-xl border border-white/[0.06] bg-white/[0.02] p-2"
        >
          <span className="font-mono text-[11px] text-[#85858b]">{d.day}</span>
          {d.posts.map((post) => {
            const m = MOMENTS[post.m];
            return (
              <div key={post.t} className="mt-2">
                <img
                  src={stock(m.image, 120, 213, m.crop)}
                  alt=""
                  loading="lazy"
                  className="aspect-[9/16] w-full rounded-md object-cover"
                />
                <div className="mt-1.5 flex items-center justify-between">
                  <PlatformIcon name={post.p} className="h-3 w-3 text-[#ededed]" />
                  <span className="font-mono text-[10px] text-[#a1a1a6]">{post.t}</span>
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

const SMALL = [
  {
    icon: Palette,
    title: "Your brand on every clip",
    description:
      "Set the caption font, color, position and animation once, and add your logo as a watermark.",
  },
  {
    icon: Cloud,
    title: "Rendered in the cloud",
    description:
      "Clips render on our servers. Nothing to install, and your laptop stays free while you wait.",
  },
];

export function FeaturesGrid() {
  return (
    <section id="features" className="scroll-mt-16 border-t py-24 md:py-32">
      <div className="container">
        <SectionHeading
          center
          eyebrow="Features"
          title="Everything between the upload and the post"
          description="One pipeline from raw footage to scheduled posts, built for podcasters, streamers and content teams."
        />

        <div className="mt-16 grid gap-4 lg:grid-cols-2">
          <MediaCard
            title="Finds the moments worth posting"
            description="The full transcript is read end to end and every candidate moment gets a score, so you review the best ones first."
          >
            <MomentsMedia />
          </MediaCard>
          <MediaCard
            title="Captions people can read on mute"
            description="Each word lights up as it is spoken. Pick a preset or style your own."
          >
            <CaptionsMedia />
          </MediaCard>
          <MediaCard
            title="Reframed to 9:16"
            description="Every clip is cropped to vertical at 1080×1920, keeping the speaker in frame."
          >
            <ReframeMedia />
          </MediaCard>
          <MediaCard
            title="Scheduled across platforms"
            description="Plan a week of posts in one sitting. Each clip publishes to TikTok, Reels, Shorts or Facebook at the time you set."
          >
            <ScheduleMedia />
          </MediaCard>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {SMALL.map((f) => (
            <FadeIn key={f.title}>
              <div className="flex h-full gap-4 rounded-3xl border bg-card p-6 md:p-8">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary"><f.icon className="h-5 w-5" strokeWidth={2} /></span>
                <div>
                  <h3 className="text-lg font-semibold">{f.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">
                    {f.description}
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

