// New students: what a class from another school becomes at UVU (transferOf), and which AP exams and concurrent
// enrollment (CE) classes count toward a program (headStart). Pure: no DOM (tests/incoming.test.mjs).
// Tim, 2026-12-14: "it will have specific things for you like which credits will transfer, which AP or CE classes to take".
// Data: data/transfer/<school>.json (scripts/build-transfer.mjs), data/concurrent.json (scripts/build-concurrent.mjs),
// data/outside-credit.json. Students spend money on this: what UVU leaves open is "ask", never guessed.

import { genEdList } from './gened.js';
import { buildModel } from './planner.js';
import { evaluate, giUnits, limitsFor } from './credit.js';

// ---------- transfer ----------
const squash = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
// the guide's Gen Ed marks -> js/gened.js area keys
const GE = { CC: 'wc', QL: 'ql', AS: 'ai', PG: 'pg', FF: 'arts', HH: 'hum', BB: 'life', PP: 'phys', SS: 'soc' };
const has = (list, n) => list.split(',').some((x) => squash(x) === n);
// "A|B" -> one choice of two; "A&B" / "A" -> all of them
const givesOf = (s) => ({ codes: s.split(/[&|]/), how: s.includes('|') ? 'any' : 'all' });
const isElective = (code) => / \d900$/.test(code); // UVU's number for "an elective in that subject" (EL = any)

/**
 * What a class from another school becomes at UVU. code: "MATH 1050", "math1050", "Math-1050".
 * data = data/transfer/<school>.json
 * found false = UVU hasn't looked at that class yet, not that it won't take it (its guide says so).
 * -> { found, code, title, gives: [{ codes, how: 'all'|'any', elective? }], none, ask, ge: [area keys], gi, with: [{ need, codes }] }
 *   how 'any': UVU's guide gives one of these and doesn't say which. elective: only elective credit.
 *   none: UVU doesn't accept it. ask: null, or why to ask UVU (then gives is empty).
 *   ge: the Gen Ed areas UVU says it fills. with: what it gives together with other classes of that school.
 *   title is '' for plain electives and classes not accepted (left out of the data to keep it small).
 */
export function transferOf(code, data) {
  const q = squash(code);
  const out = { found: false, code: '', title: '', gives: [], none: false, ask: null, ge: [], gi: false, with: [] };
  if (!q || !data) return out;
  const hit = (s) => { const k = squash(s); return q.startsWith(k) && q.length > k.length ? q.slice(k.length) : null; };
  const put = (s, n, d) => Object.assign(out, { found: true, code: `${s} ${n}` }, d);
  const real = (l, n) => l.split(',').find((x) => squash(x) === n);
  for (const [s, l] of Object.entries(data.c || {})) {
    const n = hit(s), k = n && Object.keys(l).find((x) => squash(x) === n);
    if (!k) continue;
    const [title, uvu, ge = ''] = l[k], marks = ge.split(' ').filter(Boolean);
    const d = { title, ge: marks.map((m) => GE[m]).filter(Boolean), gi: marks.includes('GI') };
    if (uvu[0] === '?') d.ask = `UVU’s guide lists ${uvu.slice(1).split('|').join(', ')} without saying which ones together`;
    else { const g = givesOf(uvu); d.gives = [g.codes.every(isElective) ? { ...g, elective: true } : g]; }
    put(s, k, d);
  }
  if (!out.found) for (const [s, l] of Object.entries(data.e || {})) {
    const n = hit(s), k = n && Object.keys(l).find((x) => has(l[x], n));
    if (k) put(s, real(l[k], n), { gives: [{ codes: [k], how: 'all', elective: true }] });
  }
  if (!out.found) for (const [s, l] of Object.entries(data.n || {})) { const n = hit(s); if (n && has(l, n)) put(s, real(l, n), { none: true }); }
  if (!out.found) for (const [s, l] of Object.entries(data.q || {})) { const n = hit(s); if (n && has(l, n)) put(s, real(l, n), { ask: 'UVU hasn’t decided what this class counts as' }); }
  for (const [need, uvu] of data.m || []) {
    const own = need.find((c) => squash(c) === q);
    if (!own || uvu[0] === '?') { if (own && !out.found) put(...split(own), { ask: 'UVU’s guide isn’t clear about this class' }); continue; }
    if (!out.found) put(...split(own), { ask: `Counts only together with ${need.filter((c) => c !== own).join(', ')}` });
    out.with.push({ need, codes: uvu.split('&') });
  }
  return out;
}
const split = (c) => [c.slice(0, c.lastIndexOf(' ')), c.slice(c.lastIndexOf(' ') + 1)];

