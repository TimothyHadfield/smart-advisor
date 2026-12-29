// The default plan never shows an impossible class order (docs/class-order-plan.md).
//   node --test tests/class-order.test.mjs
//   ORDER_JS=<folder with an older js/> node --test tests/class-order.test.mjs   (the code before the fix: must fail)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadAll, checkOrder, planFacts, CLEAR, STARTS, ti } from './lib/order.mjs';

const app = await loadAll(process.env.ORDER_JS || undefined);
const plans = new Map();
const planOf = (f) => { if (!plans.has(f.key)) { const model = f.model(); plans.set(f.key, { model, plan: app.plan(model) }); } return plans.get(f.key); };

// None left. (Until 12-15 ASL Secondary Education BA, both years, had 4 each: ASL 2020G sits only in a Gen Ed
// line, "Humanities Distribution ... ASL 2020G recommended"; that box is now planned first and names it.)
const KNOWN = {};

// Both starts: until 12-28 only Fall was checked, while a visitor in fall gets a Spring start.
for (const start of STARTS) {
  const key = (f) => `${f.key} (${start.season})`;
  const made = new Map(app.programs.map((f) => { const model = f.model(); return [f, { model, plan: app.plan(model, { start }) }]; }));
  test(`every default plan, ${start.season} start: no class or pick list before what it needs, no corequisite later, student teaching last (clear kinds)`, () => {
    const bad = {};
    for (const [f, { model, plan }] of made) {
      const n = checkOrder(model, plan, app.ctx(f.key)).filter((v) => CLEAR.includes(v.kind)).length;
      if (n) bad[key(f)] = n;
    }
    assert.deepEqual(bad, KNOWN);
  });

  test(`every default plan, ${start.season} start: no semester over the credit limit`, () => {
    assert.deepEqual([...made].filter(([, { model, plan }]) => planFacts(plan, 16, model).overCap.length).map(([f]) => key(f)), []);
  });
}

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

// UVU's map for English Creative Writing has the "Choose 3" list (ENGL 3420 / 3430 / 3440 / 3450) from semester 4
// and the "Choose 1" list (ENGL 4420 / 4440 / 4450) in semester 7, the capstone ENGL 4490 in semester 8: 8
// semesters. The capstone waits for the "Choose 1" list, and every class of that list waits for the "Choose 3"
// list: that first list must come early enough too (it sat behind every free elective, and the capstone ran
// alone in a ninth semester).
for (const id of ['current/english-creative-writing-emphasis-ba', 'current/english-creative-writing-emphasis-bs', '2025-2026/english-creative-writing-emphasis-ba', '2025-2026/english-creative-writing-emphasis-bs']) {
  test(`${id}: 8 semesters as UVU's map, the capstone after its list`, () => {
    const f = app.programs.find((p) => p.key === id);
    const { model, plan } = planOf(f);
    assert.equal(plan.semesters.length, 8);
    assert.equal(plan.warnings.length, 0);
    const list = model.units.find((u) => u.kind === 'choice' && u.options.some((o) => o.codes.includes('ENGL 4420')));
    const first = model.units.find((u) => u.kind === 'choice' && u.options.some((o) => o.codes.includes('ENGL 3420')));
    const termsOf = (u) => plan.semesters.filter((s) => s.items.some((it) => it.unitId === u.id)).map((s) => ti(s.term));
    assert.ok(Math.max(...termsOf(list)) < ti(semOf(plan, 'ENGL 4490')), 'ENGL 4490 after the list that holds ENGL 4420 / 4440 / 4450');
    assert.ok(Math.min(...termsOf(first)) < Math.min(...termsOf(list)), 'ENGL 3420 ... list starts before the ENGL 4420 ... list');
    assert.ok(ti(semOf(plan, 'ENGL 2250')) < Math.min(...termsOf(first)), 'ENGL 2250 before the ENGL 3420 ... list');
    assert.ok(ti(semOf(plan, 'ENGL 3090')) < ti(semOf(plan, 'ENGL 4490')), 'ENGL 3090 before ENGL 4490');
  });
}

// PHYS 2010 needs "MATH 1050 or higher" (catalog). Forensic Science AS holds MATH 1050 only inside the Quantitative
// Literacy pick "MATH 1080, or MATH 1050 and MATH 1060"; UVU's map takes MATH 1080 (Precalculus, "an accelerated
// version of MATH 1050 and MATH 1060") in semester 2 and PHYS 2010 in semester 4: 4 semesters, 61 credits.
for (const yr of ['current', '2025-2026']) {
  test(`${yr}/forensic-science-as: MATH 1080 named as in UVU's map, 4 semesters, 61 credits`, () => {
    const f = app.programs.find((p) => p.key === `${yr}/forensic-science-as`);
    const { plan } = planOf(f);
    const rows = plan.semesters.flatMap((s) => s.items);
    assert.ok(semOf(plan, 'MATH 1080'), 'MATH 1080 has a row of its own');
    assert.ok(!rows.some((it) => ['MATH 1050', 'MATH 1060'].includes(it.label)), 'MATH 1050 / MATH 1060 are not named');
    assert.deepEqual(rows.find((it) => it.label === 'MATH 1080').codes, ['MATH 1080'], 'the row is MATH 1080 only');
    assert.equal(plan.semesters.length, 4);
    assert.equal(rows.reduce((a, it) => a + it.credits, 0), 61);
    assert.ok(ti(semOf(plan, 'MATH 1080')) < ti(semOf(plan, 'PHYS 2010')), 'PHYS 2010 after MATH 1080');
    assert.ok(ti(semOf(plan, 'MATH 1080')) < ti(semOf(plan, 'CHEM 1210')), 'CHEM 1210 after MATH 1080');
    assert.ok(ti(semOf(plan, 'CHEM 1210')) < ti(semOf(plan, 'CHEM 1220')), 'CHEM 1220 after CHEM 1210');
  });
}

// UVU's own semester map starts Pre-Engineering AS with CHEM 1210 in semester 1 (its prerequisite: "MATH 1050 ...
// or appropriate placement scores"), and fits the degree in 4 semesters. The plan must not hold CHEM 1210 back
// for the elective list that merely offers MATH 1050 (that made a fifth semester with one class in it).
for (const yr of ['current', '2025-2026']) {
  test(`${yr}/pre-engineering-as: CHEM 1210 in the first semester, 4 semesters, as UVU's map`, () => {
    const f = app.programs.find((p) => p.key === `${yr}/pre-engineering-as`);
    const { plan } = planOf(f);
    assert.ok(plan.semesters[0].items.some((it) => it.label === 'CHEM 1210'), `CHEM 1210 is in ${semOf(plan, 'CHEM 1210')}`);
    assert.equal(plan.semesters.length, 4);
    assert.ok(ti(semOf(plan, 'CHEM 1210')) < ti(semOf(plan, 'ENGR 2160')), 'ENGR 2160 after CHEM 1210');
    assert.ok(ti(semOf(plan, 'MATH 1210')) < ti(semOf(plan, 'PHYS 2210')), 'PHYS 2210 after MATH 1210');
  });
}
