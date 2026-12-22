/**
 * Copy ClipForge's data from Cloud Firestore to Supabase Postgres.
 *
 * Three steps, run from backend/. Firestore is read once, in `export`; the
 * other two work from the files it writes, so they cost no Firestore reads.
 *
 *   1. export  Count every collection, then save each document to
 *              ./firestore-export/<collection>.jsonl.
 *              Needs FIREBASE_SERVICE_ACCOUNT.
 *   2. check   Compare the saved fields with the Supabase tables and print
 *              SQL for any field that has no column yet. Writes nothing.
 *              Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
 *   3. load    Upsert the saved rows into Supabase, parents first. Safe to
 *              run again: rows are matched on their primary key. Rows that
 *              Postgres refuses are listed in ./firestore-export/failed.jsonl.
 *              Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
 *
 *   node scripts/migrate-firestore-to-supabase.mjs export [--only=projects,clips] [--budget=45000]
 *   node scripts/migrate-firestore-to-supabase.mjs check
 *   node scripts/migrate-firestore-to-supabase.mjs load [--only=...] [--drop-unknown]
 *
 * Firestore's free plan allows 50,000 document reads a day, shared with
 * the live app. `export` counts first (one read per 1,000 documents) and
 * stops before reading if the total is over --budget; run it right after
 * the daily reset (midnight Pacific, 3 PM in Bangkok), and use --only to
 * spread a large export over several days.
 */

import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
import path from "node:path";
import { pathToFileURL } from "node:url";

const OUT_DIR = path.resolve(process.env.EXPORT_DIR ?? "firestore-export");

// Parents before children, so foreign keys hold while loading.
export const TABLES = [
  "profiles",
  "pricing_plans",
  "app_branding",
  "projects",
  "clips",
  "jobs",
  "social_connections",
  "scheduled_posts",
  "feedback",
  "upgrade_requests",
];

// Primary key of each table, and which columns point at another table's id.
const PRIMARY_KEY = { pricing_plans: "plan_key", app_branding: "key" };
const ID_IS_TEXT = new Set(["profiles"]); // Firebase UIDs, kept as they are
const REFERENCES = {
  clips: { project_id: "projects" },
  jobs: { project_id: "projects", clip_id: "clips" },
  scheduled_posts: { clip_id: "clips", social_connection_id: "social_connections" },
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/;

/** Stable UUID for a Firestore document id that isn't one (RFC 4122 v5 layout). */
export function uuidFor(table, docId) {
  const h = createHash("sha1").update(`clipforge:${table}:${docId}`).digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString("hex");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}

/** Firestore value → plain JSON (Timestamps to ISO strings, references to ids). */
export function plain(value) {
  if (value === null || value === undefined) return value ?? null;
  if (Array.isArray(value)) return value.map(plain);
  if (typeof value === "object") {
    if (typeof value.toDate === "function") return value.toDate().toISOString();
    if (typeof value.path === "string" && typeof value.id === "string" && value.firestore) return value.id;
    if (typeof value.latitude === "number" && typeof value.longitude === "number") {
      return { latitude: value.latitude, longitude: value.longitude };
    }
    if (Buffer.isBuffer(value)) return value.toString("base64");
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]));
  }
  return value;
}

/** The Postgres row for one exported document. */
export function toRow(table, docId, data) {
  const row = { ...data };
  const pk = PRIMARY_KEY[table];
  if (pk) {
    if (row[pk] == null) row[pk] = docId;
    // The Firestore layer added an `id` on some writes; these tables have none.
    delete row.id;
  } else if (ID_IS_TEXT.has(table)) {
    row.id = docId;
  } else {
    const own = row.id && UUID_RE.test(String(row.id)) ? String(row.id) : null;
    row.id = own ?? (UUID_RE.test(docId) ? docId : uuidFor(table, docId));
  }
  return row;
}

/**
 * Point a row's references at the ids its parents were loaded with.
 * `aliases` maps table → (document id or stored `id` field → row id), since
 * a child may hold either. Unknown non-UUID values fall back to the same
 * derivation toRow uses for a parent's id.
 */
export function resolveRefs(table, row, aliases = {}) {
  for (const [col, parent] of Object.entries(REFERENCES[table] ?? {})) {
    const v = row[col];
    if (v === undefined) continue;
    if (v === null || v === "") {
      row[col] = null;
      continue;
    }
    const key = String(v);
    const mapped = aliases[parent]?.get(key);
    if (mapped) row[col] = mapped;
    else if (!UUID_RE.test(key)) row[col] = uuidFor(parent, key);
  }
  return row;
}