// ---------- AP and CE for one program ----------
const RANK = { class: 0, first: 1, box: 2 };
const isGE = (u) => /general\s+education/i.test(u.area || '');
// does this class alone meet a prerequisite? (nothing to meet = yes)
const meets = (e, c) => !e || (typeof e === 'string' ? e === c : e.and ? e.and.every((x) => meets(x, c)) : e.or.some((x) => meets(x, c)));

/** Where a UVU class goes in a program: the requirement it fills, best first, or null.
 *  lists: Map(Gen Ed box -> its class list). having: classes that come with it (one score can give two). -> { counts, for, unit, rank } */
function spotOf(code, model, lists, having = []) {
  const spots = [];
  for (const u of model.units) {
    if (u.kind === 'course' && u.codes.includes(code)) {
      if (!u.outside) { spots.push({ counts: 'class', for: 'Required class', unit: u.id, rank: 0, order: u.order }); continue; }
      const alone = u.neededFor.filter((k) => meets(model.program.courses?.[k]?.prereqs, code));
      spots.push({ counts: 'first', for: alone.length ? `Prerequisite for ${alone.join(', ')}` : `Part of the prerequisite for ${u.neededFor.join(', ')}`, unit: u.id, rank: 1, order: u.order });
    } else if (u.kind === 'choice') {
      const fits = u.options.filter((x) => !x.recommended && ([...x.codes, ...(x.alts || [])].includes(code)));
      const o = fits.find((x) => x.codes.length === 1) || fits[0];
      if (!o) continue;
      const rest = o.codes.length > 1 && o.codes.includes(code) ? o.codes.filter((c) => c !== code && !having.includes(c)) : [];
      spots.push({ counts: 'box', for: u.label + (u.tracks && o.section ? ` (${o.section})` : '') + (rest.length ? `, with ${rest.join(' and ')}` : ''), unit: u.id, rank: isGE(u) ? 2 : 3, order: u.order });
    } else if (lists.has(u) && lists.get(u).groups.some((g) => g.courses.some((c) => c.code === code || (c.alts || []).includes(code)))) {
      spots.push({ counts: 'box', for: u.label, unit: u.id, rank: 2, order: u.order });
    }
  }
  spots.sort((a, b) => a.rank - b.rank || a.order - b.order);
  const top = spots[0];
  if (!top) return null;
  // a class fills one requirement: a box's line names every box it could go in
  return top.rank < RANK.box ? top : { ...top, for: [...new Set(spots.map((x) => x.for))].join(' or ') };
}

const whatFor = (l) => (l.length > 1 && l.every((x) => x === 'Required class') ? 'Required classes' : [...new Set(l)].join('; '));

/**
 * The AP exams and CE classes that count toward one program, best first: required classes, classes needed before them,
 * Gen Ed boxes, then pick lists. One line per class; two lines can fill the same box (only one is needed).
 *   program = a data/programs file (or combinePrograms') · gened = data/gened.json · exams = data/outside-credit.json
 *   concurrent = data/concurrent.json · courses = data/prereq-courses.json (or courses.json), for "needed first"
 *   entry = the program's data/programs/index.json entry: pass it (only it says "Certificate of
 *   Proficiency", where exams can't be used, and "graduate")
 * -> { ap: [{ exam, id, low, high, gives: [codes], counts, for, unit, askAbove? }],
 *      ce: [{ code, title, credits, type, counts, for, unit, schools, online?, needs?, note? }] }
 *   counts: 'class' (a class the program names) | 'first' (not in the program, but needed before one that is) | 'box' (a
 *   Gen Ed box or a pick list). unit = the flowchart box's id. low = the lowest score that gives it; askAbove = from
 *   this score on UVU gives something else, which is unclear or not on this program's lists (Precalculus 4 is MATH 1080): ask. Free electives are left out: nearly any class fits them.
 */
