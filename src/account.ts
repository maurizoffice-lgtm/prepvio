// Accounts and progress sync.
// - Sign up with e-mail + password (confirmation mail), sign in, "forgot password", Google sign-in.
// - While signed in, the trainers' browser storage ("toefl.*", "ielts.*") is mirrored to the account,
//   so progress follows the person to another device. The browser copy stays the working copy; if two
//   devices changed the same key, both changes are merged entry by entry (src/merge.ts).
// Without a configured server (no database yet) everything here stays hidden and the app works as before.
import { type Base, baseOf, EMPTY, hash, merge, MERGED_KEYS, shrink } from './merge';
import { dialogClosed, dialogOpened, trapFocus } from './dialog';

export interface AccountUser {
  id: string;
  email: string;
  verified: boolean;
  hasPassword: boolean;
  google: boolean;
}

export interface Pass {
  active: boolean;
  plan: 'basis' | 'plus' | null;
  expiresAt: number | null;
  mocks: number;
  /** Open mock tests (0-based, fixed order). */
  open?: number[];
  /** End of the latest running mock test pack. */
  packUntil?: number | null;
  aiTrain: number;
  /** AI feedback left in training this pass period. */
  aiLeft?: number;
  errorBook: boolean;
  weakTraining: boolean;
}
type Exam = 'toefl' | 'ielts';

type Mode = 'login' | 'register' | 'forgot' | 'reset' | 'sent' | 'unverified' | 'account';

const SYNC_PREFIXES = ['toefl.', 'ielts.'];
const META_KEY = 'prepvio.sync';
const BASE_KEY = 'prepvio.syncbase';
const PUSH_DELAY = 3000;
/** An open task is saved every few seconds; that alone is uploaded less often. */
const PUSH_DELAY_RUN = 20_000;
const RETRY_DELAY = 30_000;
/** Server limits per value and (with some room) per request, in characters. */
const MAX_VALUE = 1_000_000;
const MAX_REQUEST = 2_500_000;

interface Meta {
  owner: string | null;
  since: number;
  /** Changed since the last upload; the number changes with every write. */
  dirty: Record<string, number>;
  /** Version of each key on the server when it was last synced. */
  ver: Record<string, number>;
}
/** b: what each key looked like at the last sync; p: the same for an upload whose answer is still open. */
interface Bases { b: Record<string, Base>; p: Record<string, Base> }

let user: AccountUser | null = null;
let passes: Partial<Record<Exam, Pass>> = {};
let available = false;
let googleEnabled = false;
let applying = false;
let pushTimer: number | undefined;
let pushDue = 0;
/** The account's progress has been fetched at least once. Nothing is uploaded before that. */
let pulled = false;
/** Account this page works for. Once this browser belongs to someone else, the page stops writing. */
let pageOwner: string | null = null;
let frozen = false;
const listeners = new Set<() => void>();

const isSynced = (k: string | null): k is string => !!k && SYNC_PREFIXES.some((p) => k.startsWith(p));

function readMeta(): Meta {
  try {
    const m = JSON.parse(localStorage.getItem(META_KEY) || 'null');
    if (m && typeof m === 'object') return { owner: m.owner ?? null, since: Number(m.since) || 0, dirty: m.dirty || {}, ver: m.ver || {} };
  } catch { /* ignore */ }
  return { owner: null, since: 0, dirty: {}, ver: {} };
}
function writeMeta(m: Meta) {
  try { localStorage.setItem(META_KEY, JSON.stringify(m)); } catch { /* storage full or blocked */ }
}
function syncedKeys(): string[] {
  const out: string[] = [];
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (isSynced(k)) out.push(k); } } catch { /* ignore */ }
  return out;
}

async function api<T = any>(path: string, body?: unknown): Promise<{ status: number; data: T }> {
  const r = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  const data = (await r.json().catch(() => ({}))) as T;
  return { status: r.status, data };
}

/* ---------- sync ---------- */

function readBases(): Bases {
  try {
    const x = JSON.parse(localStorage.getItem(BASE_KEY) || 'null');
    if (x && typeof x === 'object') return { b: x.b || {}, p: x.p || {} };
  } catch { /* ignore */ }
  return { b: {}, p: {} };
}
function writeBases(x: Bases) {
  // If this does not fit any more, merging still works, it just cannot see deletions.
  try { localStorage.setItem(BASE_KEY, JSON.stringify(x)); } catch { try { localStorage.removeItem(BASE_KEY); } catch { /* ignore */ } }
}

/** Writes progress without marking it as changed here. False if the browser storage is full. */
function writeRaw(k: string, v: string | null): boolean {
  applying = true;
  try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); return true; } catch { return false; } finally { applying = false; }
}

