import { describe, expect, it } from 'vitest';
import { baseOf, EMPTY, merge, shrink } from '../src/merge';

const J = JSON.stringify;
const m = (key: string, base: unknown, local: unknown, remote: unknown) =>
  JSON.parse(merge(key, base === null ? null : baseOf(key, J(base)), J(local), J(remote))!);

describe('merging progress of two devices', () => {
  it('keeps tasks done on both devices, the newer result per task', () => {
    const base = { 'cw:1': { d: 1, c: 5, n: 10 } };
    expect(m('toefl.done', base, { ...base, 'daily:1': { d: 2 } }, { 'cw:1': { d: 3, c: 9, n: 10 }, 'daily:2': { d: 3 } }))
      .toEqual({ 'cw:1': { d: 3, c: 9, n: 10 }, 'daily:1': { d: 2 }, 'daily:2': { d: 3 } });
    expect(m('ielts.done', {}, { a: { d: 5, c: 1 } }, { a: { d: 4, c: 0 } })).toEqual({ a: { d: 5, c: 1 } });
  });

  it('takes a grade added to an entry whose date did not change', () => {
    const e = { d: 1, score: null };
    expect(m('toefl.done', { a: e, b: e }, { a: { d: 1, score: 4 }, b: e }, { a: e, b: { d: 1, score: 3 } })).toEqual({ a: { d: 1, score: 4 }, b: { d: 1, score: 3 } });
  });

  it('removes a solved mistake although the other device still lists it, and keeps new ones', () => {
    expect(m('toefl.mistakes', ['x', 'y'], ['y', 'neu1'], ['x', 'y', 'neu2']).sort()).toEqual(['neu1', 'neu2', 'y']);
    expect(m('ielts.mistakes', { x: { d: 1 } }, {}, { x: { d: 1 }, z: { d: 2 } })).toEqual({ z: { d: 2 } });
  });

  it('does not bring back a finished run, but keeps the other device\'s run', () => {
    const run = (id: string, savedAt: number) => ({ [id]: { id, savedAt, secs: [] } });
    expect(Object.keys(m('toefl.runs', run('a', 1), {}, { ...run('a', 1), ...run('b', 2) }))).toEqual(['b']);
    expect(m('toefl.runs', run('a', 1), run('a', 5), run('a', 9)).a.savedAt).toBe(10);
  });

  it('an idle device never replaces answers given on the other one', () => {
    const r = (savedAt: number, ans: unknown, secLeft: number) => ({ a: { id: 'a', savedAt, tab: 't' + savedAt, secLeft, resp: { '0:0': { vals: ans } } } });
    // only the clock ran here
    expect(m('toefl.runs', r(1, ['x', ''], 99), r(1, ['x', ''], 50), r(7, ['x', 'y'], 80))).toEqual(r(7, ['x', 'y'], 80));
    // finished on the other device, only the clock ran here
    expect(m('toefl.runs', r(1, ['x'], 99), r(1, ['x'], 50), {})).toEqual({});
    // both went on: all answers stay and open pages let go
    const both = m('toefl.runs', r(1, ['', '', ''], 99), r(5, ['a', '', 'c'], 50), r(4, ['b', 'b', ''], 60)).a;
    expect(both.resp['0:0'].vals).toEqual(['a', 'b', 'c']);
    expect(both).toMatchObject({ savedAt: 6, tab: 'sync' });
    const q = (savedAt: number, resp: unknown) => ({ rid: 'r', savedAt, tab: 'x', resp });
    expect(m('ielts.run', q(1, {}), q(1, {}), q(3, { w: { text: 'essay' } })).resp.w.text).toBe('essay');
    expect(m('ielts.run', q(1, {}), q(4, { a: { k: 1 } }), q(3, { a: { l: 2 } })).resp.a).toEqual({ k: 1, l: 2 });
  });

  it('counts only what came after a reset on the other device', () => {
    expect(m('toefl.stats', { cw: { c: 10, t: 15 } }, { cw: { c: 11, t: 16 } }, {})).toEqual({ cw: { c: 1, t: 1 } });
    expect(JSON.parse(merge('toefl.stats', EMPTY, J({ cw: { c: 5, t: 5 } }), J({ cw: { c: 5, t: 5, x: 1 } }))!).cw.t).toBe(10);
  });

  it('merges lists by id, in order of time and capped', () => {
    expect(m('toefl.history', [{ id: 'a', date: 1 }], [{ id: 'a', date: 1 }, { id: 'c', date: 3 }], [{ id: 'a', date: 1, overall: 4 }, { id: 'b', date: 2 }]))
      .toEqual([{ id: 'a', date: 1, overall: 4 }, { id: 'b', date: 2 }, { id: 'c', date: 3 }]);
    const many = Array.from({ length: 100 }, (_, i) => ({ id: 'r' + i, date: i }));
    expect(m('toefl.log', [], many.slice(0, 60), many.slice(60))).toEqual(many.slice(-80));
    const old = (n: number) => ({ d: n, mock: 'A', overall: n });
    expect(m('ielts.history', [], [old(1)], [old(2)])).toHaveLength(2);
  });

  it('keeps several equal answers of the same task', () => {
    const a = (ok: boolean) => ({ d: 1, type: 'irmc', id: 'x', skill: 's', ok });
    expect(m('ielts.answers', [], [a(true), a(true), a(false)], [{ ...a(true), d: 2 }])).toHaveLength(4);
  });

  it('adds counters of both devices once', () => {
    const base = { cw: { c: 5, t: 10, recent: [1, 0] } };
    expect(m('toefl.skills', base, { cw: { c: 6, t: 12, recent: [1, 0, 1, 0] } }, { cw: { c: 8, t: 13, recent: [1, 0, 1, 1, 1] }, lcr: { c: 1, t: 1, recent: [1] } }))
      .toEqual({ cw: { c: 9, t: 15, recent: [1, 0, 1, 1, 1, 1, 0] }, lcr: { c: 1, t: 1, recent: [1] } });
    // without a known base nothing is counted twice
    expect(m('toefl.stats', null, { cw: { c: 5, t: 10 } }, { cw: { c: 6, t: 12 } })).toEqual({ cw: { c: 6, t: 12 } });
  });

  it('merges replaced mock tasks, generated tasks and settings', () => {
    expect(m('toefl.mockSwap', { A: {} }, { A: { 'cw:1': 'g1' } }, { A: { 'cw:2': 'g2' }, B: { x: 'g3' } })).toEqual({ A: { 'cw:1': 'g1', 'cw:2': 'g2' }, B: { x: 'g3' } });
    expect(m('toefl.gen', {}, { cw: [{ id: '1' }] }, { cw: [{ id: '2' }], bas: [{ id: '3' }] })).toEqual({ cw: [{ id: '2' }, { id: '1' }], bas: [{ id: '3' }] });
    expect(m('toefl.settings', { rate: 1.15, audio: 'auto' }, { rate: 1.3, audio: 'auto' }, { rate: 1.15, audio: 'us' })).toEqual({ rate: 1.3, audio: 'us' });
  });

  it('progress made before signing in is added to the account; defaults do not win over it', () => {
    expect(JSON.parse(merge('toefl.stats', EMPTY, '{"cw":{"c":1,"t":2}}', '{"cw":{"c":5,"t":5}}')!)).toEqual({ cw: { c: 6, t: 7 } });
    expect(JSON.parse(merge('toefl.settings', EMPTY, '{"rate":1.15}', '{"rate":1.3}')!)).toEqual({ rate: 1.3 });
    expect(merge('toefl.testDate', EMPTY, '"2027-01-01"', '"2027-02-02"')).toBe('"2027-02-02"');
  });

  it('empty defaults of a fresh device never delete anything', () => {
    for (const [k, v] of [['toefl.done', '{"a":{"d":1}}'], ['toefl.log', '[{"id":"1","date":1}]'], ['toefl.mistakes', '["a"]']]) {
      const empty = v[0] === '{' ? '{}' : '[]';
      expect(merge(k, null, empty, v)).toBe(v);
      expect(merge(k, baseOf(k, null), empty, v)).toBe(v);
    }
  });

  it('unknown keys: the side that changed wins', () => {
    const b = baseOf('toefl.other', '1');
    expect(merge('toefl.other', b, '1', '2')).toBe('2');
    expect(merge('toefl.other', b, '3', '1')).toBe('3');
    expect(merge('toefl.other', b, '3', '2')).toBe('3');
  });

  it('a reset on this device stays a reset; a reset elsewhere keeps newer work', () => {
    const done = '{"a":{"d":1}}';
    expect(merge('toefl.done', baseOf('toefl.done', done), null, '{"a":{"d":1},"b":{"d":2}}')).toBeNull();
    expect(JSON.parse(merge('toefl.done', baseOf('toefl.done', done), '{"a":{"d":1},"b":{"d":2}}', null)!)).toEqual({ b: { d: 2 } });
  });

  it('survives broken values', () => {
    expect(merge('toefl.done', null, 'kaputt', '{"a":{"d":1}}')).toBe('{"a":{"d":1}}');
    expect(merge('toefl.log', null, 'null', '[{"id":"1","date":1}]')).toBe('[{"id":"1","date":1}]');
  });

  it('shrinks a list that grew too long by its oldest entries', () => {
    const a = J(Array.from({ length: 100 }, (_, i) => ({ key: 'k' + i, date: i, resp: 'x'.repeat(100) })));
    const s = JSON.parse(shrink('toefl.attempts', a, 5000)!);
    expect(J(s).length).toBeLessThanOrEqual(5000);
    expect(s[s.length - 1].key).toBe('k99');
  });
});
