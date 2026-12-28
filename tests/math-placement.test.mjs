// Math placement (Tim, 2026-12-27: "should it assume students start in their program's first math class?" yes).
// The rule is written at firstMath in js/planner.js and in docs/class-order-plan.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as P from '../js/planner.js';
import { closeMinors } from '../js/minors.js';
import { combinePrograms } from '../js/programs.js';
import { normIntro } from '../js/start.js';
import { toDoc, applyDoc, SETTINGS } from '../js/sync.js';
import { loadAll } from './lib/order.mjs';

const app = await loadAll();
const J = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const file = (id, yr = 'current') => app.programs.find((p) => p.key === `${yr}/${id}`);
const mathBoxes = (m) => m.units.filter((u) => u.outside && /^(MAT|MATH|STAT) /.test(u.code)).map((u) => u.code);
const semOf = (plan, code) => plan.semesters.findIndex((s) => s.items.some((x) => x.codes?.includes(code)));

test('programs whose first math is Calculus I start it in the first semester, as UVU’s maps do', () => {
  for (const [id, was, now] of [['electrical-engineering-bs', 9, 8], ['computer-engineering-bs', 9, 8], ['software-engineering-bs', 9, 8], ['mechatronics-engineering-technology-mechatronics-aas', 5, 4]]) {
    const m = file(id).model(), plan = app.plan(m);
    assert.deepEqual(mathBoxes(m), [], id);
    assert.equal(semOf(plan, m.mathStart.into), 0, `${id}: ${m.mathStart.into} first`);
    assert.equal(plan.semesters.length, now, id);
    assert.equal(app.plan(file(id).model(false)).semesters.length, was, `${id} with the earlier math`);
  }
});

test('never waived: math the program requires, math not beneath its first math, and programs without a math class', () => {
  // Biology requires MATH 1050: only the MAT 1010 beneath it goes
  const bio = file('biology-bs').model();
  assert.equal(bio.mathStart.into, 'MATH 1050');
  assert.ok(semOf(app.plan(bio), 'MATH 1050') >= 0);
  assert.deepEqual(mathBoxes(bio), []);
  // MATH 1080 covers MATH 1050: PHYS 2010 ("MATH 1050 or higher") waits for the required MATH 1080, no extra box
  const fi = file('forensic-science-forensic-investigation-emphasis-bs').model();
  assert.deepEqual(mathBoxes(fi), []);
  assert.ok(semOf(app.plan(fi), 'MATH 1080') >= 0 && semOf(app.plan(fi), 'MATH 1080') < semOf(app.plan(fi), 'PHYS 2010'));
  // no required math class: nothing is assumed
  for (const [id, box] of [['accounting-minor', 'MATH 1050'], ['mechatronics-engineering-technology-automation-electrical-tech-aas', 'MAT 1010'], ['electrical-engineering-minor', 'MATH 1060']]) {
    const m = file(id).model();
    assert.equal(m.mathStart, null, id);
    assert.ok(mathBoxes(m).includes(box), id);
  }
});

test('all program files: only math boxes beneath the first math class disappear, everything else is the same', () => {
  let files = 0;
  for (const f of app.programs) {
    const on = f.model(), off = f.model(false), ms = on.mathStart;
    const gone = off.units.filter((u) => !on.units.some((x) => x.id === u.id && x.kind === u.kind));
    assert.deepEqual(on.units.map((u) => u.id), off.units.filter((u) => !gone.includes(u)).map((u) => u.id), f.key);
    assert.deepEqual(gone.map((u) => u.id), off.units.filter((u) => u.placement).map((u) => u.id), f.key);
    assert.equal(!!ms?.skips, gone.length > 0, f.key);
    if (!gone.length) continue;
    files++;
    const need = P.codesOf(on.program.courses[ms.into].prereqs);
    for (const u of gone) {
      assert.ok(u.outside && u.shown.every((c) => /^(MAT|MATH|STAT) /.test(c)), `${f.key} ${u.id}`);
      assert.ok(u.shown.some((c) => ms.under.includes(c)), `${f.key} ${u.id}`);
    }
    assert.ok(need.length, f.key);
    assert.match(on.program.courses[ms.into].prereqText, /placement|test score|ACT/i, f.key);
    // the first math class itself is still a row of the program
    assert.ok(on.byCode[ms.into] && !on.byCode[ms.into].outside, f.key);
  }
  assert.ok(files > 100, `${files} files`);
});

