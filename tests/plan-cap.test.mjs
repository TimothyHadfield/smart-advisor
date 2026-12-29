// Credits a semester, the student's choice: 6 to 18, 16 unless changed (js/plancap.js).
//   node --test tests/plan-cap.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadAll } from './lib/order.mjs';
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
const MUST = /^(order-class|order-box|coreq-later|list-order|list-gated|not-last)$/;
for (const start of [FALL, SPRING]) for (const cap of [12, 13, 14, 15, 17, 18]) {
  test(`${cap} credits, ${start.season} start, every program: under the limit, all classes placed, in order`, () => {
    const over = [], out = [], lost = [];
    app.programs.forEach((f, i) => {
      // each program with a third of the numbers (every program and every number, a third of the pairs)
      if ((i + cap) % 3) return;
      const m = f.model(), plan = app.plan(m, { start, maxCredits: cap }), usual = app.plan(m, { start });
      const n = (p) => p.semesters.reduce((a, s) => a + s.items.reduce((b, x) => b + (x.credits || 0), 0), 0);
      if (Math.abs(n(plan) - n(usual)) > 0.01) lost.push(`${f.key}: ${n(plan)} credits, ${n(usual)} at 16`);
      for (const s of plan.semesters) {
        // one item, a take-together set or a program block may be bigger than a small limit by itself
        const whole = s.items.length === 1 || s.items.some((x) => x.over || x.gate || x.cohort);
        if (s.credits > cap && !whole && !plan.warnings.length) over.push(`${f.key} ${s.term}: ${s.credits}`);
      }
      const bad = app.findings(m, plan).filter((x) => MUST.test(x.kind));
      if (bad.length) out.push(`${f.key}: ${bad[0].kind} ${bad[0].text ?? ''}`);
    });
    assert.deepEqual(lost, [], 'a class went missing');
    assert.deepEqual(out, [], 'out of order');
    assert.deepEqual(over, [], 'over the limit');
  });
}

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
