// GET  /api/sync?since=T   -> progress keys changed after T (server time), incl. deletions, each with its version
// POST /api/sync {set: {key: value}, del: [key], base: {key: version}}  -> stores this device's changes
// Progress is the trainer's own browser storage (keys "toefl.*" and "ielts.*"), mirrored per account.
// `base` is the version of each key the device last saw. If another device has stored a newer one, the key is
// not overwritten: it comes back under `conflicts`, the browser merges both (src/merge.ts) and sends it again.
import { assertSameOrigin, handle, HttpError, json, now, readJson } from '../_lib/app';
import { requireAuth } from '../_lib/session';

const KEY = /^(toefl|ielts)\.[A-Za-z0-9_.\-]{1,80}$/;
const MAX_VALUE = 1_000_000;
const MAX_BODY = 4_000_000;
const MAX_KEYS = 300;
/** Everything one account may store (characters). Heavy use stays well below 3 million. */
export const MAX_TOTAL = 12_000_000;

interface Row { k: string; v: string; deleted: number; updated_at: number }

export const onRequestGet = handle(async ({ request, env }) => {
  const { user } = await requireAuth(env, request);
  const since = Math.max(0, Number(new URL(request.url).searchParams.get('since')) || 0);
  const t = now();
  const rows = await env.DB.prepare('SELECT k, v, deleted, updated_at FROM progress WHERE user_id = ? AND updated_at > ?')
    .bind(user.id, since)
    .all<Row>();
  const set: Record<string, string> = {};
  const del: string[] = [];
  const at: Record<string, number> = {};
  for (const r of rows.results) {
    at[r.k] = r.updated_at;
    if (r.deleted) del.push(r.k);
    else set[r.k] = r.v;
  }
  return json({ ok: true, now: t, set, del, at });
});

export const onRequestPost = handle(async ({ request, env }) => {
  assertSameOrigin(request);
  const { user } = await requireAuth(env, request);
  const body = await readJson<{ set?: unknown; del?: unknown; base?: unknown }>(request, MAX_BODY);
  const set = body.set && typeof body.set === 'object' ? (body.set as Record<string, unknown>) : {};
  const del = Array.isArray(body.del) ? body.del : [];
  // Pages opened before this version send no base; their writes are taken as they are.
  const base = body.base && typeof body.base === 'object' ? (body.base as Record<string, unknown>) : null;
  const t = now();
  const keys: string[] = [];
  const stmts: D1PreparedStatement[] = [];
  let size = 0;
  const add = (k: string, v: string, deleted: number) => {
    const known = base ? (Object.hasOwn(base, k) && Number(base[k])) || 0 : Number.MAX_SAFE_INTEGER;
    keys.push(k);
    size += v.length;
    // Versions only ever grow, also when two writes fall into the same millisecond.
    stmts.push(env.DB.prepare(
      `INSERT INTO progress (user_id, k, v, deleted, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT(user_id, k) DO UPDATE SET v = excluded.v, deleted = excluded.deleted, updated_at = MAX(excluded.updated_at, progress.updated_at + 1)
       WHERE progress.updated_at <= ?6
       RETURNING k, updated_at`,
    ).bind(user.id, k, v, deleted, t, known));
  };
  for (const [k, v] of Object.entries(set)) {
    if (!KEY.test(k) || typeof v !== 'string') throw new HttpError(400, 'bad_key');
    if (v.length > MAX_VALUE) throw new HttpError(413, 'value_too_large');
    add(k, v, 0);
  }
  for (const k of del) {
    if (typeof k !== 'string' || !KEY.test(k)) throw new HttpError(400, 'bad_key');
    add(k, '', 1);
  }
  if (stmts.length > MAX_KEYS) throw new HttpError(413, 'too_many_keys');
  const at: Record<string, number> = {};
  const conflicts: Record<string, { v: string | null; at: number }> = {};
  if (stmts.length) {
    const marks = keys.map((_, i) => `?${i + 2}`).join(',');
    const other = await env.DB.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(length(v)), 0) AS len FROM progress WHERE user_id = ?1${keys.length <= 90 ? ` AND k NOT IN (${marks})` : ''}`)
      .bind(user.id, ...(keys.length <= 90 ? keys : [])).first<{ n: number; len: number }>();
    if ((other?.n ?? 0) + stmts.length > MAX_KEYS * 2) throw new HttpError(413, 'too_many_keys');
    if ((other?.len ?? 0) + size > MAX_TOTAL) throw new HttpError(413, 'storage_full');
    for (const r of await env.DB.batch<{ k: string; updated_at: number }>(stmts)) for (const row of r.results) at[row.k] = row.updated_at;
    for (const k of keys) {
      if (Object.hasOwn(at, k)) continue;
      const row = await env.DB.prepare('SELECT v, deleted, updated_at FROM progress WHERE user_id = ? AND k = ?').bind(user.id, k).first<Row>();
      if (row) conflicts[k] = { v: row.deleted ? null : row.v, at: row.updated_at };
    }
  }
  return json({ ok: true, now: t, at, conflicts });
});
