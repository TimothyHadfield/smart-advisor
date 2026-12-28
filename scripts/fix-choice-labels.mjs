// One-time repair (2026-12-28): pick lists that had borrowed their name from a sample-plan row for a single class
// ("MUSC 1150 , or equivalent exam" on a 13-credit list). nameChoices (scripts/lib/post.mjs) no longer does that;
// this names the lists of the files fetched before with the same function, so no page has to be read again.
//   node scripts/fix-choice-labels.mjs            show what would change
//   node scripts/fix-choice-labels.mjs --write
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { nameChoices, linkPlan } from './lib/post.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const wrong = /^[A-Z]{2,5} \d{4}[A-Z]{0,2}(?![\dA-Za-z]|\s*\+)/;
for (const d of ['data/programs/', 'data/2025-2026/programs/']) for (const f of readdirSync(root + d)) {
  const raw = readFileSync(root + d + f, 'utf8');
  const p = JSON.parse(raw), items = p.requirements;
  if (!items) continue; // (index files)
  // the page's own words for the list (the last step of src) differ from its name: the name was borrowed
  const own = (it) => (it.src || '').split('›').pop().replace(/\s*\|.*$/, '').trim();
  const bad = items.filter((it) => it.type === 'choice' && wrong.test(it.label) && !wrong.test(own(it)));
  if (!bad.length) continue;
  const was = bad.map((it) => it.label);
  for (const it of bad) it.label = own(it);
  // a plan row that carried the borrowed name goes back to its own words (they are the same here)
  nameChoices(items, p.gradPlan, p.courses);
  linkPlan(items, p.gradPlan);
  bad.forEach((it, i) => console.log(`${d}${f}: "${was[i]}" -> "${it.label}" (${it.credits} credits)`));
  if (process.argv.includes('--write')) writeFileSync(root + d + f, JSON.stringify(p, null, /\n {2}"/.test(raw) ? 2 : 1) + (raw.endsWith('\n') ? '\n' : ''));
}
