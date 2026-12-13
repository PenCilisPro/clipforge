/** Mirrors backend/src/lib/credit-store.js. */

export interface CreditPack {
  id: string;
  name: string;
  credits: number;
  price: number;
  discount_price: number | null;
  event_price: number | null;
  badge: string | null;
  active: boolean;
}

export interface CreditStore {
  min_purchase_usd: number;
  custom_enabled: boolean;
  credits_per_usd: number;
  packs: CreditPack[];
  event: {
    enabled: boolean;
    name: string;
    ends_at: string | null;
    custom_bonus_percent: number;
  };
}

/** The event is live when switched on and its end date (if any) is ahead. */
export function eventLive(store: CreditStore, now = Date.now()): boolean {
  if (!store.event.enabled) return false;
  if (!store.event.ends_at) return true;
  return Date.parse(store.event.ends_at) > now;
}

export type PriceSource = "event" | "discount" | "regular";

/** Price the buyer pays now: event price > discount price > regular price. */
export function packPrice(
  pack: CreditPack,
  store: CreditStore,
  now = Date.now()
): { price: number; was: number | null; source: PriceSource } {
  if (pack.event_price != null && eventLive(store, now)) {
    return { price: pack.event_price, was: pack.price, source: "event" };
  }
  if (pack.discount_price != null) {
    return { price: pack.discount_price, was: pack.price, source: "discount" };
  }
  return { price: pack.price, was: null, source: "regular" };
}

/** Credits for a custom dollar amount, including any live event bonus. */
export function customCredits(usd: number, store: CreditStore, now = Date.now()) {
  const base = Math.floor(usd * store.credits_per_usd);
  const bonusPct = eventLive(store, now) ? store.event.custom_bonus_percent : 0;
  const bonus = Math.floor((base * bonusPct) / 100);
  return { base, bonus, total: base + bonus };
}

export function formatUsd(n: number) {
  return `$${n.toFixed(2).replace(/\.00$/, "")}`;
}
