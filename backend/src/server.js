// Must run before any route is registered: sends rejected async handlers
// to the error middleware (Express 4 drops them otherwise).
import "./lib/asyncErrors.js";
import express from "express";
import helmet from "helmet";

import { env, assertCriticalEnv } from "./config/env.js";
import { notFound, errorHandler } from "./middleware/errors.js";
import { apiLimiter, corsPolicy, limitBodyShape, noStore, requestLog } from "./middleware/security.js";
import healthRoutes from "./routes/health.js";
import meRoutes from "./routes/me.js";
import projectRoutes from "./routes/projects.js";
import clipRoutes from "./routes/clips.js";
import scheduleRoutes from "./routes/schedule.js";
import renderWebhook from "./routes/webhooks/shotstack.js";
import socialRoutes from "./routes/social.js";
import adminRoutes from "./routes/admin.js";
import feedbackRoutes from "./routes/feedback.js";
import upgradeRequestRoutes from "./routes/upgrade-requests.js";
import chatRoutes from "./routes/chat.js";
import analyticsRoutes from "./routes/analytics.js";
import pricingRoutes from "./routes/pricing.js";
import musicRoutes from "./routes/music.js";
import brandingRoutes from "./routes/branding.js";
import uploadRoutes from "./routes/uploads.js";
import checkoutRoutes from "./routes/checkout.js";

process.on("unhandledRejection", (err) => {
  console.error("[unhandledRejection]", err);
});
assertCriticalEnv();

const app = express();

app.set("trust proxy", 1);
app.use(helmet());
app.use(corsPolicy);
app.use(requestLog);
app.use(noStore);
// Before the body is read. Render callbacks carry their own secret and arrive
// in bursts from one address, so they are not counted.
app.use((req, res, next) => (req.path.startsWith("/webhooks/") ? next() : apiLimiter(req, res, next)));
app.use(
  express.json({
    limit: "1mb",
    // Stripe signs the exact bytes it sent, so keep them for that one route.
    verify: (req, _res, buf) => {
      if (req.originalUrl.split("?")[0] === "/webhooks/stripe") req.rawBody = buf;
    },
  })
);
app.use(limitBodyShape);

// Webhook receivers must come before any auth middleware.
app.use(renderWebhook);
app.use(checkoutRoutes);

app.use(healthRoutes);
app.use(meRoutes);
app.use(projectRoutes);
app.use(clipRoutes);
app.use(scheduleRoutes);
app.use(socialRoutes);
app.use(adminRoutes);
app.use(feedbackRoutes);
app.use(upgradeRequestRoutes);
app.use(chatRoutes);
app.use(analyticsRoutes);
app.use(pricingRoutes);
app.use(musicRoutes);
app.use(brandingRoutes);
app.use(uploadRoutes);

app.use(notFound);
app.use(errorHandler);

app.listen(env.port, () => {
  console.log(`[clipforge-api] listening on :${env.port}`);
  console.log(`[clipforge-api] CORS origins: ${env.frontendUrls.join(", ")} + this project's Vercel and Northflank frontends`);
});
