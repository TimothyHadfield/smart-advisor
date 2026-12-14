// data/class-info.json: one very short summary per class, shown in a flowchart box's side panel.
// Tim: "improve the design of the side boxes in the flowchart so that only important information is shown and
// maybe a very short class summary and difficulty level of the class would be nice to have."
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { condense, sentences, isBoiler, MAX } from '../scripts/lib/summary.mjs';
import { descFromXml, descFromBanner, build } from '../scripts/build-class-info.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const read = (p) => JSON.parse(readFileSync(ROOT + p, 'utf8'));
const info = read('data/class-info.json');
const hand = read('scripts/class-info-hand.json');
const courses = read('data/courses.json');

// every problem one summary has ([] = fine)
const BOILER_START = /^(?:students? (?:will|should)|covers|may be|this (?:course|class)|designed for|for students|intended for|prerequisite|corequisite|canvas|lab access|course fee|successful completers|upon completion|includes|introduces|studies|explores|examines|teaches|provides|emphasizes|focuses|presents|discusses)\b/i;
function problems(s) {
  const out = [];
  if (typeof s !== 'string' || !s.trim()) return ['empty'];
  if (s.length > MAX) out.push('too long');
  if (s.length < 15) out.push('too short');
  if (!/[^.\s]\.$/.test(s)) out.push('no period');
  if (/…|\.\.\./.test(s)) out.push('cut off');
  if (BOILER_START.test(s)) out.push('boilerplate');
  if (/\bfees?\b.*\bappl|repeated for|credit\/no credit|canvas course mat/i.test(s)) out.push('fees or grading');
  if (!/^["'(]?[A-Z0-9]/.test(s)) out.push('no capital');
  if (/(?:^|\s)(?:a|an|the|and|or|of|to|with|for|by|from|such as|including|that|which)\.$/i.test(s)) out.push('ends mid-phrase');
  if (/&\w+;|<|\s\s|�|â€/.test(s)) out.push('markup');
  if ((s.match(/\(/g) || []).length !== (s.match(/\)/g) || []).length) out.push('bracket');
  return out;
}
const bad = (map) => Object.entries(map).flatMap(([c, s]) => problems(s).map((p) => `${c}: ${p}: ${s}`));
const programClasses = () => {
  const out = new Set();
  for (const f of readdirSync(ROOT + 'data/programs')) {
    if (f.startsWith('_') || f === 'index.json') continue;
    const p = read(`data/programs/${f}`);
    for (const c of JSON.stringify([p.requirements, p.gradPlan]).match(/\b[A-Z]{2,5} \d{4}[A-Z]?\b/g) || []) if (courses[c]) out.add(c);
  }
  return out;
};
const coverage = (map, set) => [...set].filter((c) => map[c]).length / set.size;

test('each check catches a broken summary', () => {
  const fine = 'Circuit laws, AC and DC analysis, and op-amps.';
  assert.deepEqual(problems(fine), []);
  for (const [s, want] of [
    ['x'.repeat(MAX) + '.', 'too long'], ['Math.', 'too short'], ['Circuit laws and op-amps', 'no period'], ['Circuit laws, AC and DC analysis...', 'cut off'],
    ['Circuit laws, AC and DC analysis….', 'cut off'], ['Students will learn circuit laws.', 'boilerplate'], ['Covers circuit laws and op-amps.', 'boilerplate'],
    ['May be repeated for credit.', 'boilerplate'], ['Circuit laws. Lab fee of $12 applies.', 'fees or grading'], ['circuit laws and op-amps.', 'no capital'],
    ['Circuit laws, AC analysis, and.', 'ends mid-phrase'], ['Circuit laws &amp; op-amps.', 'markup'], ['Circuit laws (AC and DC.', 'bracket'], ['', 'empty'],
  ]) assert.ok(problems(s).includes(want), `${want}: ${s}`);
  assert.equal(coverage({ A: 'x' }, new Set(['A', 'B'])), 0.5);
});

test('every summary is short, finished and free of boilerplate', () => {
  assert.deepEqual(bad(info.courses), []);
  assert.deepEqual(bad(hand), []);
});

test('the file: a source, a date, only real classes, small enough for a phone', () => {
  assert.match(info.source, /^https:\/\/(?:catalog|userve)\.uvu\.edu\//);
  assert.match(info.fetched, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(Object.keys(info.courses).filter((c) => !(c in courses)), []);
  assert.ok(statSync(ROOT + 'data/class-info.json').size < 350 * 1024);
});

test('hand-written summaries are for real classes and win over the rules', () => {
  assert.deepEqual(Object.keys(hand).filter((c) => !(c in courses)), []);
  assert.deepEqual(Object.keys(hand).filter((c) => info.courses[c] !== hand[c]), []);
  const desc = { 'ECE 2250': { desc: 'Studies circuit laws, resistors, capacitors, and inductors.' } };
  assert.equal(build(['ECE 2250'], desc, {}, courses).info['ECE 2250'], 'Circuit laws, resistors, capacitors, and inductors.');
  assert.equal(build(['ECE 2250'], desc, { 'ECE 2250': 'By hand.' }, courses).info['ECE 2250'], 'By hand.');
  assert.deepEqual(build(['ECE 2250'], {}, {}, courses).left, ['ECE 2250']);
});

test('at least 90% of the classes in programs have a summary', () => {
  const set = programClasses();
  assert.ok(set.size > 2500, `${set.size} program classes`);
  const c = coverage(info.courses, set);
  assert.ok(c >= 0.9, `${(c * 100).toFixed(1)}%`);
});

// ---------- the condenser, on real catalog wording ----------
test('condenser: drops the lead verb, who it is for, fees and repeats', () => {
  assert.equal(condense('Studies the federal taxation of individuals, corporations, and partnerships/LLCs. Covers the accounting theory and practices of federal income taxation based on a study of the laws, regulations, and income tax decisions. Lab access fee of $13 for computers applies.', 'Fundamentals of Taxation'),
    'Federal taxation of individuals, corporations, and partnerships/LLCs.');
  assert.equal(condense('For students with special interests in Anthropology. May be repeated for a maximum of 6 credits toward graduation. Lab access fee of $45 for computers applies.', 'X'), '');
  assert.equal(condense('', 'X'), '');
  for (const s of ['Canvas Course Mats $12 applies.', 'Students will write a paper.', 'Successful completers should be able to weld.', 'May be graded credit/no credit.', 'Prerequisite(s): ECE 1000.']) assert.ok(isBoiler(s), s);
});
test('condenser: never longer than the limit, never cut mid-phrase, only words the catalog used', () => {
  const desc = 'Examines the geologic processes operating at the Earth\'s surface to understand the origin of our planet\'s varied landscapes. Explores how landforms respond to climate change, tectonic forcing, and changes in land use.';
  const s = condense(desc, 'Geomorphology');
  assert.deepEqual(problems(s), []);
  for (const w of s.toLowerCase().match(/[a-z']+/g)) assert.ok(desc.toLowerCase().includes(w), w);
  assert.deepEqual(sentences('Uses U.S. data, e.g. the census. Maps it.'), ['Uses U.S. data, e.g. the census.', 'Maps it.']);
});
test('catalog markup -> description, without the requisite lines', () => {
  const block = '<div class="courseblock"><span class="text detail-code"><strong>ECE 2250.</strong></span><span class="text detail-title"><strong>Circuit Theory.</strong></span><div class="courseblockextra noindent">Prerequisite(s): <a>MATH&#160;1220</a><br/>Corequisite(s): <a>ECE 2255</a><br/>\nStudies circuits.<br/>\nMay be delivered hybrid.</div></div>';
  assert.equal(descFromXml(`<courseinfo><course code="ECE 2250"><![CDATA[${block}]]></course></courseinfo>`), 'Studies circuits. May be delivered hybrid.');
  // Banner answers the same lines with the tags escaped
  assert.equal(descFromBanner('\n<section aria-labelledby="courseDescription">\n    Prerequisite(s): MATH 1060 or higher&lt;br&gt;\nIntroduces circuit design\nand modeling.&lt;br&gt;\nLab access fee of $45 applies.\n</section>'), 'Introduces circuit design and modeling. Lab access fee of $45 applies.');
  assert.equal(descFromBanner('<section aria-labelledby="courseDescription">No course description is available.</section>'), '');
});
