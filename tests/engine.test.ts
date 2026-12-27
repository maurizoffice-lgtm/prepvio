import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { allMocks } from './helpers/mocks';

// Runs the generated engine with a minimal fake page, so its pure functions can be tested.
function el(): any {
  const node: any = {
    style: { setProperty() {} }, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, dataset: {}, childNodes: [], children: [],
    append() {}, replaceChildren() {}, setAttribute() {}, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], focus() {}, remove() {},
  };
  node.firstElementChild = { style: {} };
  return node;
}
function load(mocks = true) {
  const mem = new Map<string, string>();
  const win: any = { __PREPVIO_MOCKS: mocks ? allMocks('toefl') : null, addEventListener() {}, scrollTo() {} };
  const ctx: any = vm.createContext({
    window: win, console, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, addEventListener() {},
    localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) },
    document: { getElementById: () => el(), createElement: () => el(), createTextNode: () => el(), addEventListener() {}, body: el(), hidden: false }, Node: class {}, navigator: {},
  });
  for (const f of ['content.js', 'p3_engine.js']) vm.runInContext(readFileSync(`public/legacy/${f}`, 'utf8'), ctx, { filename: f });
  return { run: (code: string) => vm.runInContext(code, ctx) };
}
const E = load();
const json = (code: string) => JSON.parse(E.run(`JSON.stringify(${code})`));

describe('Build a Sentence', () => {
  it('never shows the tiles in the right order', () => {
    expect(json(`POOL.bas.filter(it=>{ const t=basTiles(it).filter(i=>i<it.ans.length); return t.every((v,k)=>!k||v>t[k-1]) || basTiles(it).length!==basChunks(it).length; }).map(x=>x.id)`)).toEqual([]);
  });
  it('accepts the listed alternative orders and only those', () => {
    const score = (id: string, order: number[]) => json(`SCORE.bas({type:'bas',id:'${id}'},{slots:${JSON.stringify(order)}}).c`);
    expect(json(`POOL.bas.filter(x=>x.alt).map(x=>x.id).sort()`)).toEqual(['mbs62', 'mbs88', 'mbs92']);
    for (const id of ['mbs92', 'mbs62', 'mbs88']) {
      expect(score(id, [0, 1, 2, 3])).toBe(1);
      expect(score(id, [0, 1, 3, 2])).toBe(1);
      expect(score(id, [1, 0, 2, 3])).toBe(0);
    }
    expect(json(`POOL.bas.filter(x=>x.alt).every(x=>x.alt.every(a=>a.slice().sort().join()===x.ans.slice().sort().join()))`)).toBe(true);
  });
});

describe('mock test result', () => {
  const run = (resp: string, seen: string) => `(()=>{ const r=buildMock(MOCKS[0]); r.finished=1; r.seen=${seen}; r.resp=(${resp})(r); const x=computeResults(r); return {b:bandsOf(x), overall:x.overall, avg:x.avg, prov:x.prov, full:x.full, un:Object.keys(x.sec).filter(k=>x.sec[k].unreached)}; })()`;
  const all = `{'0-0':1,'1-0':1,'2-0':1,'3-0':1}`;
  it('unanswered tasks count as 0, the result is final', () => {
    expect(json(run('()=>({})', all))).toEqual({ b: { reading: 1, listening: 1, writing: 1, speaking: 1 }, overall: 1, avg: 1, prov: false, full: true, un: [] });
  });
  it('parts that were never opened have no band and there is no overall band', () => {
    const r = json(run('()=>({})', `{'0-0':1}`));
    expect(r.un).toEqual(['listening', 'writing', 'speaking']);
    expect(r.b.listening).toBeNull();
    expect(r.overall).toBeNull();
  });
  it('a written but unrated text makes the band provisional', () => {
    const r = json(run(`r=>{ const ui=r.secs[2].units.findIndex(u=>u.type==='email'); return {['2-'+ui]:{text:'Dear Sir'}}; }`, all));
    expect(r.prov).toBe(true);
  });
});

describe('AI-written items', () => {
  const daily = `{kind:'Notice',title:'T',text:'x',qs:[{q:'a',o:['1','2','3','4'],a:0},{q:'b',o:['1','2','3','4'],a:1},{q:'c',o:['1','2','3','4'],a:2}]}`;
  it('accepts an array, {items} and a bare object, and drops broken entries', () => {
    expect(json(`genList('daily',[${daily}]).length`)).toBe(1);
    expect(json(`genList('daily',{items:[${daily},null,'x']}).length`)).toBe(1);
    expect(json(`genList('daily',${daily}).length`)).toBe(1);
    expect(json(`genList('email',{situation:'s',task:'t',bullets:['a','b','c']}).length`)).toBe(1);
    expect(json(`genList('daily',null).length`)).toBe(0);
  });
  it('one broken question does not reject the item', () => {
    expect(json(`normGen('daily',{text:'x',qs:[{q:'a',o:['1','2','3','4'],a:0},{q:'b',o:['1'],a:1},{q:'c',o:['1','2','3','4'],a:2}]},'t1').qs.length`)).toBe(2);
  });
  it('mock replacements keep the number of questions; requests stay within the server limit', () => {
    expect(json(`(()=>{ const o=POOL.daily.find(x=>x.mock&&x.qs.length===2); const it=normGen('daily',${daily},'gdailyx'); POOL.daily.push(it); return [fitForMock('daily','gdailyx',o.id), it.qs.length]; })()`)).toEqual([true, 2]);
    expect(json('GEN_CHUNK')).toBeLessThanOrEqual(8);
  });
});

describe('stored work', () => {
  it('empty answer arrays are no work', () => {
    expect(json(`[{ans:[null,null]},{vals:['','']},{slots:[null],tiles:[1,0]},{played:true,audioDone:true},{tx:[''],step:1}].map(hasContent)`)).toEqual([false, false, false, false, false]);
    expect(json(`[{ans:[null,2]},{ans:[0]},{vals:['','a']},{slots:[null,0]},{text:'Hi'},{sc:[0]}].map(hasContent)`)).toEqual([true, true, true, true, true, true]);
  });
  it('a paused training continues without tasks that are gone', () => {
    const r = json(`dropMissing({secs:[{key:'reading',units:[{type:'cw',id:'nope'},{type:'cw',id:'cw1'},{type:'cw',id:'cw2'}]}],resp:{'0-1':{vals:['a']}},si:0,ui:0,seen:{'0-1':1}})`);
    expect(r.secs[0].units.map((u: any) => u.id)).toEqual(['cw1', 'cw2']);
    expect(r.resp).toEqual({ '0-0': { vals: ['a'] } });
    expect([r.si, r.ui]).toEqual([0, 0]);
  });
});

describe('weaknesses', () => {
  it('only question types under 85 % count', () => {
    E.run(`store.set('skills',{'r-detail':{c:9,t:10,recent:[1,1,1,1,1,1,1,1,1,0]},'r-vocab':{c:2,t:5,recent:[1,1,0,0,0]},'l-main':{c:0,t:3,recent:[0,0,0]}})`);
    expect(json('weaknesses().map(x=>x.skill)')).toEqual(['r-vocab']);
  });
});
