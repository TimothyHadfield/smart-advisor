// Outside credit (js/credit.js, scripts/build-outside-credit.mjs). Expected values are read off UVU's own pages
// (tests/fixtures/outside-credit: their four tables and the catalog's answers, 2026-12-01).
//   node --test tests/credit.test.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTable, tableRows, decide, problems, pageOf, scoreOf, parseCourse, TESTS } from '../scripts/build-outside-credit.mjs';
import * as C from '../js/credit.js';
import { limitsFor as limOf, normEntries, putEntry, dropEntry, evaluate, over, without, limitsFor, limitLines, scoreText } from '../js/credit.js';
import { buildModel, makePlan, degreeTotals, unitDone, outsideClasses } from '../js/planner.js';
import { genEdList } from '../js/gened.js';
import { classGroups } from '../js/classes.js';
import { earnedCredits } from '../js/calendar.js';
import { toDoc, applyDoc, mergeDocs } from '../js/sync.js';

const at = (p) => new URL(p, import.meta.url);
const json = (p) => JSON.parse(readFileSync(at(p), 'utf8'));
const fix = (s) => readFileSync(at(`./fixtures/outside-credit/${s}.html`), 'utf8');
const CAT = json('./fixtures/outside-credit/catalog.json');
const DATA = json('../data/outside-credit.json');
const subjects = new Set(Object.keys(json('../data/courses.json')).map((k) => k.split(' ')[0]));
const exams = [];
for (const [t, s] of TESTS) exams.push(...await decide(parseTable(tableRows(fix(s)), t), async (c) => CAT[c], { url: pageOf(s), read: '2026-12-01', subjects }));
const FIX = { source: 'https://www.uvu.edu/transfer/credit/', read: '2026-12-01', exams };
const prog = (id) => json(`../data/programs/${id}.json`);
const ge = json('../data/gened.json');
const CS = 'computer-science-bs';
const EE = 'electrical-engineering-bs';

function student(id = EE, real = [], entries = [], opts = {}) {
  const model = buildModel(prog(id), { gened: ge });
  const inProgram = (c) => !!model.byCode[c] || model.units.some((u) => u.kind === 'choice' && u.options.some((o) => [...o.codes, ...(o.alts || [])].includes(c)));
  const set = new Set(real);
  const ev = evaluate({ entries: normEntries(entries.map(([x, s]) => ({ id: x, s }))), data: opts.data || FIX, real: set, inProgram,
    boxes: model.units.filter((u) => u.kind === 'placeholder' && genEdList(u, ge)), cap: opts.cap ?? null,
    gi: C.giUnits?.(model, limOf(json('../data/programs/index.json').programs.find((p) => p.id === id))) });
  model.hours = ev.hours;
  return { model, ev, real: set, all: over(set, ev) };
}
const how = (ev, id) => ev.rows.find((r) => r.id === id).gives.map((g) => `${g.code} ${g.how}`);

