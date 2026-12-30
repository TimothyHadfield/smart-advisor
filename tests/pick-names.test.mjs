// What a vague requirement row says (js/picknames.js). Tim, 2026-12-29 ("do whatever you recommend"): the Business
// Management AS plan listed "Discipline Core" six times; a row says what to take when the data knows it.
//   node --test tests/pick-names.test.mjs
//   OLD_NAMES=1 node --test tests/pick-names.test.mjs   (the names the site had until 2026-12-29: must fail)
//   ROW_REPORT=1 ...   prints how many rows are vague, before and now
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadAll } from './lib/order.mjs';
import { pickName, listName, isVague, onlyChoice, rowOptions, fitsReq } from '../js/picknames.js';
import { reqName } from '../js/shortnames.js';
import { shortName } from '../js/groups.js';
import { buildPicks } from '../scripts/build-short-titles.mjs';

const app = await loadAll();
const DATA = JSON.parse(readFileSync(new URL('../data/short-titles.json', import.meta.url), 'utf8'));
const SLACK = +(process.env.SAMPLE_SLACK || 0); // (the monthly refresh may bring a new list; it still gets "1 of N classes")

// every list and box row of a program's default plan, named the way js/app.js names it
function rowsOf(f) {
  const m = f.model(), plan = app.plan(m), units = new Map(m.units.map((u) => [u.id, u])), out = [];
  for (const s of plan.semesters) for (const it of s.items) {
    if ((it.kind !== 'choice' && it.kind !== 'placeholder') || it.upper) continue;
    const u = units.get(it.unitId), src = m.program.requirements?.[u.order]?.src || '';
    const base = reqName(DATA, it.label, shortName(u, src)), track = plan.tracks?.find((x) => x.groupId === u.id)?.track ?? null;
    const name = process.env.OLD_NAMES ? base : pickName(u, { label: it.label, base, src, prog: u.prog || f.id, itemId: it.id, track, courses: m.program.courses, data: DATA, item: it });
    out.push({ key: f.key, base, name, label: it.label, options: rowOptions(u, it.id, track, m.program.courses, it), openFor: it.openFor });
  }
  return out;
}
const ROWS = app.programs.flatMap(rowsOf);
if (process.env.ROW_REPORT) {
  const cur = ROWS.filter((r) => r.key.startsWith('current/')), n = (l, k) => l.filter((r) => isVague(r[k]) && !/^1 of /.test(r[k])).length, of = (l) => l.filter((r) => /^1 of /.test(r.name)).length;
  for (const [w, l] of [['both years', ROWS], ['current', cur]]) console.log(`${w}: ${l.length} rows, vague ${n(l, 'base')} -> ${n(l, 'name')}, "1 of N classes" ${of(l)}, hand names among the vague ${l.filter((r) => isVague(r.name) && DATA.picks[`${r.key.split('/')[1]}|${r.label}`]).length}`);
  const c = {}; for (const r of ROWS) if (isVague(r.name)) c[r.name] = (c[r.name] || 0) + 1;
  console.log(c);
}
const names = (key) => ROWS.filter((r) => r.key === key).map((r) => r.name);

test('Business Management AS: no "Discipline Core" row; what its lists hold instead', () => {
  const l = ROWS.filter((r) => r.key === 'current/business-management-as');
  assert.ok(l.filter((r) => r.base === 'Discipline Core').length >= 5, 'the catalog heading was the name');
  assert.ok(!l.some((r) => r.name === 'Discipline Core'), names('current/business-management-as').join(', '));
  assert.ok(l.some((r) => /Business|ACC|MGMT|ECON|IM/.test(r.name)));
});

test('every program, both years: no row says only the catalog\'s section name', () => {
  assert.ok(ROWS.length > 7000, `${ROWS.length} rows`);
  const vague = new Set(ROWS.filter((r) => isVague(r.name) && !/^1 of \d/.test(r.name) && !DATA.picks[`${r.key.split('/')[1]}|${r.label}`]).map((r) => `${r.key}: ${r.name} (${r.label.slice(0, 80)})`));
  assert.ok(vague.size <= SLACK, `name them in scripts/short-titles-hand.json (picks), then node scripts/build-short-titles.mjs:\n${[...vague].join('\n')}`);
});

