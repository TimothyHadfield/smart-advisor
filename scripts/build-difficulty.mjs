// Builds data/difficulty.json: how hard each class tends to be, for the plan's "Heavy" semesters.
// Made only from files already here (nothing is fetched): the class sections of every posted term
// (data/sections, UVU class search) and Rate My Professors (data/rmp.json).
//   d    Rate My Professors difficulty (1-5) of the professors teaching it, weighted by each one's sections.
//        RMP rates the professor, not the class. Left out when those professors have under MIN_RATINGS ratings.
//   n    how many ratings that stands on
//   lab  1 when a section is a Laboratory or a Regular Class with Lab
// Run: node scripts/build-difficulty.mjs   (the weekly refresh runs it after the sections and ratings)
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const MIN_RATINGS = 10;
const LAB = new Set(['Laboratory', 'Regular Class with Lab']);

export function buildDifficulty(terms, rmp) {
  const by = {};
  for (const t of terms) for (const s of t.sections) {
    const x = (by[`${s.subj} ${s.num}`] ??= { profs: {}, lab: 0 });
    if (LAB.has(s.kind)) x.lab = 1;
    const p = rmp.profs[s.instr];
    if (p && p.n > 0 && p.d > 0) x.profs[s.instr] = (x.profs[s.instr] || 0) + 1;
  }
  const courses = {};
  for (const code of Object.keys(by).sort()) {
    const { profs, lab } = by[code];
    const names = Object.keys(profs);
    const n = names.reduce((a, k) => a + rmp.profs[k].n, 0);
    const w = names.reduce((a, k) => a + profs[k], 0);
    const out = {};
    if (n >= MIN_RATINGS) { out.d = Math.round(names.reduce((a, k) => a + profs[k] * rmp.profs[k].d, 0) / w * 10) / 10; out.n = n; }
    if (lab) out.lab = 1;
    if (out.d || out.lab) courses[code] = out;
  }
  return { source: 'Rate My Professors ratings of the professors in UVU class search', fetched: rmp.fetched, terms: terms.map((t) => t.termName), courses };
}

// What's wrong with a file about to be published ([] = nothing). old = the file it would replace, or null:
// a refresh that loses a third of the classes, ratings or labs is a bad read, not news.
export function problems(out, old) {
  const bad = [];
  if (!out?.source || !Number.isFinite(Date.parse(out?.fetched)) || !out?.terms?.length) bad.push('no source, date or terms');
  const list = Object.entries(out?.courses || {});
  for (const [k, c] of list) {
    if (!/^[A-Z]{2,5} \d{3,4}[A-Z]{0,2}$/.test(k)) bad.push(`not a class: ${k}`);
    if ('d' in c || 'n' in c) if (!(typeof c.d === 'number' && c.d >= 1 && c.d <= 5 && Number.isInteger(c.n) && c.n >= MIN_RATINGS)) bad.push(`${k}: d ${c.d}, n ${c.n}`);
    if ('lab' in c ? c.lab !== 1 : !('d' in c)) bad.push(`${k}: lab ${c.lab}`);
  }
  const count = (o) => { const l = Object.values(o?.courses || {}); return { classes: l.length, ratings: l.filter((c) => c.d).length, labs: l.filter((c) => c.lab).length }; };
  const now = count(out), was = count(old);
  for (const k of Object.keys(now)) if (!now[k] || now[k] < was[k] * 2 / 3) bad.push(`${now[k]} ${k}, was ${was[k]}`);
  return bad;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const DATA = process.argv[2] ? `${process.argv[2]}/` : fileURLToPath(new URL('../data/', import.meta.url));
  const read = (f) => JSON.parse(readFileSync(DATA + f, 'utf8'));
  const terms = read('sections/index.json').terms.map((t) => read(`sections/${t.term}.json`));
  const out = buildDifficulty(terms, read('rmp.json'));
  let old = null;
  try { old = read('difficulty.json'); } catch {}
  const bad = problems(out, old);
  if (bad.length) { console.error(`difficulty.json kept as it was: ${bad.length} problems\n${bad.slice(0, 10).join('\n')}`); process.exit(1); }
  const { courses, ...head } = out;
  const tmp = DATA + 'difficulty.tmp';
  writeFileSync(tmp, JSON.stringify(head).slice(0, -1) + ',"courses":{\n' + Object.entries(courses).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n') + '\n}}\n');
  JSON.parse(readFileSync(tmp, 'utf8'));
  renameSync(tmp, DATA + 'difficulty.json');
  console.log(`${Object.keys(courses).length} classes, ${Object.values(courses).filter((c) => c.d).length} with a difficulty, ${Object.values(courses).filter((c) => c.lab).length} with a lab`);
}
