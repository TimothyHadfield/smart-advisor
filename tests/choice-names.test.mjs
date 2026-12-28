// Run: node --test tests/choice-names.test.mjs
// A pick list never borrows its name from a sample-plan row for a single class. The review of 2026-12-28: Music
// Education's 13-credit choral/instrumental list was called "MUSC 1150 , or equivalent exam", Painting and
// Drawing's nine credits "ART 4840", Dance Education's breadth list "DANC 1440R".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { nameChoices } from '../scripts/lib/post.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const read = (p) => JSON.parse(readFileSync(ROOT + p, 'utf8'));
const oneClass = /^[A-Z]{2,5} \d{4}[A-Z]{0,2}(?![\dA-Za-z]|\s*\+)/;
// the page's own words for a list: the last step of its source line
const own = (it) => (it.src || '').split('›').pop().replace(/\s*\|.*$/, '').trim();
// a program as the importer has it before the lists are named: every list with its own words, every plan row too
function named(file) {
  const p = read(file), was = new Map();
  for (const it of p.requirements) if (it.type === 'choice' && /^complete /i.test(own(it))) { was.set(it, it.label); it.label = own(it); }
  for (const t of p.gradPlan) for (const x of t.items) if (x.text) x.label = x.text;
  nameChoices(p.requirements, p.gradPlan, p.courses);
  return [...was].map(([it, label]) => ({ label: it.label, was: label, credits: it.credits }));
}

test('the importer names these lists by what they are, so the monthly refresh keeps it', () => {
  const labels = (id) => named(`data/programs/${id}.json`).map((x) => x.label);
  const music = labels('music-education-bs');
  assert.ok(music.includes('Choral/Instrumental Track') || music.includes('Choral or Instrumental Track'), music.join(' | '));
  assert.ok(music.includes('Large Ensemble'), music.join(' | '));
  assert.ok(labels('art-design-bfa-painting-drawing-emphasis').includes('Choose 9 credits'));
  assert.ok(labels('dance-education-bs').includes('Breadth Elective'));
  for (const id of ['music-education-bs', 'art-design-bfa-painting-drawing-emphasis', 'dance-education-bs']) assert.deepEqual(labels(id).filter((l) => oneClass.test(l)), [], id);
});

test('no pick list of any program carries one class’s name (both catalog years)', () => {
  const bad = [];
  let n = 0;
  for (const d of ['data/programs/', 'data/2025-2026/programs/']) for (const f of readdirSync(ROOT + d)) {
    for (const it of read(d + f).requirements || []) {
      if (it.type !== 'choice') continue;
      n++;
      if (oneClass.test(it.label) && !oneClass.test(own(it))) bad.push(`${d}${f}: ${it.label} (${it.credits} credits)`);
    }
  }
  assert.ok(n > 1000, `only ${n} lists found`);
  assert.deepEqual(bad, []);
});
