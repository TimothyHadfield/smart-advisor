#!/usr/bin/env node
// The unattended refresh of the current catalog year's programs and classes (.github/workflows/refresh-programs.yml).
//   node scripts/refresh-programs.mjs [--note <file>]        (NEW_NAMES=<file>: where the names without a short one go)
// 1. reads catalog.uvu.edu/robots.txt and stops if a page it needs is closed to robots
// 2. reads the program list, every program page and each subject's class page: one request a second
//    (scripts/fetch-all.mjs --subject-pages). Never the course API and never the archived years: robots.txt
//    closes both to robots, so the older catalog year stays as it was fetched by hand.
// 3. rebuilds the files made from them (prerequisite classes, short names, minors) and runs the two data checks
// 4. compares before and after (scripts/lib/refresh-guard.mjs)
// Prints one line `result=same | changed | refused` (also to $GITHUB_OUTPUT) and writes the note (what changed, or
// why nothing may be changed, plus the semester-dates reminder) to --note and $GITHUB_STEP_SUMMARY.
// A new class or requirement without a short name is shown in full and named in the note (`names=yes`).
// It only writes under data/. The workflow decides what happens next: `refused` or a failed test puts data/ back.
import { readFileSync, readdirSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { robotsAllows, verdict, datesNote, programSize } from './lib/refresh-guard.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG = 'https://catalog.uvu.edu';
const UA = process.env.FETCH_UA || 'Mozilla/5.0 (compatible; catalog-reader)';
const DERIVED = ['data/courses.json', 'data/prereq-courses.json', 'data/short-titles.json', 'data/minors.json', 'data/2025-2026/prereq-courses.json', 'data/2025-2026/minors.json'];
const NOT_PROGRAMS = new Set(['index.json', '_report.json', '_by-college.json', '_year.json']);
const NEW_NAMES = process.env.NEW_NAMES || join(tmpdir(), 'new-names.json');
const hash = (f) => (existsSync(join(ROOT, f)) ? createHash('sha1').update(readFileSync(join(ROOT, f))).digest('hex') : '');
const J = (f) => JSON.parse(readFileSync(join(ROOT, f), 'utf8'));

function snapshot() {
  const yr = J('data/programs/_year.json');
  const store = J('data/courses.json');
  const hashes = {}, sizes = {};
  for (const f of readdirSync(join(ROOT, 'data/programs'))) if (f.endsWith('.json') && !NOT_PROGRAMS.has(f) && f !== 'ee-bs.json') {
    hashes[f.slice(0, -5)] = hash(`data/programs/${f}`);
    sizes[f.slice(0, -5)] = programSize(J(`data/programs/${f}`));
  }
  return {
    year: yr.catalogYear,
    programs: Object.fromEntries(yr.programs.map((p) => [p.id, p.status])),
    hashes,
    sizes,
    courses: Object.fromEntries(Object.entries(store).map(([k, v]) => [k, !!v])),
    derived: Object.fromEntries(DERIVED.map((f) => [f, hash(f)])),
    sentences: Object.values(store).filter((c) => c && (c.prereqText || c.coreqText || c.precoreqText)).length,
  };
}
const run = (args) => spawnSync(process.execPath, args, { cwd: ROOT, stdio: ['ignore', 'inherit', 'inherit'] }).status === 0;

function finish(result, lines, names = []) {
  const today = new Date().toISOString().slice(0, 10);
  const remind = datesNote(J('data/uvu-dates.json'), today);
  const head = { same: 'Program refresh: nothing changed in UVU\'s catalog.', changed: 'Program refresh: UVU\'s catalog changed and the checks passed.', refused: 'Program refresh: nothing was changed on the site.' }[result];
  const say = names.length ? [`New names without a short one, shown in full for now (${names.length}); give them one in scripts/short-titles-hand.json: ${names.slice(0, 40).join('; ')}${names.length > 40 ? '; …' : ''}`] : [];
  const note = [`### ${head}`, '', ...[...lines, ...say].map((l) => `- ${l}`), ...(remind ? ['', `Reminder: ${remind}`] : []), ''].join('\n');
  const i = process.argv.indexOf('--note');
  if (i > 0) writeFileSync(process.argv[i + 1], note);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, note + '\n');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `result=${result}\nremind=${remind ? 'yes' : 'no'}\nnames=${names.length ? 'yes' : 'no'}\n`);
  console.log(note);
  console.log(`result=${result}`);
}

const before = snapshot();

// 1. robots.txt, every run
let robots;
try {
  const res = await fetch(`${CATALOG}/robots.txt`, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  robots = await res.text();
} catch (e) { finish('refused', [`Could not read ${CATALOG}/robots.txt (${e.message}), so nothing was read.`]); process.exit(0); }
const paths = ['/', '/programs/', '/courses/math/', ...J('data/programs/_year.json').programs.map((p) => new URL(p.url).pathname)];
const closed = [...new Set(paths.filter((p) => !robotsAllows(robots, p)))];
if (closed.length) { finish('refused', [`UVU's robots.txt now closes these pages to robots, so nothing was read: ${closed.slice(0, 10).join(', ')}`]); process.exit(0); }

// 2. read, 3. rebuild and check
const steps = [
  ['Reading the catalog', ['scripts/fetch-all.mjs', '--year', 'current', '--subject-pages', '--delay', '1000']],
  ['Rebuilding prerequisite classes', ['scripts/build-prereq-courses.mjs']],
  ['Rebuilding short names', ['scripts/build-short-titles.mjs', '--new-names', NEW_NAMES]],
  ['Rebuilding minors', ['scripts/build-minors.mjs']],
  ['Checking prerequisites', ['scripts/check-prereqs.mjs']],
  ['Checking that no plan lost a class', ['scripts/check-dropped.mjs']],
];
for (const [what, args] of steps) {
  console.log(`\n== ${what}`);
  if (run(args)) continue;
  // damaged programs can stop a rebuild or a check before the comparison: name them here too
  const why = args === steps[0][1] ? [] : verdict(before, snapshot()).reasons;
  finish('refused', [`This step failed: ${what}. See the run's log.`, ...why]);
  process.exit(0);
}

// 4. compare
const v = verdict(before, snapshot());
finish(!v.ok ? 'refused' : v.changed ? 'changed' : 'same', v.ok ? v.lines : [...v.reasons, ...v.lines], [...new Set(JSON.parse(readFileSync(NEW_NAMES, 'utf8')).map((x) => x.name))]);
