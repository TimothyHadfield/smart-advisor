// Prerequisite sentences with a major condition or an any-of list (scripts/lib/readings.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as F from '../scripts/fetch-program.mjs';
import { READINGS, LEFT, expr, stored, readingFor } from '../scripts/lib/readings.mjs';
import { slice, outsideCodes } from '../scripts/build-prereq-courses.mjs';
import * as P from '../js/planner.js';
import { combinePrograms } from '../js/programs.js';
import { forCatalogYear, programWithCurrentPrereqs } from '../js/curprereqs.js';

const J = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const cur = J('courses.json'), old = J('2025-2026/courses.json');
const currentPC = J('prereq-courses.json'), yearPC = J('2025-2026/prereq-courses.json');
const xml = (code, ...lines) => `<courseinfo><course code="${code}"><![CDATA[<div class="courseblock"><span class="text detail-title"><strong>T</strong></span><span class="text detail-hours_html"><strong>3 Credit Hours</strong></span><div class="courseblockextra noindent">${lines.join('<br/>')}</div></div>]]></course></courseinfo>`;
const parse = (code, from = cur) => F.parseCourseXml(xml(code, ...[from[code].prereqText && `Prerequisite(s): ${from[code].prereqText}`, from[code].precoreqText && `Pre- or Corequisite(s): ${from[code].precoreqText}`].filter(Boolean)), code);
// codes: what a set of classes satisfies
const met = (e, have) => !e ? true : typeof e === 'string' ? have.includes(e) : e.and ? e.and.every((x) => met(x, have)) : e.or.some((x) => met(x, have));
const W = (s) => s.split(',').map((x) => x.trim());
const courseFor = (code, ...names) => P.forMajor({ name: names[0], parts: names.map((name) => ({ name })), courses: { [code]: parse(code) } }).courses[code];

// ----- every sentence shape (fails on the reader without the readings) -----
// [course, classes that are enough, the same list short of a needed class]
const SHAPES = [
  ['any-of list after "one of the following:"', 'AIST 3580G', 'ENGL 2010, HIST 1740', 'HIST 1740, POLS 1100'],
  ['any-of list ending ", or"', 'NSS 4600', 'CJ 1010', 'ENGL 1010'],
  ['any-of list with two ", or"', 'NSS 3010R', 'HIST 1700', ''],
  ['any-of list in square brackets', 'BOT 4650', 'BOT 2100', ''],
  ['[A and (B or C)] or [D and E]', 'INFO 3430', 'IM 2600, IM 2800, ENGL 2100', 'IM 2800, INFO 2420, ENGL 2100'],
  ['"A and B, or C and D"', 'MECH 3500', 'MECH 2550, MECH 2555', 'MECH 2550, AET 2255'],
  ['"A, or B and C"', 'FSCI 3600', 'ZOOL 1090', 'ZOOL 2320'],
  ['"(A, B, or higher)"', 'GEOG 3100', 'MATH 1050, GEO 1010', 'MATH 1050'],
  ['"A or higher, B or higher"', 'MAT 2030', 'STAT 1040', ''],
  ['"A, or B or C"', 'MICR 4500', 'MICR 2060', ''],
  ['[(A or B) and C] or D', 'STAT 4400', 'STAT 3000', 'STAT 2040'],
  ['"A or B and C and D or E"', 'PSY 3430', 'PSY 2710, PSY 2020', 'ZOOL 2320, PSY 2020'],
  ['a bare number after "or"', 'ASL 3710', 'ASL 3050, ASL 3530', 'ASL 3510'],
  ['bare numbers after "and"', 'SURV 3210', 'EGDT 1400, SURV 1220, MATH 1060', 'EGDT 1400, SURV 1220, EGDT 1600'],
  ['an "and" list ending "or department approval"', 'ART 2400', 'ART 1110, ART 1120, ART 1400, ART 1410, ART 1420', 'ART 1110, ART 1120, ART 1400, ART 1410'],
  ['"A or B, C, D" ending "or approval"', 'ART 2440', 'ART 1210, ART 1120, ART 1400', 'ART 1210, ART 1120'],
  ['"(A or B), C" ending "or approval"', 'ART 3670R', 'ART 1020, ART 2680', 'ART 2680'],
  ['"a test score, or (A or B), C"', 'EDEC 2700', 'ENGL 1005, EDEC 2600', 'ENGL 1005'],
  ['"A, B or C or equivalent"', 'SURV 2240', 'EGDT 1400, MATH 1060', 'EGDT 1400'],
  ['a class lost as a bare number', 'SURV 3250', 'SURV 1030, SURV 2100, MATH 1060', 'SURV 1030, MATH 1060'],
  ['"excluding"', 'CMGT 3030', 'IM 2010, EGDT 1600', 'IM 2010, MAT 1020'],
];
for (const [shape, code, enough, short] of SHAPES) test(`read by hand: ${shape} (${code})`, () => {
  const c = parse(code);
  assert.equal(met(c.prereqs, W(enough)), true, 'enough');
  assert.equal(met(c.prereqs, W(short)), false, 'short');
});

