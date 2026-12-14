// New students (js/incoming.js): transfer classes, and the AP exams / CE classes that count toward a program.
// Expected values are read by eye off UVU's Transfer Guide, its CE list and the program pages (2026-12-14); the data
// is the real data the site ships.
//   node --test tests/incoming.test.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { transferOf, headStart } from '../js/incoming.js';
import { SCHOOLS, readAll, decide, compact, problems as transferProblems, termNo } from '../scripts/build-transfer.mjs';
import { LIST, NEEDS, listed, codeOf, classOf, build, problems as ceProblems } from '../scripts/build-concurrent.mjs';

const json = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url), 'utf8'));
const school = (id) => json(`transfer/${id}.json`);
const INDEX = json('transfer/index.json'), CE = json('concurrent.json');
const SLCC = school('slcc');
const data = { gened: json('gened.json'), exams: json('outside-credit.json'), concurrent: CE, courses: json('prereq-courses.json') };
const start = (id, over = {}) => headStart({ program: json(`programs/${id}.json`), ...data, ...over });
const ap = (h, id, low) => h.ap.find((x) => x.id === id && (low === undefined || x.low === low));
const ce = (h, code) => h.ce.find((x) => x.code === code);
const codes = (r) => r.gives.map((g) => `${g.how} ${g.codes.join(' ')}${g.elective ? ' elective' : ''}`);

// ---------- transfer: the real files ----------
const GUIDE = [
  // school, class, gives, Gen Ed areas
  ['slcc', 'MATH 1050', ['any MATH 1055 MATH 1050'], ['ql']],
  ['slcc', 'MATH 1040', ['any STAT 1045 STAT 1040'], ['ql']],
  ['slcc', 'ENGL 1010', ['all ENGL 1010'], ['wc']],
  ['slcc', 'BIOL 1610', ['all BIOL 1610'], ['life']],
  ['slcc', 'CHEM 1210', ['all CHEM 1210'], ['phys']],
  ['slcc', 'ACCT 2010', ['all ACC 2110'], []],
  ['slcc', 'ACCT 1110', ['all ACC 1900 elective'], []],
  ['slcc', 'ANTH 2010', ['all ANTH 1900 elective'], ['hum']],
  ['uofu', 'ECON 301', ['all ECON 3020'], []],
  ['byu', 'C S 142', ['all CS 2370'], []],
];
for (const [id, code, gives, ge] of GUIDE) test(`UVU's guide: ${id} ${code}`, () => {
  const r = transferOf(code, school(id));
  assert.equal(r.found, true);
  assert.deepEqual([codes(r), r.ge, r.none, r.ask], [gives, ge, false, null]);
});

test('a code typed any way finds the same class', () => {
  const want = transferOf('MATH 1050', SLCC);
  for (const c of ['math1050', 'MATH-1050', ' Math  1050 ', 'math_1050']) assert.deepEqual(transferOf(c, SLCC), want, c);
  for (const c of ['MATH', '1050', '', null, 'MATH 105', 'MATH 10500', 'ZZZZ 1010']) assert.equal(transferOf(c, SLCC).found, false, String(c));
  assert.equal(transferOf('MATH 1050', null).found, false);
});

test('not accepted, undecided and unreadable rows never look like credit', () => {
  const no = transferOf('ABRR 051', SLCC); // "NOT ACCEPTABLE"
  assert.deepEqual([no.found, no.none, no.gives, no.ask], [true, true, [], null]);
  const pend = transferOf('NV 1304 0026', SLCC); // "ELIGIBLE FOR EL 1900"
  assert.deepEqual([pend.found, pend.none, pend.gives], [true, false, []]);
  assert.match(pend.ask, /hasn’t decided/);
  const mix = transferOf('STAT 3000', school('usu')); // STAT 2050 AND PSY 3110 OR STAT 2040
  assert.deepEqual([mix.found, mix.gives], [true, []]);
  assert.match(mix.ask, /STAT 2050, PSY 3110, STAT 2040/);
});

