import { isQuotaError } from "../lib/quota.js";

export function notFound(req, res) {
  res.status(404).json({ error: "Not found" });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  // Firestore out of quota: answer 503 with a readable message and a
  // Retry-After instead of a 500 and a full gRPC stack trace per request.
  if (isQuotaError(err)) {
    const retryAfter = err.retryAfterSec ?? 60;
    console.error(`[error] ${req.method} ${req.path}: Firestore quota exhausted`);
    res.set("Retry-After", String(retryAfter));
    return res.status(503).json({
      error: "ClipForge is over its database limit right now. Please try again in a few minutes.",
      code: "quota_exhausted",
    });
  }
  console.error("[error]", err);
  const status = err.status ?? 500;
  res.status(status).json({
    error: err.expose ? err.message : "Internal server error",
  });
}
