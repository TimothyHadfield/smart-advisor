// Run: node --test tests/moves-all.test.mjs
// Move a class / lock a semester, over EVERY program in both catalog years:
//   - every semester the Move sheet offers really holds the class, with prereqs, coreqs, seasons, credits and units intact
//   - moves nobody offered (random terms, so usually impossible) never bend a rule: they hold or they are reported
//   - locking a semester changes nothing; a move made afterwards leaves the locked semester exactly as it was
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makePlan, moveOptions } from '../js/planner.js';
import { offeredIn, seasonTable } from '../js/rules.js';
import { allPrograms, checkPlan, START, SEASONS } from './lib/plans.mjs';
import { wholeBlock } from './lib/order.mjs';

const table = seasonTable(SEASONS);
let seed = 7;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
const ids = (s) => s.items.map((x) => x.id).sort();
const place = (p, id) => p.semesters.find((s) => s.items.some((x) => x.id === id))?.term;
const sizeOK = (model, p) => p.semesters.every((s) => !s.term.startsWith('Summer') || s.credits <= 9 || s.items.length === 1 || wholeBlock(model, s));

// seasons too (checkPlan has the rest); a class the plan without moves also puts off-season is not the move's doing
function check(model, p, base, what) {
  // (classes taken together that are more than the limit, which the plan says: they may sit in another semester)
  const sets = p.warnings.map((w) => /taken together, (\d+) credits/.exec(w)?.[1]).filter(Boolean);
  const said = (x) => sets.includes(/: (\d+) credits > cap/.exec(x)?.[1]);
  const probs = checkPlan(model, p, base.cap, base.taken).filter((x) => !base.probs.includes(x) && !said(x));
  for (const s of p.semesters) for (const it of s.items) {
    const codes = it.kind === 'course' ? model.byCode[it.code]?.codes || [it.code] : it.kind === 'option' ? it.codes : [];
    if (codes.length && !offeredIn(table, codes, s.term.split(' ')[0])) probs.push(`${it.label} in ${s.term}, not offered then`);
  }
  if (!sizeOK(model, p)) probs.push('a summer over 9 credits');
  assert.deepEqual(probs, [], what);
  assert.ok(p.warnings.length <= base.plan.warnings.length, `${what}: new warning ${p.warnings}`);
}

const stat = { offered: 0, refused: 0, held: 0, reported: 0, locks: 0 };
let k = 0;
for (const f of allPrograms()) {
  test(`moves: ${f.key}`, () => {
    const model = f.model();
    // different students: credit caps, summers on, and (every other program) the first two semesters already taken
    const n = k++;
    const cap = [16, 15, 18, 12][n % 4];
    const opts = { start: START, maxCredits: cap, summers: n % 3 === 0 };
    let taken = new Set();
    if (n % 2) for (const s of makePlan(model, taken, opts).semesters.slice(0, 2)) for (const x of s.items) for (const c of x.codes || (x.kind === 'placeholder' ? [x.unitId] : [])) taken.add(c);
    const plan = makePlan(model, taken, opts);
    const base = { plan, cap, taken, probs: checkPlan(model, plan, cap, taken) };
    const all = plan.semesters.flatMap((s) => s.items);
    if (!all.length) return;
    // 1. every offered semester of one class
    const it = all[rnd(all.length)];
    for (const o of moveOptions(model, taken, opts, it.id, plan)) {
      if (!o.ok) { stat.refused++; assert.ok(o.why, `${it.label} -> ${o.term}: no reason`); continue; }
      if (o.here) continue;
      stat.offered++;
      assert.equal(place(o.plan, it.id), o.term);
      check(model, o.plan, base, `${f.key}: ${it.label} -> ${o.term}`);
    }
    // 2. moves nobody offered
    const moves = {};
    for (let k = 0; k < 4; k++) moves[all[rnd(all.length)].id] = `${['Spring', 'Summer', 'Fall'][rnd(3)]} ${2026 + rnd(6)}`;
    const wild = makePlan(model, taken, { ...opts, moves });
    check(model, wild, base, `${f.key}: ${JSON.stringify(moves)}`);
    for (const [id, term] of Object.entries(moves)) {
      if (place(wild, id) === term) { stat.held++; continue; }
      stat.reported++;
      assert.ok(wild.unmet.some((u) => u.id === id && u.why), `${f.key}: ${id} -> ${term} is at ${place(wild, id)} with no reason`);
    }
    // 3. lock a semester, then move something else
    const sem = plan.semesters[rnd(plan.semesters.length)];
    if (plan.warnings.length) return; // (the one program whose data needs a forced class)
    const locks = { [sem.term]: ids(sem) };
    const held = makePlan(model, taken, { ...opts, locks });
    stat.locks++;
    assert.deepEqual(held.semesters.map((s) => [s.term, ids(s)]), plan.semesters.map((s) => [s.term, ids(s)]), `${f.key}: locking ${sem.term} changed the plan`);
    const both = makePlan(model, taken, { ...opts, locks, moves });
    check(model, both, base, `${f.key}: locked ${sem.term} + ${JSON.stringify(moves)}`);
    assert.deepEqual(ids(both.semesters.find((s) => s.term === sem.term)), ids(sem), `${f.key}: ${sem.term} was locked`);
  });
}
test('the sweep did something', () => {
  if (process.env.PLAN_REPORT) console.log(stat);
  for (const [k, n] of Object.entries(stat)) assert.ok(n > 300, `${k} ${n}`);
});
