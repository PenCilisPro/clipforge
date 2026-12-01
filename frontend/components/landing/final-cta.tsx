"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { FadeIn } from "@/components/landing/fade-in";
import { ClipFrame, MOMENTS } from "@/components/landing/edit-bay";

export function FinalCta() {
  return (
    <section id="final-cta" className="py-24 md:py-32">
      <div className="container">
        <FadeIn>
          <div className="relative overflow-hidden rounded-[32px] bg-primary px-8 py-14 text-[#160b05] md:px-16 md:py-20">
            {/* a slight tone shift inside the orange, for depth */}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_120%_at_100%_0%,rgba(255,255,255,0.18),transparent_55%)]"
            />
            <div className="relative grid items-center gap-12 lg:grid-cols-[1.1fr_1fr]">
              <div>
                <h2 className="max-w-xl text-[36px] font-bold leading-[1.05] tracking-[-0.03em] md:text-[56px]">
                  Your next clip is already in your last episode
                </h2>
                <p className="mt-5 max-w-md text-lg leading-8 text-[#160b05]/80">
                  Paste a link and get captioned vertical clips back, ready to
                  post.
                </p>
                <div className="mt-8 flex flex-wrap items-center gap-4">
                  <Link
                    href="/signup"
                    className="inline-flex h-12 items-center gap-2 rounded-full bg-[#160b05] px-6 text-[15px] font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-[#160b05]/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#160b05] focus-visible:ring-offset-2 focus-visible:ring-offset-primary active:scale-[0.98]"
                  >
                    Start free
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                  <span className="text-sm text-[#160b05]/75">
                    60 free minutes every month · no credit card
                  </span>
                </div>
              </div>

              <div className="relative hidden h-[340px] lg:block">
                {MOMENTS.map((m, i) => (
                  <ClipFrame
                    key={m.n}
                    moment={m}
                    width={300}
                    className="absolute top-1/2 h-[300px] w-auto rounded-2xl border-4 border-white/20 shadow-[0_24px_48px_-12px_rgba(0,0,0,0.45)]"
                    captionClassName="text-[18px]"
                    style={{
                      left: `${8 + i * 26}%`,
                      transform: `translateY(-50%) rotate(${(i - 1) * 6}deg)`,
                      zIndex: i === 1 ? 2 : 1,
                    }}
                  />
                ))}
              </div>
            </div>
          </div>
        </FadeIn>
      </div>
    </section>
  );
}