// Every write to a synced key marks it for upload while this browser belongs to an account, also when
// the session has just ended: the work is uploaded after signing in again.
function watchStorage() {
  const set = Storage.prototype.setItem;
  const remove = Storage.prototype.removeItem;
  const foreign = (s: Storage, k: string) => s === localStorage && !applying && isSynced(k)
    && (frozen || (pageOwner !== null && readMeta().owner !== pageOwner));
  Storage.prototype.setItem = function (this: Storage, k: string, v: string) {
    if (foreign(this, k)) return;
    set.call(this, k, v);
    if (this === localStorage && !applying && isSynced(k)) markDirty(k);
  };
  Storage.prototype.removeItem = function (this: Storage, k: string) {
    if (foreign(this, k)) return;
    remove.call(this, k);
    if (this === localStorage && !applying && isSynced(k)) markDirty(k);
  };
}
function markDirty(k: string) {
  const m = readMeta();
  if (!m.owner) return;
  m.dirty[k] = Date.now() + Math.random();
  writeMeta(m);
  if (user) schedulePush(/\.runs?$/.test(k) ? PUSH_DELAY_RUN : PUSH_DELAY);
  else if (!available) schedulePush(RETRY_DELAY);
}
/** Uploads after `delay` at the latest; further writes do not postpone it. */
function schedulePush(delay: number) {
  const due = Date.now() + delay;
  if (pushTimer !== undefined && pushDue <= due) return;
  clearTimeout(pushTimer);
  pushDue = due;
  pushTimer = window.setTimeout(() => { pushTimer = undefined; void push(); }, delay);
}

/** Brings one key together with the account's value `remote` (null = deleted there), version `at`. */
function resolve(k: string, remote: string | null, at: number) {
  const m = readMeta();
  const x = readBases();
  const local = localStorage.getItem(k);
  let next = remote;
  if (m.dirty[k]) {
    // The account may already hold our own last upload, if the page closed before the answer came.
    const mine = x.p[k] && (remote === null ? '' : hash(remote)) === x.p[k].h;
    next = merge(k, mine ? x.p[k] : x.b[k] || null, local, remote);
    if (next === remote) delete m.dirty[k];
  }
  // Not stored: do not remember it as seen, or the missing entries would look deleted here later.
  if (next !== local && !writeRaw(k, next)) return false;
  x.b[k] = baseOf(k, remote);
  delete x.p[k];
  m.ver[k] = at;
  writeMeta(m);
  writeBases(x);
  return next !== local;
}

let pushing: Promise<boolean> | null = null;
/** Uploads all changes. False if something could not be saved in the account. */
function push(keepalive = false): Promise<boolean> {
  if (keepalive && pushing) return upload(true); // the page is closing: do not wait for the running one
  if (!pushing) pushing = upload(keepalive).finally(() => { pushing = null; });
  return pushing;
}

async function upload(keepalive: boolean): Promise<boolean> {
  try {
    if (!user && !available) await signInQuietly();
    if (!user) return !Object.keys(readMeta().dirty).length;
    // Without the account's progress the trainer's empty defaults would look like a change.
    if (!pulled && !(await pull(true))) { if (user) schedulePush(RETRY_DELAY); return false; }
    const tooBig = new Set<string>();
    for (let round = 0; round < 12; round++) {
      const m = readMeta();
      if (!user || m.owner !== user.id) return false;
      const x = readBases();
      const set: Record<string, string> = {};
      const del: string[] = [];
      const base: Record<string, number> = {};
      const sent: Record<string, number> = {};
      let size = 0;
      for (const k of Object.keys(m.dirty)) {
        if (tooBig.has(k)) continue;
        let v = localStorage.getItem(k);
        if (v !== null && v.length > MAX_VALUE) {
          const short = shrink(k, v, MAX_VALUE);
          if (short === null) { tooBig.add(k); continue; }
          if (!writeRaw(k, short)) { tooBig.add(k); continue; }
          v = short;
        }
        if (size && size + (v?.length || 0) > MAX_REQUEST) break;
        size += v?.length || 0;
        if (v === null) del.push(k); else set[k] = v;
        base[k] = m.ver[k] || 0;
        sent[k] = m.dirty[k];
        x.p[k] = baseOf(k, v);
      }
      if (!Object.keys(sent).length) return !tooBig.size;
      writeBases(x);
      const body = JSON.stringify({ set, del, base });
      const r = await fetch('/api/sync', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        credentials: 'same-origin',
        keepalive: keepalive && body.length < 60_000,
      });
      if (r.status === 401) { signedOutElsewhere(); return false; }
      if (!r.ok) throw new Error(String(r.status));
      const data = (await r.json()) as { at: Record<string, number>; conflicts: Record<string, { v: string | null; at: number }> };
      if (!user || readMeta().owner !== user.id) return false;
      const after = readMeta();
      const y = readBases();
      for (const [k, at] of Object.entries(data.at || {})) {
        if (after.dirty[k] === sent[k]) delete after.dirty[k];
        after.ver[k] = at;
        y.b[k] = x.p[k];
        delete y.p[k];
      }
      writeMeta(after);
      writeBases(y);
      for (const [k, c] of Object.entries(data.conflicts || {})) resolve(k, c.v, c.at);
    }
    return !Object.keys(readMeta().dirty).length;
  } catch {
    // The upload may have arrived although the answer did not: look at the account's state first.
    pulled = false;
    schedulePush(RETRY_DELAY);
    return false;
  }
}

