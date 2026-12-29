// Classes the default plan lost since 1115a33 (before the hand readings) that a planned class still names.
// node scripts/check-dropped.mjs            list them, every program, both years (exit 1 if one is not covered)
// node scripts/check-dropped.mjs --save f   write the default plans' classes to f (run it in the old tree)
// A lost class is COVERED when the sentence's other choices are in the plan ("HIST 1700 or CJ 1010"), or its
// "or" holds a class of an option box still in the plan. A class the reading needs outright is never covered.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildModel, makePlan, codesOf } from '../js/planner.js';
import { forCatalogYear, programWithCurrentPrereqs } from '../js/curprereqs.js';
import { combinePrograms } from '../js/programs.js';

const D = new URL('../data/', import.meta.url);
const J = (f) => JSON.parse(readFileSync(new URL(f, D), 'utf8'));
let X = null;
const ctx = () => (X ??= { current: J('courses.json'), currentPC: J('prereq-courses.json'), seasons: J('seasons.json'), gened: { '': J('gened.json'), '2025-2026/': J('2025-2026/gened.json') }, yearPC: J('2025-2026/prereq-courses.json') });
export const programKeys = () => ['', '2025-2026/'].flatMap((d) => readdirSync(new URL(`${d}programs`, D)).filter((f) => f.endsWith('.json') && !f.startsWith('_') && f !== 'index.json').map((f) => d + f.slice(0, -5)));

export function defaultPlan(key) {
  const dir = key.startsWith('2025-2026/') ? '2025-2026/' : '', id = key.slice(dir.length), { current, currentPC, seasons, gened, yearPC } = ctx();
  const raw = J(`${dir}programs/${id}.json`);
  const comb = combinePrograms([{ id, program: dir ? programWithCurrentPrereqs(raw, current) : raw }]);
  const model = buildModel(comb, { extraCourses: dir ? forCatalogYear(comb, { current, currentPC, yearPC }).extraCourses : currentPC, gened: gened[dir], seasons });
  return { model, plan: makePlan(model, new Set(), { maxCredits: 16, start: { season: 'Spring', year: 2027 }, summers: false, grades: {} }) };
}
export const classesOf = (plan) => [...new Set(plan.semesters.flatMap((s) => s.items.flatMap((i) => i.codes || [])))].sort();

// the reading as a list of clauses that must each be met by one of their classes
export const clauses = (e) => (!e ? [] : typeof e === 'string' ? [[e]] : e.and ? e.and.flatMap(clauses)
  : e.or.map(clauses).reduce((a, b) => a.flatMap((p) => b.map((q) => [...p, ...q]))));