test('every row name fits its box and its one plan line, none ends in an ellipsis', () => {
  assert.deepEqual([...new Set(ROWS.filter((r) => !fitsReq(r.name) || /…|\.\.\.$/.test(r.name)).map((r) => `${r.key}: ${r.name}`))], []);
});

test('a name never promises more than the list: the classes it names are in it, "1 of N" counts them', () => {
  const bad = [];
  for (const r of ROWS) {
    if (r.name === r.base || !r.options) continue;
    const codes = new Set(r.options.flatMap((o) => [...o.codes, ...(o.alts || [])]));
    const named = r.name.match(/\b[A-Z]{2,5} \d{4}(?!-level)[A-Z]{0,2}/g) || [];
    if (named.some((c) => !codes.has(c))) bad.push(`${r.key}: ${r.name}`);
    const n = +(/^1 of (\d+)/.exec(r.name)?.[1] || 0);
    if (n > r.options.length) bad.push(`${r.key}: ${r.name}, ${r.options.length} options`);
  }
  assert.deepEqual(bad, []);
});

const o = (...codes) => ({ id: codes.join('+'), codes, alts: [], label: codes.join(' + ') });
test('the rules: one class, two or three, one subject, a field, a mixed list', () => {
  assert.equal(listName([o('ASL 3510')]), 'ASL 3510');
  assert.equal(listName([o('HUM 1010G'), o('HUM 1010H')]), 'HUM 1010G', 'its Honors version is the same class');
  assert.equal(listName([o('MATH 1050'), o('MATH 1090')]), 'MATH 1050 or 1090');
  assert.equal(listName([o('ACC 2110'), o('IM 2010')]), 'ACC 2110 or IM 2010');
  assert.equal(listName([o('STAT 2040'), o('STAT 2050'), o('STAT 3040'), o('STAT 1040')]), 'STAT class');
  assert.equal(listName(['3010', '3020', '3030', '4010'].map((n) => o(`ENGL ${n}`))), 'Upper-div ENGL');
  assert.equal(listName([o('ACC 2110'), o('ECON 2010'), o('MGMT 2240'), o('MKTG 2200')]), 'Business class');
  assert.equal(listName([o('ANTH 1010'), o('MATH 1010'), o('DANC 1010'), o('AUT 1000')]), '1 of 4 classes');
  assert.equal(listName(['HIST 1700', 'HIST 1740', 'POLS 1000', 'POLS 1100'].map((c) => o(c))), 'American Institutions');
});

test('a list whose classes are fewer credits than it asks for is not the whole choice: no row is named after them', () => {
  const said = (key, base) => [...new Set(ROWS.filter((r) => r.key === key && r.base === base).map((r) => r.name))];
  assert.deepEqual(said('current/software-engineering-bs', 'CS Elective'), ['CS Elective'], '15 credits, not CS 2550 five times');
  assert.deepEqual(said('current/exercise-science-as', 'Free elective'), ['Free elective'], '12 credits of any class, not Chemistry four times');
  assert.deepEqual(said('current/languages-minor', 'Elective'), ['Language elective']);
  assert.deepEqual(said('current/entertainment-design-bfa', 'Capstone'), ['ART 4990R'], 'a class taken twice (R) does fill 6 credits');
});

test('one class left to take: the row is that class', () => {
  const list = [o('ACC 2110'), o('IM 2010')], u = { kind: 'choice', label: 'Complete one of the following:', options: list };
  assert.equal(onlyChoice(list, new Set(['ACC 2110'])).codes[0], 'IM 2010');
  assert.equal(onlyChoice(list, new Set()), null);
  assert.equal(pickName(u, { base: 'Discipline Core', done: new Set(['ACC 2110']) }), 'IM 2010');
  assert.equal(pickName(u, { base: 'Math elective' }), 'Math elective', 'a name that says something stays');
});

test('data/short-titles.json has the hand names, and they fit', () => {
  const { picks, bad } = buildPicks();
  assert.deepEqual(bad, []);
  assert.deepEqual(DATA.picks, picks, 'rerun node scripts/build-short-titles.mjs');
});
