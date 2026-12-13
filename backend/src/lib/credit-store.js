import { z } from "zod";

/**
 * Credit packs sold on /dashboard/billing/credits. Admin-editable; stored as
 * JSON in app_branding (key "credit_store"), same pattern as faq_items.
 *
 * Display/config only: there is no payment processor yet, so nothing here
 * grants credits. When checkout is added, the server must recompute the price
 * from this config, never trust a price sent by the browser.
 */

export const CREDIT_STORE_KEY = "credit_store";

const money = z.coerce.number().finite().min(0).max(100_000);
// Blank / null means "not set". (z.coerce would turn null into 0.)
const optionalMoney = z.preprocess(
  (v) => (v === "" || v === null || v === undefined ? null : v),
  money.nullable()
);

const packSchema = z.object({
  id: z.string().trim().regex(/^[a-z0-9-]{1,40}$/, "Pack id: lowercase letters, digits, dashes"),
  name: z.string().trim().min(1, "Pack name is required").max(60),
  credits: z.coerce.number().int().min(1, "Credits must be at least 1").max(10_000_000),
  price: money,
  discount_price: optionalMoney,
  event_price: optionalMoney,
  badge: z.string().trim().max(30).nullish().transform((v) => v || null),
  active: z.coerce.boolean().default(true),
});

export const creditStoreSchema = z
  .object({
    min_purchase_usd: money.refine((v) => v >= 0.5, "Minimum purchase must be at least $0.50"),
    custom_enabled: z.coerce.boolean().default(true),
    credits_per_usd: z.coerce.number().finite().min(0.01).max(1_000_000),
    packs: z.array(packSchema).max(12, "At most 12 packs"),
    event: z.object({
      enabled: z.coerce.boolean().default(false),
      name: z.string().trim().max(60).default(""),
      ends_at: z
        .string()
        .trim()
        .nullish()
        .transform((v) => v || null)
        .refine((v) => v == null || !Number.isNaN(Date.parse(v)), "Event end must be a valid date"),
      // Extra credits on custom-amount purchases while the event runs.
      custom_bonus_percent: z.coerce.number().int().min(0).max(500).default(0),
    }),
  })
  .superRefine((store, ctx) => {
    const ids = new Set();
    store.packs.forEach((p, i) => {
      const at = (msg) => ctx.addIssue({ code: "custom", path: ["packs", i], message: `${p.name}: ${msg}` });
      if (ids.has(p.id)) at("duplicate pack id");
      ids.add(p.id);
      for (const [label, v] of [["price", p.price], ["discount price", p.discount_price], ["event price", p.event_price]]) {
        if (v != null && v < store.min_purchase_usd) at(`${label} is below the $${store.min_purchase_usd} minimum`);
      }
      if (p.discount_price != null && p.discount_price >= p.price) at("discount price must be lower than the price");
      if (p.event_price != null && p.event_price >= p.price) at("event price must be lower than the price");
    });
  });

export const DEFAULT_CREDIT_STORE = {
  min_purchase_usd: 3,
  custom_enabled: true,
  credits_per_usd: 100,
  packs: [
    { id: "starter", name: "Starter", credits: 300, price: 3, discount_price: null, event_price: null, badge: null, active: true },
    { id: "creator", name: "Creator", credits: 1000, price: 9, discount_price: 8, event_price: null, badge: "Popular", active: true },
    { id: "studio", name: "Studio", credits: 2500, price: 20, discount_price: null, event_price: null, badge: null, active: true },
    { id: "agency", name: "Agency", credits: 6000, price: 45, discount_price: 40, event_price: null, badge: "Best value", active: true },
  ],
  event: { enabled: false, name: "", ends_at: null, custom_bonus_percent: 0 },
};

/** Parse the stored JSON, falling back to defaults if missing or invalid. */
export function parseStoredCreditStore(raw) {
  try {
    const parsed = creditStoreSchema.safeParse(JSON.parse(raw ?? "null"));
    if (parsed.success) return parsed.data;
  } catch {
    // fall through
  }
  return DEFAULT_CREDIT_STORE;
}
