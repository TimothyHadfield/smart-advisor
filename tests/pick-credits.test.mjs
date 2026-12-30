// A class chosen for a plan row counts its own credits, in the plan as on the Schedule, and the credit limit holds.
// (Re-test, 2026-12-30: HIST 2700 + 2710 for American Institutions was 3 in the plan and 6 on the Schedule; Culinary
// Arts' internship 6 in the plan and 1 on the Schedule.) The screens: tests/picks.e2e.mjs.
//   node --test tests/pick-credits.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { buildModel, makePlan } from '../js/planner.js';
import { genEdList, plannedPicks, planWithPicks, pickCredits, classCredits } from '../js/gened.js';
import { groupList } from '../js/groups.js';
import { rowOptions } from '../js/picknames.js';

const json = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const gened = json('gened.json'), extraCourses = json('prereq-courses.json'), seasons = json('seasons.json');
const model = (id) => buildModel(json(`programs/${id}.json`), { gened, extraCourses, seasons });
const START = { season: 'Fall', year: 2027 };
const rowsOf = (plan) => plan.semesters.flatMap((s) => s.items);
// (a row's list, as the app's rowList has it)
const listFor = (m, plan) => (it) => {
  const u = m.units.find((x) => x.id === it.unitId);
  if (!u || it.kind === 'course' || it.kind === 'option') return null;
  const l = genEdList(u, gened, { courses: m.program.courses }) || groupList(u, m.program.courses);
  if (!l) return null;
  const opts = u.kind === 'choice' ? rowOptions(u, it.id, plan?.tracks?.find((x) => x.groupId === u.id)?.track ?? null, m.program.courses, it) : null;
  if (!opts && u.tracks?.length > 1) return null;
  const ok = opts && new Set(opts.map((o) => o.codes.join(' + ')));
  return l.groups.flatMap((g) => g.courses).filter((c) => !ok || ok.has(c.code));
};
const withPicks = (m, saved, o = {}) => planWithPicks((sizes) => makePlan(m, new Set(), { start: START, ...o, sizes }), (p) => plannedPicks(p, saved, listFor(m, p)), m.program.courses);
const base = (m, o = {}) => makePlan(m, new Set(), { start: START, ...o });
const sound = (plan, cap, id) => {
  for (const s of plan.semesters) {
    assert.ok(Math.abs(s.credits - s.items.reduce((a, x) => a + x.credits, 0)) < 0.01, `${id} ${s.term}: ${s.credits} is not the sum of its rows`);
    assert.ok(s.credits <= cap, `${id} ${s.term}: ${s.credits} credits`);
  }
};

test('Accounting: HIST 2700 + 2710 are 6 credits in the plan, and no semester goes over the limit', () => {
  const m = model('accounting-bs');
  for (const max of [12, 16]) {
    const was = base(m, { maxCredits: max }), ai = rowsOf(was).find((it) => /american institution/i.test(it.label));
    assert.equal(ai.credits, 3);
    const { plan, got } = withPicks(m, { [ai.id]: 'HIST 2700 + HIST 2710' }, { maxCredits: max });
    const row = rowsOf(plan).find((it) => it.id === ai.id);
    assert.equal(got.get(ai.id).credits, 6);
    assert.equal(row.credits, 6);
    assert.equal(plan.creditsLeft, was.creditsLeft + 3);
    sound(plan, max, `accounting-bs at ${max}`);
  }
  // one class of three credits: the plan stays exactly as it was
  const was = base(m), ai = rowsOf(was).find((it) => /american institution/i.test(it.label));
  assert.deepEqual(withPicks(m, { [ai.id]: 'POLS 1100' }).plan.semesters.map((s) => s.items.map((x) => [x.id, x.credits])), was.semesters.map((s) => s.items.map((x) => [x.id, x.credits])));
});

