import cors from "cors";
import morgan from "morgan";
import rateLimit from "express-rate-limit";
import { env } from "../config/env.js";

/**
 * Which websites may call the API from a browser: FRONTEND_URL, plus the
 * addresses Vercel and Northflank give this project's own frontend. Sign-in is
 * a bearer token the browser never attaches by itself, so no origin gets
 * `credentials`: that also keeps the API closed to cross-site requests (CSRF).
 */
const OWN_FRONTENDS = [
  /^https:\/\/clipforge-frontend-zeta\.vercel\.app$/,
  // Vercel previews: clipforge-frontend-<hash or git-branch>-<team>.vercel.app
  /^https:\/\/clipforge-frontend-[a-z0-9-]+-pencilispros-projects\.vercel\.app$/,
  // Northflank: <port>--frontend--<id>.code.run
  /^https:\/\/[a-z0-9-]+--frontend--[a-z0-9]+\.code\.run$/,
];

export function originAllowed(origin) {
  return env.frontendUrls.includes(origin) || OWN_FRONTENDS.some((re) => re.test(origin));
}

const reported = new Set();
export const corsPolicy = cors({
  maxAge: 600,
  origin: (origin, cb) => {
    // No Origin header: the phone apps, webhooks, OAuth returns, health checks.
    if (!origin || originAllowed(origin)) return cb(null, true);
    if (origin !== "null" && reported.size < 50 && !reported.has(origin)) {
      reported.add(origin);
      console.warn(`[cors] blocked ${JSON.stringify(origin.slice(0, 200))}: add it to FRONTEND_URL if it is yours`);
    }
    cb(null, false);
  },
});

/** Query values that work like passwords must not end up in the logs. */
const PRIVATE_QUERY = /([?&](?:secret|code|state|token|access_token)=)[^&#]*/gi;
export function redactUrl(url) {
  return String(url ?? "").replace(PRIVATE_QUERY, "$1[hidden]");
}
morgan.token("safe-url", (req) => redactUrl(req.originalUrl ?? req.url));
export const requestLog = morgan(":method :safe-url :status :res[content-length] - :response-time ms");

/** Replies hold account data: browsers and proxies must not keep a copy. */
export function noStore(_req, res, next) {
  res.set("Cache-Control", "no-store");
  next();
}

/**
 * Refuse JSON with an absurd number of values. The validator visits every
 * array entry before it reports "too many", so a 1 MB body of tiny entries
 * could use up this small container's memory.
 */
const MAX_BODY_VALUES = 20_000;
export function limitBodyShape(req, res, next) {
  if (!req.body || typeof req.body !== "object") return next();
  const stack = [req.body];
  let seen = 0;
  while (stack.length) {
    for (const value of Object.values(stack.pop())) {
      if (++seen > MAX_BODY_VALUES) return res.status(413).json({ error: "Request is too large" });
      if (value && typeof value === "object") stack.push(value);
    }
  }
  next();
}

const tooMany = { error: "Too many requests. Wait a moment and try again." };

/** Every caller, by IP address. */
export const apiLimiter = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: tooMany,
});

/** Per account, for routes that cost money, storage or CPU. After requireAuth. */
export function perUser(limit, windowMs = 60_000) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: false,
    legacyHeaders: false,
    keyGenerator: (req) => req.user.id,
    message: tooMany,
  });
}
