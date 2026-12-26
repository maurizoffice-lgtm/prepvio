// POST /api/auth/login {email, password}
import { assertSameOrigin, clientIp, handle, HttpError, json, normEmail, readJson } from '../../_lib/app';
import { findByEmail, issueToken, link, pendingHashes } from '../../_lib/accounts';
import { DUMMY_HASH, verifyPassword } from '../../_lib/crypto';
import { limit } from '../../_lib/limits';
import { sendMail, verifyMail } from '../../_lib/mail';
import { createSession, publicUser } from '../../_lib/session';

export const onRequestPost = handle(async ({ request, env, waitUntil }) => {
  assertSameOrigin(request);
  const body = await readJson(request);
  const email = normEmail(body.email);
  const password = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
  if (!email || !password) throw new HttpError(400, 'bad_credentials');
  await limit(env.DB, `login:ip:${clientIp(request)}`, 30, 900_000);
  // Per address and connection, so wrong guesses elsewhere do not lock the owner out; plus a wide cap.
  await limit(env.DB, `login:mail:${email}:${clientIp(request)}`, 10, 900_000);
  await limit(env.DB, `login:mail:${email}`, 100, 900_000);

  const user = await findByEmail(env, email);
  let match: string | null = null;
  // Before confirmation every registration of the address keeps its own password.
  const hashes = user && !user.email_verified ? await pendingHashes(env, user) : [];
  for (const h of hashes.length ? hashes : [user?.password_hash || DUMMY_HASH]) if (await verifyPassword(password, h)) match = h;
  if (!user || !user.password_hash || !match) throw new HttpError(401, 'bad_credentials');

  if (!user.email_verified) {
    const sent = await limit(env.DB, `verify-resend:${email}`, 3, 3_600_000).then(
      async () => {
        const token = await issueToken(env, user.id, 'verify', match);
        waitUntil(sendMail(env, { to: email, ...verifyMail(link(request, '/api/auth/verify?t=', token)) }, { kind: 'Bestätigung', userId: user.id }));
        return true;
      },
      () => false,
    );
    return json({ ok: false, code: 'unverified', sent }, 403);
  }
  const cookie = await createSession(env, user.id, request);
  return json({ ok: true, user: publicUser(user) }, 200, { 'set-cookie': cookie });
});
