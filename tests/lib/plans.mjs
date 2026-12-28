// Shared by planner-all / moves-all / balance-all: every program's model and the plan invariants.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildModel, evalReq, haveSet } from '../../js/planner.js';
import { forCatalogYear } from '../../js/curprereqs.js';

const ROOT = fileURLToPath(new URL('../../data/', import.meta.url));
const DIRS = ['programs', '2025-2026/programs'];
export const START = { season: 'Fall', year: 2026 };
export const CAP = 16;

const readJSON = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };
export const SEASONS = readJSON(ROOT + 'seasons.json');
const CURRENT = readJSON(ROOT + 'courses.json');
const EXTRA = { current: { extraCourses: readJSON(ROOT + 'prereq-courses.json'), gened: readJSON(ROOT + 'gened.json'), seasons: SEASONS },
  '2025-2026': { extraCourses: readJSON(ROOT + '2025-2026/prereq-courses.json'), gened: readJSON(ROOT + '2025-2026/gened.json'), seasons: SEASONS } };

export function programFiles() {
  const out = [];
  for (const d of DIRS) for (const f of readdirSync(ROOT + d)) {
    if (!f.endsWith('.json') || f.startsWith('_') || f === 'index.json') continue;
    out.push({ key: `${d.replace('/programs', '').replace('programs', 'current')}/${f.replace('.json', '')}`, id: f.replace('.json', ''), path: ROOT + d + '/' + f });
  }
  return out;
}

// strip a course's own code from its prereq expression (catalog quirk: MUSC 1110 lists MUSC 1110)
function stripCodes(e, codes) {
  if (!e) return null;
  if (typeof e === 'string') return codes.includes(e) ? null : e;
  const k = e.and ? 'and' : 'or';
  const v = e[k].map((x) => stripCodes(x, codes)).filter(Boolean);
  return v.length === 0 ? null : v.length === 1 ? v[0] : { [k]: v };
}

// seasons a class ran in (seasons.json, 2+ terms), or null (not limited)
function ranIn(code) {
  const idx = SEASONS?.courses?.[code];
  return idx && idx.length >= 2 ? new Set(idx.map((i) => SEASONS.terms[i].season)) : null;
}
const shareSeason = (a, b) => { const x = ranIn(a), y = ranIn(b); return !x || !y || [...x].some((s) => y.has(s)); };

export function checkPlan(model, plan, cap = CAP, taken = new Set()) {
  const out = [];
  const courses = model.program.courses || {};
  const planned = plan.semesters.flatMap((s) => s.items);
  const planCodes = new Set([...Object.keys(model.byCode), ...planned.flatMap((x) => x.codes || [])]);
  const inProgram = (c) => planCodes.has(c);
  // codes an item finishes: a course unit counts all its alternatives
  const finishes = (it) => {
    const u = model.byCode[it.code];
    if (it.kind === 'course' && u) return u.codes;
    return it.codes || [];
  };
  const done = haveSet(model, taken);
  plan.semesters.forEach((s) => {
    const sum = s.items.reduce((a, x) => a + x.credits, 0);
    if (Math.abs(sum - s.credits) > 1e-9) out.push(`${s.term}: credits ${s.credits} != sum ${sum}`);
    if (s.credits > cap && s.items.length > 1) out.push(`${s.term}: ${s.credits} credits > cap ${cap}`);
    const now = new Set(done);
    for (const it of s.items) finishes(it).forEach((c) => now.add(c));
    // coreqs share the term (a lab never lands before or after its lecture)
    const here = new Set();
    for (const it of s.items) finishes(it).forEach((c) => here.add(c));
    for (const it of s.items) {
      // a second enrollment of a repeated course (SW 4810R twice) keeps its first term's partners
      const repeatTake = /#(r[2-9]|r\d\d|t\d)/.test(it.id);
      const own = it.codes || [];
      for (const code of own) {
        const c = courses[code] || {};
        const pre = stripCodes(c.prereqs ?? null, own);
        if (!evalReq(pre, done, inProgram)) out.push(`${code} in ${s.term} before its prereqs ${JSON.stringify(pre)}`);
        const pc = stripCodes(c.precoreqs ?? null, own);
        if (!evalReq(pc, now, inProgram)) out.push(`${code} in ${s.term} before its prereq-or-coreqs ${JSON.stringify(pc)}`);
        // (coreqs that never run in the same season, SPAN 4100 Spring / LANG 4200 Fall, are taken in their own seasons)
        const cq = (c.coreqs || []).filter((k) => !own.includes(k) && inProgram(k) && shareSeason(code, k));
        // "A or B" coreqs (catalog text with "or", no "and"/brackets): one of them is enough
        const anyOne = cq.length > 1 && /\bor\b/i.test(c.coreqText || '') && !/\band\b|[()]/i.test(c.coreqText || '');
        const ok = repeatTake ? (k) => now.has(k) : (k) => here.has(k);
        if (anyOne ? !cq.some(ok) : cq.some((k) => !ok(k))) out.push(`${code} coreqs ${cq.join(anyOne ? ' or ' : ', ')} not in the same term`);
      }
    }
    for (const it of s.items) finishes(it).forEach((c) => done.add(c));
  });
  // every unit placed with its credits
  const ids = new Map();
  for (const it of planned) ids.set(it.unitId, (ids.get(it.unitId) || 0) + it.credits);
  for (const u of model.units) {
    if (u.kind === 'course') {
      if (!ids.has(u.id)) out.push(`${u.id} never placed`);
      continue;
    }
    // (a free elective box needs less when "Needed first" classes from outside the program fill part of it)
    const need = (u.kind === 'choice' ? (u.pick?.credits ?? u.credits) : u.credits) - (plan.electiveCover?.[u.id] || 0);
    let got = ids.get(u.id) || 0;
    for (const [k, v] of ids) if (k.startsWith(u.id + '/')) got += v;
    if (got + 1e-9 < need) out.push(`${u.id} (${u.label}) placed ${got} of ${need} credits`);
  }
  return out;
}

// every program file, built the way the site builds it: [{ key, id, model(mathPlacement = true) }]
export function allPrograms() {
  return programFiles().map((f) => ({ ...f, model(mathPlacement = true) {
    const yr = f.key.split('/')[0];
    const raw = JSON.parse(readFileSync(f.path, 'utf8'));
    const { program, extraCourses } = yr === 'current' ? { program: raw, extraCourses: EXTRA.current.extraCourses }
      : forCatalogYear(raw, { current: CURRENT, currentPC: EXTRA.current.extraCourses, yearPC: EXTRA[yr].extraCourses });
    return buildModel(program, { ...EXTRA[yr], extraCourses, mathPlacement });
  } }));
}