// ---------- the tables, as UVU prints them ----------
// exam, score, [classes that count], [lines that count for nothing]
const EXPECT = [
  ['AP Art History', 3, ['ARTH 2710 3'], ['ARTH 2720']],
  ['AP Biology', 3, ['BIOL 1010 3'], []],
  ['AP Biology', 5, [], ['BIOL 1610', 'BIOL 1010']],
  ['AP Calculus AB/AB Subscore', 3, ['MATH 1060 3'], ['MATH 1050']],
  ['AP Calculus AB/AB Subscore', 4, ['MATH 1210 4', 'MATH 1900 2'], []],
  ['AP Calculus BC', 3, ['MATH 1210 4', 'MATH 1900 2'], []],
  ['AP Calculus BC', 5, ['MATH 1210 4', 'MATH 1220 4'], []],
  ['AP Chemistry', 4, ['CHEM 1210 4'], []],
  ['AP Chemistry', 5, ['CHEM 1210 4', 'CHEM 1220 4'], []],
  ['AP Computer Science A', 4, ['CS 1400 3'], []],
  ['AP Computer Science A', 5, ['CS 1400 3', 'CS 1410 3'], []],
  ['AP English Language/Comp', 3, ['ENGL 1010 3'], []],
  ['AP German Language & Culture', 5, ['GER 1010 4', 'GER 1020 4', 'GER 2010 4', 'GER 2020G 4'], []],
  ['AP Music Theory', 4, ['MUSC 1100 3'], []],
  ['AP Music Theory', 5, [], ['MUSC 1100', 'MUSC 1110']],
  ['AP Physics 1', 4, ['PHYS 2010 4', 'PHYS 2015 1'], []],
  ['AP Precalculus', 5, ['MATH 1080 5'], []],
  ['AP Spanish Literature & Culture', 4, ['SPAN 1010 4', 'SPAN 1020 4', 'SPAN 2010 4', 'SPAN 2020G 4'], []],
  ['AP European History', 3, [], ['SS 1900']],
  ['IB Physics HL', 4, ['PHYS 2010 4', 'PHYS 2015 1', 'PHYS 2020 4', 'PHYS 2025 1'], []],
  ['IB Film HL', 7, ['THEA 1900 3'], ['THEA 1230']],
  ['IB French B HL', 4, ['FREN 1010 4', 'FREN 1020 4', 'FREN 2010 4'], []],
  ['IB Math: Analysis & Approaches HL', 7, [], ['MATH 1080', 'MATH 1210']],
  ['IB Psychology HL', 7, [], ['PYS 1010', 'PYS 1900']],
  ['IB Geography SL', 5, [], ['GEOG 1300G']],
  ['IB Business Management HL', 4, ['MGMT 1900 6'], []],
  ['IB Visual Arts SL', 6, [], ['ART 1010']],
  ['CLEP Calculus', 64, ['MATH 1210 4'], []],
  ['CLEP College Algebra', 63, ['MATH 1050 4'], []],
  ['CLEP College Mathematics', 55, ['MAT 1030 3'], []],
  ['CLEP Financial Accounting', 65, ['ACC 2110 3'], []],
  ['CLEP Spanish Language', 58, ['SPAN 1010 4'], []],
  ['CLEP Spanish Language', 59, [], ['SPAN 1020', 'SPAN 2010']],
  ['CLEP Precalculus', 70, [], ['MAT 1060']],
  ['CLEP Introductory Sociology', 50, [], ['SOC 1010']],
  ['DSST Principles of Statistics', 420, ['STAT 1040 3'], []],
  ['DSST Astronomy', 400, ['ASTR 1040 3'], []],
  ['DSST Math for Liberal Arts', 450, [], ['MAT 1030']],
  ['DSST General Anthropology', 400, ['ANTH 1010G 3'], []],
];
for (const [id, s, yes, no] of EXPECT) test(`UVU's table: ${id} ${s}`, () => {
  const x = exams.find((e) => e.id === id);
  assert.ok(x, id);
  const r = x.rows.find((b) => b.low <= s && s <= b.high);
  assert.deepEqual(r.gives.filter((g) => !g.ask).map((g) => `${g.code} ${g.credits}`), yes);
  assert.deepEqual(r.gives.filter((g) => g.ask).map((g) => g.code), no);
});
test('every row of every table is read: exams, not accepted, lines', () => {
  const n = (t) => { const l = exams.filter((x) => x.test === t); return [l.length, l.filter((x) => x.none).length, l.flatMap((x) => x.rows.flatMap((r) => r.gives)).length]; };
  assert.deepEqual(TESTS.map(([t]) => n(t)), [[40, 2, 128], [49, 0, 81], [34, 8, 34], [42, 19, 23]]);
  // no class line of the raw tables is lost (a line = a row whose number cell is 4 digits)
  for (const [t, s] of TESTS) assert.equal(tableRows(fix(s)).filter((r) => r.some((c) => /^\d{4}[A-Z]?$/.test(c))).length, n(t)[2], t);
  assert.equal(exams.find((x) => x.id === 'CLEP Humanities').none, true);
});
test('a score under UVU’s lowest gives nothing', () => {
  for (const [id, s] of [['AP Biology', 2], ['AP Calculus BC', 0], ['CLEP Calculus', 63], ['CLEP College Algebra', 62], ['CLEP College Mathematics', 54], ['CLEP Financial Accounting', 64], ['CLEP American Government', 49], ['DSST Principles of Statistics', 419], ['DSST Astronomy', 399], ['IB Physics HL', 3], ['CLEP Humanities', 80], ['AP African American Studies', 5]]) {
    const { ev } = student(EE, [], [[id, s]]);
    assert.deepEqual([ev.add, ev.credits, ev.rows[0].gives], [[], 0, []], `${id} ${s}`);
  }
});
test('the saved file: same as the pages it was read from, nothing wrong with it', () => {
  assert.deepEqual(problems(DATA, null), []);
  if (DATA.read === '2026-12-01') assert.deepEqual(DATA.exams, exams);
});
test('an odd page is refused: no table, a moved column, an unknown score, lost or added exams, low scores', async () => {
  assert.throws(() => tableRows('<html>Sorry</html>'), /0 tables/);
  assert.throws(() => parseTable(tableRows(fix('ap').replace('Credits</th>', 'Notes</th>')), 'AP'), /columns/);
  assert.throws(() => parseTable(tableRows(fix('ap').replace('<td>3,4,5</td>', '<td>three</td>')), 'AP'), /unknown score/);
  assert.deepEqual(problems(FIX, FIX), []);
  const bad = (f, old = FIX) => { const c = structuredClone(FIX); f(c); return problems(c, old); };
  assert.ok(bad((c) => { c.exams = c.exams.filter((x) => x.test !== 'DSST'); }).length);
  assert.ok(bad((c) => { c.exams = c.exams.slice(0, 25).concat(c.exams.slice(40)); }).length);
  assert.ok(bad((c) => { c.exams.find((x) => x.id === 'AP Biology').rows[0].low = 2; }).length);
  assert.ok(bad((c) => { c.exams.find((x) => x.id === 'AP Biology').rows[0].url = ''; }).length);
  assert.ok(bad((c) => { c.exams.find((x) => x.id === 'AP Biology').rows[0].gives[0].credits = 30; }).length);
  // a catalog that answers nothing (an outage) turns every class into "ask": refused
  const dead = [];
  for (const [t, s] of TESTS) dead.push(...await decide(parseTable(tableRows(fix(s)), t), async () => null, { url: pageOf(s), read: '2026-12-01', subjects }));
  assert.ok(problems({ ...FIX, exams: dead }, FIX).length);
  assert.deepEqual([scoreOf('3,4,5', 'AP'), scoreOf('4-7', 'IB'), scoreOf('64+', 'CLEP'), scoreOf('3,5', 'AP'), scoreOf('2-9', 'AP')], [[3, 5], [4, 7], [64, 80], null, null]);
  assert.deepEqual(parseCourse('<p>MATH 1210.&#160;&#160; Calculus I.&#160;&#160; (4 Credits)</p>', 'MATH 1210'), { title: 'Calculus I', credits: 4 });
  assert.equal(parseCourse('<courseinfo></courseinfo>', 'MATH 1210'), null);
});