// The planner counts classes outside the program as met: a pair it doesn't have must not free the one it has.
for (const [code, inside, missing] of [['INFO 3430', 'INFO 2410, INFO 2420, IM 2600, MKTG 2200G', 'IM 2600, MKTG 2200G'], ['FSCI 3600', 'ZOOL 1090', ''],
  ['MECH 3500', 'MECH 2550, MECH 2555', 'MECH 2550'], ['SURV 3210', 'EGDT 1400, SURV 1220, MATH 1060', 'EGDT 1400, SURV 1220'], ['PSY 3430', 'PSY 2710, ENGL 2010', 'ENGL 2010']])
  test(`a pair outside the program doesn't free ${code}`, () => {
    const e = parse(code).prereqs;
    assert.equal(P.evalReq(e, new Set(W(missing)), (c) => W(inside).includes(c)), false);
    assert.equal(P.evalReq(e, new Set(W(inside)), (c) => W(inside).includes(c)), true);
  });
test('the stored form means the same as the reading, for every set of classes', () => {
  for (const s of READINGS.flatMap((r) => [r.read, ...(r.byMajor || []).map((m) => m.read)])) {
    const e = expr(s), f = stored(s), k = [...new Set(P.codesOf(e))];
    for (let m = 0; m < 2 ** k.length; m++) { const h = k.filter((_, i) => m >> i & 1); assert.equal(met(e, h), met(f, h), s); }
  }
});

