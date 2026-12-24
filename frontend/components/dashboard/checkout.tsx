"use client";

import { useEffect, useState } from "react";
import { Check, Loader2, ShoppingCart } from "lucide-react";
import { toast } from "sonner";

import { apiFetch } from "@/lib/api";
import { formatUsd } from "@/lib/credit-store";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export interface CheckoutStatus {
  enabled: boolean;
  test: boolean;
  thb_per_usd: number | null;
}

/** Whether checkout is open to this person. Closed until the server says so. */
export function useCheckout(): CheckoutStatus | null {
  const [status, setStatus] = useState<CheckoutStatus | null>(null);
  useEffect(() => {
    apiFetch<CheckoutStatus>("/api/checkout")
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);
  return status?.enabled ? status : null;
}

/**
 * After paying, Stripe sends the buyer back with ?paid=<session>. Ask the
 * server until it has confirmed the payment, then report the new balance.
 */
export function usePaymentReturn(onCredits: (balance: number) => void) {
  useEffect(() => {
    const url = new URL(window.location.href);
    const session = url.searchParams.get("paid");
    if (!session) return;
    let stopped = false;
    const toastId = toast.loading("Checking your payment…");
    const forget = () => {
      url.searchParams.delete("paid");
      window.history.replaceState(null, "", url);
    };

    (async () => {
      for (let attempt = 0; attempt < 8 && !stopped; attempt++) {
        if (attempt > 0) await new Promise((r) => setTimeout(r, 2500));
        if (stopped) return;
        try {
          const result = await apiFetch<{ paid: boolean; credits: number }>(
            `/api/checkout/${encodeURIComponent(session)}`
          );
          if (!result.paid) continue;
          const me = await apiFetch<{ profile: { credits_remaining: number | string } }>("/api/me").catch(() => null);
          if (stopped) return;
          if (me?.profile) onCredits(Number(me.profile.credits_remaining) || 0);
          toast.success(`Payment received. ${result.credits.toLocaleString()} credits are in your balance.`, {
            id: toastId,
          });
          forget();
          return;
        } catch {
          // The server or database may be busy: ask again.
        }
      }
      if (stopped) return;
      toast.info("Your payment isn't confirmed yet. Credits are added by themselves once it is.", {
        id: toastId,
        duration: 10_000,
      });
    })();

    return () => {
      stopped = true;
      toast.dismiss(toastId);
    };
    // Once per visit: onCredits is a state setter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/** The whole baht the server charges. Mirrors chargeAmount() in purchases.js. */
const toBaht = (usd: number, rate: number) => Math.ceil(Number((usd * rate).toFixed(4)));

export function CheckoutHeading() {
  return (
    <div>
      <h1 className="text-2xl font-bold">Buy credits</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        One-time top-ups. Bought credits stay in your balance when your monthly credits refill.
      </p>
    </div>
  );
}

export function CheckoutBar({
  checkout,
  choice,
  summary,
}: {
  checkout: CheckoutStatus;
  choice: { pack_id: string } | { custom_usd: number } | null;
  summary: { label: string; credits: number; price: number } | null;
}) {
  const [opening, setOpening] = useState(false);

  // Coming back with the browser's Back button restores the page as it was.
  useEffect(() => {
    const onShow = () => setOpening(false);
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  async function pay() {
    if (!choice || opening) return;
    setOpening(true);
    try {
      const { url } = await apiFetch<{ url: string }>("/api/checkout", { method: "POST", body: choice });
      window.location.assign(url);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "The payment page couldn't be opened.");
      setOpening(false);
    }
  }

  return (
    <Card className="sticky bottom-4 border-primary-500/40 shadow-lg">
      <CardContent className="flex flex-wrap items-center gap-4 p-4">
        {summary ? (
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-sm font-medium">
              <Check className="h-4 w-4 text-primary-500" />
              {summary.label} · {summary.credits.toLocaleString()} credits
            </p>
            <p className="text-xs text-muted-foreground">
              Total {formatUsd(summary.price)}
              {checkout.thb_per_usd != null &&
                `, charged as ฿${toBaht(summary.price, checkout.thb_per_usd).toLocaleString()}`}{" "}
              · one-time, no subscription
            </p>
            {checkout.test && (
              <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                Test mode: only admins see this, and no real money moves.
              </p>
            )}
          </div>
        ) : (
          <p className="flex-1 text-sm text-muted-foreground">Pick a pack or enter an amount.</p>
        )}
        <Button onClick={pay} disabled={!summary || !choice || opening}>
          {opening ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShoppingCart className="h-4 w-4" />}
          {opening ? "Opening payment page…" : "Continue to payment"}
        </Button>
      </CardContent>
    </Card>
  );
}
