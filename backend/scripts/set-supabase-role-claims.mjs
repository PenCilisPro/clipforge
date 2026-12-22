/**
 * Give every existing Firebase Auth user the custom claim
 * role = "authenticated", which Supabase's Firebase Auth integration needs
 * before row policies let the browser read that user's rows.
 *
 * Optional: the backend also sets it on each user's next API call
 * (middleware/auth.js). Running this first just saves that one extra
 * token refresh per user. Other claims (admin) are kept.
 *
 *   node scripts/set-supabase-role-claims.mjs          # lists what would change
 *   node scripts/set-supabase-role-claims.mjs --write  # sets the claims
 *
 * Needs FIREBASE_SERVICE_ACCOUNT. Uses Firebase Auth only, not Firestore,
 * so it costs no Firestore reads.
 */
import { cert, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { readFileSync } from "node:fs";

const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!raw) {
  console.error("FIREBASE_SERVICE_ACCOUNT is required");
  process.exit(1);
}
let json = raw.trimStart().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
if (!json.trimStart().startsWith("{")) json = readFileSync(raw, "utf8");
initializeApp({ credential: cert(JSON.parse(json)) });

const write = process.argv.includes("--write");
const auth = getAuth();
let pageToken;
let total = 0;
let changed = 0;
do {
  const page = await auth.listUsers(1000, pageToken);
  for (const user of page.users) {
    total += 1;
    const claims = user.customClaims ?? {};
    if (claims.role === "authenticated") continue;
    changed += 1;
    if (write) await auth.setCustomUserClaims(user.uid, { ...claims, role: "authenticated" });
  }
  pageToken = page.pageToken;
} while (pageToken);

console.log(
  write
    ? `Set role = "authenticated" on ${changed} of ${total} users.`
    : `${changed} of ${total} users need role = "authenticated". Run again with --write to set it.`
);