/** Fetches changes from the account. False if that failed. */
async function pull(full = false): Promise<boolean> {
  const since = full ? 0 : Math.max(0, readMeta().since - 2000);
  try {
    const { status, data } = await api<{ now: number; set: Record<string, string>; del: string[]; at: Record<string, number> }>(`/api/sync?since=${since}`);
    if (status === 401) { signedOutElsewhere(); return false; }
    if (status !== 200 || !data.set || !user) return false;
    const m = readMeta();
    if (m.owner !== user.id) return false;
    for (const k of [...Object.keys(data.set), ...(data.del || [])]) {
      if (!isSynced(k)) continue;
      const at = data.at?.[k] || data.now;
      if (m.ver[k] !== undefined && m.ver[k] >= at) continue; // nothing new, e.g. our own upload
      resolve(k, k in data.set ? data.set[k] : null, at);
    }
    const after = readMeta();
    if (full) {
      // What the account does not have yet is new as a whole once this device adds to it.
      const x = readBases();
      for (const k of MERGED_KEYS) if (after.ver[k] === undefined && !x.b[k] && !(k in data.set)) x.b[k] = EMPTY;
      writeBases(x);
    }
    after.since = data.now;
    writeMeta(after);
    pulled = true;
    return true;
  } catch {
    return false;
  }
}

/** Back in this tab: fetch what other devices did meanwhile and upload what is still open here. */
async function refresh() {
  if (!user && !available) await signInQuietly();
  if (user && (await pull())) await push();
}

/** The account server did not answer when the page opened: try again, so nothing stays unsaved. */
async function signInQuietly() {
  const owner = readMeta().owner;
  if (!owner) return;
  try {
    const { status, data } = await api<{ user: AccountUser | null; google: boolean }>('/api/auth/me');
    if (status !== 200) return;
    available = true;
    googleEnabled = !!data.google;
    if (data.user?.id === owner) { user = data.user; await loadPasses(); }
    notify();
  } catch { /* still offline */ }
}

/** First sync after signing in on this browser. */
async function adopt(u: AccountUser): Promise<void> {
  const m = readMeta();
  pulled = false;
  if (m.owner && m.owner !== u.id) {
    // Progress in this browser belongs to another account: do not mix it in.
    for (const k of syncedKeys()) writeRaw(k, null);
    writeMeta({ owner: u.id, since: 0, dirty: {}, ver: {} });
    writeBases({ b: {}, p: {} });
  } else if (!m.owner) {
    // Progress made before signing in is added to what the account has.
    const keys = syncedKeys();
    writeMeta({ owner: u.id, since: 0, dirty: Object.fromEntries(keys.map((k) => [k, 1])), ver: {} });
    writeBases({ b: Object.fromEntries(keys.map((k) => [k, EMPTY])), p: {} });
  }
  pageOwner = u.id;
  frozen = false;
  await push();
}

/** Removes the progress from this browser (signed out or account deleted). The page writes nothing any more. */
function wipe() {
  frozen = true;
  for (const k of syncedKeys()) writeRaw(k, null);
  writeMeta({ owner: null, since: 0, dirty: {}, ver: {} });
  try { localStorage.removeItem(BASE_KEY); } catch { /* ignore */ }
  user = null;
  passes = {};
}

/** The session ended (third device, password changed, expired). Work goes on and is uploaded after the next sign-in. */
function signedOutElsewhere() {
  if (!user) return;
  user = null;
  notify();
  notice('Du wurdest auf diesem Gerät abgemeldet. Melde dich wieder an, damit dein Fortschritt gesichert wird.', 'Anmelden', () => open('login'));
}

function inApp() {
  return document.body.classList.contains('in-app');
}

/* ---------- state ---------- */

function notify() {
  listeners.forEach((f) => { try { f(); } catch { /* ignore */ } });
  document.querySelectorAll<HTMLElement>('[data-account]').forEach((b) => {
    if (!available) { b.hidden = true; return; }
    b.hidden = false;
    b.textContent = user ? 'Mein Konto' : 'Anmelden';
  });
}

let passesReady: Promise<unknown> = Promise.resolve();
async function loadPasses() {
  if (!user) { passes = {}; return; }
  const { status, data } = await api<{ signedIn: boolean; toefl: Pass; ielts: Pass }>('/api/entitlements');
  if (status === 200 && data.signedIn) passes = { toefl: data.toefl, ielts: data.ielts };
}

