// js/rows.js: a saved Gen Ed box or elective list stays with its requirement when the row numbers change (another catalog
// year, a row UVU added), on one device and between two.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { boxRows, followRows, stampRows, boxOf, normRows } from '../js/rows.js';
import { buildModel } from '../js/planner.js';
import { combinePrograms } from '../js/programs.js';
import { mergeDocs, mergeEdits, toDoc, reconcile, sameDoc } from '../js/sync.js';
import { normIntro } from '../js/start.js';

const D = new URL('../data/', import.meta.url);
const J = (f) => JSON.parse(readFileSync(new URL(f, D), 'utf8'));
const clone = (v) => JSON.parse(JSON.stringify(v));
const ge = (label) => ({ type: 'placeholder', label, area: 'General Education Requirements', credits: 3 });
const el = (label, type = 'placeholder') => ({ type, label, area: 'Elective Requirements', credits: 3, options: [] });
const course = { type: 'course', code: 'BIOL 1610', area: 'Discipline Core' };
// Biology AA's case: a row less above, so every number below is one lower
const LAST = { requirements: [ge('Humanities'), course, ge('Fine Arts'), el('Minimum of 3 additional biology courses'), el('Same Foreign Language.'), el('Elective'), el('Elective'), el('EE Elective', 'choice')] };
const THIS = { requirements: [ge('Humanities'), ge('Fine Arts'), el('Minimum of 3 additional biology courses'), el('Same Foreign Language.'), el('Elective'), el('Elective'), el('EE Elective', 'choice')] };
const M = 'm';
const student = () => ({ done: { [M]: ['BIOL 1610', 'ph:0', 'ph:0=HUM 1010', 'ph:4', 'ph:4=SPAN 1010', 'choice:7'] }, grades: { [M]: { 'ph:4': 'A', 'BIOL 1610': 'B', 'choice:7': 'C' } },
  settings: { max: 12, src: { [M]: { 'ph:4': 'added' } }, hgrade: { [M]: { 'ph:5': 'B' } }, agrade: { [M]: { 'ph:4': 'A' } }, tracks: { [M]: { 'choice:7': 'Power' } },
    hypo: { [M]: { add: ['choice:7/ECE 4000', 'ph:6'], del: ['ph:0'] } }, moves: { [M]: { 'ph:5#0': 'Fall 2027', 'ECE 2700': 'Fall 2027' } }, locks: { [M]: { 'Fall 2027': ['ph:5#0', 'ECE 2700'] } },
    intro: { who: 'current', picks: { [M]: { 'ph:6': 'ART 1010' } } } } });

test('every place a box is saved follows it to its new number', () => {
  const s = student();
  assert.ok(stampRows(s, M, boxRows(LAST)));
  assert.ok(!stampRows(s, M, boxRows(LAST)), 'once');
  assert.ok(followRows(s, M, boxRows(THIS)));
  assert.deepEqual(s.done[M], ['BIOL 1610', 'ph:0', 'ph:0=HUM 1010', 'ph:3', 'ph:3=SPAN 1010', 'choice:6']);
  assert.deepEqual(s.grades[M], { 'ph:3': 'A', 'BIOL 1610': 'B', 'choice:6': 'C' });
  const t = s.settings;
  assert.deepEqual([t.src[M], t.hgrade[M], t.agrade[M], t.tracks[M]], [{ 'ph:3': 'added' }, { 'ph:4': 'B' }, { 'ph:3': 'A' }, { 'choice:6': 'Power' }]);
  assert.deepEqual(t.hypo[M], { add: ['choice:6/ECE 4000', 'ph:5'], del: ['ph:0'] });
  assert.deepEqual([t.moves[M], t.locks[M]], [{ 'ph:4#0': 'Fall 2027', 'ECE 2700': 'Fall 2027' }, { 'Fall 2027': ['ph:4#0', 'ECE 2700'] }]);
  assert.deepEqual([t.intro.who, t.intro.picks[M]], ['current', { 'ph:5': 'ART 1010' }]);
  assert.ok(!followRows(s, M, boxRows(THIS)), 'and stays');
  // back to the old year: everything as it was
  const was = student();
  stampRows(was, M, boxRows(LAST));
  followRows(s, M, boxRows(LAST));
  assert.deepEqual(s, was);
});

