import crypto from "node:crypto";

/**
 * The four things checkout needs from Stripe, over its plain HTTPS API.
 * https://docs.stripe.com/api
 */
const API = "https://api.stripe.com";
// Pinned, so a change of the account's default version can't change answers.
const API_VERSION = "2024-06-20";

export class StripeError extends Error {
  constructor(message, httpStatus) {
    super(message);
    this.name = "StripeError";
    this.httpStatus = httpStatus;
  }
}

/** { a: { b: [1] } } -> a[b][0]=1, the form encoding Stripe expects. */
export function formEncode(value, prefix = "", out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(value)) {
    const key = prefix ? `${prefix}[${k}]` : k;
    if (v === null || v === undefined) continue;
    if (typeof v === "object") formEncode(v, key, out);
    else out.append(key, String(v));
  }
  return out;
}

export function stripeClient(secretKey, { fetchImpl = fetch } = {}) {
  async function call(method, path, params = {}) {
    const query = formEncode(params).toString();
    const url = method === "GET" && query ? `${API}${path}?${query}` : `${API}${path}`;
    let res;
    try {
      res = await fetchImpl(url, {
        method,
        headers: {
          Authorization: `Bearer ${secretKey}`,
          "Stripe-Version": API_VERSION,
          ...(method === "POST" && { "Content-Type": "application/x-www-form-urlencoded" }),
        },
        body: method === "POST" ? query : undefined,
        signal: AbortSignal.timeout(15_000),
      });
    } catch (e) {
      throw new StripeError(`could not reach Stripe: ${e.message}`, 0);
    }
    const body = await res.json().catch(() => null);
    if (!res.ok || !body) {
      throw new StripeError(body?.error?.message ?? `Stripe answered ${res.status}`, res.status);
    }
    return body;
  }
  const id = encodeURIComponent;
  return {
    createSession: (params) => call("POST", "/v1/checkout/sessions", params),
    getSession: (sessionId) => call("GET", `/v1/checkout/sessions/${id(sessionId)}`),
    getPayment: (paymentId) =>
      call("GET", `/v1/payment_intents/${id(paymentId)}`, { expand: ["latest_charge"] }),
    listDisputes: async (paymentId) =>
      (await call("GET", "/v1/disputes", { payment_intent: paymentId, limit: 10 })).data ?? [],
  };
}

const TOLERANCE_SEC = 300;

/**
 * Check the Stripe-Signature header against the exact bytes received and return
 * the event, or null when Stripe didn't send it (or sent it over 5 min ago).
 * https://docs.stripe.com/webhooks#verify-manually
 */
export function readSignedEvent(rawBody, header, secret, nowSec = Date.now() / 1000) {
  if (!Buffer.isBuffer(rawBody) || typeof header !== "string") return null;
  const parts = header.split(",").map((p) => p.trim().split("="));
  const t = parts.find(([k]) => k === "t")?.[1];
  if (!/^\d+$/.test(t ?? "") || Math.abs(nowSec - Number(t)) > TOLERANCE_SEC) return null;
  const expected = crypto.createHmac("sha256", secret).update(`${t}.`).update(rawBody).digest();
  // Several v1 values are sent while a secret is being replaced.
  const ok = parts.some(([k, v]) => {
    if (k !== "v1" || !/^[0-9a-f]{64}$/.test(v ?? "")) return false;
    return crypto.timingSafeEqual(Buffer.from(v, "hex"), expected);
  });
  if (!ok) return null;
  try {
    return JSON.parse(rawBody.toString("utf8"));
  } catch {
    return null;
  }
}
