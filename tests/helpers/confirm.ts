import { onRequestPost as confirmPost } from '../../functions/api/auth/verify';

/** Clicks the button on the confirmation page (a form POST, the way the browser sends it). */
export async function confirm(env: any, token: string, extra: { password?: string; origin?: string; cookie?: string } = {}): Promise<Response> {
  const headers = new Headers({ 'cf-connecting-ip': '1.2.3.4', origin: extra.origin ?? 'https://prepvio.de', 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/130.0 Safari/537.36' });
  if (extra.cookie) headers.set('cookie', extra.cookie);
  const body = new URLSearchParams({ t: token, ...(extra.password ? { password: extra.password } : {}) }).toString();
  const request = new Request('https://prepvio.de/api/auth/verify', { method: 'POST', headers, body });
  return (confirmPost as any)({ request, env, params: {}, waitUntil: () => {}, next: async () => new Response('next') });
}
