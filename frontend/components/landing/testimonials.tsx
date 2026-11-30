/* eslint-disable @next/next/no-img-element */
"use client";

import { Briefcase, GraduationCap, Mic, Radio } from "lucide-react";

import { FadeIn, SectionHeading } from "@/components/landing/fade-in";
import { stock, type StockKey } from "@/lib/stock";

/**
 * Honest "Built for" section: real use cases the product handles, no
 * invented quotes or subscriber counts.
 */
const USE_CASES: {
  icon: typeof Mic;
  title: string;
  description: string;
  image: StockKey;
  alt: string;
}[] = [
  {
    icon: Mic,
    title: "Podcasters",
    description:
      "Drop in your latest episode. ClipForge finds the hooks, cuts the clips and burns in captions while you record the next one.",
    image: "laugh",
    alt: "A podcast host laughing into a studio microphone",
  },
  {
    icon: Radio,
    title: "Streamers",
    description:
      "Turn long streams and gaming sessions into vertical highlights for TikTok, Reels and Shorts, without scrubbing a timeline.",
    image: "streamer",
    alt: "A streamer in a gaming chair in front of a lit-up setup",
  },
  {
    icon: GraduationCap,
    title: "Educators",
    description:
      "One webinar becomes a month of short lessons, each opening on its key point with captions, ready to schedule or download.",
    image: "educator",
    alt: "A teacher recording a lesson at a laptop",
  },
  {
    icon: Briefcase,
    title: "Agencies and teams",
    description:
      "Batch-process client recordings, keep caption styling on-brand and publish to every channel from one dashboard.",
    image: "editing",
    alt: "Video editing software open on a monitor",
  },
];

export function Testimonials() {
  return (
    <section className="border-t py-24 md:py-32">
      <div className="container">
        <SectionHeading
          eyebrow="Who it's for"
          title="Built for people who ship content every week"
          description="If you record long videos and need short ones, the pipeline is already wired for your workflow."
        />

        <div className="mt-16 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {USE_CASES.map((useCase, i) => (
            <FadeIn key={useCase.title} delay={i * 0.05} className="h-full">
              <div className="group flex h-full flex-col overflow-hidden rounded-3xl border bg-card">
                <div className="relative aspect-[4/3] overflow-hidden bg-[#1a1a1c]">
                  <img
                    src={stock(useCase.image, 640, 480)}
                    alt={useCase.alt}
                    loading="lazy"
                    className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                  />
                  <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/50 to-transparent" />
                  <span className="absolute bottom-4 left-4 flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                    <useCase.icon className="h-5 w-5" strokeWidth={2} />
                  </span>
                </div>
                <div className="flex flex-1 flex-col p-6">
                  <h3 className="text-lg font-semibold">{useCase.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">
                    {useCase.description}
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
