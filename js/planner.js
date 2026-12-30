// Smart Advisor planner: pure functions, used by the browser (js/app.js) and Node tests.
// Program JSON comes from scripts/fetch-program.mjs.
import { gatesOf, mainGate, STANDING_RULE } from './phases.js';
import { seasonTable, offeredIn, offeredLabel, gradeMeets, electiveKind, courseLevel, isUpper, isBachelor, BACHELOR } from './rules.js';
import { areasFor, languageRow } from './gened.js';
import { admissionGrades } from './matric.js';
export { planPhases } from './phases.js';

// ---------- model ----------
// Units are the things a student has to finish:
//   course      one required course (alts: any one of the codes counts)
//   choice      "complete one of" / "N credits from" a list (options may be shown as their own boxes)
//   option      a course inside a choice group (only built when the group has real prereqs)
//   placeholder a Gen Ed distribution or free elective with no fixed course
const MAX_OPTION_BOXES = 8;
// The plan may run at most this many semesters ahead of the catalog's sample plan (fills a light term
// without pulling a senior class into the first year).
const EARLY_SLACK = 2;
// The most credits planned in a summer semester (summers are shorter; UVU runs fewer classes then).
const SUMMER_MAX = 9;
// opts (all optional):
//   extraCourses  catalog entries for prereqs outside the program (data/prereq-courses.json): those become
//                 "Needed first" boxes instead of being assumed done
//   gened         data/gened.json: an outside prereq on a Gen Ed list the program has a box for (MATH 1050 ->
//                 Quantitative Literacy) is planned in that box instead of as an extra class
//   seasons       data/seasons.json: which semesters each course is offered (the plan keeps to them)
//   mathPlacement true: the student places into the program's first required math class, so the math beneath it
//                 gets no "Needed first" box (the site's default; firstMath below, docs/class-order-plan.md)
// Prerequisites that depend on the major ("If a computer engineering major, also ECE 2700"; scripts/lib/readings.mjs):
// each course's byMajor cases resolved for this program. A case applies to a major whose name starts with one of
// its names (the longest match wins); two majors need both their cases. No major named: what everyone needs stays.
// Minors and certificates are not majors.
export function forMajor(program) {
  if (!Object.values(program?.courses || {}).some((c) => c?.byMajor)) return program;
  const majors = (program.parts?.length ? program.parts : [program]).map((p) => p.name || '').filter((n) => !/\b(?:minor|certificate|endorsement|licens\w*)\b/i.test(n));
  const pick = (cases, name) => {
    let best = null, len = 0;
    for (const k of cases) for (const m of k.majors) if (m.length > len && name.startsWith(m)) { best = k; len = m.length; }
    return best;
  };
  const courses = {};
  for (const [code, c] of Object.entries(program.courses)) {
    courses[code] = c;
    if (!c?.byMajor) continue;
    const { byMajor, ...rest } = c;
    for (const field of ['prereqs', 'precoreqs']) {
      const cases = byMajor.filter((k) => k.field === field);
      const hit = [...new Set(majors.map((n) => pick(cases, n)).filter(Boolean))];
      if (!hit.length) continue;
      rest[field] = andAll(hit.map((k) => k.read));
      if (field === 'precoreqs') {
        const e = rest.precoreqs, top = !e ? [] : typeof e === 'string' ? [e] : (e.and || []).filter((x) => typeof x === 'string');
        if (top.length) rest.preco = top; else delete rest.preco;
      }
    }
    courses[code] = rest;
  }
  return { ...program, courses };
}

export function buildModel(program, opts = {}) {
  const units = [];
  const byCode = {};
  if (opts.extraCourses) program = { ...program, courses: { ...opts.extraCourses, ...(program.courses || {}) } };
  program = forMajor(program);
  const courses = program.courses || {};
  const planIndex = gradPlanIndex(program.gradPlan || []);
  const planRows = gradPlanRows(program.gradPlan || []);
  const planNamed = new Set((program.gradPlan || []).flatMap((t) => t.items.map((x) => x.code).filter(Boolean)));
  const back = backCoreqs(courses);
  const minPlanSem = (codes) => Math.min(99, ...codes.map((k) => planIndex[k] ?? 99));
  // codes required on their own (a course requirement), which elective lists of the same program can't count
  // again (a minor's required class may still fill a major's list: taken once, it counts for both)
  const reqCodes = new Set(program.requirements.filter((r) => r.type === 'course').flatMap((r) => [r.code, ...(r.alts || [])].map((c) => `${r.prog || ''}|${c}`)));
  // the program page's own "needs admission" list (admissionInfo.gated) adds the admission gate
  const admGated = new Set(program.admissionInfo?.gated || []);
  // (a class its matriculation section asks for first can't wait for the admission itself: Architecture's ARC 2110,
  // "Portfolio acceptance")
  const admFirst = new Set(program.admissionInfo?.beforeFrom === 'matriculation section' ? (program.admissionInfo.before || []).filter((c) => !admGated.has(c)) : []);
  const gatesFor = (code, row) => {
    const g = gatesOf(courses[code], row).filter((x) => x !== 'admission' || !admFirst.has(code));
    return admGated.has(code) && !g.includes('admission') ? ['admission', ...g] : g;
  };
  program.requirements.forEach((r, i) => {
    if (r.type === 'course') {
      const c = courses[r.code] || {};
      const codes = [r.code, ...(r.alts || [])];
      // "A or B" where A needs B: the requirement is met by either, so it needs the easier one's prereqs
      // (codes of the same requirement, and a course naming itself, are not prereqs)
      // (the flowchart and taps keep the listed course's own prereqs)
      const known = codes.filter((k) => courses[k]);
      const prereqs = stripCodes(c.prereqs ?? null, codes);
      const credits = r.credits ?? c.credits ?? 3;
      const repeat = repeatsOf(r, r.code, credits, courses);
      // the code the plan names first: the one the catalog's sample plan uses (ZOOL 2600 for "ZOOL 4400 or ZOOL 2600")
      const planCode = repeat === 1 && !planNamed.has(r.code) ? codes.find((k) => planNamed.has(k) && courses[k]) ?? r.code : r.code;
      const cq = coreqsOf([planCode], codes, courses);
      // two-way coreqs: a lab that names nothing still goes with the lecture that names it
      for (const k of back[planCode] || []) if (!codes.includes(k) && !cq.all.includes(k)) cq.all.push(k);
      // an alternative's own "prereq or concurrent" courses count as prereqs when choosing it (the sample
      // plan's own pick keeps them as "prereq or concurrent")
      const altReq = (k) => k === r.code || k === planCode ? stripCodes(courses[k]?.prereqs ?? null, [k]) : andAll([stripCodes(courses[k]?.prereqs ?? null, [k]), stripCodes(courses[k]?.precoreqs ?? null, [k])]);
      const u = {
        id: r.code, kind: 'course', code: r.code, codes, alts: r.alts || [],
        label: r.code, title: c.title || '', credits, area: r.area, order: i,
        prereqs, coreqAny: cq.any, precoreqs: stripCodes(c.precoreqs ?? null, codes), coreqs: (c.coreqs || []).filter((k) => !codes.includes(k)),
        // the sample plan's own pick of "A or B" waits for its prereqs (ZOOL 2600 after NURS 2310)
        planPrereqs: planCode !== r.code && repeat === 1 ? stripCodes(courses[planCode]?.prereqs ?? null, codes)
          : known.length > 1 && repeat === 1 ? orAll(known.map((k) => stripCodes(altReq(k), codes))) : prereqs,
        planPrecoreqs: andAll([stripCodes((planCode !== r.code && repeat === 1 ? courses[planCode] : c)?.precoreqs ?? null, codes), cq.any]), planCoreqs: cq.all,
        altPrereqs: Object.fromEntries(codes.map((k) => [k, altReq(k)])),
        repeat, planCode, rowCredits: r.credits ?? null,
        gates: Object.fromEntries(codes.map((k) => [k, gatesFor(k, k === r.code ? r : {})])),
        minGrade: r.minGrade ?? c.minGrade ?? null,
        planSem: minPlanSem(codes), prog: r.prog,
      };
      u.gate = mainGate(u.gates[r.code]);
      units.push(u);
      for (const k of u.codes) byCode[k] ??= u;
    } else if (r.type === 'placeholder') {
      const free = /general\s+education/i.test(r.area || '') ? null : electiveKind(r.label, r.area);
      units.push({ id: r.id ?? `ph:${i}`, kind: 'placeholder', label: r.label, title: free && r.recommended?.length ? `${r.text ? `${r.text} ` : ''}Recommended: ${r.recommended.join(', ')}` : r.text || '', credits: r.credits || 0, area: r.area, order: i, planSem: planIndex[r.label] ?? 99, planRows: planRows[r.label], prog: r.prog, ...(free ? { free, upperCr: upperOf(r.label, r.credits || 0, free) } : {}) });
    } else if (r.type === 'choice') {
      const g = { id: r.id ?? `choice:${i}`, kind: 'choice', label: r.label, title: r.text || '', credits: r.credits || 0, pick: r.pick, area: r.area, order: i, options: [], planSem: planIndex[r.label] ?? 99, planRows: planRows[r.label], prog: r.prog, minGrade: r.minGrade ?? null };
      // "complete one of the following tracks": option.section names its track
      if (Array.isArray(r.tracks) && r.tracks.length > 1) {
        g.tracks = r.tracks;
        g.subs = r.subs || [];
        g.trackElectives = r.trackElectives || {};
        g.trackGrades = r.trackGrades || null;
      }
      units.push(g);
      g._raw = r.options;
    }
  });
  // Option courses become their own boxes only when they connect to the program's prereq graph, and only
  // for a short list (a 40-course elective list stays one box).
  for (const g of units.filter((u) => u.kind === 'choice')) {
    // a course required on its own is "not otherwise required": drop it from elective lists, unless the list
    // couldn't be finished without it
    const keep = g._raw.filter((o) => !o.codes.every((c) => reqCodes.has(`${g.prog || ''}|${c}`)));
    const enough = g.pick?.credits ? keep.reduce((a, o) => a + (o.credits ?? courses[o.codes[0]]?.credits ?? 3), 0) >= g.pick.credits : keep.length >= (g.pick?.count ?? 1);
    if (keep.length < g._raw.length && enough) { g.dropped = g._raw.filter((o) => !keep.includes(o)).map((o) => o.codes.join(' + ')); g._raw = keep; }
    const opts = g._raw.map((o, k) => {
      const code = o.codes[0];
      const c = courses[code] || {};
      const own = [...o.codes, ...(o.alts || [])];
      const reqOf = (list) => andAll(list.map((x) => stripCodes(courses[x]?.prereqs ?? null, own)));
      const credits = o.credits ?? c.credits ?? 3;
      const pcq = coreqsOf(o.codes, own, courses);
      for (const x of o.codes) for (const kk of back[x] || []) if (!own.includes(kk) && !pcq.all.includes(kk)) pcq.all.push(kk);
      const gl = [...new Set(o.codes.flatMap((x) => gatesFor(x, o)))];
      return {
        id: `${g.id}/${code}`, kind: 'option', group: g.id, code, codes: o.codes, alts: o.alts || [],
        label: o.codes.join(' + '), title: o.codes.map((x) => courses[x]?.title || '').filter(Boolean).join(' + '),
        credits, area: g.area, order: g.order + (k + 1) / 100,
        // an option "A or B" (alts) can be met by either one's prereqs
        prereqs: reqOf(o.codes), precoreqs: null, coreqs: [],
        planPrereqs: o.alts?.length && o.alts.some((x) => courses[x]) ? orAll([reqOf(o.codes), reqOf(o.alts.filter((x) => courses[x]))]) : reqOf(o.codes),
        // used only by the semester plan (the flowchart keeps options free of coreq links)
        planPrecoreqs: andAll([...o.codes.map((x) => stripCodes(courses[x]?.precoreqs ?? null, own)), pcq.any]),
        planCoreqs: pcq.all, coreqAny: pcq.any,
        section: o.section, repeat: o.codes.length === 1 ? repeatsOf(o, code, credits, courses) : 1,
        gates: Object.fromEntries(o.codes.map((x) => [x, gatesFor(x, o)])), gate: mainGate(gl),
        // inside a track: a pick-list choice (sub), advice only (recommended), or the tracks' shared list
        sub: o.sub ?? null, recommended: !!o.recommended, shared: !!o.shared,
        minGrade: o.minGrade ?? c.minGrade ?? g.minGrade ?? null,
        planSem: minPlanSem(own), prog: g.prog,
      };
    });
    delete g._raw;
    g.options = opts;
    g.showOptions = opts.length <= MAX_OPTION_BOXES && opts.some((o) => codesOf(o.prereqs).some((x) => byCode[x]));
  }
  matchPlanLabels(program.gradPlan || [], units);
  mapNamed(program.gradPlan || [], units, new Set([...reqCodes].map((k) => k.split('|')[1])));
  secondHalf(program.gradPlan || [], units);
  linkWordPrereqs(units, courses);
  const mathStart = firstMath(units, courses);
  addOutsidePrereqs(units, byCode, courses, opts.gened, program.parts, mathStart, !!opts.mathPlacement);
  const model = { program, units, byCode, mathStart, seasons: opts.seasons ? (opts.seasons.of ? opts.seasons : seasonTable(opts.seasons)) : null };
  // choiceRemaining needs the whole program to count each finished class once; a free elective box counts
  // classes from outside the program
  for (const u of units) if (u.kind === 'choice' || u.free) Object.defineProperty(u, '_model', { value: model, enumerable: false });
  computeDepths(model);
  return model;
}

// Two-way coreqs: back[Y] = courses that name Y as a coreq while Y doesn't name them (the catalog often
// lists the coreq on the lecture only). "A or B" coreq lists (one is enough) are not reversed.
function backCoreqs(courses) {
  const back = {};
  for (const [x, c] of Object.entries(courses)) {
    const cq = c.coreqs || [];
    const t = String(c.coreqText || '');
    if (!cq.length || (cq.length > 1 && /\bor\b/i.test(t) && !/\band\b|[()]/i.test(t))) continue;
    // (of "(DANC 4270R or 3270R) and ..." nothing is asked for by name)
    for (const y of coreqsOf([x], [], courses).all) {
      const yc = courses[y];
      if (y === x || (yc && ((yc.coreqs || []).includes(x) || String(yc.coreqText || '').includes(x)))) continue;
      (back[y] ??= []).push(x);
    }
  }
  return back;
}
// Sample-plan rows the catalog labels loosely ("Complete one of the following:") go to the choice groups
// no row named, in catalog order.
function matchPlanLabels(terms, units) {
  const labels = new Set(units.map((u) => u.label));
  const free = units.filter((u) => u.kind === 'choice' && u.planSem === 99);
  terms.forEach((t, s) => t.items.forEach((x) => {
    if (x.code || !x.label || labels.has(x.label) || !/^(complete|choose|select)\b/i.test(x.label)) return;
    const g = free.shift();
    if (g) g.planSem = s;
  }));
}
// A list whose own classes UVU's map names, enough of them to fill it (Ballet's "two semesters required" list: DANC 4210R in
// semesters 7 and 8), has its place there, whatever row its name also fits.
function mapNamed(terms, units, required) {
  const rows = terms.flatMap((t, s) => t.items.filter((x) => x.code).map((x) => ({ s, code: x.code, credits: x.credits || 0 })));
  const lists = units.filter((u) => u.kind === 'choice' && !u.tracks && u.credits > 0);
  const own = (u) => new Set(u.options.flatMap((o) => [...o.codes, ...(o.alts || [])]).filter((c) => !required.has(c)));
  for (const u of lists) {
    const codes = own(u), mine = rows.filter((r) => codes.has(r.code));
    if (!mine.length || mine.reduce((a, r) => a + r.credits, 0) < u.credits) continue;
    if (lists.some((v) => v !== u && mine.some((r) => own(v).has(r.code)))) continue; // (it may stand for the other list)
    u.planSem = mine[0].s;
    u.planRows = mine.map(({ s, credits }) => ({ s, credits }));
    u.named = true;
  }
}
// "Ballet I or II" and then "Ballet II" again on a row of its own: the map's Ballet I semesters belong to the first row, and
// the second one, which the map doesn't name, comes after them.
function secondHalf(terms, units) {
  const at = new Map();
  terms.forEach((t, s) => t.items.forEach((x) => { if (x.code) at.set(x.code, s); }));
  for (const u of units) {
    if (u.kind !== 'course' || at.has(u.code) || u.codes.length > 1 || u.planSem === 99) continue;
    const first = units.find((v) => v !== u && v.kind === 'course' && v.codes.includes(u.code) && at.has(v.code));
    if (first) u.planSem = at.get(first.code) + (u.repeat || 1); // (the semester its last take falls in)
  }
}
// Prereqs written in words that name a requirement of the program ("completion of a university-level
// statistics course" -> the "University-level statistics course" group): that group is planned first.
function linkWordPrereqs(units, courses) {
  const named = units.filter((u) => (u.kind === 'choice' || u.kind === 'placeholder') && String(u.label || '').length >= 15)
    .map((u) => ({ u, l: String(u.label).toLowerCase().replace(/[:.]+$/, '') }));
  if (!named.length) return;
  const link = (x, codes) => {
    const t = codes.map((c) => String(courses[c]?.prereqText || '').toLowerCase()).join(' ');
    if (!t) return;
    const after = named.filter(({ u, l }) => u.id !== x.id && u.id !== x.group && t.includes(l)).map(({ u }) => u.id);
    if (after.length) x.afterUnits = after;
  };
  for (const u of units) {
    if (u.kind === 'course') link(u, [u.code]);
    if (u.kind === 'choice') for (const o of u.options) link(o, o.codes);
  }
}

// Upper-division credits a box stands for: an "upper" elective box all of it; "Any course 1000 or higher
// (9 credit hours must be upper division)" 9; anything else 0.
function upperOf(label, credits, kind) {
  if (kind === 'upper') return credits;
  const m = String(label || '').match(/(\d+)\s*(?:credits?|credit hours|hours)?\s*(?:must be|of which must be)\s*upper|(\d+) of which must be upper|including (\d+) (?:credits of )?upper/i);
  const n = m ? +(m[1] || m[2] || m[3]) : 0;
  return Math.min(credits, n);
}

