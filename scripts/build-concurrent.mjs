// Builds data/concurrent.json: the UVU classes a high school student can take as concurrent enrollment (CE).
// Three UVU sources (quotes and checks: docs/concurrent-evidence.md):
//   1. the "Course Classification List" PDF of the year, read by hand into LIST below (a changed PDF stops the build)
//   2. UVU's CE listings: every high school section, and the live-interactive / livestream / online ones
//   3. the section numbers (CRN) of 2, looked up in UVU's own class search (data/sections): that says which class a
//      row really is, since the listing is typed by hand ("PHSY 1010", "SLSS 101R", a wrong class on a row)
// A class is in the file when the PDF lists it, or a listed section's CRN is that class. Its title and credits come from
// our catalog data (courses.json, gened.json), else from this year's class search ("extra": no program here names it).
// In neither = "ask". Nothing about teachers is kept.
// Run: node scripts/build-concurrent.mjs   (a failed or odd read keeps the old file)
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const YEAR = '2026-2027';
export const PDF = 'https://www.uvu.edu/concurrent/docs/course.classisfication.26.27.pdf';
const PDF_SHA = '92774e544e3f1b7da216acdd77773e033a2d9e98b435b393c07e489496574d44';
export const PREREQS = 'https://www.uvu.edu/concurrent/students_parents/course-prerequisites/';
const HANDBOOK = 'https://www.uvu.edu/concurrent/docs/counselor.handbook.2026.pdf';
const LISTING = 'https://www.uvu.edu/concurrent/course-listing/';
const API = 'https://www.uvu.edu/_common/ext/dataapi/php/dataapi.php?limit=0&filter=hide!=hide&folder=/concurrent/course-listing';

// The PDF, read 2026-12-14. It prints four characters of a number, so six classes lose one: "CAW 140R", "DCPR 180L",
// "DANC 141R", "MKTG 220G", "PHIL 205G", "SLSS 101R" are 1400R, 1800L, 1410R, 2200G, 2050G and 1010R (the listing's
// CRNs say so).
export const LIST = {
  CTE: `AET 1140 1145 1150 1155; AUT 1000 1005 1010 1015 1110 1115 1130 1135 1160 1165 1170 1175 1210 1215 1230 1235 2210 2215;
    AVSC 1010 1100 1120 1410 2110 2130 2150; CA 1000 1140 1160 1490; CAW 1400R; CJ 1010 1300 1330 1340 1350; CMGT 1190 1220;
    CRT 1110 1115 1120 1125 1130 1135 1140 1145 1210 1215 1230 1235; CS 1030 1400 1410 2420; CYBR 1700; DAGV 1200 1300 1300L 1700;
    DAPR 2000 2000L; DCPR 1800 1800L; DGM 1110; DMT 1110 1120 1120L 1510 1510L; DWDD 1600 2610; ECE 1000; EDEL 1010 2200;
    EGDT 1020 1040 1070 1071; ENGR 1000; ESEC 1013 1140; ESFF 1000 1120; ESFO 1100; FIN 1060; HLSC 1200 1300; HM 1010;
    IM 1000 1010 2800; INFO 1120 1200 2420 2410; IT 1510 1600 2600; MECH 1010; NUTR 1020; TECH 1050`,
  Academic: `ART 1010 1020 1050; ASL 1010 1020 2010; ASTR 1040; BIOL 1010 1015 1610 1615; BTEC 1010; CHEM 1010 1015;
    CHIN 1010 1020 2010 3116 3117 3118; COMM 1020 1050 1500 2110; DANC 1410R 1700R; ECON 1010; ENGL 1010 2010; ENTR 2500; ENVT 1110;
    FAMS 1150; FREN 1020 2010 3116 3117 3118; GEO 1010 1015 1080; GEOG 2000; GER 1020 2010 3117 3118; HIST 1700; HUM 1010;
    JPNS 1020 2010; MAT 1010 1030; MATH 1050 1060; METO 1010; MGMT 1010 1250; MKTG 2200G; MUSC 1010 1030 1100 1110; PES 2400;
    PHIL 1000 2050G; PHYS 1010; POLS 1100 2200; PORT 3116 3117 3118; PSY 1010 1100; SLSS 1010R; SOC 1010G; SPAN 1020 2010 3116 3117 3118;
    STAT 1040; THEA 1013; ANTH 1010G; THEA 1023`,
};
export const listed = (s) => s.split(';').flatMap((x) => { const [subj, ...nums] = x.trim().split(/\s+/); return nums.map((n) => `${subj} ${n}`); });

