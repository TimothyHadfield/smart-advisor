#!/usr/bin/env node
// Put the hand-entered prerequisite readings (scripts/lib/readings.mjs) into the stored data, offline. A data refresh
// does the same while it parses each course; run this after editing the readings, then build-prereq-courses.mjs,
// build-minors.mjs and build-short-titles.mjs.
// Usage: node scripts/apply-readings.mjs [--check]     --check: write nothing, exit 1 when a file would change
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readByHand } from './fetch-program.mjs';

const DATA = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'data');
const CHECK = process.argv.includes('--check');
let files = 0, changed = 0;

function run(file, coursesOf, write) {
  files++;
  const raw = readFileSync(file, 'utf8'), data = JSON.parse(raw), was = JSON.stringify(data);
  for (const [code, c] of Object.entries(coursesOf(data) || {})) if (c) readByHand(code, c);
  if (JSON.stringify(data) === was) return;
  changed++;
  if (!CHECK) writeFileSync(file, raw.includes('\r\n') ? write(data).replace(/\n/g, '\r\n') : write(data));
}

for (const y of ['', ...readdirSync(DATA).filter((d) => /^\d{4}-\d{4}$/.test(d))]) {
  const cat = join(DATA, y, 'courses.json'), dir = join(DATA, y, 'programs');
  if (existsSync(cat)) run(cat, (d) => d, (d) => JSON.stringify(d).replace(/,"(?=[A-Z]{2,5} \d)/g, ',\n"') + '\n');
  if (existsSync(dir)) for (const f of readdirSync(dir)) if (f.endsWith('.json') && !f.startsWith('_') && f !== 'index.json') run(join(dir, f), (d) => d.courses, (d) => JSON.stringify(d, null, 1) + '\n');
}
console.log(`${files} data files, ${changed} ${CHECK ? 'would change' : 'changed'}`);
process.exit(CHECK && changed ? 1 : 0);