// ---------- what it changes ----------
test('a class of the program counts as taken, and opens what needed it', () => {
  const { model, all, ev } = student(EE, [], [['AP Calculus BC', 5]]);
  assert.deepEqual(ev.add, ['MATH 1210', 'MATH 1220']);
  for (const c of ev.add) assert.ok(unitDone(model.byCode[c], all));
  const plan = makePlan(model, all, { start: { season: 'Spring', year: 2027 } });
  const without0 = makePlan(model, new Set(), { start: { season: 'Spring', year: 2027 } });
  assert.ok(!plan.semesters.some((s) => s.items.some((i) => ev.add.includes(i.code))));
  assert.ok(plan.creditsLeft <= without0.creditsLeft - 8);
});
test('the same class twice counts once: audit and score, two scores, a class picked for a Gen Ed box', () => {
  const base = student(EE, ['MATH 1210', 'MATH 1220'], []);
  const t = (s) => degreeTotals(s.model, s.all, []).credits;
  const both = student(EE, ['MATH 1210', 'MATH 1220'], [['AP Calculus BC', 5]]);
  assert.deepEqual([both.ev.add, both.ev.credits, t(both)], [[], 0, t(base)]);
  // its "elective" part goes with it: the audit already has this exam's class
  assert.deepEqual(how(student(EE, ['MATH 1210'], [['AP Calculus BC', 3]]).ev, 'AP Calculus BC'), ['MATH 1210 have', 'MATH 1900 have']);
  const two = student(EE, [], [['CLEP American Literature', 50], ['AP English Literature/Comp', 4]]);
  assert.deepEqual(how(two.ev, 'AP English Literature/Comp'), ['ENGL 2200G have']);
  assert.equal(two.ev.credits, 3);
  assert.deepEqual(how(student(EE, ['ph:9', 'ph:9=POLS 2200'], [['AP Comparative Gov & Politics', 5]]).ev, 'AP Comparative Gov & Politics'), ['POLS 2200 have']);
  assert.deepEqual(how(student(EE, ['ENGL 2200'], [['AP English Literature/Comp', 5]]).ev, 'AP English Literature/Comp'), ['ENGL 2200G have']);
  // Physics 1 and Physics 2 both give PHYS 1010 + an elective: once
  assert.equal(student(EE, [], [['AP Physics 1', 3], ['AP Physics 2', 3]]).ev.credits, 4);
  // an elective the audit lists as a class ("ENGL 1900") isn't added again
  assert.deepEqual(how(student(EE, ['ENGL 1900'], [['AP Capstone Seminar', 4]]).ev, 'AP Capstone Seminar'), ['ENGL 1900 have']);
});
test('Calculus AB gives nothing next to Calculus BC 3 or higher, in either order', () => {
  for (const l of [[['AP Calculus AB/AB Subscore', 4], ['AP Calculus BC', 4]], [['AP Calculus BC', 4], ['AP Calculus AB/AB Subscore', 4]]]) {
    const { ev } = student(EE, [], l);
    assert.deepEqual(ev.add, ['MATH 1210', 'MATH 1220']);
    assert.equal(ev.credits, 8);
  }
  // AB 3 gives MATH 1060, a class BC doesn't give: still nothing
  for (const l of [[['AP Calculus AB/AB Subscore', 3], ['AP Calculus BC', 4]], [['AP Calculus BC', 4], ['AP Calculus AB/AB Subscore', 3]]]) {
    assert.deepEqual(student(EE, [], l).ev.add, ['MATH 1210', 'MATH 1220']);
  }
  assert.equal(student(EE, [], [['AP Calculus BC', 2], ['AP Calculus AB/AB Subscore', 4]]).ev.credits, 6);
});
test('AB next to BC 3, 4 or 5: every pair, both orders, nothing from AB', () => {
  for (const ab of [3, 4, 5]) for (const bc of [3, 4, 5]) for (const flip of [false, true]) {
    const l = [['AP Calculus AB/AB Subscore', ab], ['AP Calculus BC', bc]];
    const { ev } = student(EE, [], flip ? l.reverse() : l);
    const row = ev.rows.find((r) => /AB/.test(r.id));
    assert.equal(row.credits, 0, `AB ${ab} BC ${bc}`);
    assert.ok(row.gives.every((g) => ['none', 'ask'].includes(g.how)));
    assert.deepEqual(ev.add, student(EE, [], [['AP Calculus BC', bc]]).ev.add);
  }
});
// UVU's AP, CLEP and DSST pages: "(Does not fill Global Intercultural graduation requirement.)" The catalog shows G/I as a
// class the program requires (its code ends in G). The only one isn't filled by a score: box, plan, Classes, % stay open.
test('a score never fills a degree’s only Global/Intercultural class, in all 541 programs', () => {
  let n = 0, seen = 0;
  const gs = exams.flatMap((x) => x.rows.filter((r) => r.gives.some((g) => /G$/.test(g.code) && !g.ask)).map((r) => [x.id, r.low]));
  assert.ok(gs.length >= 15);
  for (const p of json('../data/programs/index.json').programs) {
    if (!(limOf(p)?.uvu)) continue;
    let pj; try { pj = prog(p.id); } catch { continue; }
    const m = buildModel(pj, { gened: ge });
    const G = m.units.filter((u) => (u.kind === 'course' && u.codes.some((c) => /\dG$/.test(c))) || (u.kind === 'choice' && u.options.length && u.options.every((o) => o.codes.some((c) => /\dG$/.test(c)))));
    if (!G.length) continue;
    n++;
    if (!gs.some(([id]) => exams.find((x) => x.id === id).rows.some((r) => r.gives.some((g) => G.some((u) => (u.codes || u.options.flatMap((o) => o.codes)).includes(g.code)))))) continue;
    seen++;
    // every G score at once, then each alone
    for (const l of [gs, ...gs.map((g) => [g])]) {
      const s = student(p.id, [], l);
      assert.ok(G.some((u) => !unitDone(s.model.units.find((x) => x.id === u.id), s.all)), `${p.id}: ${l.length > 1 ? 'all' : l[0]}`);
    }
  }
  assert.ok(n > 100 && seen > 0, `${n} ${seen}`);
  // plan, Classes and credits left say so too
  const s = student('anthropology-bs', [], [['DSST General Anthropology', 400], ['DSST Introduction to Geography', 400]]);
  const plan = makePlan(s.model, s.all, { start: { season: 'Spring', year: 2027 } });
  const left = s.model.units.filter((u) => u.kind === 'course' && u.codes.some((c) => /\dG$/.test(c)) && !unitDone(u, s.all));
  assert.ok(left.length);
  assert.ok(left.every((u) => plan.semesters.some((x) => x.items.some((i) => i.unitId === u.id))));
  const need = classGroups({ model: s.model, completed: s.all, actual: s.all, grades: {} }).find((g) => g.key === 'need').rows;
  assert.ok(need.some((r) => left.some((u) => u.codes.includes(r.code) || r.unit === u.id || r.unit?.id === u.id || r.key === u.id)));
});
test('an Ask line or row never takes credit from a clear one of the same exam', () => {
  // the unclear line's class is in the audit: the clear line still counts
  const data = { exams: [{ id: 'AP X', test: 'AP', exam: 'X', rows: [{ low: 3, high: 5, gives: [{ code: 'THEA 1230', credits: 3, ask: 'not in the catalog' }, { code: 'THEA 1900', credits: 3, elective: true }] }] },
    { id: 'AP Y', test: 'AP', exam: 'Y', rows: [{ low: 3, high: 5, gives: [{ code: 'HIST 1510', credits: 3, ask: 'a' }] }, { low: 3, high: 5, gives: [{ code: 'MATH 1210', credits: 4 }] }] }] };
  assert.equal(student(EE, ['THEA 1230'], [['AP X', 4]], { data }).ev.credits, 3);
  assert.equal(student(EE, [], [['AP Y', 4]], { data }).ev.credits, 4);
  assert.deepEqual(student(EE, [], [['AP Calculus AB/AB Subscore', 3]]).ev.add, student(EE, ['MATH 1050'], [['AP Calculus AB/AB Subscore', 3]]).ev.add);
});
test('same class from two exams, one removed; in progress in the audit; then an audit that has it', () => {
  const l = [['AP Calculus BC', 5], ['CLEP Calculus', 64]];
  const t = (s) => degreeTotals(s.model, s.all, []).credits;
  assert.equal(t(student(EE, [], l)), 8);
  assert.equal(t(student(EE, [], l.toReversed())), 8);
  assert.deepEqual(student(EE, [], [l[0]]).ev.add, ['MATH 1210', 'MATH 1220']);
  assert.deepEqual(student(EE, [], [l[1]]).ev.add, ['MATH 1210']);
  // in progress (the audit's list holds it) or finished: once, and still there when the score goes
  const ip = student(EE, ['MATH 1210'], l);
  assert.equal(t(ip), 8);
  assert.ok(ip.all.has('MATH 1210') && !ip.ev.codes.includes('MATH 1210'));
  assert.ok(student(EE, ['MATH 1210'], []).all.has('MATH 1210'));
  // a Gen Ed box by score, then the audit has that class in that box
  const a = student(CS, [], [['AP Psychology', 4]]), box = a.ev.rows[0].gives[0].box;
  const b = student(CS, [box, `${box}=PSY 1010`, 'PSY 1010'], [['AP Psychology', 4]]);
  assert.deepEqual([b.ev.credits, t(b)], [0, t(a)]);
  // ...or the audit has another class there
  const c = student(CS, [box, `${box}=SOC 1010G`, 'SOC 1010G'], [['AP Psychology', 4]]);
  assert.equal(c.ev.rows[0].gives[0].how, 'elective');
  assert.equal(t(c), t(student(CS, [box, `${box}=SOC 1010G`, 'SOC 1010G'], [])) + 3);
});
test('Gen Ed: the open box UVU’s table names, once, never a Global/Intercultural one', () => {
  const s = student(CS, [], [['AP Psychology', 4], ['AP Human Geography', 4]]);
  const r = s.ev.rows.map((x) => x.gives[0]);
  assert.equal(r[0].how, 'box');
  assert.match(r[0].label, /social|behavior/i);
  assert.equal(new Set(s.ev.add).size, s.ev.add.length);
  assert.ok(unitDone(s.model.units.find((u) => u.id === r[0].box), s.all));
  // the box is the credit: the class isn't elective credit too
  assert.ok(!outsideClasses(s.model, s.all).some((x) => x.code === 'PSY 1010'));
  const boxes = [{ id: 'ph:1', kind: 'placeholder', label: 'Social Science Global/Intercultural' }];
  const ev = evaluate({ entries: [{ id: 'AP Human Geography', s: 5 }], data: FIX, boxes });
  assert.equal(ev.rows[0].gives[0].how, 'elective');
  // a language class ("Language" is no Gen Ed area) is elective credit at the table's 4 credits
  const l = student(EE, [], [['CLEP French Language', 50]]);
  assert.equal(l.ev.rows[0].gives[0].how, 'elective');
  assert.equal(outsideClasses(l.model, l.all).find((x) => x.code === 'FREN 1010').credits, 4);
});
test('credit with no class is elective credit, with the table’s credits, and shows as that', () => {
  const s = student(EE, [], [['IB Business Management HL', 6]]);
  assert.deepEqual(outsideClasses(s.model, s.all).map((x) => x.credits), [6]);
  assert.equal(degreeTotals(s.model, s.all, []).credits, 6);
  assert.equal(degreeTotals(s.model, s.all, []).upper, 0);
  const rows = classGroups({ model: s.model, completed: s.all, actual: s.all, grades: {} }).find((g) => g.key === 'apce').rows;
  assert.deepEqual(rows.map((r) => [r.label, r.title, r.credits, r.grade]), [['Elective', 'IB Business Management HL', 6, 'TR']]);
  assert.equal(unitDone(s.model.byCode['ENGL 1010'], s.all), false);
  // it covers a program's free elective box
  const bx = { id: 'ph:1', kind: 'placeholder', label: 'Elective', credits: 6, free: 'any' }, m = { program: { courses: {} }, units: [bx] };
  bx._model = m;
  assert.ok(unitDone(bx, s.all));
});
test('"ask UVU" lines never count', () => {
  for (const x of exams) for (const r of x.rows) {
    const { ev } = student(EE, [], [[x.id, r.low]]);
    const asks = r.gives.filter((g) => g.ask).map((g) => g.code), ok = r.gives.filter((g) => !g.ask);
    assert.ok(ev.credits <= ok.reduce((a, g) => a + g.credits, 0), x.id);
    for (const c of asks) if (!ok.some((g) => g.code === c)) assert.ok(!ev.add.some((k) => k === c || k.endsWith(`=${c}`) || k.endsWith(`/${c}`)), `${x.id} ${c}`);
  }
});
test('over UVU’s prior-learning cap: the score that goes over counts for nothing', () => {
  const l = [['AP Spanish Literature & Culture', 5], ['AP French Language & Culture', 5], ['AP German Language & Culture', 5], ['AP Calculus BC', 5]];
  const { ev } = student(EE, [], l, { cap: 50 });
  assert.equal(ev.credits, 48);
  assert.ok(ev.rows[3].gives.every((g) => g.how === 'over'));
  assert.ok(!ev.add.includes('MATH 1210'));
  assert.equal(student(EE, [], l, { cap: 0 }).ev.credits, 0);
});

