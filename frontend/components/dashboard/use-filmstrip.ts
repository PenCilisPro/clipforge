"use client";

import { useEffect, useState } from "react";

/**
 * Grabs a handful of evenly spaced frames from the source video between
 * `start` and `end` (source seconds) for the timeline's filmstrip.
 * Returns [] while loading, or when the video can't be read into a canvas
 * (e.g. a cross-origin source without CORS) — the track then stays solid.
 */
export function useFilmstrip(src: string | null, start: number, end: number, count = 12) {
  const [frames, setFrames] = useState<string[]>([]);

  // Debounce on the rounded window so trimming doesn't thrash decoding.
  const s = Math.round(start * 2) / 2;
  const e = Math.round(end * 2) / 2;

  useEffect(() => {
    if (!src || e <= s) {
      setFrames([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      const video = document.createElement("video");
      video.crossOrigin = "anonymous";
      video.muted = true;
      video.preload = "auto";
      video.src = src;
      try {
        await new Promise<void>((resolve, reject) => {
          video.onloadeddata = () => resolve();
          video.onerror = () => reject(new Error("load"));
        });
        const h = 72;
        const w = Math.round((video.videoWidth / Math.max(video.videoHeight, 1)) * h) || 128;
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const out: string[] = [];
        for (let i = 0; i < count; i++) {
          if (cancelled) return;
          const t = s + ((e - s) * (i + 0.5)) / count;
          await new Promise<void>((resolve) => {
            video.onseeked = () => resolve();
            video.currentTime = t;
          });
          ctx.drawImage(video, 0, 0, w, h);
          out.push(canvas.toDataURL("image/jpeg", 0.6)); // throws if tainted
        }
        if (!cancelled) setFrames(out);
      } catch {
        if (!cancelled) setFrames([]);
      } finally {
        video.removeAttribute("src");
        video.load();
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [src, s, e, count]);

  return frames;
}
