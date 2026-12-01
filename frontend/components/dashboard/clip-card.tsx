"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  CalendarClock,
  Download,
  Loader2,
  Pencil,
  Play,
  VideoOff,
  RefreshCcw,
  XCircle,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ScheduleModal } from "@/components/dashboard/schedule-modal";
import { CaptionStyleDialog } from "@/components/dashboard/caption-style-dialog";
import { StatusPill } from "@/components/dashboard/status-pill";
import { apiFetch } from "@/lib/api";
import { publicAssetUrl } from "@/lib/storage";
import { formatDuration } from "@/lib/utils";
import { CAPTION_STYLES, type Clip } from "@/lib/types";

export function ClipCard({ clip }: { clip: Clip }) {
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  // Playback lookup finished without a URL: stop the spinner, say so.
  const [urlMissing, setUrlMissing] = useState(false);
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [downloadLoading, setDownloadLoading] = useState(false);
  const [retryLoading, setRetryLoading] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [captionOpen, setCaptionOpen] = useState(false);
  // Poster + play button until the user asks for playback; native controls
  // only appear once a clip is actually playing.
  const [playing, setPlaying] = useState(false);
  // Lazy playback: 30 ready clips used to fire 30 presigned fetches +
  // mount 30 <video preload> elements on one page. Only cards that actually
  // scroll into view mint their URL.
  const [inView, setInView] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = cardRef.current;
    if (!el || inView) return;
    if (typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: "300px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [inView]);

  useEffect(() => {
    let cancelled = false;
    if (!inView) return;

    async function loadUrl() {
      if (!clip.storage_path || clip.status !== "ready") return;
      // Playback URL is a presigned R2 link minted by the backend; the
      // thumbnail rides along so it works even without a public bucket.
      const data = await apiFetch<{
        video_url: string | null;
        thumbnail_url?: string | null;
      }>(`/api/clips/${clip.id}/playback`).catch(() => null);
      if (!cancelled) {
        setVideoUrl(data?.video_url ?? null);
        setThumbUrl(data?.thumbnail_url ?? null);
        setUrlMissing(!data?.video_url);
      }
    }

    loadUrl();
    return () => {
      cancelled = true;
    };
  }, [clip.storage_path, clip.status, inView]);

  async function handleDownload() {
    if (!clip.storage_path) return;
    setDownloadLoading(true);
    try {
      const data = await apiFetch<{ video_url: string | null }>(
        `/api/clips/${clip.id}/playback`,
      );
      if (data.video_url) {
        // Presigned URLs can't carry a Content-Disposition, so force the
        // filename client-side.
        const a = document.createElement("a");
        a.href = data.video_url;
        a.download = `${(clip.title ?? "clip").replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.mp4`;
        a.target = "_blank";
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else {
        throw new Error("Could not generate download link");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Download failed");
    } finally {
      setDownloadLoading(false);
    }
  }

  async function handleRetry() {
    setRetryLoading(true);
    try {
      await apiFetch(`/api/clips/${clip.id}/regenerate`, {
        method: "POST",
        // apiFetch stringifies the body itself — a pre-stringified value would go
        // out double-encoded and the backend would reject it with a 400.
        body: { caption_style: clip.caption_style ?? "karaoke" },
      });
      toast.success("Render requeued");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Retry failed");
    } finally {
      setRetryLoading(false);
    }
  }

  const fallbackThumbUrl = clip.thumbnail_path
    ? publicAssetUrl(clip.thumbnail_path)
    : null;
  const poster = thumbUrl ?? fallbackThumbUrl;

  const duration = clip.end_time - clip.start_time;
  const score =
    clip.virality_score != null ? Math.round(clip.virality_score) : null;
  const ready = clip.status === "ready";
  // The hook is often the title verbatim; only repeat it when it adds something.
  const hook =
    clip.hook_text && clip.hook_text.trim() !== (clip.title ?? "").trim()
      ? clip.hook_text
      : null;
  const styleLabel =
    CAPTION_STYLES.find((s) => s.key === clip.caption_style)?.label ??
    clip.caption_style;
  const editHref = `/dashboard/projects/${clip.project_id}/clips/${clip.id}`;

  return (
    <Card
      ref={cardRef}
      className="group flex h-full flex-col overflow-hidden transition-[border-color,box-shadow] duration-300 hover:border-primary-500/40 hover:shadow-[0_12px_32px_-12px_rgba(0,0,0,0.6)]"
    >
      <div className="relative aspect-[9/16] w-full overflow-hidden bg-[#141416]">
        {ready && playing && videoUrl ? (
          <video
            src={videoUrl}
            poster={poster ?? undefined}
            controls
            autoPlay
            playsInline
            className="absolute inset-0 h-full w-full bg-black object-contain"
          />
        ) : ready ? (
          <button
            type="button"
            onClick={() => videoUrl && setPlaying(true)}
            disabled={!videoUrl}
            aria-label={`Play ${clip.title ?? "clip"}`}
            className="absolute inset-0 block h-full w-full text-left focus-visible:outline-none"
          >
            {poster ? (
              // eslint-disable-next-line @next/next/no-img-element -- signed R2 URL
              <img
                src={poster}
                alt=""
                loading="lazy"
                className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
              />
            ) : (
              <span className="absolute inset-0 bg-gradient-to-b from-[#1d1d20] to-[#121214]" />
            )}
            <span className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/85 via-black/40 to-transparent" />
            <span className="absolute left-1/2 top-1/2 grid h-12 w-12 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-black/45 text-white ring-1 ring-white/25 backdrop-blur-sm transition-[transform,background-color] duration-300 group-hover:scale-110 group-hover:bg-primary-500 group-focus-visible:bg-primary-500">
              {videoUrl ? (
                <Play className="ml-0.5 h-5 w-5" fill="currentColor" />
              ) : urlMissing ? (
                <VideoOff className="h-5 w-5" aria-label="Preview unavailable" />
              ) : (
                <Loader2 className="h-5 w-5 animate-spin" />
              )}
            </span>
            {hook && (
              <span className="absolute inset-x-3 bottom-3 line-clamp-3 text-[15px] font-bold leading-tight text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.6)]">
                {hook}
              </span>
            )}
          </button>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[radial-gradient(circle_at_50%_40%,hsl(var(--primary)/0.10),transparent_60%)] px-4 text-center">
            {clip.status === "failed" ? (
              <>
                <XCircle className="h-8 w-8 text-destructive" />
                <p className="line-clamp-3 text-xs text-destructive">
                  {clip.error_message ?? "Render failed"}
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleRetry}
                  disabled={retryLoading}
                >
                  {retryLoading ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <RefreshCcw className="h-4 w-4" />
                  )}
                  Retry render
                </Button>
              </>
            ) : (
              <>
                <Loader2 className="h-7 w-7 animate-spin text-primary-500" />
                <StatusPill
                  label={clip.status === "rendering" ? "Rendering" : "Queued"}
                  tone="info"
                  pulse
                />
              </>
            )}
          </div>
        )}

        {!playing && (
          <div className="pointer-events-none absolute inset-x-2 top-2 flex items-start justify-between">
            {score != null ? (
              <span
                className="score-gradient rounded-md px-2 py-0.5 text-xs font-bold tabular-nums shadow-[0_2px_8px_rgba(0,0,0,0.35)]"
                title="Virality score"
              >
                {score}
              </span>
            ) : (
              <span />
            )}
            <span className="rounded-md bg-black/55 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-white backdrop-blur-sm">
              {formatDuration(duration)}
            </span>
          </div>
        )}
      </div>

      <CardContent className="flex flex-1 flex-col gap-3 p-3.5">
        <div className="min-w-0">
          <h3 className="line-clamp-2 text-sm font-semibold leading-snug">
            {clip.title ?? "Untitled clip"}
          </h3>
          <p className="mt-1 truncate text-xs text-muted-foreground">
            {styleLabel}
            {clip.hashtags.slice(0, 2).map((tag) => (
              <span
                key={tag}
                className="text-primary-600 dark:text-primary-400"
              >
                {" "}
                #{tag.replace(/^#/, "")}
              </span>
            ))}
          </p>
        </div>

        <div className="mt-auto flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            className="flex-[1_0_6rem]"
            asChild
            disabled={clip.status === "queued"}
          >
            <Link href={editHref} aria-disabled={clip.status === "queued"}>
              <Pencil /> Edit
            </Link>
          </Button>
          <div className="flex flex-1 justify-end gap-1.5">
            <Button
              size="icon"
              variant="outline"
              className="h-8 w-8 shrink-0"
              onClick={() => setScheduleOpen(true)}
              disabled={!ready}
              aria-label="Schedule"
              title="Schedule"
            >
              <CalendarClock />
            </Button>
            <Button
              size="icon"
              variant="outline"
              className="h-8 w-8 shrink-0"
              onClick={handleDownload}
              disabled={!ready || downloadLoading}
              aria-label="Download"
              title="Download"
            >
              {downloadLoading ? (
                <Loader2 className="animate-spin" />
              ) : (
                <Download />
              )}
            </Button>
            <Button
              size="icon"
              variant="outline"
              className="h-8 w-8 shrink-0"
              onClick={() => setCaptionOpen(true)}
              disabled={clip.status === "queued"}
              aria-label="Regenerate captions"
              title="Regenerate captions"
            >
              <RefreshCcw />
            </Button>
          </div>
        </div>
      </CardContent>

      <ScheduleModal
        clip={clip}
        open={scheduleOpen}
        onOpenChange={setScheduleOpen}
      />
      <CaptionStyleDialog
        clip={clip}
        open={captionOpen}
        onOpenChange={setCaptionOpen}
      />
    </Card>
  );
}
