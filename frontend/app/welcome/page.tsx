"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { WelcomeFlow, doneKey } from "@/components/onboarding/welcome-flow";
import { createClient } from "@/lib/supabase/client";

/**
 * Welcome questions for brand-new accounts. Signed-out visitors go to
 * /login; anyone who already finished or skipped goes to the dashboard.
 */
export default function WelcomePage() {
  const router = useRouter();
  const [ready, setReady] = useState<{ uid: string; name: string } | null>(null);

  useEffect(() => {
    document.title = "Welcome — ClipForge";
    (async () => {
      const supabase = createClient();
      const { data } = await supabase.auth.getUser();
      const user = data.user as
        | { id: string; email: string; user_metadata?: { full_name?: string | null } }
        | null;
      if (!user) {
        router.replace("/login");
        return;
      }
      let profile: Record<string, unknown> | null = null;
      try {
        const res = await supabase
          .from("profiles")
          .select("display_name, onboarding_status")
          .eq("id", user.id)
          .single();
        profile = res.data;
      } catch {
        profile = null;
      }
      let localDone = false;
      try {
        localDone = !!localStorage.getItem(doneKey(user.id));
      } catch {}
      const status = profile?.onboarding_status;
      if (localDone || status === "complete" || status === "skipped") {
        router.replace("/dashboard");
        return;
      }
      const name =
        (profile?.display_name as string | undefined) ||
        user.user_metadata?.full_name ||
        "";
      setReady({ uid: user.id, name });
    })();
  }, [router]);

  if (!ready) return <div className="min-h-screen bg-background" />;
  return <WelcomeFlow uid={ready.uid} initialName={ready.name} />;
}
