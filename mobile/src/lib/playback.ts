import { useEffect, useState } from "react";
import { api } from "./api";
import type { Playback } from "./types";

// The backend signs R2 URLs for 1 hour; reuse them for 45 minutes so
// scrolling a grid doesn't re-request every clip.
const TTL_MS = 45 * 60 * 1000;
const cache = new Map<string, { at: number; value: Promise<Playback> }>();

export function getPlayback(clipId: string): Promise<Playback> {
  const hit = cache.get(clipId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = api<Playback>(`/api/clips/${clipId}/playback`);
  cache.set(clipId, { at: Date.now(), value });
  value.catch(() => cache.delete(clipId));
  return value;
}

export function usePlayback(clipId: string, enabled = true) {
  const [playback, setPlayback] = useState<Playback | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    getPlayback(clipId)
      .then((p) => live && setPlayback(p))
      .catch((e) => live && setError(e instanceof Error ? e.message : "Couldn't load clip"));
    return () => {
      live = false;
    };
  }, [clipId, enabled]);
  return { playback, error };
}