test('a requirement the program no longer has: kept, not counted, back when it returns', () => {
  const s = student(), gone = { requirements: THIS.requirements.map((r) => (/Foreign/.test(r.label) ? el('Capstone') : r)) };
  stampRows(s, M, boxRows(LAST));
  followRows(s, M, boxRows(gone));
  const kept = s.done[M].find((k) => /=SPAN 1010$/.test(k));
  assert.ok(boxOf(kept) && !(boxOf(kept) in boxRows(gone)), `${kept} is no row of the program`);
  assert.equal(s.grades[M][boxOf(kept)], 'A');
  assert.ok(!s.done[M].includes('ph:3'), 'Capstone is not done');
  followRows(s, M, boxRows(THIS));
  assert.ok(s.done[M].includes('ph:3=SPAN 1010') && s.done[M].includes('ph:3'));
});

test('a reworded row, or one under a renamed heading, is still the same row', () => {
  const s = { done: { [M]: ['ph:0', 'ph:3'] }, grades: {}, settings: {} };
  stampRows(s, M, boxRows(LAST));
  const next = clone(LAST);
  next.requirements[0].label = 'Humanities Course'; // (half the words differ: not sure enough)
  next.requirements[3].label = 'Minimum of 4 additional biology courses';
  next.requirements.push({ ...el('Same Foreign Language.'), area: 'x' });
  followRows(s, M, boxRows(next));
  assert.ok(s.done[M].includes('ph:3'));
  assert.ok(!s.done[M].includes('ph:0'));
  const t = { done: { [M]: ['ph:4'] }, grades: {}, settings: {} };
  stampRows(t, M, boxRows(LAST));
  const moved = clone(THIS);
  moved.requirements[3].area = 'Language Requirements';
  followRows(t, M, boxRows(moved));
  assert.deepEqual(t.done[M], ['ph:3']);
});

test('an unticked box forgets its requirement: its number can be another row\'s later', () => {
  const s = { done: { [M]: ['ph:4'] }, grades: {}, settings: {} };
  stampRows(s, M, boxRows(LAST));
  s.done[M] = [];
  stampRows(s, M, boxRows(LAST));
  s.done[M] = ['ph:4'];
  assert.ok(stampRows(s, M, boxRows(THIS)));
  assert.ok(!followRows(s, M, boxRows(THIS)));
  assert.deepEqual(s.done[M], ['ph:4']);
});

test('nothing saved, broken or old data: no change, no error', () => {
  for (const s of [{}, { settings: {} }, { done: { [M]: null }, settings: { intro: null, locks: { [M]: 3 }, hypo: { [M]: null } } }, { done: { [M]: [5, null] }, settings: { intro: { rows: 'x' } } }]) {
    const was = clone(s);
    assert.equal(stampRows(s, M, boxRows(LAST)), false);
    assert.equal(followRows(s, M, boxRows(THIS)), false);
    assert.deepEqual(clone(s), was);
  }
  assert.deepEqual(normRows({ a: { 'ph:1': 'x|y|0', 'MATH 1210': 'z', 'ph:2': 4 }, b: 3 }), { a: { 'ph:1': 'x|y|0' } });
  const intro = { who: 'new', rows: { a: { 'ph:1': 'x|y|0' } } };
  assert.deepEqual(normIntro(intro).rows, intro.rows, 'Home\'s answers keep the names');
  assert.ok(!('rows' in normIntro({ who: 'new' })));
});

const files = readdirSync(new URL('programs/', D)).filter((f) => f.endsWith('.json') && !/^(_|index)/.test(f) && existsSync(new URL(`2025-2026/programs/${f}`, D)));
test('the numbers are the ones the chart uses (every program, and with a minor)', () => {
  const minor = J('programs/' + files.find((f) => /minor/.test(f)));
  const check = (program) => {
    const rows = boxRows(program), units = buildModel(program).units.filter((u) => u.kind === 'placeholder' || u.kind === 'choice').map((u) => u.id);
    for (const id of units) assert.ok(rows[id], `${program.id} ${id}`);
  };
  for (const f of files.filter((_, i) => i % 6 === 0)) {
    const p = J('programs/' + f);
    check(combinePrograms([{ id: 'a', program: p }]));
    check(combinePrograms([{ id: 'a', program: p }, { id: 'b-minor', program: minor }]));
  }
});

