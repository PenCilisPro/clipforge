import { Router } from "express";
import { z } from "zod";
import { env } from "../config/env.js";
import { CREDIT_STORE_KEY, parseStoredCreditStore } from "../lib/credit-store.js";
import { PurchaseError, quotePurchase, sessionParams, syncPayment } from "../lib/purchases.js";
import { invalidateUser } from "../lib/responseCache.js";
import { readSignedEvent, stripeClient, StripeError } from "../lib/stripe.js";
import { supabaseAdmin } from "../lib/supabase.js";
import { requireAuth } from "../middleware/auth.js";
import { originAllowed, perUser } from "../middleware/security.js";

/**
 * Buying credits. Stripe hosts the payment page, so card details never reach
 * this server. Credits move only in syncPayment(), which asks Stripe itself.
 */
export function checkoutRouter({
  settings = env.checkout,
  stripe = settings && stripeClient(settings.secretKey),
  auth = requireAuth,
  sync = syncPayment,
  loadStore = loadCreditStore,
} = {}) {
  const router = Router();

  // Test cards are free for everyone, so a test key works for admins only.
  const openTo = (user) => Boolean(settings && (settings.live || env.adminEmails.includes(user.email)));

  /** Can this person buy, and what will a dollar cost them? */
  router.get("/api/checkout", auth, (req, res) => {
    const enabled = openTo(req.user);
    res.json({
      enabled,
      test: enabled && !settings.live,
      thb_per_usd: enabled ? settings.thbPerUsd : null,
    });
  });

  const choiceSchema = z.union([
    z.object({ pack_id: z.string().max(40) }).strict(),
    z.object({ custom_usd: z.number().finite().positive() }).strict(),
  ]);

  router.post("/api/checkout", auth, perUser(10), async (req, res, next) => {
    try {
      if (!openTo(req.user)) return res.status(503).json({ error: "Checkout isn't open yet." });
      const choice = choiceSchema.safeParse(req.body);
      if (!choice.success) return res.status(400).json({ error: "Pick a pack or enter an amount." });
      const quote = quotePurchase(await loadStore(), choice.data);
      // Back to the address they came from, when it is one of ours.
      const origin = req.get("origin");
      const session = await stripe.createSession(
        sessionParams({
          quote,
          user: req.user,
          siteUrl: origin && originAllowed(origin) ? origin : env.frontendUrl,
          thbPerUsd: settings.thbPerUsd,
        })
      );
      res.json({ url: session.url });
    } catch (err) {
      if (err instanceof PurchaseError) return res.status(400).json({ error: err.message });
      if (err instanceof StripeError) {
        console.error("[checkout] could not open a payment page:", err.message);
        return res.status(502).json({ error: "The payment page couldn't be opened. Nothing was charged." });
      }
      next(err);
    }
  });

  /**
   * Where the buyer lands after paying. Settles the payment too, so credits
   * arrive even when Stripe's own message is late.
   */
  router.get("/api/checkout/:sessionId", auth, perUser(40), async (req, res, next) => {
    try {
      if (!settings || !/^cs_\w{1,200}$/.test(req.params.sessionId)) {
        return res.status(404).json({ error: "Payment not found" });
      }
      const session = await stripe.getSession(req.params.sessionId);
      if (session.metadata?.user_id !== req.user.id) return res.status(404).json({ error: "Payment not found" });
      const result = session.payment_intent ? await sync(stripe, session.payment_intent) : null;
      if (result?.moved) invalidateUser(req.user.id);
      res.json({ paid: Boolean(result && result.owed > 0 && result.moved !== null), credits: result?.owed ?? 0 });
    } catch (err) {
      if (err instanceof StripeError) {
        if (err.httpStatus === 404) return res.status(404).json({ error: "Payment not found" });
        console.error("[checkout] could not check a payment:", err.message);
        return res.status(502).json({ error: "The payment couldn't be checked just now." });
      }
      next(err);
    }
  });

  /** Stripe's messages. Anything but a 2xx makes Stripe send it again later. */
  router.post("/webhooks/stripe", async (req, res) => {
    if (!settings) return res.status(404).json({ error: "Checkout is off" });
    const event = readSignedEvent(req.rawBody, req.get("stripe-signature"), settings.webhookSecret);
    if (!event) return res.status(400).json({ error: "Invalid signature" });
    // Paid sessions, refunds and disputes all name their payment. What the
    // message says about it isn't used: sync asks Stripe for the current state.
    const paymentId = event.data?.object?.payment_intent;
    if (event.livemode !== settings.live || typeof paymentId !== "string") {
      return res.json({ received: true, ignored: true });
    }
    try {
      const result = await sync(stripe, paymentId);
      if (result?.moved) invalidateUser(result.userId);
      res.json({ received: true });
    } catch (err) {
      console.error(`[checkout] ${event.type} for ${paymentId} failed, Stripe will retry:`, err.message);
      res.status(500).json({ error: "Try again later" });
    }
  });

  return router;
}

async function loadCreditStore() {
  const { data, error } = await supabaseAdmin
    .from("app_branding")
    .select("value")
    .eq("key", CREDIT_STORE_KEY)
    .maybeSingle();
  // Never sell at the default prices because the real ones couldn't be read.
  if (error && error.code !== "PGRST116") throw new Error(`credit store: ${error.message}`);
  return parseStoredCreditStore(data?.value);
}

export default checkoutRouter();