/** Fetches the mock items the pass opens and leaves them for the content scripts (window.__PREPVIO_MOCKS). */
async function loadMocks(exam: Exam): Promise<void> {
  await passesReady;
  if (!user || !passes[exam]?.mocks) return;
  const { status, data } = await api<{ items: Record<string, unknown[]> }>(`/api/mocks?exam=${exam}`);
  if (status === 200) (window as any).__PREPVIO_MOCKS = data.items;
}

async function signedIn(u: AccountUser) {
  const other = readMeta().owner !== null && readMeta().owner !== u.id;
  user = u;
  await Promise.all([adopt(u), loadPasses().catch(() => undefined)]);
  notify();
  document.getElementById('accNotice')?.remove();
  // The trainer reads storage when it starts; restart it so it shows the account's progress.
  // An open task of the previous account must not be saved into this one while the page closes.
  if (inApp() && other) frozen = true;
  if (inApp()) location.reload();
}

/** Signs out here. False if the person stayed signed in (unsaved progress, no connection). */
async function logout(): Promise<boolean> {
  if (user && !(await push()) && !(await ask('Fortschritt nicht gesichert',
    'Dein letzter Fortschritt konnte nicht in deinem Konto gespeichert werden, zum Beispiel weil gerade keine Verbindung besteht. Wenn du dich jetzt abmeldest, geht er verloren.',
    'Trotzdem abmelden'))) return false;
  const done = await api('/api/auth/logout', {}).then((r) => r.status === 200, () => false);
  if (!done) { toast('Abmelden hat nicht geklappt. Prüf deine Verbindung und versuch es noch einmal.'); return false; }
  wipe();
  notify();
  if (inApp()) location.reload();
  return true;
}

/* ---------- dialog ---------- */

const ERR: Record<string, string> = {
  bad_email: 'Bitte gib eine gültige E-Mail-Adresse ein.',
  password_too_short: 'Das Passwort braucht mindestens 10 Zeichen.',
  password_too_long: 'Das Passwort ist zu lang.',
  bad_credentials: 'E-Mail oder Passwort stimmt nicht.',
  adult_required: 'Bitte bestätige, dass du mindestens 18 Jahre alt bist.',
  rate_limited: 'Zu viele Versuche. Bitte warte ein paar Minuten.',
  link_invalid: 'Der Link ist abgelaufen oder wurde schon benutzt. Fordere unten einfach einen neuen an.',
  not_configured: 'Konten sind gerade nicht verfügbar.',
  voucher_invalid: 'Diesen Gutscheincode gibt es nicht.',
  voucher_used: 'Diesen Gutschein hast du schon eingelöst.',
  voucher_exhausted: 'Dieser Gutschein ist schon vergeben.',
  needs_pass: 'Eine Verlängerung geht nur, wenn du für diesen Test schon einen Pass hast oder hattest.',
  all_mocks_owned: 'Du hast schon alle Probetests. Ein weiteres Paket bringt dir nichts Neues.',
};
const errText = (code?: string) => (code && ERR[code]) || 'Das hat nicht geklappt. Bitte versuch es noch einmal.';

let dlg: HTMLElement | null = null;
let resetToken = '';
let lastEmail = '';
let resent = true;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}

let intro = '';
let introMode: Mode = 'login';
let answer: ((yes: boolean) => void) | null = null;

function closeDialog() {
  if (dlg && !dlg.hidden) { dlg.hidden = true; dialogClosed(dlg); }
  intro = '';
  answer?.(false);
  answer = null;
}

function dialogBox(): HTMLElement {
  if (!dlg) {
    dlg = el('div', { class: 'exam-dialog acc-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Konto' });
    dlg.addEventListener('click', (e) => { if (e.target === dlg) closeDialog(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && dlg && !dlg.hidden) closeDialog(); });
    trapFocus(dlg);
    dlg.hidden = true;
    document.body.append(dlg);
  }
  if (dlg.hidden) dialogOpened(dlg);
  dlg.hidden = false;
  return dlg;
}

/** Yes/no question in the account dialog. */
function ask(title: string, text: string, yes: string): Promise<boolean> {
  const box = dialogBox();
  return new Promise((res) => {
    answer = res;
    const end = (v: boolean) => { answer = null; closeDialog(); res(v); };
    const stay = el('button', { class: 'lp-btn lp-btn-primary', type: 'button' }, 'Abbrechen');
    const go = el('button', { class: 'lp-btn acc-plain', type: 'button' }, yes);
    stay.addEventListener('click', () => end(false));
    go.addEventListener('click', () => end(true));
    box.replaceChildren(el('div', { class: 'exam-dialog-card acc-card' }, el('h2', {}, title), el('p', { class: 'acc-lead' }, text), el('div', { class: 'acc-choice' }, stay, go)));
    stay.focus();
  });
}

