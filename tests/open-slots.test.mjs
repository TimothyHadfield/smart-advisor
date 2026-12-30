// Elective rows any class fills (docs/catalog-compare.md): the stored programs and what the site makes of them.
// JS_DIR=<another js folder> and DATA_DIR=<another data folder> run it against older copies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const JS = process.env.JS_DIR ? pathToFileURL(resolve(process.env.JS_DIR)).href + '/' : new URL('../js/', import.meta.url).href;
const DATA = (process.env.DATA_DIR ? resolve(process.env.DATA_DIR) : fileURLToPath(new URL('../data', import.meta.url))) + '/';
const P = await import(JS + 'planner.js');
const SLOTS = [['programs/exercise-science-as', 12], ['programs/hospitality-management-bs', 34], ['programs/financial-planning-and-wealth-management-bs', 17], ['programs/environmental-studies-bs', 30],
  ['2025-2026/programs/hospitality-management-bs', 34], ['2025-2026/programs/environmental-studies-bs', 31], ['2025-2026/programs/personal-financial-planning-bs', 17]];
const model = (f) => P.buildModel(JSON.parse(readFileSync(`${DATA}${f}.json`, 'utf8')), {});

for (const [f, cr] of SLOTS) test(`${f}: ${cr} free credits that any class fills`, () => {
  assert.ok(existsSync(`${DATA}${f}.json`));
  const m = model(f), box = m.units.filter((u) => u.credits === cr && u.free === 'any');
  assert.equal(box.length, 1);
  const cover = P.electiveCover(m, new Set(['ANTH 4990']));
  assert.equal(cover.get(box[0].id), 3, 'a class from outside the program counts toward it');
});

test('the classes UVU suggests for a free slot stay in its catalog text', () => {
  const u = model('programs/hospitality-management-bs').units.find((x) => x.credits === 34);
  assert.match(u.title, /Recommended: HM 3390, HM 4400/);
});

test('Social Studies Composite: every class of it is a requirement, and one ECON class', () => {
  const m = model('programs/history-social-studies-education-bs');
  for (const c of ['ANTH 1010G', 'HIST 1740', 'GEOG 1300G', 'PSY 1010', 'SOC 1010G']) assert.equal(m.units.find((u) => u.kind === 'course' && u.code === c)?.minGrade, 'C', c);
  assert.ok(m.units.some((u) => u.kind === 'placeholder' && /ECON/.test(u.label) && u.credits === 3));
});
