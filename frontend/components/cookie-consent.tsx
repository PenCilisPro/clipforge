"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";

const STORAGE_KEY = "cf-cookie-consent";

/** Compact bottom-left cookie notice, shown on every page until answered. */
export function CookieConsent() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (!localStorage.getItem(STORAGE_KEY)) setVisible(true);
    } catch {
      // storage unavailable (private mode) — don't nag
    }
  }, []);

  function decide(choice: "accepted" | "declined") {
    try {
      localStorage.setItem(STORAGE_KEY, choice);
    } catch {
      // ignore
    }
    setVisible(false);
  }

  if (!visible) return null;

  return (
    <div
      role="region"
      aria-label="Cookie notice"
      className="animate-fade-up fixed bottom-4 left-4 z-50 flex w-[calc(100vw-2rem)] max-w-[22rem] flex-col gap-2.5 rounded-xl border bg-background/95 p-3 text-xs shadow-[0_12px_32px_-12px_rgba(0,0,0,0.5)] backdrop-blur"
    >
      <p className="leading-relaxed text-muted-foreground">
        We use essential cookies to keep you signed in. No advertising
        cookies.{" "}
        <Link
          href="/privacy"
          className="underline underline-offset-2 hover:text-foreground"
        >
          Privacy
        </Link>{" "}
        ·{" "}
        <Link
          href="/terms"
          className="underline underline-offset-2 hover:text-foreground"
        >
          Terms
        </Link>
      </p>
      <div className="flex gap-2">
        <Button size="sm" className="h-7 px-3 text-xs" onClick={() => decide("accepted")}>
          Accept all
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 px-3 text-xs"
          onClick={() => decide("declined")}
        >
          Essential only
        </Button>
      </div>
    </div>
  );
}
