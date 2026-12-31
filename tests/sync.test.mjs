// Run: node tests/sync.test.mjs
// The account sync's pure parts: local state <-> users/{uid} doc, the first-sign-in merge, and
// what to do when a signed-in session starts on a device.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toDoc, applyDoc, mergeDocs, mergeEdits, idsOf, addId, decide, sameDoc } from '../js/sync.js';

// A local state shaped like js/app.js keeps it (localStorage 'smart-advisor:v1') after an audit
// import of ~20 classes plus a few taps (real course codes and box ids from data/programs/ee-bs.json).
const AUDIT = ['ENGL 1010', 'ENGL 2010', 'MATH 1210', 'MATH 1220', 'MATH 2210', 'MATH 2250', 'PHYS 2210',
  'PHYS 2215', 'PHYS 2220', 'PHYS 2225', 'CHEM 1210', 'CHEM 1215', 'COMM 1020', 'ECE 1000', 'ECE 1010',
  'ECE 2250', 'ECE 2255', 'ECE 2260', 'ECE 2265'];
function localState() {
  return {
    settings: { max: 15, summers: true, start: 'Spring 2027', grades: true },
    done: { 'ee-bs': [...AUDIT, 'ph:6', 'choice:3'] },
    grades: { 'ee-bs': Object.fromEntries(AUDIT.map((c, i) => [c, ['A', 'A-', 'B+', 'TCR', 'IP', ''][i % 6]])) },
    audit: { 'ee-bs': { catalogYear: '2025-2026' } },
  };
}