// ---------- math placement ----------
// Tim, 2026-12-27: a plan assumes the student starts in the program's first math class, as UVU's own maps do.
// The rule: first math = the lowest-numbered MAT / MATH / STAT class with a required row of its own (not one side
// of a list), when its catalog entry accepts a placement score. Only math classes beneath it (its prerequisites,
// theirs, and so on) that the program itself doesn't hold are assumed. A list of math classes that offers a lower
// one leaves the first math open: nothing is assumed. With a minor added, the major's first math decides (one
// student, one placement); the minor's only when the major requires no math.
// -> { into, title, under: [the math classes beneath it], skips: whether that leaves a class out, assumed } | null
const MATHS = /^(MAT|MATH|STAT) /;
function firstMath(units, courses) {
  for (const prog of new Set(units.map((u) => u.prog))) {
    const mine = units.filter((u) => u.prog === prog);
    const rows = mine.filter((u) => u.kind === 'course' && MATHS.test(u.planCode)).sort((a, b) => courseLevel(a.planCode) - courseLevel(b.planCode));
    if (!rows.length) continue;
    const into = rows[0].planCode;
    if (!/placement|\bACT\b|test score/i.test(courses[into]?.prereqText || '')) return null;
    const lists = mine.filter((u) => u.kind === 'choice' && !u.tracks && u.options.length && u.options.every((o) => o.codes.every((c) => MATHS.test(c))));
    if (lists.some((u) => u.options.some((o) => o.codes.some((c) => courseLevel(c) < courseLevel(into))))) return null;
    const under = new Set();
    const walk = (c) => { for (const k of codesOf(courses[c]?.prereqs)) if (MATHS.test(k) && k !== into && !under.has(k)) { under.add(k); walk(k); } };
    walk(into);
    return { into, title: courses[into]?.title || '', under: [...under], skips: false, assumed: false };
  }
  return null;
}
// Does this student need the math before the program's first math class? saved = their own answer
// (settings.intro.math = { code, start }), else: they have (or are in) a lower math class.
export function needsEarlierMath(ms, taken, saved = null) {
  if (!ms) return false;
  // (can't start in MATH 1210 = can't in anything above it either; "I start there" only speaks for that class)
  if (saved?.start === false && (saved.code === ms.into || ms.under.includes(saved.code))) return true;
  if (saved?.start === true && saved.code === ms.into) return false;
  const num = /^MATH? /.test(ms.into) ? courseLevel(ms.into) : 0;
  return [...taken].some((c) => ms.under.includes(c) || (/^MATH? \d{4}/.test(c) && courseLevel(c) < num));
}

// Prerequisites from outside the program (MATH 1050 before EE's MATH 1210) used to be assumed done. Now each
// becomes a "Needed first" course box (kind 'course', outside: true, neededFor: the classes that need it),
// unless the program has a Gen Ed box whose list holds it: then that box is planned first instead
// (afterUnits) and remembers the class (suggest). Only direct prerequisites of required courses, and only
// ones the catalog has an entry for; the new box's own prerequisites are not added (placement tests and
// earlier schooling usually cover them; the box can be tapped as "already have it").
// parts: the programs joined (combinePrograms). With a minor added, an option of one of the minor's choice
// lists does not fill an "A or B" of the first program's class: nobody has picked it (the NSS certificate +
// History minor lost POLS 1100 to "HIST 2700 is in a list"). A class the minor requires does.
// ms, assume: math beneath the program's first math class (firstMath above) gets no box when assume is on; when it
// is off its box says so (placement: the class a placement score would start the student in).
function addOutsidePrereqs(units, byCode, courses, gened, parts, ms = null, assume = false) {
  const placed = (codes) => !!ms && codes.some((c) => ms.under.includes(c));
  if (ms) ms.assumed = assume;
  const isMinor = (p) => /\bminor\b/i.test(p.name || '');
  const minors = new Set(parts?.length > 1 && !isMinor(parts[0]) ? parts.filter(isMinor).map((p) => p.id) : []);
  const all = new Set(), sure = new Set(); // sure: all without the minor's choice lists
  for (const u of units) {
    const codes = [...(u.codes || []), ...(u.options || []).flatMap((o) => [...o.codes, ...(o.alts || [])])];
    for (const c of codes) { all.add(c); if (u.kind !== 'choice' || !minors.has(u.prog)) sure.add(c); }
  }
  const geBoxes = gened?.areas ? units.filter((u) => u.kind === 'placeholder' && /general\s+education/i.test(u.area || ''))
    .map((u) => ({ u, codes: new Set(areasFor(u.label).flatMap((k) => gened.areas.filter((a) => a.key === k).flatMap((a) => (a.courses || []).map((c) => c.code)))
      .filter((c) => languageRow(u) !== '2020' || /\b2020G?$/.test(c))) }))
    .filter((b) => b.codes.size) : [];
  // "or higher": a class the program already covers with a higher course of the same subject that builds on
  // it (EE's MATH 1210 needs MATH 1050 + 1060 or MATH 1080), so "ECE 1000 needs MATH 1060" adds no box.
  // (Only through classes outside the program: MATH 1220 -> MATH 1210 -> MATH 1080 doesn't count, MATH
  // 1210's own box covers that.)
  const under = new Map(); // program course -> outside classes beneath it
  // (an honors twin, MATH 1210H, counts as the program's MATH 1210)
  const inAll = (k) => all.has(k) || all.has(k.replace(/(\d{4})[A-Z]+$/, '$1'));
  const beneathOf = (c) => {
    if (under.has(c)) return under.get(c);
    const seen = new Set();
    let front = [c];
    for (let d = 0; d < 4 && front.length; d++) {
      const next = [];
      for (const x of front) for (const k of [...codesOf(courses[x]?.prereqs), ...codesOf(courses[x]?.precoreqs)]) if (!inAll(k) && !seen.has(k)) { seen.add(k); next.push(k); }
      front = next;
    }
    under.set(c, seen);
    return seen;
  };
  const progCourses = units.filter((u) => u.kind === 'course').flatMap((u) => u.codes);
  const covered = (x, dep) => {
    const [subj, num] = [x.split(' ')[0], courseLevel(x)];
    // (the class's own lab or lecture is not a higher class: DCPR 2410 and DCPR 2410L both need DCPR 2400)
    return progCourses.some((c) => !dep.codes.includes(c) && !(dep.planCoreqs || []).includes(c) && c.split(' ')[0] === subj && courseLevel(c) > num && beneathOf(c).has(x));
  };
  const orHigher = (known, dep) => known.find((k) => /^MATH? /.test(k) && new RegExp(`${k.replace(' ', '\\s*')}[^.;]{0,12}\\bor (?:higher|above)`, 'i').test(courses[dep.code]?.prereqText || ''));
  const mathAbove = (known, dep) => {
    const c = orHigher(known, dep);
    return c && units.find((u) => u.kind === 'choice' && !u.tracks && u.options.length && u.options.every((o) => o.codes.every((k) => MATHS.test(k) && courseLevel(k) > courseLevel(c))));
  };
  // "MATH 1050 or higher" where the program itself requires a higher math class that isn't built on MATH 1050 (Forensic
  // Investigation: PHYS 2010, and MATH 1080, which covers MATH 1050 and 1060): that class is the one it waits for
  const mathRow = (known, dep) => {
    const c = orHigher(known, dep);
    const waits = (k, seen = new Set()) => codesOf(courses[k]?.prereqs).some((x) => dep.codes.includes(x) || (!seen.has(x) && waits(x, seen.add(x))));
    // (a class beneath the first math class is already assumed done: no line for it)
    const rows = c && !ms?.under?.includes(c) ? units.filter((u) => u.kind === 'course' && !u.outside && u !== dep && /^MATH? /.test(u.code) && courseLevel(u.code) > courseLevel(c) && !waits(u.code)) : [];
    const row = rows.sort((a, b) => courseLevel(a.code) - courseLevel(b.code))[0];
    return row && { c, by: row.code };
  };
  const added = new Map();
  // codes: the alternatives (any one will do); group: every outside code of that "or" (MATH 1050 + 1060 or
  // MATH 1080): the box stands for all of them, so a missing one is no longer assumed done
  const skipped = []; // left to a higher class of the program ("covered")
  const need = (codes, dep, group = codes, force = false) => {
    if (!force && codes.some((c) => covered(c, dep))) { skipped.push([codes, dep, group]); return; }
    // (developmental classes below 1000, MAT 0920, are left to placement)
    const known = codes.filter((c) => courses[c] && courseLevel(c) >= 1000);
    if (!known.length) return;
    // "MAT 1010 or higher": the degree's own math choice, every option of which is higher, already covers it
    const own = mathRow(known, dep);
    if (own) { dep.prereqs = swapCode(dep.prereqs, own.c, own.by); dep.planPrereqs = swapCode(dep.planPrereqs, own.c, own.by); return; }
    const higher = mathAbove(known, dep);
    if (higher) { (dep.afterUnits ??= []).includes(higher.id) || dep.afterUnits.push(higher.id); return; }
    const ge = geBoxes.find((b) => known.some((c) => b.codes.has(c)));
    if (ge) {
      (dep.afterUnits ??= []).includes(ge.u.id) || dep.afterUnits.push(ge.u.id);
      const pick = known.find((c) => ge.codes.has(c));
      (ge.u.suggest ??= []).includes(pick) || ge.u.suggest.push(pick);
      (ge.u.suggestFor ??= []).includes(dep.code) || ge.u.suggestFor.push(dep.code);
      if (dep.planSem < 99) ge.u.planSem = Math.min(ge.u.planSem, Math.max(0, dep.planSem - 1));
      return;
    }
    if (force) return; // (only a Gen Ed box is named this way; no new "Needed first" box)
    const skip = placed(known);
    if (skip) { ms.skips = true; if (assume) return; }
    let x = known.map((c) => added.get(c)).find(Boolean);
    if (!x) {
      const key = known[0];
      const c = courses[key];
      const codesAll = [...new Set([...known, ...group])];
      x = {
        id: key, kind: 'course', code: key, codes: codesAll, alts: known.slice(1), shown: known, label: key, title: c.title || '',
        credits: c.credits ?? 3, area: 'Needed first', order: dep.order - 0.5, outside: true, neededFor: [], neededCodes: [],
        prereqs: null, precoreqs: null, coreqs: [], planPrereqs: null, planPrecoreqs: null, planCoreqs: [], altPrereqs: {},
        repeat: 1, planCode: key, rowCredits: null, gates: Object.fromEntries(codesAll.map((k) => [k, []])), gate: null,
        minGrade: null, planSem: 99, prog: dep.prog, ...(skip ? { placement: ms.into } : {}),
      };
      for (const k of codesAll) added.set(k, x);
    }
    if (!x.neededFor.includes(dep.code)) x.neededFor.push(dep.code);
    for (const k of dep.codes) if (!x.neededCodes.includes(k)) x.neededCodes.push(k);
    if (dep.planSem < 99) x.planSem = Math.min(x.planSem, Math.max(0, dep.planSem - 1));
    x.order = Math.min(x.order, dep.order - 0.5);
  };
  // A lecture and its lab are taken together, so a class the lecture accepts instead counts for the lab too: ZOOL 2425
  // names only CHEM 1110 where its lecture takes "CHEM 1110 or CHEM 1210", and UVU's own Occupational Therapy
  // Assistant map has CHEM 1210 alone. -> the class of the program the pair takes, or null
  const pairTakes = (c, dep) => {
    for (const p of units) {
      if (p.kind !== 'course' || p === dep || p.outside || !(dep.planCoreqs || []).includes(p.code) || !(p.planCoreqs || []).includes(dep.code)) continue;
      const ors = (e) => (!e || typeof e === 'string' ? [] : e.or ? [e.or] : (e.and || []).flatMap(ors));
      const l = ors(p.prereqs).find((o) => o.includes(c));
      const by = l?.find((k) => typeof k === 'string' && k !== c && progCourses.includes(k));
      if (by) return by;
    }
    return null;
  };
  // The same class in the program's own department: SOC 3030 names PSY 3110 (statistics), and Sociology requires SOC
  // 3110, the same number, credits and prerequisites, which UVU's own map puts right before SOC 3030.
  const twinOf = (c, dep) => {
    const x = courses[c], num = (k) => k.split(' ')[1];
    return units.find((u) => u.kind === 'course' && !u.outside && u !== dep && u.code !== c && num(u.code) === num(c) && u.code.split(' ')[0] === dep.code.split(' ')[0]
      && u.planSem < dep.planSem && x?.prereqText && courses[u.code]?.prereqText === x.prereqText && courses[u.code].credits === x.credits
      && (courses[u.code].title || '').split(' ')[0] === (x.title || '').split(' ')[0])?.code || null;
  };
  const walk = (e, dep) => {
    if (!e) return;
    if (typeof e === 'string') {
      if (all.has(e)) return;
      // (the flowchart's lines stay the catalog's: the lecture already draws that one)
      const pair = pairTakes(e, dep), by = pair || twinOf(e, dep);
      if (by) { if (!pair) dep.prereqs = swapCode(dep.prereqs, e, by); dep.planPrereqs = swapCode(dep.planPrereqs, e, by); return; }
      need([e], dep);
      return;
    }
    if (e.and) { e.and.forEach((x) => walk(x, dep)); return; }
    // "A or B" with one of them in the program: it waits for that one (as before)
    const has = minors.has(dep.prog) ? all : sure;
    if (e.or.some((x) => codesOf(x).some((c) => has.has(c)))) return;
    const plain = e.or.filter((x) => typeof x === 'string');
    if (plain.length) need(plain, dep, codesOf(e)); else walk(e.or[0], dep);
  };
  for (const u of units.filter((x) => x.kind === 'course')) walk(u.prereqs, u);
  // "Covered by a higher class" only holds when that class brought the lower one into the plan. When every class
  // that needs it points at another (ASL 3050, 3060, 3510 ... all need ASL 2020G), nobody did: the Gen Ed box
  // whose list holds it is then planned first and names it (UVU's own map: ASL 2020G in semester 1).
  {
    const planned = (c) => added.has(c) || (assume && placed([c])) || geBoxes.some((b) => (b.u.suggest || []).includes(c));
    for (const [codes, dep, group] of skipped.filter(([codes]) => !codes.some(planned))) need(codes, dep, group, true);
  }
  const extra = [...new Set(added.values())];
  // a lecture and its lab both from outside (CHEM 1210 + CHEM 1215) still go together, both ways
  for (const x of extra) {
    const cq = (courses[x.code]?.coreqs || []).filter((k) => added.has(k) && !x.codes.includes(k));
    for (const y of extra) if (y !== x && (courses[y.code]?.coreqs || []).some((k) => x.codes.includes(k)) && !cq.includes(y.code)) cq.push(y.code);
    x.coreqs = cq; x.planCoreqs = cq;
    // a box's own prerequisites order it after other boxes / program classes (MATH 1050 -> 1060 -> 1210);
    // ones outside everything stay assumed done
    const pre = (k) => stripCodes(courses[k]?.prereqs ?? null, x.codes);
    x.prereqs = x.planPrereqs = x.shown.length > 1 ? orAll(x.shown.map(pre)) : pre(x.code);
    x.altPrereqs = Object.fromEntries(x.shown.map((k) => [k, pre(k)]));
    // ... but one a Gen Ed box holds (ZOOL 1090 needs BIOL 1010 or 1610, a Biology class) goes after that box, which
    // names it. (Outdoor Recreation Management in Spring at 15 credits had ZOOL 1090 first and Biology two years later.)
    const l = x.prereqs?.or || (typeof x.prereqs === 'string' ? [x.prereqs] : []);
    if (!l.length || l.some((c) => typeof c !== 'string' || all.has(c) || added.has(c) || placed([c]))) continue;
    const box = geBoxes.find((b) => l.some((c) => b.codes.has(c)));
    if (!box || (box.u.afterUnits || []).length) continue;
    x.afterUnits = [box.u.id];
    const pick = l.find((c) => box.codes.has(c));
    (box.u.suggest ??= []).includes(pick) || box.u.suggest.push(pick);
    (box.u.suggestFor ??= []).includes(x.code) || box.u.suggestFor.push(x.code);
    if (x.planSem < 99) box.u.planSem = Math.min(box.u.planSem, Math.max(0, x.planSem - 1));
  }
  for (const x of extra) {
    units.push(x);
    for (const k of x.codes) byCode[k] ??= x;
  }
  // A box of "A or B" names the one every class behind it accepts: MKTG 3600 takes MKTG 2200G or ENGL 2010, but
  // HR 3430 behind the same box takes ENGL 2010 only (Organizational Leadership and Change minor).
  const mine = new Set([...all, ...added.keys()]);
  for (const x of extra) {
    if (x.codes.length < 2) continue;
    const deps = units.filter((u) => u !== x && u.kind === 'course' && codesOf(u.prereqs).some((k) => x.codes.includes(k)));
    const only = (k) => new Set([...[...mine].filter((c) => !x.codes.includes(c)), k]);
    const takes = (e, k) => planReq(e, only(k), (c) => mine.has(c));
    let good = [...new Set([...x.shown, ...x.codes])].filter((k) => courses[k] && courseLevel(k) >= 1000 && deps.every((u) => takes(u.prereqs, k)));
    // (best one that also does for either half of an "A or B" behind it: MATH 1060 for SURV 2100 and GEOG 4100)
    const both = good.filter((k) => deps.every((u) => Object.values(u.altPrereqs || {}).every((e) => takes(e, k))));
    if (both.length) good = both;
    if (!good.length || good.includes(x.code)) continue;
    const key = good[0];
    x.id = x.code = x.label = x.planCode = key;
    x.title = courses[key].title || '';
    x.credits = courses[key].credits ?? 3;
    x.shown = [key, ...x.shown.filter((k) => k !== key)];
    x.alts = x.shown.slice(1);
    x.prereqs = x.planPrereqs = stripCodes(courses[key].prereqs ?? null, x.codes);
    x.altPrereqs[key] = x.prereqs;
  }
}