// ---------- saved data ----------
test('old saves are untouched: same view, same doc, same plan', () => {
  const old = { plan: { programs: [EE], catalogYear: null }, done: { [EE]: ['ENGL 1010', 'MATH 1210'] }, grades: { [EE]: { 'ENGL 1010': 'A' } }, settings: { max: 16, summers: false, start: null, grades: true } };
  const copy = JSON.stringify(old);
  assert.ok(!('credit' in toDoc(old, EE).settings));
  const s = student(EE, old.done[EE], normEntries(old.settings.credit).map((e) => [e.id, e.s]));
  assert.equal(s.all, s.real); // the very same list
  assert.equal(JSON.stringify(old), copy);
});
test('sync: only the scores are saved; a doc without them keeps the device’s; removing the last one clears it', () => {
  const list = [{ id: 'AP Biology', s: 3 }];
  const st = { plan: { programs: [EE] }, done: { [EE]: ['MATH 1210'] }, grades: {}, settings: { credit: list } };
  const doc = toDoc(st, EE);
  assert.deepEqual([doc.settings.credit, doc.taken], [list, ['MATH 1210']]);
  assert.deepEqual(Object.keys(doc).sort(), ['catalogYear', 'grades', 'program', 'programs', 'settings', 'taken']);
  assert.ok(Object.keys(toDoc({ ...st, settings: Object.fromEntries(['sched', 'lastTerm', 'tracks', 'hypo', 'src', 'when', 'semColors', 'name', 'labels', 'labelsHand', 'hgrade', 'agrade', 'moves', 'locks', 'credit'].map((k) => [k, 1])) }, EE).settings).length <= 20, 'firestore.rules allow 20');
  const other = { plan: {}, done: {}, grades: {}, settings: {} };
  applyDoc(other, doc, EE);
  assert.deepEqual(other.settings.credit, list);
  applyDoc(other, toDoc({ ...st, settings: { credit: dropEntry(list, 'AP Biology') } }, EE), EE);
  assert.deepEqual(normEntries(other.settings.credit), []);
  assert.deepEqual(mergeDocs(doc, { settings: { max: 12 }, program: EE, taken: [] }).settings.credit, list);
});
test('add, change, remove, undo', () => {
  const a = putEntry([], { id: 'AP Biology', s: 3 }), b = putEntry(a, { id: 'AP Psychology', s: 4 });
  assert.deepEqual(putEntry(b, { id: 'AP Biology', s: 5 }), [{ id: 'AP Psychology', s: 4 }, { id: 'AP Biology', s: 5 }]);
  assert.deepEqual(dropEntry(b, 'AP Psychology'), a);
  assert.deepEqual(normEntries([null, 3, { id: 1, s: 2 }, { id: 'x' }, { id: 'AP Biology', s: 3, junk: 1 }]), a);
  assert.deepEqual(normEntries('x'), []);
});
test('what a score gives never lands in the saved classes, and a box given a class by hand stays', () => {
  const s = student(CS, ['ENGL 1010'], [['AP Psychology', 5], ['AP Calculus BC', 5]]);
  assert.deepEqual([...without(s.all, s.real, s.ev)], ['ENGL 1010']);
  assert.deepEqual([...without(new Set([...s.all, 'ECE 1000']), s.real, s.ev)], ['ENGL 1010', 'ECE 1000']);
  const box = s.ev.rows[0].gives[0].box;
  const hand = new Set([...[...s.all].filter((k) => !k.startsWith(`${box}=`)), `${box}=SOC 1010G`]);
  assert.deepEqual([...without(hand, s.real, s.ev)].sort(), ['ENGL 1010', box, `${box}=SOC 1010G`].sort());
});
test('the registration line’s earned credits come from the audit’s classes alone', () => {
  // js/app.js regLine must not read realSet() / realGrades()
  const app = readFileSync(at('../js/app.js'), 'utf8');
  const fn = app.slice(app.indexOf('function regLine'), app.indexOf('function calEvents'));
  assert.ok(/actualSet\(\), grades = gradeMap\(\)/.test(fn) && !/realSet|realGrades|doneSet|viewGrades/.test(fn));
  assert.ok(typeof earnedCredits === 'function');
});
test('all 866 default plans are the same as before outside credit', () => {
  const h = createHash('sha256');
  let n = 0, diff = 0;
  for (const d of ['../data/programs', '../data/2025-2026/programs']) for (const f of readdirSync(at(d)).sort()) {
    if (f[0] === '_' || f === 'index.json') continue;
    const p = json(`${d}/${f}`);
    n++;
    const real = new Set(['ENGL 1010', 'MATH 1050']);
    const show = (pl) => JSON.stringify(pl, (k, v) => (k[0] === '_' || k === 'unit' ? undefined : v));
    const a = buildModel(p, {}), b = buildModel(p, {});
    b.hours = null;
    const ev = evaluate({ entries: normEntries(undefined), data: FIX, real });
    if (show(makePlan(a, real, { start: { season: 'Spring', year: 2027 } })) !== show(makePlan(b, over(real, ev), { start: { season: 'Spring', year: 2027 } }))) diff++;
    h.update(f);
  }
  assert.ok(n >= 866);
  assert.equal(diff, 0);
});

