import { createClient as createFirestoreClient } from "./firestore.js";

/**
 * The app's data client. Same supabase-js builder API everywhere
 * (from/select/eq/insert/update/upsert/delete/rpc), backed by one of:
 *
 *  - Supabase Postgres, when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are
 *    set. No daily read limit on the free plan.
 *  - Cloud Firestore through the compatibility layer in ./firestore.js
 *    otherwise (the setup ClipForge ran on until now).
 *
 * Runs with admin privileges: the service-role key bypasses row policies,
 * and call sites are trusted (backend + worker only).
 */
const SUPABASE_URL = process.env.SUPABASE_URL?.trim();
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

export const usingPostgres = Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);
if (!usingPostgres && (SUPABASE_URL || SUPABASE_SERVICE_ROLE_KEY)) {
  console.error(
    `[db] ${SUPABASE_URL ? "SUPABASE_SERVICE_ROLE_KEY" : "SUPABASE_URL"} is missing, ` +
      "so the data stays on Cloud Firestore. Set both to use Supabase."
  );
}

async function makeClient() {
  if (!usingPostgres) return createFirestoreClient();
  // Loaded only when configured, so a Firestore deployment never needs it.
  const { createClient } = await import("@supabase/supabase-js");
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export const supabaseAdmin = await makeClient();
console.log(`[db] data store: ${usingPostgres ? "Supabase Postgres" : "Cloud Firestore"}`);
