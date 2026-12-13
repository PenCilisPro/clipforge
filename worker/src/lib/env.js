import "dotenv/config";

export const env = {
  // Firebase (auth + Firestore). FIREBASE_SERVICE_ACCOUNT accepts the raw
  // service-account JSON, a base64 encoding of it, or a path to the file.
  // FIREBASE_PROJECT_ID falls back to that account's project_id so the worker
  // still targets the right project when only credentials are set. Do NOT
  // fall back to GOOGLE_CREDENTIALS_JSON — that account is for Google STT
  // (clipforge-v1), a different project from Firebase (clipforge-ai-8326b).
  firebaseProjectId:
    process.env.FIREBASE_PROJECT_ID ??
    safeCredsProjectId(process.env.FIREBASE_SERVICE_ACCOUNT),
  firebaseServiceAccount: process.env.FIREBASE_SERVICE_ACCOUNT,

  // Cloudflare R2 (file storage; replaces Supabase Storage)
  r2AccountId: process.env.R2_ACCOUNT_ID,
  r2AccessKeyId: process.env.R2_ACCESS_KEY_ID,
  r2SecretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  r2Bucket: process.env.R2_BUCKET,

  // Cloudflare Stream (playback delivery; finalized clips are mirrored from
  // R2 into Stream). CLOUDFLARE_STREAM_API_TOKEN needs Stream:Edit. The
  // signing key/token pair enables signed playback URLs; when absent,
  // uploads are requireSignedURLs=false (UID URLs stay unguessable).
  cloudflareAccountId: process.env.CLOUDFLARE_ACCOUNT_ID ?? process.env.R2_ACCOUNT_ID,
  streamApiToken: process.env.CLOUDFLARE_STREAM_API_TOKEN,
  streamSigningKey: process.env.CLOUDFLARE_STREAM_SIGNING_KEY,
  streamSigningToken: process.env.CLOUDFLARE_STREAM_SIGNING_TOKEN,
  redisUrl: process.env.REDIS_URL ?? "redis://127.0.0.1:6379",
  // Keep pipeline jobs serial on the constrained service. Transcription and
  // poster extraction use FFmpeg; video clipping and final rendering happen
  // remotely at the render provider, so concurrent FFmpeg work is
  // unnecessary here.
  concurrency: Math.min(Number(process.env.WORKER_CONCURRENCY ?? 1), 1),
  maxClips: Number(process.env.MAX_CLIPS_PER_VIDEO ?? 6),
  sttLanguage: process.env.STT_LANGUAGE_CODE ?? "en-US",

  rapidapiKey: process.env.RAPIDAPI_KEY,
  rapidapiHost: process.env.RAPIDAPI_HOST,
  rapidapiDownloaderUrl: process.env.RAPIDAPI_DOWNLOADER_URL,

  googleCredentialsPath: process.env.GOOGLE_APPLICATION_CREDENTIALS,
  googleCredentialsJson: process.env.GOOGLE_CREDENTIALS_JSON,
  // Cloud Storage bucket for audio too big to inline in the STT request
  // (Google rejects inline requests over 10 MiB or 60s of audio).
  gcsBucket: process.env.GCS_BUCKET,

  zaiApiKey: process.env.ZAI_API_KEY,
  zaiBaseUrl: process.env.ZAI_API_BASE_URL ?? "https://api.z.ai/api/paas/v4",
  // GLM-4.7-Flash and GLM-4.5-Flash are both free on Z.ai; 4.7 is the newer
  // one. If Z.ai rejects the model name, zai.js falls back to
  // ZAI_FALLBACK_MODEL for the rest of the process (set it to "" to disable).
  zaiModel: process.env.ZAI_MODEL ?? "glm-4.7-flash",
  zaiFallbackModel: process.env.ZAI_FALLBACK_MODEL ?? "glm-4.5-flash",
  // Output budget per z.ai call. When max_tokens is unspecified, GLM's
  // default output cap truncates the multi-candidate JSON the clip
  // intelligence finder/judge stages return — parsing then fails on EVERY
  // video and analysis silently degrades to the placeholder sample clips
  // (the evenly spaced 60/65/70/… virality scores).
  zaiMaxTokens: Number(process.env.ZAI_MAX_TOKENS) || 8192,

  // B-roll stock footage providers (either one works; Pexels preferred)
  pexelsApiKey: process.env.PEXELS_API_KEY,
  pixabayApiKey: process.env.PIXABAY_API_KEY,

  // Render provider. RENDER_PROVIDER pins one ("creatomate" | "shotstack" |
  // "modal" | "local"); unset auto-detects — Creatomate when its key is set
  // (watermark-free on every plan), else Shotstack (stage burns a watermark;
  // legacy fallback only), else Modal when MODAL_RENDER_URL is set (serverless
  // ffmpeg of this repo's own renderer — free-tier compute, no watermark),
  // else local ffmpeg on this machine (no usage limits, no watermark, uses
  // worker CPU).
  renderProvider: process.env.RENDER_PROVIDER,
  creatomateApiKey: process.env.CREATOMATE_API_KEY,
  // Modal render app (modal/modal_render.py): the deployed web endpoint URL
  // and the shared secret both sides send as X-Render-Secret.
  modalRenderUrl: process.env.MODAL_RENDER_URL,
  modalRenderSecret: process.env.MODAL_RENDER_SECRET,
  // Modal yt-dlp downloader (modal/modal_download.py) — the free URL
  // downloader. When set, URL projects download through it and RapidAPI
  // (paid) is demoted to a bot-check fallback.
  modalDownloadUrl: process.env.MODAL_DOWNLOAD_URL,
  // Legacy Shotstack client (kept for in-flight renders from before a swap).
  shotstackApiKey: process.env.SHOTSTACK_API_KEY,
  shotstackEnv: process.env.SHOTSTACK_ENV ?? "stage",
  // Required: renders complete via the provider webhook → backend
  // /webhooks/render → finalize stage. Without it renders can't finish.
  // RENDER_WEBHOOK_* replace the Shotstack-specific names but fall back to
  // them so existing deployments keep working untouched.
  renderWebhookUrl: process.env.RENDER_WEBHOOK_URL ?? process.env.SHOTSTACK_WEBHOOK_URL,
  renderWebhookSecret: process.env.RENDER_WEBHOOK_SECRET ?? process.env.SHOTSTACK_WEBHOOK_SECRET,
  shotstackWebhookUrl: process.env.SHOTSTACK_WEBHOOK_URL,
  shotstackWebhookSecret: process.env.SHOTSTACK_WEBHOOK_SECRET,
  encryptionKey: process.env.ENCRYPTION_KEY,
};

