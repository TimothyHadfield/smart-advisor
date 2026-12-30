// The default plan next to UVU's own sample plan (docs/class-order-plan.md): how much longer each one is can't grow.
//   node --test tests/samples.test.mjs
//   ORDER_JS=<folder with an older js/> node --test tests/samples.test.mjs   (the code before the fix: must fail)
// tests/fixtures/sample-lengths.json holds every plan that is longer, by how much and why. When one fails here:
// node tests/check-samples.mjs --only <program id> --order   shows both plans. If the code did it, fix the code. If
// UVU's own data changed (a class now runs in one season only), node tests/check-samples.mjs --write records it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadAll, STARTS } from './lib/order.mjs';
import { sweep, CAUSES } from './lib/samples.mjs';

const app = await loadAll(process.env.ORDER_JS || undefined);
const KNOWN = JSON.parse(readFileSync(new URL('./fixtures/sample-lengths.json', import.meta.url), 'utf8')).longer;
const rows = sweep(app, STARTS);
const idOf = (r) => `${r.key} (${r.start})`;
const get = (id, start, yr = 'current') => rows.find((r) => r.id === id && r.start === start && r.yr === yr);

test('no plan is more semesters longer than UVU\'s own sample plan than the list says, both starts', () => {
  const grew = rows.filter((r) => r.longer > (KNOWN[idOf(r)]?.by ?? 0))
    .map((r) => `${idOf(r)}: +${r.longer}, was +${KNOWN[idOf(r)]?.by ?? 0} (ours ${r.credits.join('/')}, UVU ${r.sample.credits.join('/')})`);
  // the monthly refresh allows a few (UVU changed the pages, not our code); the next run here then lists them
  assert.ok(grew.length <= (+process.env.SAMPLE_SLACK || 0), `${grew.length} longer:\n${grew.join('\n')}`);
});

test('the list names a reason for every longer plan', () => {
  assert.deepEqual(Object.entries(KNOWN).filter(([, x]) => !(x.by > 0 && CAUSES[x.why])).map(([k]) => k), []);
});

test('the list is no longer than it has to be (a plan that got shorter is taken off with --write)', () => {
  const by = new Map(rows.map((r) => [idOf(r), Math.max(0, r.longer)]));
  const stale = Object.entries(KNOWN).filter(([k, x]) => (by.get(k) ?? 0) < x.by).length;
  assert.ok(stale <= 25, `${stale} plans are shorter now than the list says`);
});

// The ones UVU's sample shows can be done, that ran one to four semesters over it until 2026-12-29.
for (const [id, start, n, why] of [
  ['music-ba', 'Fall', 8, 'a chain of classes left in the general order'],
  ['music-bs', 'Fall', 8, 'a chain of classes left in the general order'],
  ['digital-audio-bs', 'Fall', 8, 'the application waited for a list UVU spreads over the whole degree'],
  ['web-design-development-interaction-user-experience-emphasis-bs', 'Fall', 8, 'the application waited for a list UVU spreads over the whole degree'],
  // (nine, as UVU's own map has it: every Gen Ed comes before Apply, and the science chain before it takes four semesters)
  ['respiratory-therapy-bs', 'Fall', 9, 'the 13-credit summer block was cut at 9 credits'],
  ['special-education-mild-moderate-severe-autism-studies-bs', 'Fall', 9, 'a class that doesn\'t run that season held the next program block up'],
  // (nine since every Gen Ed comes before Apply, as UVU asks; eight only by leaving some for after the program)
  ['occupational-therapy-assistant-bs', 'Spring', 9, 'CHEM 1110 planned next to the CHEM 1210 the program has'],
]) test(`${id}, ${start} start: ${n} semesters at most (${why})`, () => {
  const r = get(id, start);
  assert.ok(r, 'the program is there');
  assert.ok(r.n <= n, `${r.n}: ${r.credits.join('/')}`);
});

test('a class the lecture accepts counts for its lab: Occupational Therapy Assistant holds CHEM 1210 and no CHEM 1110', () => {
  const f = app.programs.find((x) => x.key === 'current/occupational-therapy-assistant-bs'), m = f.model();
  const codes = app.plan(m).semesters.flatMap((s) => s.items).flatMap((x) => x.codes || []);
  assert.ok(codes.includes('CHEM 1210') && codes.includes('ZOOL 2425'));
  assert.ok(!codes.includes('CHEM 1110'));
  // (and it still waits for CHEM 1210)
  const at = (c) => app.plan(m).semesters.findIndex((s) => s.items.some((x) => (x.codes || []).includes(c)));
  assert.ok(at('CHEM 1210') < at('ZOOL 2425'));
});

test('SOC 3030 names PSY 3110; Sociology requires its twin SOC 3110, so the plan doesn\'t add a second statistics class', () => {
  for (const id of ['sociology-bs', 'sociology-ba']) {
    const plan = app.plan(app.programs.find((x) => x.key === `current/${id}`).model());
    const at = (c) => plan.semesters.findIndex((s) => s.items.some((x) => (x.codes || []).includes(c)));
    assert.equal(at('PSY 3110'), -1, id);
    assert.ok(at('SOC 3110') >= 0 && at('SOC 3110') < at('SOC 3030'), id);
  }
});

test('an application still waits for what UVU\'s map puts before the program\'s first class', () => {
  for (const id of ['digital-audio-bs', 'web-design-development-interaction-user-experience-emphasis-bs', 'dance-ballet-emphasis-bfa']) {
    const m = app.programs.find((x) => x.key === `current/${id}`).model();
    for (const start of STARTS) {
      const plan = app.plan(m, { start }), at = (code) => plan.semesters.findIndex((s) => s.items.some((x) => (x.codes || []).includes(code)));
      const gated = plan.semesters.findIndex((s) => s.items.some((x) => x.gate === 'admission'));
      const first = m.units.filter((u) => u.kind === 'course' && !u.outside && u.planSem < 3 && Number(u.code.match(/\d{4}/)[0]) < 3000 && !(u.repeat > 1)).map((u) => u.code);
      assert.ok(gated > 0 && first.length >= 3, id);
      for (const c of first) assert.ok(at(c) < gated, `${id}: ${c} is planned after the application`);
    }
  }
});

test('the Move sheet plans from the order on screen: "stay" and a real move say the same graduation as the plan', () => {
  for (const id of ['digital-audio-bs', 'music-bs', 'respiratory-therapy-bs']) {
    const m = app.programs.find((x) => x.key === `current/${id}`).model(), start = STARTS[0];
    const plan = app.plan(m, { start }), it = plan.semesters[1].items[0];
    const l = app.P.moveOptions(m, new Set(), { start, maxCredits: 16, summers: false }, it.id, plan);
    assert.equal(l.find((o) => o.here).graduation, plan.graduation);
    const last = (g) => { const [s, y] = g.split(' '); return +y * 3 + ['Spring', 'Summer', 'Fall'].indexOf(s); };
    const near = l.find((o) => o.ok && !o.here && last(o.term) > last(plan.semesters[1].term));
    if (near) assert.equal(app.plan(m, { start, moves: { [it.id]: near.term } }).graduation, near.graduation, `${id}: ${it.id} to ${near.term}`);
  }
});