// the expression with class c also met by class `by`
function swapCode(e, c, by) {
  if (!e || typeof e === 'string') return e === c ? { or: [c, by] } : e;
  if (e.n) return e;
  const k = e.and ? 'and' : 'or';
  return { [k]: e[k].flatMap((x) => (x === c && k === 'or' ? [c, by] : [swapCode(x, c, by)])) };
}
function andAll(list) {
  const a = list.filter(Boolean);
  return a.length === 0 ? null : a.length === 1 ? a[0] : { and: a };
}
// any one of the alternatives; one with no prereqs makes the whole thing free
function orAll(list) {
  if (!list.length || list.some((x) => !x)) return null;
  return list.length === 1 ? list[0] : { or: list };
}
// A prereq expression without the given codes (a course naming itself, or another alternative of the
// same requirement). An "and"/"or" left empty means no prereq.
export function stripCodes(e, codes) {
  if (!e) return null;
  if (typeof e === 'string') return codes.includes(e) ? null : e;
  if (e.n && !e.of.some((c) => codes.includes(c))) return e; // "at least 3 of": kept whole, with its count
  const k = e.and ? 'and' : 'or';
  const v = (e[k] || []).map((x) => stripCodes(x, codes)).filter(Boolean);
  return v.length === 0 ? null : v.length === 1 ? v[0] : { [k]: v };
}
// How many times a repeatable course is taken: the data's repeat count, else (an "R" course) the
// required credits over the most one enrollment can carry (DAGV 4900R: 6 credits of a 3-credit course = 2).
function repeatsOf(r, code, credits, courses) {
  if (Number.isInteger(r.repeat) && r.repeat > 1) return r.repeat;
  const c = courses[code] || {};
  const one = c.crMax ?? c.creditsMax ?? c.credits;
  if (/\dR$/.test(code) && one > 0 && credits > one) return Math.ceil(credits / one - 1e-9);
  return 1;
}
// Coreqs of some courses for the semester plan: all: taken together; any: one of them taken with it.
// The catalog's "SW 4800 or SW 4850" is a list where one is enough; "( DANC 4270R or DANC 3270R ) and ( DANC 3210R
// or ... )" is one of each (read as "all of them", Ballet's third-year classes each waited for the other).
// The sentence as an expression ("and" binds tighter than "or"), or null when it doesn't name just these classes.
function coreqExpr(text, list) {
  const tok = String(text).match(/\(|\)|\band\/or\b|\band\b|\bor\b|\b[A-Z]{1,5} \d{4}[A-Z]{0,2}/gi) || [];
  let i = 0;
  const isOr = (t) => /^(?:and\/)?or$/i.test(t || '');
  const join = (k, l) => (l.length > 1 ? { [k]: l } : l[0] ?? null);
  const term = () => {
    const l = [];
    for (; i < tok.length && tok[i] !== ')' && !isOr(tok[i]);) {
      const t = tok[i++];
      if (/^and$/i.test(t)) continue;
      const x = t === '(' ? expr() : t;
      if (t === '(' && tok[i] === ')') i++;
      if (x) l.push(x);
    }
    return join('and', l);
  };
  function expr() {
    const l = [term()];
    while (isOr(tok[i])) { i++; l.push(term()); }
    return join('or', l.filter(Boolean));
  }
  const e = expr(), got = codesOf(e);
  return i >= tok.length && list.every((c) => got.includes(c)) && got.every((c) => list.includes(c)) ? e : null;
}
export function coreqsOf(list, own, courses) {
  const all = [];
  const any = [];
  for (const x of list) {
    const c = courses[x] || {};
    const cq = (c.coreqs || []).filter((k) => !own.includes(k));
    if (!cq.length) continue;
    const e = cq.length > 1 && /\bor\b/i.test(c.coreqText || '') ? stripCodes(coreqExpr(c.coreqText, c.coreqs), own) : null;
    const parts = !e ? cq : e.and || [e];
    any.push(...parts.filter((x) => typeof x !== 'string'));
    all.push(...parts.filter((x) => typeof x === 'string' && !all.includes(x)));
  }
  return { all, any: andAll(any) };
}
// Is a choice option finished? All its courses, or (an "A or B" option) its alternative(s).
export function optionDone(o, completed) {
  if (o.codes.every((c) => completed.has(c))) return true;
  const alts = o.alts || [];
  if (!alts.length) return false;
  return o.codes.length === 1 ? alts.some((c) => completed.has(c)) : alts.every((c) => completed.has(c));
}
function gradPlanIndex(terms) {
  const idx = {};
  terms.forEach((t, s) => t.items.forEach((x) => {
    const k = x.code || x.label;
    if (k && idx[k] === undefined) idx[k] = s;
    for (const a of x.alts || []) if (idx[a] === undefined) idx[a] = s;
  }));
  return idx;
}
// A requirement the sample plan spreads over several semesters ("Elective" in 1, 2, 3, 5...): each row's credits
// and semester, in order, so every piece of it goes where the catalog puts it and not all in the first one.
function gradPlanRows(terms) {
  const rows = {};
  terms.forEach((t, s) => t.items.forEach((x) => { if (!x.code && x.label) (rows[x.label] ??= []).push({ s, credits: x.credits || 3 }); }));
  return rows;
}
// the sample-plan semester of the piece that starts `at` credits into the requirement
export function rowSem(u, at) {
  let sum = 0;
  for (const r of u.planRows || []) { sum += r.credits; if (at < sum) return r.s; }
  return u.planRows?.length ? u.planRows.at(-1).s : u.planSem;
}
export function codesOf(expr) {
  if (!expr) return [];
  if (typeof expr === 'string') return [expr];
  return expr.of ? [...expr.of] : (expr.and || expr.or || []).flatMap(codesOf);
}

// Three-valued check: true / false / null (= course outside this program, assumed handled by placement).
export function evalReq(expr, done, inProgram) {
  if (!expr) return true;
  return ev(expr) !== false;
  function ev(e) {
    if (typeof e === 'string') return done.has(e) ? true : inProgram(e) ? false : null;
    if (e.and) { const v = e.and.map(ev); return v.includes(false) ? false : true; }
    const v = e.or.map(ev);
    if (v.includes(true)) return true;
    if (v.includes(false)) return false;
    return null;
  }
}

// ---------- completion ----------
export function unitDone(u, completed) {
  if (u.kind === 'placeholder') return completed.has(u.id) || (!!u.free && !!u._model && (electiveCover(u._model, completed).get(u.id) || 0) >= u.credits);
  if (u.kind === 'option') return optionDone(u, completed);
  // a "needed first" box is done once a class that needs it is (the student had it, or placed out)
  if (u.kind === 'course') return u.codes.some((c) => completed.has(c)) || (!!u.outside && u.neededCodes.some((c) => completed.has(c)));
  if (u.kind === 'choice') return choiceRemaining(u, completed) <= 0;
  return false;
}
export function choiceRemaining(g, completed) {
  if (completed.has(g.id)) return 0;
  const doneOpts = countedOptions(g, completed);
  if (g.pick?.credits) return Math.max(0, g.pick.credits - doneOpts.reduce((s, o) => s + o.credits, 0));
  const need = g.pick?.count ?? 1;
  if (doneOpts.length >= need) return 0;
  return Math.round((g.credits / need) * (need - doneOpts.length)) || g.credits;
}

// A finished class fills ONE requirement of a program: required courses take theirs first, then choice
// groups in catalog order, each taking the finished options the later groups can't use first.
// (STAT 1040 fills Quantitative Literacy or the nursing statistics course, not both.)
// Returns the finished options that count for group g.
export function countedOptions(g, completed) {
  const model = g._model;
  const doneHere = (o) => optionDone(o, completed);
  if (!model) return g.options.filter(doneHere);
  // one class, one requirement inside each program; a major and a minor may share it (combinePrograms)
  const used = new Set();
  const key = (prog, c) => `${prog || ''}|${c}`;
  for (const u of model.units) if (u.kind === 'course') { const c = u.codes.find((k) => completed.has(k)); if (c) used.add(key(u.prog, c)); }
  const groups = model.units.filter((u) => u.kind === 'choice');
  const codesOfOpt = (o) => [...o.codes, ...o.alts].filter((c) => completed.has(c));
  for (let gi = 0; gi < groups.length; gi++) {
    const h = groups[gi];
    const isUsed = (c) => used.has(key(h.prog, c));
    const cands = completed.has(h.id) ? [] : h.options.filter((o) => doneHere(o) && !codesOfOpt(o).some(isUsed));
    const later = (o) => groups.slice(gi + 1).filter((x) => x.options.some((p) => codesOfOpt(p).some((c) => codesOfOpt(o).includes(c)))).length;
    cands.sort((a, b) => later(a) - later(b));
    const take = [];
    let need = h.pick?.credits ? h.pick.credits : (h.pick?.count ?? 1);
    for (const o of cands) {
      if (need <= 0) break;
      if (codesOfOpt(o).some(isUsed)) continue;
      take.push(o); codesOfOpt(o).forEach((c) => used.add(key(h.prog, c)));
      need -= h.pick?.credits ? o.credits : 1;
    }
    if (h === g) return take;
  }
  return g.options.filter(doneHere);
}

// ---------- classes from outside the program -> free electives ----------
// Taken classes that no requirement of the program uses (an audit's other classes, a class from a major the
// student left) count toward the program's free elective boxes ("Elective", "Any course 1000 or higher"):
// upper-division boxes take 3000+ classes first, then the rest fill the others in catalog order.
// Credits: the catalog entry, else 3. Classes below 1000 don't count toward a degree.
// planned: extra classes the plan will add (its "Needed first" boxes), [{code, credits}].
// -> Map(box id -> credits covered); .outside = [{code, credits}] the classes counted (all of them).
export function outsideClasses(model, completed) {
  const used = new Set();
  for (const u of model.units) {
    if (u.kind === 'course') { if (!u.outside) u.codes.forEach((c) => used.add(c)); }
    else if (u.kind === 'choice') for (const o of u.options) [...o.codes, ...o.alts].forEach((c) => used.add(c));
  }
  // a class that fills a taken box ("ph:8=PSY 1010") is the box's credit, not a second one
  const ids = new Set(model.units.map((u) => u.id));
  for (const k of completed) if (typeof k === 'string' && k.includes('=')) { const b = k.slice(0, k.indexOf('=')); if (ids.has(b) && completed.has(b)) used.add(k.slice(b.length + 1)); }
  const courses = model.program.courses || {};
  const out = [];
  for (const k of completed) {
    // outside credit with no matching class (js/credit.js): elective credit only
    const e = typeof k === 'string' && k.startsWith('credit:') ? /^credit:(\d+(?:\.\d+)?):/.exec(k) : null;
    if (e) { out.push({ code: 'ELECTIVE 1900', credits: Number(e[1]) }); continue; }
    if (typeof k !== 'string' || used.has(k) || !/^[A-Z]{2,5} \d{4}[A-Z]{0,2}$/.test(k) || courseLevel(k) < 1000) continue;
    const c = courses[k];
    out.push({ code: k, credits: typeof c?.credits === 'number' && c.credits > 0 ? c.credits : model.hours?.[k] ?? 3 });
  }
  return out.sort((a, b) => a.code.localeCompare(b.code));
}
export function electiveCover(model, completed, planned = []) {
  const pool = [...outsideClasses(model, completed), ...planned].map((x) => ({ ...x }));
  const boxes = model.units.filter((u) => u.kind === 'placeholder' && u.free && !completed.has(u.id));
  const map = new Map();
  const fill = (box, ok) => {
    let got = map.get(box.id) || 0;
    for (const x of pool) {
      if (got >= box.credits) break;
      if (x.credits <= 0 || !ok(x)) continue;
      const take = Math.min(x.credits, box.credits - got);
      got += take; x.credits -= take;
    }
    map.set(box.id, got);
  };
  for (const b of boxes.filter((x) => x.free === 'upper')) fill(b, (x) => isUpper(x.code));
  for (const b of boxes.filter((x) => x.free !== 'upper')) fill(b, () => true);
  map.outside = outsideClasses(model, completed);
  return map;
}

// ---------- grade minimums ----------
// The lowest grade a class may have to fill its requirement here (the requirement row, its list, or the
// track's "with a minimum C-") and, for a student not in the program yet (applying), to be admitted (the grade the
// page's matriculation section asks of this class); the higher of the two, or null.
export function minGradeFor(model, code, applying = false) {
  const own = rowMinGrade(model, code);
  if (!applying) return own;
  model.admissionGrades ??= admissionGrades(model.program.admissionInfo);
  const adm = model.admissionGrades[code];
  return adm && !(own && gradeMeets(own, adm)) && model.units.some((u) => (u.codes || []).includes(code) || (u.options || []).some((o) => o.codes.includes(code) || o.alts.includes(code))) ? adm : own;
}
// In the program already: a class that needs admission is finished.
export const isAdmitted = (model, completed) => model.units.some((u) => (u.kind === 'choice' ? u.options : [u]).some((x) => Object.entries(x.gates || {}).some(([c, g]) => g.includes('admission') && completed.has(c))));
function rowMinGrade(model, code) {
  for (const u of model.units) {
    if (u.kind === 'course' && u.codes.includes(code) && u.minGrade) return u.minGrade;
    if (u.kind === 'choice') {
      const o = u.options.find((x) => x.codes.includes(code) || x.alts.includes(code));
      if (o) { const g = o.minGrade ?? (o.section && u.trackGrades?.[o.section]) ?? u.minGrade; if (g) return g; }
    }
  }
  return null;
}
// Taken classes whose grade is below what their requirement (or the program's admission) needs: [{code, grade, min}]
export function belowMinimum(model, completed, grades = {}, admitted = false) {
  const out = [];
  const applying = !admitted && !isAdmitted(model, completed);
  for (const [code, grade] of Object.entries(grades || {})) {
    if (!completed.has(code)) continue;
    const min = minGradeFor(model, code, applying);
    if (min && !gradeMeets(grade, min)) out.push({ code, grade, min });
  }
  return out;
}

// ---------- tapping classes taken ----------
// Codes a student has, with every alternative of a finished course counted ("ENGL 1005" covers ENGL 1010).
export function haveSet(model, completed) {
  const have = new Set(completed);
  for (const u of model.units) {
    if (u.kind === 'course' && unitDone(u, completed)) u.codes.forEach((c) => have.add(c));
    // a finished "A or B" option counts as both
    if (u.kind === 'choice') for (const o of u.options) if (o.alts.length && optionDone(o, completed)) [...o.codes, ...o.alts].forEach((c) => have.add(c));
  }
  return have;
}
// Prereqs (inside the program) still missing for an expression, as short labels: "MATH 1210", "A or B".
function missingOf(expr, have, inProgram) {
  if (!expr) return [];
  if (typeof expr === 'string') return have.has(expr) || !inProgram(expr) ? [] : [expr];
  if (expr.n) { // "at least 3 of": how many more, and of which
    if (evalReq(expr, have, inProgram)) return [];
    const got = expr.of.filter((c) => have.has(c)).length, left = expr.of.filter((c) => !have.has(c) && inProgram(c));
    return [`${expr.n - got} of ${left.map((c, i) => (i && c.split(' ')[0] === left[0].split(' ')[0] ? c.split(' ')[1] : c)).join(' / ')}`];
  }
  if (expr.and) return expr.and.flatMap((e) => missingOf(e, have, inProgram));
  if (evalReq(expr, have, inProgram)) return [];
  const alts = expr.or.map((e) => missingOf(e, have, inProgram)).filter((m) => m.length);
  return [alts.map((m) => m.join(' + ')).join(' or ')];
}
// Can a flowchart box (a course with its folded labs, an option, a Gen Ed box) be marked taken now?
// Only prereqs block; coreqs and "prereq or concurrent" courses may be taken together.
export function tapCheck(model, node, completed) {
  const have = haveSet(model, completed);
  const inProgram = (c) => !!model.byCode[c];
  const missing = [];
  for (const u of [node, ...(node.labs || [])]) for (const m of missingOf(u.prereqs, have, inProgram)) if (!missing.includes(m)) missing.push(m);
  return { ok: missing.length === 0, missing };
}
// After untaking something: also untake every taken course whose prereqs are no longer met, repeatedly.
// Codes in keep (imported from an audit, which is the truth) always stay.
export function cascadeUntake(model, completed, keep = new Set()) {
  const out = new Set(completed);
  const courses = model.program.courses || {};
  const inProgram = (c) => !!model.byCode[c];
  for (let changed = true; changed;) {
    changed = false;
    const have = haveSet(model, out);
    for (const c of [...out]) {
      if (keep.has(c)) continue;
      const req = stripCodes(courses[c]?.prereqs ?? null, [c]);
      if (req && !evalReq(req, have, inProgram)) { out.delete(c); changed = true; }
    }
  }
  return out;
}

// ---------- flowchart depth ----------
function computeDepths(model) {
  const { units, byCode } = model;
  const nodes = flowNodes(model);
  const inProg = (c) => !!byCode[c];
  const depth = new Map(nodes.map((n) => [n.id, 0]));
  const dOf = (e) => {
    if (!e) return -1;
    if (typeof e === 'string') return byCode[e] ? depth.get(byCode[e].id) ?? 0 : -1;
    if (e.and) return Math.max(-1, ...e.and.map(dOf));
    const v = e.or.map(dOf).filter((x) => x >= 0);
    return v.length ? Math.min(...v) : -1;
  };
  for (let pass = 0; pass < 40; pass++) {
    let changed = false;
    for (const n of nodes) {
      let d = Math.max(dOf(n.prereqs) + 1, 0);
      if (n.precoreqs) d = Math.max(d, dOf(n.precoreqs));
      for (const c of n.coreqs || []) if (inProg(c)) d = Math.max(d, depth.get(byCode[c].id));
      // a lab and its lecture share a column
      for (const m of nodes) if ((m.coreqs || []).includes(n.code) && m !== n) d = Math.max(d, depth.get(m.id));
      if (d !== depth.get(n.id)) { depth.set(n.id, d); changed = true; }
    }
    if (!changed) break;
  }
  for (const n of nodes) n.depth = depth.get(n.id);
  for (const u of units) if (u.kind === 'choice' && u.showOptions) u.depth = Math.min(...u.options.map((o) => o.depth));
}

// Boxes drawn in the flowchart: courses, placeholders, choice groups (or their options).
export function flowNodes(model) {
  const out = [];
  for (const u of model.units) {
    // (a class listed twice in one list is one box)
    if (u.kind === 'choice' && u.showOptions) out.push(...u.options.filter((o, i) => u.options.findIndex((x) => x.id === o.id) === i));
    else out.push(u);
  }
  return out;
}
// Prereq edges between drawn boxes: [{from, to, or}]
export function flowEdges(model) {
  const nodes = flowNodes(model);
  const ids = new Set(nodes.map((n) => n.id));
  const edges = [];
  for (const n of nodes) {
    const walk = (e, isOr) => {
      if (!e) return;
      if (typeof e === 'string') {
        const u = model.byCode[e];
        if (u && ids.has(u.id) && u.id !== n.id) edges.push({ from: u.id, to: n.id, or: isOr });
        return;
      }
      if (e.and) e.and.forEach((x) => walk(x, isOr));
      else { const inp = e.or.filter((x) => codesOf(x).some((c) => model.byCode[c])); inp.forEach((x) => walk(x, isOr || inp.length > 1)); }
    };
    walk(n.prereqs, false);
    walk(n.precoreqs, false);
  }
  return [...new Map(edges.map((e) => [e.from + '>' + e.to, e])).values()];
}

// ---------- terms ----------
const SEASONS = ['Spring', 'Summer', 'Fall'];
export function nextTerm(t, summers = false) {
  let i = SEASONS.indexOf(t.season), y = t.year;
  do { i++; if (i > 2) { i = 0; y++; } } while (!summers && SEASONS[i] === 'Summer');
  return { season: SEASONS[i], year: y };
}
// The semester in session on a date (UVU: Spring Jan-Apr, Summer May to mid-Aug, Fall from Aug 20).
export function currentTerm(date = new Date()) {
  const m = date.getMonth(), y = date.getFullYear(); // m is 0-based
  if (m <= 3) return { season: 'Spring', year: y };
  if (m <= 6 || (m === 7 && date.getDate() < 20)) return { season: 'Summer', year: y };
  return { season: 'Fall', year: y };
}
export const termIndex = (t) => t.year * 3 + SEASONS.indexOf(t.season);
// The plan starts with the first semester after the one in session (never the current one: its classes
// are already in progress).
export function defaultStartTerm(date = new Date(), summers = false) {
  return nextTerm(currentTerm(date), summers);
}
// The first semester a plan may start: after today's semester and after the latest semester an imported
// audit shows classes in (registered for next term already -> start the term after that).
export function earliestStart({ date = new Date(), summers = false, lastTerm = null } = {}) {
  let t = defaultStartTerm(date, summers);
  if (lastTerm && SEASONS.includes(lastTerm.season) && termIndex(lastTerm) >= termIndex(t)) t = nextTerm(lastTerm, summers);
  return t;
}
// The plan's first semester: the saved Start, unless it's earlier than earliestStart; a saved Summer
// start with summers off moves to that Fall (the plan has no summers then).
export function planStart(saved, { date = new Date(), summers = false, lastTerm = null } = {}) {
  const e = earliestStart({ date, summers, lastTerm });
  let s = saved && SEASONS.includes(saved.season) ? saved : null;
  if (s && !summers && s.season === 'Summer') s = nextTerm(s, false);
  return s && termIndex(s) > termIndex(e) ? s : e;
}
export const termLabel = (t) => `${t.season} ${t.year}`;