/** Remember both names a parent document can be referenced by. */
export function addAliases(aliases, table, docId, data, row) {
  if (PRIMARY_KEY[table]) return;
  const map = aliases[table] ?? (aliases[table] = new Map());
  map.set(String(docId), row.id);
  if (data?.id != null) map.set(String(data.id), row.id);
}

/** Postgres type for a field, from the values seen. */
export function inferType(values) {
  const seen = values.filter((v) => v !== null && v !== undefined);
  if (seen.length === 0) return "text";
  if (seen.every((v) => typeof v === "boolean")) return "boolean";
  if (seen.every((v) => typeof v === "number")) {
    return seen.every((v) => Number.isInteger(v)) ? "bigint" : "double precision";
  }
  if (seen.every((v) => typeof v === "string" && ISO_RE.test(v))) return "timestamptz";
  if (seen.every((v) => typeof v === "string")) return "text";
  return "jsonb";
}

function args() {
  const [cmd, ...rest] = process.argv.slice(2);
  const flags = Object.fromEntries(
    rest.map((a) => {
      const m = a.match(/^--([^=]+)(?:=(.*))?$/);
      return m ? [m[1], m[2] ?? true] : [a, true];
    })
  );
  const only = typeof flags.only === "string" ? flags.only.split(",").map((s) => s.trim()) : null;
  for (const t of only ?? []) {
    if (!TABLES.includes(t)) throw new Error(`unknown table in --only: ${t}`);
  }
  return { cmd, flags, tables: only ? TABLES.filter((t) => only.includes(t)) : TABLES };
}

async function readRows(table, aliases = {}) {
  const file = path.join(OUT_DIR, `${table}.jsonl`);
  if (!existsSync(file)) return null;
  const rows = [];
  const rl = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    const { id, data } = JSON.parse(line);
    const row = toRow(table, id, data);
    addAliases(aliases, table, id, data, row);
    rows.push(resolveRefs(table, row, aliases));
  }
  return rows;
}

/** Aliases of every parent table, read from the export files (no Firestore reads). */
async function parentAliases(tables) {
  const aliases = {};
  const parents = new Set(Object.values(REFERENCES).flatMap((r) => Object.values(r)));
  for (const t of TABLES) {
    if (!parents.has(t) || tables.includes(t)) continue;
    await readRows(t, aliases);
  }
  return aliases;
}

// ---------------------------------------------------------------- export --

async function firestore() {
  const { cert, initializeApp } = await import("firebase-admin/app");
  const { getFirestore } = await import("firebase-admin/firestore");
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT is required for export");
  let json = raw.trimStart().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
  if (!json.trimStart().startsWith("{")) json = readFileSync(raw, "utf8");
  initializeApp({ credential: cert(JSON.parse(json)) });
  return getFirestore();
}

async function runExport(tables, flags) {
  const db = await firestore();
  const budget = Number(flags.budget ?? 45_000);
  mkdirSync(OUT_DIR, { recursive: true });

  const counts = {};
  for (const t of tables) {
    const snap = await db.collection(t).count().get();
    counts[t] = snap.data().count;
  }
  const countReads = tables.reduce((n, t) => n + Math.max(1, Math.ceil(counts[t] / 1000)), 0);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  console.log("Documents per collection:", counts);
  console.log(`Reading them all costs about ${total} reads (counting cost ${countReads}).`);
  if (total > budget) {
    console.error(
      `That's over the --budget of ${budget}. Export part of it with --only=..., or raise --budget.`
    );
    process.exitCode = 2;
    return;
  }

  for (const t of tables) {
    const file = path.join(OUT_DIR, `${t}.jsonl`);
    writeFileSync(file, "");
    let last = null;
    let n = 0;
    for (;;) {
      let q = db.collection(t).orderBy("__name__").limit(500);
      if (last) q = q.startAfter(last);
      const page = await q.get();
      if (page.empty) break;
      appendFileSync(
        file,
        page.docs.map((d) => JSON.stringify({ id: d.id, data: plain(d.data()) })).join("\n") + "\n"
      );
      n += page.size;
      last = page.docs[page.docs.length - 1];
      if (page.size < 500) break;
    }
    console.log(`${t}: saved ${n} documents to ${file}`);
  }
}

// ----------------------------------------------------------- check / load --

async function supabase() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
  const { createClient } = await import("@supabase/supabase-js");
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return { client, url, key };
}

/** Column names per table, from PostgREST's own description of the schema. */
async function columns(url, key) {
  const res = await fetch(`${url.replace(/\/+$/, "")}/rest/v1/`, {
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: "application/openapi+json" },
  });
  if (!res.ok) throw new Error(`schema read failed: ${res.status} ${await res.text()}`);
  const spec = await res.json();
  const defs = spec.definitions ?? spec.components?.schemas ?? {};
  return Object.fromEntries(
    Object.entries(defs).map(([t, d]) => [t, new Set(Object.keys(d.properties ?? {}))])
  );
}

