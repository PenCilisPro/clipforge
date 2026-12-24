"use client";

import { EditBay } from "@/components/landing/edit-bay";
import { LinkField, useLinkIntake } from "@/components/landing/link-intake";
import { PlatformIcon, type Platform } from "@/components/landing/platform-icons";

// Plain CSS, so the headline and link field show before any script has loaded.
const ENTER = "motion-safe:animate-fade-up";
const after = (ms: number) => ({ animationDelay: `${ms}ms` });

const PLATFORMS: Platform[] = ["tiktok", "shorts", "instagram", "facebook"];

export function Hero() {
  const intake = useLinkIntake();

  return (
    <section className="relative overflow-hidden pb-24 pt-20 md:pb-32 md:pt-28">
      {/* warm light from above, in the brand orange */}
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-[-260px] -z-10 h-[640px] w-[1100px] -translate-x-1/2 rounded-full bg-primary/[0.14] blur-[120px]"
      />
      <div className="container">
        <div className="mx-auto flex max-w-5xl flex-col items-center text-center">
          <h1
            className={`${ENTER} text-[44px] font-bold leading-[1.02] tracking-[-0.035em] sm:text-[64px] lg:text-[80px]`}
          >
            Long videos in.
            <br />
            <span className="text-primary">Ready-to-post clips out.</span>
          </h1>

          <p
            style={after(50)}
            className={`${ENTER} mt-6 max-w-2xl text-lg leading-8 text-muted-foreground md:text-xl`}
          >
            Paste a podcast, webinar or YouTube link. ClipForge picks the best
            moments, reframes them to 9:16, adds word-by-word captions and
            schedules them for you.
          </p>

          <div
            id="hero-intake"
            style={after(100)}
            className={`${ENTER} mt-10 w-full max-w-2xl rounded-full shadow-[0_16px_48px_-16px_rgba(0,0,0,0.5)]`}
          >
            <LinkField id="hero-url" intake={intake} />
          </div>

          <div
            style={after(150)}
            className={`${ENTER} mt-5 flex flex-wrap items-center justify-center gap-x-6 gap-y-3 text-sm text-muted-foreground`}
          >
            <span className="flex items-center gap-3">
              Posts to
              {PLATFORMS.map((p) => (
                <PlatformIcon key={p} name={p} className="h-4 w-4 text-foreground/70" />
              ))}
            </span>
          </div>
        </div>

        <div
          style={after(200)}
          className={`${ENTER} mx-auto mt-16 max-w-[1200px] md:mt-20`}
        >
          <EditBay />
        </div>
      </div>
    </section>
  );
}