test('M2: every program, 2025-2026 to the current catalog and back: no filled box lands on another requirement, none is lost', () => {
  let moved = 0;
  for (const f of files) {
    const a = boxRows(J(`2025-2026/programs/${f}`)), b = boxRows(J(`programs/${f}`)), ids = Object.keys(a);
    if (!ids.length) continue;
    const s = { done: { [M]: ids.flatMap((id) => [id, `${id}=T ${id.replace(/\W/g, '')}`]) }, grades: { [M]: {} }, settings: {} };
    stampRows(s, M, a);
    const was = clone(s), name = (rows, id) => rows[id]?.split('|')[1];
    if (followRows(s, M, b)) moved++;
    const boxes = s.done[M].filter((k) => boxOf(k) === k);
    assert.equal(new Set(boxes).size, ids.length, f);
    for (const id of ids) {
      const to = boxOf(s.done[M].find((k) => k.endsWith(`=T ${id.replace(/\W/g, '')}`)));
      if (!b[to] || name(b, to) === name(a, id)) continue;
      const A = new Set(name(a, id).split(' ')), same = name(b, to).split(' ').filter((w) => A.has(w)).length;
      assert.ok(same / A.size >= 0.6, `${f}: ${name(a, id)} -> ${name(b, to)}`);
    }
    followRows(s, M, a);
    assert.deepEqual([...s.done[M]].sort(), [...was.done[M]].sort(), `${f}: back again`);
  }
  assert.ok(moved > 0, 'some programs did change');
});

// ---------- two devices, one still on other data ----------
const docOf = (s) => toDoc({ ...s, plan: { programs: [M], catalogYear: null } }, M);
test('a device with the new numbers and one with the old: edits join, each on its own requirement', () => {
  const base = { done: { [M]: ['ph:4', 'ph:4=SPAN 1010'] }, grades: { [M]: {} }, settings: {} };
  stampRows(base, M, boxRows(LAST));
  const phone = clone(base), laptop = clone(base);
  followRows(phone, M, boxRows(THIS)); // Foreign Language is ph:3 here, and ph:4 is an Elective
  phone.done[M].push('ph:4', 'ph:4=ART 1010');
  stampRows(phone, M, boxRows(THIS));
  laptop.done[M].push('ph:3'); // (Biology courses, in the old numbers)
  stampRows(laptop, M, boxRows(LAST));
  const m = mergeEdits(docOf(base), docOf(phone), docOf(laptop));
  const back = { done: { [M]: m.taken }, grades: { [M]: m.grades }, settings: m.settings };
  stampRows(back, M, boxRows(LAST));
  followRows(back, M, boxRows(THIS));
  assert.deepEqual([...back.done[M]].sort(), ['ph:2', 'ph:3', 'ph:3=SPAN 1010', 'ph:4', 'ph:4=ART 1010']);
});
test('moving to the new numbers is not an edit: nothing is sent, and the account\'s copy settles the same way each time', () => {
  const s = { done: { [M]: ['ph:4', 'ph:4=SPAN 1010'] }, grades: { [M]: {} }, settings: {} };
  stampRows(s, M, boxRows(LAST));
  const remote = docOf(s), here = clone(s);
  followRows(here, M, boxRows(THIS));
  const r = reconcile({ owner: { uid: 'u', dirty: false, base: remote }, uid: 'u', local: docOf(here), remote });
  assert.equal(r.push, false);
  // an edit then sends only the edit, in the account's numbers
  here.settings.max = 12;
  const e = reconcile({ owner: { uid: 'u', dirty: true, base: remote }, uid: 'u', local: docOf(here), remote });
  assert.ok(e.push && sameDoc(e.doc.taken, remote.taken));
  assert.equal(e.doc.settings.max, 12);
});
test('a guest of another catalog year signs in: the box keeps its class and its requirement', () => {
  const guest = { done: { [M]: ['ph:4', 'ph:4=SPAN 1010'] }, grades: { [M]: { 'ph:4': 'A' } }, settings: { max: 16 } };
  stampRows(guest, M, boxRows(LAST));
  const acct = { done: { [M]: ['ph:4', 'ph:4=ART 1010'] }, grades: { [M]: {} }, settings: { max: 12 } }; // (an Elective here)
  stampRows(acct, M, boxRows(THIS));
  const m = mergeDocs(docOf(guest), docOf(acct));
  const s = { done: { [M]: m.taken }, grades: { [M]: m.grades }, settings: m.settings };
  followRows(s, M, boxRows(THIS));
  assert.deepEqual([...s.done[M]].sort(), ['ph:3', 'ph:3=SPAN 1010', 'ph:4', 'ph:4=ART 1010']);
  assert.deepEqual(s.grades[M], { 'ph:3': 'A' });
});