test('a list that asks for credits still asks for the same number: its open rows take what is left', () => {
  const m = model('advanced-technology-and-national-security-undergraduate-certificate'), was = base(m);
  const list = m.units.find((u) => u.pick?.credits === 6 && u.options.some((o) => o.codes[0] === 'AERO 1100')), rows = rowsOf(was).filter((it) => it.unitId === list.id);
  assert.deepEqual(rows.map((r) => r.credits), [3, 3]);
  const of = (saved) => rowsOf(withPicks(m, saved).plan).filter((it) => it.unitId === list.id).map((it) => it.credits).sort();
  assert.deepEqual(of({ [rows[0].id]: 'AERO 1100' }), [1, 2, 3], 'one credit chosen: five to go');
  assert.deepEqual(of({ [rows[0].id]: 'AERO 1100', [rows[1].id]: 'AERO 1110' }), [1, 1, 4]);
  // the row that was added takes a class too
  const extra = rowsOf(withPicks(m, { [rows[0].id]: 'AERO 1100', [rows[1].id]: 'AERO 1110' }).plan).find((it) => it.unitId === list.id && it.credits === 4);
  assert.deepEqual(of({ [rows[0].id]: 'AERO 1100', [rows[1].id]: 'AERO 1110', [extra.id]: 'AERO 2100' }), [1, 1, 1, 3]);
});

test('a class with a range of credits counts for the row\'s, on the Schedule as in the plan', () => {
  const m = model('culinary-arts-aas'), it = rowsOf(base(m)).find((x) => x.code === 'CA 2820R');
  assert.equal(it.credits, 6);
  assert.equal(m.program.courses['CA 2820R'].credits, 1);
  assert.equal(classCredits(it, 'CA 2820R'), 6);
  assert.equal(classCredits({ credits: 6, pick: { codes: ['HIST 2700', 'HIST 2710'] } }, 'HIST 2700'), null, 'two classes: each has its own');
  assert.equal(classCredits({ credits: 4, pick: { codes: ['MATH 1050'] } }, 'MATH 1050'), 4);
  assert.equal(pickCredits({ codes: ['X 1'], credits: 1 }, 3, { 'X 1': { credits: 1, creditsMax: 6 } }), 3);
  assert.equal(pickCredits({ codes: ['X 1'], credits: 1 }, 3, { 'X 1': { credits: 1, creditsMax: 2 } }), 2);
  assert.equal(pickCredits({ codes: ['X 1'], credits: 4 }, 3, {}), 4);
});

// (one program in six; ALL=1 for every one, two minutes)
test('the largest and the smallest class of each list, over the current programs', () => {
  let changed = 0, n = 0;
  const every = process.env.ALL ? 1 : 6;
  for (const [k, f] of readdirSync(new URL('../data/programs/', import.meta.url)).filter((x) => !/^(_|index)/.test(x)).entries()) {
    if (k % every) continue;
    n++;
    const id = f.replace('.json', ''), m = model(id), was = base(m);
    for (const way of [1, -1]) {
      const saved = {}, used = new Set();
      for (const it of rowsOf(was)) {
        const c = (listFor(m, was)(it) || []).filter((x) => x.credits != null && !used.has(`${it.unitId}=${x.code}`)).sort((a, b) => way * (b.credits - a.credits))[0];
        if (c) { saved[it.id] = c.code; used.add(`${it.unitId}=${c.code}`); }
      }
      const { plan, got } = withPicks(m, saved);
      sound(plan, 16, id);
      for (const it of rowsOf(plan)) if (got.has(it.id)) assert.equal(it.credits, pickCredits(got.get(it.id), it.credits, m.program.courses), `${id} ${it.label}: ${got.get(it.id).code}`);
      assert.ok(plan.warnings.every((w) => was.warnings.includes(w)), `${id}: ${plan.warnings.join('; ')}`);
      // nothing a list asks for goes missing
      for (const u of m.units) if (u.kind === 'choice' && u.pick?.credits != null) {
        const n = (p) => rowsOf(p).filter((it) => it.unitId === u.id).reduce((a, x) => a + x.credits, 0);
        assert.ok(n(plan) >= n(was), `${id} ${u.label}: ${n(plan)} of ${n(was)} credits`);
      }
      if (plan.creditsLeft !== was.creditsLeft) changed++;
    }
  }
  assert.ok(changed > n / 2, `${changed} of ${n * 2}`);
});