test('classes that count only together say so', () => {
  const r = transferOf('acct 101', SLCC); // ACCT 101 + 102 -> ACC 2110; alone an elective
  assert.deepEqual(codes(r), ['all ACC 1900 elective']);
  assert.deepEqual(r.with, [{ need: ['ACCT 101', 'ACCT 102'], codes: ['ACC 2110'] }]);
  const d = { c: {}, e: {}, n: {}, q: {}, m: [[['PE 1', 'PE 2'], 'PES 1010']] };
  const only = transferOf('PE 2', d);
  assert.deepEqual([only.found, only.code, only.gives, only.ask], [true, 'PE 2', [], 'Counts only together with PE 1']);
});

test('every school: the file matches its index line, and every class in it can be looked up', () => {
  assert.deepEqual(INDEX.schools.map((s) => s.code), SCHOOLS.map((s) => s[1]));
  for (const s of INDEX.schools) {
    const d = school(s.id), n = { class: 0, ask: 0, elective: 0, none: 0 };
    assert.equal(d.code, s.code);
    for (const [subj, l] of Object.entries(d.c)) for (const [num, [, uvu]] of Object.entries(l)) {
      n[uvu[0] === '?' ? 'ask' : 'class']++;
      assert.match(uvu, /^\??[A-Z]{2,5} \d{4}[A-Z]{0,2}([|&][A-Z]{2,5} \d{4}[A-Z]{0,2})*$/, `${s.id} ${subj} ${num}`);
      assert.ok(!(uvu.includes('|') && uvu.includes('&')), `${s.id} ${subj} ${num}: ${uvu}`);
    }
    for (const l of Object.values(d.e)) for (const x of Object.values(l)) n.elective += x.split(',').length;
    for (const x of Object.values(d.n)) n.none += x.split(',').length;
    for (const x of Object.values(d.q)) n.ask += x.split(',').length;
    assert.deepEqual(n, { class: s.class, ask: s.ask, elective: s.elective, none: s.none }, s.id);
    assert.equal(n.class + n.ask + n.elective + n.none, s.classes, s.id);
    assert.ok(s.rows >= s.classes && s.classes > 900, `${s.id}: ${s.classes}`);
    const [subj] = Object.keys(d.c), [num] = Object.keys(d.c[subj]);
    assert.equal(transferOf(subj + num, d).found, true);
    assert.ok(JSON.stringify(d).length < 230000, `${s.id} is too big for a phone`);
  }
});

// ---------- transfer: the reader ----------
const row = (n, subj, num, uvu, { title = 'A Class', conn = null, attr = null, term = '1998 FALL' } = {}) => ({ ROW_NUMBER: n, STVSBGI_DESC: 'X', STVTERM_DESC: term, SHBTATC_SUBJ_CODE_TRNS: 'S', SHBTATC_CRSE_NUMB_TRNS: num, SHBTATC_TRNS_TITLE: subj, SHRTATC_SUBJ_CODE_INST: uvu.split(' ')[0], SHRTATC_CRSE_NUMB_INST: uvu.split(' ')[1], SHRTATC_INST_TITLE: title, UVU_ATTRIBUTES: attr, SHRTATC_CONNECTOR: conn });

test('a read that stops early, repeats, skips or changes midway is refused', async () => {
  const all = Array.from({ length: 4500 }, (_, i) => row(i + 1, 'T', String(i), 'ACC 2110'));
  const at = (url) => Number(/offset=(\d+)/.exec(url)[1]);
  const page = (rows, total) => async (url) => ({ total, rows: rows.slice(at(url), at(url) + 2000) });
  const go = (get) => readAll(get, 'single', '1', 'X', () => {});
  assert.equal((await go(page(all, 4500))).length, 4500);
  await assert.rejects(go(page(all, 6270)), /stopped at 4500 of 6270/);
  await assert.rejects(go(page(all, NaN)), /no total/);
  await assert.rejects(go(page(all.map((r) => (r.ROW_NUMBER === 9 ? { ...r, ROW_NUMBER: 8 } : r)), 4500)), /row 9 is numbered 8/);
  await assert.rejects(go(page(all.map((r) => (r.ROW_NUMBER === 9 ? { ...all[7], ROW_NUMBER: 9 } : r)), 4500)), /twice/);
  await assert.rejects(go(async (url) => ({ total: at(url) ? 4501 : 4500, rows: all.slice(at(url), at(url) + 2000) })), /changed while reading/);
  await assert.rejects(go(page(all.map((r) => ({ ...r, STVSBGI_DESC: 'Y' })), 4500)), /a row of Y/);
});