/** Opens the account dialog. `lead` explains why it opened (e.g. "free practice needs an account"). */
function open(mode: Mode = 'login', lead = '') {
  if (!available) return;
  answer?.(false);
  answer = null;
  dialogBox();
  intro = lead;
  introMode = mode;
  render(mode);
}

function field(label: string, input: HTMLInputElement) {
  return el('label', { class: 'acc-field' }, el('span', {}, label), input);
}

function render(mode: Mode) {
  if (!dlg) return;
  const card = el('div', { class: 'exam-dialog-card acc-card' });
  const close = el('button', { class: 'pw-close', 'aria-label': 'Schließen' }, '×');
  close.addEventListener('click', closeDialog);
  const msg = el('p', { class: 'acc-msg', role: 'alert' });
  const showErr = (code?: string) => { msg.textContent = errText(code); msg.hidden = false; };
  msg.hidden = true;
  const link = (text: string, to: Mode) => {
    const b = el('button', { class: 'link-btn', type: 'button' }, text);
    b.addEventListener('click', () => render(to));
    return b;
  };
  const email = el('input', { type: 'email', autocomplete: 'email', required: '', maxlength: '320' }) as HTMLInputElement;
  email.value = lastEmail;
  const pw = (auto: string) => el('input', { type: 'password', autocomplete: auto, required: '', minlength: '10', maxlength: '200' }) as HTMLInputElement;
  const submit = (label: string) => el('button', { class: 'lp-btn lp-btn-primary acc-submit', type: 'submit' }, label);
  const form = el('form', { class: 'acc-form', novalidate: '' });
  const busy = async (fn: () => Promise<void>) => {
    const btn = form.querySelector<HTMLButtonElement>('button[type=submit]');
    if (btn) btn.disabled = true;
    msg.hidden = true;
    try { await fn(); } catch { showErr(); } finally { if (btn) btn.disabled = false; }
  };
  // Prepvio is 18+: a new account (password or Google) needs this box ticked.
  const adultBox = el('input', { type: 'checkbox', required: '' }) as HTMLInputElement;
  const adultField = el('label', { class: 'acc-check' }, adultBox, el('span', {}, 'Ich bin mindestens 18 Jahre alt.'));
  const google = (needsAdult = false) => {
    if (!googleEnabled) return el('span');
    const a = el('a', { class: 'acc-google', href: '/api/auth/google/start' }, el('span', { class: 'acc-g', 'aria-hidden': 'true' }, 'G'), needsAdult ? 'Mit Google registrieren' : 'Mit Google anmelden') as HTMLAnchorElement;
    if (needsAdult) {
      a.addEventListener('click', (e) => {
        if (!adultBox.checked) { e.preventDefault(); showErr('adult_required'); return; }
        a.href = '/api/auth/google/start?adult=1';
      });
    }
    return el('div', {}, a, el('div', { class: 'acc-or' }, el('span', {}, 'oder')));
  };

  let title = '';
  let body: Node[] = [];

  if (mode === 'login') {
    title = 'Anmelden';
    const p = pw('current-password');
    form.append(field('E-Mail', email), field('Passwort', p), msg, submit('Anmelden'));
    form.addEventListener('submit', (e) => { e.preventDefault(); void busy(async () => {
      lastEmail = email.value.trim();
      const { status, data } = await api('/api/auth/login', { email: lastEmail, password: p.value });
      if (status === 200 && data.user) { closeDialog(); await signedIn(data.user); toast('Du bist angemeldet.'); return; }
      if (data.code === 'unverified') { resent = data.sent !== false; render('unverified'); return; }
      showErr(data.code);
    }); });
    body = [google(), form, el('p', { class: 'acc-links' }, link('Passwort vergessen?', 'forgot'), ' · ', link('Neues Konto anlegen', 'register'))];
  } else if (mode === 'register') {
    title = intro && introMode === 'register' ? 'Kostenloses Konto anlegen' : 'Konto anlegen';
    const p = pw('new-password');
    form.append(field('E-Mail', email), field('Passwort (mindestens 10 Zeichen)', p), adultField, msg, submit('Konto anlegen'));
    form.addEventListener('submit', (e) => { e.preventDefault(); void busy(async () => {
      lastEmail = email.value.trim();
      if (!adultBox.checked) { showErr('adult_required'); return; }
      const { status, data } = await api('/api/auth/register', { email: lastEmail, password: p.value, adult: true });
      if (status === 200) { render('sent'); return; }
      showErr(data.code);
    }); });
    body = [google(true), form,
      el('p', { class: 'small-note' }, 'Prepvio ist ab 18 Jahren. Dein Fortschritt wird mit dem Konto gespeichert und ist auf deinen Geräten verfügbar (höchstens 2 gleichzeitig angemeldet).'),
      el('p', { class: 'acc-links' }, 'Schon ein Konto? ', link('Anmelden', 'login'))];
  } else if (mode === 'forgot') {
    title = 'Passwort vergessen';
    form.append(field('E-Mail', email), msg, submit('Link senden'));
    form.addEventListener('submit', (e) => { e.preventDefault(); void busy(async () => {
      lastEmail = email.value.trim();
      const { status, data } = await api('/api/auth/forgot', { email: lastEmail });
      if (status === 200) { render('sent'); return; }
      showErr(data.code);
    }); });
    body = [el('p', { class: 'acc-lead' }, 'Wir schicken dir einen Link, mit dem du ein neues Passwort festlegst.'), form, el('p', { class: 'acc-links' }, link('Zurück zur Anmeldung', 'login'))];
  } else if (mode === 'reset') {
    title = 'Neues Passwort';
    const p = pw('new-password');
    form.append(field('Neues Passwort (mindestens 10 Zeichen)', p), msg, submit('Speichern und anmelden'));
    form.addEventListener('submit', (e) => { e.preventDefault(); void busy(async () => {
      const { status, data } = await api('/api/auth/reset', { token: resetToken, password: p.value });
      if (status === 200 && data.user) { resetToken = ''; closeDialog(); await signedIn(data.user); toast('Neues Passwort gespeichert. Du bist angemeldet.'); return; }
      showErr(data.code);
    }); });
    body = [el('p', { class: 'acc-lead' }, 'Danach bist du auf allen anderen Geräten abgemeldet.'), form,
      el('p', { class: 'acc-links' }, 'Link abgelaufen? ', link('Neuen Link anfordern', 'forgot'))];
  } else if (mode === 'sent') {
    title = 'Schau in dein Postfach';
    body = [el('p', { class: 'acc-lead' }, `Wir haben dir eine Mail an ${lastEmail || 'deine Adresse'} geschickt. Öffne den Link darin. Keine Mail da? Schau im Spam-Ordner nach.`),
      el('p', { class: 'acc-links' }, link('Zurück zur Anmeldung', 'login'))];
  } else if (mode === 'account') {
    if (!user) { render('login'); return; }
    location.href = '/konto';
    return;
  } else {
    title = 'Bitte bestätige deine E-Mail';
    body = [el('p', { class: 'acc-lead' }, resent
      ? 'Wir haben dir den Bestätigungslink noch einmal geschickt. Öffne ihn und bestätige deine Adresse, dann bist du angemeldet.'
      : 'Wir haben dir den Bestätigungslink schon mehrmals geschickt. Schau bitte auch im Spam-Ordner nach. In einer Stunde kannst du einen neuen anfordern.'),
      el('p', { class: 'acc-links' }, link('Zurück zur Anmeldung', 'login'))];
  }

  const lead = intro && mode === introMode ? el('p', { class: 'acc-lead' }, intro) : null;
  card.append(close, el('p', { class: 'lp-kicker' }, 'Prepvio-Konto'), el('h2', {}, title), ...(lead ? [lead] : []), ...body);
  dlg.replaceChildren(card);
  card.querySelector<HTMLInputElement>('input')?.focus();
}

