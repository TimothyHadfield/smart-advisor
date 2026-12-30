// One-time repair (2026-12-30): sample-plan rows that say only "Elective" were tied to whatever list shares the word
// ("COMM Elective"), or to nothing. linkPlan (scripts/lib/post.mjs) no longer does that; this fixes the files fetched
// before with the same function, so no page has to be read again. (And Humanities rows whose "Fulfilled with Foreign
// Language 2020" note was left out: languageNotes.)
//   node scripts/relink-electives.mjs            show what would change
//   node scripts/relink-electives.mjs --write
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { linkElectives, languageNotes } from './lib/post.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
let files = 0;
for (const d of ['data/programs/', 'data/2025-2026/programs/']) for (const f of readdirSync(root + d)) {
  const raw = readFileSync(root + d + f, 'utf8');
  const p = JSON.parse(raw);
  if (!p.requirements || !p.gradPlan) continue; // (index files)
  const was = p.gradPlan.flatMap((t) => t.items.map((x) => x.label));
  const n = linkElectives(p.requirements, p.gradPlan) + languageNotes(p.requirements);
  if (!n) continue;
  files++;
  const now = p.gradPlan.flatMap((t) => t.items.map((x) => x.label));
  const said = new Set(now.map((l, i) => (l !== was[i] ? `"${String(was[i]).slice(0, 60)}" -> "${l.slice(0, 60)}"` : null)).filter(Boolean));
  console.log(`${d.includes('2025') ? '25 ' : ''}${f.slice(0, -5)}: ${n} rows ${[...said].join('; ')}`);
  const out = `${JSON.stringify(p, null, 1)}\n`;
  if (process.argv.includes('--write')) writeFileSync(root + d + f, raw.includes('\r\n') ? out.replace(/\n/g, '\r\n') : out);
}
console.log(files, 'files');
