// The link from the confirmation mail.
// GET  /api/auth/verify?t=TOKEN  -> a page with a button; it changes nothing, because mail scanners open links too
// POST /api/auth/verify (form)   -> confirms the address, signs the person in and returns to the site
import { type AppEnv, assertSameOrigin, handle, now } from '../../_lib/app';
import { findById, pendingHashes } from '../../_lib/accounts';
import { sha256, verifyPassword } from '../../_lib/crypto';
import { limit } from '../../_lib/limits';
import { cardPage, esc, htmlResponse } from '../../_lib/page';
import { createSession } from '../../_lib/session';

interface Row { user_id: string; expires_at: number; used_at: number | null; password_hash: string | null }

const back = (request: Request, q: string, cookie?: string) => {
  const h = new Headers({ location: `${new URL(request.url).origin}/?konto=${q}`, 'cache-control': 'no-store' });
  if (cookie) h.set('set-cookie', cookie);
  return new Response(null, { status: 303, headers: h });
};

/** The open confirmation behind a token, or the redirect that explains why there is none. */
async function open(env: AppEnv, request: Request, token: string) {
  const row = token && token.length <= 100
    ? await env.DB.prepare("SELECT user_id, expires_at, used_at, password_hash FROM email_tokens WHERE token_hash = ? AND kind = 'verify'")
      .bind(await sha256(token)).first<Row>()
    : null;
  const user = row && (await findById(env, row.user_id));
  if (!row || !user) return { stop: back(request, 'link-ungueltig') };
  if (user.email_verified) return { stop: back(request, 'schon-bestaetigt') };
  if (row.used_at || row.expires_at < now()) return { stop: back(request, 'link-ungueltig') };
  return { row, user, hashes: await pendingHashes(env, user) };
}

/** Somebody else may have registered this address with their own password. If there are several, the person
 *  confirming proves theirs by typing it, so a stranger's password never becomes active. */
function page(token: string, email: string, askPassword: boolean, msg = '') {
  return htmlResponse(cardPage('E-Mail bestätigen', `<p>Mit einem Klick ist dein Prepvio-Konto für <b>${esc(email)}</b> bereit.${askPassword ? ' Diese Adresse wurde mehrmals registriert. Gib zur Sicherheit das Passwort ein, das du gewählt hast.' : ''}</p>
<form method="post" action="/api/auth/verify" onsubmit="this.querySelector('button').disabled=true"><input type="hidden" name="t" value="${esc(token)}">
${askPassword ? '<label for="pw">Dein Passwort</label><input id="pw" name="password" type="password" autocomplete="current-password" required autofocus>' : ''}
<button type="submit">E-Mail bestätigen</button></form>`, msg, true), msg ? 401 : 200);
}

export const onRequestGet = handle(async ({ request, env }) => {
  const token = new URL(request.url).searchParams.get('t') || '';
  const o = await open(env, request, token);
  return o.stop ?? page(token, o.user.email, o.hashes.length > 1);
});

export const onRequestPost = handle(async ({ request, env }) => {
  assertSameOrigin(request);
  const form = await request.formData().catch(() => null);
  const token = String(form?.get('t') ?? '');
  const o = await open(env, request, token);
  if (o.stop) return o.stop;
  let hash = o.row.password_hash || o.user.password_hash;
  if (o.hashes.length > 1) {
    const free = await limit(env.DB, `verify:${o.user.id}`, 10, 3_600_000).then(() => true, () => false);
    if (!free) return page(token, o.user.email, true, 'Zu viele Versuche. Warte eine Stunde oder lege auf der Startseite unter „Passwort vergessen“ ein neues Passwort fest.');
    const pw = String(form?.get('password') ?? '').slice(0, 200);
    hash = null;
    for (const h of o.hashes) if (await verifyPassword(pw, h)) hash = h;
    if (!hash) return page(token, o.user.email, true, 'Das Passwort stimmt nicht.');
  }
  const done = await env.DB.prepare('UPDATE users SET email_verified = 1, password_hash = ? WHERE id = ? AND email_verified = 0 RETURNING id')
    .bind(hash, o.user.id).first();
  if (!done) return back(request, 'schon-bestaetigt');
  // All open links of this address are done; the rows stay so a later click can say "already confirmed".
  await env.DB.prepare("UPDATE email_tokens SET used_at = ?, password_hash = NULL WHERE user_id = ? AND kind = 'verify'").bind(now(), o.user.id).run();
  return back(request, 'bestaetigt', await createSession(env, o.user.id, request));
});