test('and / or / nothing between UVU classes; the newest term wins', () => {
  const two = (conn, o = {}) => decide([row(1, 'T', '1', 'BIOL 1610', { conn, ...o }), row(2, 'T', '1', 'BIOL 1615', o)]);
  assert.equal(two('AND').uvu, 'BIOL 1610&BIOL 1615');
  assert.equal(two('OR').uvu, 'BIOL 1610|BIOL 1615');
  assert.equal(two(null).uvu[0], '?');
  assert.deepEqual(decide([row(1, 'T', '1', 'EL 3910', { title: 'Being Evaluated' })]), { ask: true });
  assert.deepEqual(decide([row(1, 'T', '1', 'EL 1910', { title: 'SEE SHATATR COMMENTS' })]), { ask: true });
  assert.equal(decide([row(1, 'T', '1', 'ECE 2210', { title: 'Fund Electric Circuit Analysis' })]).elective, false);
  const { data: d } = compact([row(1, 'Old', '1', 'ACC 2110', { term: 'The Beginning of Time' }), row(2, 'New', '1', 'ACC 2120', { term: '2019 FALL' })], []);
  assert.deepEqual(d.c, { S: { 1: ['New', 'ACC 2120'] } });
  assert.deepEqual([termNo('2019 FALL') > termNo('2019 SPRING'), termNo('1999 CEU Winter'), termNo('soon')], [true, 19990, null]);
});

test('an odd school file is not published', () => {
  const ok = { classes: 6199, class: 1591, ask: 63 };
  assert.deepEqual(transferProblems(ok, ok), []);
  assert.equal(transferProblems({ ...ok, classes: 5000 }, ok).length, 1);
  assert.equal(transferProblems({ ...ok, class: 900 }, ok).length, 1);
  assert.equal(transferProblems({ ...ok, ask: 1500 }, null).length, 1);
});

