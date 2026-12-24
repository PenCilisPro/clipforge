import { db } from "./firebase.js";
import { guardFirestore } from "./quota.js";
import { supabaseAdmin } from "./supabase.js";
import { onPostgres, readSettledProfile } from "./credits.js";

/** Marks our payments, so others in the same Stripe account are left alone. */
const APP = "clipforge";
const MAX_CUSTOM_USD = 500;

export class PurchaseError extends Error {}

/**
 * What a choice on the buy page costs, worked out from the stored config.
 * Mirrors frontend/lib/credit-store.ts, which shows the same numbers.
 */
export function quotePurchase(store, choice, now = Date.now()) {
  const eventOn = store.event.enabled && (!store.event.ends_at || Date.parse(store.event.ends_at) > now);

  if (choice.pack_id != null) {
    const pack = store.packs.find((p) => p.id === choice.pack_id && p.active);
    if (!pack) throw new PurchaseError("That pack isn't on sale any more. Reload the page and pick another.");
    const usd = (eventOn ? pack.event_price : null) ?? pack.discount_price ?? pack.price;
    return { label: pack.name, credits: pack.credits, usd };
  }

  if (!store.custom_enabled) throw new PurchaseError("Custom amounts aren't on sale. Pick a pack instead.");
  const usd = Math.round(choice.custom_usd * 100) / 100;
  if (!(usd >= store.min_purchase_usd)) throw new PurchaseError(`The minimum is $${store.min_purchase_usd}.`);
  if (usd > MAX_CUSTOM_USD) throw new PurchaseError(`Custom amounts go up to $${MAX_CUSTOM_USD}.`);
  const base = Math.floor(usd * store.credits_per_usd);
  const bonus = eventOn ? Math.floor((base * store.event.custom_bonus_percent) / 100) : 0;
  if (base < 1) throw new PurchaseError("That amount is too small to buy a credit.");
  return { label: "Custom amount", credits: base + bonus, usd };
}

/** The amount in the currency's smallest unit. Baht is rounded up to a whole one. */
export function chargeAmount(usd, thbPerUsd) {
  if (!thbPerUsd) return { currency: "usd", unit_amount: Math.round(usd * 100) };
  return { currency: "thb", unit_amount: Math.ceil(Number((usd * thbPerUsd).toFixed(4))) * 100 };
}

/** What to ask Stripe for. Payment methods come from the Stripe dashboard. */
export function sessionParams({ quote, user, siteUrl, thbPerUsd, now = Date.now() }) {
  const metadata = { app: APP, user_id: user.id, credits: quote.credits };
  const page = `${siteUrl}/dashboard/billing/credits`;
  return {
    mode: "payment",
    line_items: [
      {
        quantity: 1,
        price_data: {
          ...chargeAmount(quote.usd, thbPerUsd),
          product_data: { name: `ClipForge credits: ${quote.label} (${quote.credits})` },
        },
      },
    ],
    client_reference_id: user.id,
    customer_email: user.email || undefined,
    metadata,
    // Also on the payment, which is where refunds and disputes point.
    payment_intent_data: { metadata },
    // An event price shouldn't stay open for Stripe's default of a day.
    expires_at: Math.floor(now / 1000) + 60 * 60,
    // Stripe fills in {CHECKOUT_SESSION_ID}.
    success_url: `${page}?paid={CHECKOUT_SESSION_ID}`,
    cancel_url: page,
  };
}

/**
 * How many of the bought credits the buyer should hold, going by what Stripe
 * says about the payment now: all once paid, less any refunded share, none
 * while a dispute has taken the money back. Null when it isn't our payment.
 */
export function readPayment(payment, disputes = []) {
  const { app, user_id: userId } = payment.metadata ?? {};
  const credits = Number(payment.metadata?.credits);
  if (app !== APP || !userId || !Number.isSafeInteger(credits) || credits < 1) return null;

  const charge = payment.latest_charge;
  const paid = payment.status === "succeeded" && charge?.paid === true;
  // Early warnings and won disputes leave the money with the seller.
  const moneyGone = disputes.some((d) => d.status !== "won" && !/^warning_|^prevented$/.test(d.status));
  let owed = 0;
  if (paid && !moneyGone) {
    // Both figures from the charge, so they are in the same currency.
    const refunded = charge.amount > 0 ? Math.min(1, (charge.amount_refunded ?? 0) / charge.amount) : 0;
    owed = credits - Math.ceil(credits * refunded);
  }
  return { id: payment.id, userId, credits, owed, amount: payment.amount, currency: payment.currency };
}

