// Difficulty balance over EVERY program file: spreading the hard classes keeps every rule and costs nothing.
// Run: node --test tests/balance-all.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makePlan, moveOptions, termIndex } from '../js/planner.js';
import { isHard, hardIn, classLoad } from '../js/difficulty.js';
import { buildDifficulty } from '../scripts/build-difficulty.mjs';
import { allPrograms, checkPlan, START } from './lib/plans.mjs';

const DATA = JSON.parse(readFileSync(new URL('../data/difficulty.json', import.meta.url), 'utf8'));
const hard = (it, partners) => isHard(it, DATA, partners);
const counts = (p) => p.semesters.map((s) => hardIn(s, p, DATA).length);
const peak = (p) => Math.max(0, ...counts(p));
const light = (p) => p.semesters.slice(0, -1).filter((s) => s.credits < 12 && !s.term.startsWith('Summer')).length;
const at = (t) => { const [s, y] = t.split(' '); return termIndex({ season: s, year: +y }); };
const ids = (p, term) => (p.semesters.find((s) => s.term === term)?.items || []).map((x) => x.id).sort();
let better = 0, heavyBefore = 0, heavyAfter = 0;

function same(plain, p, model, cap, taken, what) {
  const was = checkPlan(model, plain, cap, taken);
  // (classes taken together that are more than the limit, which the plan says: they may sit in another semester)
  const sets = p.warnings.map((w) => /taken together, (\d+) credits/.exec(w)?.[1]).filter(Boolean);
  const said = (x) => sets.includes(/: (\d+) credits > cap/.exec(x)?.[1]);
  assert.deepEqual(checkPlan(model, p, cap, taken).filter((x) => !was.includes(x) && !said(x)), [], what);
  assert.ok(peak(p) <= peak(plain), `${what}: hardest semester ${peak(p)} <= ${peak(plain)}`);
  if (plain.graduation) assert.ok(at(p.graduation) <= at(plain.graduation), `${what}: graduates ${p.graduation}, was ${plain.graduation}`);
  assert.ok(light(p) <= light(plain), `${what}: part-time semesters`);
  assert.equal(p.creditsLeft, plain.creditsLeft, what);
  assert.deepEqual(p.warnings, plain.warnings, what);
  assert.deepEqual(p.unmet, plain.unmet, what);
}
allPrograms().forEach((f, n) => test(`balance: ${f.key}`, () => {
  const model = f.model();
  const opts = { start: START, maxCredits: [16, 15, 18, 12][n % 4], summers: n % 3 === 0 };
  const taken = new Set();
  // every other program: the first two semesters already taken
  if (n % 2) for (const s of makePlan(model, taken, opts).semesters.slice(0, 2)) for (const it of s.items) (it.kind === 'placeholder' || it.kind === 'choice' ? [] : it.codes || []).forEach((c) => taken.add(c));
  const plain = makePlan(model, taken, opts);
  const p = makePlan(model, taken, { ...opts, hard });
  same(plain, p, model, opts.maxCredits, taken, 'plan');
  if (JSON.stringify(counts(p)) !== JSON.stringify(counts(plain))) better++;
  heavyBefore += counts(plain).filter((k) => k >= 2).length; heavyAfter += counts(p).filter((k) => k >= 2).length;
  if (p.semesters.length < 2) return;
  // locked: exactly those classes stay
  const sem = p.semesters[n % p.semesters.length];
  const locks = { [sem.term]: sem.items.map((x) => x.id) };
  const l0 = makePlan(model, taken, { ...opts, locks }), l = makePlan(model, taken, { ...opts, locks, hard });
  same(l0, l, model, opts.maxCredits, taken, 'locked');
  if (!l.unmet.length) assert.deepEqual(ids(l, sem.term), ids(p, sem.term), `${sem.term} is locked`);
  // moved: it lands where the sheet says it can (every program gets one move)
  const all = p.semesters.flatMap((s) => s.items), it = all[(n * 7) % all.length];
  const to = moveOptions(model, taken, { ...opts, hard }, it.id, p).filter((o) => o.ok && !o.here)[n % 3];
  if (!to) return;
  const moves = { [it.id]: to.term };
  const m0 = makePlan(model, taken, { ...opts, moves }), m = makePlan(model, taken, { ...opts, moves, hard });
  same(m0, m, model, opts.maxCredits, taken, 'moved');
  assert.ok(ids(m, to.term).includes(it.id), `${it.id} in ${to.term}`);
  assert.ok(at(m.graduation) <= at(to.graduation), 'graduation as the sheet said');
}));
test('it does spread them: fewer heavy semesters overall', () => {
  assert.ok(better > 40, `${better} plans changed`);
  assert.ok(heavyAfter < heavyBefore, `heavy semesters ${heavyBefore} -> ${heavyAfter}`);
  console.log(`# heavy semesters ${heavyBefore} -> ${heavyAfter}, ${better} plans spread`);
});

test('what counts as hard: rating, lab, upper level', () => {
  const d = { courses: { 'AA 1000': { d: 4.1 }, 'AA 1010': { d: 3.5 }, 'AA 1020': { d: 3.5, lab: 1 }, 'AA 3000': { d: 3.4 }, 'AA 3010': { lab: 1 }, 'AA 1030': { d: 3.6 }, 'AA 1035': { lab: 1 } } };
  const c = (code, credits = 3) => ({ kind: 'course', code, credits });
  const pts = (...a) => classLoad(c(...a), d).points;
  assert.deepEqual([pts('AA 1000'), pts('AA 1010'), pts('AA 1020'), pts('AA 3000'), pts('AA 3010'), pts('ZZ 1000')], [2, 1, 2, 1, 2, 0]);
  assert.equal(classLoad(c('AA 1030'), d, [c('AA 1035', 1)]).points, 2, 'its separate 1-credit lab counts on the lecture');
  assert.equal(pts('AA 1035', 1), 0, 'a 1-credit lab is not a hard class itself');
  assert.equal(classLoad({ kind: 'placeholder', credits: 3 }, d).points, 0);
  assert.equal(classLoad(c('AA 1000'), null).points, 0, 'no data, no claim');
});
test('build: weighted by sections, left out under 10 ratings, lab from the section type', () => {
  const s = (num, instr, kind = 'Regular Class without Lab') => ({ subj: 'AA', num, instr, kind });
  const out = buildDifficulty([{ termName: 'T', sections: [s('1000', 'X'), s('1000', 'X'), s('1000', 'Y'), s('1010', 'Y'), s('1020', 'Z', 'Laboratory')] }], { fetched: '2026-12-01', profs: { X: { d: 4, n: 20 }, Y: { d: 1, n: 5 } } });
  assert.deepEqual(out.courses, { 'AA 1000': { d: 3, n: 25 }, 'AA 1020': { lab: 1 } });
});
