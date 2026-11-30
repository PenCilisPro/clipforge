"use client";

import { FadeIn, SectionHeading } from "@/components/landing/fade-in";

const STEPS = [
  {
    step: "01",
    title: "Paste a link or upload",
    description:
      "A YouTube, Zoom or podcast URL, or an MP4 or MOV file. ClipForge fetches the full-length video for you.",
  },
  {
    step: "02",
    title: "It finds the best moments",
    description:
      "A word-level transcript is scored moment by moment for hook strength, emotion and how well it stands on its own.",
  },
  {
    step: "03",
    title: "Clips render with captions",
    description:
      "Each moment is reframed to 9:16 with the speaker centered and animated word-by-word captions burned in.",
  },
  {
    step: "04",
    title: "Schedule and publish",
    description:
      "Queue clips to TikTok, Instagram Reels, YouTube Shorts and Facebook Reels, and ClipForge posts them on time.",
  },
];

export function HowItWorks() {
  return (
    <section id="how-it-works" className="scroll-mt-16 border-t py-24 md:py-32">
      <div className="container">
        <SectionHeading
          title="From a link to a scheduled post in four steps"
          description="No timeline editing and nothing to install. Paste a link and follow the clip through the pipeline."
        />

        <div className="mt-16 grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((step, i) => (
            <FadeIn key={step.step} delay={i * 0.05}>
              <div className="border-t border-foreground/15 pt-6">
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  {step.step}
                </span>
                <h3 className="mt-4 text-base font-medium">{step.title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  {step.description}
                </p>
              </div>
            </FadeIn>
          ))}
        </div>
      </div>
    </section>
  );
}
