// Close to a minor: how many more classes each minor needs, counting what is taken and what is already planned.
// Pure: js/app.js and Node tests. data/minors.json (scripts/build-minors.mjs) holds every minor's requirements as the
// planner's own units, so a class counts here exactly as it does in the plan.
import { choiceRemaining, countedOptions, optionDone, unitDone } from './planner.js';
import { norm } from './programs.js';

export const CLOSE = 4; // "a few classes away"
const COURSE = /^[A-Z]{2,5} \d{4}[A-Z]{0,2}$/;

// the classes that count: finished or in progress, plus every named class in the plan
// low: classes below a grade the minor asks for don't count (checked per minor below)
export function countedClasses(taken, plan) {
  const out = new Set([...taken].filter((k) => COURSE.test(k)));
  for (const s of plan?.semesters || []) for (const it of s.items) for (const c of it.pick?.codes || it.codes || []) if (COURSE.test(c)) out.add(c);
  return out;
}
// the fewest options that finish a list, or null when there aren't enough
const picksFor = (g, left, options) => {
  if (!g.pick?.credits) return options.length >= left ? options.slice(0, left) : null;
  const out = [];
  let got = 0;
  for (const o of options) { if (got >= left) break; got += o.credits; out.push(o); }
  return got >= left ? out : null;
};
/**
 * What a minor still needs. -> { classes, credits, need: [row] }, classes = the fewest classes that finish it.
 * row = { kind, label, title, n, credits, codes?, options? }
 *   first  a class needed before one of the minor's (a prerequisite outside the minor)
 *   course a required class · choice n more from its list (options = the ones left, picks = n of them that would do it)
 *   check  a requirement the catalog only gives in words ("any upper-division BIOL"): which of the student's classes
 *          fit isn't known, so none is counted and the row says to check it
 * gradeOk(code, min): false when the student's grade in it is below the minor's minimum
 * placed(unit): true when a math class needed first is covered by the student's math placement (no row)
 */
export function minorLeft(minor, have, gradeOk = () => true, placed = () => false) {
  const units = minor.units.map((u) => ({ ...u }));
  const model = { units, program: { courses: {} } };
  for (const u of units) if (u.kind === 'choice') Object.defineProperty(u, '_model', { value: model, enumerable: false });
  const minOf = new Map();
  for (const u of units) {
    if (u.minGrade) for (const c of u.codes || []) minOf.set(c, u.minGrade);
    for (const o of u.options || []) if (o.minGrade || u.minGrade) for (const c of [...o.codes, ...(o.alts || [])]) if (!minOf.has(c)) minOf.set(c, o.minGrade || u.minGrade);
  }
  have = new Set([...have].filter((c) => !minOf.has(c) || gradeOk(c, minOf.get(c))));
  const need = [], picked = new Set();
  for (const u of units) {
    if (u.kind === 'course') {
      const times = u.repeat > 1 ? u.repeat : 1;
      const done = unitDone(u, have) || (!!u.outside && placed(u));
      if (done && times > 1) need.push({ kind: 'check', label: `${u.label}, ${times} times`, title: u.title, n: times - 1, credits: Math.round(u.credits / times * (times - 1)) });
      else if (!done) need.push({ kind: u.outside ? 'first' : 'course', label: u.label, title: u.title, n: times, credits: u.credits, codes: u.codes, ...(u.outside ? { neededFor: u.neededFor } : {}) });
    } else if (u.kind === 'choice') {
      const left = choiceRemaining(u, have);
      if (left <= 0) continue;
      const used = new Set(units.filter((x) => x.kind === 'course').flatMap((x) => x.codes));
      const options = u.options.filter((o) => !optionDone(o, have) && !o.codes.some((c) => used.has(c)));
      // biggest first; of two the same, the one fewer other lists hold. A class picked for one list can't fill another.
      const others = (o) => units.filter((x) => x.kind === 'choice' && x !== u && x.options.some((p) => p.codes.some((c) => o.codes.includes(c)))).length;
      const open = options.filter((o) => !o.codes.some((c) => picked.has(c))).sort((a, b) => b.credits - a.credits || others(a) - others(b));
      const picks = picksFor(u, u.pick?.credits ? left : (u.pick?.count ?? 1) - countedOptions(u, have).length, open);
      if (!picks) { need.push({ kind: 'check', label: u.label, title: u.title, n: Math.ceil(left / Math.max(1, ...u.options.map((o) => o.credits))), credits: left }); continue; }
      for (const o of picks) for (const c of [...o.codes, ...(o.alts || [])]) picked.add(c);
      need.push({ kind: 'choice', label: u.label, title: u.title, n: picks.length, credits: left, options, picks });
    } else need.push({ kind: 'check', label: u.label, title: u.title, n: Math.max(1, Math.ceil(u.credits / 3)), credits: u.credits });
  }
  return { classes: need.reduce((a, x) => a + x.n, 0), credits: Math.round(need.reduce((a, x) => a + x.credits, 0) * 2) / 2, need };
}
const base = (name) => norm(String(name).replace(/,\s*(minor|[A-Z]\.[A-Z.]*\.?).*$/i, ''));
/** The minors at most `limit` classes away, nearest first: not ones chosen already, nor the major's own subject. */
export function closeMinors(minors, have, { programs = [], names = [], gradeOk, placed, limit = CLOSE } = {}) {
  const mine = new Set(names.map(base));
  return minors.filter((m) => !programs.includes(m.id) && !mine.has(base(m.name)))
    .map((m) => ({ minor: m, ...minorLeft(m, have, gradeOk, placed) }))
    .filter((x) => x.classes <= limit)
    .sort((a, b) => a.classes - b.classes || a.credits - b.credits || a.minor.name.localeCompare(b.minor.name));
}
