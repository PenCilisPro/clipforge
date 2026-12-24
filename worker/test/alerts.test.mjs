// Run with: npm test --workspace worker   (needs no network, Redis or database)
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { test } from "node:test";

const SECRET = "ab".repeat(32);
const { encryptPayload, pushKeys, sendPush } = await import("../src/lib/webpush.js");

test("encryption matches the worked example in RFC 8291, section 5", () => {
  const body = encryptPayload(
    "When I grow up, I want to be a watermelon",
    {
      p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
      auth: "BTBZMqHH6r4Tts7J_aSIgg",
    },
    {
      privateKey: Buffer.from("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", "base64url"),
      salt: Buffer.from("DGv6ra1nlYgDCS1FRnbzlw", "base64url"),
    }
  );
  assert.equal(
    body.toString("base64url"),
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
  );
});

test("the sender signs a token that push services can check", async () => {
  const keys = pushKeys(SECRET);
  const device = crypto.createECDH("prime256v1");
  device.generateKeys();
  let sent;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    sent = { url, ...options };
    return new Response(null, { status: 201 });
  };
  try {
    const status = await sendPush(
      {
        endpoint: "https://web.push.apple.com/abc",
        p256dh: device.getPublicKey().toString("base64url"),
        auth: crypto.randomBytes(16).toString("base64url"),
      },
      { title: "Hi" },
      keys
    );
    assert.equal(status, 201);
  } finally {
    globalThis.fetch = realFetch;
  }
  const [, jwt, k] = sent.headers.Authorization.match(/^vapid t=([^,]+), k=(.+)$/);
  assert.equal(k, keys.publicKey);
  const [head, claims, signature] = jwt.split(".");
  const { aud, exp, sub } = JSON.parse(Buffer.from(claims, "base64url"));
  assert.equal(aud, "https://web.push.apple.com");
  assert.ok(exp > Date.now() / 1000 && exp <= Date.now() / 1000 + 24 * 3600);
  assert.match(sub, /^https:\/\//);
  assert.ok(
    crypto.verify(
      "sha256",
      Buffer.from(`${head}.${claims}`),
      { key: crypto.createPublicKey(keys.signingKey), dsaEncoding: "ieee-p1363" },
      Buffer.from(signature, "base64url")
    )
  );
});

test("the API hands browsers the key the worker signs with", async () => {
  const { pushPublicKey } = await import("../../backend/src/lib/pushDevices.js");
  for (const secret of [SECRET, "01".repeat(32), crypto.randomBytes(32).toString("hex")]) {
    assert.equal(pushPublicKey(secret), pushKeys(secret).publicKey);
  }
  // Never with a missing key or the sample one from the public repo.
  for (const secret of [undefined, "", "0".repeat(64), "abc"]) {
    assert.equal(pushKeys(secret), null);
    assert.equal(pushPublicKey(secret ?? ""), null);
  }
});
