// Run with: npm test --workspace backend
// Made-up payments against a stand-in for Stripe: nothing leaves this machine.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

process.env.FRONTEND_URL = "https://app.example.com";
process.env.ADMIN_EMAILS = "admin@example.com";
delete process.env.STRIPE_SECRET_KEY;
delete process.env.STRIPE_WEBHOOK_SECRET;

const { default: express } = await import("express");
const { checkoutSettings, env } = await import("../src/config/env.js");
const { DEFAULT_CREDIT_STORE } = await import("../src/lib/credit-store.js");
const { settleCredits } = await import("../src/lib/credits.js");
const { chargeAmount, moveCredits, PurchaseError, quotePurchase, readPayment, syncPayment } = await import(
  "../src/lib/purchases.js"
);
const { formEncode, readSignedEvent, stripeClient } = await import("../src/lib/stripe.js");
const { checkoutRouter } = await import("../src/routes/checkout.js");

const SECRET = "whsec_madeup";
const DAY = 24 * 60 * 60 * 1000;
const store = structuredClone(DEFAULT_CREDIT_STORE);
store.packs.push({ ...store.packs[0], id: "gone", active: false });

const sign = (body, { secret = SECRET, t = Math.floor(Date.now() / 1000) } = {}) =>
  `t=${t},v1=${crypto.createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;

test("checkout stays off until every setting is right", () => {
  const good = { STRIPE_SECRET_KEY: "sk_live_abc", STRIPE_WEBHOOK_SECRET: SECRET };
  assert.equal(env.checkout, null);
  for (const bad of [
    {},
    { ...good, STRIPE_WEBHOOK_SECRET: "" },
    { ...good, STRIPE_SECRET_KEY: "" },
    { ...good, STRIPE_SECRET_KEY: "pk_live_abc" },
    { ...good, STRIPE_WEBHOOK_SECRET: "change-me" },
    { ...good, CHECKOUT_THB_PER_USD: "free" },
    { ...good, CHECKOUT_THB_PER_USD: "0.03" },
  ]) {
    assert.equal(checkoutSettings(bad), null, JSON.stringify(bad));
  }
  assert.deepEqual(checkoutSettings(good), {
    secretKey: "sk_live_abc", webhookSecret: SECRET, live: true, thbPerUsd: null,
  });
  assert.equal(checkoutSettings({ ...good, STRIPE_SECRET_KEY: "rk_test_a" }).live, false);
  assert.equal(checkoutSettings({ ...good, CHECKOUT_THB_PER_USD: "33.5" }).thbPerUsd, 33.5);
});

test("the server works the price out itself", () => {
  assert.deepEqual(quotePurchase(store, { pack_id: "creator" }), { label: "Creator", credits: 1000, usd: 8 });
  assert.deepEqual(quotePurchase(store, { custom_usd: 5 }), { label: "Custom amount", credits: 500, usd: 5 });
  for (const choice of [{ pack_id: "gone" }, { pack_id: "nope" }, { custom_usd: 2.99 }, { custom_usd: 501 }]) {
    assert.throws(() => quotePurchase(store, choice), PurchaseError, JSON.stringify(choice));
  }
  const event = structuredClone(store);
  event.event = { enabled: true, name: "", ends_at: new Date(Date.now() + DAY).toISOString(), custom_bonus_percent: 10 };
  event.packs[1].event_price = 6;
  assert.equal(quotePurchase(event, { pack_id: "creator" }).usd, 6);
  assert.equal(quotePurchase(event, { custom_usd: 5 }).credits, 550);
  assert.equal(quotePurchase(event, { pack_id: "creator" }, Date.now() + 2 * DAY).usd, 8);
  assert.throws(() => quotePurchase({ ...store, custom_enabled: false }, { custom_usd: 5 }), PurchaseError);

  assert.deepEqual(chargeAmount(8.29, null), { currency: "usd", unit_amount: 829 });
  assert.deepEqual(chargeAmount(3, 35), { currency: "thb", unit_amount: 10500 });
  assert.deepEqual(chargeAmount(8, 32.6), { currency: "thb", unit_amount: 26100 });
});

test("only messages Stripe signed are read", () => {
  const body = Buffer.from('{"id":"evt_1"}');
  assert.equal(readSignedEvent(body, sign(body), SECRET).id, "evt_1");
  assert.equal(readSignedEvent(body, `${sign(body)},v1=${"0".repeat(64)}`, SECRET).id, "evt_1");
  for (const [raw, header] of [
    [body, undefined],
    [body, "nonsense"],
    [body, "t=,v1="],
    [body, sign(body, { secret: "whsec_other" })],
    [body, sign(body, { t: Math.floor(Date.now() / 1000) - 301 })],
    [Buffer.from('{"id":"evt_2"}'), sign(body)],
    [undefined, sign(body)],
  ]) {
    assert.equal(readSignedEvent(raw, header, SECRET), null, String(header));
  }
});

const payment = (over = {}, charge = {}) => ({
  id: "pi_1",
  status: "succeeded",
  amount: 26400,
  currency: "thb",
  metadata: { app: "clipforge", user_id: "u1", credits: "1000" },
  latest_charge: { paid: true, amount: 26400, amount_refunded: 0, disputed: false, ...charge },
  ...over,
});

test("what a payment is worth follows Stripe's own record", () => {
  const owed = (p, d) => readPayment(p, d)?.owed;
  assert.equal(owed(payment()), 1000);
  assert.equal(owed(payment({ status: "processing" })), 0);
  assert.equal(owed(payment({ status: "requires_payment_method", latest_charge: null })), 0);
  assert.equal(owed(payment({}, { amount_refunded: 26400 })), 0);
  assert.equal(owed(payment({}, { amount_refunded: 13200 })), 500);
  assert.equal(owed(payment({}, { amount_refunded: 1 })), 999);
  assert.equal(owed(payment(), [{ status: "needs_response" }]), 0);
  assert.equal(owed(payment(), [{ status: "lost" }]), 0);
  assert.equal(owed(payment(), [{ status: "won" }]), 1000);
  assert.equal(owed(payment(), [{ status: "warning_needs_response" }]), 1000);
  // Someone else's payment in the same Stripe account.
  assert.equal(readPayment(payment({ metadata: {} })), null);
  assert.equal(readPayment(payment({ metadata: { app: "clipforge", user_id: "u1", credits: "x" } })), null);
});

test("a repeat moves nothing, and a refund never takes monthly credits", () => {
  assert.equal(moveCredits(null, 1000, 0), 1000);
  assert.equal(moveCredits({ credits_owed: 1000, credits_given: 1000 }, 1000, 1000), 0);
  assert.equal(moveCredits({ credits_owed: 1000, credits_given: 1000 }, 0, 1000), -1000);
  // 700 were spent before the refund: only 300 can come back...
  assert.equal(moveCredits({ credits_owed: 1000, credits_given: 1000 }, 0, 300), -300);
  // ...and if the refund then falls through, only those 300 are returned.
  assert.equal(moveCredits({ credits_owed: 0, credits_given: 700 }, 1000, 0), 300);
});

test("bought credits survive the monthly refill", () => {
  const now = Date.now();
  const ago = (days) => new Date(now - days * DAY).toISOString();
  const profile = (over) => ({
    credits_remaining: 160, credits_purchased: 100,
    credits_refreshed_at: ago(10), credits_purchased_refill: ago(10), ...over,
  });
  const after = (p, early) => {
    const s = settleCredits(p, 60, now, early);
    return [s.credits_remaining, s.credits_purchased];
  };
  const due = { credits_refreshed_at: ago(31), credits_purchased_refill: ago(31) };
  assert.deepEqual(after(profile()), [160, 100]);
  assert.deepEqual(after(profile(due)), [160, 100]);
  assert.deepEqual(after(profile({ ...due, credits_remaining: 40 })), [100, 40]);
  assert.deepEqual(after(profile({ ...due, credits_remaining: 0 })), [60, 0]);
  assert.deepEqual(after({ credits_remaining: 5, credits_refreshed_at: ago(31) }), [60, 0]);
  // The worker refilled to 60 and charged 20 without knowing about the 100.
  assert.deepEqual(after(profile({ credits_remaining: 40, credits_refreshed_at: ago(0) })), [140, 100]);
  // A day early before a video, for buyers only.
  const nearly = { credits_remaining: 110, credits_refreshed_at: ago(29.5), credits_purchased_refill: ago(29.5) };
  assert.deepEqual(after(profile(nearly)), [110, 100]);
  assert.deepEqual(after(profile(nearly), true), [160, 100]);
  assert.deepEqual(after(profile({ ...nearly, credits_purchased: 0 }), true), [110, 0]);
});

test("Stripe requests are encoded the way it expects", async () => {
  assert.equal(
    decodeURIComponent(formEncode({ a: 1, b: { c: [{ d: "x" }] }, e: undefined, f: null }).toString()),
    "a=1&b[c][0][d]=x"
  );
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ error: { message: "No such session" } }), { status: 404 });
  };
  const err = await stripeClient("sk_test_x", { fetchImpl }).getSession("cs_1/../x").catch((e) => e);
  assert.equal(err.httpStatus, 404);
  assert.equal(calls[0].url, "https://api.stripe.com/v1/checkout/sessions/cs_1%2F..%2Fx");
  assert.equal(calls[0].init.headers.Authorization, "Bearer sk_test_x");
});

// ---- the routes, over HTTP -------------------------------------------------

/** A Stripe with one payment in it, and the balances credits.js would keep. */
function world(settings = { secretKey: "sk_live_x", webhookSecret: SECRET, live: true, thbPerUsd: 33 }) {
  const w = { payment: payment(), disputes: [], sessions: [], balance: 0, records: new Map(), down: false };
  w.stripe = {
    createSession: async (params) => {
      w.sessions.push(params);
      return { url: "https://checkout.stripe.com/c/pay/cs_1" };
    },
    getSession: async () => ({ payment_intent: "pi_1", metadata: { user_id: "u1" } }),
    getPayment: async () => structuredClone(w.payment),
    listDisputes: async () => w.disputes,
  };
  const apply = async ({ id, owed }) => {
    if (w.down) throw new Error("database is out of quota");
    await new Promise((r) => setTimeout(r, 2));
    const record = w.records.get(id);
    const moved = moveCredits(record, owed, w.balance);
    w.balance += moved;
    w.records.set(id, { credits_owed: owed, credits_given: (record?.credits_given ?? 0) + moved });
    return moved;
  };
  const app = express();
  app.use(express.json({ verify: (req, _res, buf) => (req.rawBody = buf) }));
  app.use(
    checkoutRouter({
      settings,
      stripe: w.stripe,
      auth: (req, _res, next) => {
        const id = req.get("x-user") ?? "u1";
        req.user = { id, email: `${id}@example.com` };
        next();
      },
      sync: (stripe, id) => syncPayment(stripe, id, apply),
      loadStore: async () => store,
    })
  );
  w.server = http.createServer(app);
  w.start = () => new Promise((r) => w.server.listen(0, "127.0.0.1", r));
  w.call = async (method, path, body, headers = {}) => {
    const res = await fetch(`http://127.0.0.1:${w.server.address().port}${path}`, {
      method, headers: { "content-type": "application/json", ...headers }, body,
    });
    return { status: res.status, body: await res.json() };
  };
  w.event = (type, over = {}) => {
    const body = JSON.stringify({ type, livemode: true, data: { object: { payment_intent: "pi_1" } }, ...over });
    return w.call("POST", "/webhooks/stripe", body, { "stripe-signature": sign(body) });
  };
  return w;
}

