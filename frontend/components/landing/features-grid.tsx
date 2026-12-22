/* eslint-disable @next/next/no-img-element */
"use client";

import { useRef, useState } from "react";
import { motion, useMotionValueEvent, useTransform, type MotionValue } from "framer-motion";
import { Cloud, Palette } from "lucide-react";

import { FadeIn, SectionHeading } from "@/components/landing/fade-in";
import { ClipFrame, MOMENTS, tc } from "@/components/landing/edit-bay";
import { PlatformIcon, type Platform } from "@/components/landing/platform-icons";
import { useScrollPlay } from "@/components/landing/use-scroll-play";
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

/** A moment's score, counting up as its bar fills. */
function Score({
  play,
  score,
  order,
}: {
  play: MotionValue<number>;
  score: number;
  order: number;
}) {
  const fill = useTransform(play, [0.35 + order * 0.15, 0.7 + order * 0.15], [0, 1]);
  const count = useTransform(fill, (v) => Math.round(v * score));
  return (
    <div className="flex shrink-0 items-center gap-2 sm:w-24">
      <div className="hidden h-1 flex-1 overflow-hidden rounded-full bg-white/10 sm:block">
        <div style={{ width: `${score}%` }} className="h-full">
          <motion.div
            className={cn(
              "h-full origin-left rounded-full",
              order === 0 ? "bg-primary" : "bg-white/40"
            )}
            style={{ scaleX: fill }}
          />
        </div>
      </div>
      <motion.span className="w-4 text-right font-mono text-xs tabular-nums text-[#ededed]">
        {count}
      </motion.span>
    </div>
  );
}

/** Ranked moments, best first, scored as the card scrolls in. */
function MomentsMedia() {
  const ref = useRef<HTMLDivElement>(null);
  const play = useScrollPlay(ref, ["start 1", "end 0.8"]);
  return (
    <div ref={ref} className="absolute inset-0 flex flex-col justify-center divide-y divide-white/[0.06] p-6 md:p-8">
      {MOMENTS.map((m, i) => (
        <div
          key={m.n}
          className={cn(
            "flex items-center gap-3 rounded-lg px-2 py-3 sm:gap-4",
            i === 0 && "bg-white/[0.05]"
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
          <Score play={play} score={m.score} order={i} />
        </div>
      ))}
    </div>
  );
}

/** One clip close up, its words lit in turn, with the presets beside it. */
function CaptionsMedia() {
  const presets = ["Classic", "Karaoke", "Bold Pop"];
  const ref = useRef<HTMLDivElement>(null);
  const play = useScrollPlay(ref, ["end 1", "start 0.15"]);
  const words = MOMENTS[1].words.length;
  const [spoken, setSpoken] = useState(MOMENTS[1].spoken);
  useMotionValueEvent(play, "change", (v) =>
    setSpoken(Math.min(words - 1, Math.floor(v * words)))
  );
  return (
    <div ref={ref} className="absolute inset-0 flex items-center justify-center gap-6 p-6">
      <ClipFrame
        moment={{ ...MOMENTS[1], image: "headphones", crop: undefined, spoken }}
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

/** A wide frame whose vertical crop box moves onto the speaker. */
function ReframeMedia() {
  const ref = useRef<HTMLDivElement>(null);
  const play = useScrollPlay(ref, ["start 0.9", "end 0.85"]);
  const x = useTransform(play, [0.2, 0.9], ["-82%", "0%"]);
  return (
    <div ref={ref} className="absolute inset-0 flex items-center justify-center p-6 md:p-8">
      <div className="relative aspect-video w-full max-w-[480px] overflow-hidden rounded-xl">
        <img
          src={stock("studioGuest", 960, 540, "crop=entropy")}
          alt="A podcast guest speaking into a microphone"
          loading="lazy"
          className="absolute inset-0 h-full w-full object-cover"
        />
        {/* the shadow dims everything outside the 9:16 window */}
        <motion.div
          style={{ x }}
          className="absolute inset-y-0 left-[30%] w-[31.6%] rounded-sm border-2 border-primary shadow-[0_0_0_2000px_rgba(0,0,0,0.65)]"
        >
          <span className="absolute bottom-1.5 left-1.5 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[11px] text-white">
            1080×1920
          </span>
        </motion.div>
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

/** One post, dropping into its day in turn. */
function Post({
  play,
  order,
  children,
}: {
  play: MotionValue<number>;
  order: number;
  children: React.ReactNode;
}) {
  const range = [0.1 + order * 0.15, 0.4 + order * 0.15];
  const opacity = useTransform(play, range, [0, 1]);
  const y = useTransform(play, range, [-24, 0]);
  return (
    <motion.div className="mt-2" style={{ opacity, y }}>
      {children}
    </motion.div>
  );
}

/** A week that fills up with scheduled clips. */
function ScheduleMedia() {
  const ref = useRef<HTMLDivElement>(null);
  const play = useScrollPlay(ref, ["start 0.9", "end 0.85"]);
  return (
    <div ref={ref} className="absolute inset-0 grid grid-cols-5 gap-2 p-6 md:p-8">
      {WEEK.map((d, day) => (
        <div
          key={d.day}
          className="flex flex-col rounded-xl border border-white/[0.06] bg-white/[0.02] p-2"
        >
          <span className="font-mono text-[11px] text-[#85858b]">{d.day}</span>
          {d.posts.map((post) => {
            const m = MOMENTS[post.m];
            return (
              <Post key={post.t} play={play} order={day}>
                <img
                  src={stock(m.image, 120, 213, m.crop)}
                  alt=""
                  loading="lazy"
                  className="aspect-[9/16] w-full rounded-md object-cover"
                />
                <div className="mt-1.5 flex items-center justify-between">
                  <PlatformIcon name={post.p} className="h-3 w-3 text-[#ededed]" />
                  <span className="font-mono text-[11px] text-[#a1a1a6]">{post.t}</span>
                </div>
              </Post>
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

        <FadeIn className="mt-10 grid gap-8 md:grid-cols-2 md:gap-0 md:divide-x">
          {SMALL.map((f, i) => (
            <div key={f.title} className={cn("flex gap-4", i === 0 ? "md:pr-10" : "md:pl-10")}>
              <f.icon className="mt-0.5 h-5 w-5 shrink-0 text-primary" strokeWidth={2} />
              <div>
                <h3 className="text-lg font-semibold">{f.title}</h3>
                <p className="mt-2 max-w-md text-[15px] leading-6 text-muted-foreground">
                  {f.description}
                </p>
              </div>
            </div>
          ))}
        </FadeIn>
      </div>
    </section>
  );
}