// ----- sentences with a major condition: [course, field, program name, exact reading] -----
const exsc = 'ZOOL 2320 & ZOOL 2325 & (MATH 1050 | MATH 1055)';
const MAJORS = [
  ['CS 3060', 'prereqs', 'Computer Science, B.S.', 'CS 2370 & CS 2420 & CS 2810'],
  ['CS 3060', 'prereqs', 'Computer Science - Secure Computing Emphasis, B.S.', 'CS 2370 & CS 2420 & CS 2810'],
  ['CS 3060', 'prereqs', 'Software Engineering, B.S.', 'CS 2370 & CS 2420 & CS 2810'],
  ['CS 3060', 'prereqs', 'Computer Engineering, B.S.', 'CS 2370 & CS 2420 & ECE 2700 & ECE 3730'],
  ['CS 3060', 'prereqs', 'Software Development, B.A.S.', 'CS 2370 & CS 2420'],
  ['CS 3060', 'prereqs', 'Electrical Engineering, B.S.', 'CS 2370 & CS 2420'],
  ['CS 3060', 'prereqs', 'Computer Science, Minor', 'CS 2370 & CS 2420'],
  ['CS 3060', 'prereqs', undefined, 'CS 2370 & CS 2420'],
  ['ART 1410', 'prereqs', 'Art and Design BFA - Graphic Design Emphasis', 'ART 1400'],
  ['ART 1410', 'prereqs', 'Web Design and Development - Interaction and User Experience Design Emphasis, B.S', 'ART 1400 & DGM 1110 & DWDD 1400'],
  ['EXSC 2500', 'prereqs', 'Exercise Science, B.S.', exsc],
  ['EXSC 2500', 'prereqs', 'Outdoor Recreation Management, B.S.', 'ZOOL 1090'],
  ['EXSC 2500', 'precoreqs', 'Exercise Science, B.S.', 'ZOOL 2420 & ZOOL 2425 & EXSC 2700G & (MATH 1050 | MATH 1055)'],
  // a sentence's unlabeled part is everyone's: the PETE and REC parts come on top of it
  ['EXSC 2500', 'precoreqs', 'Exercise Science and Outdoor Recreation - Outdoor Recreation Management Emphasis, B.S.', 'ZOOL 2420 & ZOOL 2425 & EXSC 2700G & (MATH 1050 | MATH 1055) & REC 2200'],
  ['EXSC 2500', 'precoreqs', 'Physical Education Teacher Education, B.S.', 'ZOOL 2420 & ZOOL 2425 & EXSC 2700G & (MATH 1050 | MATH 1055) & PETE 2700'],
  ['EXSC 3500', 'prereqs', 'Biomedical Science, B.S.', exsc],
  ['EXSC 3500', 'prereqs', 'Physical Education Teacher Education, B.S.', `${exsc} & ZOOL 1090 & PETE 2700`],
  ['EXSC 3500', 'prereqs', 'Outdoor Recreation Management, B.S.', `${exsc} & ZOOL 1090 & REC 2200 & (STAT 1040 | STAT 1045 | MATH 1050 | MATH 1055)`],
  ['EXSC 3550', 'prereqs', 'Exercise Science and Outdoor Recreation - Exercise Science Emphasis, B.S.', exsc],
  ['EXSC 3700', 'prereqs', 'Exercise Science, Minor', 'ZOOL 2320 & ZOOL 2325 & EXSC 2700G & (MATH 1050 | MATH 1055)'],
  ['EXSC 3730', 'prereqs', 'Exercise Science, B.S.', exsc],
  ['EXSC 4300', 'prereqs', 'Outdoor Recreation Management, B.S.', 'ZOOL 1090 & REC 2200 & (STAT 1040 | STAT 1045 | MATH 1050 | MATH 1055)'],
  ['CS 4720R', 'prereqs', 'Computational Data Science, B.S.', 'CS 2420'],
  ['CS 4720R', 'prereqs', 'Information Systems, B.S.', ''],
  ['PSY 3200', 'prereqs', 'Psychology, B.S.', '(PSY 1010 | PSY 1100) & (ENGL 2010 | PSY 2020)'],
  ['SW 6950', 'prereqs', 'Master of Social Work, M.S.W.', 'SW 6400'],
  ['SW 6950', 'prereqs', 'Master of Social Work Advanced Standing, M.S.W.', ''],
];
for (const [code, field, name, want] of MAJORS) test(`major condition: ${code} ${field} for ${name}`, () => {
  const c = courseFor(code, name);
  assert.deepEqual(c[field] ?? null, stored(want));
  assert.equal(c.byMajor, undefined);
});

test('a double major needs both majors’ cases; a minor adds none', () => {
  const both = courseFor('CS 3060', 'Computer Science, B.S.', 'Computer Engineering, B.S.').prereqs;
  for (const k of ['CS 2810', 'ECE 2700', 'ECE 3730']) assert.ok(P.codesOf(both).includes(k), k);
  assert.ok(P.codesOf(courseFor('EXSC 3500', 'Exercise Science, B.S.', 'Physical Education Teacher Education, B.S.').prereqs).includes('ZOOL 2320'));
  assert.deepEqual(courseFor('CS 3060', 'Electrical Engineering, B.S.', 'Computer Science, Minor').prereqs, expr('CS 2370 & CS 2420'));
});

