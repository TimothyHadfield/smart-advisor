// A class chosen for a plan row still ahead stays a planned choice: it never lands in the taken classes, the plan
// keeps its semesters and credits, and the Schedule knows it. (New-user test, 2026-12-30: choosing HUM 1010 for a
// Fall 2027 Humanities row marked it taken.) The screens: tests/picks.e2e.mjs.
//   node --test tests/picks.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildModel, makePlan } from '../js/planner.js';
import { genEdList, normPicks, plannedPicks } from '../js/gened.js';
import { groupList } from '../js/groups.js';
import { normIntro } from '../js/start.js';
import { mergeDocs, toDoc, applyDoc } from '../js/sync.js';
import { countedClasses } from '../js/minors.js';
import { easiest, readyFor } from '../js/panel.js';

const json = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const gened = json('gened.json'), extraCourses = json('prereq-courses.json'), seasons = json('seasons.json');
const model = (id) => buildModel(json(`programs/${id}.json`), { gened, extraCourses, seasons });
const OPTS = { start: { season: 'Spring', year: 2027 } };
const rowsOf = (plan) => plan.semesters.flatMap((s) => s.items);
const listFor = (m) => (it) => {
  const u = m.units.find((x) => x.id === it.unitId);
  const l = genEdList(u, gened, { courses: m.program.courses }) || groupList(u, m.program.courses);
  return l && l.groups.flatMap((g) => g.courses);
};
const PSY = model('psychology-bs'), CS = model('computer-science-bs');

test('a Gen Ed choice belongs to its plan row; the plan itself does not change', () => {
  const plan = makePlan(PSY, new Set(), OPTS), hum = rowsOf(plan).find((it) => /humanities/i.test(it.label));
  assert.ok(hum, 'the plan has a Humanities row');
  const got = plannedPicks(plan, { [hum.id]: 'HUM 1010' }, listFor(PSY));
  assert.deepEqual([...got.keys()], [hum.id]);
  assert.deepEqual(got.get(hum.id).codes, ['HUM 1010']);
  assert.equal(got.get(hum.id).credits, 3);
  // a class that isn't on the row's list, and a row that is gone, count for nothing
  assert.equal(plannedPicks(plan, { [hum.id]: 'MATH 1050', 'ph:999': 'HUM 1010' }, listFor(PSY)).size, 0);
  assert.equal(plannedPicks(plan, null, listFor(PSY)).size, 0);
});

test('a class list of several rows: one class each, and a pick finds the free row when the rows are numbered again', () => {
  const plan = makePlan(CS, new Set(), OPTS), rows = rowsOf(plan), of = (id) => rows.filter((it) => it.unitId === id);
  const many = CS.units.find((u) => u.kind === 'choice' && !(u.tracks?.length > 1) && of(u.id).length > 1 && u.options.length > 3);
  assert.ok(many, 'a list with two rows or more');
  const [a, b] = of(many.id), [x, y] = many.options.map((o) => o.codes.join(' + '));
  const two = plannedPicks(plan, { [a.id]: x, [b.id]: y }, listFor(CS));
  assert.equal(two.get(a.id).code, x); assert.equal(two.get(b.id).code, y);
  assert.equal(plannedPicks(plan, { [a.id]: x, [b.id]: x }, listFor(CS)).size, 1, 'the same class twice is one');
  assert.equal(plannedPicks(plan, { [`${many.id}#77`]: x }, listFor(CS)).size, 1, 'its old row is gone');
  // taken since: not planned any more
  assert.equal(plannedPicks(plan, { [a.id]: x }, listFor(CS), new Set(x.split(' + '))).size, 0);
});

test('UVU\'s "HIST 2700 & 2710" row is both classes', () => {
  const plan = makePlan(PSY, new Set(), OPTS), ai = rowsOf(plan).find((it) => /american institution/i.test(it.label));
  if (!ai) return;
  const c = listFor(PSY)(ai).find((x) => /HIST 2700/.test(x.code));
  assert.deepEqual(plannedPicks(plan, { [ai.id]: c.code }, listFor(PSY)).get(ai.id).codes, ['HIST 2700', 'HIST 2710']);
});

test('saved inside settings.intro (no new synced key), kept by the Home answers, broken values dropped', () => {
  const picks = { 'psychology-bs': { 'ph:8': 'HUM 1010' } };
  assert.deepEqual(normIntro({ who: 'new', picks }).picks, picks);
  assert.equal('picks' in normIntro({ who: 'new' }), false);
  for (const bad of [null, 'x', [], { a: 'HUM 1010' }, { a: { b: 3 } }, { a: {} }]) assert.deepEqual(normPicks(bad), {});
  const state = { done: {}, grades: {}, settings: { intro: normIntro({ picks }) }, plan: { programs: ['psychology-bs'] } };
  assert.deepEqual(applyDoc({}, toDoc(state, 'psychology-bs'), 'psychology-bs').settings.intro.picks, picks);
});

test('signing in keeps the choices made before it; for the same row the account\'s wins', () => {
  const doc = (p) => ({ taken: [], grades: {}, settings: { max: 16, intro: { who: 'new', maybe: [], school: '', codes: '', ...(p ? { picks: p } : {}) } }, program: 'm', programs: ['m'] });
  const m = mergeDocs(doc({ m: { a: 'HUM 1010', b: 'ART 1010' } }), doc({ m: { a: 'PHIL 1000' }, k: { c: 'X 1' } }));
  assert.deepEqual(m.settings.intro.picks, { m: { a: 'PHIL 1000', b: 'ART 1010' }, k: { c: 'X 1' } });
  assert.deepEqual(m.taken, []);
  assert.deepEqual(mergeDocs(doc({ m: { a: 'HUM 1010' } }), doc(null)).settings.intro.picks, { m: { a: 'HUM 1010' } });
  assert.equal('picks' in mergeDocs(doc(null), doc(null)).settings.intro, false);
});

test('"Close to a minor" counts a planned choice', () => {
  const plan = { semesters: [{ items: [{ codes: [], pick: { codes: ['HUM 1010'] } }] }] };
  assert.ok(countedClasses(new Set(), plan).has('HUM 1010'));
});

test('"Rated easiest" leaves out a class whose prerequisite the student won\'t have (ASL 2020G needs ASL 2010)', () => {
  const all = json('courses.json'), hum = gened.areas.find((a) => a.key === 'hum' && !a.aas).courses, diff = json('difficulty.json');
  assert.ok(easiest(hum, diff).some((x) => x.code === 'ASL 2020G'), 'it is one of the easiest rated');
  const now = easiest(hum.filter((c) => readyFor(c.code, all, new Set())), diff);
  assert.ok(now.length, 'others take its place');
  for (const x of now) assert.ok(!all[x.code]?.prereqs, x.code);
  assert.equal(readyFor('ASL 2020G', all, new Set(['ASL 2010'])), true);
  assert.equal(readyFor('ENGL 2100', all, new Set(['ENGL 1010'])), true);
  // math may be placed into, so its placement isn't a missing class
  assert.equal(readyFor('MATH 1050', all, new Set()), true);
  assert.equal(readyFor('HUM 1010', all, new Set()), true);
});
