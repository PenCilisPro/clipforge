// Run with: npm test --workspace backend
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { test } from "node:test";

const { deviceId, isDeviceKey, isPushEndpoint } = await import("../src/lib/pushDevices.js");

test("alerts only go to the browsers' own push services", () => {
  for (const url of [
    "https://fcm.googleapis.com/fcm/send/abc:def",
    "https://web.push.apple.com/QGuQ",
    "https://updates.push.services.mozilla.com/wpush/v2/gAAA",
    "https://wns2-sg2p.notify.windows.com/w/?token=BQYA",
  ]) {
    assert.ok(isPushEndpoint(url), url);
  }
  for (const url of [
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com.evil.com/x",
    "https://evil.com/fcm.googleapis.com",
    "https://evilpush.apple.com.evil.com/",
    "https://xpush.apple.com/",
    "https://fcm.googleapis.com:8443/x",
    "https://user@fcm.googleapis.com/x",
    "http://127.0.0.1:6379/",
    "https://169.254.169.254/",
    "not a url",
    "",
  ]) {
    assert.ok(!isPushEndpoint(url), url);
  }
});

test("a device key must be a point on the curve", () => {
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.generateKeys();
  assert.ok(isDeviceKey(ecdh.getPublicKey().toString("base64url")));
  assert.ok(!isDeviceKey(Buffer.alloc(65, 4).toString("base64url")));
  assert.ok(!isDeviceKey(ecdh.getPublicKey("base64url", "compressed")));
  assert.ok(!isDeviceKey(""));
});

test("one browser is one row, with an id Postgres accepts", () => {
  const id = deviceId("https://web.push.apple.com/a");
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  assert.equal(id, deviceId("https://web.push.apple.com/a"));
  assert.notEqual(id, deviceId("https://web.push.apple.com/b"));
});
