import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, Filter, FieldValue } from "firebase-admin/firestore";
import { readFileSync } from "node:fs";
import { FIRESTORE_CLIENT_CONFIG } from "./quota.js";
import { env } from "./env.js";

/**
 * Firebase Admin bootstrap (Firestore). Credentials come from
 * FIREBASE_SERVICE_ACCOUNT — either the raw service-account JSON, a base64
 * encoding of it, or a path to the .json file.
 */
function initAdmin() {
  if (getApps().length) return getApps()[0];
  const raw = env.firebaseServiceAccount;
  if (!raw) {
    // Degraded mode: worker still boots so queue plumbing works, but
    // Firestore calls will fail until credentials are provided.
    return initializeApp({ projectId: env.firebaseProjectId ?? "missing" });
  }
  let json = raw;
  if (!raw.trimStart().startsWith("{")) {
    try {
      json = Buffer.from(raw, "base64").toString("utf8");
    } catch {
      json = raw;
    }
  }
  let creds;
  try {
    creds = JSON.parse(json);
  } catch {
    creds = JSON.parse(readFileSync(json, "utf8"));
  }
  return initializeApp({
    credential: cert(creds),
    projectId: env.firebaseProjectId ?? creds.project_id,
  });
}

let _db;
export function db() {
  if (!_db) {
    initAdmin();
    _db = getFirestore();
    // Stop the client retrying RESOURCE_EXHAUSTED for ~17 s per call: a quota
    // error must come back at once so the breaker in quota.js can trip.
    // firebase-admin drops unknown settings, so merge it in before first use.
    try {
      _db.settings({ clientConfig: FIRESTORE_CLIENT_CONFIG });
    } catch (e) {
      console.warn("[firebase] could not apply Firestore retry config:", e.message);
    }
  }
  return _db;
}

export { Filter, FieldValue };
