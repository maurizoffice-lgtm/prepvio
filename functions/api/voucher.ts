// POST /api/voucher {code}  -> redeems a voucher code for a pass (for testers before the shop opens,
// and later for giveaways). Codes live in the secret VOUCHERS, one per line or comma-separated:
//   CODE=exam:product[:max uses]     e.g.  TESTER-PLUS=toefl:plus:30
import { assertSameOrigin, handle, HttpError, json, now, readJson, str } from '../_lib/app';
import { sha256 } from '../_lib/crypto';
import { limit } from '../_lib/limits';
import { EXAMS, type Exam, loadEntitlements, MAX_MOCKS, type Product, PRODUCTS } from '../_lib/passes';
import { requireAuth } from '../_lib/session';

interface Voucher { exam: Exam; product: Product; max: number }

export function parseVouchers(raw: string | undefined): Map<string, Voucher> {
  const out = new Map<string, Voucher>();
  for (const line of (raw || '').split(/[\n,;]+/)) {
    const m = line.trim().match(/^([A-Za-z0-9_-]{4,40})\s*=\s*(toefl|ielts):(basis|plus|addon|extend)(?::(\d+))?$/);
    if (m && EXAMS.includes(m[2] as Exam) && PRODUCTS.includes(m[3] as Product)) {
      out.set(m[1].toUpperCase(), { exam: m[2] as Exam, product: m[3] as Product, max: m[4] ? Number(m[4]) : 1 });
    }
  }
  return out;
}

export const onRequestPost = handle(async ({ request, env }) => {
  assertSameOrigin(request);
  const { user } = await requireAuth(env, request);
  await limit(env.DB, `voucher:${user.id}`, 10, 3_600_000);
  const code = str((await readJson(request)).code, 40).trim().toUpperCase();
  const v = parseVouchers(env.VOUCHERS).get(code);
  if (!v) throw new HttpError(400, 'voucher_invalid');
  const ref = await sha256('voucher:' + code);
  const mine = await env.DB.prepare("SELECT 1 AS x FROM purchases WHERE source = 'voucher' AND ref = ?").bind(`${ref}:${user.id}`).first();
  if (mine) throw new HttpError(409, 'voucher_used');
  const t = now();
  const before = (await loadEntitlements(env.DB, user.id, t))[v.exam];
  if (v.product === 'addon' && before.owned >= MAX_MOCKS) throw new HttpError(409, 'all_mocks_owned');
  // An extension needs a pass to extend (a running or an expired one).
  if (v.product === 'extend' && !before.plan) throw new HttpError(409, 'needs_pass');
  // Count and insert in one statement, so people redeeming at the same moment cannot exceed the maximum.
  const row = await env.DB.prepare(
    `INSERT INTO purchases (id, user_id, exam, product, created_at, source, ref, code)
     SELECT ?1, ?2, ?3, ?4, ?5, 'voucher', ?6, ?7
     WHERE (SELECT COUNT(*) FROM purchases WHERE source = 'voucher' AND instr(ref, ?8) = 1)
         + COALESCE((SELECT n FROM voucher_deleted WHERE ref = ?9), 0) < ?10
     RETURNING id`,
  )
    .bind(crypto.randomUUID(), user.id, v.exam, v.product, t, `${ref}:${user.id}`, code, `${ref}:`, ref, v.max)
    .first()
    .catch((e: unknown) => {
      if (/unique/i.test(String(e))) throw new HttpError(409, 'voucher_used'); // a double click
      throw e;
    });
  if (!row) throw new HttpError(409, 'voucher_exhausted');
  const ent = (await loadEntitlements(env.DB, user.id, t))[v.exam];
  return json({ ok: true, exam: v.exam, product: v.product, entitlement: ent });
});
