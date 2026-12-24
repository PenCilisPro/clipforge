import { randomUUID } from "node:crypto";
import { Filter } from "firebase-admin/firestore";
import { db } from "./firebase.js";
import { noteCount, noteReads } from "./readMeter.js";
import { guardFirestore, noteFirestoreError, quotaBreakerOpen } from "./quota.js";

/**
 * Supabase-compatible query shim over Cloud Firestore.
 *
 * The worker was written against supabase-js (`from().select().eq()...`).
 * Rather than rewriting every call site, this shim implements the subset of
 * that API the app actually uses, backed by Firestore collections named
 * after the old tables. Worker only — runs with admin credentials.
 *
 * Supported: select (incl. count + single-relation embeds), eq, neq, gt, gte,
 * lt, lte, in, is, not, or (with nested and()), contains, order, limit,
 * range, single, maybeSingle, insert, update, upsert (with onConflict),
 * delete, and rpc("deduct_credits").
 *
 * Notes on fidelity:
 * - Timestamps are stored as ISO strings (as supabase-js serialized them),
 *   so ordering/comparison semantics are unchanged.
 * - Rows without an explicit id get a random UUID, as Postgres gen_random_uuid().
 * - inserts default created_at/updated_at to now, like the old timestamptz
 *   DEFAULT now() columns.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function err(code, message) {
  return { code, message, details: null, hint: null };
}

function nowIso() {
  return new Date().toISOString();
}

/** Supabase `or("a.eq.1,and(b.is.null,c.lt.X)")` → Firestore filter. */
function parseOrFilter(str) {
  // Split on commas that are not inside parentheses.
  const parts = [];
  let depth = 0;
  let cur = "";
  for (const ch of str) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      parts.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur) parts.push(cur);

  const filters = parts.map((part) => {
    const andMatch = part.match(/^and\((.*)\)$/);
    if (andMatch) {
      const inner = andMatch[1]
        .split(/,(?![^(]*\))/)
        .map((c) => parseCondition(c));
      return inner.length === 1 ? inner[0] : Filter.and(...inner);
    }
    return parseCondition(part);
  });
  return filters.length === 1 ? filters[0] : Filter.or(...filters);
}

function parseCondition(cond) {
  const m = cond.match(/^([a-zA-Z0-9_]+)\.(eq|neq|gt|gte|lt|lte|is|in)\.(.*)$/s);
  if (!m) throw new Error(`[firestore-shim] cannot parse or-condition: ${cond}`);
  const [, field, op, rawValue] = m;
  let value = rawValue;
  if (op === "is") value = rawValue === "null" ? null : rawValue;
  else if (rawValue === "null") value = null;
  else if (rawValue === "true") value = true;
  else if (rawValue === "false") value = false;
  else if (/^-?\d+(\.\d+)?$/.test(rawValue)) value = Number(rawValue);
  return toFilter(field, op, value);
}

function toFilter(field, op, value) {
  // Rows live as documents whose id IS the supabase-style `id` column; there
  // is no stored `id` field, so map id filters to the document ID.
  if (field === "id") field = "__name__";
  switch (op) {
    case "eq":
    case "is":
      return Filter.where(field, "==", value);
    case "neq":
      return Filter.where(field, "!=", value);
    case "gt":
      return Filter.where(field, ">", value);
    case "gte":
      return Filter.where(field, ">=", value);
    case "lt":
      return Filter.where(field, "<", value);
    case "lte":
      return Filter.where(field, "<=", value);
    case "in":
      return Filter.where(field, "in", Array.isArray(value) ? value : [value]);
    default:
      throw new Error(`[firestore-shim] unsupported operator: ${op}`);
  }
}

/** Parse `a,b` / `*, clips(title)` / `clips(count)` select strings. */
function parseSelect(selectStr) {
  if (!selectStr) return { embeds: [] };
  const embeds = [];
  for (const part of selectStr.split(",").map((s) => s.trim())) {
    const m = part.match(/^([a-zA-Z0-9_]+)\((.*)\)$/);
    if (m && m[2] !== undefined) embeds.push({ relation: m[1], arg: m[2].trim() });
  }
  return { embeds };
}

// relation → how it links back to the parent, derived from the old schema.
const RELATIONS = {
  clips: { childOf: "project_id" },
  jobs: { childOf: "project_id" },
};

