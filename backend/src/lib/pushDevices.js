import crypto from "node:crypto";
import { env } from "../config/env.js";

/**
 * The public half of ClipForge's push key. Browsers need it to accept alerts
 * from us. Derived exactly like worker/src/lib/webpush.js, which does the
 * sending. Null when ENCRYPTION_KEY is missing or still the sample value.
 */
export function pushPublicKey(secret = env.encryptionKey) {
  if (!/^[0-9a-f]{64}$/i.test(secret ?? "") || /^0{64}$/.test(secret)) return null;
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.setPrivateKey(
    Buffer.from(crypto.hkdfSync("sha256", Buffer.from(secret, "hex"), "", "clipforge web push v1", 32))
  );
  return ecdh.getPublicKey().toString("base64url");
}

/**
 * The worker sends a request to this address, so it must belong to a real
 * browser push service and not to, say, a machine on our private network.
 */
const PUSH_SERVICES = [
  /^fcm\.googleapis\.com$/, // Chrome, Edge on Android, Samsung Internet
  /\.push\.apple\.com$/, // Safari and iPhone Home Screen apps
  /\.push\.services\.mozilla\.com$/, // Firefox
  /\.notify\.windows\.com$/, // Edge
];
export function isPushEndpoint(raw) {
  try {
    const url = new URL(raw);
    return (
      url.protocol === "https:" &&
      !url.port &&
      !url.username &&
      !url.password &&
      PUSH_SERVICES.some((re) => re.test(url.hostname))
    );
  } catch {
    return false;
  }
}

/** True for a point on the curve browsers use; anything else can't be encrypted to. */
export function isDeviceKey(raw) {
  try {
    const key = Buffer.from(raw, "base64url");
    return key.length === 65 && crypto.ECDH.convertKey(key, "prime256v1").length === 65;
  } catch {
    return false;
  }
}

/** One row per browser: the same address always gets the same id. */
export function deviceId(endpoint) {
  const hex = crypto.createHash("sha256").update(endpoint).digest("hex");
  return hex.slice(0, 32).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}
