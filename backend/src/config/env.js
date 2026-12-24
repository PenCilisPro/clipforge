import "dotenv/config";
import crypto from "node:crypto";

function required(name, fallback = undefined) {
  const value = process.env[name] ?? fallback;
  if (!value) {
    // Don't crash the process for optional integrations — log loudly instead.
    console.warn(`[env] Missing ${name} — related features will be disabled.`);
    return undefined;
  }
  return value;
}

/** The sample values from .env.example and this public repo protect nothing. */
export const isSampleSecret = (v) => !v || /^(change-me|dev-insecure|<)/i.test(v);

/**
 * A secret that must be real. When it is missing or still a sample value, use
 * a random one until the next restart: what depends on it then fails closed,
 * instead of accepting a value anyone can read on GitHub.
 */
function secret(name, ...values) {
  const value = values.find((v) => v);
  if (!isSampleSecret(value)) return value;
  console.warn(`[security] ${name} is not set to a real value: using a random one until the next restart.`);
  return crypto.randomBytes(32).toString("hex");
}

function credsProjectId(json) {
  if (!json) return undefined;
  try {
    return JSON.parse(json).project_id;
  } catch {
    try {
      return JSON.parse(Buffer.from(json, "base64").toString("utf8")).project_id;
    } catch {
      return undefined;
    }
  }
}

/**
 * Settings for selling credits through Stripe, or null, which keeps checkout
 * off. Both the key and the webhook secret are needed: without the second one
 * people could pay and never get their credits.
 */
export function checkoutSettings(vars) {
  const secretKey = vars.STRIPE_SECRET_KEY?.trim();
  const webhookSecret = vars.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secretKey && !webhookSecret) return null;
  const off = (why) => {
    console.warn(`[checkout] off: ${why}`);
    return null;
  };
  const mode = /^(?:sk|rk)_(live|test)_\w+$/.exec(secretKey ?? "")?.[1];
  if (!mode) return off("STRIPE_SECRET_KEY must be a Stripe secret or restricted key");
  if (!/^whsec_\S+$/.test(webhookSecret ?? "")) return off("STRIPE_WEBHOOK_SECRET must start with whsec_");

  // Prices are kept in dollars. With a rate, buyers are charged in baht, which
  // PromptPay and Thai debit cards need.
  const rawRate = vars.CHECKOUT_THB_PER_USD?.trim();
  const thbPerUsd = rawRate ? Number(rawRate) : null;
  if (rawRate && !(thbPerUsd >= 10 && thbPerUsd <= 100)) {
    return off("CHECKOUT_THB_PER_USD must be baht for one dollar, such as 33");
  }
  return { secretKey, webhookSecret, live: mode === "live", thbPerUsd };
}

