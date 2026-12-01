// How hard a planned class tends to be, and which semesters are heavy (pure; js/app.js and Node tests).
// data/difficulty.json (scripts/build-difficulty.mjs): {courses: {code: {d, n, lab}}}
//   points: professors rated 3.5+ in difficulty on Rate My Professors = 1 (4.0+ = 2) · has a lab = 1 · 3000+ = 1
//   a hard class has 2 points or more · a heavy semester has 2 hard classes or more
// Only named classes of 2+ credits count: a "choose one" or Gen Ed box has no class yet.
import { isUpper } from './rules.js';

export const HARD = 2, HEAVY = 2, RATED = 3.5, RATED2 = 4;
const codesOfItem = (it) => (it.kind === 'option' ? it.codeList || it.codes : it.kind === 'course' ? [it.code] : []) || [];

// partners: the planned classes that go with it (a lecture and its separate lab class)
// -> { points, why: ['rated 4.1', 'lab', 'upper-level'] }
export function classLoad(it, diff, partners = []) {
  const codes = codesOfItem(it);
  if (!diff?.courses || !codes.length || !(it.credits >= 2)) return { points: 0, why: [] };
  const of = (c) => diff.courses[c] || {};
  const d = Math.max(0, ...codes.map((c) => of(c).d || 0));
  const lab = codes.some((c) => of(c).lab) || partners.some((p) => p.credits < 2 && codesOfItem(p).some((c) => of(c).lab));
  const up = codes.some(isUpper);
  const why = [];
  if (d >= RATED) why.push(`rated ${d.toFixed(1)}`);
  if (lab) why.push('lab');
  if (up) why.push('upper-level');
  return { points: (d >= RATED2 ? 2 : d >= RATED ? 1 : 0) + (lab ? 1 : 0) + (up ? 1 : 0), why };
}
export const isHard = (it, diff, partners) => classLoad(it, diff, partners).points >= HARD;

// a planned semester -> its hard classes [{ it, why }]
export function hardIn(sem, plan, diff) {
  const out = [];
  for (const it of sem.items) {
    const l = classLoad(it, diff, sem.items.filter((x) => (plan.links?.[it.id] || []).includes(x.id)));
    if (l.points >= HARD) out.push({ it, why: l.why });
  }
  return out;
}
