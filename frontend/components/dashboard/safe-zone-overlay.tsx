"use client";

/**
 * Platform safe-zone preview, CapCut style: a ghost of the TikTok, Reels or
 * Shorts interface drawn over the canvas, plus a dashed box marking the area
 * that stays clear of it. Purely visual: pointer events pass through to the
 * canvas so captions and text can still be dragged underneath.
 *
 * Insets are percentages of a 9:16 (1080 × 1920) frame. They are
 * approximations of each app's phone layout; the apps change their chrome
 * and it varies by device, so treat the box as a guide, not a guarantee.
 */
import {
  Bookmark,
  Camera,
  Heart,
  MessageCircle,
  MessageCircleMore,
  MoreHorizontal,
  MoreVertical,
  Music2,
  Plus,
  Repeat2,
  Search,
  Send,
  Share2,
  ThumbsDown,
  ThumbsUp,
  Forward,
  type LucideIcon,
} from "lucide-react";

import type { Platform } from "@/components/landing/platform-icons";
import { cn } from "@/lib/utils";

export type SafeZonePlatform = "tiktok" | "reels" | "shorts";

export const SAFE_ZONE_OPTIONS: { key: SafeZonePlatform; label: string; icon: Platform }[] = [
  { key: "tiktok", label: "TikTok", icon: "tiktok" },
  { key: "reels", label: "Reels", icon: "instagram" },
  { key: "shorts", label: "Shorts", icon: "shorts" },
];

/** Unsafe insets in % of the frame (top, right, bottom, left). */
const INSETS: Record<SafeZonePlatform, { top: number; right: number; bottom: number; left: number }> = {
  tiktok: { top: 8, right: 14, bottom: 22, left: 5 },
  reels: { top: 12, right: 14, bottom: 26, left: 5 },
  shorts: { top: 9, right: 15, bottom: 24, left: 5 },
};

type Action = { icon: LucideIcon; count?: string; fill?: boolean };

const ACTIONS: Record<SafeZonePlatform, Action[]> = {
  tiktok: [
    { icon: Heart, count: "248K", fill: true },
    { icon: MessageCircleMore, count: "1,204", fill: true },
    { icon: Bookmark, count: "18.9K", fill: true },
    { icon: Forward, count: "6,031", fill: true },
  ],
  reels: [
    { icon: Heart, count: "248K" },
    { icon: MessageCircle, count: "1,204" },
    { icon: Repeat2, count: "3,410" },
    { icon: Send, count: "6,031" },
    { icon: MoreHorizontal },
  ],
  shorts: [
    { icon: ThumbsUp, count: "248K", fill: true },
    { icon: ThumbsDown, count: "Dislike", fill: true },
    { icon: MessageCircleMore, count: "1,204", fill: true },
    { icon: Share2, count: "Share", fill: true },
    { icon: Repeat2, count: "Remix" },
  ],
};

/** Sizes scale with the canvas width (container query units). */
const cq = (n: number) => `${n}cqw`;