export const env = {
  port: Number(process.env.PORT ?? 4000),
  backendUrl: required("BACKEND_URL", "http://localhost:4000"),
  // FRONTEND_URL may list several allowed origins (comma-separated). A
  // trailing slash on the configured value silently broke CORS matching, so
  // every entry is trimmed and slash-stripped.
  frontendUrls: (required("FRONTEND_URL", "http://localhost:3000") ?? "")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean),
  frontendUrl: (required("FRONTEND_URL", "http://localhost:3000") ?? "")
    .split(",")[0]
    .trim()
    .replace(/\/+$/, ""),

  // Firebase (auth + Firestore). FIREBASE_SERVICE_ACCOUNT accepts the raw
  // service-account JSON, a base64 encoding of it, or a path to the file.
  // FIREBASE_PROJECT_ID falls back to that account's project_id so the API
  // isn't degraded when only credentials are configured. Do NOT fall back to
  // GOOGLE_CREDENTIALS_JSON — that account is for Google STT (clipforge-v1),
  // a different project from Firebase (clipforge-ai-8326b).
  firebaseProjectId: required(
    "FIREBASE_PROJECT_ID",
    credsProjectId(process.env.FIREBASE_SERVICE_ACCOUNT)
  ),
  firebaseServiceAccount: required("FIREBASE_SERVICE_ACCOUNT"),

  // Cloudflare R2 (file storage; replaces Supabase Storage)
  r2AccountId: required("R2_ACCOUNT_ID"),
  r2AccessKeyId: required("R2_ACCESS_KEY_ID"),
  r2SecretAccessKey: required("R2_SECRET_ACCESS_KEY"),
  r2Bucket: required("R2_BUCKET"),
  r2PublicBaseUrl: required("R2_PUBLIC_BASE_URL"),

  // Cloudflare Stream (playback delivery; worker mirrors finalized clips from
  // R2 into Stream). Optional — playback falls back to R2 presigned URLs.
  cloudflareAccountId: process.env.CLOUDFLARE_ACCOUNT_ID ?? process.env.R2_ACCOUNT_ID,
  streamApiToken: process.env.CLOUDFLARE_STREAM_API_TOKEN,
  streamSigningKey: process.env.CLOUDFLARE_STREAM_SIGNING_KEY,
  streamSigningToken: process.env.CLOUDFLARE_STREAM_SIGNING_TOKEN,

  redisUrl: required("REDIS_URL", "redis://127.0.0.1:6379"),
  appSecret: secret("APP_SECRET", process.env.APP_SECRET),
  // Shared secret the worker appends to every render's webhook URL. Falls
  // back to the legacy Shotstack-specific name for existing deployments.
  // backend/start.sh makes one for both halves when neither is set.
  renderWebhookSecret: secret(
    "RENDER_WEBHOOK_SECRET",
    process.env.RENDER_WEBHOOK_SECRET,
    process.env.SHOTSTACK_WEBHOOK_SECRET
  ),
  encryptionKey: process.env.ENCRYPTION_KEY ?? "",

  // Admin allowlist (comma-separated). These emails can access /api/admin/*.
  adminEmails: (process.env.ADMIN_EMAILS ?? "pencilmacro@gmail.com,taratip.pae@gmail.com")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean),

  metaAppId: process.env.META_APP_ID,
  metaAppSecret: process.env.META_APP_SECRET,
  youtubeClientId: process.env.YOUTUBE_CLIENT_ID,
  youtubeClientSecret: process.env.YOUTUBE_CLIENT_SECRET,
  tiktokClientKey: process.env.TIKTOK_CLIENT_KEY,
  tiktokClientSecret: process.env.TIKTOK_CLIENT_SECRET,

  // Jamendo music catalog (background music picker)
  jamendoClientId: process.env.JAMENDO_CLIENT_ID,

  // AI enhancements from the clip editor (b-roll + music picking), mirroring
  // the worker's integrations.
  zaiApiKey: process.env.ZAI_API_KEY,
  zaiBaseUrl: process.env.ZAI_API_BASE_URL ?? "https://api.z.ai/api/paas/v4",
  zaiModel: process.env.ZAI_MODEL ?? "glm-4.5-flash",

  // Chat assistant — separate credentials/model so the chat bot can run on
  // its own GLM key without touching the pipeline AI (falls back to ZAI_*).
  chatApiKey: process.env.CHAT_API_KEY ?? process.env.ZAI_API_KEY,
  chatBaseUrl:
    process.env.CHAT_API_BASE_URL ??
    process.env.ZAI_API_BASE_URL ??
    "https://api.z.ai/api/paas/v4",
  chatModel: process.env.CHAT_MODEL ?? "glm-4.5-flash",
  // Vision model used when a chat message carries images (GLM-4.5V family).
  chatVisionModel: process.env.CHAT_VISION_MODEL ?? "glm-4.5v",
  pexelsApiKey: process.env.PEXELS_API_KEY,
  pixabayApiKey: process.env.PIXABAY_API_KEY,

  // Checkout for credit packs. Null until both Stripe values are set.
  checkout: checkoutSettings(process.env),
};

export function assertCriticalEnv() {
  // FIREBASE_PROJECT_ID is satisfied via the GOOGLE_CREDENTIALS_JSON fallback,
  // so only flag it when neither variable resolves to a project id.
  const checks = [
    ["FIREBASE_PROJECT_ID", env.firebaseProjectId],
    ["FIREBASE_SERVICE_ACCOUNT", env.firebaseServiceAccount],
    ["REDIS_URL", env.redisUrl],
    ["R2_ACCOUNT_ID", env.r2AccountId],
    ["R2_ACCESS_KEY_ID", env.r2AccessKeyId],
    ["R2_SECRET_ACCESS_KEY", env.r2SecretAccessKey],
    ["R2_BUCKET", env.r2Bucket],
    ["R2_PUBLIC_BASE_URL", env.r2PublicBaseUrl],
  ];
  for (const [key, value] of checks) {
    if (!value) {
      console.warn(`[env] ${key} is not set — API will start in degraded mode.`);
    }
  }
  if (/^(.)\1*$/.test(env.encryptionKey)) {
    console.warn("[security] ENCRYPTION_KEY is the sample value: connected social accounts are not really encrypted.");
  }
  if (!process.env.ADMIN_EMAILS) {
    console.warn("[security] ADMIN_EMAILS is not set: using the list in the public code.");
  }
}