/* ---------- settings panel (used by both trainers) ---------- */

function panel(): HTMLElement {
  const box = el('div', { class: 'panel acc-panel' });
  let drawn = false;
  const draw = () => {
    if (drawn && !box.isConnected) { listeners.delete(draw); return; }
    drawn = true;
    box.replaceChildren();
    if (!available) { box.hidden = true; return; }
    box.hidden = false;
    if (!user) {
      const b = el('button', { class: 'btn primary', type: 'button' }, 'Anmelden oder Konto anlegen');
      b.addEventListener('click', () => open('login'));
      box.append(el('div', {}, el('b', {}, 'Konto'), el('p', { class: 'small muted' }, 'Mit einem Konto ist dein Fortschritt gesichert und auf deinen Geräten verfügbar.')), b);
      return;
    }
    const manage = el('a', { class: 'btn primary', href: '/konto' }, 'Konto verwalten');
    const out = el('button', { class: 'btn', type: 'button' }, 'Abmelden');
    out.addEventListener('click', async () => { out.disabled = true; try { await logout(); } finally { out.disabled = false; } });
    const delBtn = el('button', { class: 'btn ghost danger', type: 'button' }, 'Konto löschen');
    delBtn.addEventListener('click', () => { delBtn.disabled = true; confirmDelete(box); });
    box.append(
      el('div', {}, el('b', {}, 'Konto'), el('p', { class: 'small muted' }, `Angemeldet als ${user.email}${user.google ? ' (Google)' : ''}. Dein Fortschritt wird automatisch gesichert.`)),
      el('div', { class: 'row' }, manage, out, delBtn),
    );
  };
  listeners.add(draw);
  draw();
  return box;
}

