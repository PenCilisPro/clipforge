"use client";

import { Mic } from "lucide-react";

import { FadeIn } from "@/components/landing/fade-in";
import { PlatformIcon, type Platform } from "@/components/landing/platform-icons";

/**
 * Honest "works with" strip: the source types the downloader actually
 * supports. No invented customer logos.
 */
const SOURCES: { name: string; icon?: Platform }[] = [
  { name: "YouTube", icon: "youtube" },
  { name: "Twitch", icon: "twitch" },
  { name: "Zoom", icon: "zoom" },
  { name: "Vimeo", icon: "vimeo" },
  { name: "Podcast hosts" },
];

export function TrustBar() {
  return (
    <section className="border-y bg-card/40 py-10">
      <div className="container">
        <FadeIn className="flex flex-col items-center gap-6 md:flex-row md:justify-between">
          <p className="text-sm font-medium text-muted-foreground">
            Paste a link from
          </p>
          <div className="flex flex-wrap items-center justify-center gap-x-10 gap-y-4">
            {SOURCES.map((source) => (
              <span
                key={source.name}
                className="flex select-none items-center gap-2.5 text-lg font-semibold text-foreground/70"
              >
                {source.icon ? (
                  <PlatformIcon name={source.icon} className="h-5 w-5" />
                ) : (
                  <Mic className="h-5 w-5" strokeWidth={2} />
                )}
                {source.name}
              </span>
            ))}
          </div>
        </FadeIn>
      </div>
    </section>
  );
}