export function headStart({ program, gened, exams, concurrent, courses = null, entry = null }) {
  if (entry?.level === 'graduate') return { ap: [], ce: [] };
  const model = buildModel(program, { gened, ...(courses ? { extraCourses: courses } : {}) });
  const aas = /-aas$/.test(program.id || '');
  const lists = new Map();
  for (const u of model.units) if (u.kind === 'placeholder') { const l = genEdList(u, gened, { aas }); if (l) lists.set(u, l); }

  const byOrder = (a, b) => a.s.rank - b.s.rank || a.s.order - b.s.order;
  const ce = (concurrent?.courses || []).filter((c) => !c.ask).map((c) => ({ c, s: spotOf(c.code, model, lists) })).filter((x) => x.s)
    .sort((a, b) => byOrder(a, b) || (b.c.schools > 0 || !!b.c.online) - (a.c.schools > 0 || !!a.c.online) || b.c.schools - a.c.schools)
    .map(({ c, s }) => ({ code: c.code, title: c.title, credits: c.credits, type: c.type, counts: s.counts, for: s.for, unit: s.unit, schools: c.schools,
      ...(c.online ? { online: true } : {}), ...(c.needs ? { needs: c.needs } : {}), ...(c.note ? { note: c.note } : {}) }));

  // exams: js/credit.js decides what each score gives, as the Outside credit sheet does
  const lim = limitsFor(entry);
  const opts = {
    data: exams, gi: giUnits(model, { uvu: 1 }), cap: lim?.cap === 0 ? 0 : null, boxes: [...lists.keys()],
    inProgram: (c) => !!model.byCode[c] || model.units.some((u) => u.kind === 'choice' && u.options.some((o) => [...o.codes, ...(o.alts || [])].includes(c))),
    boxOk: (u, c) => !aas || lists.get(u).groups.some((g) => g.courses.some((x) => x.code === c || (x.alts || []).includes(c))),
  };
  const ap = [];
  for (const x of (exams?.exams || []).filter((e) => e.test === 'AP')) {
    let last = '';
    const mine = [];
    for (const r of [...x.rows].sort((a, b) => a.low - b.low)) {
      const got = evaluate({ ...opts, entries: [{ id: x.id, s: r.low }] }).rows[0].gives;
      const on = got.filter((g) => g.how === 'class' || g.how === 'box').map((g) => ({ g, s: g.how === 'box' ? { counts: 'box', for: g.label, unit: g.box, rank: RANK.box, order: model.units.find((u) => u.id === g.box).order } : spotOf(g.code, model, lists, got.map((k) => k.code)) })).filter((y) => y.s).sort(byOrder);
      if (!on.length) { if (mine.length) mine.at(-1).askAbove ??= r.low; last = ''; continue; }
      const key = on.map((y) => y.g.code).join();
      if (key === last) { mine.at(-1).high = r.high; continue; }
      last = key;
      mine.push({ exam: x.exam, id: x.id, low: r.low, high: r.high, gives: on.map((y) => y.g.code), counts: on[0].s.counts, for: whatFor(on.map((y) => y.s.for)), unit: on[0].s.unit, s: on[0].s });
    }
    ap.push(...mine);
  }
  ap.sort((a, b) => byOrder(a, b) || a.exam.localeCompare(b.exam) || a.low - b.low);
  return { ap: ap.map(({ s, ...x }) => x), ce };
}