/**
 * Project activity stamp. Any write to a project's clips or jobs bumps
 * projects/{id}.activity_at (debounced, trailing), so GET /api/projects/:id
 * can answer progress polls from cache with a single document read and only
 * re-read clips and jobs when something actually changed.
 */
const ACTIVITY_TABLES = new Set(["clips", "jobs"]);
const ACTIVITY_DEBOUNCE_MS = 1500;
const pendingTouches = new Map();

function touchProjects(table, rows) {
  if (!ACTIVITY_TABLES.has(table)) return;
  for (const row of rows ?? []) {
    const pid = row?.project_id;
    if (!pid || pendingTouches.has(pid)) continue;
    const timer = setTimeout(() => {
      pendingTouches.delete(pid);
      if (quotaBreakerOpen()) return;
      db()
        .collection("projects")
        .doc(String(pid))
        .update({ activity_at: nowIso() })
        .catch((e) => {
          // NOT_FOUND just means the project was deleted meanwhile.
          noteFirestoreError(e);
        });
    }, ACTIVITY_DEBOUNCE_MS);
    timer.unref?.();
    pendingTouches.set(pid, timer);
  }
}

/**
 * Child counts per parent via count() aggregations. A count query costs one
 * read per 1,000 matches, where fetching the children costs one read per
 * child — `projects.select("*, clips(count)")` used to read every clip.
 */
async function countChildren(relation, childOf, parentIds) {
  const counts = new Map();
  const ids = [...parentIds];
  for (let i = 0; i < ids.length; i += 10) {
    await Promise.all(
      ids.slice(i, i + 10).map(async (pid) => {
        const snap = await db().collection(relation).where(childOf, "==", pid).count().get();
        noteCount(relation, snap.data().count);
        counts.set(pid, snap.data().count);
      })
    );
  }
  return counts;
}

class FirestoreQuery {
  constructor(table) {
    this.table = table;
    this.filters = [];
    this.orderSpecs = [];
    this.limitN = null;
    this.rangeFrom = null;
    this.rangeTo = null;
    this.selectStr = "*";
    this.countMode = null; // "exact"
    this.head = false;
    this.singleMode = null; // "single" | "maybeSingle"
    this._mutation = null;
  }

  select(selectStr = "*", opts = {}) {
    if (opts && typeof opts === "object" && opts.count) this.countMode = opts.count;
    this.head = Boolean(opts?.head);
    this.selectStr = selectStr;
    return this;
  }

  _addFilter(field, op, value) {
    this.filters.push({ make: () => toFilter(field, op, value) });
    return this;
  }

  eq(f, v) { return this._addFilter(f, "eq", v); }
  neq(f, v) { return this._addFilter(f, "neq", v); }
  gt(f, v) { return this._addFilter(f, "gt", v); }
  gte(f, v) { return this._addFilter(f, "gte", v); }
  lt(f, v) { return this._addFilter(f, "lt", v); }
  lte(f, v) { return this._addFilter(f, "lte", v); }
  in(f, v) { return this._addFilter(f, "in", v); }
  is(f, v) { return this._addFilter(f, "eq", v); }

  contains(f, v) {
    this.filters.push({ make: () => Filter.where(f, "array-contains", v) });
    return this;
  }

  // `.not("field", "is", null)` → "IS NOT NULL"; negate the operator.
  not(field, op, value) {
    const NEG = { is: "!=", eq: "!=", neq: "==", gt: "<=", gte: "<", lt: ">=", lte: ">" };
    const neg = NEG[op];
    if (!neg) throw new Error(`[firestore-shim] unsupported not(${op})`);
    this.filters.push({ make: () => Filter.where(field, neg, value) });
    return this;
  }

  or(expr) {
    this.filters.push({ make: () => parseOrFilter(expr) });
    return this;
  }

  match(obj) {
    for (const [k, v] of Object.entries(obj)) this.eq(k, v);
    return this;
  }

  order(field, opts = {}) {
    this.orderSpecs.push({ field, ascending: opts.ascending !== false });
    return this;
  }

  limit(n) {
    this.limitN = n;
    return this;
  }

  range(from, to) {
    this.rangeFrom = from;
    this.rangeTo = to;
    return this;
  }

  single() {
    this.singleMode = "single";
    return this;
  }

  maybeSingle() {
    this.singleMode = "maybeSingle";
    return this;
  }

