// Our default plan against UVU's own sample plan (each program file's gradPlan, read from its catalog page).
// Used by tests/check-samples.mjs (the table) and tests/samples.test.mjs (the guard). docs/class-order-plan.md.
import { CAP } from './order.mjs';

export const NEAR_EMPTY = 6; // a semester before the last with this many credits or fewer
const round = (n) => Math.round(n * 10) / 10;

// UVU's sample: its semesters that hold classes -> { n, credits, max, total, at: Map code -> semester index }, or null
export function sampleOf(program) {
  const terms = (program.gradPlan || []).filter((t) => t.items?.length);
  if (terms.length < 2) return null;
  const at = new Map();
  terms.forEach((t, i) => t.items.forEach((x) => [x.code, ...(x.alts || [])].forEach((c) => { if (c && !at.has(c)) at.set(c, i); })));
  const credits = terms.map((t) => round(t.items.reduce((a, x) => a + (x.credits || 0), 0)));
  return { n: terms.length, credits, max: Math.max(...credits), total: round(credits.reduce((a, c) => a + c, 0)), at };
}

// one plan next to the sample
export function compareTo(sample, plan) {
  const sems = plan.semesters, credits = sems.map((s) => round(s.items.reduce((a, x) => a + x.credits, 0)));
  const swaps = []; // pairs of classes the plan takes in the opposite order to the sample
  const at = new Map();
  sems.forEach((s, i) => s.items.forEach((x) => (x.codes || []).forEach((c) => { if (!at.has(c)) at.set(c, i); })));
  const both = [...at.keys()].filter((c) => sample.at.has(c));
  for (let i = 0; i < both.length; i++) for (let j = i + 1; j < both.length; j++) {
    const [a, b] = [both[i], both[j]], d = (at.get(a) - at.get(b)) * (sample.at.get(a) - sample.at.get(b));
    if (d < 0) swaps.push(at.get(a) < at.get(b) ? [a, b] : [b, a]);
  }
  return {
    n: sems.length, longer: sems.length - sample.n, credits, total: round(credits.reduce((a, c) => a + c, 0)), graduation: plan.graduation,
    thin: sems.slice(0, -1).filter((s, i) => credits[i] <= NEAR_EMPTY && !s.term.startsWith('Summer')).map((s) => s.term),
    swaps, same: both.length,
  };
}

// Why a plan is longer: the same plan made again with one rule left out at a time. The first that brings it down to
// the sample's length is the reason; more than one together = 'several'.
//   credits  the sample itself has semesters over the 16-credit limit, or our plan holds more credits
//   season   a class runs in one season only, and the plan waits for it
//   gates    the application / Advanced Standing step
//   outside  a prerequisite from outside the program ("Needed first") that UVU's sample leaves out
export const CAUSES = { credits: '16-credit limit', season: 'a class that runs in one season', gates: 'admission or Advanced Standing step', outside: 'a prerequisite UVU\'s sample leaves out', several: 'two or more of these together', order: 'prerequisite chain (still longer with every other rule off)' };
export const ANY_SEASON = { of: () => null, covered: new Set() }; // no season known = every class runs in every one
export function causeOf(app, model, start, sample) {
  const first = new Set(model.units.filter((u) => u.outside).map((u) => u.code));
  const n = ({ done = new Set(), ...o }) => app.plan(model, { start, ...o }, done).semesters.length;
  const off = { credits: { maxCredits: Math.max(21, sample.max) }, season: { seasons: ANY_SEASON }, gates: { admitted: true, standing: true }, outside: { done: first } };
  const by = Object.fromEntries(Object.entries(off).map(([k, o]) => [k, n(o)]));
  const hit = Object.keys(off).filter((k) => by[k] <= sample.n);
  const all = n({ ...off.credits, ...off.season, ...off.gates, ...off.outside });
  return { cause: hit[0] || (all <= sample.n ? 'several' : 'order'), hit, by, all };
}

// Every program with a sample, both starts. want(f) picks programs.
export function sweep(app, starts, { want = () => true, causes = false, opts = {} } = {}) {
  const rows = [];
  for (const f of app.programs) {
    if (!want(f)) continue;
    const model = f.model(), sample = sampleOf(model.program);
    if (!sample) continue;
    for (const start of starts) {
      const plan = app.plan(model, { start, ...opts }), r = compareTo(sample, plan);
      rows.push({ key: f.key, id: f.id, yr: f.yr, name: model.program.name, start: start.season, sample: { n: sample.n, credits: sample.credits, max: sample.max, total: sample.total }, floor: Math.ceil(r.total / (opts.maxCredits ?? CAP)), ...r, ...(causes && r.longer > 0 ? causeOf(app, model, start, sample) : {}) });
    }
  }
  return rows;
}
