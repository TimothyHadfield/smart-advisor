// Three plan rules from the 2026-12-28 review of the live site (docs/class-order-plan.md, "Review fixes"):
// student teaching goes last, a grade too low for admission is planned again, and a pick list waits until one of
// its classes can be taken.
//   node --test tests/plan-gates.test.mjs
//   ORDER_JS=<folder with an older js/> node --test tests/plan-gates.test.mjs   (the code before the fix: must fail)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { loadAll, STARTS, ti } from './lib/order.mjs';

const old = process.env.ORDER_JS;
const from = (f) => import(old ? pathToFileURL(`${old}/${f}`).href : `../js/${f}`);
const app = await loadAll(old || undefined);
const { parseAudit } = await from('audit.js');
const { admissionGrades = () => ({}) } = await from('matric.js');
const { combinePrograms } = await from('programs.js');
const P = await from('planner.js');
const file = (id, yr = 'current') => app.programs.find((p) => p.key === `${yr}/${id}`);
const J = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const all = (plan) => plan.semesters.flatMap((s, i) => s.items.map((it) => ({ ...it, i, term: s.term })));
const at = (plan, code) => all(plan).find((it) => (it.codes || []).includes(code))?.i ?? -1;

// ---------- student teaching ----------
// Catalog, EDSC 4850: "Successful completion of all other professional coursework".
test('music education: student teaching in the last semester, after Pre-Student Teaching, from either start', () => {
  for (const start of STARTS) {
    const plan = app.plan(file('music-education-bs').model(), { start });
    const last = plan.semesters.length - 1;
    assert.equal(at(plan, 'EDSC 4850'), last, `student teaching, ${start.season} start`);
    assert.ok(at(plan, 'MUSC 4780') < last && at(plan, 'EDSC 3250G') < last, 'the professional classes before it');
    assert.equal(plan.warnings.length, 0);
  }
});
test('every secondary education degree: no program class after student teaching', () => {
  let n = 0;
  for (const f of app.programs) {
    if (!/-education(-[a-z]+)*-(bs|ba|bfa)$|physical-education-teacher/.test(f.key)) continue;
    for (const start of STARTS) {
      const plan = app.plan(f.model(), { start }), t = at(plan, 'EDSC 4850');
      if (t < 0) continue;
      n++;
      const after = all(plan).filter((it) => it.i > t && it.codes?.length && !it.codes.some((c) => /^EDSC 4(25|99|85)/.test(c)));
      assert.deepEqual(after.map((x) => x.label), [], `${f.key} (${start.season})`);
    }
  }
  assert.ok(n >= 20, `${n} plans checked`);
});

// ---------- a grade too low for admission ----------
// The made-up student of the application tests: PHYS 2220 at C-; UVU's Electrical Engineering page asks for C or
// better in each class before matriculation.
const AUDIT = readFileSync(new URL('./fixtures/apply-audit.txt', import.meta.url), 'utf8');
function student() {
  const p = parseAudit(AUDIT), done = new Set(), grades = {};
  for (const r of p.taken) { done.add(r.code); grades[r.code] = r.grade; }
  for (const r of p.inProgress) { done.add(r.code); grades[r.code] = 'IP'; }
  return { done, grades };
}
const START = { season: 'Spring', year: 2027 };
test('Electrical Engineering with PHYS 2220 at C-: the class is planned again, and applying waits for it', () => {
  const { done, grades } = student();
  for (const yr of ['current', '2025-2026']) {
    const m = file('electrical-engineering-bs', yr).model();
    const plan = P.makePlan(m, done, { start: START, grades });
    const row = all(plan).find((it) => it.codes?.includes('PHYS 2220'));
    assert.ok(row, `${yr}: PHYS 2220 has a row`);
    assert.ok(plan.admission.at > row.i, `${yr}: apply (${plan.admission.at}) after the retake (${row.i})`);
    // C is enough, and a student already in the program isn't asked for it again
    assert.equal(at(P.makePlan(m, done, { start: START, grades: { ...grades, 'PHYS 2220': 'C' } }), 'PHYS 2220'), -1);
    assert.equal(at(P.makePlan(m, done, { start: START, grades, admitted: true }), 'PHYS 2220'), -1);
  }
});
test('the same with a minor added', () => {
  const { done, grades } = student();
  const part = (id) => ({ id, program: J(`programs/${id}.json`) });
  const m = P.buildModel(combinePrograms([part('electrical-engineering-bs'), part('environmental-science-management-minor')]));
  assert.ok(at(P.makePlan(m, done, { start: START, grades }), 'PHYS 2220') >= 0);
});
test('the admission grade is read class by class', () => {
  const g = (id) => admissionGrades(file(id).model().program.admissionInfo);
  assert.equal(g('electrical-engineering-bs')['PHYS 2220'], 'C');
  // Computer Science asks for C+ in its CS classes and only C in the math
  const cs = g('computer-science-bs');
  assert.equal(cs['CS 1410'], 'C+');
  assert.equal(cs['MATH 1210'], 'C');
  const m = file('computer-science-bs').model();
  const plan = P.makePlan(m, new Set(['MATH 1210', 'CS 1400']), { start: START, grades: { 'MATH 1210': 'C', 'CS 1400': 'C' } });
  assert.equal(at(plan, 'MATH 1210'), -1, 'MATH 1210 at C stands');
  assert.ok(at(plan, 'CS 1400') >= 0, 'CS 1400 at C is taken again');
});

