"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { FadeIn, SectionHeading } from "@/components/landing/fade-in";
import { API_URL } from "@/lib/api";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

const DEFAULT_FAQS = [
  {
    q: "What video formats and sources can I upload?",
    a: "Paste a YouTube link (or most social/webinar links) and ClipForge fetches the video for you, or upload files directly — MP4, MOV, WEBM and MKV up to 4K are supported on every plan.",
  },
  {
    q: "How does the AI decide which clips to create?",
    a: "Your video is transcribed with word-level timestamps, then a language model reads the full transcript and scores every candidate moment for hook strength, emotion, self-containment and shareability. Each suggested clip gets a virality score so you can review the reasoning.",
  },
  {
    q: "Can I customize the caption style and branding?",
    a: "Yes. Choose from preset styles (Classic, Karaoke, Bold Pop) with configurable font, color, position and animation. Pro and Business plans can add a logo watermark to every clip.",
  },
  {
    q: "Which platforms can I schedule posts to?",
    a: "TikTok, Instagram Reels, YouTube Shorts and Facebook Reels. Pick a platform, set a date and time, and ClipForge publishes the clip with its captions and hashtags.",
  },
  {
    q: "Do I need to connect my social media accounts?",
    a: "Only if you want auto-scheduling and publishing. Downloading clips and using the editor doesn't require any account connections, and you can revoke access at any time.",
  },
  {
    q: "Is there a free plan?",
    a: "Yes. The Free plan includes 60 upload minutes per month, up to 3 clips per video and all core features with a small ClipForge watermark. No credit card required.",
  },
  {
    q: "How long does it take to process a video?",
    a: "Processing is fully asynchronous. A 30-minute video typically finishes in 5–15 minutes: download and transcription run first, then AI analysis, then cloud rendering of each clip. You can close the tab — the dashboard shows live progress and notifies you when clips are ready.",
  },
  {
    q: "Can I cancel or change my plan anytime?",
    a: "Yes. Plan changes and upgrades are handled by our team. Request one from your Billing page and we'll apply it to your account, or cancel by emailing support@clipforge.app. Unused credits stay available until the end of your billing period.",
  },
];

const BRANDING_FAQ_URL = API_URL + "/api/branding";

export function Faq() {
  const [faqs, setFaqs] = useState(DEFAULT_FAQS);

  // Admin-managed FAQs (edited on the admin page) override the defaults.
  useEffect(() => {
    fetch(BRANDING_FAQ_URL)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data?.faq) && data.faq.length > 0) setFaqs(data.faq);
      })
      .catch(() => {});
  }, []);

  return (
    <section id="faq" className="scroll-mt-16 border-t py-24 md:py-32">
      <div className="container grid gap-12 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16">
        <div>
          <SectionHeading
            eyebrow="FAQ"
            title="Questions, answered"
            description="About uploads, captions, scheduling and billing."
          />
          <FadeIn className="mt-6 text-sm text-muted-foreground">
            Something else?{" "}
            <Link
              href="mailto:support@clipforge.app"
              className="text-foreground underline decoration-foreground/30 underline-offset-4 transition-colors hover:decoration-foreground"
            >
              Email us
            </Link>
            . We reply within one business day.
          </FadeIn>
        </div>

        <FadeIn delay={0.05}>
          <Accordion type="single" collapsible className="border-t">
            {faqs.map((faq, i) => (
              <AccordionItem key={i} value={`item-${i}`}>
                <AccordionTrigger className="py-5 text-left text-[15px] font-medium hover:no-underline">
                  {faq.q}
                </AccordionTrigger>
                <AccordionContent className="pr-8 leading-6 text-muted-foreground">
                  {faq.a}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </FadeIn>
      </div>
    </section>
  );
}