export function missingColumns(table, rows, cols) {
  const byField = new Map();
  for (const r of rows) {
    for (const [k, v] of Object.entries(r)) {
      if (cols.has(k)) continue;
      if (!byField.has(k)) byField.set(k, []);
      byField.get(k).push(v);
    }
  }
  return [...byField].map(([field, values]) => ({ field, type: inferType(values), rows: values.length }));
}

async function runCheck(tables) {
  const { url, key } = await supabase();
  const cols = await columns(url, key);
  const sql = [];
  const aliases = await parentAliases(tables);
  for (const t of tables) {
    const rows = await readRows(t, aliases);
    if (!rows) {
      console.log(`${t}: no export file, skipped`);
      continue;
    }
    if (!cols[t]) {
      console.log(`${t}: table not found in Supabase. Run the migrations in supabase/migrations first.`);
      continue;
    }
    const missing = missingColumns(t, rows, cols[t]);
    console.log(`${t}: ${rows.length} rows, ${missing.length} fields without a column`);
    for (const m of missing) {
      console.log(`  ${m.field} (${m.type}, in ${m.rows} rows)`);
      sql.push(`alter table public.${t} add column if not exists ${m.field} ${m.type};`);
    }
  }
  if (sql.length) {
    console.log("\nSQL to add the missing columns (run it in the Supabase SQL editor, then run check again):\n");
    console.log(sql.join("\n"));
    process.exitCode = 3;
  } else {
    console.log("\nEvery field has a column. Ready to load.");
  }
}

async function upsert(client, table, rows) {
  const onConflict = PRIMARY_KEY[table] ?? "id";
  const { error } = await client.from(table).upsert(rows, { onConflict });
  return error;
}

async function runLoad(tables, flags) {
  const { client, url, key } = await supabase();
  const cols = await columns(url, key);
  const failedFile = path.join(OUT_DIR, "failed.jsonl");
  writeFileSync(failedFile, "");
  let failedTotal = 0;
  const aliases = await parentAliases(tables);
  for (const t of tables) {
    let rows = await readRows(t, aliases);
    if (!rows) {
      console.log(`${t}: no export file, skipped`);
      continue;
    }
    if (!cols[t]) {
      console.error(`${t}: table not found in Supabase. Run the migrations in supabase/migrations first.`);
      process.exitCode = 3;
      return;
    }
    const missing = missingColumns(t, rows, cols[t]);
    if (missing.length) {
      if (!flags["drop-unknown"]) {
        console.error(
          `${t}: ${missing.length} fields have no column (${missing.map((m) => m.field).join(", ")}). ` +
            "Run check and add them, or pass --drop-unknown to leave them out."
        );
        process.exitCode = 3;
        return;
      }
      const drop = new Set(missing.map((m) => m.field));
      rows = rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !drop.has(k))));
      console.log(`${t}: leaving out ${[...drop].join(", ")}`);
    }

    let ok = 0;
    let failed = 0;
    for (let i = 0; i < rows.length; i += 200) {
      const batch = rows.slice(i, i + 200);
      const error = await upsert(client, t, batch);
      if (!error) {
        ok += batch.length;
        continue;
      }
      // One bad row fails the whole batch: retry row by row to find it.
      for (const row of batch) {
        const rowError = await upsert(client, t, [row]);
        if (rowError) {
          failed += 1;
          appendFileSync(failedFile, JSON.stringify({ table: t, row, error: rowError.message }) + "\n");
        } else {
          ok += 1;
        }
      }
    }
    failedTotal += failed;
    console.log(`${t}: loaded ${ok}, refused ${failed}`);
  }
  if (failedTotal) {
    console.log(`\n${failedTotal} rows were refused. Each is in ${failedFile} with Postgres's reason.`);
    process.exitCode = 4;
  }
}

async function main() {
  const { cmd, flags, tables } = args();
  if (cmd === "export") return runExport(tables, flags);
  if (cmd === "check") return runCheck(tables);
  if (cmd === "load") return runLoad(tables, flags);
  console.log("Usage: node scripts/migrate-firestore-to-supabase.mjs <export|check|load> [--only=a,b] [--budget=N] [--drop-unknown]");
  process.exitCode = 1;
}

// Run when started as a script (not when imported by a test). Compare file
// URLs, so paths with spaces or Windows drive letters match.
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error(e?.message ?? e);
    process.exitCode = 1;
  });
}
