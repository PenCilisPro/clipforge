"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { apiFetch } from "@/lib/api";
import { keepAlertsAlive } from "@/lib/alerts";
import { DashboardShell } from "@/components/dashboard/shell";
import { SessionContext } from "@/components/dashboard/session-context";

/**
 * Firebase has no server-side session for SSR (browser session lives in
 * IndexedDB), so this guard runs client-side: wait for auth state, redirect
 * to /login when signed out, and load the profile document.
 *
 * The shell renders as soon as auth resolves; the profile loads behind it
 * (plan/credits fill in when it lands) and is shared with pages through
 * SessionContext so they don't fetch it again.
 */
export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [user, setUser] = useState<{ id: string; email: string; admin?: boolean } | null>(null);
  const [profile, setProfile] = useState<Record<string, unknown> | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;

    async function loadProfile(u: { id: string; email: string }) {
      // A rejected profile read (e.g. Firestore rules race on a brand-new
      // user) must not leave the profile loading forever.
      let profileData: Record<string, unknown> | null = null;
      try {
        const { data } = await supabase
          .from("profiles")
          .select("*")
          .eq("id", u.id)
          .single();
        profileData = data;
      } catch {
        profileData = null;
      }
      if (cancelled) return;
      // New accounts that haven't answered the welcome questions go there
      // first. Only an explicit "pending" counts: older accounts have no
      // onboarding_status and must never be bounced.
      let finishedLocally = false;
      try {
        finishedLocally = !!localStorage.getItem(`cf-onboarding-done:v1:${u.id}`);
      } catch {}
      if (profileData?.onboarding_status === "pending" && !finishedLocally) {
        router.replace("/welcome");
        return;
      }
      // Show what Firestore had right away; only a doc missing plan/credits
      // (written by the client before the backend seeded it) waits on the
      // backend, which fills in the defaults on that same request.
      if (profileData) setProfile(profileData);
      if (!profileData || profileData.plan === undefined) {
        try {
          const { profile: fromApi } = await apiFetch<{
            profile: Record<string, unknown>;
          }>("/api/me");
          if (fromApi && !cancelled) {
            setProfile((prev) => ({ ...(prev ?? {}), ...fromApi }));
          }
        } catch {
          // backend unreachable — keep what we have and render the defaults
        }
      }
      if (!cancelled) setProfileLoaded(true);
    }

    (async () => {
      const { data } = await supabase.auth.getUser();
      const u = data.user as { id: string; email: string; admin?: boolean } | null;
      if (cancelled) return;
      if (!u) {
        router.replace("/login");
        return;
      }
      setUser({ id: u.id, email: u.email ?? "", admin: u.admin });
      void loadProfile(u);
      keepAlertsAlive(u.id).catch(() => {}); // tries again on the next visit
    })();

    const unsub = supabase.auth.onAuthStateChanged((u) => {
      if (!u) router.replace("/login");
    });
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [router]);

  const patchProfile = useCallback((patch: Record<string, unknown>) => {
    setProfile((prev) => ({ ...(prev ?? {}), ...patch }));
  }, []);

  const session = useMemo(
    () => (user ? { user, profile, profileLoaded, patchProfile } : null),
    [user, profile, profileLoaded, patchProfile]
  );

  if (!user || !session) {
    return null;
  }

  return (
    <SessionContext.Provider value={session}>
      <DashboardShell
        user={{
          id: user.id,
          email: user.email,
          displayName:
            ((profile?.display_name as string | null) ??
              user.email?.split("@")[0] ??
              "Creator") as string,
          avatarUrl: (profile?.avatar_url as string | null) ?? null,
          admin: user.admin,
        }}
        profile={
          profile
            ? {
                plan: (profile.plan as string) || "free",
                creditsRemaining: Number(profile.credits_remaining) || 0,
              }
            : { plan: "free", creditsRemaining: 0, loading: !profileLoaded }
        }
      >
        {children}
      </DashboardShell>
    </SessionContext.Provider>
  );
}
