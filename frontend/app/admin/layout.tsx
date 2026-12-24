"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { auth } from "@/lib/firebase";
import { apiFetch } from "@/lib/api";
import { onAuthStateChanged } from "firebase/auth";
import { ConfirmEmail } from "@/components/admin/confirm-email";
import { DashboardShell } from "@/components/dashboard/shell";

/**
 * Client-side admin guard (Firebase sessions live in IndexedDB, so SSR
 * can't see them). Force-refreshes the ID token so a freshly-stamped admin
 * claim shows up on the first visit, and otherwise asks the backend, whose
 * /api/admin gate remains the real enforcement point.
 */
export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [state, setState] = useState<{
    checked: boolean;
    confirmEmail?: boolean;
    user?: { id: string; email: string; admin?: boolean };
    profile?: Record<string, unknown> | null;
  }>({ checked: false });

  useEffect(() => {
    let unsub: (() => void) | undefined;
    let cancelled = false;

    async function loadUser(user: {
      uid: string;
      email: string | null;
    } | null) {
      if (!user) {
        router.replace("/login");
        return;
      }
      const email = user.email ?? "";
      // Force refresh so claims stamped server-side on a previous request
      // (or just now) are visible without waiting for the token to age out.
      let admin = false;
      try {
        const result = await auth.currentUser?.getIdTokenResult(true);
        admin = result?.claims.admin === true;
      } catch {
        admin = false;
      }
      let profileData: Record<string, unknown> | null = null;
      try {
        // Profile comes from the backend (/api/me) rather than a direct
        // Firestore read — one less client-SDK touchpoint that can throw the
        // IndexedDB "INTERNAL ASSERTION FAILED" errors, and it also picks up
        // the backend's credit refill + admin plan coercion.
        const res = await apiFetch<{
          profile: Record<string, unknown> | null;
        }>("/api/me");
        profileData = res.profile ?? null;
      } catch {
        profileData = null;
      }
      if (cancelled) return;
      if (profileData?.confirm_email_for_admin === true) {
        setState({ checked: true, confirmEmail: true });
        return;
      }
      // is_admin covers the window before the backend has stamped the custom
      // claim (first visit after sign-in).
      if (!admin && profileData?.is_admin !== true) {
        router.replace("/dashboard");
        return;
      }
      setState({
        checked: true,
        user: { id: user.uid, email, admin },
        profile: profileData,
      });
    }

    unsub = onAuthStateChanged(auth, (u) => {
      if (u) {
        loadUser(u);
      } else {
        router.replace("/login");
      }
    });
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [router]);

  if (state.confirmEmail) return <ConfirmEmail />;

  if (!state.checked || !state.user) {
    return null;
  }

  const user = state.user;
  const profile = state.profile ?? null;

  return (
    <DashboardShell
      user={{
        id: user.id,
        email: user.email ?? "",
        displayName:
          ((profile?.display_name as string | null) ??
            user.email?.split("@")[0] ??
            "Creator") as string,
        avatarUrl: (profile?.avatar_url as string | null) ?? null,
        admin: true,
      }}
      profile={
        profile
          ? {
              plan: (profile.plan as string) || "free",
              creditsRemaining: Number(profile.credits_remaining) || 0,
            }
          : { plan: "free", creditsRemaining: 0 }
      }
    >
      {children}
    </DashboardShell>
  );
}
