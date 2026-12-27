// Merges progress from two devices, so practising on the laptop never overwrites what was done on the phone.
//
// It is a three-way merge. `base` describes the value at the last sync, so for every single entry (a task, an
// attempt, a finished test) we know which side changed it: only one side -> that side wins; both -> the newer
// one; missing on one side but known before -> it was deleted there. The base keeps short hashes, not content.
// Keys this module does not know are taken as a whole from the side that changed them.

export interface Base {
  /** Hash of the whole value. */
  h: string;
  /** Hash per entry (hashed entry id -> hashed entry). */
  i?: Record<string, string>;
  /** Full value, only for the small counters. */
  v?: unknown;
}
/** Nothing was stored before (progress made before signing in): everything counts as new. */
export const EMPTY: Base = { h: '', i: {}, v: {} };

type Obj = Record<string, any>;
interface Entry { id: string; v: any }
interface Shape {
  /** Splits the value into entries. */
  split(x: any): Entry[];
  /** Puts entries back together (already in order: account first, then new ones from this device). */
  join(list: Entry[]): unknown;
  time?(v: any): number;
  /** What tells two states of an entry apart (default: everything in it). */
  sig?(v: any): unknown;
  /** Both devices changed the entry: how to join them (default: the newer one wins). */
  both?(newer: any, older: any): any;
}

const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);

/** 53-bit string hash (cyrb53), shortened. */
export function hash(s: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36).slice(-9);
}

/** {id: entry} */
const map = (time?: (v: any) => number, cap?: number): Shape => ({
  split: (x) => (isObj(x) ? Object.entries(x).map(([id, v]) => ({ id, v })) : []),
  join: (l) => {
    let list = l;
    if (cap && time && list.length > cap) list = [...list].sort((a, b) => time(b.v) - time(a.v)).slice(0, cap);
    return Object.fromEntries(list.map((e) => [e.id, e.v]));
  },
  time,
});

/** [entry, entry, ...] in the order of `time`, at most `cap` (the newest). Equal ids are told apart by position. */
const list = (id: (v: any) => string, time: (v: any) => number, cap: number): Shape => ({
  split: (x) => {
    const seen = new Map<string, number>();
    return (Array.isArray(x) ? x : []).filter((v) => v != null).map((v) => {
      const k = id(v), n = seen.get(k) || 0;
      seen.set(k, n + 1);
      return { id: n ? `${k}#${n}` : k, v };
    });
  },
  join: (l) => l.map((e, n) => ({ e, n })).sort((a, b) => time(a.e.v) - time(b.e.v) || a.n - b.n).map((x) => x.e.v).slice(-cap),
  time,
});

/** {group: {id: entry}} or {group: [entry with .id]} */
const nested = (asList: boolean, cap: number): Shape => ({
  split: (x) => (isObj(x) ? Object.entries(x).flatMap(([g, sub]) => (asList
    ? (Array.isArray(sub) ? sub : []).filter((v) => v && v.id).map((v: any) => ({ id: `${g}|${v.id}`, v: [g, v] }))
    : Object.entries(isObj(sub) ? sub : {}).map(([k, v]) => ({ id: `${g}|${k}`, v: [g, k, v] })))) : []),
  join: (l) => {
    const out: Obj = {};
    for (const { v } of l) {
      if (asList) (out[v[0]] ||= []).push(v[1]);
      else (out[v[0]] ||= {})[v[1]] = v[2];
    }
    if (asList) for (const g of Object.keys(out)) out[g] = out[g].slice(-cap);
    return out;
  },
});

/** `a`, with gaps filled from `b` (answers given on the other device). */
function fill(a: any, b: any): any {
  if (a == null || a === '') return b ?? a;
  if (Array.isArray(a) && Array.isArray(b)) return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => fill(a[i], b[i]) ?? null);
  if (isObj(a) && isObj(b)) return Object.fromEntries([...new Set([...Object.keys(b), ...Object.keys(a)])].map((k) => [k, fill(a[k], b[k])]));
  return a;
}
const savedAt = (v: any) => Number(v?.savedAt) || 0;
/** An open test or training. The trainers set `savedAt` only when an answer or the position changed, not when
 *  just the clock ran, so an idle device never looks newer. If both went on, no answer is dropped, and the
 *  foreign `tab` makes an open page let go of its own, now incomplete copy. */