let live, testing, off;
before(async () => {
  live = world();
  testing = world({ secretKey: "sk_test_x", webhookSecret: SECRET, live: false, thbPerUsd: null });
  off = world(null);
  await Promise.all([live.start(), testing.start(), off.start()]);
});
after(() => [live, testing, off].forEach((w) => w.server.close()));

test("with no settings nothing can be bought or credited", async () => {
  assert.deepEqual((await off.call("GET", "/api/checkout")).body, { enabled: false, test: false, thb_per_usd: null });
  assert.equal((await off.call("POST", "/api/checkout", '{"pack_id":"creator"}')).status, 503);
  assert.equal((await off.event("checkout.session.completed")).status, 404);
  assert.equal(off.balance, 0);
});

test("a test key opens checkout for admins only", async () => {
  assert.equal((await testing.call("GET", "/api/checkout")).body.enabled, false);
  assert.equal((await testing.call("POST", "/api/checkout", '{"pack_id":"creator"}')).status, 503);
  const asAdmin = { "x-user": "admin" };
  assert.deepEqual((await testing.call("GET", "/api/checkout", undefined, asAdmin)).body, {
    enabled: true, test: true, thb_per_usd: null,
  });
  assert.equal((await testing.call("POST", "/api/checkout", '{"pack_id":"creator"}', asAdmin)).status, 200);
  // A live-mode message can't credit through test settings, nor the reverse.
  assert.equal((await testing.event("checkout.session.completed")).body.ignored, true);
  assert.equal((await live.event("checkout.session.completed", { livemode: false })).body.ignored, true);
});