  then(onFulfilled, onRejected) {
    return this._run().then(onFulfilled, onRejected);
  }

  update(patch) {
    this._mutation = { type: "update", patch };
    return this;
  }

  upsert(payload, opts = {}) {
    this._mutation = { type: "upsert", payload, onConflict: opts.onConflict };
    return this;
  }

  insert(payload) {
    this._mutation = { type: "insert", payload };
    return this;
  }

  delete() {
    this._mutation = { type: "delete" };
    return this;
  }

  async _buildConstraints() {
    const list = [];
    for (const f of this.filters) {
      const flt = f.make();
      if (flt) list.push(flt);
    }
    return list;
  }

  async _queryRows(maxFetch = 2000) {
    let q = db().collection(this.table);
    const constraints = await this._buildConstraints();
    if (constraints.length === 1) q = q.where(constraints[0]);
    else if (constraints.length > 1) q = q.where(Filter.and(...constraints));

    for (const o of this.orderSpecs) q = q.orderBy(o.field, o.ascending ? "asc" : "desc");

    const upper = this.rangeTo != null ? this.rangeTo + 1 : this.limitN ?? (this.singleMode && !this._mutation ? 1 : maxFetch);
    q = q.limit(upper);

    const snap = await q.get();
    noteReads(this.table, snap.size);
    let rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (this.rangeFrom != null) rows = rows.slice(this.rangeFrom);
    return rows;
  }

  async _countRows() {
    let q = db().collection(this.table);
    const constraints = await this._buildConstraints();
    if (constraints.length === 1) q = q.where(constraints[0]);
    else if (constraints.length > 1) q = q.where(Filter.and(...constraints));
    const snap = await q.count().get();
    noteCount(this.table, snap.data().count);
    return snap.data().count;
  }

  async _applyEmbeds(rows) {
    const { embeds } = parseSelect(this.selectStr);
    for (const { relation, arg } of embeds) {
      const rel = RELATIONS[relation];
      if (rel?.childOf) {
        // children via <relation>.<childOf> == parent id (or a count embed)
        const parentIds = [...new Set(rows.map((r) => r.id))].filter(Boolean);
        const counts = await countChildren(relation, rel.childOf, parentIds);
        for (const row of rows) {
          row[relation] = [{ count: counts.get(row.id) ?? 0 }];
        }
      } else {
        // foreign-key embed: <singular relation>_id column on the parent
        const fk = `${relation.replace(/s$/, "")}_id`;
        const fkIds = [...new Set(rows.map((r) => r[fk]).filter(Boolean))];
        const byId = new Map();
        for (let i = 0; i < fkIds.length; i += 30) {
          const snap = await db()
            .collection(relation)
            .where("__name__", "in", fkIds.slice(i, i + 30))
            .get();
          noteReads(relation, snap.size);
          for (const d of snap.docs) byId.set(d.id, { id: d.id, ...d.data() });
        }
        for (const row of rows) {
          const target = byId.get(row[fk]);
          row[relation] = target
            ? arg && arg !== "*"
              ? [Object.fromEntries(arg.split(",").map((c) => [c.trim(), target[c.trim()]]))]
              : [target]
            : [];
        }
      }
    }
    return rows;
  }

  async _run() {
    if (this._mutation) {
      // Mutations report failures as { error } like supabase-js; keep that
      // while the quota breaker is open instead of calling Firestore.
      if (quotaBreakerOpen()) {
        return {
          data: null,
          error: err("RESOURCE_EXHAUSTED", "Firestore quota exhausted"),
          status: 503,
          statusText: "Service Unavailable",
        };
      }
      return this._runInner();
    }
    // Reads throw (as before); the guard fails fast while the quota breaker
    // is open and trips it on RESOURCE_EXHAUSTED.
    return guardFirestore(() => this._runInner());
  }

