"use client";

import { createContext, useContext } from "react";

/**
 * The signed-in user and their profile, loaded once by the dashboard layout.
 * Pages read it from here instead of fetching the same profile again.
 * `profile` is null while it's still loading (or if it couldn't be read).
 */
export interface DashboardSession {
  user: { id: string; email: string };
  profile: Record<string, unknown> | null;
  profileLoaded: boolean;
  /** Merge local edits (e.g. after saving settings) without a refetch. */
  patchProfile: (patch: Record<string, unknown>) => void;
}

export const SessionContext = createContext<DashboardSession | null>(null);

export function useDashboardSession(): DashboardSession {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useDashboardSession must be used inside the dashboard layout");
  return ctx;
}