function confirmDelete(box: HTMLElement) {
  if (!user) return;
  const pw = el('input', { type: 'password', autocomplete: 'current-password', placeholder: 'Passwort zur Bestätigung', class: 'date-in' }) as HTMLInputElement;
  const go = el('button', { class: 'btn danger', type: 'button' }, 'Endgültig löschen');
  const msg = el('p', { class: 'small acc-msg' });
  msg.hidden = true;
  const fail = (code?: string) => { msg.textContent = code === 'bad_credentials' ? 'Das Passwort stimmt nicht.' : errText(code); msg.hidden = false; };
  go.addEventListener('click', async () => {
    go.disabled = true;
    msg.hidden = true;
    const { status, data } = await api('/api/account/delete', { password: pw.value }).catch(() => ({ status: 0, data: {} as any }));
    go.disabled = false;
    if (status !== 200) { fail(data.code); return; }
    wipe();
    notify();
    toast('Dein Konto und alle Daten darin sind gelöscht.');
    if (inApp()) setTimeout(() => location.reload(), 800);
  });
  box.append(el('div', { class: 'stack-s acc-del' },
    el('p', { class: 'small' }, 'Löscht dein Konto mit allem Fortschritt. Das lässt sich nicht rückgängig machen.'),
    user.hasPassword ? pw : el('span'), go, msg));
}

/* ---------- pass panel (settings of each trainer) ---------- */

const PLAN_NAME = { basis: 'Basis-Pass', plus: 'Plus-Pass' } as const;

function passPanel(exam: Exam): HTMLElement {
  const box = el('div', { class: 'panel acc-panel' });
  let drawn = false;
  const draw = () => {
    if (drawn && !box.isConnected) { listeners.delete(draw); return; }
    drawn = true;
    box.replaceChildren();
    const p = passes[exam];
    const info = el('div', { class: 'acc-pass' });
    if (!user) {
      const b = el('button', { class: 'btn', type: 'button' }, 'Anmelden');
      b.addEventListener('click', () => open('login'));
      info.append(el('b', {}, 'Kein Pass'), el('p', { class: 'small muted' }, 'Pässe und Gutscheine gehören zu deinem Konto. Melde dich dafür an.'));
      box.append(info, b);
      return;
    }
    const day = (t?: number | null) => new Date(t || 0).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const pack = p && p.packUntil && p.packUntil > Date.now()
      ? el('p', { class: 'small muted' }, `Probetest-Paket bis ${day(p.packUntil)}.`) : null;
    if (p && p.active && p.plan) {
      info.append(el('b', {}, `${PLAN_NAME[p.plan]} bis ${day(p.expiresAt)}`),
        el('p', { class: 'small muted' }, `${p.mocks} ${p.mocks === 1 ? 'Probetest' : 'Probetests'} freigeschaltet, alle Übungsaufgaben, Fehlerheft${p.weakTraining ? ', Schwächen-Training' : ''}.`),
        el('p', { class: 'small muted' }, `KI-Bewertungen im Training: noch ${p.aiLeft ?? p.aiTrain} von ${p.aiTrain}. In den Probetests sind sie immer inklusive.`));
      if (pack) info.append(pack);
    } else if (p && p.mocks > 0) {
      info.append(el('b', {}, `Probetest-Paket bis ${day(p.packUntil)}`),
        el('p', { class: 'small muted' }, `${p.mocks} ${p.mocks === 1 ? 'Probetest' : 'Probetests'} freigeschaltet, mit Briefing und KI-Bewertung.`));
    } else if (p && p.plan) {
      info.append(el('b', {}, 'Dein Pass ist abgelaufen'), el('p', { class: 'small muted' }, 'Mit einer Verlängerung geht es mit allen Probetests weiter, die du schon hattest.'));
    } else {
      info.append(el('b', {}, 'Noch kein Pass'), el('p', { class: 'small muted' }, 'Die Gratis-Aufgaben kannst du ohne Pass üben. Probetests gibt es im Pass oder im Probetest-Paket.'));
    }
    const code = el('input', { type: 'text', class: 'date-in', placeholder: 'Gutscheincode', 'aria-label': 'Gutscheincode', autocomplete: 'off', autocapitalize: 'characters', maxlength: '40' }) as HTMLInputElement;
    const go = el('button', { class: 'btn primary', type: 'button' }, 'Einlösen') as HTMLButtonElement;
    const msg = el('p', { class: 'small acc-msg' });
    msg.hidden = true;
    const redeem = async () => {
      if (!code.value.trim()) return;
      go.disabled = true; msg.hidden = true;
      try {
        const { status, data } = await api('/api/voucher', { code: code.value.trim() });
        if (status === 200) {
          toast('Gutschein eingelöst.');
          await loadPasses();
          if (inApp()) setTimeout(() => location.reload(), 700); else notify();
          return;
        }
        msg.textContent = errText(data.code); msg.hidden = false;
      } catch { msg.textContent = errText(); msg.hidden = false; } finally { go.disabled = false; }
    };
    go.addEventListener('click', () => void redeem());
    code.addEventListener('keydown', (e) => { if (e.key === 'Enter') void redeem(); });
    box.append(info, el('div', { class: 'row' }, code, go), msg);
  };
  listeners.add(draw);
  draw();
  return box;
}

