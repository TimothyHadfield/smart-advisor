// "At least three of the following" (CIVE 4810) is not "all six", and "MATH 1050 or higher" is met by the program's own
// MATH 1080 (Forensic Investigation). Both made a plan longer and drew a false line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { atLeast, expr } from '../scripts/lib/readings.mjs';
import * as P from '../js/planner.js';
import { needTree, treeCodes } from '../js/clsinfo.js';

const J = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const cur = J('courses.json'), extraCourses = J('prereq-courses.json'), gened = J('gened.json'), seasons = J('seasons.json');
const model = (id) => P.buildModel(J(`programs/${id}.json`), { extraCourses, gened, seasons, mathPlacement: true });
const STARTS = [{ season: 'Fall', year: 2027 }, { season: 'Spring', year: 2027 }];
const SIX = ['CIVE 3010', 'CIVE 3130', 'CIVE 3210', 'CIVE 3320', 'CIVE 3410', 'CIVE 3610'];
const where = (plan, c) => plan.semesters.findIndex((s) => s.items.some((x) => (x.codes || [x.code]).includes(c)));

test('at least 3 of 6: every choice of three is enough, no two are', () => {
  const e = cur['CIVE 4810'].prereqs;
  assert.deepEqual(e, expr('3 of (CIVE 3010 | CIVE 3130 | CIVE 3210 | CIVE 3320 | CIVE 3410 | CIVE 3610)'));
  for (let m = 0; m < 64; m++) {
    const have = new Set(SIX.filter((_, i) => m & (1 << i)));
    assert.equal(P.evalReq(e, have, () => true), have.size >= 3, [...have].join());
  }
  assert.deepEqual(atLeast(1, ['A', 'B']).and, [{ or: ['A', 'B'] }]);
  assert.equal(atLeast(2, ['A', 'B']).and.length, 2);
});

test('it reads as "3 of", names each class once, and the chart draws no line as "all needed"', () => {
  const e = cur['CIVE 4810'].prereqs;
  assert.deepEqual(needTree(e), [{ word: '3 of' }, ...SIX.map((code) => ({ code }))]);
  assert.deepEqual(treeCodes(e), SIX);
  assert.deepEqual(P.stripCodes(e, ['CIVE 4810']), e, 'the count is kept');
  const m = model('civil-engineering-bs');
  const edges = P.flowEdges(m).filter((x) => x.to === 'CIVE 4810');
  assert.ok(edges.length === 5 && edges.every((x) => x.or), JSON.stringify(edges));
  const node = P.flowNodes(m).find((n) => n.code === 'CIVE 4810');
  assert.deepEqual(P.tapCheck(m, node, new Set(['CIVE 3010', 'CIVE 3130'])).missing, ['1 of CIVE 3210 / 3320 / 3410']);
  assert.equal(P.tapCheck(m, node, new Set(SIX.slice(0, 3))).ok, true);
});

test('Civil: the capstone waits for three of them, not six; 9 semesters from either start (Fall was 10)', () => {
  for (const start of STARTS) {
    const plan = P.makePlan(model('civil-engineering-bs'), new Set(), { start, maxCredits: 16 });
    const at = where(plan, 'CIVE 4810');
    assert.ok(SIX.filter((c) => { const s = where(plan, c); return s >= 0 && s < at; }).length >= 3);
    assert.ok(plan.semesters.length <= 9, `${start.season}: ${plan.semesters.length}`);
  }
});

test('Musical Theatre: THEA 1840R is not required for THEA 4840R', () => {
  assert.equal(cur['THEA 4840R'].prereqs, 'THEA 2840R');
});

test('"MATH 1050 or higher": the MATH 1080 the program requires is the one PHYS 2010 waits for', () => {
  const m = model('forensic-science-forensic-investigation-emphasis-bs');
  assert.ok(!m.units.some((u) => u.outside && u.codes.includes('MATH 1050')), 'no "Needed first" MATH 1050');
  assert.ok(P.flowEdges(m).some((e) => e.from === 'MATH 1080' && e.to === 'PHYS 2010' && !e.or));
  for (const start of STARTS) {
    const plan = P.makePlan(m, new Set(), { start, maxCredits: 16 });
    assert.ok(where(plan, 'MATH 1080') < where(plan, 'PHYS 2010'));
    assert.equal(plan.semesters.length, 8);
  }
});

// Every catalog sentence that asks for a number of classes out of a list has a reading that keeps the count.
test('no other prerequisite sentence counts classes ("two of", "at least 3 of") and is read as all of them', () => {
  const COUNT = /\b(?:two|three|four|five|six|[2-9])\s*(?:\(\d\)\s*)?(?:(?!years?\b|months?\b|of\b)[a-z]+\s+){0,3}(?:of|from)\s+(?:the\s+|these\s+|any\s+)?(?:following|courses|classes|[A-Z]{2,5} ?\d{4})|\bcredits? (?:out of|from)\b/i;
  const counted = (e) => !!e && typeof e === 'object' && (!!e.n || (e.and || e.or).some(counted));
  const READ = ['THEA 4840R', 'SPAN 4110']; // read by hand as one class; "highly recommended" only
  const bad = [];
  const look = (code, c, f) => { for (const [k, t] of [['prereqs', c?.prereqText], ['precoreqs', c?.precoreqText]]) if (t && COUNT.test(t) && !counted(c[k]) && !READ.includes(code)) bad.push(`${f} ${code}: ${t}`); };
  assert.match('at least three of the following courses: CIVE 3010', COUNT);
  for (const y of ['', '2025-2026/']) {
    for (const [code, c] of Object.entries(J(`${y}courses.json`))) look(code, c, y);
    for (const f of readdirSync(new URL(`../data/${y}programs`, import.meta.url))) for (const [code, c] of Object.entries(J(`${y}programs/${f}`).courses || {})) look(code, c, y + f);
  }
  assert.deepEqual([...new Set(bad)].slice(0, 9), []);
});
