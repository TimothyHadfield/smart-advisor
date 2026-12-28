// Builds data/minors.json and data/2025-2026/minors.json: every minor's requirements as the planner's own units
// (js/planner.js buildModel, the way the site builds a program), for "Close to a minor" (js/minors.js). Nothing is
// fetched. Run after any program data refresh:  node scripts/build-minors.mjs
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildModel } from '../js/planner.js';
import { forCatalogYear } from '../js/curprereqs.js';
import { programGroup } from '../js/programs.js';

const DATA = fileURLToPath(new URL('../data/', import.meta.url));
const read = (f) => JSON.parse(readFileSync(DATA + f, 'utf8'));
const pick = (x, keys) => Object.fromEntries(keys.filter((k) => x[k] !== undefined && x[k] !== null && !(Array.isArray(x[k]) && !x[k].length && k !== 'codes' && k !== 'alts' && k !== 'options')).map((k) => [k, x[k]]));
const slim = (u) => {
  const o = pick(u, ['id', 'kind', 'code', 'codes', 'label', 'title', 'credits', 'pick', 'outside', 'neededFor', 'neededCodes', 'placement', 'minGrade', 'repeat']);
  if (o.repeat === 1) delete o.repeat;
  if (u.kind === 'choice') o.options = u.options.map((x) => pick(x, ['id', 'codes', 'alts', 'label', 'title', 'credits', 'minGrade']));
  return o;
};
export function buildMinors(dir) {
  const ids = new Set(read('programs/index.json').programs.filter((p) => programGroup(p) === 'minor' && !(/grad/i.test(p.level || '') && !/under/i.test(p.level || ''))).map((p) => p.id));
  const current = read('courses.json'), currentPC = read('prereq-courses.json');
  const gened = read(`${dir}gened.json`);
  const minors = [];
  let fetched = '';
  for (const f of readdirSync(`${DATA}${dir}programs`).sort()) {
    const id = f.replace('.json', '');
    if (!ids.has(id)) continue;
    const raw = read(`${dir}programs/${f}`);
    const { program, extraCourses } = dir ? forCatalogYear(raw, { current, currentPC, yearPC: read(`${dir}prereq-courses.json`) }) : { program: raw, extraCourses: currentPC };
    const model = buildModel(program, { extraCourses, gened });
    minors.push({ id, name: raw.name, url: raw.url, catalogYear: raw.catalogYear, fetched: raw.fetched, units: model.units.map(slim) });
    if ((raw.fetched || '') > fetched) fetched = raw.fetched;
  }
  return { source: 'https://catalog.uvu.edu/programs/', fetched, minors };
}
export const text = (d) => `{"source":${JSON.stringify(d.source)},"fetched":${JSON.stringify(d.fetched)},"minors":[\n${d.minors.map((m) => JSON.stringify(m)).join(',\n')}\n]}\n`;
if (process.argv[1] === fileURLToPath(import.meta.url)) for (const dir of ['', '2025-2026/']) {
  const d = buildMinors(dir);
  writeFileSync(`${DATA}${dir}minors.json`, text(d));
  console.log(`${dir}minors.json: ${d.minors.length} minors, ${Math.round(text(d).length / 1024)} KB`);
}