/* ---------- toast ---------- */

function toast(text: string) {
  let t = document.getElementById('accToast');
  if (!t) { t = el('div', { id: 'accToast', class: 'acc-toast', role: 'status' }); document.body.append(t); }
  t.textContent = text;
  t.hidden = false;
  clearTimeout((t as any)._h);
  (t as any)._h = setTimeout(() => { t!.hidden = true; }, 4500);
}

/** Stays until it is clicked; does not cover a running task. */
function notice(text: string, label: string, action: () => void) {
  document.getElementById('accNotice')?.remove();
  const go = el('button', { class: 'acc-notice-go', type: 'button' }, label);
  const x = el('button', { class: 'acc-notice-x', type: 'button', 'aria-label': 'Hinweis schließen' }, '×');
  const box = el('div', { id: 'accNotice', class: 'acc-toast acc-notice', role: 'alert' }, el('span', {}, text), go, x);
  go.addEventListener('click', () => { box.remove(); action(); });
  x.addEventListener('click', () => box.remove());
  document.body.append(box);
}

/* ---------- start ---------- */

const NOTICES: Record<string, string> = {
  bestaetigt: 'E-Mail bestätigt. Willkommen bei Prepvio!',
  angemeldet: 'Du bist angemeldet.',
  'google-fehler': 'Die Anmeldung mit Google hat nicht geklappt. Bitte versuch es noch einmal.',
  'google-aus': 'Die Anmeldung mit Google ist noch nicht eingerichtet.',
  geloescht: 'Dein Konto und alle Daten darin sind gelöscht.',
};

/** Notices that need the person to do something: they open the dialog. */
const ASK: Record<string, [Mode, string]> = {
  'link-ungueltig': ['login', 'Dieser Bestätigungslink ist abgelaufen. Melde dich mit E-Mail und Passwort an, dann schicken wir dir einen neuen.'],
  'schon-bestaetigt': ['login', 'Deine E-Mail ist schon bestätigt. Melde dich einfach an.'],
  alter: ['register', 'Neu bei Prepvio? Bestätige hier, dass du mindestens 18 bist, und registriere dich dann mit Google oder E-Mail.'],
};

/** The page was opened from a mail or by Google and still has something to show (see ensureLatest in main.ts). */
let arrival = false;

async function init(): Promise<void> {
  watchStorage();
  pageOwner = readMeta().owner;
  const url = new URL(location.href);
  const arrived = url.searchParams.get('konto');
  resetToken = url.searchParams.get('reset') || '';
  arrival = !!(arrived || resetToken);
  if (arrival) {
    url.searchParams.delete('konto');
    url.searchParams.delete('reset');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
  }
  try {
    const { status, data } = await api<{ user: AccountUser | null; google: boolean }>('/api/auth/me');
    available = status === 200;
    googleEnabled = !!data.google;
    if (available && data.user) {
      user = data.user;
      // The passes do not wait for the sync, which can take long on a slow connection.
      passesReady = loadPasses().catch(() => undefined);
      if (readMeta().owner !== user.id) await adopt(user);
      else await push();
      await passesReady;
    }
  } catch { /* no answer: `available` says how far it got */ }
  notify();
  if (arrived && NOTICES[arrived]) toast(NOTICES[arrived]);
  if (arrived && ASK[arrived] && available && !user) open(...ASK[arrived]);
  if (resetToken && available) open('reset');

  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void push(true); else void refresh(); });
  window.addEventListener('online', () => void refresh());
  // Another tab signed out or signed in as someone else: this page must not write into their progress.
  window.addEventListener('storage', () => {
    if (frozen || !pageOwner || readMeta().owner === pageOwner) return;
    frozen = true;
    location.reload();
  });
  window.addEventListener('pagehide', () => void push(true));
  document.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('[data-account]');
    if (!b) return;
    e.preventDefault();
    if (user) location.href = '/konto';
    else open('login');
  });
}

export const ready: Promise<void> = init();

export const account = {
  ready,
  user: () => user,
  available: () => available,
  open,
  logout,
  wipe,
  /** True while the page still shows something it was opened for (reset link, notice). */
  arrived: () => arrival,
  panel,
  passPanel,
  pass: (exam: Exam): Pass | null => passes[exam] || null,
  loadMocks,
  onChange(fn: () => void) { listeners.add(fn); return () => listeners.delete(fn); },
};

declare global {
  interface Window { prepvioAccount: typeof account }
}
window.prepvioAccount = account;
