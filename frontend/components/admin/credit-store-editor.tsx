"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ExternalLink, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { apiFetch } from "@/lib/api";
import {
  eventLive,
  formatUsd,
  packPrice,
  type CreditPack,
  type CreditStore,
} from "@/lib/credit-store";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";

// Number fields are edited as strings so "" means "not set" for the optional
// prices; the backend schema converts and validates everything.
type PackDraft = Omit<CreditPack, "credits" | "price" | "discount_price" | "event_price"> & {
  credits: string;
  price: string;
  discount_price: string;
  event_price: string;
};

interface Draft {
  min_purchase_usd: string;
  custom_enabled: boolean;
  credits_per_usd: string;
  packs: PackDraft[];
  event: { enabled: boolean; name: string; ends_at: string; custom_bonus_percent: string };
}

const str = (n: number | null) => (n == null ? "" : String(n));

// <input type="datetime-local"> wants local "YYYY-MM-DDTHH:mm".
function toLocalInput(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function toDraft(s: CreditStore): Draft {
  return {
    min_purchase_usd: str(s.min_purchase_usd),
    custom_enabled: s.custom_enabled,
    credits_per_usd: str(s.credits_per_usd),
    packs: s.packs.map((p) => ({
      ...p,
      credits: str(p.credits),
      price: str(p.price),
      discount_price: str(p.discount_price),
      event_price: str(p.event_price),
    })),
    event: {
      enabled: s.event.enabled,
      name: s.event.name,
      ends_at: toLocalInput(s.event.ends_at),
      custom_bonus_percent: str(s.event.custom_bonus_percent),
    },
  };
}

const optNum = (v: string) => (v.trim() === "" ? null : Number(v));

function fromDraft(d: Draft): CreditStore {
  return {
    min_purchase_usd: Number(d.min_purchase_usd),
    custom_enabled: d.custom_enabled,
    credits_per_usd: Number(d.credits_per_usd),
    packs: d.packs.map((p) => ({
      ...p,
      credits: Number(p.credits),
      price: Number(p.price),
      discount_price: optNum(p.discount_price),
      event_price: optNum(p.event_price),
      badge: p.badge?.trim() || null,
    })),
    event: {
      enabled: d.event.enabled,
      name: d.event.name,
      ends_at: d.event.ends_at ? new Date(d.event.ends_at).toISOString() : null,
      custom_bonus_percent: Number(d.event.custom_bonus_percent || 0),
    },
  };
}

export function CreditStoreEditor() {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiFetch<{ store: CreditStore }>("/api/credit-store")
      .then(({ store }) => setDraft(toDraft(store)))
      .catch((err) => toast.error(err instanceof Error ? err.message : "Failed to load credit packs"));
  }, []);

  if (!draft) return <Skeleton className="h-64 w-full" />;

  const preview = fromDraft(draft);
  const live = eventLive(preview);

  const setPack = (i: number, patch: Partial<PackDraft>) =>
    setDraft({ ...draft, packs: draft.packs.map((p, j) => (j === i ? { ...p, ...patch } : p)) });

  function addPack() {
    let n = draft!.packs.length + 1;
    while (draft!.packs.some((p) => p.id === `pack-${n}`)) n++;
    setDraft({
      ...draft!,
      packs: [
        ...draft!.packs,
        {
          id: `pack-${n}`,
          name: "New pack",
          credits: "500",
          price: draft!.min_purchase_usd || "3",
          discount_price: "",
          event_price: "",
          badge: null,
          active: true,
        },
      ],
    });
  }

  async function save() {
    if (saving) return;
    setSaving(true);
    try {
      const { store } = await apiFetch<{ store: CreditStore }>("/api/admin/credit-store", {
        method: "PUT",
        body: { store: fromDraft(draft!) },
      });
      setDraft(toDraft(store));
      toast.success("Credit packs saved — live on the buy credits page");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          The buyer pays the event price while an event is live, otherwise the discount price,
          otherwise the regular price. Leave a price blank to not use it. Every price must be at
          least the minimum purchase.
        </p>
        <Button asChild variant="outline" size="sm">
          <Link href="/dashboard/billing/credits">
            <ExternalLink className="h-4 w-4" /> View buy page
          </Link>
        </Button>
      </div>

      <Card>
        <CardContent className="grid gap-4 p-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label className="text-xs">Minimum purchase (USD)</Label>
            <Input
              type="number"
              min={0.5}
              step="0.5"
              value={draft.min_purchase_usd}
              onChange={(e) => setDraft({ ...draft, min_purchase_usd: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Credits per $1 (custom amount)</Label>
            <Input
              type="number"
              min={0.01}
              value={draft.credits_per_usd}
              onChange={(e) => setDraft({ ...draft, credits_per_usd: e.target.value })}
            />
          </div>
          <div className="flex items-center gap-2 pt-5">
            <Switch
              id="custom-enabled"
              checked={draft.custom_enabled}
              onCheckedChange={(v) => setDraft({ ...draft, custom_enabled: v })}
            />
            <Label htmlFor="custom-enabled" className="text-sm">
              Allow custom amounts
            </Label>
          </div>
        </CardContent>
      </Card>

      <Card className={live ? "border-amber-500/50" : undefined}>
        <CardContent className="space-y-4 p-4">
          <div className="flex items-center gap-2">
            <Switch
              id="event-enabled"
              checked={draft.event.enabled}
              onCheckedChange={(v) => setDraft({ ...draft, event: { ...draft.event, enabled: v } })}
            />
            <Label htmlFor="event-enabled" className="text-sm font-medium">
              Event pricing
            </Label>
            {live ? (
              <Badge className="bg-amber-500 text-white hover:bg-amber-500">Live</Badge>
            ) : draft.event.enabled ? (
              <Badge variant="secondary">Ended</Badge>
            ) : null}
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Event name</Label>
              <Input
                maxLength={60}
                placeholder="e.g. Songkran sale"
                value={draft.event.name}
                onChange={(e) => setDraft({ ...draft, event: { ...draft.event, name: e.target.value } })}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Ends (optional, your local time)</Label>
              <Input
                type="datetime-local"
                value={draft.event.ends_at}
                onChange={(e) =>
                  setDraft({ ...draft, event: { ...draft.event, ends_at: e.target.value } })
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Custom-amount bonus (%)</Label>
              <Input
                type="number"
                min={0}
                max={500}
                value={draft.event.custom_bonus_percent}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    event: { ...draft.event, custom_bonus_percent: e.target.value },
                  })
                }
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="space-y-3">
        {draft.packs.map((pack, i) => {
          const effective = preview.packs[i];
          const now =
            Number.isFinite(effective.price) && effective.price > 0
              ? packPrice(effective, preview)
              : null;
          return (
            <Card key={i} className={pack.active ? undefined : "opacity-60"}>
              <CardContent className="space-y-3 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Switch
                    checked={pack.active}
                    onCheckedChange={(v) => setPack(i, { active: v })}
                    aria-label="Pack visible"
                  />
                  <span className="text-sm font-medium">{pack.name || "Untitled pack"}</span>
                  {now && (
                    <span className="text-xs text-muted-foreground">
                      buyers pay {formatUsd(now.price)} now ({now.source})
                    </span>
                  )}
                  <Button
                    size="icon"
                    variant="ghost"
                    className="ml-auto h-8 w-8"
                    aria-label="Delete pack"
                    onClick={() =>
                      setDraft({ ...draft, packs: draft.packs.filter((_, j) => j !== i) })
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                <div className="grid gap-3 sm:grid-cols-4">
                  <Field label="Name">
                    <Input
                      maxLength={60}
                      value={pack.name}
                      onChange={(e) => setPack(i, { name: e.target.value })}
                    />
                  </Field>
                  <Field label="ID (lowercase, unique)">
                    <Input
                      maxLength={40}
                      value={pack.id}
                      onChange={(e) =>
                        setPack(i, { id: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })
                      }
                    />
                  </Field>
                  <Field label="Credits">
                    <Input
                      type="number"
                      min={1}
                      value={pack.credits}
                      onChange={(e) => setPack(i, { credits: e.target.value })}
                    />
                  </Field>
                  <Field label="Badge (optional)">
                    <Input
                      maxLength={30}
                      placeholder="e.g. Popular"
                      value={pack.badge ?? ""}
                      onChange={(e) => setPack(i, { badge: e.target.value })}
                    />
                  </Field>
                  <Field label="Price (USD)">
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      value={pack.price}
                      onChange={(e) => setPack(i, { price: e.target.value })}
                    />
                  </Field>
                  <Field label="Discount price (optional)">
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      value={pack.discount_price}
                      onChange={(e) => setPack(i, { discount_price: e.target.value })}
                    />
                  </Field>
                  <Field label="Event price (optional)">
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      value={pack.event_price}
                      onChange={(e) => setPack(i, { event_price: e.target.value })}
                    />
                  </Field>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="flex flex-wrap justify-between gap-2">
        <Button variant="outline" onClick={addPack} disabled={draft.packs.length >= 12}>
          <Plus className="h-4 w-4" /> Add pack
        </Button>
        <Button onClick={save} disabled={saving}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}
          {saving ? "Saving…" : "Save credit packs"}
        </Button>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      {children}
    </div>
  );
}
