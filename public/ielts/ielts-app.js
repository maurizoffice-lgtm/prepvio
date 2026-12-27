/* Prepvio IELTS Academic trainer.
   A self-contained app (own storage prefix "ielts.") that uses the same page shell and design
   as the TOEFL trainer. Content files call IELTS_ADD(type, items) before this script runs.
   All practice material is original; IELTS is a trademark of the IELTS partners. */
(function(){
'use strict';
const APP = document.getElementById('app');
const BAR = document.getElementById('barInner');
const PBAR = document.getElementById('pbar');
const TABBAR = document.getElementById('tabbar');
const POOL = window.IELTS_POOL || {};

/* ---------- small helpers ---------- */
function h(tag, attrs, ...kids){
  const el = document.createElement(tag);
  if (attrs) for (const [k,v] of Object.entries(attrs)){
    if (v==null || v===false) continue;
    if (k==='class') el.className = v;
    else if (k==='svg') el.innerHTML = v; /* static icon markup from this file only */
    else if (k.startsWith('on') && typeof v==='function') el.addEventListener(k.slice(2), v);
    else if (k==='value') el.value = v;
    else el.setAttribute(k, v===true ? '' : v);
  }
  for (const c of kids.flat(Infinity)){ if (c==null || c===false) continue; el.append(c instanceof Node ? c : document.createTextNode(String(c))); }
  return el;
}
function toast(msg){ if (window.__PREPVIO_AI_MSG){ msg = window.__PREPVIO_AI_MSG; window.__PREPVIO_AI_MSG = null; } const t=document.getElementById('toast'); if (!t) return; t.textContent=msg; t.hidden=false; clearTimeout(toast._t); toast._t=setTimeout(()=>t.hidden=true, 3200); }
const store = {
  get(k, d){ try{ const v=localStorage.getItem('ielts.'+k); return v==null? d : JSON.parse(v);}catch(e){ return d; } },
  /* false when the browser storage is full or blocked */
  set(k, v){ try{ localStorage.setItem('ielts.'+k, JSON.stringify(v)); return true; }catch(e){ return false; } },
  drop(k){ try{ localStorage.removeItem('ielts.'+k); }catch(e){} }
};
const SETTINGS = Object.assign({rate:1, accent:'mix'}, store.get('settings', {}));
const saveSettings = () => store.set('settings', SETTINGS);
function hash(s){ let x=2166136261; for (let i=0;i<s.length;i++){ x^=s.charCodeAt(i); x=Math.imul(x,16777619); } return x>>>0; }
function shuffledIdx(n, seed){ const a=[...Array(n).keys()]; let s=hash(seed)||1; for (let i=n-1;i>0;i--){ s=Math.imul(s^(s>>>15),2246822507)>>>0; const j=s%(i+1); [a[i],a[j]]=[a[j],a[i]]; } return a; }
const sleep = ms => new Promise(r=>setTimeout(r, ms));
const uid = () => Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const aufg = n => n+(n===1?' Aufgabe':' Aufgaben');
const isMockId = id => /^m[A-Z]_/.test(id);
/* Buttons that move on: a new page puts the next button under the pointer, so the second half of a
   double click must not trigger it. */
let SHOWN_AT = 0;
const guard = fn => e => { if (performance.now()-SHOWN_AT < 400) return; return fn(e); };
document.head.append(h('style',null,
  '.ielts-ui:focus{outline:none}.ig-axis{font:500 12px/1 var(--f-body,sans-serif);fill:#555a7c}'
  +'.ig-brief{display:grid;gap:10px}.ig-brief-row{display:grid;grid-template-columns:minmax(150px,1.3fr) minmax(80px,2fr) auto;gap:12px;align-items:center}'
  +'.ig-weak{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px}'
  +'textarea.ig-typed{min-height:0}details.ilist{border:0;padding:0;background:none;box-shadow:none}.ig-segwrap{flex-wrap:wrap;max-width:100%}'
  +'.ig-dialog{border:0;border-radius:20px;padding:24px;max-width:min(440px,92vw);color:var(--ink);background:#fff;box-shadow:0 30px 80px -20px rgba(14,16,36,.5)}.ig-dialog::backdrop{background:rgba(14,16,36,.55)}'
  +'@media (max-width:560px){.ig-brief-row{grid-template-columns:1fr auto}.ig-brief-row .meter{grid-column:1/-1;order:3}}'));
const words = s => String(s||'').trim().split(/\s+/).filter(Boolean).length;
const fmtTime = s => { s=Math.max(0,Math.round(s)); return Math.floor(s/60)+':'+String(s%60).padStart(2,'0'); };
/* What the IELTS pass opens comes from the account (server: functions/_lib/passes.ts). */
const PASS = () => (window.prepvioAccount && window.prepvioAccount.pass && window.prepvioAccount.pass('ielts')) || {active:false, mocks:0};
const unlocked = () => !!PASS().active;
const fmtBand = b => b==null ? '–' : (Math.round(b*2)/2).toFixed(1).replace('.',',');

/* ---------- structure ---------- */
const IC = {
  reading:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2 5h7a3 3 0 0 1 3 3v12a2 2 0 0 0-2-2H2z"/><path d="M22 5h-7a3 3 0 0 0-3 3v12a2 2 0 0 1 2-2h8z"/></svg>',
  listening:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1v-6h3zM3 19a2 2 0 0 0 2 2h1v-6H3z"/></svg>',
  writing:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  speaking:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v5"/></svg>'
};
const SEC = {
  reading:{name:'Reading', de:'Lesen', time:60*60, exam:'40 Fragen · 60 Min · 3 Texte', text:'Drei lange Sachtexte mit je 13 bis 14 Fragen. Du findest Informationen, erkennst die Meinung des Autors, ordnest Überschriften zu und füllst Lücken mit Wörtern aus dem Text.', tip:'Plane 20 Minuten pro Text. Text 3 ist meist der schwerste. Es gibt keine Extrazeit zum Übertragen.'},
  listening:{name:'Listening', de:'Hören', time:40*60, exam:'40 Fragen · ca. 30 Min · 4 Teile', text:'Vier Aufnahmen, jede nur einmal: ein Alltagsgespräch, ein Alltagsmonolog, ein Gespräch an der Uni und eine Vorlesung. Du beantwortest die Fragen während du hörst.', tip:'Lies die Fragen vorher. Achte auf Korrekturen („Dienstag … nein, Donnerstag“) und schreib Namen und Zahlen exakt.'},
  writing:{name:'Writing', de:'Schreiben', time:60*60, exam:'2 Aufgaben · 60 Min', text:'Task 1: eine Grafik, Tabelle oder einen Prozess in mindestens 150 Wörtern beschreiben. Task 2: ein Essay mit mindestens 250 Wörtern. Task 2 zählt doppelt.', tip:'Etwa 20 Minuten für Task 1, 40 für Task 2. In Task 1 nie den Überblick (Overview) vergessen.'},
  speaking:{name:'Speaking', de:'Sprechen', time:0, exam:'3 Teile · 11 bis 14 Min', text:'Teil 1: Fragen zu dir und Alltagsthemen. Teil 2: eine Themenkarte, 1 Minute Vorbereitung, bis zu 2 Minuten sprechen. Teil 3: eine Diskussion zum Thema aus Teil 2.', tip:'Antworte in Teil 1 mit zwei, drei Sätzen. Sprich in Teil 2 die vollen zwei Minuten. In Teil 3 begründen und Beispiele geben.'}
};
const SECS = ['reading','listening','writing','speaking'];
/* order of the parts in a test and in result tables */
const EXAM_ORDER = ['listening','reading','writing','speaking'];
const TYPES = {
  irtf:{sec:'reading', name:'True / False / Not Given', de:'Ein Text mit Aussagen, die du als TRUE, FALSE oder NOT GIVEN einordnest (oder YES, NO, NOT GIVEN bei Meinungen).', trains:'Den Unterschied zwischen „steht das Gegenteil da“ und „steht gar nicht da“. Die häufigste Fehlerquelle im Test.'},
  irhd:{sec:'reading', name:'Matching Headings', de:'Ein Text mit Absätzen A, B, C … Du ordnest jedem Absatz die passende Überschrift zu. Es gibt mehr Überschriften als Absätze.', trains:'Die Hauptidee eines Absatzes erkennen statt einzelne Wörter zu vergleichen.'},
  irgc:{sec:'reading', name:'Completion und Short Answer', de:'Zusammenfassung, Notizen, Sätze oder Kurzantworten mit Wörtern aus dem Text ergänzen. Das Wortlimit zählt.', trains:'Gezielt suchen, Wortlimit einhalten und Wörter exakt übernehmen.'},
  irmc:{sec:'reading', name:'Multiple Choice und Matching', de:'Multiple Choice, Aussagen Personen oder Theorien zuordnen und Satzenden ergänzen.', trains:'Umschreibungen (Paraphrasen) erkennen und Fallen mit Wörtern aus dem Text vermeiden.'},
  irp:{sec:'reading', name:'Ganze Passage', de:'Ein langer Text (rund 600 bis 900 Wörter) mit 13 bis 14 Fragen aus verschiedenen Aufgabentypen, wie im echten Test.', trains:'Zeiteinteilung über einen ganzen Text: rund 20 Minuten pro Text.'},
  il1:{sec:'listening', name:'Part 1 · Alltagsgespräch', de:'Zwei Personen, z. B. eine Buchung oder Anfrage. Meist Formulare oder Notizen ausfüllen.', trains:'Namen, Zahlen, Daten und Adressen exakt mitschreiben, Korrekturen im Gespräch bemerken.'},
  il2:{sec:'listening', name:'Part 2 · Monolog Alltag', de:'Eine Person spricht, z. B. eine Führung oder eine Einweisung. Multiple Choice und Zuordnung.', trains:'Einem längeren Vortrag folgen und Informationen den richtigen Orten oder Angeboten zuordnen.'},
  il3:{sec:'listening', name:'Part 3 · Gespräch an der Uni', de:'Studierende und Tutor sprechen über ein Projekt oder eine Hausarbeit.', trains:'Meinungen, Zustimmung und Ablehnung mehrerer Sprecher auseinanderhalten.'},
  il4:{sec:'listening', name:'Part 4 · Vorlesung', de:'Ein akademischer Vortrag ohne Unterbrechung. Meist Notizen mit einem Wort pro Lücke.', trains:'Fachvokabular und den Aufbau einer Vorlesung erfassen, ohne den Faden zu verlieren.'},
  it1:{sec:'writing', name:'Task 1 · Grafik beschreiben', de:'Eine Grafik, Tabelle oder einen Prozess in mindestens 150 Wörtern zusammenfassen. Etwa 20 Minuten.', trains:'Overview, Hauptmerkmale auswählen, Vergleiche und Trend-Wortschatz.'},
  it2:{sec:'writing', name:'Task 2 · Essay', de:'Ein Essay zu einer Meinung, einem Problem oder einer Diskussion, mindestens 250 Wörter. Etwa 40 Minuten.', trains:'Klare Position, alle Teile der Frage beantworten, Absätze mit Begründung und Beispiel.'},
  isp1:{sec:'speaking', name:'Part 1 · Interview', de:'Vier bis fünf kurze Fragen zu Alltagsthemen. Je etwa 30 Sekunden antworten.', trains:'Natürlich und ausführlich genug antworten, ohne auswendig gelernt zu klingen.'},
  isp2:{sec:'speaking', name:'Part 2 · Cue Card', de:'Eine Themenkarte: 1 Minute Vorbereitung mit Notizen, dann bis zu 2 Minuten am Stück sprechen.', trains:'Zwei Minuten flüssig erzählen und alle Punkte der Karte abdecken.'},
  isp3:{sec:'speaking', name:'Part 3 · Diskussion', de:'Abstraktere Fragen zum Thema aus Teil 2. Je etwa 45 Sekunden antworten.', trains:'Meinungen begründen, vergleichen, Beispiele geben und Gedanken weiterentwickeln.'}
};
const TYPE_ORDER = Object.keys(TYPES);
const SKILL = {
  tfng:'TRUE / FALSE / NOT GIVEN', ynng:'YES / NO / NOT GIVEN', headings:'Matching Headings', info:'Matching Information',
  features:'Matching Features', endings:'Satzenden zuordnen', gap:'Lückentext mit Wortlimit', short:'Kurzantworten', mcq:'Multiple Choice',
  'L-gap':'Hören: Formular und Notizen', 'L-mcq':'Hören: Multiple Choice', 'L-match':'Hören: Zuordnung'
};
const CRIT_W = {ta:'Task Achievement / Response', cc:'Coherence and Cohesion', lr:'Lexical Resource', gra:'Grammatical Range and Accuracy'};
const CRIT_S = {fc:'Fluency and Coherence', lr:'Lexical Resource', gra:'Grammatical Range and Accuracy'};

/* ---------- content access ---------- */
const all = t => POOL[t] || [];
const byId = (t,id) => all(t).find(x=>x.id===id);
const trainPool = t => all(t).filter(x=>!x.mock);
const MOCKS = ['A','B','C','D','E','F','G','H','I','J'].map(L=>{
  const p = 'm'+L+'_'; const has = t => all(t).filter(x=>x.mock && x.id.startsWith(p));
  const units = {
    reading: has('irp').map(x=>({type:'irp', id:x.id})),
    listening: ['il1','il2','il3','il4'].flatMap(t=>has(t).map(x=>({type:t, id:x.id}))),
    writing: ['it1','it2'].flatMap(t=>has(t).map(x=>({type:t, id:x.id}))),
    speaking: ['isp1','isp2','isp3'].flatMap(t=>has(t).map(x=>({type:t, id:x.id})))
  };
  return {id:L, name:'Probetest '+L, units};
}).filter(m=>m.units.reading.length && m.units.listening.length);

/* questions of an item, flattened, with group info */
function questions(it){
  const out = []; (it.groups||[]).forEach((g,gi)=>g.qs.forEach((q,qi)=>out.push({g, gi, q, qi, key:gi+'.'+qi})));
  return out;
}
function skillOf(g, type){
  const L = TYPES[type].sec==='listening';
  if (L) return g.k==='gap' ? 'L-gap' : g.k==='match' ? 'L-match' : 'L-mcq';
  if (g.k==='match') return g.sub || 'features';
  if (g.k==='mcq3') return 'mcq';
  if (g.k==='gap') return /\?\s*_{3}\s*$/.test(g.qs[0] && g.qs[0].q || '') ? 'short' : 'gap';
  return g.k;
}
const TFNG = [['TRUE','FALSE','NOT GIVEN'],['YES','NO','NOT GIVEN']];

/* ---------- answer checking ---------- */
const norm = s => String(s||'').toLowerCase().replace(/[’‘`]/g,"'").replace(/[–—-]/g,' ').replace(/[.,;:!?"()]+$/g,'').replace(/^[.,;:!?"(]+/,'').replace(/[£$€]\s*/g,'').replace(/(\d),(?=\d{3}\b)/g,'$1').replace(/(\d)\.(?=\d\d\s*([ap]\.?m\b|$))/g,'$1:').replace(/\s+/g,' ').trim();
const tight = s => norm(s).replace(/ /g,'');
/* The answer key decides: whatever it lists is right in every spelling variant (spaces, hyphens, case, £).
   The word limit only explains why another answer is wrong. */
function gapCheck(g, q, val){
  if (!norm(val)) return {ok:false, empty:true};
  const pct = /___\s*%/.test(q.q||''); const v = pct ? tight(val).replace(/%$/,'') : tight(val);
  if (/£\s*_{3}/.test(q.q||'')){ const money = s => tight(String(s).trim().replace(/\.00$/,'')); if ((q.acc||[]).some(a=>money(a)===money(val))) return {ok:true}; }
  if ((q.acc||[]).some(a=>(pct ? tight(a).replace(/%$/,'') : tight(a))===v)) return {ok:true};
  return String(val).trim().split(/\s+/).length > (g.limit||3) ? {ok:false, over:true} : {ok:false};
}
function isRight(type, it, x, resp){
  const a = resp[x.key];
  if (x.g.k==='gap') return gapCheck(x.g, x.q, a).ok;
  return a!=null && a!=='' && Number(a)===Number(x.q.a);
}
function rightText(x){
  const g=x.g, q=x.q;
  if (g.k==='gap') return (q.acc||[])[0]||'';
  if (g.k==='tfng'||g.k==='ynng') return TFNG[g.k==='ynng'?1:0][q.a];
  if (g.k==='match') return g.opts[q.a];
  return q.o[q.a];
}
function yourText(x, a){
  const g=x.g, q=x.q; if (a==null || a==='') return '(leer)';
  if (g.k==='gap') return a;
  if (g.k==='tfng'||g.k==='ynng') return TFNG[g.k==='ynng'?1:0][a]||'';
  if (g.k==='match') return g.opts[a]||'';
  return q.o[a]||'';
}

/* ---------- band conversion (published average cut-offs; Academic Reading differs slightly from Listening) ---------- */
const RAW_BAND = {
  listening:[[39,9],[37,8.5],[35,8],[32,7.5],[30,7],[26,6.5],[23,6],[18,5.5],[16,5],[13,4.5],[11,4],[8,3.5],[6,3],[4,2.5],[2,2],[1,1]],
  reading:[[39,9],[37,8.5],[35,8],[33,7.5],[30,7],[27,6.5],[23,6],[19,5.5],[15,5],[13,4.5],[10,4],[8,3.5],[6,3],[4,2.5],[2,2],[1,1]]
};
function rawBand(sec, c, t){ const raw = t===40 ? c : Math.round(c/t*40); for (const [min,b] of RAW_BAND[sec]) if (raw>=min) return b; return 0; }
function roundOverall(x){ const f = x - Math.floor(x); const base=Math.floor(x); return f<.25 ? base : f<.75 ? base+.5 : base+1; }
const halfRound = x => Math.round(x*2)/2;

/* ---------- audio: browser voices ---------- */
const VOICE = {airy:['en-GB','f'], glassy:['en-AU','m'], buttery:['en-US','m'], rounded:['en-US','f']};
const FEMALE = /female|woman|libby|sonia|maisie|hazel|susan|serena|kate|karen|natasha|catherine|samantha|ava|allison|zira|jenny|aria|emma|olivia|amy|joanna|salli|kimberly|ivy|moira|tessa|fiona|victoria|google uk english female/i;
const MALE = /male|man|ryan|thomas|daniel|george|william|james|lee|gordon|oliver|arthur|guy|davis|tony|christopher|eric|matthew|joey|justin|alex|fred|google uk english male|rishi/i;
let VOICES = [];
function loadVoices(){ try { VOICES = (speechSynthesis.getVoices()||[]).filter(v=>/^en/i.test(v.lang)); } catch(e){ VOICES=[]; } }
if ('speechSynthesis' in window){ loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
function pickVoice(key){
  let [lang, g] = VOICE[key] || ['en-GB','f'];
  if (SETTINGS.accent==='uk') lang='en-GB'; else if (SETTINGS.accent==='us') lang='en-US';
  const L = VOICES.filter(v=>v.lang.replace('_','-').toLowerCase()===lang.toLowerCase());
  const pool = L.length ? L : VOICES.filter(v=>/en-gb/i.test(v.lang.replace('_','-'))).concat(VOICES);
  const want = g==='f' ? FEMALE : MALE, avoid = g==='f' ? MALE : FEMALE;
  return pool.find(v=>want.test(v.name) && !(g==='f' && /\bmale\b/i.test(v.name) && !/female/i.test(v.name))) || pool.find(v=>!avoid.test(v.name)) || pool[0] || null;
}
let AUDIO = null;
function stopAudio(){ if (AUDIO){ AUDIO.stopped=true; AUDIO=null; } try{ speechSynthesis.cancel(); }catch(e){} }
function playLines(lines, onLine){
  stopAudio();
  const job = {stopped:false}; AUDIO = job;
  return new Promise((res, rej)=>{
    if (!('speechSynthesis' in window)) return rej({code:'unsupported'});
    let i = 0, failed = 0;
    const next = () => {
      if (job.stopped) return rej({code:'stopped'});
      if (i>=lines.length){ if (AUDIO===job) AUDIO=null; return res(); }
      const [who, voice, text] = lines[i]; onLine && onLine(i);
      const u = new SpeechSynthesisUtterance(text);
      const v = pickVoice(voice); if (v){ u.voice=v; u.lang=v.lang; } else u.lang='en-GB';
      u.rate = SETTINGS.rate || 1;
      let done=false; const fin = () => { if (done) return; done=true; i++; setTimeout(next, 350); };
      u.onend = fin; u.onerror = () => {
        if (job.stopped) return rej({code:'stopped'});
        // no line can be spoken at all: tell the learner instead of rushing through the script
        if (++failed>=Math.min(3, lines.length) && failed===i+1){ job.stopped=true; if (AUDIO===job) AUDIO=null; return rej({code:'unsupported'}); }
        fin();
      };
      speechSynthesis.speak(u);
    };
    next();
  });
}
/* Reads one sentence; resolves to false if it could not be spoken. The time limit covers browsers that never report the end. */
function sayOnce(text, voice){
  const p = playLines([['Examiner', voice||'airy', text]]).then(()=>true, e=>!(e && e.code==='unsupported')); const job = AUDIO;
  return Promise.race([p, sleep(4000+text.length*130).then(()=>{ if (job && AUDIO===job) stopAudio(); return true; })]);
}

/* ---------- capabilities (speech recognition, AI) ---------- */
let DICT=null, SAMPLE=null;
(async function(){
  for (let i=0;i<30 && !(window.claude && window.claude.use);i++) await new Promise(r=>setTimeout(r,100));
  if (window.claude && window.claude.use){
    const get = n => window.claude.use(n).catch(()=>null);
    [DICT, SAMPLE] = await Promise.all([get('dictation'), get('sample')]);
  }
})();

/* ---------- state ---------- */
let VIEW='home', RUN=null, TAB='start', TRAIN_SEC='all', TIMER=null;
try { const t=sessionStorage.getItem('ielts.tab'); if (t) TAB=t; } catch(e){}
function setTab(id){ TAB=id; try{ sessionStorage.setItem('ielts.tab', id); }catch(e){} goHome(); }

/* ---------- navigation bar ---------- */
const TABS = [
  {id:'start', label:'Start', ic:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/></svg>'},
  {id:'tests', label:'Probetests', ic:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5"/><path d="M9 2h6"/></svg>'},
  {id:'training', label:'Training', ic:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19V9M10 19V5M16 19v-7M22 19H2"/></svg>'},
  {id:'progress', label:'Fortschritt', ic:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>'},
  {id:'more', label:'Einstellungen', ic:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.8 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 15.1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 4.2V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>'}
];
function logo(){
  const b = h('button',{class:'brand logo', 'aria-label':'Zur Startseite', title:'Zur Startseite', onclick:()=>{ leaveRun(); window.dispatchEvent(new Event('prepvio:landing')); }},
    h('span',{class:'logo-mk','aria-hidden':'true'}, h('i'),h('i'),h('i'),h('i'),h('i'),h('i')), h('span',{class:'logo-tx'},'prepvio'));
  return b;
}
function navButtons(cls){
  return TABS.map(t=>h('button',{class:cls+(VIEW==='home'&&TAB===t.id?' on':''), 'aria-current':VIEW==='home'&&TAB===t.id?'page':null, onclick:()=>setTab(t.id)},
    h('span',{class:'nav-ic', svg:t.ic}), h('span',{class:'nav-tx'}, t.label)));
}
/* one test per area: no switch here, the other test is picked on the landing page */
function examLabel(){
  return h('span',{class:'exam-label', title:'Du trainierst für IELTS Academic'}, 'IELTS Academic');
}
function renderBar(){
  BAR.replaceChildren(logo());
  const inRun = VIEW==='run' && RUN;
  document.body.classList.toggle('in-run', !!inRun);
  document.body.classList.toggle('home-full', VIEW!=='run');
  if (inRun){
    const s = RUN.secs[RUN.si];
    BAR.append(h('span',{class:'secchip sec-'+s.key}, SEC[s.key].name),
      h('span',{class:'progress'}, RUN.mode==='train' ? 'Aufgabe '+(RUN.ui+1)+' von '+s.units.length : SEC[s.key].de+' · Teil '+(RUN.ui+1)+' von '+s.units.length),
      h('span',{class:'spacer'}), h('span',{class:'clock', id:'clock', hidden:true}),
      h('button',{class:'btn small', onclick:()=>{ if (leaveRun()) toast('Dein Stand ist gespeichert.'); }}, '← Hauptmenü'),
      h('button',{class:'btn small ghost', onclick:e=>{ e.target.replaceWith(h('span',{class:'row small'}, 'Beenden und auswerten?', h('button',{class:'btn small', onclick:async()=>{ stopAudio(); await stopRec(); finishRun(); }},'Ja'), h('button',{class:'btn small ghost', onclick:renderBar},'Nein'))); }}, 'Beenden'));
    TABBAR.hidden = true; PBAR.hidden = false;
    const tot = RUN.secs.reduce((a,s)=>a+s.units.length,0); let d=0; for (let i=0;i<RUN.si;i++) d+=RUN.secs[i].units.length; d+=RUN.ui;
    PBAR.firstElementChild.style.width = (100*d/tot)+'%';
    tick();
  } else {
    BAR.append(h('nav',{class:'topnav','aria-label':'Hauptnavigation'}, navButtons('topnav-btn')), h('span',{class:'spacer'}), examLabel());
    TABBAR.hidden=false; TABBAR.replaceChildren(...navButtons('tab-btn')); PBAR.hidden=true;
  }
}

/* ---------- page building blocks (same look as the TOEFL area) ---------- */
function band(kids, dark){ return h('section',{class:'band'+(dark?' band-dark':'')}, dark? h('div',{class:'aurora','aria-hidden':'true'}, h('b'),h('b'),h('b')):null, h('div',{class:'band-in'}, kids)); }
function stageBanner(o){
  return h('section',{class:'stage-hero'+(o.compact?' compact':'')+(o.sec?' sec-'+o.sec:'')},
    h('div',{class:'aurora','aria-hidden':'true'}, h('b'),h('b'),h('b')),
    h('div',{class:'stage-hero-main'},
      h('div',{class:'stage-kicker'}, o.sec? h('span',{class:'stage-dot'}):null, o.kicker),
      h(o.compact?'h2':'h1',null,o.title), o.sub? h('p',{class:'stage-sub'}, o.sub):null,
      o.meta? h('div',{class:'stage-meta'}, o.meta.map(m=>h('span',null,m))):null, o.actions||null),
    o.big!=null? h('div',{class:'stage-big'}, h('b',null,o.big), o.bigSub? h('small',null,o.bigSub):null):null, o.right||null);
}
const secHead = (eyebrow, title, sub) => h('header',{class:'sec-head'}, eyebrow? h('div',{class:'eyebrow'},eyebrow):null, h('h2',null,title), sub? h('p',{class:'muted'},sub):null);
function goHome(){
  VIEW='home'; RUN=null; quiet(); renderBar(); APP.replaceChildren();
  const V = {start:viewStart, tests:viewTests, training:viewTraining, progress:viewProgress, more:viewMore}[TAB] || viewStart;
  const parts = V();
  const open = TAB==='more' ? [] : openRuns();
  if (open.length) parts.bands[0].kids.unshift(h('div',{class:'resume-list'}, open.map(resumeCard)));
  APP.append(h('div',{class:'view view-'+TAB}, parts.top ? band(parts.top, true) : null, (parts.bands||[]).map(b=>band(b.kids, b.dark))));
  window.scrollTo(0,0);
}
/* Stops everything that belongs to the current page: audio, timer, microphone, a running speaking task. */
function quiet(){ VTOK++; FLOW=null; stopAudio(); clearTimer(); return stopRec(); }
/* Saves the open run and goes to the main menu. Returns true if there is something to continue. */
function leaveRun(){
  let kept = false;
  if (VIEW==='run' && RUN){
    if (!saveRun()) return false; // already continued in another tab, saveRun went home
    kept = hasContent(RUN); if (!kept) store.drop(slotKey(RUN));
  }
  goHome(); return kept;
}
function openRuns(){ return ['run','run.train'].map(k=>[k, store.get(k, null)]).filter(([,r])=>r && Array.isArray(r.secs) && !r.finished && hasContent(r)); }
function resumeCard([key, run]){
  const card = h('div',{class:'resume', style:'justify-content:space-between'}, h('span',null, h('b',null,'Weitermachen? '), run.title+(run.mode==='exam' ? ' · '+SEC[run.secs[run.si].key].name : '')+' ist noch offen.'),
    h('span',{class:'row'}, h('button',{class:'btn small primary', onclick:()=>resumeRun(key, run)}, 'Fortsetzen'),
      h('button',{class:'btn small ghost', onclick:e=>{ e.currentTarget.replaceWith(h('span',{class:'row small'}, 'Antworten löschen?', h('button',{class:'btn small', onclick:()=>{ store.drop(key); card.remove(); }}, 'Ja'), h('button',{class:'btn small ghost', onclick:()=>goHome()}, 'Nein'))); }}, 'Verwerfen')));
  return card;
}
function resumeRun(key, run){
  const cur = store.get(key, null) || run; // another tab or device may have moved on
  if (!runLoaded(cur)){ toast(cur.mode==='exam' ? 'Dieser Probetest ist gerade nicht freigeschaltet. Dein Stand bleibt gespeichert.' : 'Diese Aufgaben sind nicht mehr verfügbar.'); return; }
  if (key!==slotKey(cur)) store.drop(key);
  cur.rid = cur.rid || uid(); cur.deadline = null; RUN = cur; SAVED_AT = 0; VIEW='run'; render();
}

/* ---------- statistics ---------- */
/* Log entries carry their own unique id (item = the task), so that two devices can be merged. */
function logAnswers(type, it, resp){
  const log = store.get('answers', []); const now=Date.now();
  for (const x of questions(it)) log.push({id:it.id+'#'+now+'#'+x.key, d:now, type, item:it.id, skill:skillOf(x.g, type), ok:isRight(type,it,x,resp)});
  store.set('answers', log.slice(-3000));
}
function skillStats(){
  const by = {}; for (const a of store.get('answers', [])) (by[a.skill] = by[a.skill]||[]).push(a.ok);
  return Object.entries(by).map(([skill, arr])=>{ const last = arr.slice(-30); const c = last.filter(Boolean).length; return {skill, n:last.length, c, p:c/last.length}; });
}
const weaknesses = () => skillStats().filter(s=>s.n>=4 && s.p<.75).sort((a,b)=>a.p-b.p);
function secAcc(sec){
  const done = store.get('done', {}); let c=0, n=0, cnt=0, tot=0;
  for (const t of TYPE_ORDER.filter(x=>TYPES[x].sec===sec)){ const p=trainPool(t); tot+=p.length; for (const it of p){ const d=done[t+':'+it.id]; if (d){ cnt++; if (d.n){ c+=d.c; n+=d.n; } } } }
  const subj = store.get('subj', {}); let sb=0, sn=0;
  for (const [k,v] of Object.entries(subj)) if (!isMockId(k.split(':')[1]||'') && TYPES[k.split(':')[0]] && TYPES[k.split(':')[0]].sec===sec && v.band!=null){ sb+=v.band; sn++; }
  return {acc: n? c/n : null, band: n? rawBand(sec,c,n) : sn? halfRound(sb/sn) : null, done:cnt, total:tot};
}
function markDone(type, it, c, n, extra){
  const d = store.get('done', {}); d[type+':'+it.id] = Object.assign({d:Date.now(), c, n}, extra||{}); store.set('done', d);
  if (n && c/n < .8){ const w = store.get('mistakes', {}); w[type+':'+it.id] = {d:Date.now(), c, n}; store.set('mistakes', w); }
  else { const w = store.get('mistakes', {}); if (w[type+':'+it.id]){ delete w[type+':'+it.id]; store.set('mistakes', w); } }
}
function logWrong(type, it, resp){
  const log = store.get('wrong', []); const now=Date.now();
  for (const x of questions(it)) if (!isRight(type,it,x,resp)) log.push({id:it.id+'#'+now+'#'+x.key, d:now, type, item:it.id, skill:skillOf(x.g,type), q:(x.q.q||'').slice(0,200), your:yourText(x, resp[x.key]), right:rightText(x)});
  store.set('wrong', log.slice(-400));
}

/* ================= VIEWS ================= */
/* newest mock test with an overall band (single sections do not count) */
function lastExam(){ return store.get('history', []).filter(x=>x.overall!=null).sort((a,b)=>a.d-b.d).pop() || null; }
function viewStart(){
  const ex = lastExam(); const weak = weaknesses(); const mist = Object.keys(store.get('mistakes', {}));
  const hr = new Date().getHours(); const greet = hr<5?'Gute Nacht':hr<11?'Guten Morgen':hr<18?'Hallo':'Guten Abend';
  const top = [h('section',{class:'dash-hero'},
    h('div',{class:'aurora','aria-hidden':'true'}, h('b'),h('b'),h('b')),
    h('div',{class:'dash-hero-main'},
      h('div',{class:'eyebrow'}, greet+' · IELTS Academic'),
      h('h1',null,'Lerne jeden Aufgabentyp kennen.'),
      h('p',{class:'lead'}, 'Reading, Listening, Writing und Speaking im Format des computerbasierten IELTS Academic. Mit Lösungen und Erklärungen auf Deutsch, Band-Schätzung von 0 bis 9.'),
      h('div',{class:'row'}, h('button',{class:'btn primary lg', onclick:()=>setTab('training')}, 'Jetzt üben'), h('button',{class:'btn glass lg', onclick:()=>setTab('tests')}, 'Probetests ansehen'))),
    h('div',{class:'dash-hero-side'},
      h('div',{class:'hero-band'}, h('div',{class:'eyebrow'}, 'Geschätztes Band'), h('div',{class:'big'}, ex? fmtBand(ex.overall) : '–'), h('div',{class:'small'}, ex? 'aus '+ex.name+' · Schätzung' : 'nach deinem ersten Probetest')),
      h('div',{class:'hero-band'}, h('div',{class:'eyebrow'}, 'Typische Anforderung'), h('div',{class:'small'}, 'Viele Master-Programme verlangen 6,5 insgesamt, oft mit mindestens 6,0 in jedem Teil. Manche wollen 7,0.'))))];
  const recs = [];
  if (mist.length) recs.push(h('article',{class:'rec'}, h('span',{class:'rec-tag bad'},'Fehlerheft'), h('h3',null, aufg(mist.length)+' zum Wiederholen'), h('p',{class:'small muted'}, 'Aufgaben unter 80 % kommen hierher.'), h('button',{class:'btn small', onclick:()=>startRun(mistakeRun())}, 'Wiederholen')));
  if (weak.length) recs.push(h('article',{class:'rec'}, h('span',{class:'rec-tag warn'},'Schwäche'), h('h3',null, SKILL[weak[0].skill]||weak[0].skill), h('p',{class:'small muted'}, Math.round(weak[0].p*100)+' % richtig in deinen letzten '+weak[0].n+' Antworten.'), h('button',{class:'btn small', onclick:()=>startRun(weakRun(weak[0].skill))}, 'Gezielt üben')));
  const done = store.get('done', {});
  const next = TYPE_ORDER.map(t=>({t, it:trainPool(t).find(x=>!done[t+':'+x.id])})).find(x=>x.it);
  if (next) recs.push(h('article',{class:'rec sec-'+TYPES[next.t].sec}, h('span',{class:'rec-tag'}, SEC[TYPES[next.t].sec].name), h('h3',null, TYPES[next.t].name), h('p',{class:'small muted'}, 'Noch nicht geübt.'), h('button',{class:'btn small', onclick:()=>startRun(trainRun(next.t, next.it.id))}, 'Jetzt üben')));
  const tiles = SECS.map(sk=>{ const a=secAcc(sk); return h('button',{class:'stile sec-'+sk, onclick:()=>{ TRAIN_SEC=sk; setTab('training'); }},
    h('div',{class:'stile-top'}, h('span',{class:'stile-ic', svg:IC[sk]}), h('span',{class:'stile-name'}, SEC[sk].name)),
    h('div',{class:'small muted'}, a.done+' von '+a.total+' Aufgaben geübt'),
    h('div',{class:'stile-foot'}, h('b',null, a.band!=null ? '≈ Band '+fmtBand(a.band) : 'noch offen'))); });
  return {top, bands:[
    {kids:[secHead('Heute','Empfohlen für dich'), h('div',{class:'recs'}, recs)]},
    {kids:[secHead('Überblick','Deine vier Teile', 'Die Band-Schätzung pro Teil stammt aus deinen Trainingsergebnissen.'), h('div',{class:'sec-tiles'}, tiles)]},
    {kids:[secHead('So läuft der Test','IELTS Academic in 2 Stunden 45 Minuten'), h('div',{class:'about-parts'}, SECS.map((sk,i)=>h('div',{class:'about-part sec-'+sk}, h('span',{class:'about-num'}, '0'+(i+1)), h('h3',null, SEC[sk].name), h('p',null, SEC[sk].exam), h('p',{class:'small'}, SEC[sk].text))))], dark:true},
    {kids:[disclaimer()]}
  ]};
}
function disclaimer(){
  return h('p',{class:'small muted ielts-note'}, 'IELTS ist eine eingetragene Marke von British Council, IDP IELTS und Cambridge University Press & Assessment. Prepvio ist nicht mit den IELTS-Partnern verbunden und wird von ihnen weder unterstützt noch geprüft. Alle Übungsmaterialien sind eigenständig erstellt. Band-Werte sind Schätzungen.');
}
function viewTests(){
  const hist = store.get('history', []).sort((a,b)=>a.d-b.d); const res = store.get('results', []);
  const cards = MOCKS.map(m=>{
    const last = hist.filter(x=>x.mock===m.id && x.overall!=null).pop();
    return h('article',{class:'mock'},
      h('div',{class:'mock-art'}, h('span',null, m.id)),
      h('div',{class:'mock-body stack-s'},
        h('h3',null, m.name), h('p',{class:'small muted'}, 'Listening 40 Fragen · Reading 40 Fragen in 60 Min · Writing 2 Aufgaben in 60 Min · Speaking 3 Teile'),
        last ? h('span',{class:'pill good'}, 'Zuletzt: Band '+fmtBand(last.overall)) : null,
        h('div',{class:'row'}, mockOpen(MOCKS.indexOf(m))
          ? [h('button',{class:'btn primary small', onclick:()=>startRun(examRun(m, SECS))}, 'Kompletter Test'), ...EXAM_ORDER.map(sk=>h('button',{class:'btn small', onclick:()=>startRun(examRun(m,[sk]))}, SEC[sk].name))]
          : h('button',{class:'btn small primary', onclick:()=>{ TAB='more'; goHome(); toast(PASS().mocks ? 'Dieser Probetest ist noch nicht freigeschaltet. Mit dem Probetest-Paket bekommst du 4 weitere.' : 'Probetests gibt es im Pass oder im Probetest-Paket. Einen Gutscheincode löst du hier ein.'); }}, 'Freischalten'))));
  });
  return {top:[stageBanner({kicker:'Probetests', title:'Alle vier Teile, echte Zeit', sub:'Wie am Testtag: Listening (jede Aufnahme nur einmal), Reading 60 Minuten, Writing 60 Minuten, danach Speaking. Am Ende bekommst du eine Band-Schätzung von 0 bis 9 pro Teil und insgesamt.'})],
    bands:[{kids:[secHead('Deine Tests', MOCKS.length+' Probetests', 'Aufgaben aus den Probetests kommen im Training nie vor.'), h('div',{class:'mock-grid'}, cards)]},
      hist.length ? {kids:[secHead('Verlauf','Abgeschlossene Probetests'), h('div',{class:'panel tbl-wrap'}, h('table',{class:'tbl'}, h('thead',null,h('tr',null, ['Datum','Test','Listening','Reading','Writing','Speaking','Gesamt',''].map(x=>h('th',null,x)))),
        h('tbody',null, hist.slice().reverse().map(x=>h('tr',null, h('td',null,new Date(x.d).toLocaleDateString('de-DE')), h('td',null,x.name), EXAM_ORDER.map(s=>h('td',null, x.bands && x.bands[s]!=null? fmtBand(x.bands[s]):'–')), h('td',null, h('b',null, fmtBand(x.overall))),
          h('td',null, res.some(r=>r.id===x.id) ? h('button',{class:'btn small', onclick:()=>openResult(x.id)}, 'Ansehen') : null))))))]} : null].filter(Boolean)};
}
function typeCard(t){
  const T=TYPES[t]; const pool=trainPool(t); const done=store.get('done',{}); const nd=pool.filter(x=>done[t+':'+x.id]).length;
  let c=0,n=0; for (const x of pool){ const d=done[t+':'+x.id]; if (d&&d.n){ c+=d.c; n+=d.n; } }
  const subj = Object.entries(store.get('subj',{})).filter(([k])=>k.startsWith(t+':') && !isMockId(k.slice(t.length+1))).map(([,v])=>v.band).filter(v=>v!=null);
  return h('article',{class:'tcard tcard-xl sec-'+T.sec},
    h('div',{class:'tcard-head'}, h('span',{class:'tcard-ic', svg:IC[T.sec]}),
      h('span',{class:'row', style:'gap:6px'}, n? h('span',{class:'pill '+(c/n>=.8?'good':c/n>=.6?'warn':'bad')}, Math.round(c/n*100)+' % richtig'):null,
        subj.length? h('span',{class:'pill'}, 'Ø Band '+fmtBand(subj.reduce((a,b)=>a+b,0)/subj.length)):null,
        h('span',{class:'pill free'}, aufg(pool.length)))),
    h('h3',null, T.name),
    h('div',{class:'tcard-txt'}, h('div',null, h('b',null,'So läuft es'), h('p',null,T.de)), h('div',null, h('b',null,'Das trainierst du'), h('p',null,T.trains))),
    h('div',{class:'tcard-foot'}, h('div',{class:'meter'}, h('i',{style:'width:'+(pool.length? nd/pool.length*100:0)+'%'})), h('span',{class:'small muted'}, nd+' / '+pool.length+' erledigt')),
    h('div',{class:'row'}, h('button',{class:'btn small primary', disabled: pool.length? null:true, onclick:()=>startRun(trainRun(t))}, 'Üben'),
      h('details',{class:'ilist'}, h('summary',{class:'btn small'}, 'Aufgaben'), h('div',{class:'ilist-in'}, pool.map((it,i)=>{ const d=done[t+':'+it.id]; return h('button',{class:'ilist-btn', onclick:()=>startRun(trainRun(t, it.id))}, h('span',null, (i+1)+'. '+(it.title||it.topic||it.card||'Aufgabe')), h('span',{class:'small muted'}, d? (d.n? d.c+'/'+d.n+' richtig' : 'bearbeitet') : 'offen')); })))));
}
function viewTraining(){
  const seg = (v,label) => h('button',{class:'seg-btn'+(TRAIN_SEC===v?' on':'')+(v!=='all'?' sec-'+v:''), 'aria-pressed':String(TRAIN_SEC===v), onclick:()=>{ TRAIN_SEC=v; goHome(); }}, v!=='all'? h('span',{class:'seg-dot'}):null, label);
  const top = [stageBanner({kicker:'Training · IELTS Academic', title:'Nach Aufgabentyp üben', sub:'Ohne Zeitdruck. Nach jeder Aufgabe siehst du die Lösung mit Erklärung auf Deutsch, beim Hören auch das Transkript.'}),
    h('div',{class:'train-nav'}, h('div',{class:'seg seg-lg'}, seg('all','Alle Bereiche'), SECS.map(k=>seg(k, SEC[k].name))))];
  const secs = TRAIN_SEC==='all' ? SECS : [TRAIN_SEC]; const kids=[];
  if (TRAIN_SEC==='all'){
    const mist=Object.keys(store.get('mistakes',{})); const weak=weaknesses(); const tt=h('div',{class:'train-top'});
    if (mist.length) tt.append(h('div',{class:'mini-card'}, h('div',null,h('b',null,'Fehlerheft'), h('div',{class:'small muted'}, aufg(mist.length)+' zum Wiederholen')), h('button',{class:'btn small primary', onclick:()=>startRun(mistakeRun())},'Wiederholen')));
    if (weak.length) tt.append(h('div',{class:'mini-card'}, h('div',null,h('b',null,'Schwächen gezielt trainieren'), h('div',{class:'small muted'}, weak.slice(0,3).map(w=>SKILL[w.skill]).join(' · '))), h('button',{class:'btn small', onclick:()=>startRun(weakRun(weak[0].skill))},'Starten')));
    if (tt.childElementCount) kids.push(tt);
  }
  for (const sk of secs){
    const types = TYPE_ORDER.filter(t=>TYPES[t].sec===sk);
    kids.push(h('section',{class:'tsec sec-'+sk},
      h('div',{class:'tsec-hero'}, h('div',{class:'aurora','aria-hidden':'true'}, h('b'),h('b'),h('b')),
        h('div',{class:'tsec-main'}, h('div',{class:'stage-kicker'}, h('span',{class:'stage-dot'}), SEC[sk].de+' · '+types.length+' Aufgabentypen'), h('h2',null, SEC[sk].name), h('p',{class:'stage-sub'}, SEC[sk].text)),
        h('div',{class:'tsec-side'}, h('div',{class:'tsec-fact'}, h('small',null,'In der Prüfung'), h('b',null, SEC[sk].exam)), h('div',{class:'tsec-fact'}, h('small',null,'Tipp'), h('span',null, SEC[sk].tip)))),
      critPanel(sk),
      h('div',{class:'type-grid type-grid-xl'}, types.map(typeCard))));
  }
  return {top, bands:[{kids}]};
}
function critPanel(sk){
  const txt = {
    reading:['1 Punkt pro richtige Antwort, kein Abzug für falsche. Rechtschreibung zählt, das Wortlimit auch.','Band 7 ab etwa 30 von 40, Band 8 ab etwa 35 von 40.'],
    listening:['1 Punkt pro richtige Antwort. Falsch geschriebene Antworten oder zu viele Wörter zählen als falsch.','Band 7 ab etwa 30 von 40, Band 8 ab etwa 35 von 40.'],
    writing:['Vier Kriterien mit je Band 0 bis 9: Aufgabenerfüllung, Kohärenz und Kohäsion, Wortschatz, Grammatik. Task 2 zählt doppelt.','Band 7: klarer Überblick bzw. klare Position, flexible Verknüpfung, einige seltenere Wörter, viele fehlerfreie komplexe Sätze.'],
    speaking:['Vier Kriterien: Flüssigkeit und Kohärenz, Wortschatz, Grammatik, Aussprache. Die Aussprache kann diese Seite nicht bewerten.','Band 7: spricht ausführlich mit wenig Zögern, nutzt auch seltenere Wörter und komplexe Strukturen.']
  }[sk];
  return h('div',{class:'ets-crit'}, h('div',{class:'ets-head'}, h('span',{class:'ets-badge'},'Bewertung'), h('b',null,'So wird '+SEC[sk].name+' bewertet')), h('p',null, txt[0]), h('div',{class:'ets-bands'}, h('div',{class:'ets-band'}, h('small',null,'Band 7 und höher'), h('span',null, txt[1]))));
}
function viewProgress(){
  const stats = skillStats().sort((a,b)=>a.p-b.p); const wrong = store.get('wrong', []).slice(-40).reverse(); const mist = store.get('mistakes', {});
  const top = [stageBanner({kicker:'Fortschritt', title:'Wo du stehst', sub:'Band-Schätzung pro Teil, Treffer nach Fragetyp und dein Fehlerheft.'})];
  const hist = store.get('history', []).slice().sort((x,y)=>y.d-x.d);
  const tiles = SECS.map(sk=>{ const a=secAcc(sk); const m = a.band==null && hist.find(x=>x.bands && x.bands[sk]!=null); if (m){ a.band = m.bands[sk]; a.mock = true; } return h('div',{class:'stile sec-'+sk, style:'cursor:default'}, h('div',{class:'stile-top'}, h('span',{class:'stile-ic', svg:IC[sk]}), h('span',{class:'stile-name'}, SEC[sk].name)), h('div',{class:'small muted'}, a.acc!=null? Math.round(a.acc*100)+' % richtig' : a.mock ? 'aus deinem letzten Probetest' : a.band!=null? 'aus deinen Bewertungen' : 'noch keine Daten'), h('div',{class:'stile-foot'}, h('b',null, a.band!=null? '≈ Band '+fmtBand(a.band) : '–'))); });
  const skillRows = stats.length ? h('div',{class:'panel stack-s'}, stats.map(s=>h('div',{class:'skill-row'}, h('span',null, SKILL[s.skill]||s.skill), h('div',{class:'meter'}, h('i',{style:'width:'+Math.round(s.p*100)+'%'})), h('span',{class:'small'}, Math.round(s.p*100)+' % · '+s.n), s.n>=4 && s.p<.75 ? h('button',{class:'btn small', onclick:()=>startRun(weakRun(s.skill))}, 'Üben') : h('span')))) : h('p',{class:'muted'}, 'Sobald du Aufgaben prüfst, siehst du hier deine Trefferquote je Fragetyp (die letzten 30 Antworten).');
  const mistList = Object.keys(mist).length ? h('div',{class:'panel stack-s'}, h('div',{class:'row', style:'justify-content:space-between'}, h('b',null, aufg(Object.keys(mist).length)+' im Fehlerheft'), h('button',{class:'btn small primary', onclick:()=>startRun(mistakeRun())},'Alle wiederholen'))) : null;
  const wrongList = wrong.length ? h('div',{class:'panel stack-s'}, h('b',null,'Zuletzt falsch beantwortet'), h('div',{class:'tbl-wrap'}, h('table',{class:'tbl'}, h('thead',null,h('tr',null, ['Fragetyp','Frage','Deine Antwort','Richtig'].map(x=>h('th',null,x)))), h('tbody',null, wrong.map(w=>h('tr',null, h('td',null,SKILL[w.skill]||w.skill), h('td',{class:'small'}, w.q), h('td',{class:'small', style:'color:var(--bad)'}, w.your), h('td',{class:'small', style:'color:var(--good)'}, w.right))))))) : null;
  const mistEmpty = !mistList && !wrongList ? h('p',{class:'muted'}, 'Noch leer. Aufgaben unter 80 % landen hier.') : null;
  return {top, bands:[{kids:[secHead('Teile','Band-Schätzung pro Teil'), h('div',{class:'sec-tiles'}, tiles)]}, {kids:[secHead('Fehleranalyse','Treffer nach Fragetyp','Schwach heißt: unter 75 % bei mindestens 4 Antworten. Mit „Üben“ startest du Aufgaben genau dieses Typs.'), skillRows]}, {kids:[secHead('Fehlerheft','Deine Fehler'), mistList, wrongList, mistEmpty]}]};
}
function viewMore(){
  const rate = h('div',{class:'seg'}, [[.9,'0,9x'],[1,'1,0x'],[1.15,'1,15x']].map(([v,l])=>h('button',{class:'seg-btn'+(SETTINGS.rate===v?' on':''), onclick:()=>{ SETTINGS.rate=v; saveSettings(); goHome(); }}, l)));
  const acc = h('div',{class:'seg ig-segwrap'}, [['mix','Gemischt (UK, AUS, US)'],['uk','Nur britisch'],['us','Nur amerikanisch']].map(([v,l])=>h('button',{class:'seg-btn'+(SETTINGS.accent===v?' on':''), onclick:()=>{ SETTINGS.accent=v; saveSettings(); goHome(); }}, l)));
  return {top:[stageBanner({kicker:'Einstellungen', title:'Einstellungen', sub:'Audio, Zugang und deine Daten.'})], bands:[{kids:[
    h('div',{class:'panel stack-s'}, h('b',null,'Dein Test'), h('p',{class:'small muted'}, 'Du trainierst für IELTS Academic. Einen anderen Test wählst du auf der Startseite, Fortschritt und Pässe gelten pro Test.'), h('div',{class:'row'}, h('button',{class:'btn', onclick:()=>{ goHome(); window.dispatchEvent(new Event('prepvio:landing')); }}, '← Zur Startseite'))),
    ...(window.prepvioAccount && window.prepvioAccount.available() ? [window.prepvioAccount.panel()] : []),
    h('div',{class:'panel stack-s'}, h('b',null,'Sprechtempo beim Hören'), h('p',{class:'small muted'}, 'Im echten Test sprechen die Stimmen in normalem Tempo. 1,0x entspricht dem.'), rate, h('b',null,'Akzente'), acc, h('button',{class:'btn small', onclick:async()=>{ if (await sayOnce('Good morning, and welcome to the city library. My name is Clare, and I will be showing you around today.','airy')===false) toast('Dein Browser kann keine Stimmen abspielen. Nutze Chrome, Edge oder Safari.'); }}, 'Stimme testen')),
    ...(window.prepvioAccount && window.prepvioAccount.available() ? [window.prepvioAccount.passPanel('ielts')] : []),
    h('div',{class:'panel stack-s'}, h('b',null,'Daten'), h('p',{class:'small muted'}, window.prepvioAccount && window.prepvioAccount.user() ? 'Dein IELTS-Fortschritt ist in deinem Konto gesichert.' : 'Ohne Konto liegt dein IELTS-Fortschritt nur in diesem Browser.'), h('div',{class:'row'},
      h('button',{class:'btn small', onclick:()=>{ const data={}; for (let i=0;i<localStorage.length;i++){ const k=localStorage.key(i); if (k.startsWith('ielts.')) data[k]=localStorage.getItem(k); } const a=h('a',{href:URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'})), download:'prepvio-ielts.json'}); a.click(); }}, 'Exportieren'),
      h('button',{class:'btn small ghost', onclick:e=>{ e.target.replaceWith(h('span',{class:'row small'}, 'Wirklich alles löschen?', h('button',{class:'btn small', onclick:()=>{ Object.keys(localStorage).filter(k=>k.startsWith('ielts.')).forEach(k=>localStorage.removeItem(k)); toast('Dein IELTS-Fortschritt ist gelöscht.'); goHome(); }}, 'Ja'), h('button',{class:'btn small ghost', onclick:()=>goHome()}, 'Nein'))); }}, 'Fortschritt löschen'))),
    disclaimer()]}]};
}

/* ================= RUNS ================= */
function trainRun(t, id){
  const pool = trainPool(t); const done = store.get('done',{});
  let list = id ? [id] : pool.filter(x=>!done[t+':'+x.id]).map(x=>x.id);
  if (!list.length) list = pool.slice().sort((a,b)=>(done[t+':'+a.id].d)-(done[t+':'+b.id].d)).map(x=>x.id);
  return {mode:'train', title:TYPES[t].name, secs:[{key:TYPES[t].sec, units:list.slice(0, id?1:3).map(x=>({type:t, id:x}))}]};
}
function mistakeRun(){
  const keys = Object.entries(store.get('mistakes',{})).sort((a,b)=>a[1].d-b[1].d).map(([k])=>k).slice(0,6);
  const bySec = {}; for (const k of keys){ const [t,id]=k.split(':'); if (!byId(t,id)) continue; (bySec[TYPES[t].sec]=bySec[TYPES[t].sec]||[]).push({type:t,id}); }
  return {mode:'train', title:'Fehlerheft', secs:SECS.filter(s=>bySec[s]).map(s=>({key:s, units:bySec[s]}))};
}
function weakRun(skill){
  const done = store.get('done',{}); const cands=[];
  for (const t of TYPE_ORDER) for (const it of trainPool(t)) if ((it.groups||[]).some(g=>skillOf(g,t)===skill)) cands.push({type:t, id:it.id, d:(done[t+':'+it.id]||{d:0}).d});
  cands.sort((a,b)=>a.d-b.d); const pick = cands.slice(0,2);
  if (!pick.length) return mistakeRun();
  return {mode:'train', title:'Schwäche: '+(SKILL[skill]||skill), secs:[{key:TYPES[pick[0].type].sec, units:pick.map(({type,id})=>({type,id}))}]};
}
function examRun(m, secs){
  const order = EXAM_ORDER.filter(s=>secs.includes(s));
  return {mode:'exam', mock:m.id, title:m.name+(order.length===1 ? ' · '+SEC[order[0]].name : ''), secs:order.map(s=>({key:s, units:m.units[s], time:SEC[s].time}))};
}
/* Open mock tests come from the server (pass and/or mock test pack, fixed order A, B, ...), as do their items.
   Mistake book needs a pass (Basis and up), weakness training a Plus pass. Mistakes are still collected for free. */
const mockOpen = i => { const p = PASS(); return i >= 0 && (Array.isArray(p.open) ? p.open.includes(i) : !!p.active && i < (p.mocks||0)); };
const runLoaded = run => run.secs.every(s=>s.units.every(u=>{ const it = byId(u.type,u.id); return it && !it.stub; }));
function passGate(run){
  if (!run) return true;
  if (run.mode==='exam'){
    const i = MOCKS.findIndex(m=>m.id===run.mock);
    if (!mockOpen(i)){ TAB='more'; goHome(); toast(i>=0 && PASS().mocks ? 'Dieser Probetest ist noch nicht freigeschaltet. Mit dem Probetest-Paket bekommst du 4 weitere.' : 'Probetests gibt es im Pass oder im Probetest-Paket.'); return false; }
    if (!runLoaded(run)){ toast('Der Probetest wird geladen. Bitte lade die Seite einmal neu.'); return false; }
    return true;
  }
  const msg = run.title==='Fehlerheft' && !unlocked() ? 'Das Fehlerheft gibt es ab dem Basis-Pass. Deine Fehler werden schon jetzt gesammelt.'
    : String(run.title||'').startsWith('Schwäche') && !PASS().weakTraining ? 'Das Schwächen-Training gibt es ab dem Plus-Pass.' : null;
  if (!msg) return true;
  TAB='more'; goHome(); toast(msg); return false;
}
function startRun(run, sure){
  if (!passGate(run)) return;
  if (!run || !run.secs.length || !run.secs[0].units.length){ toast('Keine passenden Aufgaben gefunden.'); return; }
  const key = slotKey(run); const old = store.get(key, null);
  // An open mock test, or a text that is not evaluated yet, is never overwritten without asking.
  if (!sure && old && old.secs && !old.finished && hasContent(old) && (old.mode==='exam' || hasText(old))) return askOpen(key, old, run);
  RUN = Object.assign({rid:uid(), si:0, ui:0, resp:{}, checked:{}, played:{}, pos:{}, started:Date.now(), intro:run.mode==='exam'}, run);
  SAVED_AT = 0; VIEW='run'; render();
}
function askOpen(key, old, run){
  const close = () => { d.close(); d.remove(); };
  const d = h('dialog',{class:'ig-dialog', 'aria-label':'Offene Aufgabe'}, h('div',{class:'stack-s'}, h('h3',{style:'margin:0'}, old.title+' ist noch offen'),
    h('p',{class:'small', style:'margin:0'}, 'Wenn du neu startest, gehen die Antworten darin verloren.'),
    h('div',{class:'row'}, h('button',{class:'btn small primary', onclick:()=>{ close(); resumeRun(key, old); }}, 'Weitermachen'), h('button',{class:'btn small', onclick:()=>{ close(); startRun(run, true); }}, 'Neu starten'), h('button',{class:'btn small ghost', onclick:close}, 'Abbrechen'))));
  d.addEventListener('cancel', ()=>d.remove());
  document.body.append(d); d.showModal();
}
/* One slot for mock tests, one for training, so practising never replaces a paused test. */
const slotKey = run => run.mode==='exam' ? 'run' : 'run.train';
const filled = v => Array.isArray(v) ? v.some(filled) : v!=null && v!=='';
const hasText = run => Object.values(run.resp||{}).some(r=>r && r.band==null && (filled(r.text) || filled(r.tx)));
const hasContent = run => run.si>0 || run.ui>0 || (run.mode==='exam' && !run.intro) || Object.keys(run.checked||{}).length>0 || Object.values(run.resp||{}).some(r=>r && Object.values(r).some(filled));
const TAB_ID = uid(); let SAVED_AT = 0, SAVED_SIG = '';
/* Saves the open run. If another tab has continued (or finished) it since, this tab stops instead of overwriting it. */
function saveRun(){
  if (!RUN || RUN.finished) return true;
  const key = slotKey(RUN);
  if (SAVED_AT){
    const cur = store.get(key, null);
    if (!cur || (cur.tab!==TAB_ID && cur.savedAt>SAVED_AT)){ goHome(); toast('Diese Aufgabe wurde in einem anderen Tab oder auf einem anderen Gerät fortgesetzt oder beendet. Hier geht es deshalb nicht weiter.'); return false; }
  }
  if (RUN.deadline) RUN.left = Math.max(0, (RUN.deadline-Date.now())/1000);
  // A new time only when something changed besides the clock: an idle page must not look newer than the device in use.
  const sig = JSON.stringify(Object.assign({}, RUN, {savedAt:0, tab:0, left:0, deadline:0}));
  if (!SAVED_AT || sig!==SAVED_SIG){ RUN.savedAt = Date.now(); RUN.tab = TAB_ID; }
  if (store.set(key, RUN)){ SAVED_AT = RUN.savedAt; SAVED_SIG = sig; }
  return true;
}
/* Stores an answer or a grade that arrived for `run`, even if the learner has moved on in the meantime. */
function persist(run, u){
  if (RUN===run && VIEW==='run') return saveRun();
  const k = ukey(u), r = run.resp[k];
  // another copy of the same run: take over the grade and a transcript, never an older text
  const merge = (resp) => {
    const x = resp[k] = resp[k]||{};
    if (r.band!=null) Object.assign(x, {band:r.band, src:r.src, ai:r.ai, stale:!!r.stale || (filled(x.text) && x.text!==r.text)});
    if (!filled(x.tx) && filled(r.tx)){ x.tx=r.tx; x.fl=r.fl; }
    if (!filled(x.text) && r.text) x.text=r.text;
  };
  if (RUN && RUN!==run && RUN.rid===run.rid){ merge(RUN.resp); if (RUN.finished) keepResult(RUN); else saveRun(); return; }
  if (run.finished) return keepResult(run);
  const key = slotKey(run), cur = store.get(key, null);
  if (cur && cur.rid===run.rid){ cur.resp = cur.resp||{}; merge(cur.resp); store.set(key, cur); return; }
  const done = store.get('results', []).find(x=>x.id===run.rid);
  if (done){ merge(done.run.resp); keepResult(done.run); }
}
const ukey = u => u.type+':'+u.id;
const curUnit = () => RUN.secs[RUN.si].units[RUN.ui];
const respOf = u => (RUN.resp[ukey(u)] = RUN.resp[ukey(u)] || {});

/* ---------- timer ---------- */
function clearTimer(){ if (TIMER){ clearInterval(TIMER); TIMER=null; } }
function startSectionTimer(sec){
  clearTimer(); if (!sec.time) { RUN.deadline=null; return; }
  if (!RUN.deadline) RUN.deadline = Date.now() + (RUN.left!=null ? RUN.left : sec.time)*1000;
  RUN.left = null;
  TIMER = setInterval(tick, 1000); tick();
}
function tick(){
  const c = document.getElementById('clock'); if (!c || !RUN || !RUN.deadline) return;
  const left = (RUN.deadline - Date.now())/1000; c.hidden=false; c.textContent = fmtTime(left); c.classList.toggle('low', left<300);
  if (left<=0){ quiet(); toast('Die Zeit ist abgelaufen.'); nextSection(); }
}

/* ---------- rendering a unit ---------- */
function render(){
  VTOK++; FLOW=null; stopRec(); SHOWN_AT = performance.now();
  renderBar(); APP.replaceChildren(); window.scrollTo(0,0);
  const s = RUN.secs[RUN.si];
  if (RUN.mode==='exam' && RUN.intro){ return renderIntro(s); }
  if (RUN.mode==='exam' && !TIMER) startSectionTimer(s);
  const u = curUnit(); const it = byId(u.type, u.id); const T = TYPES[u.type];
  const wrap = h('div',{class:'run-view ielts-ui mode-'+RUN.mode+' stack sec-'+s.key, tabindex:'-1'});
  wrap.append(stageBanner({compact:true, sec:s.key, kicker:(RUN.mode==='exam'?'Probetest · ':'Training · ')+SEC[s.key].name, title:T.name, sub:it.title||it.topic||'', meta:[(RUN.mode==='exam'?'Teil ':'Aufgabe ')+(RUN.ui+1)+' von '+s.units.length]}));
  const sec = T.sec;
  if (sec==='reading') wrap.append(renderReading(u, it));
  else if (sec==='listening') wrap.append(renderListening(u, it));
  else if (sec==='writing') wrap.append(renderWriting(u, it));
  else wrap.append(renderSpeaking(u, it));
  wrap.append(footer(u, it));
  APP.append(h('div',{class:'view'}, band([wrap])));
  wrap.focus({preventScroll:true});
  saveRun();
}
function renderIntro(s){
  const rules = {
    listening:['Jede Aufnahme läuft nur einmal. Du kannst nicht zurückspulen.','Beantworte die Fragen, während du hörst. Am Ende hast du Zeit zum Prüfen.','Schreib Antworten in Lücken exakt, Rechtschreibung zählt.'],
    reading:['60 Minuten für drei Texte, ohne Extrazeit.','Du kannst frei zwischen den Texten wechseln.','Lücken: Wörter aus dem Text übernehmen, Wortlimit beachten.'],
    writing:['60 Minuten für beide Aufgaben. Du kannst frei wechseln.','Task 1 mindestens 150 Wörter, Task 2 mindestens 250 Wörter.','Task 2 zählt doppelt so viel wie Task 1.'],
    speaking:['Die Fragen werden vorgelesen, deine Antwort wird live mitgeschrieben (nicht gespeichert).','Teil 2: 1 Minute Vorbereitung, dann bis zu 2 Minuten sprechen.','Aussprache kann die Seite nicht bewerten.']
  }[s.key];
  APP.append(h('div',{class:'view'}, band([stageBanner({kicker:RUN.title+' · Teil '+(RUN.si+1)+' von '+RUN.secs.length, title:SEC[s.key].name, sub:{listening:'40 Fragen · 4 Aufnahmen', reading:'40 Fragen · 3 Texte', writing:'2 Aufgaben', speaking:'3 Teile'}[s.key], big: s.time? Math.round(s.time/60)+' Min' : null, bigSub: s.time? 'höchstens für diesen Teil' : null,
    actions:h('div',{class:'row'}, h('button',{class:'btn primary', onclick:()=>{ RUN.intro=false; RUN.deadline=null; render(); }}, 'Teil starten'))}),
    h('div',{class:'howto'}, h('div',{class:'howto-ic','aria-hidden':'true'},'i'), h('div',{class:'howto-body'}, h('b',null,'So läuft es'), h('ul',null, rules.map(r=>h('li',null,r)))))])));
}
function footer(u, it){
  const s = RUN.secs[RUN.si]; const last = RUN.ui===s.units.length-1; const lastSec = RUN.si===RUN.secs.length-1;
  const f = h('div',{class:'foot run-foot'});
  f.append(RUN.ui>0 && (RUN.mode==='train' || s.key!=='listening') ? h('button',{class:'btn ghost', onclick:guard(async()=>{ if (!await settle()) return; RUN.ui--; render(); })}, '← Zurück') : h('span'));
  const sec = TYPES[u.type].sec; const objective = sec==='reading'||sec==='listening';
  if (RUN.mode==='train' && objective && !RUN.checked[ukey(u)]){
    f.append(h('button',{class:'btn primary', onclick:guard(()=>{ stopAudio(); checkUnit(u, it); render(); })}, 'Antwort prüfen'));
  } else {
    const go = async () => { if (!await settle()) return; if (!last){ RUN.ui++; render(); } else nextSection(); };
    f.append(h('button',{class:'btn primary', onclick:guard(e=>{
      if (RUN.mode==='exam' && s.key==='listening' && RUN.played[ukey(u)]!==true){
        const b = e.currentTarget; b.replaceWith(h('span',{class:'row small'}, 'Du hast die Aufnahme noch nicht zu Ende gehört. Trotzdem weiter?', h('button',{class:'btn small', onclick:go}, 'Ja'), h('button',{class:'btn small ghost', onclick:e2=>e2.currentTarget.parentNode.replaceWith(b)}, 'Nein')));
        return;
      }
      return go();
    })}, !last ? 'Weiter →' : lastSec ? 'Auswerten' : 'Nächster Teil →'));
  }
  return f;
}
/* Ends audio and microphone and waits until the last spoken words have arrived. False if the page changed meanwhile. */
async function settle(){ const run = RUN; stopAudio(); await stopRec(); await sleep(0); return RUN===run && VIEW==='run'; }
function checkUnit(u, it){
  const r = respOf(u); RUN.checked[ukey(u)] = true;
  const qs = questions(it); const c = qs.filter(x=>isRight(u.type,it,x,r)).length;
  markDone(u.type, it, c, qs.length); logAnswers(u.type, it, r); logWrong(u.type, it, r);
}
function nextSection(){
  if (!saveRun()) return;
  clearTimer(); RUN.deadline=null; RUN.left=null;
  if (RUN.si < RUN.secs.length-1){ RUN.si++; RUN.ui=0; RUN.intro = RUN.mode==='exam'; render(); }
  else finishRun();
}

/* ---------- reading ---------- */
function passageView(it){
  const paras = String(it.text||'').split(/\n\n+/);
  return h('div',{class:'passage ielts-passage'}, h('h3',null, it.title||''), paras.map(p=>{ const m = p.match(/^([A-H])\s{2,3}(.*)$/s); return m ? h('p',null, h('b',{class:'para-l'}, m[1]), ' ', m[2]) : h('p',null,p); }));
}
function groupsView(u, it, startNo){
  const r = respOf(u); const checked = !!RUN.checked[ukey(u)]; let no = startNo||1;
  const box = h('div',{class:'stack ig-groups'});
  it.groups.forEach((g,gi)=>{
    const first = no, lastNo = no + g.qs.length - 1;
    const gEl = h('div',{class:'ig-group panel stack-s'}, h('div',{class:'ig-head'}, h('b',null,'Questions '+first+(lastNo>first?'–'+lastNo:'')), h('p',{class:'small'}, g.instr||'')));
    if (g.k==='match') gEl.append(h('div',{class:'ig-opts'}, g.opts.map(o=>h('div',null,o))));
    g.qs.forEach((q,qi)=>{
      const key = gi+'.'+qi; const n = no++; const x = {g,q,key};
      const ok = checked ? isRight(u.type,it,x,r) : null;
      const qEl = h('div',{class:'q ig-q'+(checked?(ok?' ok':' no'):'')});
      if (g.k==='gap'){
        const parts = String(q.q).split('___');
        const inp = h('input',{class:'ig-gap', value:r[key]||'', 'aria-label':'Antwort '+n, autocomplete:'off', autocapitalize:'off', spellcheck:'false', disabled:checked||null, oninput:e=>{ r[key]=e.target.value; saveRun(); }});
        qEl.append(h('div',{class:'qt'}, h('span',{class:'qn'}, n), ' ', parts[0], inp, parts[1]||''));
      } else if (g.k==='match'){
        const sel = h('select',{class:'ig-sel', 'aria-label':'Antwort '+n, disabled:checked||null, onchange:e=>{ r[key]=e.target.value===''?'':Number(e.target.value); saveRun(); }},
          h('option',{value:''},'–'), g.opts.map((o,oi)=>{ const lab = (o.match(/^([ivxIVX]+|[A-Z])(?:\s|$)/)||[])[1] || String(oi+1); const op=h('option',{value:String(oi)}, lab); if (r[key]===oi) op.selected=true; return op; }));
        qEl.append(h('div',{class:'qt ig-row'}, h('span',null, h('span',{class:'qn'}, n), ' ', q.q), sel));
      } else {
        const labels = g.k==='tfng' ? TFNG[0] : g.k==='ynng' ? TFNG[1] : null;
        const order = labels ? labels.map((_,i)=>i) : shuffledIdx(q.o.length, it.id+':'+key);
        qEl.append(h('div',{class:'qt'}, h('span',{class:'qn'}, n), ' ', q.q));
        qEl.append(h('div',{class:'opts'+(labels?' opts-row':'')}, order.map((oi,pos)=>{
          const cls = 'opt' + (checked && oi===q.a ? ' right' : checked && r[key]===oi ? ' wrong' : '');
          return h('button',{class:cls, 'aria-pressed':String(r[key]===oi), disabled:checked||null, onclick:()=>{ r[key]=oi; saveRun(); qEl.querySelectorAll('.opt').forEach((b,bi)=>b.setAttribute('aria-pressed', String(order[bi]===oi))); }},
            labels ? null : h('span',{class:'l'}, 'ABCDEFG'[pos]), h('span',null, labels ? labels[oi] : q.o[oi]));
        })));
      }
      if (checked){
        const gc = g.k==='gap' ? gapCheck(g,q,r[key]) : null;
        qEl.append(h('div',{class:'explain '+(ok?'good':'bad')}, ok ? h('b',null,'Richtig. ') : h('span',null, h('b',null,'Richtig: '), rightText(x), gc && gc.over ? ' (deine Antwort hat zu viele Wörter)' : '', /[.!?]$/.test(rightText(x)) && !(gc && gc.over) ? ' ' : '. '), q.ex||''));
      }
      gEl.append(qEl);
    });
    box.append(gEl);
  });
  return box;
}
function qOffset(){
  if (RUN.mode!=='exam') return 1;
  const s = RUN.secs[RUN.si]; let n = 1;
  for (let i=0;i<RUN.ui;i++){ const it=byId(s.units[i].type, s.units[i].id); n += questions(it).length; }
  return n;
}
function renderReading(u, it){
  const nav = RUN.mode==='exam' ? h('div',{class:'seg ig-nav'}, RUN.secs[RUN.si].units.map((x,i)=>h('button',{class:'seg-btn'+(i===RUN.ui?' on':''), onclick:()=>{ RUN.ui=i; render(); }}, 'Text '+(i+1)))) : null;
  return h('div',{class:'stack'}, nav, h('div',{class:'split ig-split'}, passageView(it), groupsView(u, it, qOffset())));
}

/* ---------- listening ---------- */
function renderListening(u, it){
  const r = respOf(u); const k = ukey(u); const exam = RUN.mode==='exam'; const checked = !!RUN.checked[k];
  const status = h('span',{class:'small muted'}, RUN.played[k]===true ? (exam ? 'Die Aufnahme wurde abgespielt.' : 'Du kannst die Aufnahme nochmal hören.') : exam && RUN.played[k] ? 'Die Aufnahme wurde unterbrochen und läuft an derselben Stelle weiter.' : 'Lies zuerst die Fragen, dann starte die Aufnahme.');
  const now = h('div',{class:'ig-now small'});
  // Mock tests: one pass only. After an interruption the recording continues with the line it stopped at.
  const run = RUN; run.pos = run.pos || {};
  const play = h('button',{class:'btn primary', disabled: exam && run.played[k]===true ? true : null, onclick:async()=>{
    if (play.disabled) return;
    const from = exam ? run.pos[k]||0 : 0; if (exam) run.played[k] = 'part'; if (!saveRun()) return;
    play.disabled = true; play.textContent='Läuft …'; status.textContent='Die Aufnahme läuft'+(exam?' (nur einmal).':'.');
    let again = !exam;
    try {
      await playLines(it.lines.slice(from), i=>{ if (exam){ run.pos[k] = from+i; if (RUN===run) saveRun(); } now.textContent = it.lines[from+i][0]+' spricht …'; });
      run.played[k] = true; if (RUN===run) saveRun(); status.textContent = exam ? 'Ende der Aufnahme. Prüfe deine Antworten.' : 'Ende der Aufnahme.';
    } catch(e){
      if (e && e.code==='unsupported'){ again = true; status.textContent = 'Dein Browser kann keine Stimmen abspielen. Nutze Chrome, Edge oder Safari.'; }
      else status.textContent = 'Aufnahme gestoppt.';
    }
    now.textContent=''; if (again){ play.disabled=false; play.textContent = exam ? '▶ Aufnahme starten' : '▶ Nochmal hören'; } else play.textContent='Abgespielt';
  }}, run.played[k]===true ? (exam ? 'Abgespielt' : '▶ Nochmal hören') : exam && run.played[k] ? '▶ Aufnahme fortsetzen' : '▶ Aufnahme starten');
  const stop = exam ? null : h('button',{class:'btn ghost', onclick:()=>{ stopAudio(); }}, 'Stopp');
  const player = h('div',{class:'panel ig-player stack-s'}, h('div',{class:'row'}, h('span',{class:'tcard-ic', svg:IC.listening}), h('div',null, h('b',null, it.title||TYPES[u.type].name), h('div',{class:'small muted'}, it.setting||''))), h('div',{class:'row'}, play, stop, status), now);
  const tr = checked || (!exam && RUN.checked[k]) ? h('details',{class:'transcript', open:true}, h('summary',null,'Transkript'), it.lines.map(l=>h('p',{class:'ln'}, h('b',null,l[0]+': '), l[2]))) : null;
  return h('div',{class:'stack'}, player, groupsView(u, it, qOffset()), tr);
}

/* ---------- writing ---------- */
function chartSVG(c){
  if (!c) return null;
  const narrow = window.innerWidth<620; const W=narrow?320:640, H=narrow?280:330; const cols=['#5b4bff','#0e9384','#e8590c','#e0457b','#475467','#b7791f'];
  const el = (tag, a, txt) => { const e=document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in a) e.setAttribute(k, a[k]); if (txt!=null) e.textContent = txt; return e; };
  const svg = el('svg',{viewBox:`0 0 ${W} ${H}`, class:'ig-chart', role:'img', 'aria-label':c.title||'Diagramm'});
  const legend = series => { const lg=h('div',{class:'ig-legend'}, series.map((s,i)=>h('span',null, h('i',{style:'background:'+cols[i%cols.length]}), s.name))); return lg; };
  if (c.type==='bar' || c.type==='line'){
    const vals = c.series.flatMap(s=>s.values); const top = Math.max(...vals) || 1;
    // round axis steps (1, 2, 2.5 or 5 times a power of ten)
    const p10 = 10**Math.floor(Math.log10(top/4)); const step = [1,2,2.5,5,10].map(x=>x*p10).find(x=>x*5>=top); const ticks = Math.ceil(top/step-1e-9); const max = step*ticks;
    const num = v => (Math.round(v*100)/100).toLocaleString('en-GB');
    const n = c.labels.length; const pad = {l:Math.max(34, 14+7*num(max).length), r:12, t:34}; const iw = W-pad.l-pad.r, gw = iw/n;
    // long labels are wrapped to the width of their group
    const wrapText = l => { const out=['']; for (const w of String(l).split(' ')){ const t=(out[out.length-1]+' '+w).trim(); if (t.length*6.4>gw && out[out.length-1]) out.push(w); else out[out.length-1]=t; } return out; };
    const labs = c.labels.map(wrapText); const ih = H-pad.t-(14+14*Math.max(...labs.map(x=>x.length)));
    const txt = (x,y,s,anchor) => svg.append(el('text',{x,y,'text-anchor':anchor||'start',class:'ig-axis','font-size':12,fill:'#555a7c'}, s));
    txt(2, 14, c.unit||'');
    for (let i=0;i<=ticks;i++){ const y=pad.t+ih-ih*i/ticks; svg.append(el('line',{x1:pad.l,x2:W-pad.r,y1:y,y2:y,stroke:'#e3e1f6'})); txt(pad.l-8, y+4, num(step*i), 'end'); }
    labs.forEach((ls,i)=>ls.forEach((l,li)=>txt(pad.l+gw*i+gw/2, pad.t+ih+18+14*li, l, 'middle')));
    if (c.type==='bar'){ const bw = gw*0.8/c.series.length; c.series.forEach((s,si)=>s.values.forEach((v,i)=>{ const bh=ih*v/max; svg.append(el('rect',{x:pad.l+gw*i+gw*0.1+bw*si, y:pad.t+ih-bh, width:Math.max(2,bw-2), height:bh, rx:3, fill:cols[si%cols.length]})); })); }
    else c.series.forEach((s,si)=>{ const pts = s.values.map((v,i)=>[pad.l+gw*i+gw/2, pad.t+ih-ih*v/max]); svg.append(el('polyline',{points:pts.map(p=>p.join(',')).join(' '), fill:'none', stroke:cols[si%cols.length], 'stroke-width':2.5})); pts.forEach(p=>svg.append(el('circle',{cx:p[0],cy:p[1],r:3.5,fill:cols[si%cols.length]}))); });
    return h('div',{class:'ig-chartbox'}, c.title? h('b',null,c.title):null, svg, legend(c.series));
  }
  if (c.type==='pie'){
    const pies = c.pies || [{title:c.title||'', parts:c.parts}];
    const box = h('div',{class:'ig-chartbox'}, c.title && c.pies ? h('b',null,c.title) : null); const row = h('div',{class:'ig-pies'});
    pies.forEach(p=>{ const s = el('svg',{viewBox:'0 0 220 220', class:'ig-pie'}); const tot=p.parts.reduce((a,b)=>a+b.value,0)||1; let a0=-Math.PI/2;
      p.parts.forEach((pt,i)=>{ const a1=a0+2*Math.PI*pt.value/tot; const large=a1-a0>Math.PI?1:0; const x0=110+100*Math.cos(a0), y0=110+100*Math.sin(a0), x1=110+100*Math.cos(a1), y1=110+100*Math.sin(a1);
        s.append(el('path',{d:`M110,110 L${x0},${y0} A100,100 0 ${large} 1 ${x1},${y1} Z`, fill:cols[i%cols.length], stroke:'#fff','stroke-width':2}));
        const am=(a0+a1)/2; s.append(el('text',{x:110+66*Math.cos(am), y:114+66*Math.sin(am), 'text-anchor':'middle','font-size':13,'font-weight':700, fill:'#fff'}, pt.value+'%')); a0=a1; });
      row.append(h('div',{class:'stack-s', style:'align-items:center'}, h('b',{class:'small'}, p.title||''), s)); });
    box.append(row, legend(pies[0].parts)); return box;
  }
  if (c.type==='table') return h('div',{class:'ig-chartbox tbl-wrap'}, c.title? h('b',null,c.title):null, h('table',{class:'tbl'}, h('thead',null, h('tr',null, c.columns.map(x=>h('th',null,x)))), h('tbody',null, c.rows.map(rw=>h('tr',null, rw.map(x=>h('td',null,x)))))));
  if (c.type==='process') return h('div',{class:'ig-chartbox'}, c.title? h('b',null,c.title):null, h('ol',{class:'ig-process'}, c.steps.map(s=>h('li',null,s))));
  return null;
}
function renderWriting(u, it){
  const r = respOf(u); const need = u.type==='it1' ? 150 : 250;
  const count = n => n+(n===1?' Wort':' Wörter')+(n<need ? ' · noch '+(need-n)+' bis '+need : ''); let grade = null;
  const wc = h('span',{class:'wc small'+(words(r.text)>=need?' ok':'')}, count(words(r.text)));
  const ta = h('textarea',{class:'ig-text', rows:18, spellcheck:'false', placeholder:'Schreib deinen Text hier (auf Englisch) …', oninput:e=>{ r.text=e.target.value; const n=words(r.text); wc.textContent = count(n); wc.classList.toggle('ok', n>=need); outdated(r, grade); saveRun(); }}, r.text||'');
  ta.value = r.text||'';
  const nav = RUN.mode==='exam' ? h('div',{class:'seg ig-nav'}, RUN.secs[RUN.si].units.map((x,i)=>h('button',{class:'seg-btn'+(i===RUN.ui?' on':''), onclick:()=>{ RUN.ui=i; render(); }}, x.type==='it1'?'Task 1':'Task 2'))) : null;
  const left = h('div',{class:'stack'}, h('div',{class:'docbox'}, h('div',{class:'dockind'}, u.type==='it1'?'Writing Task 1 · ca. 20 Minuten':'Writing Task 2 · ca. 40 Minuten'), it.prompt), u.type==='it1' ? chartSVG(it.chart) : null);
  const right = h('div',{class:'stack'}, ta, h('div',{class:'row', style:'justify-content:space-between'}, wc, h('span',{class:'small muted'}, 'Mindestens '+need+' Wörter')));
  if (RUN.mode==='train') right.append(grade = gradeBox(u, it, r, 'w'));
  return h('div',{class:'stack'}, nav, h('div',{class:'split'}, left, right));
}

/* ---------- speaking ---------- */
/* REC: the running recording. FLOW: the running speaking task (question, preparation, recording); a new one
   or a page change replaces it, and every step checks that it is still current before it goes on. */
let REC = null, STOPPING = Promise.resolve(), FLOW = null, VTOK = 0, MIC_FAILED = false;
/* Resolves once the recogniser has delivered the last words. */
function stopRec(){ const x=REC; if (x){ REC=null; clearInterval(x.iv); STOPPING = x.done; x.halt(); } return STOPPING; }
const MIC_MSG = {not_granted:'Mikrofon ist nicht freigegeben. Du kannst deine Antwort unten eintippen.', no_microphone:'Kein Mikrofon gefunden. Du kannst deine Antwort unten eintippen.', network:'Die Spracherkennung ist gerade nicht erreichbar. Du kannst deine Antwort unten eintippen.'};
function recordAnswer(seconds, onText, onTick){
  const job = {iv:null, halted:false}; REC = job;
  let text='', part='', live=false, failed=false, t0=Date.now(), resolve;
  job.done = new Promise(r=>{ resolve=r; });
  let secs = 0; const finish = () => resolve({text:[text,part].filter(Boolean).join(' ').trim(), secs, failed});
  job.halt = async () => { job.halted=true; secs=(Date.now()-t0)/1000; if (live){ try { await Promise.race([Promise.resolve(DICT.stop()), sleep(2500)]); } catch(e){} } finish(); };
  const fail = code => { failed=true; MIC_FAILED=true; live=false; job.halted=true; secs=(Date.now()-t0)/1000; clearInterval(job.iv); if (REC===job) REC=null; document.querySelectorAll('.ig-typed').forEach(f=>{ f.hidden=false; f.style.display=''; f.previousElementSibling && f.previousElementSibling.classList.contains('ig-live') && (f.previousElementSibling.style.display='none'); }); toast(MIC_MSG[code] || 'Die Spracherkennung geht hier nicht. Du kannst deine Antwort unten eintippen.'); finish(); };
  (async () => {
    if (DICT){
      DICT.onFinal(e=>{ text += (text?' ':'')+e.text; part=''; onText(text, ''); });
      DICT.onPartial(e=>{ part=e.text; onText(text, part); });
      DICT.onState(e=>{ if (e && e.state==='idle' && e.reason && e.reason!=='stopped' && live && !job.halted) fail(e.reason); });
      try { await DICT.start({language:'en'}); } catch(e){ if (!job.halted) fail(e && e.code); return; }
      if (job.halted){ try { DICT.stop(); } catch(e){} return; } // stopped while the browser was still asking for the microphone
      live = true; MIC_FAILED = false;
    }
    t0 = Date.now(); job.iv = setInterval(()=>{ const left = seconds-(Date.now()-t0)/1000; onTick(left); if (left<=0) stopRec(); }, 250);
  })();
  return job.done;
}
/* One question or the Part 2 card with its buttons, live text and typed fallback. `steps(alive, api)` runs before the recording. */
function speakTask(u, r, i, o){
  const run = RUN; let skip = null;
  const out = h('div',{class:'transcript ig-live'}, r.tx[i]||'');
  const label = () => r.tx[i] ? 'Nochmal' : o.label;
  const btn = h('button',{class:'btn primary'+(o.small?' small':'')}, label());
  const stop = h('button',{class:'btn ghost'+(o.small?' small':''), disabled:true}, 'Stopp');
  const field = h('textarea',{class:'ig-text ig-typed', rows:o.small?2:4, 'aria-label':'Antwort eintippen', placeholder:'Kein Mikrofon? Tipp hier, was du gesagt hast.', oninput:e=>{ r.tx[i]=e.target.value; if (r.fl) r.fl[i]=null; out.textContent=e.target.value; outdated(r, o.grade()); persist(run, u); }});
  field.value = r.tx[i]||'';
  const typed = () => { field.hidden = !!DICT && !MIC_FAILED; field.style.display = field.hidden ? 'none' : ''; out.hidden = !field.hidden; out.style.display = out.hidden ? 'none' : ''; }; typed();
  const reset = () => { btn.disabled=false; btn.textContent=label(); stop.disabled=true; stop.textContent='Stopp'; skip=null; o.idle(); typed(); };
  stop.onclick = () => { if (REC) stopRec(); else if (skip) skip(); else { FLOW=null; stopAudio(); reset(); } };
  btn.onclick = async () => {
    if (FLOW){ const old=FLOW; FLOW=null; old.reset(); }
    const f = FLOW = {reset, tok:VTOK}; const alive = () => FLOW===f && f.tok===VTOK;
    btn.disabled=true; stop.disabled=false; stopAudio(); await stopRec();
    if (alive() && await o.steps(alive, {skipWith(fn, text){ skip=fn; stop.textContent=fn ? text : 'Stopp'; }}) && alive()){
      const res = await recordAnswer(o.secs, (t,p)=>{ out.textContent = t+(p?' '+p:''); }, o.tick);
      if (res.text){
        for (let j=0;j<i;j++) if (r.tx[j]==null) r.tx[j]='';
        r.tx[i]=res.text; (r.fl=r.fl||[])[i]={secs:res.secs, words:words(res.text)}; field.value=res.text; outdated(r, o.grade()); persist(run, u); if (o.after) o.after();
      } else {
        out.textContent = r.tx[i]||'';
        if (alive() && !res.failed && DICT) toast(r.tx[i] ? 'Nichts verstanden. Deine vorige Antwort bleibt.' : 'Nichts verstanden. Sprich etwas lauter und versuch es nochmal.');
      }
    }
    if (FLOW===f){ FLOW=null; }
    if (!FLOW || FLOW.reset!==reset) reset();
  };
  return {out, btn, stop, field};
}
function renderSpeaking(u, it){
  const r = respOf(u); r.tx = r.tx || []; const run = RUN; const box = h('div',{class:'stack'});
  const grade = RUN.mode==='train' ? gradeBox(u, it, r, 's') : null; const getGrade = () => grade;
  if (u.type==='isp2'){
    const card = h('div',{class:'docbox ig-cue'}, h('div',{class:'dockind'},'Themenkarte'), h('b',null, it.card), h('p',null,'You should say:'), h('ul',null, it.bullets.map(b=>h('li',null,b))), h('p',null, it.last));
    const notes = h('textarea',{class:'ig-text', rows:5, 'aria-label':'Notizen', placeholder:'Notizen (1 Minute Vorbereitung) …', oninput:e=>{ r.notes=e.target.value; persist(run, u); }}); notes.value=r.notes||'';
    const clock = h('div',{class:'ig-big-clock'}, r.tx[0] ? 'Fertig' : '1:00'); const phase = h('div',{class:'small muted'}, '1 Minute Vorbereitung, dann bis zu 2 Minuten sprechen');
    const follow = h('div',{class:'docbox small', hidden:!r.tx[0], style:r.tx[0]?'':'display:none'}, h('b',null,'Anschlussfrage: '), (it.follow||[]).join(' '), h('div',{class:'small muted'}, 'Im echten Test fragt die Prüferin oder der Prüfer hier kurz nach. Antworte laut in ein, zwei Sätzen. Das wird nicht bewertet.'));
    const t = speakTask(u, r, 0, {label:'Vorbereitung starten', secs:120, grade:getGrade,
      tick:l=>{ clock.textContent=fmtTime(l); phase.textContent='Sprich jetzt'; },
      idle:()=>{ clock.textContent = r.tx[0] ? 'Fertig' : '1:00'; phase.textContent = '1 Minute Vorbereitung, dann bis zu 2 Minuten sprechen'; },
      after:()=>{ if ((it.follow||[]).length){ follow.hidden=false; follow.style.display=''; } },
      steps:async(alive, api)=>{
        phase.textContent='Vorbereitung'; sayOnce('Here is your topic. You have one minute to prepare. You can make notes.', 'airy');
        const t0=Date.now(); await new Promise(res=>{ const end=()=>{ clearInterval(iv); res(); }; const iv=setInterval(()=>{ if (!alive()) return end(); const l=60-(Date.now()-t0)/1000; clock.textContent=fmtTime(l); if (l<=0) end(); }, 250); api.skipWith(end, 'Vorbereitung beenden'); });
        api.skipWith(null); if (!alive()) return false;
        phase.textContent='Gleich geht es los'; await sayOnce('Now, please start speaking. You have up to two minutes.', 'airy'); return alive();
      }});
    box.append(h('div',{class:'split'}, h('div',{class:'stack'}, card, notes), h('div',{class:'stack'}, h('div',{class:'panel stack-s'}, clock, phase, h('div',{class:'row'}, t.btn, t.stop), t.out), t.field, (it.follow||[]).length ? follow : null)));
  } else {
    const secs = u.type==='isp1' ? 30 : 45;
    it.qs.forEach((q,i)=>{
      const clock = h('span',{class:'clock'}, fmtTime(secs));
      const t = speakTask(u, r, i, {label:'Frage anhören und antworten', small:true, secs, grade:getGrade, tick:l=>{ clock.textContent=fmtTime(l); }, idle:()=>{ clock.textContent=fmtTime(secs); },
        steps:async alive=>{ await sayOnce(q, i%2?'glassy':'airy'); return alive(); }});
      box.append(h('div',{class:'q stack-s'}, h('div',{class:'qt'}, h('span',{class:'qn'}, i+1), ' ', q), h('div',{class:'row'}, t.btn, t.stop, clock), t.out, t.field));
    });
  }
  box.append(h('p',{class:'small muted'}, 'Deine Stimme wird nur in Text umgewandelt und nicht gespeichert. Aussprache kann die Seite nicht bewerten.')); if (grade) box.append(grade);
  return box;
}

/* ---------- grading (AI where available, otherwise self-assessment) ---------- */
// The prompts live on the server (functions/_lib/ielts-prompts.ts); the page sends only the task and the answer.
async function runAI(u, it, r, kind){
  const res = await SAMPLE.json({exam:'ielts', task:'grade', kind, type:u.type, id:u.id, answer: kind==='w' ? {text:r.text||''} : {tx:r.tx||[], fl:r.fl||[]}}, {modelTier:'default'});
  const crit = kind==='w' ? ['ta','cc','lr','gra'] : ['fc','lr','gra'];
  if (!res || typeof res!=='object') throw {code:'invalid_json'};
  const list = v => Array.isArray(v) ? v.filter(x=>x!=null && x!=='') : typeof v==='string' && v ? [v] : [];
  const sc = {}; for (const c of crit){ const v=Number(res[c]); if (res[c]==null || isNaN(v)) throw {code:'invalid_json'}; sc[c]=Math.max(0,Math.min(9,Math.round(v))); }
  r.ai = {sc, summary:String(res.summary||''), strengths:list(res.strengths).map(String).slice(0,4), improvements:list(res.improvements).map(String).slice(0,5), corrections:list(res.corrections).filter(c=>c.original||c.better).slice(0,6).map(c=>({o:String(c.original||''), b:String(c.better||'')})), model:String(res.model||'')};
  r.band = halfRound(crit.reduce((a,c)=>a+sc[c],0)/crit.length); r.src='ai'; r.stale=false;
}
function saveSubj(u, r){ const s=store.get('subj',{}); s[ukey(u)] = {d:Date.now(), band:r.band, src:r.src}; store.set('subj', s); const d=store.get('done',{}); d[ukey(u)] = {d:Date.now(), band:r.band}; store.set('done', d); }
const isEmpty = (r, kind) => kind==='w' ? !words(r.text) : !(r.tx||[]).some(x=>words(x));
/* The answer changed after its AI feedback: keep the feedback readable, offer a new one. */
function outdated(r, box){ if (r.ai && !r.stale){ r.stale=true; if (box && box.redraw) box.redraw(); } }
const PENDING = new Set(); const GBOX = {}; // AI calls under way and the box on screen, by run and task
function gradeBox(u, it, r, kind, onChange){
  const box = h('div',{class:'panel stack-s task-eval'}); const run = RUN; const key = run.rid+'|'+ukey(u);
  const crit = kind==='w' ? CRIT_W : CRIT_S;
  const add = (...kids) => box.append(...kids.flat().filter(x=>x!=null && x!==false));
  const ask = label => {
    const busy = PENDING.has(key);
    const b = h('button',{class:'btn small primary', disabled:busy||null, onclick:async()=>{
      if (PENDING.has(key)) return;
      if (isEmpty(r, kind)){ toast(kind==='w' ? 'Schreib zuerst deinen Text.' : 'Beantworte zuerst mindestens eine Frage.'); return; }
      PENDING.add(key); b.disabled=true; b.textContent='Wird bewertet …';
      let ok = false;
      try { await runAI(u,it,r,kind); ok = true; } catch(e){ toast(navigator.onLine===false ? 'Du bist offline. Versuch es später nochmal.' : 'Bewertung fehlgeschlagen. Bitte nochmal versuchen.'); }
      PENDING.delete(key);
      if (ok){ saveSubj(u,r); persist(run,u); }
      if (GBOX[key]) GBOX[key](ok);
    }}, busy ? 'Wird bewertet …' : label);
    return h('div',{class:'row'}, b, h('span',{class:'small muted'}, 'Die Bewertung stammt von einer KI und ist eine Schätzung nach den öffentlichen Kriterien.'));
  };
  const draw = () => {
    box.replaceChildren(h('b',null,'Bewertung'));
    if (r.ai){
      if (r.stale && SAMPLE) add(h('p',{class:'small'}, 'Du hast deine Antwort geändert. Das Feedback unten gehört zur vorigen Fassung.'), ask('Neue Fassung mit KI bewerten'));
      add(h('div',{class:'row'}, h('span',{class:'pill good'}, 'KI-Schätzung: Band '+fmtBand(r.band)), Object.entries(r.ai.sc).map(([k,v])=>h('span',{class:'pill'}, crit[k]+': '+v))),
        kind==='s' ? h('p',{class:'small muted'}, 'Aussprache ist nicht bewertet, die Spracherkennung glättet außerdem Fehler.') : null,
        r.ai.summary ? h('p',null,r.ai.summary) : null,
        r.ai.strengths.length ? h('div',null, h('b',null,'Stärken'), h('ul',null, r.ai.strengths.map(s=>h('li',null,s)))) : null,
        r.ai.improvements.length ? h('div',null, h('b',null,'Verbessern'), h('ul',null, r.ai.improvements.map(s=>h('li',null,s)))) : null,
        r.ai.corrections.length ? h('div',null, h('b',null,'Korrekturen'), h('ul',null, r.ai.corrections.map(c=>h('li',null, h('span',{style:'text-decoration:line-through;color:var(--bad)'}, c.o), ' → ', h('span',{style:'color:var(--good)'}, c.b))))) : null,
        r.ai.model ? h('details',null, h('summary',null,'Verbesserte Beispielversion'), h('p',{style:'white-space:pre-line'}, r.ai.model)) : null);
      return;
    }
    if (run.finished && isEmpty(r, kind)){ add(h('p',{class:'small muted'}, 'Keine Antwort abgegeben. Das zählt als Band 0.')); return; }
    if (SAMPLE) add(ask('Mit KI bewerten'));
    box.append(h('div',{class:'small muted'}, SAMPLE ? 'Oder selbst einschätzen:' : 'Schätze dich selbst ein. Lies dazu die Kriterien:'));
    box.append(h('ul',{class:'small', style:'margin:0;padding-left:18px'}, (kind==='w' ? [
      'Band 5: Aufgabe nur teilweise erfüllt, kein klarer Überblick bzw. keine klare Position, einfacher Wortschatz, viele Fehler.',
      'Band 6: Aufgabe erfüllt, Überblick oder Position vorhanden, Verknüpfung etwas mechanisch, Fehler in komplexen Sätzen.',
      'Band 7: klarer Überblick bzw. klare Position, logischer Aufbau, einige seltenere Wörter, viele fehlerfreie Sätze.',
      'Band 8: alles gut abgedeckt, flüssiger Aufbau, präziser Wortschatz, fast fehlerfrei.'] : [
      'Band 5: kurze Antworten, viele Pausen und Wiederholungen, einfache Sätze.',
      'Band 6: spricht ausführlich, verliert aber manchmal den Faden, Fehler in komplexen Sätzen.',
      'Band 7: spricht flüssig und ausführlich, nutzt seltenere Wörter und komplexe Strukturen.',
      'Band 8: spricht mühelos, präzise und fast fehlerfrei.']).map(x=>h('li',null,x))));
    box.append(h('div',{class:'rubric'}, [4,5,5.5,6,6.5,7,7.5,8,9].map(v=>h('button',{class:'btn small', 'aria-pressed':String(r.band===v), onclick:()=>{ r.band=v; r.src='self'; saveSubj(u,r); persist(run,u); draw(); const on=box.querySelector('[aria-pressed="true"]'); if (on) on.focus({preventScroll:true}); if (onChange) onChange(); }}, fmtBand(v)))));
  };
  box.redraw = draw; GBOX[key] = ok => { draw(); if (ok && onChange && box.isConnected) onChange(); };
  draw(); return box;
}

/* ================= RESULTS ================= */
function finishRun(){
  if (!RUN || !saveRun()) return;
  quiet();
  const run = RUN; const res = {secs:{}};
  run.secs.forEach((s,i)=>{
    // Ending early: parts that were never started are "not done", not "all wrong".
    const reached = run.mode==='train' || i<run.si || (i===run.si && !run.intro);
    if (!reached){ res.secs[s.key] = {skipped:true, band:null}; return; }
    if (s.key==='reading' || s.key==='listening'){
      let c=0,n=0;
      for (const u of s.units){
        if (run.mode==='train' && !run.checked[ukey(u)]) continue; // training counts checked tasks only
        const it=byId(u.type,u.id); const r=run.resp[ukey(u)]||{}; const qs=questions(it); c+=qs.filter(x=>isRight(u.type,it,x,r)).length; n+=qs.length;
        if (run.mode==='exam'){ logAnswers(u.type,it,r); logWrong(u.type,it,r); }
      }
      res.secs[s.key] = {c, n, band: n ? rawBand(s.key,c,n) : null};
    } else res.secs[s.key] = {band:null};
  });
  store.drop(slotKey(run)); SAVED_AT = 0;
  if (run.mode==='exam' && Object.values(res.secs).every(x=>x.skipped)){ goHome(); toast('Du hast keinen Teil begonnen, deshalb gibt es kein Ergebnis.'); return; }
  run.result = res; run.finished = true; run.doneAt = Date.now(); run.rid = run.rid || uid();
  VIEW='results'; keepResult(run); renderResults();
}
function subjBand(run, sk){
  const s = run.secs.find(x=>x.key===sk); if (!s || run.result.secs[sk].skipped) return null;
  const bands = s.units.map(u=>{ const r=run.resp[ukey(u)]||{}; return {u, b: run.mode==='exam' && isEmpty(r, sk==='writing'?'w':'s') ? 0 : r.band}; });
  if (bands.some(x=>x.b==null)) return null;
  if (sk==='writing'){ const t1=bands.find(x=>x.u.type==='it1'), t2=bands.find(x=>x.u.type==='it2'); if (t1&&t2) return halfRound((t1.b+2*t2.b)/3); }
  return halfRound(bands.reduce((a,x)=>a+x.b,0)/bands.length);
}
function bandsOf(run){
  const bands = {}; for (const s of run.secs) bands[s.key] = s.key==='reading'||s.key==='listening' ? run.result.secs[s.key].band : subjBand(run, s.key);
  const full = SECS.every(k=>bands[k]!=null);
  return {bands, overall: full ? roundOverall(SECS.reduce((a,k)=>a+bands[k],0)/4) : null};
}
/* A finished mock test: its line in the history and the answers (last 8 tests) to open again. Called again after every grade. */
function keepResult(run){
  if (run.mode!=='exam') return;
  const {bands, overall} = bandsOf(run); const u = Date.now();
  const hs = store.get('history', []); const old = hs.find(x=>x.id===run.rid);
  if (!old) hs.push({id:run.rid, d:run.doneAt, u, mock:run.mock, name:run.title, bands, overall}); else Object.assign(old, {u, bands, overall});
  store.set('history', hs);
  const rs = store.get('results', []).filter(x=>x.id!==run.rid); rs.push({id:run.rid, d:run.doneAt, u, run});
  store.set('results', rs.sort((a,b)=>a.d-b.d).slice(-8));
}
function openResult(id){
  const x = store.get('results', []).find(r=>r.id===id); if (!x) return;
  if (!runLoaded(x.run)){ toast('Die Aufgaben dieses Probetests sind gerade nicht freigeschaltet. Deine Bänder bleiben im Verlauf, die Lösungen siehst du mit einem aktiven Pass oder Paket wieder.'); return; }
  quiet(); RUN = x.run; VIEW='results'; renderResults();
}
/* Practice for one question type: weakness training with a Plus pass, otherwise the task type that contains it. */
function skillTraining(skill){
  if (PASS().weakTraining) return weakRun(skill);
  const done = store.get('done', {});
  const hit = TYPE_ORDER.flatMap(t=>trainPool(t).filter(it=>(it.groups||[]).some(g=>skillOf(g,t)===skill)).map(it=>({t, id:it.id, d:(done[t+':'+it.id]||{d:0}).d}))).sort((a,b)=>a.d-b.d)[0];
  return hit ? trainRun(hit.t, hit.id) : null;
}
/* Personal briefing after a mock test: hit rate per question type, the three weakest types, criteria of Writing and Speaking. */
function briefing(run){
  const by = {};
  for (const s of run.secs) if ((s.key==='reading'||s.key==='listening') && !run.result.secs[s.key].skipped) for (const u of s.units){
    const it=byId(u.type,u.id), r=run.resp[ukey(u)]||{};
    for (const x of questions(it)){ const k=skillOf(x.g,u.type); const b=(by[k]=by[k]||{k, sec:s.key, c:0, n:0}); b.n++; if (isRight(u.type,it,x,r)) b.c++; }
  }
  const rows = Object.values(by).sort((a,b)=>a.c/a.n-b.c/b.n || b.n-a.n); const weak = rows.filter(x=>x.c<x.n).slice(0,3);
  const crit = [];
  for (const s of run.secs) if (s.key==='writing'||s.key==='speaking'){
    const names = s.key==='writing' ? CRIT_W : CRIT_S; const ais = s.units.map(u=>(run.resp[ukey(u)]||{}).ai).filter(Boolean);
    if (ais.length) for (const k in names) crit.push({name:SEC[s.key].name+': '+names[k], v:ais.reduce((a,x)=>a+x.sc[k],0)/ais.length});
  }
  if (!rows.length && !crit.length) return null;
  const line = (name, p, right) => h('div',{class:'ig-brief-row'}, h('span',null,name), h('div',{class:'meter'}, h('i',{style:'width:'+Math.round(p*100)+'%'})), h('span',{class:'small'}, right));
  return h('section',{class:'panel stack-s'}, h('h3',{style:'margin:0'}, 'Dein persönliches Briefing'),
    weak.length ? h('div',{class:'ig-brief'}, h('b',null, weak.length===1 ? 'Hier hast du Punkte verloren' : 'Hier hast du die meisten Punkte verloren'), weak.map(x=>h('div',{class:'ig-weak'}, h('span',null, SKILL[x.k]||x.k, h('span',{class:'small muted'}, ' · '+SEC[x.sec].name+' · '+x.c+' von '+x.n+' richtig')), h('button',{class:'btn small', onclick:()=>startRun(skillTraining(x.k))}, 'Passende Aufgaben üben')))) : rows.length ? h('p',{class:'small'}, 'Alle Fragen richtig. Stark!') : null,
    rows.length ? h('div',{class:'ig-brief'}, h('b',null,'Treffer nach Fragetyp'), rows.map(x=>line(SKILL[x.k]||x.k, x.c/x.n, x.c+' / '+x.n+' · '+Math.round(x.c/x.n*100)+' %'))) : null,
    crit.length ? h('div',{class:'ig-brief'}, h('b',null,'Schreiben und Sprechen nach Kriterium'), crit.map(x=>line(x.name, x.v/9, 'Band '+(Math.round(x.v*10)/10).toString().replace('.',',')))) : run.secs.some(s=>(s.key==='writing'||s.key==='speaking') && !run.result.secs[s.key].skipped) ? h('p',{class:'small muted'}, 'Die Kriterien für Writing und Speaking erscheinen hier, sobald du unten mit KI bewerten lässt.') : null);
}
function renderResults(keep){
  const y = keep ? window.scrollY : 0; const run = RUN; const res = run.result; SHOWN_AT = performance.now();
  renderBar(); APP.replaceChildren();
  const {bands, overall} = bandsOf(run); const keys = run.secs.map(s=>s.key);
  if (keep) keepResult(run);
  const state = k => { const x=res.secs[k]; return x.skipped ? 'nicht bearbeitet' : x.n ? x.c+' von '+x.n+' richtig' : k==='reading'||k==='listening' ? 'nichts geprüft' : bands[k]!=null ? 'bewertet' : run.mode==='exam' ? 'unten bewerten' : 'ohne Bewertung'; };
  const tiles = h('div',{class:'sec-tiles'}, keys.map(k=>h('div',{class:'stile sec-'+k, style:'cursor:default'}, h('div',{class:'stile-top'}, h('span',{class:'stile-ic', svg:IC[k]}), h('span',{class:'stile-name'}, SEC[k].name)),
    h('div',{class:'small muted'}, state(k)), h('div',{class:'stile-foot'}, h('b',null, bands[k]!=null ? '≈ Band '+fmtBand(bands[k]) : res.secs[k].skipped ? '–' : 'offen')))));
  const kids = [tiles];
  if (run.mode==='exam' && keys.length===4 && overall==null) kids.push(h('p',{class:'small muted'}, keys.some(k=>res.secs[k].skipped) ? 'Ein Gesamtband gibt es nur, wenn du alle vier Teile bearbeitest.' : 'Das Gesamtband erscheint, sobald Writing und Speaking bewertet sind.'));
  if (run.mode==='exam') kids.push(briefing(run));
  for (const s of run.secs) if (!res.secs[s.key].skipped) for (const u of s.units){
    const it = byId(u.type,u.id); const r = run.resp[ukey(u)] || (run.resp[ukey(u)]={});
    if (s.key==='reading' || s.key==='listening'){
      if (run.mode==='train' && !run.checked[ukey(u)]) continue;
      const qs=questions(it); const c=qs.filter(x=>isRight(u.type,it,x,r)).length; run.checked[ukey(u)] = true;
      const first = run.mode==='exam' ? s.units.slice(0, s.units.indexOf(u)).reduce((a,x)=>a+questions(byId(x.type,x.id)).length, 1) : 1;
      kids.push(h('details',{class:'panel review'}, h('summary',null, h('b',null, TYPES[u.type].name+' · '+(it.title||'')), ' ', h('span',{class:'pill '+(c/qs.length>=.8?'good':c/qs.length>=.6?'warn':'bad')}, c+' / '+qs.length)),
        groupsView(u, it, first), s.key==='listening' ? h('details',{class:'transcript'}, h('summary',null,'Transkript'), it.lines.map(l=>h('p',{class:'ln'}, h('b',null,l[0]+': '), l[2]))) : null));
    } else if (run.mode==='exam'){
      const preview = s.key==='writing' ? h('div',{class:'docbox small', style:'white-space:pre-wrap'}, r.text || '(kein Text)') : h('div',{class:'transcript small'}, (r.tx||[]).filter(Boolean).join(' / ') || '(keine Antwort)');
      kids.push(h('div',{class:'panel stack-s'}, h('b',null, TYPES[u.type].name), preview, gradeBox(u, it, r, s.key==='writing'?'w':'s', ()=>{ if (RUN===run) renderResults(true); })));
    }
  }
  kids.push(h('div',{class:'row'}, h('button',{class:'btn primary', onclick:guard(()=>goHome())}, 'Zum Hauptmenü'), h('button',{class:'btn', onclick:guard(()=>setTab('progress'))}, 'Fehleranalyse ansehen')), disclaimer());
  const one = keys.length===1 && bands[keys[0]]!=null;
  APP.append(h('div',{class:'view'}, band([stageBanner({kicker:(run.mode==='exam'?'Ergebnis · ':'Training · ')+run.title, title: overall!=null ? 'Gesamtband '+fmtBand(overall) : one ? SEC[keys[0]].name+': Band '+fmtBand(bands[keys[0]]) : run.mode==='exam' ? 'Dein Ergebnis' : 'Training beendet', sub: run.mode==='exam' ? 'Band-Werte sind Schätzungen nach den veröffentlichten Umrechnungstabellen.'+(keys.length===4 ? ' Gesamtband = Durchschnitt der vier Teile, auf halbe Bänder gerundet.' : '') : (keys.some(k=>k==='reading'||k==='listening') ? 'Gezählt sind nur Aufgaben, bei denen du „Antwort prüfen“ geklickt hast. ' : '')+'Band-Werte sind Schätzungen.', big: overall!=null ? fmtBand(overall) : null, bigSub: overall!=null ? 'geschätzt' : null})], true),
    band([h('div',{class:'stack ielts-ui', tabindex:'-1'}, kids)])));
  window.scrollTo(0, y);
}

/* ---------- start ---------- */
/* Older entries used the task id as "id". Give every log entry a unique one (same result on every device). */
for (const k of ['answers','wrong']){
  const log = store.get(k, []); if (!log.some(x=>x && x.id && !x.item && !String(x.id).includes('#'))) continue;
  const n = {}; store.set(k, log.map(x=>{ if (x.item) return x; const b=x.id+'#'+x.d; n[b]=(n[b]||0)+1; return Object.assign({}, x, {item:x.id, id:b+'#o'+n[b]}); }));
}
{ const hs = store.get('history', []); if (hs.some(x=>!x.id)) store.set('history', hs.map(x=>x.id ? x : Object.assign({id:'h'+x.d+x.mock}, x))); }
goHome();
for (const ev of ['beforeunload','pagehide']) window.addEventListener(ev, ()=>{ if (VIEW==='run') saveRun(); });
})();
