"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { Link2, Upload } from "lucide-react";

import { EditBay } from "@/components/landing/edit-bay";
import { PlatformIcon, type Platform } from "@/components/landing/platform-icons";
import { createClient } from "@/lib/supabase/client";

const EASE = [0.22, 1, 0.36, 1] as const;
const PLATFORMS: Platform[] = ["tiktok", "shorts", "instagram", "facebook"];

/** Read by the New Project page to prefill the link after sign-in. */
export const PENDING_URL_KEY = "cf_pending_url";

export function Hero() {
  const reduce = useReducedMotion();
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    createClient()
      .auth.getUser()
      .then(({ data: { user } }) => setSignedIn(Boolean(user)))
      .catch(() => {});
  }, []);

  const enter = (delay: number) =>
    reduce
      ? {}
      : {
          initial: { opacity: 0, y: 8 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.5, delay, ease: EASE },
        };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const value = url.trim();
    if (value) {
      try {
        sessionStorage.setItem(PENDING_URL_KEY, value);
      } catch {
        // storage unavailable, the user can paste again
      }
    }
    router.push(signedIn ? "/dashboard/new" : "/signup");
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
            <span className="text-primary">Ready-to-post clips out.</span>
          </motion.h1>

          <motion.p
            {...enter(0.05)}
            className="mt-6 max-w-2xl text-lg leading-8 text-muted-foreground md:text-xl"
          >
            Paste a podcast, webinar or YouTube link. ClipForge picks the best
            moments, reframes them to 9:16, adds word-by-word captions and
            schedules them for you.
          </motion.p>

          <motion.form
            {...enter(0.1)}
            onSubmit={onSubmit}
            className="mt-10 flex w-full max-w-2xl items-center gap-2 rounded-full border bg-card p-2 pl-6 shadow-[0_16px_48px_-16px_rgba(0,0,0,0.5)] transition-colors focus-within:border-primary/60"
          >
            <Link2 className="h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
            <label htmlFor="hero-url" className="sr-only">
              Video link
            </label>
            <input
              id="hero-url"
              type="url"
              inputMode="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="Paste a YouTube link"
              className="h-12 min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground"
            />
            <button
              type="submit"
              className="h-12 shrink-0 rounded-full bg-primary px-6 text-[15px] font-semibold text-primary-foreground transition-[background-color,transform] duration-150 hover:bg-primary-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-[0.98]"
            >
              Get free clips
            </button>
          </motion.form>

          <motion.div
            {...enter(0.15)}
            className="mt-5 flex flex-wrap items-center justify-center gap-x-6 gap-y-3 text-sm text-muted-foreground"
          >
            <button
              type="button"
              onClick={() => router.push(signedIn ? "/dashboard/new" : "/signup")}
              className="inline-flex items-center gap-2 transition-colors hover:text-foreground"
            >
              <Upload className="h-4 w-4" strokeWidth={1.75} />
              Or upload a file
            </button>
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
          <EditBay />
        </motion.div>
      </div>
    </section>
  );
}