/**
 * Bring the buyer's balance in line with a payment. Stripe repeats its messages
 * and sends them in any order, so this compares with what the purchase record
 * says was done already and only moves the difference. A repeat moves nothing.
 *
 *   credits_owed   what the buyer should hold from this payment
 *   credits_given  what is really in their balance from it. Higher than owed
 *                  when refunded credits had been spent already.
 */
export function moveCredits(record, owed, purchasedLeft) {
  const before = record?.credits_owed ?? 0;
  const given = record?.credits_given ?? 0;
  if (owed > before) return Math.max(0, owed - given);
  // Only bought credits are taken back, never the monthly ones.
  return 0 - Math.min(before - owed, purchasedLeft);
}

async function applyPayment({ id, userId, credits, owed, amount, currency }) {
  if (onPostgres()) {
    const { data, error } = await supabaseAdmin.rpc("apply_credit_payment", {
      p_payment_id: id,
      p_user_id: userId,
      p_credits: credits,
      p_owed: owed,
      p_amount: amount,
      p_currency: currency,
    });
    if (error) throw new Error(`apply_credit_payment: ${error.message}`);
    return data === null ? null : Number(data);
  }
  return guardFirestore(() =>
    db().runTransaction(async (tx) => {
      const now = Date.now();
      const at = new Date(now).toISOString();
      const recordRef = db().collection("credit_purchases").doc(id);
      const recordSnap = await tx.get(recordRef);
      const record = recordSnap.exists ? recordSnap.data() : null;
      if ((record?.credits_owed ?? 0) === owed) return 0;
      const profile = await readSettledProfile(tx, userId, now);
      if (!profile) return null;

      const { ref, credits: held } = profile;
      const moved = moveCredits(record, owed, held.credits_purchased);
      tx.update(ref, {
        ...held,
        credits_remaining: held.credits_remaining + moved,
        credits_purchased: held.credits_purchased + moved,
        updated_at: at,
      });
      tx.set(recordRef, {
        user_id: userId,
        credits,
        amount,
        currency,
        credits_owed: owed,
        credits_given: (record?.credits_given ?? 0) + moved,
        created_at: record?.created_at ?? at,
        updated_at: at,
      });
      return moved;
    })
  );
}

/** One payment at a time, so an older answer from Stripe can't land last. */
const queues = new Map();
function oneAtATime(key, fn) {
  const run = (queues.get(key) ?? Promise.resolve()).then(fn, fn);
  const settled = run.catch(() => {}).finally(() => {
    if (queues.get(key) === settled) queues.delete(key);
  });
  queues.set(key, settled);
  return run;
}

/**
 * Ask Stripe how a payment stands and settle the credits. Safe to call at any
 * time, for any payment. Returns { userId, credits, owed, moved } or null when
 * it isn't ours. Throws when Stripe or the database can't be reached.
 */
export function syncPayment(stripe, paymentId, apply = applyPayment) {
  return oneAtATime(paymentId, async () => {
    const payment = await stripe.getPayment(paymentId);
    const disputes = payment.latest_charge?.disputed ? await stripe.listDisputes(paymentId) : [];
    const state = readPayment(payment, disputes);
    if (!state) return null;
    const moved = await apply(state);
    if (moved === null) {
      console.error(`[checkout] payment ${state.id}: no account ${state.userId} to credit. Refund it in Stripe.`);
    } else if (moved !== 0) {
      console.log(`[checkout] payment ${state.id}: ${moved > 0 ? "+" : ""}${moved} credits for ${state.userId}`);
    }
    return { userId: state.userId, credits: state.credits, owed: state.owed, moved };
  });
}
