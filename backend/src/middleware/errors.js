import { isQuotaError } from "../lib/quota.js";

export function notFound(req, res) {
  res.status(404).json({ error: "Not found" });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  // A handler that already started its response can only be cut off.
  if (res.headersSent) return next(err);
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
  if (err?.code === "FIRESTORE_TIMEOUT") {
    console.error(`[error] ${req.method} ${req.path}: Firestore didn't answer within ${err.timeoutMs} ms`);
  } else if (err.status >= 400 && err.status < 500) {
    // A bad request: the parser's error object carries the whole body, so log
    // one line instead of what the user sent.
    console.warn(`[error] ${req.method} ${req.path}: ${err.status} ${err.type ?? err.name}`);
  } else {
    console.error("[error]", err);
  }
  const status = err.status ?? 500;
  res.status(status).json({
    error: err.expose ? err.message : "Internal server error",
  });
}
