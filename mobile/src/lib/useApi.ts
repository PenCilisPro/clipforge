import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { AppState } from "react-native";
import { api } from "./api";

/**
 * Fetch a backend path, refetch whenever the screen regains focus or the app
 * returns to the foreground, and poll every `pollMs` while `shouldPoll(data)`
 * says work is still running (transcribing, rendering...).
 */
export function useApi<T>(
  path: string | null,
  opts: { pollMs?: number; shouldPoll?: (data: T) => boolean } = {}
) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!path) return;
    try {
      const next = await api<T>(path);
      setData(next);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }, [path]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => s === "active" && load());
    return () => sub.remove();
  }, [load]);

  const polling = data != null && !!opts.shouldPoll?.(data);
  const pollMs = opts.pollMs ?? 5000;
  useEffect(() => {
    if (!polling) return;
    const id = setInterval(load, pollMs);
    return () => clearInterval(id);
  }, [polling, pollMs, load]);

  return { data, error, loading, refreshing, refresh, reload: load, setData };
}