// [{ lost, by, field, clause, covered }] for one program; oldCodes = its old default plan's classes
export function droppedButNamed(key, oldCodes) {
  const { model, plan } = defaultPlan(key);
  const have = new Set(classesOf(plan)), lost = new Set(oldCodes.filter((c) => !have.has(c)));
  if (!lost.size) return [];
  const boxes = new Set(plan.semesters.flatMap((s) => s.items.filter((i) => i.kind === 'choice').map((i) => i.unitId)));
  const pickable = new Set(model.units.filter((u) => boxes.has(u.id)).flatMap((u) => (u.options || []).flatMap((o) => o.codes)));
  // "MAT 1010 or higher": a math choice with only higher classes, planned in an earlier semester
  const semOf = (f) => plan.semesters.findIndex((s) => s.items.some(f)), num = (c) => +c.match(/\d{4}/)[0];
  const higher = (k, by) => new RegExp(`${k.replace(' ', '\\s*')} or higher`, 'i').test((model.program.courses[by]?.prereqText || '').replace(/\s+/g, ' ')) && model.units.find((u) => u.kind === 'choice' && u.options?.length
    && u.options.every((o) => o.codes.every((c) => /^(MAT|MATH|STAT) /.test(c) && num(c) > num(k))) && semOf((i) => i.unitId === u.id) >= 0 && semOf((i) => i.unitId === u.id) < semOf((i) => (i.codes || []).includes(by)));
  // ... or a higher math class the program itself requires, planned in an earlier semester (MATH 1080 for PHYS 2010)
  const said = (k, by) => new RegExp(`${k.replace(' ', '\\s*')} or higher`, 'i').test((model.program.courses[by]?.prereqText || '').replace(/\s+/g, ' '));
  const row = (k, by) => /^MATH? /.test(k) && said(k, by) && model.units.find((u) => u.kind === 'course' && !u.outside && /^MATH? /.test(u.code) && num(u.code) > num(k)
    && semOf((i) => i.unitId === u.id) >= 0 && semOf((i) => i.unitId === u.id) < semOf((i) => (i.codes || []).includes(by)));
  // ... or its lecture, in the same semester, accepts a class already behind it (ZOOL 2420 takes "CHEM 1110 or CHEM
  // 1210"; its lab ZOOL 2425 names CHEM 1110 only), or the program's own twin of the class is behind it (SOC 3110 for
  // PSY 3110: same number, credits and prerequisites)
  const at = (c) => semOf((i) => (i.codes || []).includes(c)), C = model.program.courses;
  const pair = (k, by) => [...have].filter((p) => (C[by]?.coreqs || []).includes(p) && (C[p]?.coreqs || []).includes(by) && at(p) === at(by))
    .flatMap((p) => clauses(C[p]?.prereqs).filter((cl) => cl.includes(k)).flat()).find((c) => c !== k && have.has(c) && at(c) < at(by));
  const twin = (k, by) => [...have].find((c) => c.split(' ')[1] === k.split(' ')[1] && c.split(' ')[0] === by.split(' ')[0] && at(c) < at(by)
    && C[k]?.prereqText && C[c]?.prereqText === C[k].prereqText && C[c].credits === C[k].credits);
  const out = [];
  for (const by of have) for (const field of ['prereqs', 'precoreqs']) for (const clause of clauses(model.program.courses[by]?.[field])) {
    for (const k of clause) if (lost.has(k)) out.push({ key, lost: k, by, field, clause: [...new Set(clause)], covered: clause.find((c) => have.has(c)) || (row(k, by) && `${row(k, by).code} (or higher)`) || (higher(k, by) && `${higher(k, by).label} (or higher)`) || (clause.find((c) => pickable.has(c)) && `${clause.find((c) => pickable.has(c))} in a choice box`) || (pair(k, by) && `${pair(k, by)} (its lecture takes it)`) || (twin(k, by) && `${twin(k, by)} (the same class)`) || null });
  }
  const seen = new Set();
  return out.filter((r) => { const s = [r.lost, r.by, r.field, r.clause].join('|'); return !seen.has(s) && seen.add(s); });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const save = process.argv.indexOf('--save');
  if (save > 0) writeFileSync(process.argv[save + 1], JSON.stringify(Object.fromEntries(programKeys().map((k) => { try { return [k, classesOf(defaultPlan(k).plan)]; } catch { return [k, []]; } })), null, 0).replaceAll('],"', '],\n"') + '\n');
  else {
    const old = JSON.parse(readFileSync(new URL('../tests/fixtures/default-plans-1115a33.json', import.meta.url), 'utf8'));
    let n = 0; const rows = [];
    for (const k of programKeys()) if (old[k]) { n++; rows.push(...droppedButNamed(k, old[k])); }
    for (const r of rows) console.log(`${r.covered ? 'covered by ' + r.covered : 'NOT COVERED'}: ${r.key} lost ${r.lost}; ${r.by} ${r.field} names ${r.clause.join(' | ')}`);
    const bad = rows.filter((r) => !r.covered).length;
    console.log(`${n} programs, ${rows.length} rows, ${bad} not covered`);
    process.exit(bad ? 1 : 0);
  }
}