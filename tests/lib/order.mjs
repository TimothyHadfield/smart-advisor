// Class-order checker (docs/class-order-plan.md). The app only PRODUCES the plan here; every rule below is read
// from the catalog data (each class's prereqs / precoreqs / coreqs) and from what the plan's rows say.
// Used by tests/check-order.mjs (the sweep + counts) and tests/class-order.test.mjs (the guard).
import { readFileSync, readdirSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { areasFor } from '../../js/gened.js';

const HERE = fileURLToPath(new URL('../../', import.meta.url));
export const START = { season: 'Fall', year: 2027 };
export const STARTS = [START, { season: 'Spring', year: 2027 }]; // UVU's maps start in Fall; the site starts next semester
export const CAP = 16;
const SE = { Spring: 0, Summer: 1, Fall: 2 };
export const ti = (label) => { const [s, y] = String(label).split(' '); return +y * 3 + SE[s]; };
const level = (c) => +(String(c).match(/\d{4}/) || [0])[0];
const leaves = (e) => (!e ? [] : typeof e === 'string' ? [e] : (e.and || e.or || []).flatMap(leaves));
const sat = (e, has) => (!e ? true : typeof e === 'string' ? has(e) : e.and ? e.and.every((x) => sat(x, has)) : e.or.some((x) => sat(x, has)));
const strip = (e, own) => {
  if (!e) return null;
  if (typeof e === 'string') return own.includes(e) ? null : e;
  const k = e.and ? 'and' : 'or';
  const l = (e[k] || []).map((x) => strip(x, own)).filter(Boolean);
  return l.length === 0 ? null : l.length === 1 ? l[0] : { [k]: l };
};
const CODE = /[A-Z]{2,5} \d{4}[A-Z]{0,2}/g;

// What kind each finding is, in plain words (the order they are tried in).
export const KINDS = {
  'order-class': 'a class is placed in the same or an earlier semester than a class it needs first',
  'order-box': 'a class is placed before (or with) the box that holds the class it needs first',
  'uvu-first-semester': 'in semester 1 as in UVU\'s own semester map; the class it needs is only an option of a box, and a placement score also meets it',
  'box-earlier-assumed': 'the class it needs is one option of a box placed earlier; the plan does not say to pick it',
  'box-earlier-named': 'the class it needs is in a box placed earlier, and the box names it ("X (needed for Y)")',
  'box-any-pick': 'the class it needs is in a box placed earlier, and every class the row offers will do',
  'list-offers-named': 'a pick list still offers a class that has a row of its own in the plan',
  'other-half': 'the plan names A of an "A or B" row, the later class asks for B',
  'other-half-needed-first': 'a "Needed first" box names one class and stands for several',
  'math-placement': 'math beneath the first math class of the program, assumed from a placement score',
  'outside-not-planned': 'a prerequisite from outside the program is nowhere in the plan',
  'placement-below-1000': 'only a class below 1000 is missing (placement tests cover those)',
  'coreq-later': 'a corequisite is placed in a later semester',
  'coreq-later-no-shared-season': 'a corequisite is later because the two never run in the same season',
  'coreq-box': 'a corequisite is only an option of a box (never named)',
  'coreq-not-planned': 'a corequisite from outside the program is nowhere in the plan',
  'list-gated': 'a pick list comes before admission / Advanced Standing, and every class in it needs that',
  'list-order': 'a pick list comes before the plan holds what every class in it needs',
  'not-last': '"all other professional coursework" first (student teaching), but other classes come after it',
};
// The ones a plain rule forbids ("never before its prerequisite; a corequisite in the same or an earlier semester").
export const CLEAR = ['order-class', 'order-box', 'coreq-later', 'list-gated', 'list-order', 'not-last'];

// The catalog's corequisite sentence as an expression: "( A and B ) or ( C and D or E )", "A or B", "A, B".
// ("and" binds tighter than "or"; classes side by side are all needed.) A sentence that doesn't name exactly
// the listed classes falls back to: all of them.
export function coreqExpr(text, list) {
  const tok = String(text).match(/\(|\)|\band\b|\bor\b|[A-Z]{2,5} \d{4}[A-Z]{0,2}/gi) || [];
  let i = 0;
  const factor = () => {
    if (tok[i] === '(') { i++; const e = expr(); if (tok[i] === ')') i++; return e; }
    if (/^[A-Z]{2,5} \d/.test(tok[i] || '')) return tok[i++];
    return null;
  };
  const term = () => {
    const l = [];
    for (;;) {
      if (/^and$/i.test(tok[i] || '')) { i++; continue; }
      if (i >= tok.length || tok[i] === ')' || /^or$/i.test(tok[i])) break;
      const f = factor(); if (f) l.push(f); else i++;
    }
    return l.length === 0 ? null : l.length === 1 ? l[0] : { and: l };
  };
  function expr() {
    const l = [term()];
    while (/^or$/i.test(tok[i] || '')) { i++; l.push(term()); }
    const v = l.filter(Boolean);
    return v.length === 0 ? null : v.length === 1 ? v[0] : { or: v };
  }
  const e = expr();
  const got = new Set(leaves(e));
  return e && i >= tok.length && list.every((k) => got.has(k)) && [...got].every((k) => list.includes(k)) ? e : { and: [...list] };
}

// seasons a class ran in (seasons.json, 2+ sampled terms), or null (not limited)
function ranIn(seasons, code) {
  const idx = seasons?.courses?.[code];
  return idx && idx.length >= 2 ? new Set(idx.map((i) => seasons.terms[i].season)) : null;
}

// -> [{ kind, code, term, detail }] for one plan.
// ctx: { gened, seasons, current } (data/gened.json of the catalog year, data/seasons.json, data/courses.json)
export function checkOrder(model, plan, ctx = {}) {
  const out = [];
  const courses = model.program.courses || {};
  const fact = (c) => courses[c] || ctx.current?.[c] || {};
  const unitById = new Map(model.units.map((u) => [u.id, u]));
  const optById = new Map(model.units.flatMap((u) => (u.options || []).map((o) => [o.id, o])));
  const geCodes = (label) => {
    const keys = areasFor(label);
    return (ctx.gened?.areas || []).filter((a) => keys.includes(a.key)).flatMap((a) => (a.courses || []).flatMap((c) => [c.code, ...(c.alts || [])]));
  };
  const items = plan.semesters.flatMap((s) => s.items.map((it) => ({ ...it, term: s.term, t: ti(s.term) })));
  const named = items.filter((it) => it.codes?.length);
  const first = (m, k, t) => { if (!m.has(k) || m.get(k) > t) m.set(k, t); };
  const boxes = []; // open pick lists: { t, unit, picks: [[codes]] } (picks: what the row still offers)
  const namedAt = new Map(), altAt = new Map(), altOutAt = new Map(), hintAt = new Map(), boxAt = new Map();
  for (const it of named) for (const c of it.codes) first(namedAt, c, it.t);
  for (const it of items) {
    const u = unitById.get(it.unitId) || optById.get(it.unitId) || unitById.get(String(it.unitId).split('/')[0]);
    if (it.codes?.length) {
      // the other codes of the same row ("A or B"), or of the same option
      const o = optById.get(it.unitId) || (u?.options || []).find((x) => x.codes.join() === it.codes.join());
      const others = (it.kind === 'course' ? u?.codes || [] : [...(o?.codes || []), ...(o?.alts || [])]).filter((c) => !it.codes.includes(c));
      for (const c of others) first(u?.outside ? altOutAt : altAt, c, it.t);
      continue;
    }
    // an open box: a pick list, or a Gen Ed box
    const g = u?.kind === 'option' ? unitById.get(u.group) : u;
    const hint = / \(needed for /.test(it.title || '') ? String(it.title).split(' (needed for ')[0].match(CODE) || [] : [];
    for (const c of hint) first(hintAt, c, it.t);
    const codes = g?.kind === 'choice' ? g.options.flatMap((o) => [...o.codes, ...(o.alts || [])]) : g?.kind === 'placeholder' && /general\s+education/i.test(g.area || '') ? geCodes(g.label) : [];
    for (const c of codes) first(boxAt, c, it.t);
    if (g?.kind === 'choice' && !g.tracks) boxes.push({ t: it.t, unit: g.id, it, all: g.options, picks: g.options.filter((o) => (it.open ? it.open.includes(o.id) : true)) });
  }
  // a class with a row of its own that another row of its list still offers (one that can be taken again may be)
  for (const b of boxes) {
    const twice = b.picks.filter((o) => !(o.repeat > 1) && !o.codes.some((c) => /\dR$/.test(c)) && items.some((x) => x.codes?.length && String(x.unitId).split('/')[0] === b.unit && o.codes.every((c) => namedAt.has(c))));
    if (twice.length) out.push({ kind: 'list-offers-named', code: b.it.label, term: b.it.term, detail: `"${b.it.label}" in ${b.it.term} still offers ${twice.map((o) => o.codes.join(' + ')).join(', ')}` });
  }
  const inPlan = (k) => namedAt.has(k) || altAt.has(k) || altOutAt.has(k) || boxAt.has(k) || hintAt.has(k);
  // the classes UVU's published semester map puts in its semester 1, and the plan's own first semester
  const mapFirst = new Set((model.program.gradPlan?.[0]?.items || []).flatMap((x) => [x.code, ...(x.alts || [])]).filter(Boolean));
  const firstT = Math.min(...items.map((x) => x.t));
  const V = (kind, it, c, detail) => out.push({ kind, code: c, term: it.term, detail });
  // lim: the last term index that still counts (t - 1 for a prerequisite, t for "prerequisite or concurrent")
  const req = (it, c, e, lim, word) => {
    e = strip(e, it.codes);
    const at = (m) => (k) => m.has(k) && m.get(k) <= lim;
    // "MATH 1050 or higher" (the catalog's sentence for this class): a higher class of the same subject, named
    // in time, also meets it (MATH 1080 for PHYS 2010 in Forensic Science AS, as in UVU's own semester map)
    const text = String(fact(c).prereqText || '');
    const higher = (k) => new RegExp(`\\b${k}\\s+or\\s+higher\\b`, 'i').test(text)
      && [...namedAt].some(([n, t]) => t <= lim && n.split(' ')[0] === k.split(' ')[0] && level(n) > level(k));
    const T1 = (k) => at(namedAt)(k) || higher(k);
    if (!e || sat(e, T1)) return;
    const miss = leaves(e).filter((k) => !T1(k));
    const say = (kind) => V(kind, it, c, `${c} in ${it.term} ${word} ${JSON.stringify(e)}; not named before it: ${[...new Set(miss)].join(', ')}`);
    const T2 = (k) => T1(k) || at(altAt)(k);
    if (sat(e, T2)) return say('other-half');
    const T2b = (k) => T2(k) || at(altOutAt)(k);
    if (sat(e, T2b)) return say('other-half-needed-first');
    const T3 = (k) => T2b(k) || at(hintAt)(k);
    if (sat(e, T3)) return say('box-earlier-named');
    const T4 = (k) => T3(k) || at(boxAt)(k);
    // every class the row offers meets it (with whatever the plan's other lists may hold)
    const anyPick = (x) => sat(x, T3) || boxes.some((b) => b.t <= lim && b.picks.length && b.picks.every((o) => sat(x, (k) => T3(k) || o.codes.includes(k) || (o.alts || []).includes(k))))
      || (x.and ? x.and.every(anyPick) : false);
    if (sat(e, T4)) return say(anyPick(e) ? 'box-any-pick' : 'box-earlier-assumed');
    // The site's own rule (CLAUDE.md): a class from outside the program counts as met, but "A or B" with B in
    // the program waits for B. So: true / false (in the plan, not before it) / null (outside, assumed).
    const ev = (x, T) => {
      if (typeof x === 'string') return T(x) ? true : inPlan(x) ? false : null;
      const v = (x.and || x.or).map((y) => ev(y, T));
      if (x.and) return v.includes(false) ? false : v.includes(null) ? null : true;
      return v.includes(true) ? true : v.includes(false) ? false : null;
    };
    if (ev(e, T4) !== false) return say(sat(e, (k) => T4(k) || (model.mathStart?.assumed && model.mathStart.under.includes(k))) ? 'math-placement' : leaves(e).filter((k) => !T4(k) && !inPlan(k)).every((k) => level(k) < 1000) ? 'placement-below-1000' : 'outside-not-planned');
    const T6 = (k) => T4(k) || boxAt.has(k) || hintAt.has(k);
    const box = ev(e, T6) !== false;
    // UVU's own semester map starts this class in semester 1 and its prerequisite sentence allows a placement
    // score: the plan starts it there too (only for a prerequisite that sits in a box, never a named class)
    say(box && word === 'needs' && it.t === firstT && mapFirst.has(c) && fact(c).prereqNonCourse ? 'uvu-first-semester' : box ? 'order-box' : 'order-class');
  };
  const seen = new Set();
  for (const it of named.slice().sort((a, b) => a.t - b.t)) for (const c of it.codes) {
    // a second enrollment of a repeated class keeps its first one's partners
    if (seen.has(c)) continue;
    seen.add(c);
    const f = fact(c);
    req(it, c, f.prereqs, it.t - 1, 'needs');
    req(it, c, f.precoreqs, it.t, 'needs (before or with it)');
    const cq = (f.coreqs || []).filter((k) => !it.codes.includes(k));
    if (!cq.length) continue;
    const txt = String(f.coreqText || '');
    const e = strip(coreqExpr(txt, cq), it.codes);
    const st = (k) => (namedAt.has(k) ? (namedAt.get(k) <= it.t ? 'ok' : 'later')
      : altAt.has(k) || altOutAt.has(k) ? ((altAt.get(k) ?? altOutAt.get(k)) <= it.t ? 'ok' : 'later')
      : boxAt.has(k) || hintAt.has(k) ? 'box' : 'absent');
    const ss = cq.map(st);
    const within = (...ok) => sat(e, (k) => ok.includes(st(k)));
    if (within('ok')) continue;
    const apart = (k) => { const x = ranIn(ctx.seasons, c), y = ranIn(ctx.seasons, k); return !!x && !!y && ![...x].some((s) => y.has(s)); };
    const kind = within('ok', 'later') ? (cq.some((k, i) => ss[i] === 'later' && apart(k)) ? 'coreq-later-no-shared-season' : 'coreq-later') : within('ok', 'later', 'box') ? 'coreq-box' : 'coreq-not-planned';
    V(kind, it, c, `${c} in ${it.term} goes with ${txt || cq.join(', ')}: ${cq.map((k, i) => `${k} ${ss[i]}`).join(', ')}`);
  }

  // ----- pick lists: some class of the list can be taken in the semester the row is in -----
  const sems = plan.semesters.map((s) => ({ t: ti(s.term), cr: s.items.reduce((a, x) => a + x.credits, 0) }));
  const total = sems.reduce((a, s) => a + s.cr, 0);
  const admT = plan.admission?.admitted ? -Infinity : plan.admission ? ti(plan.semesters[plan.admission.at]?.term || 'Fall 9999') : total < 60 ? -Infinity : Infinity; // (a minor has no admission step: "or Departmental Approval")
  const admit = (c) => fact(c).gate === 'admission' || (model.program.admissionInfo?.gated || []).includes(c);
  const stand = (c) => fact(c).gate === 'advanced-standing' || (admit(c) && /advanced standing/i.test(fact(c).prereqText || ''));
  // (Advanced Standing: ENGL 2010 behind it and, in a degree, 24 credits; a minor or certificate assumes the rest)
  const standing = (t) => (!namedAt.has('ENGL 2010') || namedAt.get('ENGL 2010') < t) && (total < 60 || sems.filter((s) => s.t < t).reduce((a, s) => a + s.cr, 0) >= 24);
  for (const it of items) {
    if (it.kind !== 'choice') continue;
    const u = unitById.get(it.unitId) || unitById.get(String(it.unitId).split('/')[0]);
    const opts = (u?.options || []).filter((o) => !o.codes.some((c) => namedAt.has(c))); // (a named one has its own row)
    if (!opts.length || opts.some((o) => o.codes.some((c) => !fact(c).title))) continue;
    const gated = (o) => o.codes.some((c) => (admit(c) && it.t < admT) || (stand(c) && !standing(it.t)));
    const early = (o) => o.codes.some((c) => {
      const own = [...o.codes, ...(o.alts || [])];
      const has = (k) => [namedAt, altAt, altOutAt, hintAt, boxAt].some((m) => m.has(k) && m.get(k) < it.t);
      const ev = (e) => (typeof e === 'string' ? (has(e) ? true : inPlan(e) ? false : null) : (() => { const v = (e.and || e.or).map(ev); return e.and ? (v.includes(false) ? false : v.includes(null) ? null : true) : v.includes(true) ? true : v.includes(false) ? false : null; })());
      const e = strip(fact(c).prereqs, own);
      return e && ev(e) === false && !(o.alts || []).length;
    });
    const say = (kind) => V(kind, it, it.label, `"${it.label}" in ${it.term}: ${opts.slice(0, 3).map((o) => o.codes.join(' + ')).join(', ')}${opts.length > 3 ? ` and ${opts.length - 3} more` : ''}`);
    if (opts.every(gated)) say('list-gated');
    else if (opts.every((o) => early(o) || gated(o))) say('list-order');
  }

  // ----- student teaching last -----
  const lastC = (c) => /\ball (other )?professional\b/i.test(fact(c).prereqText || '');
  const lasts = named.filter((it) => it.codes.some(lastC));
  if (lasts.length) {
    const lc = lasts.flatMap((x) => x.codes), t0 = Math.min(...lasts.map((x) => x.t));
    const after = items.filter((x) => x.t > t0 && !lasts.includes(x) && !(x.codes || []).some((c) => leaves(fact(c).prereqs).some((k) => lc.includes(k))));
    if (after.length) V('not-last', lasts.find((x) => x.t === t0), lc[0], `${lc.join(', ')} from ${lasts.find((x) => x.t === t0).term}; after it: ${after.slice(0, 5).map((x) => `${x.label} (${x.term})`).join(', ')}`);
  }
  return out;
}

// What a plan looks like from outside, for before / after comparisons.
// A summer holds 9 credits, except classes UVU's own map puts together in one semester (Respiratory Therapy's
// 13-credit summer of the program's second year): those are taken as UVU runs them.
export const wholeBlock = (model, s) => !!model && (model.program.gradPlan || []).some((t) => {
  const of = new Set(t.items.flatMap((x) => [x.code, ...(x.alts || [])]));
  return s.items.every((x) => (x.codes || []).length && x.codes.some((c) => of.has(c)));
});
export function planFacts(plan, cap = CAP, model = null) {
  const sems = plan.semesters.map((s) => ({ term: s.term, credits: s.items.reduce((a, x) => a + x.credits, 0), n: s.items.length, whole: wholeBlock(model, s) }));
  return {
    graduation: plan.graduation, n: sems.length, credits: sems.map((s) => s.credits), total: sems.reduce((a, s) => a + s.credits, 0),
    // (one class bigger than the limit is not a broken limit; a summer holds 9)
    overCap: sems.filter((s) => s.credits > (s.term.startsWith('Summer') && !s.whole ? Math.min(cap, 9) : cap) && s.n > 1).map((s) => s.term),
    warnings: plan.warnings.length, apart: plan.apart?.length || 0,
    rows: plan.semesters.map((s) => [s.term, s.items.map((x) => `${x.id}=${x.label}`).sort()]),
  };
}

// Every program file of both catalog years, built the way js/app.js buildFor builds it, with the code in jsDir
// (default: this checkout's js/). -> { programs: [{ key, id, model() }], plan(model), ctx(key) }
export async function loadAll(jsDir = `${HERE}js`, dataDir = `${HERE}data`) {
  const mod = (f) => import(pathToFileURL(`${jsDir}/${f}`).href);
  const [P, C, D] = await Promise.all([mod('planner.js'), mod('curprereqs.js'), mod('difficulty.js')]);
  const J = (f) => JSON.parse(readFileSync(`${dataDir}/${f}`, 'utf8'));
  const current = J('courses.json'), pc = J('prereq-courses.json'), seasons = J('seasons.json'), diff = J('difficulty.json');
  const years = { current: { dir: '', gened: J('gened.json'), pc }, '2025-2026': { dir: '2025-2026/', gened: J('2025-2026/gened.json'), pc: J('2025-2026/prereq-courses.json') } };
  const programs = [];
  for (const [yr, y] of Object.entries(years)) for (const f of readdirSync(`${dataDir}/${y.dir}programs`)) {
    if (!f.endsWith('.json') || f.startsWith('_') || f === 'index.json') continue;
    const id = f.slice(0, -5);
    programs.push({ key: `${yr}/${id}`, id, yr, model(mathPlacement = true) {
      const raw = J(`${y.dir}programs/${f}`);
      const { program, extraCourses } = yr === 'current' ? { program: raw, extraCourses: pc } : C.forCatalogYear(raw, { current, currentPC: pc, yearPC: y.pc });
      return P.buildModel(program, { extraCourses, gened: y.gened, seasons, mathPlacement });
    } });
  }
  const hard = (it, partners) => D.isHard(it, diff, partners);
  return {
    programs, P,
    // the default plan a new visitor sees: nothing taken, 16 credits, no summers, hard classes spread
    plan: (model, opts = {}, done = new Set()) => P.makePlan(model, done, { start: START, maxCredits: CAP, summers: false, hard, ...opts }),
    ctx: (key) => ({ gened: years[key.split('/')[0]].gened, seasons, current }),
  };
}