const run = {
  time: savedAt,
  sig: savedAt,
  both: (n: any, o: any) => ((n?.rid ?? n?.id) !== (o?.rid ?? o?.id) ? n
    : { ...n, resp: fill(n.resp || {}, o.resp || {}), checked: { ...o.checked, ...n.checked }, savedAt: savedAt(n) + 1, tab: 'sync' }),
};
const single: Shape = {
  split: (x) => (isObj(x) ? [{ id: 'run', v: x }] : []),
  join: (l) => l[0]?.v ?? null,
  ...run,
};

const d = (v: any) => Number(v?.d) || 0;
const date = (v: any) => Number(v?.date ?? v?.d) || 0;
const strings: Shape = {
  split: (x) => (Array.isArray(x) ? [...new Set(x.map(String))].map((s) => ({ id: s, v: s })) : []),
  join: (l) => l.map((e) => e.v).slice(-300),
};

const SHAPES: Record<string, Shape> = {
  // TOEFL (prototype/src/p3_engine.js, public/ext/app-ext.js)
  'toefl.done': map(d),
  'toefl.mistakes': strings,
  'toefl.wrongLog': list((w) => `${w.date}|${w.q}|${w.your}`, date, 150),
  'toefl.log': list((x) => String(x.id), date, 80),
  'toefl.history': list((x) => String(x.id), date, 30),
  'toefl.attempts': list((x) => String(x.key), date, 1500),
  'toefl.wpatterns': list((x) => `${x.key}|${x.cat}|${x.quote}`, date, 400),
  'toefl.runs': { ...map(), ...run },
  'toefl.results': map((v) => Number(v?.finished) || 0, 15),
  'toefl.mockSwap': nested(false, 0),
  'toefl.gen': nested(true, 120),
  'toefl.settings': map(),
  // IELTS (public/ielts/ielts-app.js)
  'ielts.done': map(d),
  'ielts.mistakes': map(d),
  'ielts.subj': map(d),
  'ielts.answers': list((a) => `${a.d}|${a.type}|${a.id}|${a.skill}`, date, 3000),
  'ielts.wrong': list((w) => `${w.d}|${w.id}|${w.q}|${w.your}`, date, 400),
  'ielts.history': list((x) => String(x.id ?? `${x.d}|${x.mock ?? x.name}`), date, 100),
  'ielts.results': list((x) => String(x.id), date, 8),
  'ielts.run': single,
  'ielts.run.train': single,
  'ielts.settings': map(),
};
/** {skill: {c, t, recent?}}: sums that both devices add to. */
const COUNTERS = new Set(['toefl.stats', 'toefl.skills']);
/** Keys that are merged entry by entry. */
export const MERGED_KEYS = [...Object.keys(SHAPES), ...COUNTERS];

const parse = (raw: string | null): any => {
  if (raw == null) return null;
  try { return JSON.parse(raw); } catch { return null; }
};
const entryHash = (v: unknown) => hash(JSON.stringify(v) ?? '').slice(-7);

/** What to remember about a synced value. */
export function baseOf(key: string, raw: string | null): Base {
  const out: Base = { h: raw == null ? '' : hash(raw) };
  const shape = SHAPES[key];
  if (shape) out.i = Object.fromEntries(shape.split(parse(raw)).map((e) => [entryHash(e.id), entryHash(shape.sig ? shape.sig(e.v) : e.v)]));
  else if (COUNTERS.has(key)) out.v = parse(raw) || {};
  return out;
}

