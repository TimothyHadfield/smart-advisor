// Credits a semester, the student's choice: 6 to 18, 16 unless changed (js/plancap.js).
//   node --test tests/plan-cap.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadAll, checkOrder, planFacts, CLEAR } from './lib/order.mjs';
import { CAP, capOf, capChoices } from '../js/plancap.js';
import { sourceLink, UVU_LOAD, CATALOG } from '../js/sources.js';

const app = await loadAll();
const { P } = app;
const FALL = { season: 'Fall', year: 2027 }, SPRING = { season: 'Spring', year: 2027 };

test('the choices: 6 to 18, 17 at most for a graduate program; an older saved 19 to 21 still counts', () => {
  assert.deepEqual([CAP.least, CAP.usual, CAP.most], [6, 16, 18]);
  assert.deepEqual([capChoices(16)[0], capChoices(16).at(-1)], [6, 18]);
  assert.equal(capChoices(16, true).at(-1), 17);
  assert.equal(capOf(18, true), 17);
  assert.equal(capOf(20), 20);
  assert.deepEqual(capChoices(20).slice(-2), [18, 20], 'the saved number stays on the list');
  assert.equal(capChoices(18).at(-1), 18);
  for (const bad of [undefined, null, 0, 5, 22, 99, 'abc', 12.5, NaN]) assert.equal(capOf(bad), 16, String(bad));
});

test('UVU\'s own limit is linked, not typed', () => {
  assert.deepEqual(UVU_LOAD, { undergraduate: 20, graduate: 17 });
  const u = sourceLink('load'), g = sourceLink('load', { graduate: true });
  assert.ok(u.url.startsWith(CATALOG) && u.date && /20 credits/.test(u.label) && /17 credits/.test(g.label));
});

test('one saved number: no new account field, and the page has one control, beside the plan', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8'), js = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.ok(!html.includes('setMax'), 'not in the gear any more');
  assert.equal(js.match(/id="setMax"/g).length, 1);
});

// 12 to 18 over every program: nothing over the limit, every class placed, no prerequisite broken
const BIG = /^(?:culinary-arts-aas|physical-education-teacher-bs)$/;
const idsOf = (p) => p.semesters.flatMap((s) => s.items.map((x) => x.id)).sort().join(' ');
for (const start of [FALL, SPRING]) for (const cap of [12, 13, 14, 15, 17, 18]) {
  test(`${cap} credits, ${start.season} start, every program: under the limit, all classes placed, in order`, () => {
    const over = [], out = [], lost = [], warned = [];
    app.programs.forEach((f, i) => {
      // each program with one of the six numbers (CAP_ALL=1: with every one, about 25 minutes); at 12, the smallest
      // full-time load, also the ones whose classes taken together are over the limit by themselves
      if (!process.env.CAP_ALL && (i + cap - (cap > 16)) % 6 && !(cap === 12 && BIG.test(f.id))) return;
      const m = f.model(), plan = app.plan(m, { start, maxCredits: cap }), usual = app.plan(m, { start });
      if (idsOf(plan) !== idsOf(usual)) lost.push(f.key);
      const bad = checkOrder(m, plan, app.ctx(f.key)).filter((x) => CLEAR.includes(x.kind));
      if (bad.length) out.push(`${f.key}: ${bad[0].kind} ${bad[0].detail}`);
      // (classes that must be taken together and are more than the limit: a semester of their own, and the plan says so)
      const sets = plan.warnings.filter((w) => /taken together/.test(w));
      const big = planFacts(plan, cap, m).overCap;
      if (big.length > sets.length) over.push(`${f.key}: ${big.join(', ')}`);
      warned.push(...plan.warnings.filter((w) => !sets.includes(w) && !usual.warnings.includes(w)).map((w) => `${f.key}: ${w}`));
    });
    assert.deepEqual({ lost, out, over, warned }, { lost: [], out: [], over: [], warned: [] });
  });
}

test('a locked semester keeps its classes when the limit is lowered; the rest is planned to the new limit', () => {
  for (const id of ['electrical-engineering-bs', 'nursing-bs', 'accounting-bs', 'digital-audio-bs']) {
    const f = app.programs.find((x) => x.id === id && x.yr === 'current');
    const first = app.plan(f.model(), { start: FALL }).semesters[0], ids = first.items.map((x) => x.id);
    const now = app.plan(f.model(), { start: FALL, maxCredits: 9, locks: { [first.term]: ids } });
    assert.ok(first.credits > 9, id);
    assert.deepEqual(now.semesters[0].items.map((x) => x.id).sort(), [...ids].sort(), id);
    assert.deepEqual(now.unmet, [], id);
  }
});

test('with a lowered limit, locking any semester as it is changes nothing (a program that runs in blocks too)', () => {
  for (const id of ['dental-hygiene-aas', 'nursing-bs', 'electrical-engineering-bs']) {
    const f = app.programs.find((x) => x.id === id && x.yr === 'current');
    const see = (p) => p.semesters.map((s) => `${s.term}: ${s.items.map((x) => x.id).sort().join(', ')}`);
    const plan = app.plan(f.model(), { start: FALL, maxCredits: 12 });
    for (const s of plan.semesters) assert.deepEqual(see(app.plan(f.model(), { start: FALL, maxCredits: 12, locks: { [s.term]: s.items.map((x) => x.id) } })), see(plan), `${id}, ${s.term}`);
  }
});

test('more credits a semester never makes a plan longer; fewer never makes it shorter (the bachelor\'s students know)', () => {
  const odd = [];
  for (const id of ['electrical-engineering-bs', 'mechanical-engineering-bs', 'civil-engineering-bs', 'computer-science-bs', 'accounting-bs', 'nursing-bs', 'psychology-bs', 'biology-bs', 'business-management-bs', 'digital-audio-bs']) {
    const f = app.programs.find((x) => x.id === id && x.yr === 'current');
    if (!f) continue;
    const n = [12, 14, 16, 18].map((maxCredits) => app.plan(f.model(), { start: FALL, maxCredits }).semesters.length);
    if (n.some((x, i) => i && x > n[i - 1])) odd.push(`${id}: ${n.join(' / ')}`);
  }
  assert.deepEqual(odd, []);
});
