// Small standalone pages the server renders itself (site lock, e-mail confirmation): no scripts, no assets.

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const CSS = `*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:radial-gradient(60% 60% at 15% 10%,rgba(91,75,255,.55),transparent 70%),radial-gradient(50% 50% at 90% 20%,rgba(240,80,140,.35),transparent 70%),radial-gradient(60% 60% at 50% 110%,rgba(22,194,176,.35),transparent 70%),#1d2040;color:#fff;font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{width:min(420px,100%);background:#fff;color:#0e1024;border-radius:24px;padding:32px 28px;box-shadow:0 40px 80px -30px rgba(0,0,0,.6)}
.logo{display:flex;align-items:center;gap:10px;font-weight:800;font-size:26px;letter-spacing:-.04em;margin-bottom:18px}
.mk{display:inline-flex;align-items:flex-end;gap:3px;height:26px}.mk i{display:block;width:4.5px;border-radius:2px;background:#5b4bff}
.mk i:nth-child(1){height:30%}.mk i:nth-child(2){height:42%}.mk i:nth-child(3){height:56%}.mk i:nth-child(4){height:70%}.mk i:nth-child(5){height:85%}.mk i:nth-child(6){height:100%;background:#ff6a3d}
h1{font-size:22px;margin:0 0 6px;letter-spacing:-.02em}p{margin:0 0 18px;color:#555a7c}
.msg{padding:10px 12px;border-radius:12px;background:#e3f6ee;color:#0f6b4a;font-weight:600}.msg.bad{background:#fdeaea;color:#b42323}
label{display:block;font-weight:600;font-size:14px;margin-bottom:6px}
input{width:100%;height:50px;border:1px solid #d9d7ee;border-radius:14px;padding:0 14px;font:inherit;font-size:16px}
input:focus{outline:2px solid #5b4bff;border-color:transparent}
button{margin-top:14px;width:100%;height:50px;border:0;border-radius:14px;background:linear-gradient(100deg,#6b5bff,#ff7a59);color:#fff;font:inherit;font-weight:700;cursor:pointer}`;

/** A centred card with the logo. `body` is trusted HTML: escape everything that comes from outside. */
export function cardPage(title: string, body: string, msg = '', error = false): string {
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Prepvio</title>
<style>${CSS}</style></head><body><main>
<div class="logo"><span class="mk"><i></i><i></i><i></i><i></i><i></i><i></i></span>prepvio</div>
<h1>${esc(title)}</h1>
${msg ? `<p class="msg${error ? ' bad' : ''}">${esc(msg)}</p>` : ''}
${body}
</main></body></html>`;
}

export function htmlResponse(body: string, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'x-robots-tag': 'noindex, nofollow',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'strict-origin-when-cross-origin',
      ...extra,
    },
  });
}