// What UVU's prerequisites page (updated 7/15/26) asks for before a class, shortened; read by hand 2026-12-14.
const SM = 'Secondary Math 1, 2 and 3 with a C average each year';
const E29 = 'ENGL 1010 with a C- or better, or ACT 29+ in English and Reading, or a 3+ on AP English Language';
const LANG = 'A 3+ on the AP Language or Literature exam in that language';
export const NEEDS = {
  'BIOL 1010': 'High school biology strongly recommended',
  'BIOL 1610': 'High school biology, or ACT 21+, or ENGL 1005 or 1010; take BIOL 1615 with it',
  'BTEC 1010': 'High school biology strongly recommended',
  'CS 1400': 'CS 1030 strongly recommended',
  'CS 1410': 'CS 1400',
  'CS 2420': 'CS 1410',
  'DAPR 2000': 'DGM 1110, and Secondary Math 2 or MAT 1010 with a C or better or Math ACT 23+',
  'ENGL 1010': '10th and 11th grade Language Arts with a B average, and ACT 19+ in English and Reading (or 20 and 18) or a 250+ on Accuplacer Reading or Writing',
  'ENGL 2010': `${E29}, or SAT 1000+ with 450+ in both parts`,
  'MAT 1010': `${SM} (without the C average: Math ACT 19+ or ALEKS 30+)`,
  'MAT 1030': `${SM} (without the C average: Math ACT 21+ or ALEKS 42+)`,
  'MATH 1050': `${SM}, and Math ACT 23+, ALEKS 46+ or MAT 1010 with a C or better`,
  'MATH 1060': `${SM}, and Math ACT 25+, ALEKS 61+ or MATH 1050 with a C or better`,
  'PHIL 2050G': E29,
  'PHYS 1010': 'Secondary Math 2, or MAT 1010 with a C or better, or Math ACT 23+',
  'STAT 1040': `${SM} (without the C average: ACT 23+ or ALEKS 46+)`,
  ...Object.fromEntries(['CHIN', 'FREN', 'GER', 'PORT', 'SPAN'].flatMap((s) => ['3116', '3117', '3118'].map((n) => [`${s} ${n}`, LANG])).filter(([c]) => c !== 'GER 3116')), // (not on UVU's list)
};
// the class search and the PDF don't name the same class
const ASK = { 'DANC 1410R': 'UVU’s CE list calls it an introduction, the catalog calls it intermediate' };

const words = (t) => new Set(String(t || '').toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 4));
/** "SLSS1010R J23", "MAT1010J96*", "PHSY 1010 H61" -> "SLSS 1010R" … (null when there's no class in it) */
export function codeOf(s) {
  const m = /^\s*([A-Z]{2,5})\*?\s*(\d{4})([A-Z]?)(?=\s|\d|\*|$)/.exec(s || '');
  return m ? `${m[1]} ${m[2]}${m[3] && !/^[A-Z]\d/.test(String(s).slice(m[0].length - 1)) ? m[3] : ''}` : null;
}
/** The class a listing row is: its CRN's class in UVU's class search, unless that is plainly another class. */
export function classOf({ code, title, crn, terms }, byCrn) {
  for (const t of terms) {
    const b = byCrn.get(`${t}|${crn}`);
    if (!b) continue;
    const real = `${b.subj} ${b.num}`;
    if (real === code || [...words(title)].some((w) => words(b.title).has(w))) return { code: real, sure: true };
    return null;
  }
  return code ? { code, sure: false } : null;
}

/** Everything put together -> the file's courses. cat(code) -> { title, credits, extra? } or null */
export function build({ face, digital, byCrn, fall, spring, cat }) {
  const type = new Map(Object.entries(LIST).flatMap(([t, s]) => listed(s).map((c) => [c, t])));
  const seen = new Map();
  const at = (code) => { if (!seen.has(code)) seen.set(code, { schools: new Set(), online: false, types: [], sure: false }); return seen.get(code); };
  const dropped = [];
  for (const r of face) {
    const x = classOf({ code: codeOf(r['UVU Course Number']), title: r['UVU Course Name'], crn: r.CRN, terms: r.Semester === 'Spring' ? [spring] : [fall] }, byCrn);
    if (!x) { dropped.push(`${r['UVU Course Number']} (CRN ${r.CRN})`); continue; }
    const s = at(x.code);
    s.schools.add(r['High School']); s.types.push(r['Academic/CTE']); s.sure ||= x.sure;
  }
  for (const r of digital) {
    const x = classOf({ code: codeOf(`${r.Subject} ${r.Course}`), title: r.Title, crn: r.CRN, terms: [spring, fall] }, byCrn);
    if (!x) { dropped.push(`${r.Subject} ${r.Course} (CRN ${r.CRN})`); continue; }
    const s = at(x.code);
    s.online = true; s.sure ||= x.sure;
  }
  const out = [];
  for (const code of new Set([...type.keys(), ...seen.keys()])) {
    const s = seen.get(code);
    if (!type.has(code) && !s.sure) { dropped.push(code); continue; } // only a typed code says so
    const c = cat(code);
    const cte = s ? s.types.filter((t) => t === 'CTE').length : 0;
    const row = { code, title: c?.title || '', credits: c?.credits ?? null, type: type.get(code) || (cte * 2 > s.types.length ? 'CTE' : 'Academic'), schools: s?.schools.size || 0 };
    if (s?.online) row.online = true;
    if (NEEDS[code]) row.needs = NEEDS[code];
    if (!s) row.note = `On UVU’s list, but no high school or online section is listed for ${YEAR}`;
    else if (!type.has(code)) row.note = `Not on UVU’s ${YEAR} list, but taught at ${s.schools.size} high school${s.schools.size === 1 ? '' : 's'}`;
    if (c?.extra) row.extra = true;
    if (!c) row.ask = 'Not in the catalog data or this year’s class search';
    else if (ASK[code]) row.ask = ASK[code];
    out.push(row);
  }
  return { courses: out.sort((a, b) => a.code.localeCompare(b.code)), dropped: [...new Set(dropped)] };
}

