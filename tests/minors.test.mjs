// Close to a minor: every minor of both catalog years against every major's plan, checked against an independent count
// made straight from the catalog data files. Run: node --test tests/minors.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makePlan } from '../js/planner.js';
import { minorLeft, closeMinors, countedClasses, CLOSE } from '../js/minors.js';
import { buildMinors, text } from '../scripts/build-minors.mjs';
import { allPrograms, START } from './lib/plans.mjs';

const ROOT = new URL('../data/', import.meta.url);
const read = (f) => JSON.parse(readFileSync(new URL(f, ROOT), 'utf8'));
const lf = (f) => readFileSync(new URL(f, ROOT), 'utf8').replace(/\r\n/g, '\n');

for (const dir of ['', '2025-2026/']) test(`data/${dir}minors.json is up to date (node scripts/build-minors.mjs)`, () => {
  const d = buildMinors(dir);
  assert.ok(d.minors.length > 80);
  assert.equal(lf(`${dir}minors.json`), text(d));
});

// An independent count from the program file itself: required classes nobody has taken, and for each list the number
// still to take (a class that a requirement or an earlier list used can't fill a later one).
function byHand(raw, have) {
  const courses = raw.courses || {}, used = new Set();
  let classes = 0, check = 0;
  for (const r of raw.requirements) if (r.type === 'course') {
    const all = [r.code, ...(r.alts || [])], got = all.find((c) => have.has(c));
    if (got) used.add(got); else classes++;
  }
  const required = new Set(raw.requirements.filter((r) => r.type === 'course').flatMap((r) => [r.code, ...(r.alts || [])]));
  for (const r of raw.requirements) {
    if (r.type === 'placeholder') { check++; continue; }
    if (r.type !== 'choice') continue;
    const opts = r.options.filter((o) => !o.codes.every((c) => required.has(c)));
    const list = opts.length ? opts : r.options;
    const cr = (o) => o.credits ?? courses[o.codes[0]]?.credits ?? 3;
    let need = r.pick?.credits ?? r.pick?.count ?? 1;
    const left = [];
    for (const o of list) {
      const done = o.codes.every((c) => have.has(c)) || ((o.alts || []).length > 0 && (o.codes.length === 1 ? o.alts.some((c) => have.has(c)) : o.alts.every((c) => have.has(c))));
      if (done && need > 0 && ![...o.codes, ...(o.alts || [])].some((c) => used.has(c))) { need -= r.pick?.credits ? cr(o) : 1; [...o.codes, ...(o.alts || [])].filter((c) => have.has(c)).forEach((c) => used.add(c)); }
      else if (!done) left.push(cr(o));
    }
    if (need <= 0) continue;
    if (!r.pick?.credits) { classes += need; continue; }
    left.sort((a, b) => b - a);
    for (const c of left) { if (need <= 0) break; need -= c; classes++; }
  }
  return { classes, check };
}
const programs = allPrograms();
const minorsOf = { '': read('minors.json').minors, '2025-2026/': read('2025-2026/minors.json').minors };
const raws = { '': {}, '2025-2026/': {} };
for (const dir of ['', '2025-2026/']) for (const m of minorsOf[dir]) raws[dir][m.id] = read(`${dir}programs/${m.id}.json`);

test('every minor, nothing taken: the count matches the catalog file counted by hand', () => {
  for (const dir of ['', '2025-2026/']) for (const m of minorsOf[dir]) {
    const got = minorLeft(m, new Set()), hand = byHand(raws[dir][m.id], new Set());
    if (!got.need.some((x) => x.kind === 'check' && m.units.some((u) => u.kind === 'choice' && u.label === x.label))) assert.equal(got.need.reduce((a, x) => a + (x.kind === 'course' ? 1 : x.kind === 'choice' ? x.n : 0), 0), hand.classes, `${dir}${m.id}`);
    assert.equal(got.need.filter((x) => x.kind === 'check' && m.units.some((u) => u.kind === 'placeholder' && u.label === x.label)).length, hand.check, `${dir}${m.id}`);
  }
});

let pairs = 0, close = 0;
for (const f of programs.filter((p) => /-(bs|ba|bfa|bm|bas|baa|bsw|as|aa|aas)$/.test(p.id))) test(`minors near ${f.key}`, () => {
  const dir = f.key.startsWith('current') ? '' : '2025-2026/';
  const model = f.model();
  const plan = makePlan(model, new Set(), { start: START, maxCredits: 16 });
  const have = countedClasses(new Set(['ph:3', 'choice:1']), plan);
  assert.ok(![...have].some((c) => c.includes(':')));
  const list = closeMinors(minorsOf[dir], have, { programs: [f.id], names: [model.program.name] });
  for (const m of minorsOf[dir]) {
    const x = minorLeft(m, have), hand = byHand(raws[dir][m.id], have);
    pairs++;
    const mine = x.need.reduce((a, r) => a + (r.kind === 'course' || r.kind === 'choice' ? (r.kind === 'course' ? 1 : r.n) : 0), 0);
    // never says fewer are left than a plain count of the catalog's own list does
    if (!x.need.some((r) => r.kind === 'check')) assert.equal(mine, hand.classes, `${m.id} for ${f.id}`);
    // taking exactly what it lists finishes everything it can check
    const after = new Set(have);
    for (const r of x.need) { if (r.kind === 'course' || r.kind === 'first') after.add(r.codes[0]); if (r.kind === 'choice') r.picks.forEach((o) => o.codes.forEach((c) => after.add(c))); }
    assert.deepEqual(minorLeft(m, after).need.filter((r) => r.kind !== 'check'), [], `${m.id} for ${f.id}: finished after what it lists`);
  }
  for (const c of list) {
    close++;
    assert.ok(c.classes <= CLOSE && c.minor.id !== f.id);
    assert.equal(c.classes, minorLeft(c.minor, have).classes);
  }
  for (let i = 1; i < list.length; i++) assert.ok(list[i - 1].classes <= list[i].classes);
});
test('coverage', () => { assert.ok(pairs > 15000, `${pairs} pairs`); assert.ok(close > 100, `${close} close`); console.log(`# ${pairs} major x minor pairs, ${close} close`); });

test('a requirement in words is never counted as done', () => {
  const math = minorsOf[''].find((m) => m.id === 'mathematics-minor');
  const have = new Set(['MATH 1210', 'MATH 1220', 'MATH 2210', 'MATH 2270', 'MATH 2280', 'MATH 3210', 'MATH 3300']);
  const x = minorLeft(math, have);
  assert.deepEqual(x.need.map((r) => [r.kind, r.n, r.credits]), [['check', 2, 6]]);
});
test("a class below the minor's minimum grade is not counted", () => {
  const m = { id: 'x-minor', name: 'X, Minor', units: [{ id: 'AA 1000', kind: 'course', code: 'AA 1000', codes: ['AA 1000'], label: 'AA 1000', credits: 3, minGrade: 'C-' }] };
  const have = new Set(['AA 1000']);
  assert.equal(minorLeft(m, have, () => false).classes, 1);
  assert.equal(minorLeft(m, have, () => true).classes, 0);
});
test("the major's own subject and chosen minors are left out", () => {
  const ms = minorsOf[''];
  const ee = closeMinors(ms, new Set(), { programs: ['mathematics-minor'], names: ['Electrical Engineering, B.S.'], limit: 99 }).map((x) => x.minor.id);
  assert.ok(!ee.includes('electrical-engineering-minor') && !ee.includes('mathematics-minor') && ee.includes('physics-minor'));
});
