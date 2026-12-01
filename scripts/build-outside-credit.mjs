// Builds data/outside-credit.json: what UVU gives for AP, IB, CLEP and DSST scores, from UVU's own four tables.
// A wrong "you get credit" can cost a student a semester, so a row only counts when nothing about it is in doubt:
// the class is in UVU's current catalog under that exact code, with the same credits the table gives. Everything
// else is kept with why ("ask") and counts for nothing.
// Run: node scripts/build-outside-credit.mjs   (the weekly refresh runs it; a failed or odd read keeps the old file)
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const TESTS = [['AP', 'ap'], ['IB', 'ib'], ['CLEP', 'clep'], ['DSST', 'dsst']];
export const pageOf = (slug) => `https://www.uvu.edu/transfer/credit/${slug}-scores.html`;
const CATALOG = 'https://catalog.uvu.edu';
const LOW = { AP: [1, 5], IB: [1, 7], CLEP: [20, 80], DSST: [200, 500] };

const ENT = { amp: '&', nbsp: ' ', lt: '<', gt: '>', quot: '"', '#39': "'", rsquo: '’', '#160': ' ' };
export const textOf = (h) => h.replace(/<[^>]*>/g, ' ').replace(/&(#?\w+);/g, (m, k) => ENT[k] ?? m).replace(/[\s Â​]+/g, ' ').trim();
/** The one table on the page as rows of cell texts. */
export function tableRows(html) {
  const tables = html.match(/<table[\s\S]*?<\/table>/gi) || [];
  if (tables.length !== 1) throw new Error(`${tables.length} tables on the page, expected 1`);
  return (tables[0].match(/<tr[\s\S]*?<\/tr>/gi) || []).map((tr) => (tr.match(/<t[dh][\s\S]*?<\/t[dh]>/gi) || []).map(textOf));
}
// "3, 4, 5" / "4-7" / "50+" / "50-58" -> [low, high]; null when it isn't a score
export function scoreOf(s, test) {
  const [min, max] = LOW[test];
  let m;
  if (/^\d(\s*,\s*\d)*$/.test(s) && max < 10) { const l = s.split(',').map(Number); return l.every((x, i) => x >= min && x <= max && (!i || x === l[i - 1] + 1)) ? [l[0], l.at(-1)] : null; }
  if ((m = /^(\d+)\s*[-–]\s*(\d+)$/.exec(s))) return +m[1] >= min && +m[2] <= max && +m[1] <= +m[2] ? [+m[1], +m[2]] : null;
  if ((m = /^(\d+)\+$/.exec(s))) return +m[1] >= min && +m[1] <= max ? [+m[1], max] : null;
  return /^\d+$/.test(s) && +s >= min && +s <= max ? [+s, +s] : null;
}
// the table's "GE Satisfied" words -> a js/gened.js area key ('' = none: "Language" is not a Gen Ed area)
const GE = [['wc', /^college writing|^cc$/i], ['ql', /^quantitative|^ql$/i], ['ai', /^american inst/i], ['arts', /^fine arts|^ff$/i], ['hum', /^humanities|^hh$/i],
  ['life', /^biology|^bb$/i], ['phys', /^physical sci|^pp$/i], ['soc', /^social sci|^ss$/i]];
export const geOf = (s) => GE.find(([, re]) => re.test(s))?.[0] || '';

/** One page's rows -> [{ test, exam, bands: [{ low, high, or?, lines: [{subj, num, title, credits, ge}] }], none?, note? }] */
export function parseTable(rows, test) {
  const head = rows[0] || [];
  if (!/exam$/i.test(head[0] || '') || !/^score$/i.test(head[1] || '') || !/^credits$/i.test(head[5] || '') || !/^GE/i.test(head[6] || '')) throw new Error(`${test}: the table's columns changed: ${head.join(' | ')}`);
  const out = [];
  let ex = null, band = null;
  for (const r of rows.slice(1)) {
    const c = r.map((x) => x || '');
    if (!c.some(Boolean)) continue;
    const full = c.filter(Boolean).join(' ');
    if (c.length === 1 || (c.filter(Boolean).length === 1 && c[0] && !/NOT ACCEPTED/.test(full))) {
      if (!/does not fill|student placed|no credit awarded/i.test(full)) { ex = band = null; continue; } // a section heading ("Business")
    }
    if (c[0] && !/^\(/.test(c[0])) {
      ex = out.find((x) => x.exam === c[0]);
      if (!ex) out.push(ex = { test, exam: c[0], bands: [] });
      else if (ex.bands.some((b) => c[1] && scoreOf(c[1], test) && b.low <= scoreOf(c[1], test)[1] && b.high >= scoreOf(c[1], test)[0])) ex.twice = true;
      band = null;
    }
    if (!ex) throw new Error(`${test}: a row with no exam: ${full}`);
    if (/NOT ACCEPTED/.test(full)) { ex.none = true; continue; }
    if (/no credit awarded|does not fill|student placed/i.test(full)) { (ex.notes ??= []).push(c.filter((x) => x && x !== ex.exam).join(' ')); continue; }
    const s = scoreOf(c[1] || '', test);
    if (s) { const same = !ex.twice && band && band.low === s[0] && band.high === s[1]; if (!same) ex.bands.push(band = { low: s[0], high: s[1], lines: [] }); }
    else if (/^or$/i.test(c[1] || '')) { if (!band) throw new Error(`${test} ${ex.exam}: OR with nothing before it`); band.or = true; }
    else if (c[1]) throw new Error(`${test} ${ex.exam}: unknown score "${c[1]}"`);
    if (!band) throw new Error(`${test} ${ex.exam}: a class with no score: ${full}`);
    band.lines.push({ subj: c[2], num: c[3], title: c[4], credits: c[5], ge: c[6] || '' });
  }
  return out;
}

/** Decide every line. cat(code) -> { title, credits } from the catalog, or null when it isn't a class. */
export async function decide(exams, cat, { url, read, subjects }) {
  const out = [];
  for (const x of exams) {
    const rows = [];
    for (const b of x.bands) {
      const gives = [];
      for (const l of b.lines) {
        const code = `${l.subj} ${l.num}`.trim(), credits = /^\d+(\.\d+)?$/.test(l.credits) ? Number(l.credits) : null;
        const g = { code, title: l.title, credits, ge: geOf(l.ge) };
        if (l.num === '1900') {
          // "Elective": no class, only credits. A subject UVU doesn't have is a typo in the table.
          g.elective = true;
          if (!subjects.has(l.subj)) g.ask = `${l.subj} isn’t a UVU subject`;
          else if (!credits) g.ask = 'the table lists no credits';
        } else {
          const c = await cat(code);
          if (!c) g.ask = `${code} isn’t in the catalog`;
          else if (!credits) g.ask = 'the table lists no credits';
          else if (c.credits !== credits) g.ask = `the table says ${credits} credits, the catalog ${c.credits ?? 'says otherwise'}`;
          else if (/elective/i.test(l.title)) g.ask = 'the table calls it an elective';
          if (c) g.title = c.title;
        }
        gives.push(g);
      }
      const why = b.or ? 'the table says one class or the other' : x.twice ? 'the table lists this exam twice' : null;
      if (why) for (const g of gives) g.ask ??= why;
      rows.push({ low: b.low, high: b.high, gives, url, read });
    }
    // a 59+ band that skips the first class of the series the band under it gives
    rows.sort((a, b) => a.low - b.low);
    rows.forEach((r, i) => { const p = rows[i - 1]; if (p?.gives.length === 1 && r.gives.length > 1 && /1010$/.test(p.gives[0].code) && /^\w+ 1020$/.test(r.gives[0].code)) for (const g of r.gives) g.ask ??= 'the table’s rows don’t line up'; });
    out.push({ id: `${x.test} ${x.exam}`, test: x.test, exam: x.exam, ...(x.none ? { none: true, url, read } : {}), ...(x.notes ? { notes: x.notes } : {}), rows });
  }
  return out;
}

// What's wrong with a file about to be published ([] = nothing). old = the file it would replace, or null.
export function problems(out, old) {
  const bad = [];
  const list = out?.exams || [];
  const count = (o) => Object.fromEntries(TESTS.map(([t]) => [t, (o?.exams || []).filter((e) => e.test === t).length]));
  const ok = (o) => (o?.exams || []).flatMap((e) => e.rows.flatMap((r) => r.gives)).filter((g) => !g.ask).length;
  const now = count(out), was = count(old);
  for (const [t] of TESTS) if (!now[t] || now[t] < was[t] * 0.8 || (was[t] && now[t] > was[t] * 1.5)) bad.push(`${now[t]} ${t} exams, was ${was[t]}`);
  if (!ok(out) || (old && (ok(out) < ok(old) * 0.8 || ok(out) > ok(old) * 1.25))) bad.push(`${ok(out)} countable lines, was ${ok(old)}`);
  if (new Set(list.map((e) => e.id)).size !== list.length) bad.push('an exam twice');
  for (const e of list) {
    const [min, max] = LOW[e.test] || [];
    if (!e.none && !e.rows.length) bad.push(`${e.id}: no scores and not "not accepted"`);
    if (e.none && e.rows.length) bad.push(`${e.id}: not accepted, but has scores`);
    const pass = { AP: 3, IB: 4, CLEP: 50, DSST: 400 }[e.test];
    for (const r of e.rows) {
      if (!(r.low >= pass && r.low >= min && r.high <= max && r.low <= r.high)) bad.push(`${e.id}: scores ${r.low}-${r.high}`);
      if (!/^https:\/\/www\.uvu\.edu\/transfer\/credit\/\w+-scores\.html$/.test(r.url || '') || !/^\d{4}-\d{2}-\d{2}$/.test(r.read || '')) bad.push(`${e.id}: no source`);
      if (!r.gives.length) bad.push(`${e.id}: a score that gives nothing`);
      for (const g of r.gives) {
        if (!g.ask && !(/^[A-Z]{2,5} \d{4}[A-Z]{0,2}$/.test(g.code) && g.credits > 0 && g.credits <= 10)) bad.push(`${e.id}: ${g.code} ${g.credits}`);
        // one exam line is never worth more than a class: 6 credits for an elective is the most UVU lists
        if (!g.ask && g.credits > 6) bad.push(`${e.id}: ${g.code} for ${g.credits} credits`);
      }
    }
  }
  return bad;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url) {
  for (let i = 0; ; i++) {
    try { const r = await fetch(url, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error(`${r.status} ${url}`); return await r.text(); }
    catch (e) { if (i >= 2) throw e; await sleep(2000); }
  }
}
// a class in today's catalog: { title, credits } (credits null when they vary), or null when there is none
export function parseCourse(xml, code) {
  const t = textOf(xml.replace(/<!\[CDATA\[|\]\]>/g, '')).replace(/&#160;/g, ' ').replace(/\s+/g, ' ');
  const m = new RegExp(`(?:^|\\s)${code}\\.\\s+(.+?)\\.\\s+\\(([^)]*?)\\s*Credits?\\)`).exec(t);
  return m ? { title: m[1].trim(), credits: /^\d+(\.\d+)?$/.test(m[2].trim()) ? Number(m[2]) : null } : null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const FILE = fileURLToPath(new URL('../data/outside-credit.json', import.meta.url));
  const subjects = new Set(Object.keys(JSON.parse(readFileSync(new URL('../data/courses.json', import.meta.url), 'utf8'))).map((k) => k.split(' ')[0]));
  const seen = new Map();
  const cat = async (code) => {
    if (!seen.has(code)) { seen.set(code, parseCourse(await get(`${CATALOG}/ribbit/?page=getcourse.rjs&code=${encodeURIComponent(code)}`), code)); await sleep(300); }
    return seen.get(code);
  };
  const read = new Date().toISOString().slice(0, 10);
  const exams = [];
  try {
    for (const [t, slug] of TESTS) exams.push(...await decide(parseTable(tableRows(await get(pageOf(slug))), t), cat, { url: pageOf(slug), read, subjects }));
  } catch (e) { console.error(`outside-credit.json kept as it was: ${e.message}`); process.exit(1); }
  const out = { source: 'https://www.uvu.edu/transfer/credit/', read, exams };
  let old = null;
  try { old = JSON.parse(readFileSync(FILE, 'utf8')); } catch {}
  const bad = problems(out, old);
  if (bad.length) { console.error(`outside-credit.json kept as it was: ${bad.length} problems\n${bad.slice(0, 10).join('\n')}`); process.exit(1); }
  const tmp = FILE.replace(/json$/, 'tmp');
  writeFileSync(tmp, `{"source":${JSON.stringify(out.source)},"read":"${read}","exams":[\n${exams.map((e) => JSON.stringify(e)).join(',\n')}\n]}\n`);
  JSON.parse(readFileSync(tmp, 'utf8'));
  renameSync(tmp, FILE);
  for (const [t] of TESTS) { const l = exams.filter((e) => e.test === t), g = l.flatMap((e) => e.rows.flatMap((r) => r.gives)); console.log(`${t}: ${l.length} exams, ${l.filter((e) => e.none).length} not accepted, ${g.length} lines, ${g.filter((x) => x.ask).length} ask UVU`); }
}
