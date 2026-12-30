// The class panel's short facts (pure: js/app.js and Node tests). Tim, 2026-12-14: "improve the design of the side
// boxes in the flowchart so that only important information is shown and maybe a very short class summary and
// difficulty level of the class would be nice to have."
//
// Difficulty uses the same points as the "Heavy semester" mark (js/difficulty.js classLoad: students' rating of the
// professors, a lab, upper-level), so a class the plan calls hard says Hard here too.
import { classLoad, HARD } from './difficulty.js';
import { evalReq } from './planner.js';

export const EASY = 2.6; // professors rated easier than this on average, and nothing else against it
export const LEVELS = { 1: 'Easier', 2: 'Medium', 3: 'Hard' };

// codes: the class (and its folded lab) -> { level: 1|2|3, word, why: ['rated 3.6 of 5', 'lab'], d, n } or null when
// nothing is known (no rating, no lab, lower-level): the row stays out instead of guessing
export function difficultyOf(codes, diff, credits = 3) {
  const list = (codes || []).filter(Boolean);
  if (!diff?.courses || !list.length) return null;
  const rows = list.map((c) => diff.courses[c]).filter(Boolean);
  const rated = rows.filter((r) => r.d);
  const { points, why } = classLoad({ kind: 'option', codeList: list, credits: Math.max(2, credits || 0) }, diff);
  // (upper-level alone says little: it needs a rating or a lab beside it)
  if (!rated.length && !rows.some((r) => r.lab)) return null;
  const top = rated.slice().sort((a, b) => b.d - a.d)[0] || null;
  const level = points >= HARD ? 3 : points ? 2 : top.d < EASY ? 1 : 2;
  return { level, word: LEVELS[level], d: top?.d ?? null, n: top?.n ?? 0, why: [top ? `rated ${top.d.toFixed(1)} of 5` : '', ...why.filter((w) => !/^rated/.test(w))].filter(Boolean) };
}

// can a student with these classes take it? (every prerequisite counts, also ones outside the program: "Rated easiest"
// offered ASL 2020G, which needs ASL 2010, to a brand-new student.) courses: data/courses.json. Math a student may be
// placed into isn't a missing class; a class the file doesn't know has no prerequisite there.
const MATH = /^(?:MAT|MATH|STAT) /;
export function readyFor(code, courses, have) {
  const c = courses?.[code];
  return !c || evalReq(c.prereqs, have, (k) => !(c.prereqNonCourse && MATH.test(k)));
}

// the classes of a list students rate easiest: enough ratings to mean something, easiest first
export const MIN_RATINGS = 20;
export function easiest(courses, diff, { max = 4, min = MIN_RATINGS } = {}) {
  const seen = new Set();
  return (courses || []).map((c) => ({ ...c, d: diff?.courses?.[c.code]?.d, n: diff?.courses?.[c.code]?.n || 0 }))
    .filter((c) => c.d && c.n >= min && c.d < 3 && !c.and && !seen.has(c.code) && seen.add(c.code))
    .sort((a, b) => a.d - b.d || b.n - a.n).slice(0, max);
}

// "Psychology Foundations" / "Choose 9 credits": a requirement group's two lines. A name that only repeats the
// catalog's section ("Discipline Core") says nothing, so the instruction takes its place.
const EMPTY = /^(?:(?:discipline|program|major|lower division|upper division|matriculation)\s+(?:core|courses?)|core|electives?|general|pick from list)$/i;
export function groupWords(g, name = '') {
  if (g.kind === 'all') return { head: 'Also required', sub: 'In any order' };
  const u = g.unit, pick = u.pick, n = g.kind === 'wide' && !(u.tracks?.length > 1) ? { credits: u.credits } : pick || {};
  const what = u.tracks?.length > 1 ? 'Choose 1 track' : n.credits != null && n.credits !== '' ? `Choose ${n.credits} credit${n.credits === 1 ? '' : 's'}` : `Choose ${n.count ?? 1} class${(n.count ?? 1) === 1 ? '' : 'es'}`;
  if (g.kind === 'wide' && !u.tracks) return { head: what, sub: u.upperCr && u.upperCr < u.credits ? `${u.upperCr} of them upper-division` : 'Any that fit' };
  const nm = [name, g.name].map((x) => String(x || '').trim()).find((x) => x && !EMPTY.test(x)) || '';
  return nm ? { head: nm, sub: what } : { head: what, sub: g.kind === 'pick' ? 'From this list' : 'Any that fit' };
}
