"use client";

import { motion, useReducedMotion } from "framer-motion";

import { HeroDemo } from "@/components/landing/hero-demo";
import { LinkField, useLinkIntake } from "@/components/landing/link-intake";
import { PlatformIcon, type Platform } from "@/components/landing/platform-icons";

const EASE = [0.22, 1, 0.36, 1] as const;
const PLATFORMS: Platform[] = ["tiktok", "shorts", "instagram", "facebook"];

export function Hero() {
  const reduce = useReducedMotion();
  const intake = useLinkIntake();

  const enter = (delay: number) =>
    reduce
      ? {}
      : {
          initial: { opacity: 0, y: 8 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.5, delay, ease: EASE },
        };

  return (
    <section className="relative overflow-hidden pb-24 pt-20 md:pb-32 md:pt-28">
      {/* warm light from above, in the brand orange */}
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-[-260px] -z-10 h-[640px] w-[1100px] -translate-x-1/2 rounded-full bg-primary/[0.14] blur-[120px]"
      />
      <div className="container">
        <div className="mx-auto flex max-w-5xl flex-col items-center text-center">
          <motion.h1
            {...enter(0)}
            className="text-[44px] font-bold leading-[1.02] tracking-[-0.035em] sm:text-[64px] lg:text-[80px]"
          >
            Long videos in.
            <br />
            <span className="mt-2 inline-block rounded-full bg-primary/[0.14] px-[0.32em] pb-[0.06em] ring-1 ring-inset ring-primary/40">
              Postable clips
            </span>{" "}
            out.
          </motion.h1>

          <motion.p
            {...enter(0.05)}
            className="mt-6 max-w-2xl text-lg leading-8 text-muted-foreground md:text-xl"
          >
            Built for clippers. Paste a stream, podcast or YouTube link and get
            back a batch of scored 9:16 clips with word-by-word captions,
            ready to queue for TikTok, Reels and Shorts.
          </motion.p>

          <motion.div
            {...enter(0.1)}
            id="hero-intake"
            className="mt-10 w-full max-w-2xl rounded-full shadow-[0_16px_48px_-16px_rgba(0,0,0,0.5)]"
          >
            <LinkField id="hero-url" intake={intake} shortcut />
          </motion.div>

          <motion.div
            {...enter(0.15)}
            className="mt-5 flex flex-wrap items-center justify-center gap-x-6 gap-y-3 text-sm text-muted-foreground"
          >
            <span className="flex items-center gap-3">
              Posts to
              {PLATFORMS.map((p) => (
                <PlatformIcon key={p} name={p} className="h-4 w-4 text-foreground/70" />
              ))}
            </span>
          </motion.div>
        </div>

        <motion.div
          {...(reduce
            ? {}
            : {
                initial: { opacity: 0, y: 16 },
                animate: { opacity: 1, y: 0 },
                transition: { duration: 0.7, delay: 0.2, ease: EASE },
              })}
          className="mx-auto mt-16 max-w-[1200px] md:mt-20"
        >
          <HeroDemo />
        </motion.div>
      </div>
    </section>
  );
}