// ---------- UVU's limits ----------
test('limits by degree: UVU credits and the prior-learning cap', () => {
  const l = (degree, name = `X, ${degree}`) => limitsFor({ degree, name, level: 'undergraduate' });
  assert.deepEqual(l('B.S.'), { uvu: 30, last: 10, cap: 50 });
  assert.deepEqual(l('B.S'), { uvu: 30, last: 10, cap: 50 });
  assert.deepEqual(l('B.A.'), { uvu: 30, last: 10, cap: 50 });
  assert.deepEqual(l('B.F.A.'), { uvu: 30, cap: 50 });
  assert.deepEqual(l('B.A.S.'), { uvu: 21, cap: 50 });
  assert.deepEqual(l('B.A.P.'), { uvu: 21, cap: 50 });
  for (const d of ['A.A.', 'A.S.', 'A.A.S.', 'A.A.S', 'A.P.E.', 'A.S.N.', 'SAAS']) assert.deepEqual(l(d), { uvu: 15, cap: 30 }, d);
  assert.deepEqual(l('Certificate of Completion', 'Art, Certificate of Completion'), { quarter: true, cap: 10 });
  assert.deepEqual(l('Certificate of Proficiency', 'Art, Certificate of Proficiency'), { quarter: true, cap: 0 });
  assert.deepEqual(limitsFor({ degree: 'M.S.', name: 'X, M.S.', level: 'graduate' }), { grad: true, cap: 0 });
  for (const p of json('../data/programs/index.json').programs) if (p.level !== 'graduate' && !/minor/i.test(p.name)) assert.ok(limitsFor(p), p.name);
  const t = limitLines(l('B.S.'), { total: 122, away: 100, exams: 20 });
  assert.deepEqual(t.map((x) => [x.text, x.bad]), [['UVU credits: 30 needed, 10 in your last 45. This plan: 22', true], ['Prior learning (exams): 20 of 50 credits at most', false]]);
  assert.equal(limitLines(l('B.S.'), { total: 122, away: 92 })[0].bad, false);
  assert.equal(limitLines(l('A.S.'), { total: 60, away: 46, exams: 31 })[1].bad, true);
  assert.deepEqual(limitLines({ grad: true, cap: 0 }), []);
});
test('the score labels', () => {
  assert.deepEqual([scoreText({ low: 3, high: 3 }, 'AP'), scoreText({ low: 4, high: 5 }, 'AP'), scoreText({ low: 50, high: 58 }, 'CLEP'), scoreText({ low: 50, high: 80 }, 'CLEP')], ['3', '4–5', '50–58', '50+']);
});