  async _runInner() {
    if (this._mutation) {
      const result = await this._runMutation();
      // Support the `.insert(...).select("id").single()` chain some call
      // sites use: treat post-mutation selects as no-ops on the returned row.
      const chainable = {
        select() { return chainable; },
        single() { return chainable; },
        maybeSingle() { return chainable; },
        then(onFulfilled, onRejected) {
          return Promise.resolve(result).then(onFulfilled, onRejected);
        },
      };
      return chainable;
    }

    if (this.countMode && this.head) {
      const count = await this._countRows();
      return { data: null, error: null, count, status: 200, statusText: "OK" };
    }

    if (this.countMode) {
      const count = await this._countRows();
      const rows = await this._queryRows();
      return { data: rows, error: null, count, status: 200, statusText: "OK" };
    }

    let rows = await this._queryRows();

    if (this.singleMode) {
      if (rows.length === 0) {
        return {
          data: null,
          error: err("PGRST116", "The result contains 0 rows"),
          status: 406,
          statusText: "Not Acceptable",
        };
      }
      rows = rows.slice(0, 1);
    }

    rows = await this._applyEmbeds(rows);
    const data = this.singleMode ? rows[0] ?? null : rows;
    return { data, error: null, status: 200, statusText: "OK" };
  }

  async _runMutation() {
    const { type, patch, payload, onConflict } = this._mutation;
    try {
      if (type === "insert") {
        const rows = Array.isArray(payload) ? payload : [payload];
        const out = [];
        for (const row of rows) {
          const doc = { created_at: nowIso(), updated_at: nowIso(), ...row };
          const id = doc.id && UUID_RE.test(String(doc.id)) ? String(doc.id) : undefined;
          const ref = id
            ? db().collection(this.table).doc(id)
            : db().collection(this.table).doc(randomUUID());
          await ref.set(doc, { merge: false });
          out.push({ id: ref.id, ...doc });
        }
        touchProjects(this.table, out);
        const data = Array.isArray(payload) ? out : out[0];
        return { data, error: null, status: 201, statusText: "Created" };
      }

      if (type === "upsert") {
        const rows = Array.isArray(payload) ? payload : [payload];
        const conflictCols = onConflict
          ? onConflict.split(",").map((c) => c.trim())
          : ["id"];
        const out = [];
        for (const row of rows) {
          const doc = { created_at: nowIso(), updated_at: nowIso(), ...row };
          const id = conflictCols.every((c) => doc[c] != null)
            ? conflictCols.map((c) => String(doc[c])).join("|")
            : randomUUID();
          await db().collection(this.table).doc(id).set(doc, { merge: true });
          out.push({ id, ...doc });
        }
        touchProjects(this.table, out);
        const data = Array.isArray(payload) ? out : out[0];
        return { data, error: null, status: 201, statusText: "Created" };
      }

      if (type === "update") {
        const rows = await this._queryRows();
        const batch = db().batch();
        for (const row of rows) {
          batch.set(
            db().collection(this.table).doc(row.id),
            { ...patch, updated_at: nowIso() },
            { merge: true }
          );
        }
        await batch.commit();
        touchProjects(this.table, rows);
        const data = rows.map((r) => ({ ...r, ...patch }));
        return { data, error: null, status: 200, statusText: "OK" };
      }

      if (type === "delete") {
        const rows = await this._queryRows();
        const batch = db().batch();
        for (const row of rows) batch.delete(db().collection(this.table).doc(row.id));
        await batch.commit();
        touchProjects(this.table, rows);
        return { data: rows, error: null, status: 200, statusText: "OK" };
      }
    } catch (e) {
      if (noteFirestoreError(e)) {
        return {
          data: null,
          error: err("RESOURCE_EXHAUSTED", e.message),
          status: 503,
          statusText: "Service Unavailable",
        };
      }
      return { data: null, error: err("MUTATION_FAILED", e.message), status: 400, statusText: "Bad Request" };
    }
  }
}

/** Stand-in for the old Postgres `deduct_credits(p_user_id, p_amount)` fn. */
async function deductCredits(userId, amount) {
  const ref = db().collection("profiles").doc(userId);
  let result = null;
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    noteReads("profiles", 1); // per attempt: a retried transaction reads again
    const current = Number(snap.data()?.credits_remaining ?? 0);
    if (!snap.exists || current < amount) return;
    const remaining = current - amount;
    tx.update(ref, { credits_remaining: remaining, updated_at: nowIso() });
    result = remaining;
  });
  return result;
}

export function createClient() {
  return {
    from(table) {
      return new FirestoreQuery(table);
    },
    async rpc(fn, args = {}) {
      if (fn === "deduct_credits") {
        const data = await deductCredits(args.p_user_id, args.p_amount);
        return { data, error: data === null ? err("P0002", "insufficient credits") : null };
      }
      throw new Error(`[firestore-shim] unknown rpc: ${fn}`);
    },
  };
}