// ---------- the plan ----------
// completed: Set of course codes and unit ids already finished.
// opts: start, maxCredits, summers, plus
//   tracks     {groupId: track name} chosen tracks (settings.tracks); a missing/unknown one is guessed
//   track      one track name to use wherever a group has it
//   admitted   true: the student is already in the program (no Apply step)
//   creditsDone credits finished in total (all classes, for University Advanced Standing); default: the
//              finished classes of this program
//   grades     {code: grade} from an audit: a class below its requirement's minimum grade is planned again
//   seasons    data/seasons.json (default: the model's): a class goes only in a semester of a season UVU
//              ran it in (last 3 years); the plan waits for that season. Unknown / seen-once classes go anywhere.
//   summerMax  credits in a summer semester (default min(maxCredits, 9))
//   moves      {item id: "Fall 2027"} classes the student moved: placed in that semester and everything else flows
//              around them. Never past a rule (prereqs, seasons, credits, gates, locks): a move that can't hold is
//              dropped, the class flows as usual, and plan.unmet says why
//   locks      {"Fall 2027": [item ids]} locked semesters: exactly those classes, nothing added
//   sizes      {item id: credits} rows with a class chosen: that class's own credits
//   hard       (item, partners) => true for a hard class (js/difficulty.js isHard): the plan spreads them over the
//              semesters, but never graduates later, breaks a rule, or makes more part-time semesters for it
// Order of placement: the catalog's sample-plan semester first, then the longest prereq chain.
// Admission programs: "Before you apply" semesters -> Apply -> program semesters (plan.admission, planPhases).
function makePinned(model, completed, opts) {
  const plan = planOnce(model, completed, opts);
  if (!plan.unmet.length) return plan;
  // a class moved earlier than its prerequisites come: try again with those prerequisites planned first
  const sooner = planOnce(model, completed, { ...opts, pull: true });
  return sooner.unmet.length < plan.unmet.length && sooner.warnings.length <= plan.warnings.length ? sooner : plan;
}
export function makePlan(model, completed = new Set(), opts = {}) {
  const { plan, used } = inOrder(model, completed, opts);
  const out = opts.hard ? spread(model, completed, used, plan) : plan;
  if (used.boost) Object.defineProperty(out, 'boost', { value: used.boost, enumerable: false }); // (for moveOptions)
  return out;
}
// The plan in its best order in line. With moved classes or locked semesters it starts from the order the plan had
// without them (the one on the student's screen), so locking a semester changes nothing and a move changes only what it
// must; the plain order is the fallback. Locked semesters: no further looking for a shorter plan around them.
// (opts.seed: that order, already known; the Move sheet has it)
function inOrder(model, completed, opts) {
  const moves = Object.keys(opts.moves || {}).length, locks = Object.keys(opts.locks || {}).length;
  if (!moves && !locks) { const f = rulesPlan(model, completed, opts); return tighten(model, completed, f.used, f.plan); }
  const orderOf = (o) => inOrder(model, completed, { ...opts, hard: null, ...o }).used.boost;
  const orders = 'seed' in opts ? [() => opts.seed] : [...(moves && locks ? [() => orderOf({ locks: null })] : []), () => orderOf({ moves: null, locks: null })];
  let best = null, bad = null;
  for (const order of [...orders, () => null]) {
    const boost = order();
    if (!boost && best && !best.used.boost) continue;
    const r = rulesPlan(model, completed, { ...opts, boost: boost || null }), p = r.plan;
    const n = [p.unmet.filter((u) => u.lock).length, p.unmet.length, p.warnings.length, p.apart.length];
    const k = bad ? n.findIndex((x, i) => x !== bad[i]) : 0;
    if (!best || (k >= 0 && n[k] < bad[k])) { best = r; bad = n; }
    if (!bad.some(Boolean)) break;
  }
  return locks ? best : tighten(model, completed, best.used, best.plan);
}
// A plan longer than it has to be (longer than its credits need, and than UVU's own sample plan) is made again with
// what ran over moved up in line, together with everything those classes wait for: again and again, each time raising
// what still runs over. Only the order in line changes, never a rule (prerequisites, seasons, credits, admission), and
// the result counts only when it graduates sooner, or in fewer semesters, and is as good in every other way.
const TIGHTEN_TRIES = 24;
function tighten(model, completed, opts, plan) {
  const none = { plan, used: opts };
  const cap = opts.maxCredits ?? 16, total = plan.semesters.reduce((a, s) => a + s.credits, 0);
  const sample = completed.size ? 0 : (model.program.gradPlan || []).filter((t) => t.items?.length).length;
  const goal = Math.max(1, Math.ceil(total / cap), cap <= 16 ? sample : 0);
  if (plan.semesters.length <= goal) return none;
  const at = (p) => termIndex(parseTerm(p.graduation));
  const cost = (p) => [at(p), p.semesters.length, p.semesters[p.semesters.length - 1].credits];
  const less = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i]; return false; };
  const locked = (p) => p.semesters.filter((s) => s.locked).map((s) => s.term).join();
  const asGood = (p) => p.creditsLeft <= plan.creditsLeft && locked(p) === locked(plan)
    && p.warnings.every((w) => plan.warnings.includes(w)) && p.apart.every((x) => plan.apart.includes(x)) && p.checks.every((c) => plan.checks.includes(c))
    && p.unmet.every((u) => plan.unmet.some((v) => v.id === u.id && v.term === u.term));
  let best = none;
  // (tries: the Move sheet makes ten plans at once)
  // (a program that wants every Gen Ed before admission: first with the Gen Eds left in their own places in line, or all
  // of them would crowd the major's first classes out of the first year)
  // (soon: last of all, internships and capstones may come as early as other classes, and Gen Ed lists where there is room, when the
  // plan would run longer)
  for (const [keepGened, soon] of [...(model.program.admissionInfo?.beforeGened ? [[true], ['starts'], [false]] : [[false]]), [false, true]]) {
    const boost = new Map(opts.boost || []);
    for (let k = 0, p = plan; k < (opts.tries ?? TIGHTEN_TRIES); k++) {
      const goalAt = Math.min(goal, p.semesters.length - 1);
      for (const s of p.semesters.slice(goalAt)) for (const it of s.items) boost.set(it.id, (boost.get(it.id) || 0) + 1);
      // (kept with the order itself, so locking a semester or moving a class starts from the same one)
      const used = { ...opts, boost: Object.assign(new Map(boost), keepGened ? { keepGened } : {}, soon ? { soon } : {}) };
      p = makePinned(model, completed, used);
      if (p.semesters.length && asGood(p) && less(cost(p), cost(best.plan))) best = { plan: p, used };
      if (best.plan.semesters.length <= goal) break;
    }
    if (best.plan.semesters.length <= goal) break;
  }
  // (only a lighter last semester is no reason to change the order)
  return at(best.plan) < at(plan) || best.plan.semesters.length < plan.semesters.length ? best : none;
}
// Spread the hard classes: the same plan made again with a limit on hard classes a semester (strict: a semester takes
// no more even when there is room; lead: hard classes go ahead of easy ones up to the limit). The plan with the fewest
// in its hardest semesters wins, and only if it is as good as the first one in every other way.
function spread(model, completed, opts, plan) {
  const perSem = (p) => p.semesters.map((s) => s.items.filter((it) => opts.hard(it, s.items.filter((x) => (p.links[it.id] || []).includes(x.id)))).length);
  const score = (p) => { const n = perSem(p); return [Math.max(0, ...n), n.reduce((a, k) => a + k * k, 0)]; };
  const light = (p) => p.semesters.slice(0, -1).filter((s) => s.credits < 12 && !s.term.startsWith('Summer')).length;
  const at = (p) => termIndex(parseTerm(p.graduation));
  let best = plan, bestScore = score(plan);
  if (bestScore[0] < 2) return plan;
  const locked = (p) => p.semesters.filter((s) => s.locked).map((s) => s.term).join();
  for (let max = 1; max <= bestScore[0]; max++) for (const strict of [false, true]) for (const lead of [false, true]) {
    const p = makePinned(model, completed, { ...opts, spread: { max, strict, lead } });
    const sc = score(p);
    if (sc[0] > bestScore[0] || (sc[0] === bestScore[0] && sc[1] >= bestScore[1])) continue;
    if (at(p) > at(plan) || p.semesters.length > plan.semesters.length || light(p) > light(plan) || p.creditsLeft !== plan.creditsLeft) continue;
    if (p.warnings.some((w) => !plan.warnings.includes(w)) || p.apart.some((x) => !plan.apart.includes(x)) || locked(p) !== locked(plan)) continue;
    if (p.unmet.some((u) => !plan.unmet.some((v) => v.id === u.id && v.term === u.term))) continue;
    if (p.checks.some((c) => !plan.checks.includes(c))) continue;
    best = p; bestScore = sc;
  }
  if (best !== plan) best.unmet = plan.unmet;
  return best;
}
// The plan with every rule kept -> { plan, used: the opts it was made with (pins that can't hold taken out) }
function rulesPlan(model, completed, opts) {
  const plan = makePinned(model, completed, opts);
  const moves = Object.entries(opts.moves || {}), locks = Object.entries(opts.locks || {});
  if (!moves.length && !locks.length) return { plan, used: opts };
  // Never past a rule: the moves together may force a class past one (a warning), pull a lab from its lecture or
  // push something out of a locked semester. Then they are taken one at a time, and one that does is dropped (and
  // said so in plan.unmet); locks come before moves.
  const bad = (p) => p.warnings.length + p.apart.length || p.unmet.some((u) => u.lock);
  if (!bad(plan)) return { plan, used: opts };
  const lockBroke = (p, ref) => p.unmet.some((u) => u.lock && !ref.unmet.some((v) => v.lock && v.id === u.id && v.term === u.term));
  const worse = (p, ref) => p.warnings.length > ref.warnings.length || p.apart.some((k) => !ref.apart.includes(k));
  let best = planOnce(model, completed, { ...opts, moves: null, locks: null });
  const keep = { moves: {}, locks: {} }, dropped = [];
  const tryOne = (kind, key, val, why) => {
    const next = { ...keep, [kind]: { ...keep[kind], [key]: val } };
    const p = makePinned(model, completed, { ...opts, ...next });
    if (worse(p, best) || (kind === 'moves' && lockBroke(p, best))) { dropped.push({ id: key, label: key, term: kind === 'locks' ? key : val, why, lock: kind === 'locks' }); return; }
    Object.assign(keep, next); best = p;
  };
  for (const [term, ids] of locks) tryOne('locks', term, ids, 'the rest can’t be planned around it');
  for (const [id, term] of moves) tryOne('moves', id, term, 'nothing else fits around it');
  for (const d of dropped) d.label = best.semesters.flatMap((s) => s.items).find((x) => x.id === d.id)?.label || d.label;
  best.unmet.push(...dropped);
  return { plan: best, used: { ...opts, ...keep } };
}
// evalReq for the plan: "A or (B and C)" with B and C from outside the program and A in it waits for A, as
// "A or B" does (evalReq's "and" of outside classes counted as done, which let CS 2600 go before CS 2810).
// The flowchart's taps keep evalReq as it is.
const looseReq = evalReq; // the flowchart's reading, for the "coreqs apart" note at the end of a plan
// A class that only a pick list holds (isBox) is a weaker answer than a class with a row of its own: "A or B"
// with A a row of the plan still waits for A, whatever the list before it may have been ('t' / 'f' = met / not
// met by a box).
function planReq(expr, done, inProgram, isBox) {
  if (!expr) return true;
  const ev = (e) => {
    if (typeof e === 'string') { const b = isBox?.(e); return done.has(e) ? (b ? 't' : true) : inProgram(e) ? (b ? 'f' : false) : null; }
    const v = (e.and || e.or).map(ev);
    if (e.and) return v.includes(false) ? false : v.includes('f') ? 'f' : v.includes(null) ? null : v.includes('t') ? 't' : true;
    return v.includes(true) ? true : v.includes(false) ? false : v.includes('t') ? 't' : v.includes('f') ? 'f' : null;
  };
  const r = ev(expr);
  return r !== false && r !== 'f';
}
function planOnce(model, completed, opts) {
  let boxCode = null; // set once the plan's boxes are known
  const evalReq = (expr, done, inProgram) => planReq(expr, done, inProgram, boxCode);
  const maxCredits = opts.maxCredits ?? 16;
  const summers = opts.summers ?? false;
  let term = opts.start ?? defaultStartTerm();
  const { units, byCode } = model;
  const courses = model.program.courses || {};
  // grade minimums: a class taken with too low a grade doesn't fill its requirement (taken again)
  const low = opts.grades ? belowMinimum(model, completed, opts.grades, opts.admitted) : [];
  if (low.length) { completed = new Set(completed); for (const x of low) completed.delete(x.code); }
  const lowOf = new Map(low.map((x) => [x.code, x]));
  const seasons = opts.seasons ? (opts.seasons.of ? opts.seasons : seasonTable(opts.seasons)) : model.seasons;
  const summerMax = opts.summerMax ?? Math.min(maxCredits, SUMMER_MAX);
  // free elective boxes: classes from outside the program (taken, or "Needed first" boxes still to take) count
  const plannedOutside = units.filter((u) => u.outside && !unitDone(u, completed)).map((u) => ({ code: u.code, credits: u.credits }));
  const cover = electiveCover(model, completed, plannedOutside);
  // a minor's required class that is also an option of the major's list (or the other way): taken once, it
  // fills both (combinePrograms already drops what the major requires outright)
  const sharedCodes = new Set();
  for (const u of units) if (u.kind === 'course' && !u.outside && !unitDone(u, completed)) {
    if (units.some((g) => g.kind === 'choice' && !g.tracks && (g.prog || null) !== (u.prog || null) && g.options.some((o) => o.codes.length === 1 && u.codes.includes(o.codes[0])))) sharedCodes.add(u.planCode ?? u.code);
  }
  // completing any alt of a course (or of an "A or B" option) satisfies prereqs naming the others
  const done = haveSet(model, completed);
  const startDone = new Set(done);

  // work items
  const todo = [];
  // N credits as boxes of at most 4 (3s, then the rest), so a 52-credit elective spreads over semesters
  const chunksOf = (n) => { const out = []; let left = n; while (left > 0) { const c = left <= 4 ? left : 3; out.push(c); left -= c; } return out; };
  // a run of one language: UVU's rows as its map has them (4, 4, 4, 4, 3, 3, 3), else fours (12 = 4 + 4 + 4)
  const foursOf = (n, u) => {
    const rows = (u.planRows || []).map((r) => r.credits);
    if (rows.length && n === u.credits && rows.reduce((a, c) => a + c, 0) === n) return rows;
    const out = [];
    for (let left = n; left > 0; left -= 4) out.push(Math.min(4, left));
    return out;
  };
  // a repeatable course taken several times: one enrollment per semester, in order
  const pushRepeats = (it) => {
    const n = it.repeat > 1 ? it.repeat : 1;
    if (n === 1) { todo.push(it); return it.id; }
    const base = Math.floor((it.credits / n) * 2) / 2;
    let prev = it.after ?? null;
    for (let k = 0; k < n; k++) {
      const cr = k === n - 1 ? Math.round((it.credits - base * (n - 1)) * 2) / 2 : base;
      const x = { ...it, id: `${it.id}#r${k + 1}`, credits: cr, after: prev, order: it.order + k / 1000 };
      if (k > 0) { x.coreqs = []; x.precoreqs = null; }
      todo.push(x); prev = x.id;
    }
    return prev;
  };
  // ----- classes a planned class can't do without (docs/class-order-plan.md) -----
  // must: every class named as a plain prerequisite or "prerequisite or corequisite" ("A and B", never one side
  // of "A or B"). (A corequisite that only a pick list holds stays the student's pick: a lab named out of
  // "choose any five" made plans longer.)
  const mustOf = (e) => (!e ? [] : typeof e === 'string' ? [e] : e.and ? e.and.flatMap(mustOf) : []);
  const must = new Set();
  const mustBy = new Map(); // class -> the planned classes whose prerequisite names it
  const addMust = (x) => {
    for (const c of mustOf(x.planPrereqs)) { must.add(c); mustBy.set(c, [...(mustBy.get(c) || []), x]); }
    for (const c of mustOf(x.planPrecoreqs)) must.add(c);
  };
  for (const u of units) if (u.kind === 'course' && !unitDone(u, completed)) addMust(u);
  // "X or higher" (the catalog's own words: PHYS 2010 needs "MATH 1050 or higher"), where X is only one option
  // of a pick list and UVU's semester map names another option of the same list instead: a higher class of the
  // same subject, in a semester before the classes that need X. The plan then names UVU's option, and it counts
  // as X. (Forensic Science AS: the map takes MATH 1080 where the plan named MATH 1050 + MATH 1060, two credits
  // and a semester more.) -> that option, or null
  for (const c of opts.mustPick || []) must.add(c);
  const standIn = new Map(); // option -> the classes it counts as
  const numOf = (c) => +(String(c).match(/\d{4}/) || [0])[0];
  const mapOption = (g, o, c) => {
    const by = mustBy.get(c) || [];
    if (o.planSem < 99 || !by.length) return null;
    const said = (x) => new RegExp(`\\b${c}\\s+or\\s+higher\\b`, 'i').test(String(courses[x.planCode ?? x.code]?.prereqText || ''));
    if (!by.every(said)) return null;
    return g.options.find((m) => m !== o && m.codes.length === 1 && m.planSem < 99 && !optionDone(m, completed) && (!g.tracks || !g.tracks.includes(m.section))
      && m.code.split(' ')[0] === c.split(' ')[0] && numOf(m.code) > numOf(c) && by.every((x) => m.planSem < (x.planSem ?? 99))) || null;
  };
  // One of them that is only an option of a pick list ("Complete 9 credits from the following": ART 1400, which
  // the required ART 1410 needs) is named in the plan as one of that list's picks, with its own prerequisites,
  // the way UVU's sample plans do. Not inside a track (the chosen track names its own classes).
  const picks = new Map(); // group id -> [option]
  {
    const groups = units.filter((u) => u.kind === 'choice' && !unitDone(u, completed));
    const taken = (c) => [...picks.values()].some((l) => l.some((o) => o.codes.includes(c) || (standIn.get(o) || []).includes(c)));
    for (let grew = true; grew;) {
      grew = false;
      for (const c of [...must]) {
        if (done.has(c) || byCode[c] || taken(c)) continue;
        for (const g of groups) {
          let o = g.options.find((x) => x.codes.includes(c) && !optionDone(x, completed) && (!g.tracks || !g.tracks.includes(x.section)));
          if (!o) continue;
          const l = picks.get(g.id) || [];
          const room = g.pick?.credits ? choiceRemaining(g, completed) - l.reduce((a, x) => a + x.credits, 0) > 0
            : (g.pick?.count ?? 1) - countedOptions(g, completed).length - l.length > 0;
          if (!room) continue;
          const m = mapOption(g, o, c);
          if (m && !l.includes(m)) { o = m; standIn.set(m, [...(standIn.get(m) || []), c]); }
          picks.set(g.id, [...l, o]); addMust(o); grew = true;
          break;
        }
      }
    }
  }
  // "A or B" of the program: the halves that every class after it accepts (a class that takes only B may say so inside
  // an "or" of its own: DCPR 3210, "DCPR 1210 or THEA 2742"). -> null when nothing after it minds
  const every = new Set(units.flatMap((u) => [...(u.codes || []), ...(u.options || []).flatMap((o) => [...o.codes, ...o.alts])]));
  const later = [...units.filter((u) => u.kind === 'course' && u.codes.length === 1 && !unitDone(u, completed)), ...[...picks.values()].flat()];
  const halvesOf = (u) => {
    const known = u.codes.filter((c) => courses[c]);
    let good = known;
    for (const x of later) for (const e of [x.planPrereqs, x.planPrecoreqs]) {
      if (!codesOf(e).some((c) => u.codes.includes(c))) continue;
      const ok = known.filter((c) => planReq(e, new Set([...[...every].filter((k) => !u.codes.includes(k)), c]), (k) => every.has(k)));
      if (ok.length) good = good.filter((c) => ok.includes(c));
    }
    return good.length && good.length < known.length ? good : null;
  };
  const pushPick = (u, o) => {
    const unitId = u.showOptions ? o.id : u.id;
    const counts = standIn.get(o) || [];
    // its place in line: the list's own, and ahead of the classes that need it (UVU's sample plan)
    let planSem = Math.min(o.planSem ?? 99, u.planSem ?? 99);
    for (const x of units) {
      if (x.kind !== 'course' || !(x.planSem < 99)) continue;
      if (mustOf(x.planPrereqs).some((c) => o.codes.includes(c))) planSem = Math.min(planSem, Math.max(0, x.planSem - 1));
      else if (mustOf(x.planPrecoreqs).some((c) => o.codes.includes(c))) planSem = Math.min(planSem, x.planSem);
    }
    o = { ...o, planSem };
    if (o.codes.length === 1) {
      const gl = [...new Set(Object.values(o.gates || {}).flat())];
      pushRepeats({
        ...o, kind: 'option', unit: u, unitId, prereqs: o.planPrereqs, precoreqs: o.planPrecoreqs, coreqs: o.planCoreqs,
        codes: [...o.codes, ...o.alts, ...counts], codeList: o.codes, gateList: gl, gate: mainGate(gl), minGrade: o.minGrade ?? u.minGrade ?? null,
      });
      return;
    }
    // "CS 1400 & CS 1410": one row for each class, with its own prerequisites (CS 1410 after CS 1400)
    let left = o.credits;
    o.codes.forEach((k, i) => {
      const c = courses[k] || {};
      const cr = i === o.codes.length - 1 ? left : Math.min(left, c.credits ?? Math.round(o.credits / o.codes.length));
      left -= cr;
      const cq = coreqsOf([k], [k], courses), gl = o.gates?.[k] || [];
      todo.push({
        ...o, id: i ? `${o.id}+${k}` : o.id, kind: 'option', unit: u, unitId, code: k, codes: [k], codeList: [k], alts: [], label: k,
        title: c.title || '', credits: cr, order: o.order + i / 1000, repeat: 1,
        prereqs: stripCodes(c.prereqs ?? null, [k]), precoreqs: andAll([stripCodes(c.precoreqs ?? null, [k]), cq.any]), coreqs: cq.all,
        gateList: gl, gate: mainGate(gl), minGrade: o.minGrade ?? u.minGrade ?? null,
      });
    });
  };
  // the gates every class of a pick list has: the row waits for them, as a class does
  const gateMemo = new Map();
  const optGates = (o) => { let g = gateMemo.get(o); if (!g) gateMemo.set(o, g = new Set(Object.values(o.gates || {}).flat())); return g; };
  const sharedGates = (list) => (list.length ? [...optGates(list[0])].filter((g) => list.every((o) => optGates(o).has(g))) : []);
  const tracks = [];
  const lastTake = new Map(); // a course listed twice (SW 4810R field placement): the second take comes later
  for (const u of units) {
    if (unitDone(u, completed)) continue;
    if (u.kind === 'course') {
      const prev = lastTake.get(u.id);
      if (prev && !/\dR$/.test(u.code)) continue; // listed twice but not repeatable: once is enough
      const id = prev ? `${u.id}#t${units.filter((x) => x.id === u.id).indexOf(u) + 1}` : u.id;
      let code = u.repeat > 1 ? u.code : u.planCode ?? u.code;
      // "A or B" when a later class needs exactly one of the two: the plan names that one (and keeps to it)
      // (not a "Needed first" box: that one stands for every class of its "or")
      const halves = !prev && !u.outside && !(u.repeat > 1) && u.codes.length > 1;
      let want = halves ? u.codes.filter((c) => must.has(c) && courses[c]) : [];
      if (halves && !want.length) { const l = halvesOf(u); if (l) want = [l.includes(code) ? code : l[0]]; }
      const half = want.length === 1 && want[0] !== code ? want[0] : null;
      if (half) code = half;
      lastTake.set(u.id, pushRepeats({
        ...u, id, code, label: code, title: courses[code]?.title || u.title, credits: courseCredits(u, code, courses),
        after: prev ?? null, prereqs: u.planPrereqs, precoreqs: u.planPrecoreqs, coreqs: prev ? [] : u.planCoreqs, unit: u,
        gateList: u.gates?.[code] || [], gate: mainGate(u.gates?.[code]),
        ...(half ? { needHalf: half, prereqs: u.altPrereqs?.[half] ?? null, precoreqs: null, coreqs: coreqsOf([half], u.codes, courses).all }
          : want.length === 1 ? { needHalf: code, prereqs: u.altPrereqs?.[code] ?? u.planPrereqs } : {}),
      }));
    }
    else if (u.kind === 'placeholder') {
      const cr = u.free ? Math.max(0, u.credits - (cover.get(u.id) || 0)) : u.credits;
      if (cr <= 0) continue;
      const ph = { ...u, credits: cr, unit: u, ...(u.suggest ? { title: `${u.suggest.join(' or ')} (needed for ${u.suggestFor.join(', ')})` } : {}) };
      const run = languageRow(u) === 'run'; // (four-credit classes, one after another)
      const ch = run ? foursOf(cr, u) : chunksOf(cr);
      // (the credits done already are the first ones; the upper-division share of a free elective comes last)
      let at = u.credits - cr;
      const piece = (c) => { const x = { planSem: u.planSem < 99 ? Math.max(u.planSem, rowSem(u, at)) : 99, ...(u.upperCr && u.upperCr < u.credits && at + c > u.credits - u.upperCr ? { upper: true } : {}) }; at += c; return x; };
      if (ch.length <= 1) todo.push({ ...ph, ...piece(cr) });
      else ch.forEach((c, k) => todo.push({ ...ph, id: `${u.id}#${k}`, credits: c, order: u.order + k / 100, ...piece(c), ...(run && k ? { after: `${u.id}#${k - 1}` } : {}) }));
    } else if (u.kind === 'choice') {
      const mine = !u.tracks && sharedCodes.size ? u.options.filter((o) => o.codes.every((c) => sharedCodes.has(c))) : [];
      let left = choiceRemaining(u, mine.length ? new Set([...completed, ...mine.flatMap((o) => o.codes)]) : completed);
      if (left <= 0) continue;
      let optsLeft = u.options.filter((o) => !optionDone(o, completed));
      const chosen = trackChoice(u, opts);
      const track = pickTrack(u, completed, left, chosen);
      if (track) {
        tracks.push({ groupId: u.id, label: u.label, tracks: u.tracks, track, guessed: track !== chosen });
        // the chosen track: its required courses become real items (not its pick lists, advice or the shared list)
        const grade = u.trackGrades?.[track] ?? u.minGrade ?? null;
        for (const o of optsLeft.filter((x) => x.section === track && x.sub == null && !x.recommended && !x.shared)) {
          const gl = [...new Set(Object.values(o.gates || {}).flat())];
          pushRepeats({
            ...o, kind: 'option', unit: u, unitId: u.showOptions ? o.id : u.id, prereqs: o.planPrereqs,
            precoreqs: o.planPrecoreqs, coreqs: o.planCoreqs, codes: [...o.codes, ...o.alts], codeList: o.codes,
            gateList: gl, gate: mainGate(gl), minGrade: o.minGrade ?? grade,
          });
          left -= o.credits;
        }
        // the track's own pick lists ("Complete 12 credits from the following"): one choice each
        (u.subs || []).forEach((sb, k) => {
          if (sb.section !== track || left <= 0) return;
          const mine = u.options.filter((o) => o.sub === k && o.section === track);
          const doneCr = mine.filter((o) => optionDone(o, completed)).reduce((a, o) => a + o.credits, 0);
          const need = Math.min(left, Math.max(0, (sb.credits || 0) - doneCr));
          if (!need) return;
          const subOpts = mine.filter((o) => !optionDone(o, completed)).map((o) => ({ ...o, prereqs: o.planPrereqs }));
          chunksOf(need).forEach((c, j) => todo.push({ id: `${u.id}#s${k}.${j}`, kind: 'choice', label: sb.label || u.label, title: u.title, credits: c, unit: u, order: u.order + (k + 1) / 100 + j / 1000, planSem: u.planSem, options: subOpts, minGrade: sb.minGrade ?? grade, gateList: sharedGates(subOpts) }));
          left -= need;
        });
        // the rest of the group's credits: the tracks' shared list, plus this track's recommended classes
        optsLeft = optsLeft.filter((x) => !u.tracks.includes(x.section) || (x.section === track && x.recommended));
      }
      // the picks other classes can't do without: named rows, in the list's place
      for (const o of picks.get(u.id) || []) {
        if (left <= 0 || !optsLeft.includes(o)) continue;
        pushPick(u, o);
        left -= o.credits;
        optsLeft = optsLeft.filter((x) => x !== o);
      }
      const opts2 = optsLeft.map((o) => ({ ...o, prereqs: o.planPrereqs }));
      let at = Math.max(0, u.credits - left);
      const semOf = (c) => { const x = u.planSem < 99 ? Math.max(u.planSem, rowSem(u, at)) : 99; at += c; return x; };
      // (a list UVU's map takes a credit at a time, semester after semester, as the map has it: Ballet's pointe class, a
      // music ensemble)
      const rows = u.named && left === u.credits && u.planRows.length > 1 && u.planRows.every((r) => r.credits < 3) && u.planRows.reduce((a, r) => a + r.credits, 0) === left ? u.planRows.map((r) => r.credits) : null;
      if (left > 0) (rows || chunksOf(left)).forEach((c, k) => todo.push({ id: `${u.id}#${k}`, kind: 'choice', label: u.label, title: u.title, credits: c, unit: u, order: u.order + k / 100, planSem: semOf(c), options: opts2, minGrade: u.minGrade, gateList: sharedGates(opts2), ...(rows ? { onMap: true } : {}) }));
    }
  }
  if (opts.sizes) sizeRows(todo, opts.sizes, chunksOf);
  if (opts.boost?.soon) for (const x of todo) if (x.unit.named && /general\s+education/i.test(x.unit.area || '')) x.planSem = 99; // (tighten's last try)
  {
    // The Humanities row UVU fills with Foreign Language 2020 comes after the language classes before it (1010, 1020, 2010).
    const run = todo.find((x) => x.kind === 'placeholder' && languageRow(x.unit) === 'run');
    if (run) for (const x of todo) if (x.kind === 'placeholder' && languageRow(x.unit) === '2020' && x.unit !== run.unit) x.afterUnits = [...(x.afterUnits || []), run.unit.id];
    // Levels of one class (Ballet Technique and Theory I, II, III, IV; the catalog names no prerequisite between them):
    // the next level starts after the last take of the one before, unless UVU's own map has the two together.
    const own = new Map(); // code -> the map's first row for it alone
    (model.program.gradPlan || []).forEach((t, s) => t.items.forEach((x) => { if (x.code && !own.has(x.code)) own.set(x.code, s); }));
    const runs = new Map();
    for (const x of todo) {
      if (!(x.kind === 'course' || x.kind === 'option') || !x.code || x.outside) continue;
      const m = /^(.*?)[\s,-]+(I|II|III|IV|V|VI)$/.exec(String(courses[x.code]?.title || '').trim());
      if (!m) continue;
      const k = `${x.code.split(' ')[0]} ${m[1].toLowerCase()}`, n = ['I', 'II', 'III', 'IV', 'V', 'VI'].indexOf(m[2]);
      if (!runs.has(k)) runs.set(k, []);
      runs.get(k).push({ x, n });
    }
    for (const l of runs.values()) {
      const levels = [...new Set(l.map((e) => e.n))].sort((a, b) => a - b);
      // (numbers that UVU's map takes side by side are no order: Clinical Rotation II, III and IV)
      const sems = levels.map((n) => own.get(l.find((e) => e.n === n).x.code)).filter((k) => k !== undefined);
      if (sems.some((k, i) => i && k <= sems[i - 1])) continue;
      for (let i = 1; i < levels.length; i++) {
        const lo = l.filter((e) => e.n === levels[i - 1]).map((e) => e.x), hi = l.filter((e) => e.n === levels[i]).map((e) => e.x);
        const a = own.get(lo[0].code), b = own.get(hi[0].code);
        const taken = /\dR$/.test(lo[0].code) && /\dR$/.test(hi[0].code); // (technique classes, taken semester after semester)
        if (b !== undefined && a !== undefined ? b <= a : !taken) continue;
        // (only where the catalog is silent: a level with its own prerequisite already waits for the right classes)
        const names = (x) => [...codesOf(x.precoreqs), ...(x.coreqs || [])];
        if (!taken && hi.some((x) => names(x).length)) continue; // (its lab or partner sets the semester)
        // (a technique class whose prerequisite is the level below: after its last take too, unless a partner with a row of
        // its own sets the semester)
        const row = (c) => todo.some((y) => y.kind === 'course' && (y.codes || []).includes(c));
        if (hi.some((x) => codesOf(x.prereqs).length && !(taken && !(courses[x.code]?.coreqs || []).some(row))) || lo.some((x) => names(x).some((c) => hi.some((y) => (y.codes || []).includes(c)))) || hi.some((x) => names(x).some((c) => lo.some((y) => (y.codes || []).includes(c))))) continue;
        const first = hi.find((x) => !x.after);
        if (first && first.unit === lo[0].unit) { if (!names(first).length) first.after = lo.at(-1).id; } // (both picked from one list)
        else if (first) first.afterUnits = [...(first.afterUnits || []), lo[0].unit.id];
      }
    }
  }
  // courses this plan schedules (a track's courses count; other tracks' do not)
  const planCodes = new Set(Object.keys(byCode));
  for (const it of todo) for (const c of it.codes || []) planCodes.add(c);
  // Classes that only a pick list of the program holds (no row of their own): "A or B" with B in such a list
  // waits for that box, as it waits for a B with its own row. The box counts as B from the semester after it
  // (the pick itself is the student's); the first piece of the box is planned ahead of the classes that wait.
  const boxOf = new Map(); // code -> the box's unit id
  for (const it of todo) if (it.kind === 'choice') {
    it.boxCodes = [...new Set(it.options.flatMap((o) => [...o.codes, ...o.alts]))].filter((c) => !planCodes.has(c) && !done.has(c));
    for (const c of it.boxCodes) if (!boxOf.has(c)) boxOf.set(c, it.unit.id);
  }
  const inProgram = (c) => planCodes.has(c) || boxOf.has(c);
  boxCode = (c) => boxOf.has(c);
  // what an item gives the classes after it: its own codes, or (a box) the classes it may be
  const gives = (x) => x.codes || x.boxCodes || [];
  if (boxOf.size) {
    // A class UVU's own semester map starts in semester 1, whose prerequisite a placement score also meets
    // (CHEM 1210 in Pre-Engineering AS: "MATH 1050 ... or appropriate placement scores"), does not wait for a
    // pick list that merely offers the lower class: nothing comes before semester 1, so UVU's map itself starts
    // a new student there. (A class with a row of its own in the plan is still waited for.)
    const boxOnly = [...boxOf.keys()];
    for (const x of todo) {
      if (!(x.kind === 'course' || x.kind === 'option') || x.planSem !== 0 || x.outside || !x.prereqs) continue;
      if (courses[x.code ?? x.codes?.[0]]?.prereqNonCourse) x.prereqs = stripCodes(x.prereqs, boxOnly);
    }
    const named = new Set([...done, ...planCodes]);
    const lead = new Map(); // unit id -> its first piece
    for (const it of todo) if (it.boxCodes?.length && !lead.has(it.unit.id)) lead.set(it.unit.id, it);
    for (const x of todo) {
      if (!(x.kind === 'course' || x.kind === 'option')) continue;
      const pre = !evalReq(x.prereqs, named, inProgram), co = !evalReq(x.precoreqs, named, inProgram);
      if (!pre && !co) continue;
      for (const id of new Set([...(pre ? codesOf(x.prereqs) : []), ...(co ? codesOf(x.precoreqs) : [])].map((c) => boxOf.get(c)).filter(Boolean))) {
        const b = lead.get(id);
        if (!b || b.unit.id === x.unit.id) continue;
        (b.waiters ??= []).push(x);
        if (x.planSem < 99) b.planSem = Math.min(b.planSem ?? 99, Math.max(0, x.planSem - (pre ? 1 : 0)));
      }
    }
    // Which of the list's classes the classes after it accept (CS 4230 takes CS 3250, 3260, 3270 or 3370; the list
    // also holds CS 3380): the row before them is narrowed to those, and says what for. One class left: it is named,
    // like any other class the plan can't do without. The student still picks among the rest.
    const wants = []; // { x, id, codes }
    for (const x of todo) {
      if (!(x.kind === 'course' || x.kind === 'option')) continue;
      // (an "A or B" row is held to what the half it names needs)
      const own = x.kind === 'course' && x.codes.length > 1 && !x.needHalf ? x.altPrereqs?.[x.code] : null;
      const es = [own || x.prereqs, x.precoreqs].filter((e) => e && !evalReq(e, named, inProgram));
      for (const e of es) {
        const ids = [...new Set(codesOf(e).map((c) => boxOf.get(c)).filter((id) => id && id !== x.unit.id))];
        const works = (id, have) => {
          const it = lead.get(id), l = it ? todo.filter((y) => y.kind === 'choice' && y.unit.id === id).flatMap((y) => y.options) : [];
          return [...new Set(l)].filter((o) => o.codes.length && planReq(e, new Set([...have, ...o.codes, ...o.alts]), inProgram));
        };
        const size = (id) => new Set(todo.filter((y) => y.kind === 'choice' && y.unit.id === id).flatMap((y) => y.options)).size;
        // one list that settles it alone (the one that leaves the most open), else each of them does its part
        const alone = ids.map((id) => ({ id, l: works(id, named) })).filter((w) => w.l.length).sort((a, b) => b.l.length / size(b.id) - a.l.length / size(a.id));
        const part = alone.length ? alone.slice(0, 1) : ids.map((id) => ({ id, l: works(id, [...named, ...[...boxOf].filter(([, k]) => k !== id).map(([c]) => c)]) }));
        for (const w of part) if (w.l.length && w.l.length < size(w.id)) wants.push({ x, e, id: w.id, l: w.l });
      }
    }
    const single = new Set();
    for (const w of wants.sort((a, b) => a.l.length - b.l.length)) {
      const pieces = todo.filter((y) => y.kind === 'choice' && y.unit.id === w.id && y.options.some((o) => w.l.includes(o)));
      const p = pieces.find((y) => y.options.some((o) => w.l.includes(o) && (!y.narrow || y.narrow.includes(o))));
      if (!p) continue;
      p.narrow = (p.narrow || p.options).filter((o) => w.l.includes(o));
      const code = w.x.label;
      if (!(p.narrowFor ??= []).includes(code)) p.narrowFor.push(code);
      if (w.x.planSem < 99) p.planSem = Math.min(p.planSem ?? 99, Math.max(0, w.x.planSem - (w.e === w.x.precoreqs ? 0 : 1)));
      const mine = new Set(w.l.flatMap((o) => [...o.codes, ...o.alts]));
      for (const y of pieces) if (y !== p) y.boxCodes = (y.boxCodes || []).filter((c) => !mine.has(c));
      if (p.narrow.length === 1) single.add(p.narrow[0].codes.find((c) => codesOf(w.e).includes(c)) || p.narrow[0].codes[0]);
    }
    const more = [...single].filter((c) => !(opts.mustPick || []).includes(c));
    if (more.length) return planOnce(model, completed, { ...opts, mustPick: [...(opts.mustPick || []), ...more] });
    for (const it of todo) if (it.narrow && it.narrow.length < it.options.length) it.options = it.narrow; else delete it.narrow;
    // A list waits too. When no option of a box can start until another box of the program is in (ENGL 4420 /
    // 4440 / 4450, the capstone's list, each need one of ENGL 3420 / 3440 / 3450, the "Choose 3" list), that
    // other box's first piece comes a semester before this one's. (English Creative Writing: UVU's map has the
    // first list from semester 4; the plan kept it behind every free elective and ran a ninth semester.)
    for (let moved = true, n = 0; moved && n < 8; n++) {
      moved = false;
      for (const [id, b] of lead) {
        if (!(b.planSem < 99) || !b.options.length || b.options.some((o) => evalReq(o.prereqs, named, inProgram))) continue;
        for (const k of new Set(b.options.flatMap((o) => codesOf(o.prereqs)).map((c) => boxOf.get(c)).filter((x) => x && x !== id))) {
          const a = lead.get(k), want = Math.max(0, b.planSem - 1);
          if (a && (a.planSem ?? 99) > want) { a.planSem = want; moved = true; }
        }
      }
    }
  }
  const height = heights(model, todo);

  // ----- student teaching -----
  // "Successful completion of all other professional coursework" (EDSC 4850, 4990 and the like): these go after
  // everything else, as in UVU's own maps. The last few classes may share their semester when they aren't
  // education classes, or UVU's map puts them there too (MUSC 4785, the student teaching seminar).
  const isLast = (it) => (it.kind === 'choice' ? it.options.length > 0 && it.options.every((o) => o.codes.some(asksAll)) : (it.codeList || [it.code]).some(asksAll));
  const asksAll = (c) => /\ball (?:other )?professional\b/i.test(String(courses[c]?.prereqText || ''));
  const lastIds = new Set(todo.filter(isLast).map((x) => x.id));
  const lastCodes = new Set(todo.filter((x) => lastIds.has(x.id)).flatMap((x) => x.codes || []));
  const profess = (x) => /^ED[A-Z]{2} /.test(x.code || '') || isAdm(x);
  // (a class that goes with student teaching, or after it, can't come first: EDSC 4250, "corequisite EDSC 4850")
  const withLast = new Set(todo.filter((x) => [...codesOf(x.prereqs), ...codesOf(x.precoreqs), ...(x.coreqs || [])].some((c) => lastCodes.has(c))
    || todo.some((y) => lastIds.has(y.id) && [...codesOf(y.precoreqs), ...(y.coreqs || [])].some((c) => (x.codes || []).includes(c)))).map((x) => x.id));
  const lastSem = Math.min(99, ...todo.filter((x) => lastIds.has(x.id)).map((x) => x.planSem ?? 99)); // where UVU's map has it
  const lastWait = (now) => todo.some((x) => !lastIds.has(x.id) && !withLast.has(x.id)
    && (!now.includes(x) || (profess(x) && !(x.planSem >= lastSem && x.planSem < 99))));

  // ----- gates -----
  const gate = gateSetup(model, todo, completed, opts);
  const isAdm = (it) => it.cohort != null || (it.gateList || []).includes('admission');
  const isStd = (it) => (it.gateList || []).includes('advanced-standing');
  const standing = standingSetup(model, todo, completed, opts);
  const admission = gate.items ? { at: null, admitted: gate.admitted } : null;
  const standingOut = standing.needed ? { at: standing.fromStart ? 0 : null, fromStart: standing.fromStart } : null;

  const warnings = [];
  const semesters = [];
  const placed = new Set();
  const spilled = new Set(); // cohort classes their own block had no credits left for
  // cohort blocks first, then (until Apply) the before-you-apply requirements, then the rest
  const rank = (it) => (it.cohort != null ? 0 : !gate.open && gate.before(it) ? 1 : 2);
  // the catalog semester the student is at: the earliest sample-plan semester still to do
  // (a student with credits done is at least that many 15-credit semesters along)
  const doneCredits = model.units.filter((u) => unitDone(u, completed)).reduce((a, u) => a + (u.kind === 'choice' ? (u.pick?.credits ?? u.credits) : u.credits), 0);
  const planBase = Math.max(Math.min(99, ...todo.map((x) => x.planSem ?? 99)), Math.floor(doneCredits / 15));
  // (degree-size programs only: a minor's or certificate's sample plan is spread over a whole degree)
  const sequenced = programCredits(model) >= 60;
  let early = sequenced;
  // Internships, capstones and classes for seniors have nothing in the catalog's prerequisites to hold them back
  // ("Culinary Arts Institute Director Approval", "Senior Standing"): not sooner than UVU's map has them (one semester sooner when the
  // plan would run longer otherwise).
  const lateMemo = new Map();
  const onTime = (it) => {
    let v = lateMemo.get(it);
    if (v === undefined) {
      const c = it.kind === 'course' || it.kind === 'option' ? courses[it.code ?? it.codes?.[0]] : null;
      lateMemo.set(it, v = !!it.onMap || !!c && !it.after && (/\b(?:internship|capstone|practicum)\b/i.test(c.title || '') || /\bsenior (?:standing|status)\b/i.test(c.prereqText || '')));
    }
    return v;
  };
  // a page's own matriculation list can name classes its sample plan puts late: those keep the sample-plan
  // order (the Apply step simply waits for them) instead of jumping ahead of earlier classes
  const listedGate = gate.listed;
  // seasons (a rule, Tim 2026-10-22): a course/option goes only in a term of a season UVU ran it in
  // (js/rules.js offeredIn: a class with no history, or seen once, may go anywhere). A class that runs only
  // in Summer gets that Summer even with summers off (summerFor). Empty terms are skipped (no semester).
  let skipped = 0;
  const seasonMemo = new Map();
  const seasonCodes = (it) => (it.kind === 'course' ? it.codes : it.codeList || it.codes) || [];
  const seasonOk = (it, season) => {
    if (!seasons || !(it.kind === 'course' || it.kind === 'option')) return true;
    let m = seasonMemo.get(it);
    if (!m) seasonMemo.set(it, m = {});
    return m[season] ??= offeredIn(seasons, seasonCodes(it), season);
  };
  const summerOnly = (it) => !!seasons && (it.kind === 'course' || it.kind === 'option') && seasonOk(it, 'Summer') && !seasonOk(it, 'Fall') && !seasonOk(it, 'Spring');
  let forcedSummer = false, anySeason = false;
  // ----- moved classes + locked semesters -----
  const pinOf = new Map(); // item id -> { i: term index, term, lock, own }
  const locked = new Map(); // term index -> Set of item ids
  const unmet = [];
  const miss = (it, pin, why) => { if (pin.own) unmet.push({ id: it.id, label: it.label, term: pin.term, why, lock: !!pin.lock }); };
  const links = {}; // classes that move together (lecture + lab)
  // coreqs that never run in the same season (SPAN 4100 Spring only, its coreq LANG 4200 Fall only) can't
  // share a term: each goes in its own season instead
  const together = (it, c) => !seasons || ['Fall', 'Spring', 'Summer'].some((s) => seasonOk(it, s) && offeredIn(seasons, [c], s));
  for (const x of todo) if (x.coreqs?.length) for (const y of todo) {
    if (x === y || x.after || y.after || !(y.codes || []).some((c) => x.coreqs.includes(c) && together(x, c))) continue;
    (links[x.id] ??= []).includes(y.id) || links[x.id].push(y.id);
    (links[y.id] ??= []).includes(x.id) || links[y.id].push(x.id);
  }
  {
    const startI = termIndex(term);
    // an elective's pieces are renumbered when some of it is done: "ph:7#0" and "ph:7" are the same last piece
    const find = (id) => todo.find((x) => x.id === id) || todo.find((x) => !pinOf.has(x.id) && (x.id === String(id).replace(/#\d+$/, '') || x.id === `${id}#0`));
    const put = (id, label, lock) => {
      const t = parseTerm(label), it = t && find(id);
      if (!it || pinOf.has(it.id)) return;
      const pin = { i: termIndex(t), term: label, lock, own: true };
      if (pin.i < startI) { miss(it, pin, 'the plan starts later'); return; }
      if (pin.i > startI + 60) { miss(it, pin, 'too far ahead'); return; }
      pinOf.set(it.id, pin);
    };
    for (const [label, ids] of Object.entries(opts.locks || {})) {
      const t = parseTerm(label);
      if (!t || termIndex(t) < startI) continue; // a semester that has started: its lock is over
      locked.set(termIndex(t), new Set(ids));
      for (const id of ids || []) put(id, label, true);
    }
    for (const [id, label] of Object.entries(opts.moves || {})) {
      const t = parseTerm(label), it = t && find(id);
      if (it && !pinOf.has(it.id) && locked.has(termIndex(t))) { miss(it, { term: label, own: true }, 'that semester is locked'); continue; }
      put(id, label, false);
    }
    // a lab goes where its lecture goes, and the other way round
    for (const [id, pin] of pinOf) for (const k of links[id] || []) if (!pinOf.has(k) && !locked.has(pin.i)) pinOf.set(k, { ...pin, own: false });
  }
  // (opts.pull) what the moved classes need, planned ahead of the rest
  const pull = new Set();
  if (opts.pull) {
    const grow = (it) => {
      const need = new Set([...codesOf(it.prereqs), ...codesOf(it.precoreqs), ...(it.coreqs || [])]);
      for (const x of todo) if (!pull.has(x.id) && x !== it && ((x.codes || []).some((c) => need.has(c)) || x.id === it.after
        || (it.afterUnits || []).includes(x.unit.id) || (!gate.open && isAdm(it) && gate.before(x)))) { pull.add(x.id); grow(x); }
    };
    for (const it of todo) if (pinOf.has(it.id)) grow(it);
  }
  const first = (it) => (pinOf.has(it.id) ? 0 : pull.has(it.id) ? 1 : 2);
  // the term after t: with summers off, a Summer only when a class left can be taken in no other season
  // (or the student moved one there)
  const after = (t) => {
    if (!summers && t.season === 'Spring' && todo.some((x) => summerOnly(x) || pinOf.get(x.id)?.i === t.year * 3 + 1)) { forcedSummer = true; return { season: 'Summer', year: t.year }; }
    forcedSummer = false;
    return nextTerm(t, summers);
  };
  const planKey = listedGate
    ? (a, b) => (rank(b) === 0) - (rank(a) === 0) || (a.planSem - b.planSem) || rank(a) - rank(b) || (height.get(b.id) - height.get(a.id)) || (a.order - b.order)
    : (a, b) => rank(a) - rank(b) || (a.planSem - b.planSem) || (height.get(b.id) - height.get(a.id)) || (a.order - b.order);

  // (opts.spread) hard classes: a limit a semester
  const sp = opts.hard ? opts.spread : null;
  const hardId = new Set(sp ? todo.filter((it) => opts.hard(it, todo.filter((x) => (links[it.id] || []).includes(x.id)))).map((it) => it.id) : []);
  const hardNow = (list) => list.filter((x) => hardId.has(x.id)).length;
  let soft = false;
  // (opts.boost, from tighten) item id -> how far up in line; what an item waits for goes at least as far up
  const up = new Map(opts.boost || []);
  if (up.size) {
    const needs = (it) => {
      const want = new Set([...codesOf(it.prereqs), ...codesOf(it.precoreqs), ...(it.coreqs || [])]);
      return todo.filter((x) => x !== it && (gives(x).some((c) => want.has(c)) || x.id === it.after || (it.afterUnits || []).includes(x.unit.id)
        || (!gate.open && isAdm(it) && gate.before(x) && !(opts.boost?.keepGened === true && gate.gened.has(x.unit.id))) || (isStd(it) && !standing.fromStart && standing.waits(x))));
    };
    const line = todo.filter((x) => up.has(x.id));
    for (let i = 0; i < line.length && i < 5000; i++) for (const x of needs(line[i])) if ((up.get(x.id) || 0) < up.get(line[i].id)) { up.set(x.id, up.get(line[i].id)); line.push(x); }
    if (opts.boost?.keepGened === 'starts') { const top = Math.max(...up.values()); for (const x of todo) if (x.planSem === 0 && !gate.gened.has(x.unit.id) && height.get(x.id) >= 2) up.set(x.id, top); }
  }
  const upOf = (it) => up.get(it.id) || 0;
  const sortKey = (a, b) => first(a) - first(b) || (sp?.lead && soft ? hardId.has(b.id) - hardId.has(a.id) : 0)
    || (up.size ? (b.cohort != null) - (a.cohort != null) || upOf(b) - upOf(a) : 0) || planKey(a, b);

  const unnamed = new Set(); // the half of a placed "A or B" row that the plan doesn't name
  const sureMemo = new Map(); // a pick list -> its options that need only the plan's own classes
  const sureOf = (it) => { let l = sureMemo.get(it); if (!l) sureMemo.set(it, l = it.options.filter((o) => planReq(o.prereqs, planCodes, () => true, boxCode))); return l; };
  while (todo.length && semesters.length < 40) {
    const nowI = termIndex(term);
    const pinnedNow = (it) => pinOf.get(it.id)?.i === nowI;
    const isLocked = locked.has(nowI);
    const before = new Set(done);
    const sem = { term: termLabel(term), items: [], credits: 0 };
    const leftUnits = new Set(todo.map((x) => x.unit.id));
    // Apply milestone: open once every "before you apply" requirement is finished in an earlier term
    const open = gate.open || !todo.some(gate.before);
    if (open && admission && admission.at == null) admission.at = semesters.length;
    const hasStanding = standing.ok(before, leftUnits, semesters);
    if (hasStanding && standingOut && standingOut.at == null) standingOut.at = semesters.length;
    // the cohort runs block by block (the catalog's semesters), one block per term
    // (a block over the credit limit, or with a class that doesn't run that season, can't be one semester: once the
    // rest of it is taken, what was left goes along with the next block instead of holding the program up)
    const blockOf = (n) => todo.filter((x) => x.cohort === n), blockCr = (n) => blockOf(n).reduce((a, x) => a + x.credits, 0);
    const cohortNow = Math.min(Infinity, ...todo.filter((x) => x.cohort != null && !spilled.has(x.id)).map((x) => x.cohort));
    // (a block UVU itself runs in Summer, with a class that runs in no other semester, is taken whole there:
    // Respiratory Therapy's 13 credits)
    const wholeSummer = term.season === 'Summer' && opts.summerMax == null && blockOf(cohortNow).some(summerOnly) && blockOf(cohortNow).every((x) => seasonOk(x, 'Summer')) ? Math.min(maxCredits, blockCr(cohortNow)) : 0;
    // (a locked semester keeps its classes when the student lowers the limit afterwards: nothing else can go in it)
    const limit = term.season === 'Summer' ? Math.max(summerMax, wholeSummer) : maxCredits, cap = isLocked ? Infinity : limit;
    // the other half of "A or B" is named only once its own "prerequisite or corequisite" classes are behind it
    // (the row carries A's; EXSC 3270 went in a semester before ZOOL 2420)
    const altCoOk = (it, c) => c === it.code || evalReq(stripCodes(courses[c]?.precoreqs ?? null, it.codes), before, inProgram);
    const avail = (it) => {
      if ((isLocked || pinOf.has(it.id)) && !pinnedNow(it)) return false;
      if (it.after && !placed.has(it.after)) return false;
      if (!anySeason && !seasonOk(it, term.season)) return false;
      // (the half of "A or B" a later class needs: that one must run this season)
      if (it.needHalf && !anySeason && seasons && !offeredIn(seasons, [it.needHalf], term.season)) return false;
      // "A or B": one that runs this season must also have its own prereqs met (MUSC 3415 or 3416, 3416 needs 3415)
      if (!anySeason && seasons && it.kind === 'course' && it.codes.length > 1 && it.altPrereqs && !it.after && !(it.repeat > 1) && !it.needHalf
        && !it.codes.some((c) => offeredIn(seasons, [c], term.season) && evalReq(it.altPrereqs[c], before, inProgram) && altCoOk(it, c))) return false;
      if (early && first(it) === 2 && it.cohort == null && it.planSem < 99 && it.planSem - planBase > semesters.length + (it.onMap ? 0 : onTime(it) && !opts.boost?.soon ? Math.min(1, upOf(it)) : EARLY_SLACK + Math.min(2, upOf(it)))) return false;
      if (isAdm(it) && !open) return false;
      if (isStd(it) && !hasStanding) return false;
      if (lastIds.has(it.id) && lastWait(sem.items)) return false;
      if (it.cohort != null && it.cohort !== cohortNow && !spilled.has(it.id)) return false;
      if (it.afterUnits && it.afterUnits.some((id) => leftUnits.has(id))) return false;
      if (it.kind === 'course' || it.kind === 'option') return evalReq(it.prereqs, before, inProgram);
      // (an option that needs a class from outside the plan doesn't count while another needs only the plan's own)
      if (it.kind === 'choice') {
        const sure = sureOf(it);
        return !it.options.length || (sure.length ? sure : it.options).some((o) => evalReq(o.prereqs, before, sure.length ? () => true : inProgram)
          && (open || !optGates(o).has('admission')) && (hasStanding || !optGates(o).has('advanced-standing')));
      }
      return true;
    };
    // (a corequisite list counts only classes with a row of their own: the list has no "or" to read a box by)
    const coreqOk = (it, now) => (it.coreqs || []).every((c) => !planCodes.has(c) || now.has(c) || !together(it, c)) && evalReq(it.precoreqs, now, inProgram);
    // a not-yet-planned course that is c (a coreq, or a "prereq or concurrent" course)
    const partnerOf = (c, bundle) => todo.find((x) => (x.kind === 'course' || x.kind === 'option') && !x.after && (x.codes || []).includes(c) && !sem.items.includes(x) && !bundle.includes(x));
    // codes still missing for a "prereq or concurrent" expression, given what is already this semester
    const missing = (e, have) => {
      if (!e) return [];
      if (typeof e === 'string') return have.has(e) || !inProgram(e) ? [] : [e];
      if (e.and) return e.and.flatMap((x) => missing(x, have));
      if (evalReq(e, have, inProgram)) return [];
      for (const x of e.or) { const m = missing(x, have); if (m.length && m.every((c) => partnerOf(c, []))) return m; }
      return [];
    };
    // a course + its coreqs (lecture + lab, two-way) + "prereq or corequisite" courses not yet taken
    const grow = (bundle) => {
      for (let i = 0; i < bundle.length && bundle.length < 16; i++) {
        const x = bundle[i];
        for (const c of x.coreqs || []) { const p = together(x, c) && partnerOf(c, bundle); if (p) bundle.push(p); }
        const have = new Set(before);
        for (const y of [...sem.items, ...bundle]) gives(y).forEach((c) => have.add(c));
        for (const c of missing(x.precoreqs, have)) { const p = partnerOf(c, bundle); if (p) bundle.push(p); }
      }
      return bundle;
    };
    // "A or B" where A needs B, or A doesn't run this season: the one this semester would name (null = as is)
    const nameNow = (it) => {
      if (!(it.kind === 'course' && it.codes.length > 1 && !it.after && !(it.repeat > 1) && !it.needHalf)) return null;
      const preOk = (c) => (!it.altPrereqs || evalReq(it.altPrereqs[c], before, inProgram)) && altCoOk(it, c);
      const runs = (c) => !seasons || offeredIn(seasons, [c], term.season);
      // (an "A or B" row earlier in the plan names one of its two: a half that needs the other one gives way to one that
      // doesn't. GIS certificate: GEOG 3600 named, so GEOG 3650, not GIS 3620, which needs GIS 2800)
      if (preOk(it.code) && runs(it.code) && unnamed.size && it.altPrereqs) {
        const said = new Set([...before].filter((c) => !unnamed.has(c)));
        const sure = (c) => evalReq(it.altPrereqs[c], said, inProgram);
        const alt = sure(it.code) ? null : it.codes.find((c) => preOk(c) && runs(c) && sure(c) && courses[c]);
        if (alt) return alt;
      }
      if (preOk(it.code) && runs(it.code)) return null;
      return it.codes.find((c) => preOk(c) && runs(c)) || (preOk(it.code) ? null : it.codes.find(preOk)) || null;
    };
    // (its credits count as the named one's: STAT 2050 is 4 where ECE 3710 is 3)
    const crNow = (x) => { const c = nameNow(x); return c ? courseCredits(x.unit, c, courses) : x.credits; };
    const fits = (bundle) => {
      if (!bundle.every(avail)) return false;
      const cr = bundle.reduce((s, x) => s + crNow(x), 0);
      if (sem.items.reduce((s, x) => s + crNow(x), 0) + cr > cap) return false;
      if (soft && hardNow(bundle) && sem.items.length && hardNow(sem.items) && hardNow(sem.items) + hardNow(bundle) > sp.max && !bundle.some((x) => pinOf.has(x.id))) return false;
      const now = new Set(before);
      for (const x of [...sem.items, ...bundle]) gives(x).forEach((c) => now.add(c));
      return bundle.every((x) => coreqOk(x, now));
    };
    const fill = () => {
      let added = true;
      while (added) {
        added = false;
        // (a Summer added only for Summer-only classes takes just those, plus their coreqs)
        const cands = todo.filter((it) => !sem.items.includes(it) && avail(it) && (!forcedSummer || summerOnly(it) || pinnedNow(it))).sort(sortKey);
        for (const it of cands) {
          // a cohort block goes in whole when it fits
          const tries = [];
          if (it.cohort != null) tries.push(grow(todo.filter((x) => x.cohort === it.cohort && !sem.items.includes(x))));
          tries.push(grow([it]));
          const bundle = tries.find(fits);
          if (!bundle) continue;
          sem.items.push(...bundle); sem.credits += bundle.reduce((s, x) => s + x.credits, 0); added = true;
          break; // re-sort after each pick
        }
      }
    };
    // first: nothing more than EARLY_SLACK semesters ahead of the catalog's sample plan; a term left empty
    // that way takes anything that can go
    early = sequenced; soft = !!sp; fill();
    if (sp && !sp.strict) { soft = false; fill(); }
    soft = false;
    if (!sem.items.length && early) { early = false; fill(); }
    // a moved / locked class that couldn't go here: say why, and let it flow
    for (const it of todo) {
      const pin = pinOf.get(it.id);
      if (!pin || pin.i !== nowI || sem.items.includes(it)) continue;
      const now = new Set(before);
      for (const x of sem.items) gives(x).forEach((c) => now.add(c));
      const needs = (l) => `needs ${[...new Set(l)].slice(0, 3).join(', ')} first`;
      const partner = (it.coreqs || []).filter((c) => planCodes.has(c) && !now.has(c) && together(it, c));
      const pre = missingOf(it.prereqs, before, inProgram), pco = missingOf(it.precoreqs, now, inProgram);
      const unitsLeft = (it.afterUnits || []).filter((id) => leftUnits.has(id)).map((id) => units.find((u) => u.id === id)?.label).filter(Boolean);
      miss(it, pin, !seasonOk(it, term.season) ? `not offered in ${term.season}`
        : isAdm(it) && !open ? 'apply to the program first'
        : isStd(it) && !hasStanding ? 'needs Advanced Standing first'
        : pre.length ? needs(pre)
        : unitsLeft.length ? needs(unitsLeft)
        : it.after && !placed.has(it.after) ? 'an earlier class comes first'
        : (it.cohort != null && it.cohort !== cohortNow) || (lastIds.has(it.id) && lastWait(sem.items)) ? 'earlier program classes come first'
        : it.kind === 'choice' && !avail(it) ? 'needs its prerequisites first'
        : sem.credits + it.credits > cap ? `over ${cap} credits`
        : pco.length ? `goes with or after ${pco[0]}`
        : partner.length ? `can’t go with ${partner.join(', ')} then`
        : avail(it) ? (isLocked ? 'nothing else fits around it' : `over ${cap} credits`) : 'needs its prerequisites first');
    }
    for (const [id, pin] of [...pinOf]) if (pin.i === nowI && !sem.items.some((x) => x.id === id)) pinOf.delete(id);
    // nothing here because the rest waits on moved classes, or the semester is locked: on to the next term
    if (!sem.items.length && (isLocked || [...pinOf.values()].some((p) => p.i > nowI))) { term = after(term); continue; }
    // a summer with nothing to take (nothing offered then, or nothing left that can go) is skipped
    if (!sem.items.length && term.season === 'Summer') { term = after(term); continue; }
    // classes that must be taken together and are more than the limit by themselves (Culinary Arts AAS with a
    // 12-credit limit): they get a semester of their own, and the plan says so. Never when anything else fits.
    if (!sem.items.length) {
      const whole = todo.filter(avail).sort(sortKey).map((it) => grow([it])).find((l) => {
        const now = new Set([...before, ...l.flatMap(gives)]);
        return l.length > 1 && l.every((x) => avail(x) && coreqOk(x, now)) && l.reduce((a, x) => a + crNow(x), 0) > cap;
      });
      if (whole) {
        sem.items.push(...whole); sem.credits = whole.reduce((a, x) => a + x.credits, 0);
        warnings.push(`${whole.map((x) => x.label).join(' + ')}: taken together, ${whole.reduce((a, x) => a + crNow(x), 0)} credits`);
      }
    }
    // empty only because what is left doesn't run this season: wait for the next term (no semester)
    if (!sem.items.length && seasons && skipped < 6) {
      anySeason = true; fill(); anySeason = false;
      if (sem.items.length) { sem.items.length = 0; sem.credits = 0; skipped++; term = after(term); continue; }
    }
    if (!sem.items.length) {
      // nothing fits (credit cap smaller than a bundle, or a prereq loop): force the best one in (never a gated one
      // while something else is left), but only one offered this term; when nothing left runs this term, the
      // plan waits for the next one. Two years of empty terms in a row (a class that can't fit any term it
      // runs in): it goes in anyway, with a warning, rather than being left out.
      const free = todo.filter((x) => (!x.after || placed.has(x.after)) && (skipped >= 6 || seasonOk(x, term.season)));
      if (!free.length && skipped < 6) { skipped++; term = after(term); continue; }
      const it = free.filter((x) => !isAdm(x) && !isStd(x)).sort(sortKey)[0] || free.filter((x) => !lastIds.has(x.id)).sort(sortKey)[0] || free.sort(sortKey)[0] || todo[0];
      warnings.push(seasonOk(it, term.season) ? `${it.label}: placed without its prerequisites or over the credit limit` : `${it.label}: placed in ${termLabel(term)}, a semester it is not usually offered`);
      sem.items.push(it); sem.credits += it.credits;
    }
    skipped = 0;
    for (const it of sem.items) {
      // "A or B" where A needs B, or A doesn't run this season: name the one that can be taken now
      {
        const ok = nameNow(it);
        if (ok) {
          sem.credits -= it.credits;
          it.code = ok; it.label = ok; it.title = courses[ok]?.title || it.title;
          it.credits = courseCredits(it.unit, ok, courses);
          it.gateList = it.unit.gates?.[ok] || []; it.gate = mainGate(it.gateList);
          sem.credits += it.credits;
        }
      }
    }
    if (sem.items.some((x) => x.cohort === cohortNow)) for (const x of blockOf(cohortNow)) if (!sem.items.includes(x) && (blockCr(cohortNow) > limit || !seasonOk(x, term.season))) spilled.add(x.id);
    for (const it of sem.items) if (it.kind === 'course' && it.codes.length > 1) for (const c of it.codes) if (c !== it.code) unnamed.add(c);
    for (const it of sem.items) { todo.splice(todo.indexOf(it), 1); placed.add(it.id); gives(it).forEach((c) => done.add(c)); }
    sem.items.sort((a, b) => (a.kind === 'course' ? 0 : 1) - (b.kind === 'course' ? 0 : 1) || String(a.label).localeCompare(String(b.label)));
    semesters.push(sem);
    term = after(term);
  }
  if (todo.length) warnings.push(`${todo.length} requirement(s) could not be placed within 40 semesters`);
  if (admission && admission.at == null) admission.at = semesters.length;
  if (standingOut && standingOut.at == null) standingOut.at = semesters.length;
  void startDone;
  // classes whose coreq isn't in the same semester (a few where UVU's own data leaves no other way)
  const apart = [];
  for (const s of semesters) {
    const here = new Set(s.items.flatMap(gives));
    // (one of a list, "DANC 4210R or 4230R": any piece of the list in the same semester is that class)
    const listed = s.items.flatMap((x) => (x.kind === 'choice' ? x.options.flatMap((o) => o.codes) : []));
    for (const x of s.items) if (!x.after && ((x.coreqs || []).some((c) => planCodes.has(c) && !here.has(c) && together(x, c))
      || !looseReq(x.coreqAny, new Set([...here, ...listed]),(c) => planCodes.has(c)))) apart.push(x.id);
  }
  const totalLeft = semesters.reduce((s, x) => s + x.credits, 0);
  for (const x of low) warnings.push(`${x.code}: a ${x.grade} is below the ${x.min} this requirement needs, so the plan takes it again`);
  const totals = degreeTotals(model, completed, semesters);
  const itemCodes = (it) => (it.kind === 'option' ? it.codeList : it.kind === 'course' ? [it.code] : []) || [];
  return {
    semesters: semesters.map((s) => ({ term: s.term, credits: s.credits, ...(locked.has(termIndex(parseTerm(s.term))) ? { locked: true } : {}), items: s.items.map((it) => {
      const out = {
        id: it.id, unitId: it.unitId ?? it.unit.id, kind: it.kind, code: it.code || null,
        codes: it.kind === 'option' ? it.codeList : it.kind === 'course' ? [it.code] : undefined,
        label: it.label, title: it.title, credits: it.credits,
        gate: isAdm(it) ? 'admission' : it.gate || null, minGrade: it.minGrade ?? null,
      };
      const off = itemCodes(it).length ? offeredLabel(seasons, itemCodes(it)) : null;
      if (off) out.offered = off;
      const pin = pinOf.get(it.id);
      if (pin && !pin.lock) out.moved = true;
      if (it.upper) out.upper = true;
      if (it.outside) out.neededFor = it.neededFor;
      // a list's row says which of the list's classes it is still about, when that isn't all of them: not the ones with
      // a row of their own, and only the ones a later class accepts
      if (it.kind === 'choice' && (it.narrow || picks.has(it.unit.id))) {
        const own = (it.narrow ? it.options : [...it.options, ...(picks.get(it.unit.id) || []).filter((o) => o.repeat > 1 || o.codes.some((c) => /\dR$/.test(c)))]).map((o) => o.id);
        out.open = own;
        if (it.narrow) out.openFor = it.narrowFor;
        if (it.narrow) out.title = `${[...new Set(it.options.map((o) => o.label))].join(' or ')} (needed for ${it.narrowFor.join(', ')})`;
      }
      if (it.kind === 'course' && lowOf.has(it.code)) out.retake = lowOf.get(it.code);
      if (it.kind === 'course' && sharedCodes.has(it.code)) out.shared = true;
      return out;
    }) })),
    creditsLeft: totalLeft,
    graduation: semesters.length ? semesters[semesters.length - 1].term : null,
    warnings, unmet, links, apart,
    admission, standing: standingOut, tracks,
    totals, checks: totals.checks,
    // free elective credits filled by classes from outside the program (taken, or "Needed first" boxes)
    electiveCover: Object.fromEntries(cover),
  };
}

const parseTerm = (s) => { const m = /^(Spring|Summer|Fall) (\d{4})$/.exec(String(s || '')); return m ? { season: m[1], year: +m[2] } : null; };

// Every semester a planned item could move to (the Move sheet): the plan is really made with the class there, and
// the semester counts only when the class lands in it, no other move or lock breaks and no new warning appears.
// -> [{ term, ok, why, here, graduation, plan }] (why: the reason it can't), or null when the item isn't planned
// (opts.hard is left out: the balanced plan is only ever as good as this one, never later or with a rule broken)
export function moveOptions(model, completed, opts, id, plan = makePlan(model, completed, opts)) {
  opts = { ...opts, hard: null, seed: plan.boost, tries: 4 };
  const here = plan.semesters.find((s) => s.items.some((it) => it.id === id));
  if (!here || !plan.semesters.length) return null;
  const moves = { ...(opts.moves || {}) };
  for (const k of [id, ...(plan.links[id] || [])]) delete moves[k];
  const own = (u) => u.id === id || (plan.links[id] || []).includes(u.id);
  const item = here.items.find((it) => it.id === id);
  const out = [];
  const last = parseTerm(plan.semesters[plan.semesters.length - 1].term);
  const end = termIndex(last) + 3;
  for (let t = opts.start ?? defaultStartTerm(), n = 0; termIndex(t) <= end && n < 80; n++) {
    const term = termLabel(t);
    const o = { term, here: term === here.term, ok: true, why: '' };
    if (o.here) { o.graduation = plan.graduation; o.plan = plan; }
    else if (here.locked) { o.ok = false; o.why = `${here.term} is locked`; }
    else {
      const p = makePlan(model, completed, { ...opts, moves: { ...moves, [id]: term } });
      const at = p.semesters.find((s) => s.term === term);
      const broke = p.unmet.find(own) || p.unmet.find((u) => !plan.unmet.some((v) => v.id === u.id));
      const warn = p.warnings.find((w) => !plan.warnings.includes(w));
      o.ok = !!at?.items.some((it) => it.id === id) && !broke && !warn && p.unmet.length <= plan.unmet.length;
      o.why = o.ok ? '' : broke ? (own(broke) ? broke.why : `${broke.label} ${broke.lock ? 'is locked' : 'was moved'} and ${broke.why}`) : warn ? 'breaks the plan' : 'doesn’t fit';
      o.graduation = p.graduation; o.plan = p;
    }
    // (summers off: a Summer only for a class UVU runs then and in no other semester, or one already there)
    out.push(o);
    const nx = nextTerm(t, true);
    t = nx.season === 'Summer' && !opts.summers && !(here.term.startsWith('Summer') && item) ? nextTerm(nx, false) : nx;
  }
  return out;
}

// A bachelor's degree needs 120 credits, 40 of them upper division (3000+). Counts what the student has
// finished (this program's classes + classes from outside it) and what the plan adds.
// -> { bachelor, credits, upper, checks: [short warning lines] }
export function degreeTotals(model, completed, semesters) {
  const bachelor = isBachelor(model.program);
  let credits = 0, upper = 0;
  const allUpper = (opts) => opts.length > 0 && opts.every((o) => o.codes.every(isUpper));
  // finished
  for (const u of model.units) {
    if (u.kind === 'course' && !u.outside) {
      const c = u.codes.find((k) => completed.has(k));
      if (c) { credits += u.credits; if (isUpper(c)) upper += u.credits; }
    } else if (u.kind === 'choice') {
      for (const o of countedOptions(u, completed)) { credits += o.credits; if (o.codes.every(isUpper)) upper += o.credits; }
      if (completed.has(u.id)) { const cr = u.pick?.credits ?? u.credits; credits += cr; if (allUpper(u.options)) upper += cr; }
    } else if (u.kind === 'placeholder' && completed.has(u.id)) {
      credits += u.credits; upper += u.upperCr || 0;
    }
  }
  for (const x of outsideClasses(model, completed)) { credits += x.credits; if (isUpper(x.code)) upper += x.credits; }
  // planned. upper = the least the plan gives (only what must be 3000+); upperMax = the most, when every
  // list / free elective with a 3000+ choice is filled with one
  let upperMax = upper;
  for (const s of semesters) for (const it of s.items) {
    credits += it.credits;
    if (it.kind === 'course' || it.kind === 'option') { if ((it.kind === 'option' ? it.codeList : [it.code]).every(isUpper)) { upper += it.credits; upperMax += it.credits; } }
    else if (it.kind === 'choice') {
      if (allUpper(it.options || [])) upper += it.credits;
      if ((it.options || []).some((o) => o.codes.every(isUpper))) upperMax += it.credits;
    } else if (it.kind === 'placeholder') {
      upper += Math.min(it.credits, it.unit?.upperCr ? it.unit.upperCr * it.credits / it.unit.credits : 0);
      if (it.unit?.free) upperMax += it.credits;
    }
  }
  credits = Math.round(credits * 10) / 10; upper = Math.round(upper); upperMax = Math.round(upperMax);
  const checks = [];
  if (bachelor && credits < BACHELOR.credits) checks.push(`This plan adds up to ${credits} credits; a bachelor's degree needs ${BACHELOR.credits}. Add ${Math.ceil(BACHELOR.credits - credits)} elective credits.`);
  if (bachelor && upperMax < BACHELOR.upper) checks.push(`Upper-division (3000+) credits: at most ${upperMax} of the ${BACHELOR.upper} a bachelor's degree needs. ${BACHELOR.upper - upperMax} more must be upper-division (electives count).`);
  else if (bachelor && upper < BACHELOR.upper) checks.push(`Upper-division (3000+) credits: ${upper} of ${BACHELOR.upper} are set. Pick 3000+ classes for at least ${BACHELOR.upper - upper} of your elective credits.`);
  return { bachelor, credits, upper, upperMax, checks };
}

// Credits of a course requirement when the plan names `code`: the row's credits, except when the named
// course is another one of the "A or B" codes (or the row's number is plainly the other code's): then its own.
function courseCredits(u, code, courses) {
  const row = u.rowCredits ?? u.credits;
  if (u.repeat > 1 || !u.codes || u.codes.length < 2) return u.credits;
  const own = courses[code]?.credits;
  if (typeof own !== 'number' || courses[code]?.creditsMax || courses[code]?.crMax) return u.credits;
  if (code !== u.code) return own;
  const others = u.codes.filter((k) => k !== code).map((k) => courses[k]?.credits);
  return row !== own && others.includes(row) ? own : u.credits;
}

// The rows a class is chosen for count that class's credits (HIST 2700 + 2710 are 6 in a 3-credit row). A list that asks
// for credits still asks for the same number: its open rows take what is left (none left: they go; some left and no
// open row: one more). sizes: { row id: credits }, from js/gened.js planWithPicks.
function sizeRows(todo, sizes, chunksOf) {
  const lists = new Map(), key = (id) => id.replace(/([#.])\d+$/, '$1');
  for (const x of todo) if (x.kind === 'choice' && x.unit?.pick?.credits != null) lists.set(key(x.id), [...(lists.get(key(x.id)) || []), x]);
  const total = (l) => l.reduce((a, x) => a + x.credits, 0);
  const asked = new Map([...lists].map(([k, l]) => [k, total(l)]));
  for (const x of todo) if (sizes[x.id] != null) x.credits = sizes[x.id];
  for (const [k, l] of lists) {
    const num = (id) => Number(/\d+$/.exec(id)?.[0] ?? 0), last = l.at(-1);
    const add = (n, credits) => { const x = { ...last, id: k + n, credits, order: last.order + (n - num(last.id)) / 1000 }; todo.splice(todo.indexOf(l.at(-1)) + 1, 0, x); l.push(x); };
    // (a row added before, and a class chosen for it)
    for (const id of Object.keys(sizes)) if (key(id) === k && num(id) > num(last.id)) add(num(id), sizes[id]);
    if (total(l) === asked.get(k)) continue;
    const open = l.filter((x) => sizes[x.id] == null), parts = chunksOf(Math.max(0, asked.get(k) - total(l.filter((x) => sizes[x.id] != null))));
    parts.forEach((c, i) => { if (open[i]) open[i].credits = c; else add(Math.max(...l.map((x) => num(x.id))) + 1, c); });
    for (const x of open.slice(parts.length)) todo.splice(todo.indexOf(x), 1);
  }
}

// The track a student chose for a group (opts.tracks[groupId], or opts.track when the group has that name).
function trackChoice(g, opts) {
  if (!g.tracks) return null;
  const t = opts.tracks?.[g.id] ?? (typeof opts.track === 'string' ? opts.track : opts.track?.[g.id]);
  return t && g.tracks.includes(t) ? t : null;
}

// Admission gate: which requirements come before "Apply", and the cohort blocks.
// Before-you-apply set: the program's own list when the data has one (applyPrereqs / gate.codes), else every
// lower-division requirement the catalog's sample plan puts before the first gated course, else every
// lower-division required course; never one that itself waits on a gated course.
function gateSetup(model, todo, completed, opts) {
  const { program, units } = model;
  const adm = (it) => (it.gateList || []).includes('admission');
  const gatedUnits = units.filter((u) => u.kind === 'course' ? (u.gates?.[u.code] || []).includes('admission') : u.kind === 'choice' && u.options.some((o) => (o.gates && Object.values(o.gates).flat().includes('admission'))));
  const gatedCodes = new Set();
  for (const u of units) {
    if (u.kind === 'course' && (u.gates?.[u.code] || []).includes('admission')) u.codes.forEach((c) => gatedCodes.add(c));
    if (u.kind === 'choice') for (const o of u.options) if (Object.values(o.gates || {}).flat().includes('admission')) o.codes.forEach((c) => gatedCodes.add(c));
  }
  const out = { open: true, admitted: false, items: false, applyUnits: new Set(), gened: new Set(), before: () => false };
  if (!gatedCodes.size) return out;
  // cohort programs (admission: true): the program's own subject courses from the first gated sample-plan
  // semester on run as the catalog's semester blocks
  const gateSems = [];
  for (const u of units) {
    if (u.kind === 'course' && (u.gates?.[u.code] || []).includes('admission') && u.planSem < 99) gateSems.push(u.planSem);
    if (u.kind === 'choice') for (const o of u.options) if (Object.values(o.gates || {}).flat().includes('admission') && o.planSem < 99) gateSems.push(o.planSem);
  }
  const firstGate = Math.min(99, ...gateSems);
  if (program.admission === true && firstGate < 99) {
    const subj = new Set([...gatedCodes].map((c) => c.split(' ')[0]));
    const cand = todo.filter((it) => {
      if (!(it.kind === 'course' || it.kind === 'option') || it.after) return false;
      const code = it.kind === 'course' ? it.code : it.codeList?.[0];
      return code && subj.has(code.split(' ')[0]) && it.planSem >= firstGate && it.planSem < 99;
    });
    // only when the catalog's blocks agree with the prereqs (each prereq in an earlier block, coreqs in the
    // same one); otherwise the gate alone orders the program (graduate plans, loose sample plans)
    const blockOf = (c) => cand.find((y) => (y.codes || []).includes(c))?.planSem;
    const clean = cand.every((x) => codesOf(x.prereqs).every((c) => !(blockOf(c) >= x.planSem))
      && codesOf(x.precoreqs).every((c) => !(blockOf(c) > x.planSem))
      && (x.coreqs || []).every((c) => blockOf(c) === undefined || blockOf(c) === x.planSem));
    if (clean) for (const it of cand) it.cohort = it.planSem;
  }
  if (!todo.some((it) => adm(it) || it.cohort != null)) return out;
  out.items = true;
  // already in the program: a gated class is finished
  if (opts.admitted || [...gatedCodes].some((c) => completed.has(c))) { out.admitted = true; return out; }
  out.open = false;
  // requirements that (through prereqs/coreqs) wait on a gated or cohort course can't be "before you apply"
  const waits = new Set([...gatedCodes]);
  for (const it of todo) if (it.cohort != null) (it.codes || []).forEach((c) => waits.add(c));
  const codesIn = (u) => u.kind === 'course' ? u.codes : u.kind === 'choice' ? u.options.flatMap((o) => o.codes) : [];
  const reqOf = (u) => u.kind === 'course' ? [u.planPrereqs, u.planPrecoreqs, ...(u.planCoreqs || [])] : u.kind === 'choice' ? u.options.flatMap((o) => [o.planPrereqs]) : [];
  let grew = true;
  const blocked = new Set();
  while (grew) {
    grew = false;
    for (const u of units) {
      if (blocked.has(u.id)) continue;
      if (codesIn(u).some((c) => waits.has(c)) && (u.kind !== 'choice' || u.options.every((o) => o.codes.some((c) => waits.has(c))))) { blocked.add(u.id); grew = true; continue; }
      const req = reqOf(u).flatMap(codesOf);
      if (req.some((c) => waits.has(c))) { blocked.add(u.id); codesIn(u).forEach((c) => waits.add(c)); grew = true; }
    }
  }
  const lower = (u) => u.kind !== 'course' || Number((u.code.match(/\d{4}/) || ['0'])[0]) < 3000;
  // the page's own matriculation list (admissionInfo.before when it came from that section; a list read off
  // the sample plan is no better than the sample-plan rule below)
  const info = program.admissionInfo;
  const listed = program.applyPrereqs || program.gate?.codes || (info?.beforeFrom === 'matriculation section' ? info.before : null);
  let set;
  if (Array.isArray(listed) && listed.length) { set = units.filter((u) => codesIn(u).some((c) => listed.includes(c))); out.listed = true; }
  // (a Gen Ed list, placed by the class the map names for it, isn't asked for: no more than the Gen Ed rows without a list)
  else if (firstGate < 99) set = units.filter((u) => (u.kind === 'course' || (u.kind === 'choice' && !(u.named && /general\s+education/i.test(u.area || '')))) && u.planSem < firstGate && lower(u));
  else set = units.filter((u) => u.kind === 'course' && lower(u));
  // "all Pre-Professional and General Education courses" (admissionInfo.beforeAll): the free electives can still wait
  if (info?.beforeAll && firstGate < 99) set = [...new Set([...set, ...units.filter((u) => u.planSem < firstGate && lower(u) && !/elective/i.test(u.area || ''))])];
  // "Completion of all General Education requirements" (admissionInfo.beforeGened): every Gen Ed row of that program,
  // wherever the sample plan puts it
  const gened = new Set(info?.beforeGened ? units.filter((u) => /general\s+education/i.test(u.area || '') && (u.prog || null) === (units[0]?.prog || null)).map((u) => u.id) : []);
  out.gened = gened;
  if (gened.size) {
    set = [...new Set([...set, ...units.filter((u) => gened.has(u.id))])];
    // (one the map names by a class of its list, or puts after the first gated class, still has a place in line before it)
    if (firstGate > 0 && firstGate < 99) for (const it of todo) if (gened.has(it.unit.id)) it.planSem = Math.min(it.planSem ?? 99, firstGate - 1, ...(it.planSem === 99 ? (it.options || []).map((o) => o.planSem ?? 99) : []));
  }
  void gatedUnits;
  if (!out.listed && firstGate < 99) out.firstGate = firstGate;
  // (a class taken together with one the map puts at the first gated class or later can't be asked for before it either:
  // Ballet's DANC 2210R goes with Ballet II)
  if (!out.listed && firstGate < 99) {
    const late = (c) => { const vs = units.filter((v) => v.kind === 'course' && v.codes.includes(c)); return vs.length && !vs.some((v) => v.code === c && v.planSem < firstGate); };
    set = set.filter((u) => u.kind !== 'course' || gened.has(u.id) || !(u.planCoreqs || []).some(late));
  }
  for (const u of set) if (!blocked.has(u.id) && !unitDone(u, completed)) out.applyUnits.add(u.id);
  // What UVU's own map puts at or after the first gated class doesn't come before the application: the later takes of
  // a class taken every semester (Ballet's DANC 2210R four times), and the later pieces of a list the map spreads out
  // (Web Design's "DWDD Elective" runs from semester 1 to semester 8).
  out.before = (x) => out.applyUnits.has(x.unit.id) && (gened.has(x.unit.id) || !(x.repeat > 1 && x.unit.planSem + Number(/#r(\d+)$/.exec(x.id)?.[1] || 1) - 1 >= out.firstGate)
    && !(x.kind === 'choice' && x.planSem < 99 && x.planSem >= out.firstGate)
    // (nor an upper-division class the plan named out of a list, as for a class with a row of its own)
    && !(x.kind === 'option' && isUpper(x.code) && !(out.listed && listed.includes(x.code))));
  return out;
}

// University Advanced Standing (STANDING_RULE): needed by Advanced Standing courses still to plan.
function standingSetup(model, todo, completed, opts) {
  const std = (it) => (it.gateList || []).includes('advanced-standing');
  const out = { needed: todo.some(std), fromStart: false, ok: () => true, waits: () => false };
  if (!out.needed) return out;
  const stdCodes = model.units.flatMap((u) => u.kind === 'course' ? u.codes.filter((c) => (u.gates?.[c] || []).includes('advanced-standing'))
    : u.kind === 'choice' ? u.options.flatMap((o) => o.codes.filter((c) => (o.gates?.[c] || []).includes('advanced-standing'))) : []);
  if (opts.standing || stdCodes.some((c) => completed.has(c))) { out.fromStart = true; return out; }
  const total = programCredits(model);
  const english = model.byCode[STANDING_RULE.english] ? STANDING_RULE.english : null;
  const ql = model.units.filter((u) => STANDING_RULE.ql.test(String(u.label || '')) && u.kind !== 'course').map((u) => u.id);
  const doneCr = opts.creditsDone ?? model.units.filter((u) => unitDone(u, completed)).reduce((s, u) => s + (u.kind === 'choice' ? (u.pick?.credits ?? u.credits) : u.credits), 0);
  out.waits = (it) => (!!english && (it.codes || []).includes(english)) || ql.includes(it.unit.id);
  out.ok = (before, leftUnits, semesters) => {
    if (english && !before.has(english)) return false;
    if (ql.some((id) => leftUnits.has(id))) return false;
    if (total < STANDING_RULE.minProgramCredits) return true;
    return doneCr + semesters.reduce((s, x) => s + x.credits, 0) >= STANDING_RULE.credits;
  };
  if (out.ok(haveSet(model, completed), new Set(todo.map((x) => x.unit.id)), [])) out.fromStart = true;
  return out;
}

// "Complete one of the following tracks": the track to plan. The one the student chose, else the one they
// have the most credits in, then the cheapest (fewest credits to finish the group with it), then catalog
// order. null = no tracks.
export function pickTrack(g, completed, need = choiceRemaining(g, completed), chosen = null) {
  if (!g.tracks) return null;
  const cands = g.tracks.map((t, k) => {
    const opts = g.options.filter((o) => o.section === t);
    const doneCr = opts.filter((o) => optionDone(o, completed)).reduce((s, o) => s + o.credits, 0);
    // credits still to do: the track's required courses + its pick lists (advice and shared lists aren't required)
    const req = opts.filter((o) => o.sub == null && !o.recommended && !o.shared);
    const subCr = (g.subs || []).filter((sb) => sb.section === t).reduce((s, sb) => s + (sb.credits || 0), 0);
    const leftCr = req.filter((o) => !optionDone(o, completed)).reduce((s, o) => s + o.credits, 0) + subCr;
    return { t, k, n: opts.length, doneCr, cost: Math.max(need, leftCr) };
  }).filter((x) => x.n);
  if (cands.length < 2) return null;
  if (chosen && cands.some((x) => x.t === chosen)) return chosen;
  cands.sort((a, b) => b.doneCr - a.doneCr || a.cost - b.cost || a.k - b.k);
  return cands[0].t;
}

// Which requirement a class fills, and why it is in the plan (for the class sheet).
// -> {unitId, kind, label, area, credits, why, alsoIn: [labels], gate, minGrade, track} | null
export function requirementFor(model, code, completed = new Set()) {
  void completed;
  const hits = [];
  for (const u of model.units) {
    if (u.kind === 'course' && u.codes.includes(code)) hits.push({ u, o: null });
    if (u.kind === 'choice') { const o = u.options.find((x) => x.codes.includes(code) || x.alts.includes(code)); if (o) hits.push({ u, o }); }
  }
  if (!hits.length) return null;
  const { u, o } = hits[0];
  const gl = (o ? o.gates?.[code] : u.gates?.[code]) || [];
  const gate = mainGate(gl);
  const area = u.area || '';
  let why;
  if (u.kind === 'course' && u.outside) {
    why = `Needed before ${u.neededFor.join(', ')}: a prerequisite from outside this program${u.shown.length > 1 ? ` (${u.shown.join(' or ')})` : ''}. Already have it or placed out? Mark it taken`;
  } else if (u.kind === 'course') {
    why = u.codes.length > 1 ? `Required (${area}): ${u.codes.join(' or ')}; any one counts` : `Required course (${area})`;
  } else if (o?.section && u.tracks) {
    why = `Part of the "${o.section}" track; ${u.label} (one track is required, ${area})`;
  } else {
    const pick = u.pick?.credits ? `${u.pick.credits} credits from the list` : `${u.pick?.count ?? 1} from the list`;
    why = `One of the options for "${u.label}" (${pick}, ${area})`;
  }
  if (gate === 'admission') why += '. Needs acceptance into the program first';
  else if (gate === 'advanced-standing') why += '. Needs University Advanced Standing';
  // a major + minor sharing the class: it counts once and fills both
  const shared = (model.program.shared || []).filter((x) => x.code === code).map((x) => x.name);
  const crossList = model.units.filter((g) => g !== u && (g.prog || null) !== (u.prog || null)
    && (g.kind === 'choice' ? g.options.some((o) => o.codes.length === 1 && o.codes[0] === code) : g.kind === 'course' && !g.outside && g.codes.includes(code)));
  const partName = (id) => (model.program.parts || []).find((p) => p.id === id)?.name;
  for (const g of crossList) { const n = partName(g.prog) || (g.prog ? null : partName((model.program.parts || [])[0]?.id)); if (n && !shared.includes(n)) shared.push(n); }
  if (shared.length) why += `. Counts once for both: also fills ${shared.join(', ')}`;
  // (the class sheet shows this in its own "Offered" row, linked to UVU's class search)
  const offered = offeredLabel(model.seasons, [code]);
  const alsoIn = [...new Set(hits.slice(1).map((h) => h.u.label))].filter((l) => l !== u.label);
  return {
    unitId: u.id, kind: u.kind, label: u.label, area, credits: o ? o.credits : u.credits, why, alsoIn,
    gate, minGrade: (o ? o.minGrade : u.minGrade) ?? null, track: o?.section && u.tracks ? o.section : null,
    offered, shared, neededFor: u.outside ? u.neededFor : null,
  };
}

// Longest chain of later courses that depend on each item (so long chains start first).
function heights(model, todo) {
  const h = new Map();
  const needs = new Map(todo.map((x) => [x, new Set([...codesOf(x.prereqs), ...(x.options || []).flatMap((o) => codesOf(o.prereqs))])]));
  const dependents = (it) => (it.codes?.length ? todo.filter((x) => x !== it && it.codes.some((c) => needs.get(x).has(c))) : []);
  const memo = new Map();
  const visit = (it, stack = new Set()) => {
    if (memo.has(it.id)) return memo.get(it.id);
    if (stack.has(it.id)) return 0;
    stack.add(it.id);
    const d = dependents(it);
    const v = d.length ? 1 + Math.max(...d.map((x) => visit(x, stack))) : 0;
    stack.delete(it.id);
    memo.set(it.id, v);
    return v;
  };
  for (const it of todo) h.set(it.id, visit(it));
  // a box's first piece also counts the classes that wait for the box (it.waiters); only the piece itself
  // rises, so no other class changes its place in line
  for (const it of todo) if (it.waiters?.length) h.set(it.id, Math.max(h.get(it.id), 1 + Math.max(...it.waiters.map((x) => memo.get(x.id) ?? 0))));
  return h;
}

// Credits a program needs in total, counted from its units.
export function programCredits(model) {
  return model.units.reduce((s, u) => s + (u.kind === 'choice' ? (u.pick?.credits ?? u.credits) : u.credits), 0);
}
