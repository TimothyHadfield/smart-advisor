// Run: node --test tests/admission.test.mjs
// The plan's "Requires admission" line and its Apply row agree, for every program (new-user test, 2026-12-30: Elementary
// Education, Financial Planning, Special Education ... said "apply after these classes" with no Apply step anywhere).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as P from '../js/planner.js';
import { milestonesOf, admissionLine } from '../js/uistate.js';

const ROOT = fileURLToPath(new URL('../data/', import.meta.url));
const load = (id, dir = 'programs') => JSON.parse(readFileSync(`${ROOT}${dir}/${id}.json`, 'utf8'));
const planOf = (p, done = new Set()) => P.makePlan(P.buildModel(p), done, { start: { season: 'Fall', year: 2027 }, maxCredits: 16 });
const see = (p, done) => {
  const plan = planOf(p, done), stones = milestonesOf(plan, P.planPhases(plan));
  return { plan, line: admissionLine(plan, p, stones), at: stones.find((m) => m.gate === 'admission')?.at ?? null };
};
const semOf = (plan, code) => plan.semesters.findIndex((s) => s.items.some((x) => x.code === code || (x.codes || []).includes(code)));

for (const dir of ['programs', '2025-2026/programs']) test(`${dir}: "apply after these classes" only over a plan with an Apply row`, () => {
  const bad = [];
  let after = 0, first = 0;
  for (const f of readdirSync(ROOT + dir).filter((x) => x.endsWith('.json') && x !== 'index.json' && !x.startsWith('_'))) {
    const { line, at } = see(load(f.slice(0, -5), dir));
    if (/after these/.test(line) !== (at != null) && !(at != null && /audition/.test(line))) bad.push(`${f}: ${line} · Apply at ${at}`);
    if (/after these/.test(line)) after++; else if (line) first++;
  }
  assert.deepEqual(bad, []);
  assert.ok(after > 60 && first > 20, `${after} after, ${first} first`);
});

test('what UVU asks for before the application is planned before the Apply row', () => {
  for (const [id, before, later] of [
    ['elementary-education-bs', ['ENGL 2010', 'MATH 2000'], ['EDEL 4880']],
    ['special-education-mild-moderate-severe-autism-studies-bs', ['ENGL 2010'], []],
    ['financial-planning-and-wealth-management-bs', ['ACC 2110', 'ECON 2010', 'MGMT 2400', 'MGMT 2240', 'MGMT 2340', 'MKTG 2200G'], ['FIN 5210', 'FIN 5260', 'FIN 5300']],
    ['substance-use-disorder-counseling-undergraduate-certificate', ['ENGL 2010', 'PSY 1010', 'PSY 1100', 'PSY 2300'], ['SUDC 4300']],
  ]) {
    const { plan, at, line } = see(load(id));
    assert.ok(at > 0, `${id}: Apply at ${at}`);
    assert.equal(line, 'Requires admission — apply after these classes.', id);
    for (const c of before) assert.ok(semOf(plan, c) < at, `${id}: ${c} in ${semOf(plan, c)}, Apply at ${at}`);
    for (const c of later) assert.ok(semOf(plan, c) >= at, `${id}: ${c} in ${semOf(plan, c)}, Apply at ${at}`);
  }
});

test('"complete all Pre-Professional and General Education courses": none of them after the Apply row', () => {
  for (const id of ['elementary-education-bs', 'special-education-mild-moderate-severe-autism-studies-bs']) for (const dir of ['programs', '2025-2026/programs']) {
    const p = load(id, dir), { plan, at } = see(p), area = new Map(P.buildModel(p).units.map((u) => [u.id, u.area]));
    const late = plan.semesters.slice(at).flatMap((s) => s.items).filter((x) => /general education|pre-professional/i.test(area.get(x.unitId) || '') ||['EDEL 2200', 'EDEL 2400G', 'MATH 2020', 'EDSP 2840'].includes(x.code)).map((x) => x.label);
    assert.deepEqual(late, [], `${dir}/${id}`);
  }
});

test('ways in that come first: applications and auditions; none for Health Science', () => {
  assert.equal(see(load('health-science-bs')).line, '');
  assert.equal(see(load('aviation-science-aas')).line, 'Requires admission — apply before these classes.');
  for (const id of ['commercial-music-bm', 'music-bs', 'theatre-arts-bfa-theatre-design-production-emphasis']) assert.equal(see(load(id)).line, 'Requires admission — audition before these classes.', id);
});

// Re-test, 2026-12-30: Ballet and Musical Theatre said "apply" only; UVU's pages ask for an audition.
test('every program whose UVU page asks for an audition says so, with an Apply row or without', () => {
  const ids = ['commercial-music-bm', 'dance-ballet-emphasis-bfa', 'dance-bfa-modern-dance-emphasis', 'dance-bs', 'dance-education-bs', 'music-as', 'music-ba', 'music-bs', 'music-education-bs',
    'music-minor', 'performance-bm', 'theatre-arts-bfa-acting-emphasis', 'theatre-arts-bfa-theatre-design-production-emphasis', 'theatre-arts-musical-theatre-bfa'];
  assert.deepEqual(ids.filter((id) => see(load(id)).line !== 'Requires admission — audition before these classes.'), []);
});

// Re-test, 2026-12-30: Social Work B.S.W. asks for "Completion of all general education courses" and the plan had some of
// them after the Apply row. 25 pages ask for it.
test('"Completion of all General Education requirements" before admission: no Gen Ed after the Apply row', () => {
  const bad = [];
  let n = 0;
  for (const dir of ['programs', '2025-2026/programs']) for (const f of readdirSync(ROOT + dir).filter((x) => x.endsWith('.json') && x !== 'index.json' && !x.startsWith('_'))) {
    const p = load(f.slice(0, -5), dir), info = p.admissionInfo, says = /(?:completion of|complete) all (?:pre-professional and )?general education (?:requirements|courses)|pass all general education|general education coursework complete/i.test(`${info?.text || ''} ${info?.note || ''}`);
    if (says && !info.beforeGened) bad.push(`${dir}/${f}: not read`);
    if (!info?.beforeGened) continue;
    if (dir === 'programs') n++;
    const area = new Map(P.buildModel(p).units.map((u) => [u.id, u.area]));
    for (const season of ['Fall', 'Spring']) {
      const plan = P.makePlan(P.buildModel(p), new Set(), { start: { season, year: 2027 }, maxCredits: 16 });
      const late = plan.semesters.slice(plan.admission.at).flatMap((s) => s.items).filter((x) => /general education/i.test(area.get(x.unitId) || area.get(String(x.unitId).split('/')[0]) || '')).map((x) => x.label);
      if (late.length) bad.push(`${dir}/${f} ${season}: ${late.join(', ')} after Apply`);
    }
  }
  assert.deepEqual(bad, []);
  for (const id of ['social-work-bsw', 'physics-education-bs', 'dance-education-bs', 'theatre-education-bs', 'school-health-education-bs', 'secondary-education-licensure', 'occupational-therapy-assistant-bs', 'respiratory-therapy-bs']) assert.ok(load(id).admissionInfo?.beforeGened, id);
  assert.ok(n >= 25, `${n} programs`);
});