// ---------- concurrent enrollment ----------
test('CE list: UVU’s PDF count, real classes, sources, entry rules', () => {
  const list = [...listed(LIST.CTE), ...listed(LIST.Academic)];
  assert.equal(list.length, 187);
  assert.equal(new Set(list).size, 187);
  for (const c of list) assert.ok(CE.courses.some((x) => x.code === c), c);
  const cat = json('courses.json'), ge = new Set(data.gened.areas.flatMap((a) => a.courses.map((c) => c.code)));
  for (const c of CE.courses) assert.ok(cat[c.code] || ge.has(c.code) || c.extra || c.ask, `${c.code} is in no catalog data and not marked`);
  assert.deepEqual(CE.gpa, { Academic: 3, CTE: 2 });
  assert.ok(CE.rules.length >= 3 && CE.rules.every((r) => /^https:\/\/www\.uvu\.edu\/concurrent\//.test(r.url)));
  for (const c of Object.keys(NEEDS)) assert.ok(CE.courses.some((x) => x.code === c), c);
  assert.deepEqual(ceProblems(CE, CE), []);
  assert.ok(!/instructor/i.test(JSON.stringify(CE)));
});

test('CE facts read off UVU’s pages', () => {
  const at = (c) => CE.courses.find((x) => x.code === c);
  assert.deepEqual([at('COMM 1020').credits, at('COMM 1020').type], [3, 'Academic']);
  assert.deepEqual([at('CS 1400').type, at('CS 1400').needs], ['CTE', 'CS 1030 strongly recommended']);
  assert.match(at('MATH 1050').needs, /ACT 23\+, ALEKS 46\+/);
  assert.match(at('MATH 1060').needs, /ACT 25\+, ALEKS 61\+/);
  assert.ok(at('DANC 1410R').ask);
  assert.ok(!at('MATH 1210') && !at('PHYS 2210') && !at('ENGL 2310'));
});

test('a listing row is the class its CRN is, not the one typed', () => {
  assert.deepEqual(['SLSS1010R J23', 'MAT1010J96*', 'DCPR1800L J74', 'PHSY 1010 H61', 'SLSS101R H17', 'ENGL* 1010'].map(codeOf), ['SLSS 1010R', 'MAT 1010', 'DCPR 1800L', 'PHSY 1010', null, 'ENGL 1010']);
  const byCrn = new Map([['202640|1', { subj: 'PHYS', num: '1010', title: 'Elementary Physics', cr: 3 }], ['202640|2', { subj: 'HM', num: '3000', title: 'Hospitality Industry Foundations', cr: 3 }]]);
  const of = (code, title, crn) => classOf({ code, title, crn, terms: ['202640'] }, byCrn);
  assert.deepEqual(of('PHSY 1010', 'Elementary Physics (PP)', '1'), { code: 'PHYS 1010', sure: true });
  assert.equal(of('EDEL 1010', 'Intro to Educational Technology', '2'), null);
  assert.deepEqual(of('MATH 1050', 'College Algebra', '3'), { code: 'MATH 1050', sure: false });
  // a typed code nothing confirms stays out; one a CRN confirms comes in, with a note
  const face = [['MATH1030 J1', 'Quantitative Reasoning', '9'], ['PHYS1010 J1', 'Elementary Physics', '1']].map(([n, t, crn]) => ({ 'UVU Course Number': n, 'UVU Course Name': t, CRN: crn, Semester: 'Fall', 'High School': 'A', 'Academic/CTE': 'Academic' }));
  const r = build({ face, digital: [], byCrn, fall: '202640', spring: '202720', cat: () => ({ title: 'T', credits: 3 }) });
  assert.ok(r.dropped.includes('MATH 1030') && !r.courses.some((c) => c.code === 'MATH 1030'));
  assert.equal(r.courses.find((c) => c.code === 'PHYS 1010').schools, 1);
});

// ---------- what counts toward a program ----------
test('Electrical Engineering: required classes, calculus prerequisites, Gen Ed boxes', () => {
  const h = start('electrical-engineering-bs');
  assert.deepEqual([ap(h, 'AP Calculus BC', 4).gives, ap(h, 'AP Calculus BC', 4).counts, ap(h, 'AP Calculus BC', 4).for], [['MATH 1210', 'MATH 1220'], 'class', 'Required classes']);
  assert.deepEqual([ap(h, 'AP Calculus AB/AB Subscore', 4).gives, ap(h, 'AP Computer Science A').gives, ap(h, 'AP Chemistry').low], [['MATH 1210'], ['CS 1400'], 4]);
  assert.deepEqual(['ENGL 1010', 'ENGL 2010', 'COMM 1020', 'COMM 2110', 'ECE 1000', 'CS 1400'].map((c) => ce(h, c)?.counts), Array(6).fill('class'));
  // MATH 1210 needs 1050 and 1060, or 1080: neither is in the degree, and one of the two isn't enough
  assert.deepEqual([ce(h, 'MATH 1050').counts, ce(h, 'MATH 1050').for], ['first', 'Part of the prerequisite for MATH 1210']);
  assert.equal(ap(h, 'AP Precalculus', 4).for, 'Prerequisite for MATH 1210');
  assert.deepEqual([ce(h, 'HIST 1700').counts, ce(h, 'HIST 1700').for], ['box', 'American Institutions']);
  assert.equal(ce(h, 'BIOL 1010').for, 'Biology Distribution');
  // no Humanities or Social Science box in this degree; physics for majors isn't offered
  for (const c of ['PSY 1010', 'HUM 1010', 'FIN 1060', 'SPAN 1020', 'PHYS 1010', 'MAT 1030']) assert.equal(ce(h, c), undefined, c);
  for (const x of ['AP Psychology', 'AP Physics 1', 'AP Physics C: Mechanics', 'AP Statistics']) assert.equal(ap(h, x), undefined, x);
});

test('Nursing B.S.: its own list', () => {
  const h = start('nursing-bs');
  assert.deepEqual(['ENGL 1010', 'ENGL 2010', 'BIOL 1610', 'PSY 1100', 'NUTR 1020'].map((c) => ce(h, c)?.counts), Array(5).fill('class'));
  assert.equal(ce(h, 'STAT 1040').for, 'Quantitative Literacy or University-level statistics course');
  assert.equal(ce(h, 'COMM 1020').for, 'Humanities Distribution');
  assert.equal(ap(h, 'AP Statistics').gives[0], 'STAT 1040');
  for (const c of ['CS 1400', 'CHEM 1010', 'BIOL 1010', 'ECE 1000']) assert.equal(ce(h, c), undefined, c);
  for (const x of ['AP Biology', 'AP Chemistry', 'AP Calculus BC']) assert.equal(ap(h, x), undefined, x);
  // Precalculus 4–5 gives MATH 1080, which isn't on nursing's list
  assert.deepEqual([ap(h, 'AP Precalculus').high, ap(h, 'AP Precalculus').askAbove], [3, 4]);
});

test('AP: an unclear score is never promised', () => {
  const b = ap(start('electrical-engineering-bs'), 'AP Biology'); // 4–5: "BIOL 1610 or BIOL 1010"
  assert.deepEqual([b.low, b.high, b.gives, b.askAbove], [3, 3, ['BIOL 1010'], 4]);
  const ask = new Set(data.exams.exams.flatMap((e) => e.rows.flatMap((r) => r.gives.filter((g) => g.ask).map((g) => `${e.id}|${r.low}|${g.code}`))));
  for (const id of ['electrical-engineering-bs', 'nursing-bs', 'computer-science-bs']) for (const x of start(id).ap) for (const g of x.gives) assert.ok(!ask.has(`${x.id}|${x.low}|${g}`), `${id}: ${x.id} ${g}`);
});

test('exams can’t be used in a certificate of proficiency; graduate programs get nothing', () => {
  const p = json('programs/index.json').programs;
  // (the 2026-27 catalog has none; a 2025-26 student can still be in one) exams would fit it
  const cert = json('2025-2026/programs/information-technology-certificate-proficiency.json');
  const entry = p.find((x) => x.id === cert.id), h = headStart({ program: cert, entry, ...data });
  assert.ok(headStart({ program: cert, ...data }).ap.length);
  assert.ok(h.ce.some((c) => c.code === 'IT 1600'));
  assert.deepEqual(h.ap, []);
  const grad = p.find((x) => x.level === 'graduate' && x.years.includes('2026-2027'));
  const ee = json('programs/electrical-engineering-bs.json'); // (no graduate program lists a class that would show)
  assert.deepEqual(headStart({ program: ee, entry: grad, ...data }), { ap: [], ce: [] });
});

test('every current program: required first, then prerequisites, Gen Ed, lists; every line is in the program', () => {
  const R = { class: 0, first: 1, box: 2 };
  let some = 0;
  for (const f of readdirSync(new URL('../data/programs/', import.meta.url)).filter((x) => /^[a-z].*\.json$/.test(x) && x !== 'index.json')) {
    const program = json(`programs/${f}`), h = headStart({ program, ...data });
    for (const l of [h.ap, h.ce]) for (let i = 1; i < l.length; i++) assert.ok(R[l[i - 1].counts] <= R[l[i].counts], `${f}: order`);
    const named = JSON.stringify(program.requirements);
    for (const c of h.ce) {
      assert.ok(c.for && c.unit && c.title, `${f} ${c.code}`);
      if (c.counts === 'class') assert.ok(named.includes(`"${c.code}"`), `${f}: ${c.code} isn’t in the program`);
      if (c.counts === 'first') assert.ok(!named.includes(`"code":"${c.code}"`), `${f}: ${c.code} is in the program`);
    }
    assert.equal(new Set(h.ce.map((c) => c.code)).size, h.ce.length, f);
    if (h.ce.length) some++;
  }
  assert.ok(some > 300, `${some} programs have a CE class`);
});
