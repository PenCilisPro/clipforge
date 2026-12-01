/* eslint-disable @next/next/no-img-element */
"use client";

import { Briefcase, GraduationCap, Mic, Radio } from "lucide-react";

import { FadeIn, SectionHeading } from "@/components/landing/fade-in";
import { stock } from "@/lib/stock";

/**
 * Honest "Built for" section: real use cases the product handles, no
 * invented quotes or subscriber counts.
 */
const USE_CASES: {
  icon: typeof Mic;
  title: string;
  description: string;
}[] = [
  {
    icon: Mic,
    title: "Podcasters",
    description:
      "Drop in your latest episode. ClipForge finds the hooks, cuts the clips and burns in captions while you record the next one.",
  },
  {
    icon: Radio,
    title: "Streamers",
    description:
      "Turn long streams and gaming sessions into vertical highlights for TikTok, Reels and Shorts, without scrubbing a timeline.",
  },
  {
    icon: GraduationCap,
    title: "Educators",
    description:
      "One webinar becomes a month of short lessons, each opening on its key point with captions, ready to schedule or download.",
  },
  {
    icon: Briefcase,
    title: "Agencies and teams",
    description:
      "Batch-process client recordings, keep caption styling on-brand and publish to every channel from one dashboard.",
  },
];

export function Testimonials() {
  return (
    <section className="border-t py-24 md:py-32">
      <div className="container">
        <SectionHeading
          title="Built for clippers first"
          description="If your job is turning other people's long videos into shorts, every step of the pipeline is shaped around that. Everyone else with long videos gets the same tools."
        />

        <div className="mt-16 grid gap-10 lg:grid-cols-[1.25fr_1fr] lg:gap-14">
          <FadeIn>
            <figure className="overflow-hidden rounded-3xl border bg-card">
              <div className="relative aspect-[16/10] overflow-hidden bg-[#1a1a1c]">
                <img
                  src={stock("streamer", 1100, 690, "crop=entropy")}
                  alt="A streamer at a lit-up gaming setup"
                  loading="lazy"
                  className="absolute inset-0 h-full w-full object-cover"
                />
              </div>
              <figcaption className="p-7 md:p-8">
                <h3 className="text-2xl font-semibold tracking-tight">Clippers</h3>
                <p className="mt-3 max-w-[60ch] text-[15px] leading-7 text-muted-foreground">
                  Paste a stream or podcast you didn&apos;t record, get back every
                  moment worth posting, ranked by score. Review the top of the
                  list, fix a caption if you need to, queue the batch and move
                  on to the next link.
                </p>
                <ul className="mt-6 grid gap-2 text-sm sm:grid-cols-3">
                  {["Ranked by score", "Captions burned in", "Queued per platform"].map((t) => (
                    <li key={t} className="flex items-center gap-2 text-foreground/80">
                      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-primary" />
                      {t}
                    </li>
                  ))}
                </ul>
              </figcaption>
            </figure>
          </FadeIn>

          <div className="flex flex-col justify-center">
            <p className="text-sm text-muted-foreground">Also used for</p>
            <ul className="mt-4 divide-y border-y">
              {USE_CASES.map((useCase) => (
                  <li key={useCase.title} className="flex gap-4 py-5">
                    <useCase.icon
                      className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground"
                      strokeWidth={1.75}
                    />
                    <div>
                      <h3 className="font-semibold">{useCase.title}</h3>
                      <p className="mt-1 text-sm leading-6 text-muted-foreground">
                        {useCase.description}
                      </p>
                    </div>
                  </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