/** What's wrong with a file about to be published ([] = nothing). */
export function problems(out, old) {
  const bad = [], l = out.courses, was = old?.courses || [];
  const on = (x) => x.filter((c) => c.schools || c.online).length, ok = (x) => x.filter((c) => !c.ask).length;
  if (new Set(l.map((c) => c.code)).size !== l.length) bad.push('a class twice');
  if (l.length < 150) bad.push(`only ${l.length} classes`);
  if (on(l) < 100) bad.push(`only ${on(l)} with a section`);
  if (was.length && (ok(l) < ok(was) * 0.9 || ok(l) > ok(was) * 1.3)) bad.push(`${ok(l)} clear classes, was ${ok(was)}`);
  for (const c of l) {
    if (!/^[A-Z]{2,5} \d{4}[A-Z]{0,2}$/.test(c.code)) bad.push(`odd code ${c.code}`);
    if (!c.ask && !(c.title && c.credits > 0 && c.credits <= 10)) bad.push(`${c.code}: ${c.title} ${c.credits}`);
  }
  return bad;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url, as = 'json') {
  for (let i = 0; ; i++) {
    try { const r = await fetch(url, { signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error(`${r.status} ${url}`); const v = await r[as](); await sleep(450); return v; } catch (e) { if (i >= 2) throw e; await sleep(2000); }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const FILE = fileURLToPath(new URL('../data/concurrent.json', import.meta.url));
  const json = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url), 'utf8'));
  let old = null;
  try { old = JSON.parse(readFileSync(FILE, 'utf8')); } catch {}
  try {
    const sha = createHash('sha256').update(Buffer.from(await get(PDF, 'arrayBuffer'))).digest('hex');
    if (sha !== PDF_SHA) throw new Error(`UVU changed its list: read ${PDF} again into LIST (sha256 ${sha})`);
    const listing = async (f) => { const d = await get(API + f); if (!d.items?.length || d.items.length !== Number(d.total)) throw new Error(`the listing sent ${d.items?.length} of ${d.total} rows`); return d.items; };
    const face = await listing(''), digital = await listing('/live-interactive');
    const [y1, y2] = YEAR.split('-'), fall = `${y1}40`, spring = `${y2}20`, byCrn = new Map();
    for (const t of [fall, spring]) for (const s of json(`sections/${t}.json`).sections) byCrn.set(`${t}|${s.crn}`, s);
    // the classes of programs and of the Gen Ed lists are here already
    const courses = { ...Object.fromEntries(json('gened.json').areas.flatMap((x) => x.courses.map((c) => [c.code, c]))), ...json('courses.json') };
    const run = new Map([...byCrn.values()].map((s) => [`${s.subj} ${s.num}`, { title: s.title, credits: s.cr, extra: true }]));
    const cat = (code) => courses[code] ?? run.get(code) ?? null;
    const { courses: list, dropped } = build({ face, digital, byCrn, fall, spring, cat });
    const out = {
      source: LISTING, list: PDF, prereqs: PREREQS, read: new Date().toISOString().slice(0, 10), year: YEAR,
      gpa: { Academic: 3, CTE: 2 },
      rules: [
        { text: 'Academic classes need a 3.0 high school GPA, CTE classes a 2.0', url: PREREQS },
        { text: 'Homeschool students without an accredited transcript: ACT 22+ for academic classes, 19+ for CTE', url: PREREQS },
        { text: 'Up to 30 CE credits a year', url: HANDBOOK },
      ],
    };
    const bad = problems({ courses: list }, old);
    if (bad.length) throw new Error(bad.slice(0, 10).join('; '));
    const head = JSON.stringify(out), text = `${head.slice(0, -1)},"courses":[\n${list.map((c) => JSON.stringify(c)).join(',\n')}\n]}\n`;
    JSON.parse(text);
    const tmp = FILE.replace(/json$/, 'tmp');
    writeFileSync(tmp, text);
    renameSync(tmp, FILE);
    console.log(`${list.length} classes (${face.length} high school sections, ${digital.length} online rows): ${list.filter((c) => !c.ask).length} clear, ${list.filter((c) => c.ask).length} ask, ${list.filter((c) => !c.schools && !c.online).length} with no section this year`);
    console.log(`left out: ${dropped.join(', ') || 'none'}`);
    console.log(`ask: ${list.filter((c) => c.ask).map((c) => c.code).join(', ')}`);
    console.log(`not on the PDF: ${list.filter((c) => /^Not on/.test(c.note || '')).map((c) => c.code).join(', ')}`);
  } catch (e) { console.error(`concurrent.json kept as it was: ${e.message}`); process.exit(1); }
}
