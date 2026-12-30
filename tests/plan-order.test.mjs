// Classes at the place in the degree that UVU's own map gives them (a re-test of 2026-12-30 found these wrong):
// real programs, both starts.
//   node --test tests/plan-order.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadAll, STARTS } from './lib/order.mjs';
import { genEdList } from '../js/gened.js';
import { programCredits } from '../js/planner.js';

const app = await loadAll();
const gened = JSON.parse(readFileSync(new URL('../data/gened.json', import.meta.url), 'utf8'));
const all = app.programs.filter((f) => f.key.startsWith('current/')).map((f) => {
  const m = f.model();
  return { id: f.key.slice(8), m, plans: STARTS.map((start) => ({ start: start.season, ...app.plan(m, { start }) })) };
});
const get = (id) => all.find((x) => x.id === id);
const semsOf = (p, code) => p.semesters.flatMap((s, i) => s.items.filter((x) => (x.kind === 'course' || x.kind === 'option') && x.code === code).map(() => i));

test('Anthropology B.A.: no upper-division class in the first semester (UVU\'s plain "Elective" is a free elective)', () => {
  for (const p of get('anthropology-ba').plans) assert.deepEqual(p.semesters[0].items.map((x) => x.label).filter((l) => /3000/.test(l)), [], p.start);
});

test('one language is one class a semester, in every program', () => {
  const bad = [];
  for (const { id, plans } of all) for (const p of plans) for (const s of p.semesters) {
    const n = {};
    for (const x of s.items) if (x.kind === 'placeholder' && /^(?:foreign )?language(?: requirement.*)?$|one foreign language|same foreign language/i.test(String(x.unit?.label || x.label).trim())) n[x.unitId || x.unit.id] = (n[x.unitId || x.unit.id] || 0) + 1;
    if (Object.values(n).some((k) => k > 1)) bad.push(`${id} ${p.start} ${s.term}`);
  }
  assert.deepEqual(bad, []);
});

test('the Humanities row that Foreign Language 2020 fills comes after the language classes before it', () => {
  const bad = [];
  let n = 0;
  for (const { id, m, plans } of all) for (const p of plans) {
    const text = (x) => { const u = m.units.find((v) => v.id === x.unitId); return `${u?.label || x.label} ${u?.title || ''}`.trim(); };
    const at = (re) => p.semesters.flatMap((s, i) => s.items.filter((x) => x.kind === 'placeholder' && re.test(text(x))).map(() => i));
    const run = at(/^(?:foreign )?language\b|one foreign language/i), hum = at(/^humanities.*language\b.*2020/i);
    if (!run.length || !hum.length) continue;
    n++;
    if (Math.max(...run) >= hum[0]) bad.push(`${id} ${p.start}`);
  }
  assert.ok(n >= 10, `${n} plans`);
  assert.deepEqual(bad, []);
});

test('Ballet B.F.A.: Ballet I is finished before Ballet II starts, and the senior technique classes aren\'t in the first years', () => {
  const { plans } = get('dance-ballet-emphasis-bfa');
  for (const p of plans) {
    assert.ok(Math.max(...semsOf(p, 'DANC 1270R')) < Math.min(...semsOf(p, 'DANC 2270R')), p.start);
    const early = p.semesters.slice(0, 4).flatMap((s) => s.items).filter((x) => /^DANC 42[137]0R/.test(x.code || x.label));
    assert.deepEqual(early.map((x) => x.label), [], p.start);
  }
  assert.equal(plans.find((p) => p.start === 'Fall').semesters.length, 8);
});

test('Culinary Arts A.A.S.: the internship comes after Apply and in the last two semesters', () => {
  for (const p of get('culinary-arts-aas').plans) {
    const [at] = semsOf(p, 'CA 2820R');
    assert.ok(at >= p.admission.at && at >= p.semesters.length - 2, `${p.start}: ${at} of ${p.semesters.length}, apply ${p.admission.at}`);
    assert.equal(p.semesters[at].items.find((x) => x.code === 'CA 2820R').credits, 6);
  }
});

test('internships and capstones aren\'t two semesters ahead of UVU\'s map', () => {
  const early = [];
  for (const { id, m, plans } of all) {
    if (programCredits(m) < 60) continue; // (UVU spreads a minor's or certificate's map over a whole degree)
    const map = new Map();
    (m.program.gradPlan || []).forEach((t, i) => t.items.forEach((x) => { if (x.code && !map.has(x.code)) map.set(x.code, i); }));
    for (const p of plans) for (const [i, s] of p.semesters.entries()) for (const x of s.items) {
      const title = m.program.courses[x.code]?.title || '';
      if (x.kind === 'course' && !x.after && /\b(?:internship|capstone|practicum)\b/i.test(title) && map.get(x.code) - i >= 2) early.push(`${id} ${p.start}: ${x.code} semester ${i + 1}, UVU ${map.get(x.code) + 1}`);
    }
  }
  assert.ok(early.length <= 6, `${early.length}:\n${early.join('\n')}`);
});

test('a Humanities row that UVU fills with Foreign Language 2020 lists only those classes, in every program that has one', () => {
  let n = 0;
  for (const { id, m } of all) for (const u of m.units) {
    if (u.kind !== 'placeholder' || !/humanities/i.test(u.label) || !/language/i.test(`${u.label} ${u.title}`)) continue;
    const hum = genEdList(u, gened)?.groups.find((g) => g.key === 'hum');
    if (!hum) continue;
    const said = `${u.label} ${u.title}`, langs = hum.courses.filter((c) => /^(ASL|CHIN|FREN|GER|GRK|JPNS|LATN|PORT|RUS|SPAN) /.test(c.code));
    if (/non-language/i.test(said)) assert.equal(langs.length, 0, id);
    else if (/2020/.test(said)) { n++; assert.ok(langs.length >= 8 && hum.courses.every((c) => /2020G?$/.test(c.code)), `${id}: ${hum.courses.length} classes`); }
  }
  assert.ok(n >= 20, `${n} programs`);
  const u = get('anthropology-ba').m.units.find((x) => /^Humanities/.test(x.label));
  assert.ok(genEdList(u, gened).groups[0].courses.length < 15);
});
