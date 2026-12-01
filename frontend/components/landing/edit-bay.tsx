/* eslint-disable @next/next/no-img-element */
import { cn } from "@/lib/utils";
import { stock, type StockKey } from "@/lib/stock";
import { PlatformIcon, type Platform } from "@/components/landing/platform-icons";

/**
 * The hero's product view: one hour-long source, the moments ClipForge
 * picked on its timeline, and the vertical clips it rendered from them.
 * Always dark, like the real clip editor.
 */

const SOURCE_SECONDS = 3767; // 1:02:47

type Moment = {
  n: number;
  title: string;
  start: number;
  end: number;
  score: number;
  words: string[];
  spoken: number;
  image: StockKey;
  crop?: string;
  platform: Platform;
  when: string;
};

export const MOMENTS: Moment[] = [
  {
    n: 1,
    title: "The hire I'd undo first",
    start: 872,
    end: 906,
    score: 92,
    words: ["I", "HIRED", "FOR", "SPEED"],
    spoken: 1,
    image: "studioWide",
    platform: "tiktok",
    when: "Tue 18:00",
  },
  {
    n: 2,
    title: "Why our first 100 videos flopped",
    start: 1870,
    end: 1912,
    score: 87,
    words: ["NOBODY", "WATCHED", "THEM"],
    spoken: 1,
    image: "studioGuest",
    platform: "instagram",
    when: "Wed 12:30",
  },
  {
    n: 3,
    title: "The $10M pricing mistake",
    start: 2885,
    end: 2919,
    score: 81,
    words: ["THAT", "COST", "US", "$10M"],
    spoken: 3,
    image: "studioWide",
    // A tighter punch-in on the host, like a real reframed clip.
    crop: "crop=focalpoint&fp-x=0.45&fp-y=0.35&fp-z=1.7",
    platform: "shorts",
    when: "Thu 17:00",
  },
];

