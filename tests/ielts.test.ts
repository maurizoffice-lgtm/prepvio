import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { IELTS_FILES } from '../src/generated/ielts-files';
import { allMocks } from './helpers/mocks';

// Load the IELTS content files exactly as the browser does.
function loadPool() {
  const ctx = vm.createContext({ console });
  vm.runInContext('var window = globalThis;', ctx);
  (ctx as any).__PREPVIO_MOCKS = allMocks('ielts');
  for (const f of IELTS_FILES) vm.runInContext(readFileSync(`public/ielts/${f}`, 'utf8'), ctx, { filename: f });
  return vm.runInContext('window.IELTS_POOL', ctx) as Record<string, any[]>;
}
const POOL = loadPool();
const TYPES = ['irtf', 'irhd', 'irgc', 'irmc', 'irp', 'il1', 'il2', 'il3', 'il4', 'it1', 'it2', 'isp1', 'isp2', 'isp3'];
const nq = (it: any) => (it.groups || []).reduce((a: number, g: any) => a + g.qs.length, 0);

describe('IELTS content', () => {
  it('has training items for every task type', () => {
    for (const t of TYPES) expect((POOL[t] || []).filter((x) => !x.mock).length, t).toBeGreaterThan(0);
  });
  it('has unique ids', () => {
    const ids = Object.values(POOL).flat().map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('keeps mock items out of training: every mock item is flagged and prefixed', () => {
    for (const items of Object.values(POOL)) for (const it of items) expect(!!it.mock, it.id).toBe(/^m[A-Z]_/.test(it.id));
  });
  for (const L of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J']) {
    it(`mock ${L} has full length: listening 4x10, reading 3 passages with 40 questions, 2 writing tasks, 3 speaking parts`, () => {
      const m = (t: string) => (POOL[t] || []).filter((x) => x.id.startsWith(`m${L}_`));
      const lis = ['il1', 'il2', 'il3', 'il4'].map((t) => m(t));
      for (const part of lis) { expect(part.length).toBe(1); expect(nq(part[0])).toBe(10); }
      const rd = m('irp');
      expect(rd.length).toBe(3);
      expect(rd.reduce((a, x) => a + nq(x), 0)).toBe(40);
      for (const t of ['it1', 'it2', 'isp1', 'isp2', 'isp3']) expect(m(t).length, t).toBe(1);
    });
  }
  it('has well-formed questions', () => {
    for (const items of Object.values(POOL)) for (const it of items) for (const g of it.groups || []) for (const q of g.qs) {
      const where = `${it.id}: ${q.q}`;
      if (g.k === 'gap') {
        expect(String(q.q).split('___').length - 1, where).toBe(1);
        expect(Array.isArray(q.acc) && q.acc.length > 0, where).toBe(true);
      } else if (g.k === 'match') {
        expect(q.a >= 0 && q.a < g.opts.length, where).toBe(true);
      } else if (g.k === 'tfng' || g.k === 'ynng') {
        expect([0, 1, 2], where).toContain(q.a);
      } else {
        expect(q.a >= 0 && q.a < q.o.length, where).toBe(true);
      }
      expect(typeof q.ex === 'string' && q.ex.length > 10, where).toBe(true);
    }
  });
  it('keeps every pie chart at 100 %', () => {
    for (const it of POOL.it1 || []) {
      const c = it.chart; if (!c || c.type !== 'pie') continue;
      for (const p of c.pies || [{ parts: c.parts }]) expect(p.parts.reduce((a: number, x: any) => a + x.value, 0), it.id).toBeCloseTo(100, 0);
    }
  });
});

// The answer check lives inside the browser script; run exactly that part of the source.
function answerCheck() {
  const src = readFileSync('public/ielts/ielts-app.js', 'utf8');
  const part = src.slice(src.indexOf('const norm ='), src.indexOf('function isRight('));
  return vm.runInNewContext(`(() => { ${part}; return gapCheck; })()`) as (g: any, q: any, v: string) => { ok: boolean; over?: boolean; empty?: boolean };
}
describe('IELTS gap answers', () => {
  const check = answerCheck();
  it('accepts every answer the key lists, also in other spellings', () => {
    for (const items of Object.values(POOL)) for (const it of items) for (const g of it.groups || []) if (g.k === 'gap') for (const q of g.qs) for (const a of q.acc) {
      for (const v of [a, a.toUpperCase(), ` ${a} `, a.replace(/-/g, ' '), a.replace(/^£/, ''), `${a}.`]) expect(check(g, q, v).ok, `${it.id}: "${v}"`).toBe(true);
    }
  });
  it('treats currency signs, thousands separators and times as spelling variants', () => {
    const q = (acc: string[], text = 'Cost: ___') => ({ q: text, acc });
    expect(check({ limit: 1 }, q(['28'], '£___'), '£28').ok).toBe(true);
    expect(check({ limit: 1 }, q(['1,200']), '1200').ok).toBe(true);
    expect(check({ limit: 1 }, q(['9:30']), '9.30').ok).toBe(true);
    expect(check({ limit: 1 }, q(['6.5']), '65').ok).toBe(false);
    expect(check({ limit: 1 }, q(['07723418905']), '07723 418 905').ok).toBe(true);
    expect(check({ limit: 1 }, q(['twenty-eight']), 'twenty eight').ok).toBe(true);
  });
  it('rejects wrong, empty and too long answers', () => {
    const q = { q: '___', acc: ['library'] };
    expect(check({ limit: 1 }, q, 'librari').ok).toBe(false);
    expect(check({ limit: 1 }, q, '  ')).toMatchObject({ ok: false, empty: true });
    expect(check({ limit: 1 }, q, 'the library')).toMatchObject({ ok: false, over: true });
  });
});