test('toDoc: the current program only, small, Firestore-safe (no undefined, no nested arrays)', () => {
  const d = toDoc(localState(), 'ee-bs');
  assert.deepEqual(Object.keys(d).sort(), ['catalogYear', 'grades', 'program', 'programs', 'settings', 'taken']);
  assert.deepEqual(d.programs, ['ee-bs']);
  assert.equal(d.program, 'ee-bs');
  assert.equal(d.catalogYear, '2025-2026');
  assert.equal(d.taken.length, 21);
  assert.equal(d.grades['ECE 2250'], 'TCR');
  assert.deepEqual(d.settings, { max: 15, summers: true, start: 'Spring 2027', grades: true });
  const walk = (v) => { assert.notEqual(v, undefined); if (Array.isArray(v)) v.forEach((x) => { assert.ok(!Array.isArray(x)); walk(x); }); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
  walk(d);
  assert.ok(JSON.stringify(d).length < 2000);
});

test('toDoc: a fresh guest (nothing saved yet) gives empty lists and null catalog year', () => {
  const d = toDoc({ settings: { max: 16, summers: false, start: null, grades: true }, done: {}, grades: {} }, 'ee-bs');
  assert.deepEqual(d.taken, []);
  assert.deepEqual(d.grades, {});
  assert.equal(d.catalogYear, null);
  assert.equal(d.settings.start, null);
});

test('applyDoc: writes the account into local state for this program and keeps defaults', () => {
  const s = { settings: { max: 16, summers: false, start: null, grades: true }, done: {}, grades: {} };
  applyDoc(s, { taken: ['MATH 1210', 'ph:7'], grades: { 'MATH 1210': 'B' }, settings: { max: 12 }, program: 'ee-bs', catalogYear: '2026-2027', updatedAt: { seconds: 1 } }, 'ee-bs');
  assert.deepEqual(s.done['ee-bs'], ['MATH 1210', 'ph:7']);
  assert.deepEqual(s.grades['ee-bs'], { 'MATH 1210': 'B' });
  assert.deepEqual(s.settings, { max: 12, summers: false, start: null, grades: true });
  assert.equal(s.plan.catalogYear, '2026-2027');
  assert.ok(sameDoc(toDoc(s, 'ee-bs'), { taken: ['MATH 1210', 'ph:7'], grades: { 'MATH 1210': 'B' }, settings: s.settings, program: 'ee-bs', programs: ['ee-bs'], catalogYear: '2026-2027', updatedAt: 5 }));
});

test('applyDoc: a doc missing fields does not wipe local settings to undefined', () => {
  const s = localState();
  applyDoc(s, { taken: ['MATH 1210'] }, 'ee-bs');
  assert.deepEqual(s.done['ee-bs'], ['MATH 1210']);
  assert.deepEqual(s.grades['ee-bs'], {});
  assert.equal(s.settings.max, 15);
});

test('mergeDocs: union of taken, grades from whichever has them, account settings win', () => {
  const local = toDoc(localState(), 'ee-bs');
  const remote = { taken: ['MATH 1210', 'ECE 3300', 'ph:8'], grades: { 'MATH 1210': '', 'ECE 3300': 'A', 'ECE 2250': 'B' },
    settings: { max: 18, summers: false, start: 'Fall 2026', grades: false }, program: 'ee-bs', catalogYear: '2026-2027', updatedAt: { seconds: 9 } };
  const m = mergeDocs(local, remote);
  assert.equal(m.taken.length, 23); // 21 local + ECE 3300 + ph:8, MATH 1210 once
  assert.equal(new Set(m.taken).size, m.taken.length);
  assert.ok(m.taken.includes('ECE 3300') && m.taken.includes('ph:8') && m.taken.includes('ph:6'));
  assert.equal(m.grades['MATH 1210'], 'B+'); // account had no grade, device did
  assert.equal(m.grades['ECE 3300'], 'A');   // only the account had it
  assert.equal(m.grades['ECE 2250'], 'B');   // both: the account's
  assert.ok('ENGL 2010' in m.grades);        // an imported class stays marked imported
  assert.deepEqual(m.settings, remote.settings);
  assert.equal(m.catalogYear, '2026-2027');
  assert.equal(m.program, 'ee-bs');
  assert.ok(!('updatedAt' in m));
});

test('mergeDocs: no account doc yet = the device data; empty device = the account', () => {
  const local = toDoc(localState(), 'ee-bs');
  assert.deepEqual(mergeDocs(local, null), local);
  const empty = toDoc({ settings: { max: 16, summers: false, start: null, grades: true }, done: {}, grades: {} }, 'ee-bs');
  const remote = { taken: ['MATH 1210'], grades: {}, settings: { max: 12, summers: false, start: null, grades: true }, program: 'ee-bs', catalogYear: null };
  const m = mergeDocs(empty, remote);
  assert.deepEqual(m.taken, ['MATH 1210']);
  assert.equal(m.settings.max, 12);
});

test('mergeDocs: an account doc without settings keeps the device settings', () => {
  const local = toDoc(localState(), 'ee-bs');
  const m = mergeDocs(local, { taken: ['ECE 3300'] });
  assert.deepEqual(m.settings, local.settings);
  assert.equal(m.catalogYear, '2025-2026');
});

test('decide: guest data merges; this account\'s own cached copy pulls, or pushes if it has unsent edits', () => {
  assert.equal(decide(null, 'u1'), 'merge');
  assert.equal(decide({ uid: 'u2', dirty: false }, 'u1'), 'merge');
  assert.equal(decide({ uid: 'u1', dirty: false }, 'u1'), 'pull');
  assert.equal(decide({ uid: 'u1', dirty: true }, 'u1'), 'push');
});

test('sameDoc ignores updatedAt and key order, sees real changes', () => {
  const a = toDoc(localState(), 'ee-bs');
  const b = JSON.parse(JSON.stringify(a));
  b.updatedAt = { seconds: 3 };
  b.settings = { grades: true, start: 'Spring 2027', summers: true, max: 15 };
  assert.ok(sameDoc(a, b));
  b.taken = b.taken.slice(1);
  assert.ok(!sameDoc(a, b));
});

// ---------- chosen programs (major + minor) and catalog year ----------
const PLAN = { programs: ['electrical-engineering-bs', 'environmental-science-management-minor'], catalogYear: '2025-2026' };

test('toDoc: the chosen programs (major first) and the chosen catalog year', () => {
  const s = { ...localState(), plan: { ...PLAN } };
  s.done = { 'electrical-engineering-bs': ['MATH 1210', 'environmental-science-management-minor/choice:4'] };
  const d = toDoc(s, 'electrical-engineering-bs');
  assert.equal(d.program, 'electrical-engineering-bs');
  assert.deepEqual(d.programs, PLAN.programs);
  assert.equal(d.catalogYear, '2025-2026');
  assert.deepEqual(d.taken, ['MATH 1210', 'environmental-science-management-minor/choice:4']);
});

test('applyDoc: programs + catalog year come back; taken goes under the doc\'s major', () => {
  const s = { settings: { max: 16, summers: false, start: null, grades: true }, done: {}, grades: {}, plan: { programs: ['nursing-bs'], catalogYear: null } };
  applyDoc(s, { taken: ['ENVT 1110'], grades: {}, program: PLAN.programs[0], programs: PLAN.programs, catalogYear: '2025-2026' }, 'nursing-bs');
  assert.deepEqual(s.plan, PLAN);
  assert.deepEqual(s.done['electrical-engineering-bs'], ['ENVT 1110']);
  assert.ok(sameDoc(toDoc(s, 'electrical-engineering-bs'), { taken: ['ENVT 1110'], grades: {}, settings: s.settings, program: PLAN.programs[0], programs: PLAN.programs, catalogYear: '2025-2026' }));
});

test('applyDoc: an older doc (program only, no programs list) keeps working', () => {
  const s = { settings: {}, done: {}, grades: {} };
  applyDoc(s, { taken: ['MATH 1210'], program: 'ee-bs', catalogYear: '2025-2026' }, 'ee-bs');
  assert.deepEqual(s.plan.programs, ['ee-bs']);
  assert.equal(s.plan.catalogYear, '2025-2026');
  assert.deepEqual(s.done['ee-bs'], ['MATH 1210']);
});

test('mergeDocs: the account\'s programs win; a device-only choice is kept when the account has none', () => {
  const local = toDoc({ ...localState(), plan: { ...PLAN } }, 'electrical-engineering-bs');
  assert.deepEqual(mergeDocs(local, { taken: [], program: 'nursing-bs', programs: ['nursing-bs'] }).programs, ['nursing-bs']);
  const m = mergeDocs(local, { taken: ['MATH 1210'] });
  assert.deepEqual(m.programs, PLAN.programs);
  assert.equal(m.program, 'electrical-engineering-bs');
});

test('schedule preferences + chosen sections (settings.sched) go to the account and come back', () => {
  const sched = { prefs: { days: 'MTWR', after: '0900', before: null, gaps: true, rmp: true, mode: 'any', main: true, wait: false },
    terms: { 202720: { add: ['ENGL 2010'], drop: ['ECE 2260'], pin: { 'ECE 2250': '14874' }, crns: ['14874', '14869', '10355'] } } };
  const d = toDoc({ ...localState(), settings: { ...localState().settings, sched } }, 'ee-bs');
  assert.deepEqual(d.settings.sched, sched);
  const s = { settings: {}, done: {}, grades: {} };
  applyDoc(s, d, 'ee-bs');
  assert.deepEqual(s.settings.sched, sched);
});

test('semColors (Settings › Semester colors) syncs both ways, off included', () => {
  const d = toDoc({ settings: { max: 16, summers: false, start: null, grades: true, semColors: false }, done: {}, grades: {} }, 'ee-bs');
  assert.equal(d.settings.semColors, false);
  const s = { settings: { semColors: true }, done: {}, grades: {} };
  applyDoc(s, d, 'ee-bs');
  assert.equal(s.settings.semColors, false);
});

test('Profile name and flowchart box labels sync both ways', () => {
  const d = toDoc({ settings: { name: 'Tim Hadfield', labels: 'code' }, done: {}, grades: {} }, 'ee-bs');
  assert.equal(d.settings.name, 'Tim Hadfield');
  assert.equal(d.settings.labels, 'code');
  const s = { settings: { labels: 'both' }, done: {}, grades: {} };
  applyDoc(s, d, 'ee-bs');
  assert.equal(s.settings.name, 'Tim Hadfield');
  assert.equal(s.settings.labels, 'code');
});
﻿
test('moved classes + locked semesters (settings.moves / locks) sync both ways, and a reset reaches the other device', () => {
  const moves = { 'ee-bs': { 'ECE 2700': 'Spring 2028' } }, locks = { 'ee-bs': { 'Fall 2027': ['MATH 2210'] } };
  const d = toDoc({ settings: { moves, locks }, done: {}, grades: {} }, 'ee-bs');
  assert.deepEqual([d.settings.moves, d.settings.locks], [moves, locks]);
  const s = { settings: { moves: {}, locks: {} }, done: {}, grades: {} };
  applyDoc(s, d, 'ee-bs');
  assert.deepEqual([s.settings.moves, s.settings.locks], [moves, locks]);
  applyDoc(s, toDoc({ settings: { moves: {}, locks: {} }, done: {}, grades: {} }, 'ee-bs'), 'ee-bs');
  assert.deepEqual([s.settings.moves, s.settings.locks], [{}, {}]);
});

// ---------- edits made on two devices (mergeEdits) ----------
const D = (o = {}) => ({ taken: ['MATH 1210', 'ph:8', 'ph:8=DANC 1010'], grades: { 'MATH 1210': 'B' }, program: 'ee-bs', programs: ['ee-bs'], catalogYear: '2025-2026', ...o,
  settings: { max: 16, start: null, sched: { prefs: { days: 'MTWR' }, terms: { 202720: { add: ['ENGL 2010'], drop: [], pin: {}, crns: ['1', '2'] } } }, ...o.settings } });
test('mergeEdits: each side\'s own changes, removals too; the same thing changed on both: the last writer', () => {
  const b = D();
  const l = D({ taken: ['MATH 1210', 'ph:8', 'ph:8=ART 1010', 'ENGL 1010'], grades: { 'MATH 1210': 'A' }, settings: { max: 12, start: 'Fall 2027' } });
  const r = D({ taken: ['ph:8', 'ph:8=DANC 1010', 'PHYS 2210'], grades: { 'MATH 1210': 'B', 'PHYS 2210': 'C' }, settings: { max: 18 } });
  const m = mergeEdits(b, l, r);
  assert.deepEqual([...m.taken].sort(), ['ENGL 1010', 'PHYS 2210', 'ph:8', 'ph:8=ART 1010'], 'one class per box');
  assert.deepEqual(m.grades, { 'MATH 1210': 'A', 'PHYS 2210': 'C' });
  assert.equal(m.settings.start, 'Fall 2027');
  assert.equal(m.settings.max, 12);
  assert.equal(mergeEdits(b, l, r, 'remote').settings.max, 18);
  assert.ok(sameDoc(mergeEdits(b, b, r), r) && sameDoc(mergeEdits(b, l, b), l));
});
test('mergeEdits: a box removed on one device and refilled on the other stays, with its class', () => {
  const m = mergeEdits(D(), D({ taken: ['MATH 1210', 'ph:8', 'ph:8=ART 1010'] }), D({ taken: ['MATH 1210'] }));
  assert.deepEqual([...m.taken].sort(), ['MATH 1210', 'ph:8', 'ph:8=ART 1010']);
});
test('mergeEdits: a built schedule is one choice, never half of two; added classes join', () => {
  const at = (t) => D({ settings: { sched: { prefs: { days: 'MTWR' }, terms: { 202720: t } } } });
  const m = mergeEdits(at({ add: [], drop: [], pin: {}, crns: ['1', '2'] }), at({ add: ['A 1000'], drop: [], pin: {}, crns: ['3', '2'] }), at({ add: ['B 1000'], drop: [], pin: {}, crns: ['1', '4'] }));
  assert.deepEqual(m.settings.sched.terms[202720].crns, ['3', '2']);
  assert.deepEqual([...m.settings.sched.terms[202720].add].sort(), ['A 1000', 'B 1000']);
});
test('mergeEdits: a new major on one device takes the other\'s class changes, never its boxes', () => {
  const b = D(), nursing = D({ program: 'nursing-bs', programs: ['nursing-bs'], taken: ['MATH 1210', 'NURS 2300'], grades: { 'MATH 1210': 'B' } });
  const ee = D({ taken: ['MATH 1210', 'ph:8', 'ph:8=DANC 1010', 'ph:9', 'ENGL 1010'], grades: { 'MATH 1210': 'A', 'ph:9': 'A', 'ENGL 1010': 'A-' } });
  for (const m of [mergeEdits(b, nursing, ee), mergeEdits(b, ee, nursing)]) {
    assert.equal(m.program, 'nursing-bs');
    assert.deepEqual(m.programs, ['nursing-bs']);
    assert.deepEqual([...m.taken].sort(), ['ENGL 1010', 'MATH 1210', 'NURS 2300']);
    assert.deepEqual(m.grades, { 'MATH 1210': 'A', 'ENGL 1010': 'A-' });
  }
});
test('mergeEdits: minors added on both devices; a setting an older build doesn\'t know is not a removal', () => {
  const b = D({ settings: { credit: [{ id: 'AP Psychology', s: 3 }] } });
  const m = mergeEdits(b, D({ programs: ['ee-bs', 'a-minor'], settings: { credit: [{ id: 'AP Psychology', s: 3 }] } }), D({ programs: ['ee-bs', 'b-minor'] }));
  assert.deepEqual([...m.programs].sort(), ['a-minor', 'b-minor', 'ee-bs']);
  assert.equal(m.programs[0], 'ee-bs');
  assert.deepEqual(m.settings.credit, [{ id: 'AP Psychology', s: 3 }]);
});
test('write ids: a list this long says it forgot the oldest; an older build\'s plain time names none', () => {
  let ids = [];
  for (let i = 0; i < 70; i++) ids = addId(ids, 'w' + i);
  assert.ok(ids.length <= 30);
  assert.equal(ids[0], '?');
  assert.equal(ids.at(-1), 'w69');
  assert.deepEqual(idsOf({ taken: [], updatedAt: { seconds: 5 } }), ['?']);
  assert.deepEqual(idsOf(null), []);
});

// ---------- the first sign-in on a device with a guest's plan (mergeDocs) ----------
test('M4: a guest of another major gives the account its classes, never its boxes', () => {
  const nursing = { taken: ['BIOL 2320', 'MATH 1210', 'ph:3', 'ph:3=ART 1010', 'choice:4', 'a-minor/ph:1'], grades: { 'BIOL 2320': 'B', 'MATH 1210': 'C', 'ph:3': 'A' },
    settings: { src: { 'nursing-bs': { 'BIOL 2320': 'added' } }, moves: { 'nursing-bs': { 'NURS 2300': 'Fall 2027' } } }, program: 'nursing-bs', programs: ['nursing-bs', 'a-minor'], catalogYear: null };
  const ee = { taken: ['MATH 1210', 'ph:8'], grades: { 'MATH 1210': 'A' }, settings: { max: 12, moves: { 'ee-bs': { 'ECE 2700': 'Fall 2027' } } }, program: 'ee-bs', programs: ['ee-bs'], catalogYear: '2026-2027' };
  const m = mergeDocs(nursing, ee);
  assert.deepEqual([...m.taken].sort(), ['BIOL 2320', 'MATH 1210', 'ph:8']);
  assert.deepEqual(m.grades, { 'MATH 1210': 'A', 'BIOL 2320': 'B' });
  assert.deepEqual(m.programs, ['ee-bs']);
  assert.deepEqual(m.settings.moves, { 'nursing-bs': { 'NURS 2300': 'Fall 2027' }, 'ee-bs': { 'ECE 2700': 'Fall 2027' } }, 'both plans keep their moves');
});
test('M4: the guest\'s schedule, moves, locks, sources, tries and tracks join the account\'s; the account wins on the same thing', () => {
  const t = (o) => ({ add: [], drop: [], pin: {}, crns: [], ...o });
  const guest = D({ settings: { max: 18, sched: { prefs: { days: 'MW' }, terms: { 202720: t({ add: ['ART 1010'], pin: { 'ART 1010': '9', 'ENGL 2010': '8' }, crns: ['8', '9'] }), 202740: t({ add: ['ECE 2700'] }) } },
    moves: { 'ee-bs': { 'ECE 2700': 'Fall 2027', 'ECE 3300': 'Fall 2028' } }, locks: { 'ee-bs': { 'Fall 2027': ['ECE 2700', 'MATH 2210'], 'Spring 2028': ['ECE 3300'] } },
    src: { 'ee-bs': { 'MATH 1210': 'added', 'ART 1010': 'added' } }, hypo: { 'ee-bs': { add: ['CS 1400'], del: [] } }, hgrade: { 'ee-bs': { 'CS 1400': 'B', 'ECE 2700': 'C' } }, tracks: { 'ee-bs': { 'choice:1': 'Power' } } } });
  const acct = D({ settings: { max: 12, sched: { prefs: { days: 'TR' }, terms: { 202720: t({ add: ['ENGL 2010'], pin: { 'ENGL 2010': '1' }, crns: ['1'] }) } },
    moves: { 'ee-bs': { 'ECE 3300': 'Spring 2028' } }, locks: { 'ee-bs': { 'Spring 2028': ['MATH 2210'] } }, src: { 'ee-bs': { 'MATH 1210': 'audit' } }, hgrade: { 'ee-bs': { 'CS 1400': 'A' } } } });
  const s = mergeDocs(guest, acct).settings;
  assert.equal(s.max, 12);
  assert.deepEqual(s.sched.prefs, { days: 'TR' });
  assert.deepEqual([...s.sched.terms[202720].add].sort(), ['ART 1010', 'ENGL 2010']);
  assert.deepEqual(s.sched.terms[202720].pin, { 'ENGL 2010': '1', 'ART 1010': '9' });
  assert.deepEqual(s.sched.terms[202720].crns, ['1']);
  assert.deepEqual(s.sched.terms[202740].add, ['ECE 2700']);
  assert.deepEqual(s.moves['ee-bs'], { 'ECE 2700': 'Fall 2027', 'ECE 3300': 'Spring 2028' });
  assert.deepEqual(s.locks['ee-bs'], { 'Fall 2027': ['ECE 2700'], 'Spring 2028': ['MATH 2210', 'ECE 3300'] }, 'a class is locked in one semester only');
  assert.deepEqual(s.src['ee-bs'], { 'MATH 1210': 'audit', 'ART 1010': 'added' });
  assert.deepEqual(s.hypo['ee-bs'], { add: ['CS 1400'], del: [] });
  assert.deepEqual(s.hgrade['ee-bs'], { 'CS 1400': 'A', 'ECE 2700': 'C' });
  assert.deepEqual(s.tracks['ee-bs'], { 'choice:1': 'Power' });
});
test('mergeDocs: a box both filled holds one class, the account\'s', () => {
  assert.deepEqual([...mergeDocs(D({ taken: ['ph:8', 'ph:8=ART 1010'] }), D()).taken].sort(), ['MATH 1210', 'ph:8', 'ph:8=DANC 1010']);
});
test('mergeEdits: the same class locked in two semesters on two devices ends up in one', () => {
  const at = (l) => D({ settings: { locks: { 'ee-bs': l } } });
  const m = mergeEdits(at({ 'Fall 2027': ['A', 'B'] }), at({ 'Spring 2028': ['A'], 'Fall 2027': ['B'] }), at({ 'Fall 2028': ['A'], 'Fall 2027': ['B', 'C'] }));
  assert.deepEqual(m.settings.locks['ee-bs'], { 'Fall 2027': ['B', 'C'], 'Spring 2028': ['A'] });
  const gone = mergeEdits(at({ 'Fall 2027': ['A'], 'Fall 2028': ['Z'] }), at({ 'Fall 2028': ['Z'] }), at({ 'Fall 2027': ['A'], 'Fall 2028': ['Z', 'Y'] }));
  assert.deepEqual(gone.settings.locks['ee-bs'], { 'Fall 2028': ['Z', 'Y'] }, 'an unlocked semester stays unlocked');
});
test('M1: a catalog year from the account is the plan\'s year, not a sign that an audit was read', () => {
  const laptop = { settings: {}, done: {}, grades: {}, plan: { programs: ['ee-bs'], catalogYear: '2025-2026' } };
  applyDoc(laptop, toDoc({ settings: {}, done: {}, grades: {}, plan: { programs: ['ee-bs'], catalogYear: '2026-2027' }, audit: { 'ee-bs': { catalogYear: '2025-2026' } } }, 'ee-bs'), 'ee-bs');
  assert.equal(laptop.plan.catalogYear, '2026-2027');
  assert.equal(laptop.audit?.['ee-bs'], undefined);
  // classes from an audit on the other device: this one has it too
  applyDoc(laptop, toDoc({ settings: { src: { 'ee-bs': { 'MATH 1210': 'audit' } } }, done: {}, grades: {}, plan: { programs: ['ee-bs'], catalogYear: '2026-2027' } }, 'ee-bs'), 'ee-bs');
  assert.equal(laptop.audit['ee-bs'].catalogYear, '2026-2027');
});

// ---------- outside credit scores on the first sign-in ----------
const withCredit = (credit) => ({ taken: [], grades: {}, settings: { max: 16, ...(credit === undefined ? {} : { credit }) }, program: 'ee-bs', programs: ['ee-bs'], catalogYear: null });
const merged = (a, b) => mergeDocs(withCredit(a), withCredit(b)).settings.credit;
test('mergeDocs: scores from both, one row per exam, the account’s wins; nothing else about settings changes', () => {
  const bc = { id: 'AP Calculus BC', s: 4 }, psy = { id: 'AP Psychology', s: 3 };
  assert.deepEqual(merged([psy], [bc]), [bc, psy]);
  assert.deepEqual(merged([{ ...bc, s: 5 }, psy], [bc]), [bc, psy]);
  assert.deepEqual(merged([bc], []), [bc]);
  assert.deepEqual(merged([bc], undefined), [bc]);
  assert.deepEqual(merged([], [bc]), [bc]);
  assert.deepEqual(merged(undefined, [bc]), [bc]);
  assert.equal(merged(undefined, undefined), undefined);
  // rows normEntries drops are never saved, and can't push out the account's rows
  assert.deepEqual(merged([{ id: '', s: 1 }, { id: 'AP X' }, null, 7, { ...psy, extra: 1 }], [bc, { id: 'AP Y', s: 'a' }]), [bc, psy]);
  const many = Array.from({ length: 500 }, (_, i) => ({ id: `AP ${i}`, s: 3 }));
  assert.deepEqual(merged(many, [bc])[0], bc);
  assert.ok(merged(many, [bc]).length < 500);
  assert.equal(mergeDocs({ ...withCredit([bc]), settings: { max: 9, credit: [bc] } }, withCredit([])).settings.max, 16);
  // an account with no settings saved
  assert.deepEqual(mergeDocs(withCredit([bc]), { taken: [], settings: {} }).settings, { max: 16, credit: [bc] });
});
test('pull and live updates still replace: a removal reaches the other device', () => {
  const s = { settings: { credit: [{ id: 'AP Calculus BC', s: 4 }] }, done: {}, grades: {} };
  applyDoc(s, withCredit([]), 'ee-bs');
  assert.deepEqual(s.settings.credit, []);
});