test('a student in a lower math class, or who says so, gets the earlier math', () => {
  const ms = file('electrical-engineering-bs').model().mathStart;
  assert.equal(ms.into, 'MATH 1210');
  const need = (taken, saved) => P.needsEarlierMath(ms, taken, saved);
  assert.equal(need([]), false);
  assert.equal(need(['ENGL 1010', 'STAT 1040', 'MATH 1210', 'MATH 1220']), false);
  for (const c of ['MATH 1050', 'MATH 1060', 'MATH 1080', 'MAT 1010', 'MAT 0980', 'MAT 0950', 'MAT 1030']) assert.equal(need([c]), true, c);
  // their own answer wins both ways, and speaks only for that class (or a harder one)
  assert.equal(need([], { code: 'MATH 1210', start: false }), true);
  assert.equal(need(['MAT 1010'], { code: 'MATH 1210', start: true }), false);
  assert.equal(need(['MAT 1010'], { code: 'MATH 1050', start: true }), true);
  assert.equal(need([], { code: 'MATH 1050', start: false }), true);
  const bio = file('biology-bs').model().mathStart;
  assert.equal(P.needsEarlierMath(bio, [], { code: 'MATH 1210', start: false }), false);
  // a higher class is no sign of a lower start (STAT 2040 first, MATH 1210 taken)
  const erm = file('enterprise-risk-management-and-insurance-undergraduate-certificate').model().mathStart;
  assert.equal(erm.into, 'STAT 2040');
  assert.equal(P.needsEarlierMath(erm, ['MATH 1210']), false);
  assert.equal(P.needsEarlierMath(null, ['MATH 1050']), false);
});

test('with a minor added, the major’s first math decides', () => {
  const part = (id) => ({ id, name: J(`programs/${id}.json`).name, program: J(`programs/${id}.json`) });
  const both = (a, b, mathPlacement = true) => P.buildModel(combinePrograms([part(a), part(b)]), { extraCourses: J('prereq-courses.json'), gened: J('gened.json'), seasons: J('seasons.json'), mathPlacement });
  // ACC 3010 needs MATH 1050: an Electrical student who starts in Calculus I has it covered
  const ee = both('electrical-engineering-bs', 'accounting-minor');
  assert.equal(ee.mathStart.into, 'MATH 1210');
  assert.deepEqual(mathBoxes(ee), []);
  assert.ok(mathBoxes(both('electrical-engineering-bs', 'accounting-minor', false)).length);
  // a major whose first math is lower keeps its own first math, whatever the minor needs
  assert.equal(both('biology-bs', 'mathematics-minor').mathStart.into, 'MATH 1050');
});

test('Close to a minor: math the placement covers is no extra class', () => {
  const minors = J('minors.json').minors, acc = minors.filter((m) => m.id === 'accounting-minor');
  const all = (placed) => closeMinors(acc, new Set(), { limit: 99, placed })[0];
  const plain = all(undefined), covered = all((u) => u.codes.includes('MATH 1050'));
  assert.ok(plain.need.some((n) => n.kind === 'first' && n.codes.includes('MATH 1050')));
  assert.ok(!covered.need.some((n) => n.kind === 'first' && n.codes.includes('MATH 1050')));
  assert.equal(covered.classes, plain.classes - 1);
  // the data says which boxes a minor's own first math would cover
  assert.equal(minors.find((m) => m.id === 'mathematics-minor').units.find((u) => u.outside).placement, 'MATH 1210');
});

test('the answer is saved inside settings.intro and syncs (no new settings key)', () => {
  const math = { code: 'MATH 1210', start: false };
  assert.deepEqual(normIntro({ who: 'new', math }).math, math);
  for (const bad of [{ code: 'MATH 1210' }, { code: 1, start: true }, 'MATH 1210', null]) assert.equal('math' in normIntro({ math: bad }), false);
  assert.equal(SETTINGS.length, 20);
  const state = { done: {}, grades: {}, settings: { intro: normIntro({ math }) }, plan: { programs: ['electrical-engineering-bs'] } };
  const back = applyDoc({ settings: {} }, JSON.parse(JSON.stringify(toDoc(state, 'electrical-engineering-bs'))), 'electrical-engineering-bs');
  assert.deepEqual(normIntro(back.settings.intro).math, math);
});
