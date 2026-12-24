import crypto from "node:crypto";

/**
 * Browser alerts (Web Push), free and without an account anywhere: the browser
 * gives us an address at its own push service (Google, Apple, Mozilla or
 * Microsoft) and we send it an encrypted message. RFC 8291 (encryption) and
 * RFC 8292 (who is sending), with Node's own crypto.
 */

const CURVE = "prime256v1";
const SAMPLE_KEY = /^0{64}$/;
const hkdf = (key, salt, info, length) =>
  Buffer.from(crypto.hkdfSync("sha256", key, salt, Buffer.from(info), length));

/**
 * The key pair that identifies ClipForge to push services, made from
 * ENCRYPTION_KEY so there is nothing extra to set up. Null without a real key.
 * Must match backend/src/lib/pushDevices.js. If ENCRYPTION_KEY ever changes,
 * each browser signs up again the next time it opens the dashboard.
 */
export function pushKeys(secret = process.env.ENCRYPTION_KEY) {
  if (!/^[0-9a-f]{64}$/i.test(secret ?? "") || SAMPLE_KEY.test(secret)) return null;
  const ecdh = crypto.createECDH(CURVE);
  ecdh.setPrivateKey(hkdf(Buffer.from(secret, "hex"), "", "clipforge web push v1", 32));
  const publicKey = ecdh.getPublicKey();
  return {
    publicKey: publicKey.toString("base64url"),
    signingKey: crypto.createPrivateKey({
      format: "jwk",
      key: {
        kty: "EC",
        crv: "P-256",
        x: publicKey.subarray(1, 33).toString("base64url"),
        y: publicKey.subarray(33).toString("base64url"),
        d: ecdh.getPrivateKey().toString("base64url").padStart(43, "A"),
      },
    }),
  };
}

/** One encrypted aes128gcm record. `fixed` lets the test replay RFC 8291's example. */
export function encryptPayload(text, { p256dh, auth }, fixed = {}) {
  const device = Buffer.from(p256dh, "base64url");
  const ecdh = crypto.createECDH(CURVE);
  if (fixed.privateKey) ecdh.setPrivateKey(fixed.privateKey);
  else ecdh.generateKeys();
  const sender = ecdh.getPublicKey();
  const salt = fixed.salt ?? crypto.randomBytes(16);

  const info = Buffer.concat([Buffer.from("WebPush: info\0"), device, sender]);
  const ikm = hkdf(ecdh.computeSecret(device), Buffer.from(auth, "base64url"), info, 32);
  const cipher = crypto.createCipheriv(
    "aes-128-gcm",
    hkdf(ikm, salt, "Content-Encoding: aes128gcm\0", 16),
    hkdf(ikm, salt, "Content-Encoding: nonce\0", 12)
  );
  const recordSize = Buffer.alloc(4);
  recordSize.writeUInt32BE(4096);
  return Buffer.concat([
    salt,
    recordSize,
    Buffer.from([sender.length]),
    sender,
    cipher.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), // 2 = last record
    cipher.final(),
    cipher.getAuthTag(),
  ]);
}

/** Push services want a web address to contact if a sender misbehaves. */
function contactUrl() {
  const first = (process.env.FRONTEND_URL ?? "").split(",")[0].trim();
  return /^https:\/\/[^/]+\.[^/]+/.test(first) ? first : "https://clipforge-frontend-zeta.vercel.app";
}

// Apple asks senders not to make a new token more than once an hour.
const tokens = new Map();
function authorization(endpoint, keys) {
  const audience = new URL(endpoint).origin;
  const now = Math.floor(Date.now() / 1000);
  let token = tokens.get(audience);
  if (!token || token.exp - now < 3600 || token.publicKey !== keys.publicKey) {
    const exp = now + 12 * 3600;
    const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: audience, exp, sub: contactUrl() })}`;
    const signature = crypto
      .sign("sha256", Buffer.from(unsigned), { key: keys.signingKey, dsaEncoding: "ieee-p1363" })
      .toString("base64url");
    token = { exp, publicKey: keys.publicKey, jwt: `${unsigned}.${signature}` };
    tokens.set(audience, token);
  }
  return `vapid t=${token.jwt}, k=${keys.publicKey}`;
}

/** Send one alert to one browser. Returns the push service's HTTP status. */
export async function sendPush(device, message, keys) {
  const res = await fetch(device.endpoint, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
    headers: {
      Authorization: authorization(device.endpoint, keys),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: String(24 * 3600), // a phone that is off gets it within a day, or never
      Urgency: "high",
    },
    body: encryptPayload(JSON.stringify(message), device),
  });
  await res.body?.cancel();
  return res.status;
}
