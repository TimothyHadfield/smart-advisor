// Starting out (js/start.js) and the class panel's facts (js/panel.js), on the data the site ships.
//   node --test tests/start.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normIntro, sharedClasses, watchFirst, transferRows, sureCodes, apCodes, MAX_MAYBE } from '../js/start.js';
import { difficultyOf, easiest, groupWords } from '../js/panel.js';
import { buildModel, makePlan } from '../js/planner.js';
import { SETTINGS } from '../js/sync.js';

const json = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const gened = json('gened.json'), extraCourses = json('prereq-courses.json'), diff = json('difficulty.json');
const major = (id) => ({ id, model: buildModel(json(`programs/${id}.json`), { gened, extraCourses, seasons: json('seasons.json') }) });
const EE = major('electrical-engineering-bs'), CS = major('computer-science-bs'), NUR = major('nursing-bs');

test('the synced settings fit the 20 that firestore.rules allows', () => {
  const max = +/settings\.size\(\) <= (\d+)/.exec(readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'))[1];
  assert.ok(SETTINGS.includes('intro'));
  assert.ok(SETTINGS.length <= max, `${SETTINGS.length} settings, the rules take ${max}: every save would be refused`);
});

test('a broken saved intro becomes an empty one', () => {
  const empty = { who: null, maybe: [], school: '', codes: '' };
  for (const v of [null, undefined, 'x', [], { who: 'dean', maybe: 'x', school: 3, codes: {} }]) assert.deepEqual(normIntro(v), empty);
  assert.equal(normIntro({ maybe: ['a', 'a', 'b', 'c', 'd', 'e', 'f', 7] }).maybe.length, MAX_MAYBE);
});

test('not sure: classes that count in several majors, the most shared first', () => {
  const rows = sharedClasses([EE, CS, NUR]);
  const at = (c) => rows.find((r) => r.code === c);
  assert.deepEqual(at('ENGL 1010').need, [EE.id, CS.id, NUR.id]);
  assert.deepEqual(at('MATH 1210').need, [EE.id, CS.id]);
  assert.equal(at('ECE 2250'), undefined, 'one major only');
  assert.equal(at('MATH 1080'), undefined, 'EE only needs it before Calculus: it is not a class EE counts');
  const n = rows.map((r) => r.need.length + r.pick.length);
  assert.deepEqual(n, [...n].sort((a, b) => b - a));
  assert.ok(n.every((x) => x >= 2 && x <= 3));
  assert.equal(new Set(rows.map((r) => r.code)).size, rows.length);
});

test('new student: the early classes the rest of the major waits for', () => {
  const rows = watchFirst(makePlan(EE.model, new Set()), EE.model.program.courses);
  assert.deepEqual(rows.map((r) => r.code), ['MATH 1080', 'MATH 1210', 'ECE 1000']);
  assert.ok(rows[0].opens > rows[1].opens && rows[2].opens > 10);
  assert.deepEqual(watchFirst({ semesters: [] }, {}), []);
  assert.deepEqual(watchFirst(null, {}), []);
});

test('transfer: classes typed or pasted any way are found in UVU’s guide', () => {
  const byu = json('transfer/byu.json'), slcc = json('transfer/slcc.json');
  const rows = transferRows('Fall 2024\nC S 142 Intro to Programming A 3.0\nwrtg-150, BIOL100; BIOL 100', byu);
  assert.deepEqual(rows.map((r) => [r.typed.replace(/ /g, ''), r.found]), [['CS142', true], ['WRTG150', true], ['BIOL100', true]]);
  assert.deepEqual(sureCodes(rows[0]), ['CS 2370']);
  const s = transferRows('MATH 1050 College Algebra, ACCT 1110, ZZZ 1234', slcc);
  assert.deepEqual(sureCodes(s[0]), [], 'the guide says 1055 or 1050: never picked for the student');
  assert.deepEqual(sureCodes(s[1]), [], 'plain elective credit is not a class');
  assert.equal(s[2].found, false);
  for (const v of ['', null, 'no classes here', 'Fall 2024, 3.0 GPA']) assert.deepEqual(transferRows(v, slcc), []);
});

test('AP exam behind a UVU class, lowest score first', () => {
  const m = apCodes(json('outside-credit.json'));
  assert.equal(m.get('ENGL 1010').low, 3);
  assert.equal(m.get('CS 1400').exam, 'Computer Science A');
  assert.equal(apCodes(null).size, 0);
});

test('difficulty: a word only when something is known, harder ratings never read easier', () => {
  const d = { courses: { 'A 1010': { d: 2.1, n: 60 }, 'A 1020': { d: 2.9, n: 60 }, 'A 1030': { d: 4.4, n: 60, lab: true }, 'A 1040': {} } };
  const word = (c) => difficultyOf([c], d)?.word ?? null;
  assert.deepEqual(['A 1010', 'A 1020', 'A 1030', 'A 1040', 'A 9999'].map(word), ['Easier', 'Medium', 'Hard', null, null]);
  assert.equal(difficultyOf(['A 1010'], null), null);
  assert.ok(difficultyOf(['MATH 1210'], diff).level >= 2, 'real data');
});

test('rated easiest: enough ratings, easiest first, each class once', () => {
  const d = { courses: { A: { d: 2.5, n: 30 }, B: { d: 1.5, n: 3 }, C: { d: 1.9, n: 50 }, D: { d: 3.4, n: 90 } } };
  assert.deepEqual(easiest(['A', 'B', 'C', 'D', 'A'].map((code) => ({ code })), d).map((x) => x.code), ['C', 'A']);
});

test('group frames: the catalog’s empty section names give way to what to do', () => {
  assert.deepEqual(groupWords({ kind: 'all' }), { head: 'Also required', sub: 'In any order' });
  assert.deepEqual(groupWords({ kind: 'pick', name: 'Discipline Core', unit: { pick: { credits: 9 } } }), { head: 'Choose 9 credits', sub: 'From this list' });
  assert.deepEqual(groupWords({ kind: 'pick', name: 'Psychology Foundations', unit: { pick: { count: 1 } } }), { head: 'Psychology Foundations', sub: 'Choose 1 class' });
});