test('a course with no major case is returned untouched, and the stored entry is never changed', () => {
  const p = { name: 'X', courses: { A: { prereqs: 'B' } } };
  assert.equal(P.forMajor(p), p);
  const c = parse('CS 3060'), before = JSON.stringify(c);
  P.forMajor({ name: 'Computer Engineering, B.S.', courses: { 'CS 3060': c } });
  assert.equal(JSON.stringify(c), before);
});

test('a changed sentence goes back to the parser’s own reading', () => {
  const c = F.parseCourseXml(xml('NSS 4600', 'Prerequisite(s): POLS 1100 and CJ 1010'), 'NSS 4600');
  assert.deepEqual(c.prereqs, { and: ['POLS 1100', 'CJ 1010'] });
});

// ----- the stored data -----
for (const r of READINGS) test(`the catalog still says what the reading of ${r.course} ${r.field} was made from: ${r.text.slice(0, 40)}`, () => {
  const t = r.field === 'prereqs' ? 'prereqText' : 'precoreqText';
  const hits = [cur[r.course], old[r.course]].filter((c) => c?.[t] === r.text);
  assert.ok(hits.length, `sentence changed: now "${cur[r.course]?.[t]}" / "${old[r.course]?.[t]}". Read it again in scripts/lib/readings.mjs`);
  for (const c of hits) {
    assert.deepEqual(c[r.field] ?? null, stored(r.read));
    assert.deepEqual((c.byMajor || []).filter((m) => m.field === r.field), (r.byMajor || []).map((m) => ({ field: r.field, majors: m.majors, read: stored(m.read) })));
  }
  // nothing invented: every class of the reading is in the sentence (a bare "1610" follows its subject)
  for (const k of [r.read, ...(r.byMajor || []).map((m) => m.read)].flatMap((s) => P.codesOf(expr(s)))) assert.ok(r.text.includes(k.split(' ')[1]), k);
  // nothing lost: every class the sentence names is in some case of the reading (but "excluding MAT 1020")
  const all = [r.read, ...(r.byMajor || []).map((m) => m.read)].join(' ');
  const advice = r.text.replace(/It is also recommended[^.]*$/, '').replace(/\(excluding[^)]*\)/, '');
  // (and "3 credits out of THEA 1840R and THEA 2840R (one of which must be 2840R)": 1840R is never a must)
  for (const [, k] of advice.matchAll(/\b([A-Z]{2,5} \d{4}[A-Z]?)\b/g)) assert.ok(all.includes(k) || (r.course === 'THEA 4840R' && k === 'THEA 1840R'), `${k} lost`);
});

test('every program file carries the readings', () => {
  let n = 0;
  for (const d of ['', '2025-2026/']) for (const f of readdirSync(new URL(`../data/${d}programs`, import.meta.url))) {
    if (!f.endsWith('.json') || f.startsWith('_') || f === 'index.json') continue;
    for (const [code, c] of Object.entries(J(`${d}programs/${f}`).courses || {})) for (const field of ['prereqs', 'precoreqs']) {
      const r = c && readingFor(code, field, c);
      if (!r) continue;
      n++;
      assert.deepEqual(c[field] ?? null, stored(r.read), `${d}${f} ${code}`);
      assert.equal((c.byMajor || []).filter((m) => m.field === field).length, (r.byMajor || []).length, `${d}${f} ${code}`);
    }
  }
  assert.ok(n > 100, `${n}`);
});

test('every sentence with a major condition is read by hand or left on purpose', () => {
  const COND = /\bif (?:an? )?[^.;]*\bmajors?\b|\bfor (?!(?:[\w ]+ )?majors only)[^.;]*\bmajors?\b(?! only)|\bmajors?\s*:|\bAll:|\bmajor [A-Z]{2,5} \d{4}|\bnon-\w+ majors/i;
  const out = [];
  for (const [y, all] of [['cur', cur], ['old', old]]) for (const [k, c] of Object.entries(all)) for (const [t, f] of [['prereqText', 'prereqs'], ['precoreqText', 'precoreqs']]) {
    if (c?.[t] && COND.test(c[t]) && !readingFor(k, f, c) && !LEFT[k]) out.push(`${y} ${k} ${f}: ${c[t]}`);
  }
  assert.deepEqual(out, []);
});

