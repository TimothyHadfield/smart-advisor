// An unpicked option in a minor's choice list does not fill an "A or B" prerequisite of the main program's
// class: six certificate + minor pairs lost POLS 1100 that way (real data, both catalog years).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildModel, makePlan } from '../js/planner.js';
import { combinePrograms } from '../js/programs.js';
import { programWithCurrentPrereqs, forCatalogYear } from '../js/curprereqs.js';

const J = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const cur = J('courses.json'), pc = J('prereq-courses.json'), seasons = J('seasons.json');
function planOf(dir, ids) {
  const c = combinePrograms(ids.map((id) => { const p = J(`${dir}programs/${id}.json`); return { id, name: p.name, program: dir ? programWithCurrentPrereqs(p, cur) : p }; }));
  const extraCourses = dir ? forCatalogYear(c, { current: cur, currentPC: pc, yearPC: J(`${dir}prereq-courses.json`) }).extraCourses : pc;
  const p = makePlan(buildModel(c, { extraCourses, gened: J(`${dir}gened.json`), seasons }), new Set(), { maxCredits: 16, start: { season: 'Spring', year: 2027 }, grades: {} });
  return (code) => p.semesters.findIndex((s) => s.items.some((i) => (i.codes || []).includes(code)));
}
for (const [dir, cert] of [['', 'national-security-studies-undergraduate-certificate'], ['2025-2026/', 'national-security-studies-certificate-proficiency']]) {
  for (const minor of ['history-minor', 'homeland-security-minor', 'political-science-minor']) {
    test(`${dir}${cert} + ${minor}: POLS 1100 stays, before NSS 3010R and NSS 4600`, () => {
      const at = planOf(dir, [cert, minor]);
      assert.ok(at('POLS 1100') >= 0, 'POLS 1100 is planned');
      for (const c of ['NSS 3010R', 'NSS 4600']) assert.ok(at('POLS 1100') < at(c), `before ${c}`);
    });
  }
}
test('a class the minor REQUIRES still fills it, and so does an option of the program itself', () => {
  const req = (code, x = {}) => ({ type: 'course', code, credits: 3, area: 'A', ...x });
  const P = (name, requirements) => ({ name, requirements, courses: Object.fromEntries(['MM 2000', 'QQ 1000', 'RR 1000'].map((c) => [c, { title: c, credits: 3, prereqs: c === 'MM 2000' ? { or: ['QQ 1000', 'RR 1000'] } : null }])), plan: [] });
  const list = { type: 'choice', label: 'Choose 1', pick: { count: 1 }, credits: 3, area: 'A', options: [{ codes: ['RR 1000'], credits: 3 }, { codes: ['ZZ 1000'], credits: 3 }] };
  const added = (major, minor, name = 'X Minor') => buildModel(combinePrograms([{ id: 'a', program: P('Major BS', major) }, { id: 'b', program: P(name, minor) }]), {}).units.filter((u) => u.outside).map((u) => u.code);
  assert.deepEqual(added([req('MM 2000')], [list]), ['QQ 1000'], 'unpicked option of the minor');
  assert.deepEqual(added([req('MM 2000')], [req('RR 1000')]), [], 'required by the minor');
  assert.deepEqual(added([req('MM 2000'), list], []), [], 'option of the program itself');
  assert.deepEqual(added([req('MM 2000')], [list], 'Other BS'), [], 'a double major is unchanged');
});