export function tc(total: number) {
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

// Deterministic waveform so server and client render the same bars.
const BARS = Array.from({ length: 120 }, (_, i) => {
  const v =
    0.45 +
    0.3 * Math.sin(i * 0.37) * Math.sin(i * 0.11 + 1.3) +
    0.2 * Math.abs(Math.sin(i * 1.91));
  return Math.max(0.15, Math.min(1, v));
});

export function Caption({
  words,
  spoken,
  className,
}: {
  words: string[];
  spoken: number;
  className?: string;
}) {
  return (
    <p
      className={cn(
        "flex flex-wrap justify-center gap-x-[0.25em] text-center leading-[1.05] text-white [text-shadow:0_2px_8px_rgba(0,0,0,0.6)]",
        className
      )}
      style={{ fontFamily: "var(--font-caption-anton), Impact, sans-serif" }}
    >
      {words.map((w, i) => (
        <span key={i} className={i === spoken ? "text-primary" : undefined}>
          {w}
        </span>
      ))}
    </p>
  );
}

/** A rendered 9:16 clip: real frame, burned-in caption, score. */
export function ClipFrame({
  moment,
  className,
  captionClassName,
  width = 360,
  style,
}: {
  moment: Moment;
  className?: string;
  captionClassName?: string;
  width?: number;
  style?: React.CSSProperties;
}) {
  return (
    <div
      className={cn(
        "relative aspect-[9/16] overflow-hidden rounded-xl bg-[#1a1a1c]",
        className
      )}
      style={style}
    >
      <img
        src={stock(moment.image, width, Math.round((width * 16) / 9), moment.crop)}
        alt=""
        loading="lazy"
        className="absolute inset-0 h-full w-full object-cover"
      />
      <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/70 to-transparent" />
      <span className="absolute left-2 top-2 rounded-md bg-primary px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-white">
        {moment.score}
      </span>
      <Caption
        words={moment.words}
        spoken={moment.spoken}
        className={cn("absolute inset-x-2 bottom-[14%] text-[18px]", captionClassName)}
      />
    </div>
  );
}

export type BayStage = "find" | "reframe" | "caption" | "schedule";

/** Fraction of a 16:9 frame's width that a full-height 9:16 crop covers. */
const CROP_W = (9 / 16) / (16 / 9);

/**
 * `stage` spotlights one part of the pipeline (others dim); `tick` drives the
 * word-by-word caption highlight on the caption stage. Without a stage the
 * whole bay renders evenly, as a still.
 */
export function EditBay({ stage, tick = 0 }: { stage?: BayStage; tick?: number } = {}) {
  const dim = (on: boolean) =>
    cn(
      "transition-[opacity,filter] duration-500 ease-out",
      stage && !on && "opacity-35 saturate-50"
    );
  return (
    <div className="overflow-hidden rounded-3xl border border-white/[0.08] bg-[#111113] p-3 text-[#ededed] shadow-[0_40px_120px_-40px_rgba(0,0,0,0.8)] md:p-4">
      <div className="grid grid-cols-1 gap-3 md:gap-4 lg:grid-cols-[1.1fr_1fr]">
        {/* Source */}
        <div
          className={cn(
            "flex min-w-0 flex-col rounded-2xl bg-[#18181a] p-3 md:p-4",
            dim(!stage || stage === "find" || stage === "reframe")
          )}
        >
          <div className="relative aspect-video overflow-hidden rounded-xl bg-[#1a1a1c]">
            <img
              src={stock("studioWide", 1200, 675, "crop=entropy")}
              alt="A podcast host talking at a desk in a recording studio"
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/60 to-transparent" />
            <span className="absolute left-3 top-3 rounded-md bg-black/60 px-2 py-1 font-mono text-[11px] text-white backdrop-blur-sm">
              16:9 · 1:02:47
            </span>
            <div className="absolute inset-x-3 bottom-3 h-1 rounded-full bg-white/25">
              <div className="h-full w-[23%] rounded-full bg-white" />
            </div>
            <div
              aria-hidden
              className={cn(
                "absolute inset-y-0 rounded-md border-2 border-primary shadow-[0_0_0_100vmax_rgba(0,0,0,0.55)] transition-opacity duration-500",
                stage === "reframe" ? "opacity-100" : "opacity-0"
              )}
              style={{ left: `${45 - (CROP_W * 100) / 2}%`, width: `${CROP_W * 100}%` }}
            >
              <span className="absolute left-1/2 top-2 -translate-x-1/2 rounded bg-primary px-1.5 py-0.5 font-mono text-[10px] text-white">
                9:16
              </span>
            </div>
          </div>

          <div className="mt-4 flex items-baseline justify-between gap-4">
            <span className="truncate text-sm">
              Episode 112 · Hiring your first ten people
            </span>
            <span className="shrink-0 font-mono text-xs text-[#a1a1a6]">
              3 moments found
            </span>
          </div>

          {/* Timeline */}
          <div className="relative mt-4 flex h-12 items-center gap-[2px] rounded-lg bg-white/[0.04] px-2">
            {BARS.map((h, i) => (
              <span
                key={i}
                className="flex-1 rounded-full bg-[#3d3d43]"
                style={{ height: `${Math.round(h * 32)}px` }}
              />
            ))}
            {MOMENTS.map((m) => (
              <span
                key={m.n}
                className={cn(
                  "absolute inset-y-0 min-w-[10px] rounded-[3px] border border-primary transition-colors duration-500",
                  stage === "find" ? "bg-primary/60" : "bg-primary/30"
                )}
                style={{
                  left: `${(m.start / SOURCE_SECONDS) * 100}%`,
                  width: `${((m.end - m.start) / SOURCE_SECONDS) * 100}%`,
                }}
              />
            ))}
          </div>
          <div className="mt-2 flex justify-between font-mono text-[11px] text-[#85858b]">
            <span>00:00</span>
            <span>30:00</span>
            <span>1:02:47</span>
          </div>
        </div>

        {/* Clips */}
        <div className="flex min-w-0 flex-col rounded-2xl bg-[#18181a] p-3 md:p-4">
          <div
            className={cn(
              "grid grid-cols-3 gap-2 md:gap-3",
              dim(!stage || stage === "reframe" || stage === "caption")
            )}
          >
            {MOMENTS.map((m) => (
              <div key={m.n} className="min-w-0">
                <ClipFrame
                  moment={
                    stage === "caption"
                      ? { ...m, spoken: tick % m.words.length }
                      : m
                  }
                  captionClassName="text-[13px] sm:text-[17px]"
                />
                <p className="mt-2 truncate text-xs text-[#ededed] sm:text-[13px]">
                  {m.title}
                </p>
                <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[#85858b]">
                  {tc(m.start)} · {tc(m.end - m.start)}
                </p>
              </div>
            ))}
          </div>
          <div
            className={cn(
              "mt-auto space-y-2 border-t border-white/[0.06] pt-3",
              dim(!stage || stage === "schedule")
            )}
          >
            {MOMENTS.map((m) => (
              <div
                key={m.n}
                className="flex items-center justify-between gap-3 text-xs"
              >
                <span className="flex min-w-0 items-center gap-2 text-[#a1a1a6]">
                  <PlatformIcon name={m.platform} className="h-3.5 w-3.5 text-[#ededed]" />
                  <span className="truncate">Clip {m.n} scheduled</span>
                </span>
                <span className="shrink-0 font-mono text-[11px] text-[#85858b]">
                  {m.when}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
