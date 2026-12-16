// The default plan never shows an impossible class order (docs/class-order-plan.md).
//   node --test tests/class-order.test.mjs
//   ORDER_JS=<folder with an older js/> node --test tests/class-order.test.mjs   (the code before the fix: must fail)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadAll, checkOrder, planFacts, CLEAR, ti } from './lib/order.mjs';

const app = await loadAll(process.env.ORDER_JS || undefined);
const plans = new Map();
const planOf = (f) => { if (!plans.has(f.key)) { const model = f.model(); plans.set(f.key, { model, plan: app.plan(model) }); } return plans.get(f.key); };

// Known and listed: the prerequisite sits only in a Gen Ed line of the program ("Humanities Distribution ...
// ASL 2020G recommended"), which the plan keeps as one unnamed row. (ASL Secondary Education BA, both years.)
const KNOWN = { 'current/asl-secondary-education-ba': 4, '2025-2026/asl-secondary-education-ba': 4 };

test('every default plan: no class before what it needs, no corequisite later (clear kinds)', () => {
  const bad = {};
  for (const f of app.programs) {
    const { model, plan } = planOf(f);
    const n = checkOrder(model, plan, app.ctx(f.key)).filter((v) => CLEAR.includes(v.kind)).length;
    if (n) bad[f.key] = n;
  }
  assert.deepEqual(bad, KNOWN);
});

test('every default plan: no semester over the credit limit', () => {
  const over = app.programs.filter((f) => planFacts(planOf(f).plan).overCap.length).map((f) => f.key);
  assert.deepEqual(over, []);
});

// Hand-checked against the UVU catalog (links in the plan file): [program, the class needed first, the class after]
const ORDER = [
  ['art-design-aas-graphic-design-emphasis', 'ART 1400', 'ART 1410'],
  ['art-design-aas-graphic-design-emphasis', 'ART 1400', 'ART 1420'],
  ['art-design-aas-graphic-design-emphasis', 'ART 1410', 'ART 2400'],
  ['art-design-aas-graphic-design-emphasis', 'ART 1420', 'ART 2400'],
  ['computer-science-bs', 'CS 1400', 'CS 1410'],
  ['computer-science-bs', 'CS 1410', 'CS 2420'],
  ['computer-science-bs', 'CS 1410', 'CS 2370'],
  ['computer-science-bs', 'CS 1400', 'CS 2810'],
  ['accounting-minor', 'ACC 2110', 'ACC 2120'],
  ['accounting-undergraduate-certificate', 'ACC 2110', 'ACC 2120'],
];
const semOf = (plan, code) => plan.semesters.find((s) => s.items.some((it) => it.code === code || it.label === code || (it.codeList || []).includes(code)))?.term;
for (const [id, first, then] of ORDER) {
  test(`${id}: ${first} is named, in a semester before ${then}`, () => {
    const f = app.programs.find((p) => p.key === `current/${id}`);
    assert.ok(f, 'program file');
    const { plan } = planOf(f);
    const a = semOf(plan, first), b = semOf(plan, then);
    assert.ok(a, `${first} has a row of its own`);
    assert.ok(b, `${then} has a row of its own`);
    assert.ok(ti(a) < ti(b), `${first} in ${a}, ${then} in ${b}`);
  });
}
