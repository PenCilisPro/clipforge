"use client";

import { useState } from "react";
import { sendEmailVerification } from "firebase/auth";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { auth } from "@/lib/firebase";
import { authErrorMessage } from "@/lib/onboarding";

/**
 * Shown to someone signed in with an admin address that was never confirmed.
 * Until they open the emailed link, the API treats them as a normal user.
 */
export function ConfirmEmail() {
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function send() {
    if (!auth.currentUser) return;
    setBusy(true);
    try {
      await sendEmailVerification(auth.currentUser);
      setSent(true);
    } catch (err) {
      toast.error(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-4 px-6">
      <h1 className="text-2xl font-semibold tracking-tight">Confirm your email to open Admin</h1>
      <p className="text-[15px] text-muted-foreground">
        {sent
          ? `We sent a link to ${auth.currentUser?.email ?? "your address"}. Open it, then come back and reload this page.`
          : "Admin access goes by your email address, so we need to know it's really yours. Signing in with Google confirms it too."}
      </p>
      <Button onClick={sent ? () => window.location.reload() : send} disabled={busy}>
        {sent ? "I've opened the link" : "Email me a link"}
      </Button>
    </main>
  );
}
