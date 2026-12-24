"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Coins, PartyPopper, ShoppingCart } from "lucide-react";
import { toast } from "sonner";

import { apiFetch } from "@/lib/api";
import {
  customCredits,
  eventLive,
  formatUsd,
  packPrice,
  type CreditStore,
} from "@/lib/credit-store";
import { cn, formatDateTime } from "@/lib/utils";
import { CheckoutBar, CheckoutHeading, useCheckout, usePaymentReturn } from "@/components/dashboard/checkout";
import { Reveal } from "@/components/dashboard/reveal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";

type Selection = { kind: "pack"; id: string } | { kind: "custom" };

export default function BuyCreditsPage() {
  const [store, setStore] = useState<CreditStore | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [customUsd, setCustomUsd] = useState("");
  const checkoutOpen = useCheckout();
  usePaymentReturn(setBalance);

  useEffect(() => {
    (async () => {
      try {
        const [{ store }, me] = await Promise.all([
          apiFetch<{ store: CreditStore }>("/api/credit-store"),
          apiFetch<{ profile: { credits_remaining: number | string } }>("/api/me").catch(
            () => null
          ),
        ]);
        setStore(store);
        if (me?.profile) setBalance(Number(me.profile.credits_remaining) || 0);
        const first = store.packs.find((p) => p.active);
        if (first) setSelection({ kind: "pack", id: first.id });
        setCustomUsd(String(store.min_purchase_usd));
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to load credit packs");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const packs = useMemo(() => store?.packs.filter((p) => p.active) ?? [], [store]);
  const live = store ? eventLive(store) : false;

  const customAmount = Number(customUsd);
  const customValid =
    !!store && Number.isFinite(customAmount) && customAmount >= store.min_purchase_usd;

  const summary = useMemo(() => {
    if (!store || !selection) return null;
    if (selection.kind === "custom") {
      if (!customValid) return null;
      const c = customCredits(customAmount, store);
      return { label: "Custom amount", credits: c.total, bonus: c.bonus, price: customAmount };
    }
    const pack = packs.find((p) => p.id === selection.id);
    if (!pack) return null;
    return { label: pack.name, credits: pack.credits, bonus: 0, price: packPrice(pack, store).price };
  }, [store, selection, packs, customAmount, customValid]);

  function checkout() {
    // UI only for now: no payment processor is connected.
    toast.info("Online checkout isn't live yet — check back soon.");
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <Skeleton className="h-8 w-40" />
        <div className="grid gap-4 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-36 w-full" />
          ))}
        </div>
      </div>
    );
  }

  if (!store) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <BackLink />
        <p className="text-sm text-muted-foreground">Credit packs couldn't be loaded.</p>
      </div>
    );
  }

  return (
    <Reveal className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-2">
        <BackLink />
        <div className="flex flex-wrap items-end justify-between gap-3">
          {checkoutOpen ? <CheckoutHeading /> : (
          <div>
            <h1 className="text-2xl font-bold">Buy credits</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              One-time top-ups. Purchased credits add to your balance.
            </p>
          </div>
          )}
          {balance != null && (
            <div className="text-right">
              <p className="text-2xl font-extrabold tabular-nums">{balance}</p>
              <p className="text-xs text-muted-foreground">credits now</p>
            </div>
          )}
        </div>
      </div>

      {live && (
        <Card className="border-amber-500/40 bg-amber-500/5">
          <CardContent className="flex flex-wrap items-center gap-3 p-4">
            <PartyPopper className="h-5 w-5 text-amber-500" />
            <p className="text-sm font-medium">{store.event.name || "Special event"}</p>
            <p className="text-xs text-muted-foreground">
              Event prices are live
              {store.event.custom_bonus_percent > 0 &&
                ` · +${store.event.custom_bonus_percent}% bonus on custom amounts`}
              {store.event.ends_at && ` · ends ${formatDateTime(store.event.ends_at)}`}
            </p>
          </CardContent>
        </Card>
      )}

      {packs.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2">
          {packs.map((pack) => {
            const { price, was, source } = packPrice(pack, store);
            const selected = selection?.kind === "pack" && selection.id === pack.id;
            const savePct = was ? Math.round(((was - price) / was) * 100) : 0;
            return (
              <button
                key={pack.id}
                type="button"
                onClick={() => setSelection({ kind: "pack", id: pack.id })}
                aria-pressed={selected}
                className={cn(
                  "rounded-xl border p-4 text-left transition-all",
                  selected
                    ? "border-primary-500 bg-primary-500/5 ring-1 ring-primary-500"
                    : "hover:-translate-y-0.5 hover:shadow-md"
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{pack.name}</p>
                    <p className="mt-0.5 flex items-center gap-1 text-sm text-muted-foreground">
                      <Coins className="h-3.5 w-3.5" />
                      <span className="tabular-nums">{pack.credits.toLocaleString()}</span> credits
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    {pack.badge && <Badge variant="secondary">{pack.badge}</Badge>}
                    {source === "event" && (
                      <Badge className="bg-amber-500 text-white hover:bg-amber-500">Event</Badge>
                    )}
                  </div>
                </div>
                <div className="mt-3 flex items-baseline gap-2">
                  <span className="text-2xl font-extrabold">{formatUsd(price)}</span>
                  {was != null && (
                    <span className="text-sm text-muted-foreground line-through">
                      {formatUsd(was)}
                    </span>
                  )}
                  {savePct > 0 && (
                    <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                      Save {savePct}%
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {formatUsd((price / pack.credits) * 100)} per 100 credits
                </p>
              </button>
            );
          })}
        </div>
      )}

      {store.custom_enabled && (
        <Card
          className={cn(
            selection?.kind === "custom" && "border-primary-500 ring-1 ring-primary-500"
          )}
        >
          <CardContent className="space-y-3 p-4">
            <div>
              <p className="font-semibold">Custom amount</p>
              <p className="text-xs text-muted-foreground">
                Minimum {formatUsd(store.min_purchase_usd)} ·{" "}
                {store.credits_per_usd.toLocaleString()} credits per $1
              </p>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="custom-usd" className="text-xs">
                  Amount (USD)
                </Label>
                <Input
                  id="custom-usd"
                  type="number"
                  inputMode="decimal"
                  min={store.min_purchase_usd}
                  step="1"
                  className="w-36"
                  value={customUsd}
                  onFocus={() => setSelection({ kind: "custom" })}
                  onChange={(e) => {
                    setCustomUsd(e.target.value);
                    setSelection({ kind: "custom" });
                  }}
                />
              </div>
              {customValid ? (
                (() => {
                  const c = customCredits(customAmount, store);
                  return (
                    <p className="pb-2 text-sm">
                      = <span className="font-semibold tabular-nums">{c.total.toLocaleString()}</span>{" "}
                      credits
                      {c.bonus > 0 && (
                        <span className="text-amber-600 dark:text-amber-400">
                          {" "}
                          (incl. +{c.bonus.toLocaleString()} event bonus)
                        </span>
                      )}
                    </p>
                  );
                })()
              ) : (
                <p className="pb-2 text-xs text-destructive">
                  Enter at least {formatUsd(store.min_purchase_usd)}
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {checkoutOpen ? (
        <CheckoutBar
          checkout={checkoutOpen}
          summary={summary}
          choice={
            !summary || !selection
              ? null
              : selection.kind === "pack"
                ? { pack_id: selection.id }
                : { custom_usd: customAmount }
          }
        />
      ) : (
      <Card className="sticky bottom-4 border-primary-500/40 shadow-lg">
        <CardContent className="flex flex-wrap items-center gap-4 p-4">
          {summary ? (
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-sm font-medium">
                <Check className="h-4 w-4 text-primary-500" />
                {summary.label} · {summary.credits.toLocaleString()} credits
              </p>
              <p className="text-xs text-muted-foreground">
                Total {formatUsd(summary.price)} · one-time, no subscription
              </p>
            </div>
          ) : (
            <p className="flex-1 text-sm text-muted-foreground">Pick a pack or enter an amount.</p>
          )}
          <Button onClick={checkout} disabled={!summary}>
            <ShoppingCart className="h-4 w-4" /> Continue to checkout
          </Button>
        </CardContent>
      </Card>
      )}
    </Reveal>
  );
}

function BackLink() {
  return (
    <Link
      href="/dashboard/billing"
      className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="h-3.5 w-3.5" /> Billing and credits
    </Link>
  );
}