// ----- the names the cases are made for exist -----
test('each major case reaches at least one real program, except the retired Community Health major', () => {
  const names = [...new Set(J('programs/index.json').programs.map((p) => p.name))];
  const none = [...new Set(READINGS.flatMap((r) => (r.byMajor || []).flatMap((m) => m.majors)))].filter((m) => !names.some((n) => n.startsWith(m)));
  assert.deepEqual(none, ['Community Health']);
});

// A part before the first "X Majors:" label names no major: every case holds it (EXSC 3500 once gave it to EXSC only).
test('an unlabeled first part is in every case of a labeled sentence', () => {
  let n = 0;
  for (const r of READINGS) {
    if (!r.byMajor || !/majors?\s*:/i.test(r.text)) continue;
    const before = r.text.split(/(?:\b(?:For )?[A-Z]{2,4}(?: and [A-Z]{2,4})? majors?\s*:)/i)[0];
    for (const [, code] of before.matchAll(/\b([A-Z]{2,5} \d{4}[A-Z]?)\b/g)) for (const s of [r.read, ...r.byMajor.map((m) => m.read)]) { n++; assert.ok(s.includes(code), `${r.course} ${r.field}: ${code} not in "${s}"`); }
  }
  assert.ok(n > 10, `${n}`);
});

// ----- whole programs -----
const load = (id, dir = '') => {
  const p = J(`${dir}programs/${id}.json`);
  const c = combinePrograms([{ id, program: dir ? programWithCurrentPrereqs(p, cur) : p }]);
  const x = dir ? forCatalogYear(c, { current: cur, currentPC, yearPC }).extraCourses : currentPC;
  return P.buildModel(c, { extraCourses: x, gened: J(`${dir}gened.json`), seasons: J('seasons.json') });
};
const needed = (m) => m.units.filter((u) => u.outside).map((u) => u.code);
const planned = (m) => P.makePlan(m, new Set(), { start: { season: 'Spring', year: 2027 }, maxCredits: 16, summers: false, grades: {} }).semesters;
for (const dir of ['', '2025-2026/']) test(`computer engineering ${dir}: no CS 2810 for CS 3060, its own ECE classes stay before it`, () => {
  const m = load('computer-engineering-bs', dir);
  assert.ok(!needed(m).includes('CS 2810'));
  const at = (c) => planned(m).findIndex((s) => s.items.some((i) => i.codes?.includes(c)));
  for (const c of ['CS 2370', 'CS 2420', 'ECE 2700', 'ECE 3730']) assert.ok(at(c) >= 0 && at(c) < at('CS 3060'), c);
});
test('computer science: no ECE classes for CS 3060, CS 2810 stays before it', () => {
  const m = load('computer-science-bs');
  assert.ok(!needed(m).some((c) => c.startsWith('ECE')));
  const at = (c) => planned(m).findIndex((s) => s.items.some((i) => i.codes?.includes(c)));
  for (const c of ['CS 2370', 'CS 2420', 'CS 2810']) assert.ok(at(c) >= 0 && at(c) < at('CS 3060'), c);
});
test('exercise science: no PETE or REC classes', () => {
  const m = load('exercise-science-bs');
  assert.deepEqual(needed(m).filter((c) => /^(PETE|REC|ZOOL 1090)/.test(c)), []);
});

test('"needed first" catalog: the classes of every major case are kept', () => {
  const p = { courses: { 'CS 3060': parse('CS 3060') } };
  for (const c of ['CS 2810', 'ECE 2700', 'ECE 3730']) assert.ok(outsideCodes(p).has(c), c);
  assert.equal(slice({ 'CS 3060': parse('CS 3060') }, ['CS 3060'])['CS 3060'].byMajor.length, 2);
});