export function SafeZoneOverlay({
  platform,
  handle = "yourchannel",
  caption = "Your caption sits here, under the video",
}: {
  platform: SafeZonePlatform;
  handle?: string;
  caption?: string;
}) {
  const inset = INSETS[platform];
  const actions = ACTIONS[platform];
  const shade = "bg-black/35";

  return (
    <div
      className="pointer-events-none absolute inset-0 select-none text-white"
      style={{ containerType: "inline-size" }}
      aria-hidden
    >
      {/* Shaded unsafe bands */}
      <div className={cn("absolute inset-x-0 top-0", shade)} style={{ height: `${inset.top}%` }} />
      <div className={cn("absolute inset-x-0 bottom-0", shade)} style={{ height: `${inset.bottom}%` }} />
      <div
        className={cn("absolute left-0", shade)}
        style={{ top: `${inset.top}%`, bottom: `${inset.bottom}%`, width: `${inset.left}%` }}
      />
      <div
        className={cn("absolute right-0", shade)}
        style={{ top: `${inset.top}%`, bottom: `${inset.bottom}%`, width: `${inset.right}%` }}
      />

      {/* The safe area */}
      <div
        className="absolute rounded-[1.5cqw] border border-dashed border-white/70"
        style={{
          top: `${inset.top}%`,
          right: `${inset.right}%`,
          bottom: `${inset.bottom}%`,
          left: `${inset.left}%`,
        }}
      />

      <div className="absolute inset-0 opacity-90 [filter:drop-shadow(0_1px_2px_rgba(0,0,0,0.6))]">
        <TopBar platform={platform} />

        {/* Action column */}
        <div
          className="absolute flex flex-col items-center"
          style={{ right: cq(2.5), bottom: `${inset.bottom - (platform === "reels" ? 8 : 4)}%`, gap: cq(4) }}
        >
          {platform === "tiktok" && (
            <div className="relative" style={{ marginBottom: cq(2) }}>
              <div
                className="rounded-full border-2 border-white bg-zinc-500"
                style={{ width: cq(11), height: cq(11) }}
              />
              <span
                className="absolute left-1/2 grid -translate-x-1/2 place-items-center rounded-full bg-[#fe2c55]"
                style={{ bottom: cq(-2.2), width: cq(4.6), height: cq(4.6) }}
              >
                <Plus style={{ width: cq(3.4), height: cq(3.4) }} strokeWidth={3} />
              </span>
            </div>
          )}
          {actions.map(({ icon: Icon, count, fill }, i) => (
            <div key={i} className="flex flex-col items-center" style={{ gap: cq(0.8) }}>
              <Icon
                style={{ width: cq(8), height: cq(8) }}
                strokeWidth={fill ? 0 : 2}
                fill={fill ? "currentColor" : "none"}
              />
              {count && (
                <span className="font-semibold leading-none" style={{ fontSize: cq(2.8) }}>
                  {count}
                </span>
              )}
            </div>
          ))}
          {platform !== "reels" && (
            <div
              className="rounded-[1.5cqw] border-2 border-white/80 bg-zinc-600"
              style={{ width: cq(9), height: cq(9), marginTop: cq(1) }}
            />
          )}
        </div>

        {/* Handle, caption, sound */}
        <div
          className="absolute"
          style={{
            left: `${inset.left}%`,
            right: `${inset.right + 4}%`,
            bottom: `${Math.max(inset.bottom - 15, 4)}%`,
          }}
        >
          <div className="flex items-center" style={{ gap: cq(2) }}>
            {platform !== "tiktok" && (
              <div className="rounded-full bg-zinc-500" style={{ width: cq(7), height: cq(7) }} />
            )}
            <span className="font-semibold" style={{ fontSize: cq(3.6) }}>
              @{handle}
            </span>
            {platform !== "tiktok" && (
              <span
                className={cn(
                  "rounded-[1cqw] font-semibold",
                  platform === "shorts" ? "bg-white text-black" : "border border-white/80"
                )}
                style={{ fontSize: cq(2.8), padding: `${cq(0.6)} ${cq(2)}` }}
              >
                {platform === "shorts" ? "Subscribe" : "Follow"}
              </span>
            )}
          </div>
          <p className="line-clamp-2" style={{ fontSize: cq(3.3), marginTop: cq(1.6), lineHeight: 1.3 }}>
            {caption}
          </p>
          <div className="flex items-center" style={{ gap: cq(1.4), marginTop: cq(1.6), fontSize: cq(3) }}>
            <Music2 style={{ width: cq(3.4), height: cq(3.4) }} />
            <span className="truncate">Original sound · {handle}</span>
          </div>
        </div>

      </div>
    </div>
  );
}

function TopBar({ platform }: { platform: SafeZonePlatform }) {
  const icon = { width: cq(6), height: cq(6) };
  if (platform === "tiktok") {
    return (
      <div
        className="absolute inset-x-0 flex items-center justify-between"
        style={{ top: cq(4), padding: `0 ${cq(4)}` }}
      >
        <span style={{ width: cq(6) }} />
        <div className="flex items-baseline font-semibold" style={{ gap: cq(4), fontSize: cq(3.8) }}>
          <span className="text-white/70">Following</span>
          <span className="border-b-2 border-white" style={{ paddingBottom: cq(1) }}>
            For You
          </span>
        </div>
        <Search style={icon} />
      </div>
    );
  }
  if (platform === "reels") {
    return (
      <div
        className="absolute inset-x-0 flex items-center justify-between font-bold"
        style={{ top: cq(4), padding: `0 ${cq(4)}`, fontSize: cq(5.2) }}
      >
        <span>Reels</span>
        <Camera style={icon} />
      </div>
    );
  }
  return (
    <div
      className="absolute inset-x-0 flex items-center justify-end"
      style={{ top: cq(4), padding: `0 ${cq(4)}`, gap: cq(5) }}
    >
      <Search style={icon} />
      <MoreVertical style={icon} />
    </div>
  );
}