function mergeCounters(base: Obj | null, local: Obj, remote: Obj): Obj {
  const out: Obj = {};
  for (const k of new Set([...Object.keys(remote), ...Object.keys(local)])) {
    const l = local[k], r = remote[k];
    if (!l || !r) {
      // Known before but missing on one side: progress was reset there, only what came since counts.
      const x = l || r, b = base?.[k];
      if (!b) { out[k] = x; continue; }
      const t = (Number(x.t) || 0) - (Number(b.t) || 0);
      if (t > 0) out[k] = { ...x, t, c: Math.min(t, Math.max(0, (Number(x.c) || 0) - (Number(b.c) || 0))), ...(Array.isArray(x.recent) ? { recent: x.recent.slice(-t) } : {}) };
      continue;
    }
    if (!base) { out[k] = (l.t || 0) >= (r.t || 0) ? l : r; continue; } // no idea what was counted twice
    const b = base[k] || {};
    const plus = (f: string) => (Number(r[f]) || 0) + Math.max(0, (Number(l[f]) || 0) - (Number(b[f]) || 0));
    out[k] = { ...r, c: plus('c'), t: plus('t') };
    if (Array.isArray(l.recent) || Array.isArray(r.recent)) {
      const fresh = Math.max(0, (Number(l.t) || 0) - (Number(b.t) || 0));
      out[k].recent = [...(r.recent || []), ...(fresh ? (l.recent || []).slice(-fresh) : [])].slice(-30);
    }
  }
  return out;
}

/**
 * Merges this device's value with a newer one from the account. `null` means the key does not exist there.
 * `base` is baseOf() of the last synced value, or null if unknown.
 */
export function merge(key: string, base: Base | null, local: string | null, remote: string | null): string | null {
  if (local === remote) return local;
  if (base) {
    if ((local == null ? '' : hash(local)) === base.h) return remote; // unchanged here
    if ((remote == null ? '' : hash(remote)) === base.h) return local; // unchanged there
  }
  if (local == null) return null; // deleted here on purpose ("Fortschritt zurücksetzen")
  const l = parse(local), r = parse(remote);
  if (COUNTERS.has(key)) {
    if (!isObj(l)) return remote ?? local;
    return JSON.stringify(mergeCounters(base ? (base.v as Obj) || {} : null, l, isObj(r) ? r : {}));
  }
  const shape = SHAPES[key];
  // A key we do not know: this device's change is the newest, unless we never saw the account's value.
  if (!shape) return remote != null && r !== null && (!base || base.h === '') ? remote : local;

  const was = base?.i || {};
  const sign = (v: unknown) => entryHash(shape.sig ? shape.sig(v) : v);
  const here = new Map(shape.split(l).map((e) => [e.id, e.v]));
  const there = new Map(shape.split(r).map((e) => [e.id, e.v]));
  const out: Entry[] = [];
  for (const id of new Set([...there.keys(), ...here.keys()])) {
    const old = was[entryHash(id)];
    const a = here.get(id), b = there.get(id);
    if (!here.has(id) || !there.has(id)) {
      const v = here.has(id) ? a : b;
      if (old === sign(v)) continue; // known before and untouched: the other side deleted it
      out.push({ id, v });
      continue;
    }
    const ha = sign(a), hb = sign(b);
    if (ha === hb || hb === old) out.push({ id, v: a });
    else if (ha === old) out.push({ id, v: b });
    else if (shape.both) out.push({ id, v: shape.time!(a) >= shape.time!(b) ? shape.both(a, b) : shape.both(b, a) });
    else {
      const ta = shape.time ? shape.time(a) : 0, tb = shape.time ? shape.time(b) : 0;
      out.push({ id, v: ta !== tb ? (ta > tb ? a : b) : old === undefined && !shape.time ? b : a });
    }
  }
  return JSON.stringify(shape.join(out));
}

/** Shortens a value that is too long to store by dropping its oldest entries; null if that does not help. */
export function shrink(key: string, raw: string, max: number): string | null {
  const shape = SHAPES[key];
  if (!shape?.time) return null;
  const time = shape.time;
  let entries = shape.split(parse(raw)).map((e, n) => ({ e, n })).sort((a, b) => time(a.e.v) - time(b.e.v) || a.n - b.n).map((x) => x.e);
  let out = raw;
  while (out.length > max && entries.length > 1) {
    entries = entries.slice(Math.ceil(entries.length / 5));
    out = JSON.stringify(shape.join(entries));
  }
  return out.length <= max ? out : null;
}
