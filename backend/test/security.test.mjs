// Run with: npm test --workspace backend
import assert from "node:assert/strict";
import http from "node:http";
import { test } from "node:test";

process.env.FRONTEND_URL = "https://app.example.com";
process.env.APP_SECRET = "";
process.env.RENDER_WEBHOOK_SECRET = "dev-insecure-hook";
process.env.SHOTSTACK_WEBHOOK_SECRET = "";

const { default: express } = await import("express");
const { env, isSampleSecret } = await import("../src/config/env.js");
const { isJamendoUrl, isOwnPath, isPublicWebUrl, UPLOAD_LIMITS } = await import("../src/lib/guards.js");
const { connectPageCsp, connectPageHtml, maskEmail } = await import("../src/lib/connectPage.js");
const { corsPolicy, limitBodyShape, noStore, originAllowed, perUser, redactUrl } = await import(
  "../src/middleware/security.js"
);

test("only this project's own websites may call the API", () => {
  for (const origin of [
    "https://app.example.com",
    "https://clipforge-frontend-zeta.vercel.app",
    "https://clipforge-frontend-ifot002cx-pencilispros-projects.vercel.app",
    "https://site--frontend--8m5vrwj46xqb.code.run",
  ]) {
    assert.ok(originAllowed(origin), origin);
  }
  for (const origin of [
    "https://evil.vercel.app",
    "https://clipforge-frontend-evil.vercel.app",
    "https://clipforge-frontend-zeta.vercel.app.evil.com",
    "http://clipforge-frontend-zeta.vercel.app",
    "https://evil.code.run",
    "null",
  ]) {
    assert.ok(!originAllowed(origin), origin);
  }
});

test("video links must point at the public web", () => {
  for (const url of ["https://www.youtube.com/watch?v=abc", "https://youtu.be/abc", "http://vimeo.com/1"]) {
    assert.ok(isPublicWebUrl(url), url);
  }
  for (const url of [
    "http://localhost:6379/",
    "http://127.0.0.1/",
    "http://2130706433/",
    "http://0x7f.1/",
    "http://[::1]/",
    "http://169.254.169.254/latest/meta-data",
    "http://redis.internal/",
    "http://redis/",
    "https://user:pass@example.com/",
    "file:///etc/passwd",
    "not a link",
  ]) {
    assert.ok(!isPublicWebUrl(url), url);
  }
});

test("music links must be Jamendo's", () => {
  assert.ok(isJamendoUrl("https://prod-1.storage.jamendo.com/?trackid=1"));
  for (const url of ["https://eviljamendo.com/a", "https://jamendo.com.evil.com/a", "http://jamendo.com/a", ""]) {
    assert.ok(!isJamendoUrl(url), url);
  }
});

test("uploads stay inside the user's own folder", () => {
  assert.ok(isOwnPath("u1/video.mp4", "u1"));
  assert.ok(isOwnPath("u1/music/a.mp3", "u1", "music/"));
  for (const path of ["u2/video.mp4", "u1/../u2/video.mp4", "u1//x", "u1/", "u1", "u1/a\\b", "u1/a\nb", null]) {
    assert.ok(!isOwnPath(path, "u1"), String(path));
  }
  assert.ok(!UPLOAD_LIMITS.image.types.test("image/svg+xml"));
  assert.ok(!UPLOAD_LIMITS.attachment.types.test("text/html"));
});

test("sample secrets are replaced by random ones", () => {
  for (const value of ["", undefined, "change-me", "dev-insecure-hook", "<your secret>"]) {
    assert.ok(isSampleSecret(value));
  }
  assert.ok(!isSampleSecret("f3b1c0"));
  assert.match(env.appSecret, /^[0-9a-f]{64}$/);
  assert.match(env.renderWebhookSecret, /^[0-9a-f]{64}$/);
});

test("secrets in addresses stay out of the logs", () => {
  assert.equal(redactUrl("/webhooks/render?secret=abc&clip=1"), "/webhooks/render?secret=[hidden]&clip=1");
  assert.equal(redactUrl("/cb?code=abc&state=def"), "/cb?code=[hidden]&state=[hidden]");
  assert.equal(redactUrl("/api/projects?page=2"), "/api/projects?page=2");
});

test("the connect page escapes names and hides the full email", () => {
  const html = connectPageHtml({
    platform: "youtube",
    channel: "<script>alert(1)</script>",
    account: maskEmail("someone@example.com"),
    ticket: '"><img>',
  });
  assert.ok(!html.includes("<script>") && !html.includes("<img>"));
  assert.ok(html.includes("so•••@example.com") && !html.includes("someone@"));
  assert.match(connectPageCsp("https://app.example.com/x"), /form-action 'self' https:\/\/app\.example\.com clipforge:/);
});

test("requests are limited in shape and number", async (t) => {
  const app = express();
  app.use(corsPolicy, noStore, express.json({ limit: "1mb" }), limitBodyShape);
  app.use((req, _res, next) => {
    req.user = { id: req.get("x-user") ?? "u1" };
    next();
  });
  app.post("/shape", (_req, res) => res.json({ ok: true }));
  app.get("/limited", perUser(2), (_req, res) => res.json({ ok: true }));
  const server = http.createServer(app).listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (body) =>
    fetch(`${base}/shape`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  const fine = await post({ words: Array(5000).fill({ text: "a" }) });
  assert.equal(fine.status, 200);
  assert.equal(fine.headers.get("cache-control"), "no-store");
  assert.equal((await post(Array(30_000).fill(1))).status, 413);

  const get = (user) => fetch(`${base}/limited`, { headers: { "x-user": user } }).then((r) => r.status);
  assert.deepEqual([await get("a"), await get("a"), await get("a"), await get("b")], [200, 200, 429, 200]);
});