// ---------- Ballet ----------
// DANC 4250R's corequisites are "( 4270R or 3270R ) and ( 3210R or 4210R or ... )": one of each, not all seven
// (each third-year class waited for the other: 12 semesters and a warning). UVU's map: 8 semesters.
test('Dance Ballet BFA: no class without its prerequisites, 8 semesters from Fall as in UVU’s map', () => {
  for (const yr of ['current', '2025-2026']) for (const start of STARTS) {
    const m = file('dance-ballet-emphasis-bfa', yr).model(), plan = app.plan(m, { start });
    assert.deepEqual(plan.warnings, [], `${yr} ${start.season}`);
    assert.deepEqual(plan.apart, []);
    assert.ok(plan.semesters.length <= 9, `${yr} ${start.season}: ${plan.semesters.length}`);
    if (yr === 'current' && start.season === 'Fall') assert.equal(plan.semesters.length, 8);
  }
});
test('corequisite sentences: "one of each", "A or B", "( A and B ) or C", "A, B"', () => {
  const c = (coreqText, coreqs) => P.coreqsOf(['X 1000'], ['X 1000'], { 'X 1000': { coreqText, coreqs } });
  assert.deepEqual(c('( A 1000 or B 1000 ) and ( C 1000 or D 1000 )', ['A 1000', 'B 1000', 'C 1000', 'D 1000']), { all: [], any: { and: [{ or: ['A 1000', 'B 1000'] }, { or: ['C 1000', 'D 1000'] }] } });
  assert.deepEqual(c('A 1000 or B 1000', ['A 1000', 'B 1000']), { all: [], any: { or: ['A 1000', 'B 1000'] } });
  assert.deepEqual(c('( A 1000 and B 1000 ) or C 1000', ['A 1000', 'B 1000', 'C 1000']), { all: [], any: { or: [{ and: ['A 1000', 'B 1000'] }, 'C 1000'] } });
  assert.deepEqual(c('A 1000 , B 1000', ['A 1000', 'B 1000']), { all: ['A 1000', 'B 1000'], any: null });
  // a sentence that names something else: all of them, as before
  assert.deepEqual(c('A 1000 or Z 1000', ['A 1000', 'B 1000']), { all: ['A 1000', 'B 1000'], any: null });
});

// ---------- pick lists ----------
test('a pick list waits for the admission or Advanced Standing that all its classes need', () => {
  for (const start of STARTS) {
    const plan = app.plan(file('technology-management-bs').model(), { start });
    const lists = all(plan).filter((it) => it.label.startsWith('Discipline Elective Requirement'));
    assert.equal(lists.length, 4);
    for (const it of lists) assert.ok(it.i >= plan.standing.at, `${it.label} in ${it.term}`);
  }
});
test('a pick list waits for the class every option needs: Electrical Engineering Minor', () => {
  for (const start of STARTS) {
    const plan = app.plan(file('electrical-engineering-minor').model(), { start });
    const lists = all(plan).filter((it) => it.kind === 'choice');
    assert.equal(lists.length, 3);
    for (const it of lists) assert.ok(it.i > at(plan, 'ECE 2700'), `${it.term}: after ECE 2700`);
    assert.ok(ti(plan.graduation) > 0);
  }
});