test("the payment page is opened with the server's own price", async () => {
  const from = { origin: "https://evil.example" };
  const res = await live.call("POST", "/api/checkout", '{"pack_id":"creator"}', from);
  assert.equal(res.body.url, "https://checkout.stripe.com/c/pay/cs_1");
  const [params] = live.sessions;
  assert.deepEqual(params.line_items[0].price_data.unit_amount, 26400);
  assert.equal(params.line_items[0].price_data.currency, "thb");
  assert.deepEqual(params.payment_intent_data.metadata, { app: "clipforge", user_id: "u1", credits: 1000 });
  assert.ok(params.success_url.startsWith("https://app.example.com/dashboard/billing/credits?paid="));
  for (const body of [
    '{"pack_id":"creator","price":0.01}',
    '{"pack_id":"creator","credits":999999}',
    '{"custom_usd":-5}',
    '{"custom_usd":"5"}',
    "{}",
  ]) {
    assert.equal((await live.call("POST", "/api/checkout", body)).status, 400, body);
  }
  assert.equal(live.sessions.length, 1);
});

test("one payment is credited once, whatever arrives and however often", async () => {
  const body = JSON.stringify({ type: "checkout.session.completed", livemode: true, data: { object: { payment_intent: "pi_1" } } });
  const forged = await live.call("POST", "/webhooks/stripe", body, { "stripe-signature": sign(body, { secret: "whsec_guess" }) });
  assert.equal(forged.status, 400);
  assert.equal(live.balance, 0);

  live.payment.status = "processing";
  await live.event("checkout.session.completed");
  assert.equal(live.balance, 0, "not paid yet");
  live.payment.status = "succeeded";

  live.down = true;
  assert.equal((await live.event("checkout.session.async_payment_succeeded")).status, 500, "so Stripe tries again");
  live.down = false;

  await Promise.all([
    ...Array.from({ length: 10 }, () => live.event("checkout.session.completed")),
    live.call("GET", "/api/checkout/cs_1"),
    live.call("GET", "/api/checkout/cs_1"),
  ]);
  assert.equal(live.balance, 1000);
  assert.deepEqual((await live.call("GET", "/api/checkout/cs_1")).body, { paid: true, credits: 1000 });
  const stranger = await live.call("GET", "/api/checkout/cs_1", undefined, { "x-user": "u2" });
  assert.equal(stranger.status, 404);
});

test("refunds and disputes take credits back once, and a won dispute returns them", async () => {
  live.payment.latest_charge.amount_refunded = 6600;
  await live.event("charge.refunded");
  await live.event("charge.refunded");
  assert.equal(live.balance, 750);
  live.payment.latest_charge.amount_refunded = 0;
  await live.event("refund.failed");
  assert.equal(live.balance, 1000);

  live.payment.latest_charge.disputed = true;
  live.disputes = [{ status: "needs_response" }];
  await live.event("charge.dispute.created");
  assert.equal(live.balance, 0);
  live.disputes = [{ status: "won" }];
  await live.event("charge.dispute.closed");
  await live.event("charge.dispute.created"); // late
  assert.equal(live.balance, 1000);

  live.payment.latest_charge.amount_refunded = 26400;
  await Promise.all([live.event("charge.refunded"), live.event("refund.updated")]);
  assert.equal(live.balance, 0);
  await live.event("checkout.session.completed"); // late
  assert.equal(live.balance, 0);
});