function safeCredsProjectId(json) {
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

export function warnMissing() {
  const checks = {
    FIREBASE_PROJECT_ID: env.firebaseProjectId,
    FIREBASE_SERVICE_ACCOUNT: env.firebaseServiceAccount,
    R2_ACCOUNT_ID: env.r2AccountId,
    R2_ACCESS_KEY_ID: env.r2AccessKeyId,
    R2_SECRET_ACCESS_KEY: env.r2SecretAccessKey,
    R2_BUCKET: env.r2Bucket,
    REDIS_URL: process.env.REDIS_URL,
  };
  for (const [name, value] of Object.entries(checks)) {
    if (!value) console.warn(`[worker] ${name} is not set — worker cannot run.`);
  }
  // [env var names], consequence when all of them are unset
  const optionalWarnings = [
    {
      names: ["MODAL_DOWNLOAD_URL", "RAPIDAPI_KEY"],
      consequence:
        "URL projects cannot be downloaded (set MODAL_DOWNLOAD_URL for the free yt-dlp downloader, or RAPIDAPI_KEY for the paid fallback)",
    },
    {
      names: ["GOOGLE_APPLICATION_CREDENTIALS", "GOOGLE_CREDENTIALS_JSON"],
      consequence: "transcription will fail",
    },
    {
      names: ["GCS_BUCKET"],
      consequence: "videos longer than ~5 minutes cannot be transcribed (Google STT 10 MiB inline limit)",
    },
    { names: ["ZAI_API_KEY"], consequence: "AI analysis falls back to sample clips" },
    {
      names: ["PEXELS_API_KEY", "PIXABAY_API_KEY"],
      consequence: "AI B-roll insertion is disabled (clips render talking-head only)",
    },
    {
      names: ["ENCRYPTION_KEY"],
      consequence: "social publishing will fail",
    },
  ];
  // Cloud-render warnings only apply when a cloud provider is actually in
  // play — RENDER_PROVIDER=local (or no keys configured) renders with ffmpeg
  // on this machine and needs neither API keys nor a webhook.
  const provider =
    String(process.env.RENDER_PROVIDER ?? "").trim().toLowerCase() ||
    (process.env.CREATOMATE_API_KEY
      ? "creatomate"
      : process.env.SHOTSTACK_API_KEY
        ? "shotstack"
        : process.env.MODAL_RENDER_URL
          ? "modal"
          : "local");
  if (provider === "modal") {
    optionalWarnings.push(
      {
        names: ["MODAL_RENDER_URL"],
        consequence: "rendering will fail — deploy modal/modal_render.py and set its web URL",
      },
      {
        names: ["RENDER_WEBHOOK_URL", "SHOTSTACK_WEBHOOK_URL"],
        consequence: "renders will submit but never complete (webhook-only design)",
      }
    );
  } else if (provider !== "local") {
    optionalWarnings.push(
      { names: ["CREATOMATE_API_KEY", "SHOTSTACK_API_KEY"], consequence: "rendering will fail" },
      {
        names: ["RENDER_WEBHOOK_URL", "SHOTSTACK_WEBHOOK_URL"],
        consequence: "renders will submit but never complete (webhook-only design)",
      }
    );
  } else {
    console.info("[worker] rendering locally with ffmpeg — no usage limits, no watermark");
  }
  for (const { names, consequence } of optionalWarnings) {
    const missing = names.every((n) => !process.env[n]);
    if (missing) console.warn(`[worker] ${names.join("|")} not set → ${consequence}.`);
  }
}