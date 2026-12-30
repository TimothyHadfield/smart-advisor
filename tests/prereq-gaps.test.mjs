// The prerequisite gaps the old audit left open (docs/class-order-plan.md, "Prerequisite gaps", 2026-12-30): a class
// waited for a list that may not give it what it needs, an "A or B" row named the wrong half, a list still offered a
// class with a row of its own.
//   node --test tests/prereq-gaps.test.mjs
//   ORDER_JS=<folder> node --test tests/prereq-gaps.test.mjs   (js/ from before the fix: must fail)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { loadAll, checkOrder, STARTS, ti } from './lib/order.mjs';

const JS = process.env.ORDER_JS || undefined;
const app = await loadAll(JS);
const { rowOptions, pickName } = await import(JS ? pathToFileURL(`${JS}/picknames.js`).href : '../js/picknames.js');
const J = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const get = (key, opts = {}) => { const f = app.programs.find((p) => p.key === key), model = f.model(); return { model, plan: app.plan(model, opts) }; };
const rows = (plan) => plan.semesters.flatMap((s) => s.items.map((it) => ({ ...it, term: s.term })));
const labels = (key, opts) => rows(get(key, opts).plan).map((x) => x.label);

// What is left, each with its reason (docs/class-order-plan.md)
const LEFT = {
  'box-earlier-assumed': ['2025-2026/exercise-science-outdoor-recreation-as', '2025-2026/exercise-science-outdoor-recreation-management-emphasis-bs', '2025-2026/pre-engineering-as', 'current/pre-engineering-as'],
  'other-half': ['2025-2026/digital-cinema-production-bs', 'current/earth-science-education-bs'],
  'other-half-needed-first': [],
  'list-offers-named': [],
};
test('every default plan, both starts: no list, "A or B" row or "Needed first" box that may give a later class the wrong one', () => {
  const found = Object.fromEntries(Object.keys(LEFT).map((k) => [k, new Set()]));
  for (const start of STARTS) for (const f of app.programs) {
    const model = f.model();
    for (const v of checkOrder(model, app.plan(model, { start }), app.ctx(f.key))) found[v.kind]?.add(f.key);
  }
  for (const [k, l] of Object.entries(LEFT)) assert.deepEqual([...found[k]].sort().filter((x) => !l.includes(x)), [], k);
});

// CS 4230, 4400 and 4450 need CS 3250, 3260, 3270 or 3370; the "Complete one of the following" list before them also
// holds CS 3380 and CS 3390R, which none of the three takes (catalog, CS 4400: "( CS 3250 , CS 3260 , CS 3270 , or CS 3370 )").
test('Software Engineering BS: the list before CS 4400 offers only the classes CS 4400 takes', () => {
  const { model, plan } = get('current/software-engineering-bs');
  const u = model.units.find((x) => x.kind === 'choice' && x.options.some((o) => o.codes.includes('CS 3380')));
  const it = rows(plan).find((x) => x.unitId === u.id && x.openFor);
  assert.ok(it, 'a row that says what it is for');
  assert.deepEqual(rowOptions(u, it.id, null, model.program.courses, it).flatMap((o) => o.codes).sort(), ['CS 3250', 'CS 3260', 'CS 3270', 'CS 3370']);
  assert.ok(it.openFor.includes('CS 4400'));
  const after = rows(plan).find((x) => x.label === 'CS 4400');
  assert.ok(ti(it.term) < ti(after.term));
  assert.match(it.title, /^CS 3250 or .* \(needed for .*CS 4400/);
});

test('Hospitality Management BS: MGMT 2340 takes three of the seven math classes, and the row names them', () => {
  const { model, plan } = get('current/hospitality-management-bs');
  const it = rows(plan).find((x) => x.openFor?.includes('MGMT 2340'));
  const u = model.units.find((x) => x.id === it.unitId);
  assert.equal(pickName(u, { label: it.label, base: 'Quantitative Literacy', itemId: it.id, courses: model.program.courses, item: it }), 'MATH 1050, 1055 or 1090');
});

// a list that comes down to one class names it (SPAN 3510G: "SPAN 3050 or equivalent")
test('Spanish BA: SPAN 3050 is named, a semester before SPAN 3510G', () => {
  const l = rows(get('current/spanish-ba').plan), a = l.find((x) => x.label === 'SPAN 3050'), b = l.find((x) => x.label === 'SPAN 3510G');
  assert.ok(a && b && ti(a.term) < ti(b.term));
});

test('"Needed first" names the class everything behind it takes', () => {
  // HR 3430 and MGMT 3020 take ENGL 2010 only; the box said MKTG 2200G
  assert.ok(labels('current/organizational-leadership-and-change-minor').includes('ENGL 2010'));
  assert.ok(!labels('current/organizational-leadership-and-change-minor').includes('MKTG 2200G'));
  // SURV 2310: "MATH 1060 or EGDT 1600 and 1610"; the box said EGDT 1600 alone
  assert.ok(labels('current/surveying-technology-undergraduate-certificate').includes('MATH 1060'));
});

test('GIS certificate: the second GIS class goes with the first one named (GEOG 3600 then GEOG 3650; GIS 2800 then GIS 3620)', () => {
  for (const key of ['current/geographic-information-systems-undergraduate-certificate', '2025-2026/geographic-information-systems-certificate-proficiency']) for (const start of STARTS) {
    const l = labels(key, { start });
    assert.equal(l.includes('GEOG 3650'), l.includes('GEOG 3600'), `${key}: ${l.join(', ')}`);
    assert.equal(l.includes('GIS 3620'), l.includes('GIS 2800'), `${key}: ${l.join(', ')}`);
  }
});

test('the catalog\'s "ENG 2010" (THEA 3722, HUM 4000R) is ENGL 2010', async () => {
  for (const d of ['', '2025-2026/']) {
    const c = J(`${d}courses.json`), of = c.courses || c;
    assert.ok(JSON.stringify(of['THEA 3722'].prereqs).includes('"ENGL 2010"'));
    assert.equal(of['HUM 4000R'].precoreqs, 'ENGL 2010');
  }
  const { TYPOS } = await import('../scripts/fetch-program.mjs');
  assert.equal(TYPOS['ENG 2010'], 'ENGL 2010');
  const l = rows(get('current/theatre-education-bs').plan);
  assert.ok(ti(l.find((x) => x.label === 'ENGL 2010').term) < ti(l.find((x) => x.label === 'THEA 3722').term));
});

// The student's own classes: a class of the list taken already fills it, and the plan narrows nothing
test('Software Engineering BS with CS 3260 taken: no row about CS 3250 / 3260 / 3270 / 3370 is left', () => {
  const { model } = get('current/software-engineering-bs');
  const plan = app.plan(model, {}, new Set(['CS 3260']));
  assert.ok(!rows(plan).some((x) => x.openFor));
  assert.equal(plan.warnings.length, 0);
});
