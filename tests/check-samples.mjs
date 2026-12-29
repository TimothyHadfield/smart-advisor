// Every program's default plan next to UVU's own sample plan, started in Fall and in Spring.
//   node tests/check-samples.mjs                     how many are longer, by how much, and why
//   node tests/check-samples.mjs --list              every longer plan (credits per semester, ours and UVU's)
//   node tests/check-samples.mjs --only <program id> [--order]   one program (and the classes in another order)
//   node tests/check-samples.mjs --js <folder>       plan with another copy of js/ (the code before a fix)
//   node tests/check-samples.mjs --out a.json        also save the rows
//   node tests/check-samples.mjs --write             lower tests/fixtures/sample-lengths.json to today's lengths
import { readFileSync, writeFileSync } from 'node:fs';
import { loadAll, STARTS } from './lib/order.mjs';
import { sweep, CAUSES } from './lib/samples.mjs';

const arg = (k, d = null) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]?.startsWith('--') ? true : process.argv[i + 1] ?? true; };
const t0 = Date.now(), only = arg('only');
const app = await loadAll(arg('js') || undefined);
const rows = sweep(app, STARTS, { want: (f) => !only || f.id === only || f.key === only, causes: true });
const has = new Set(rows.map((r) => r.key));
console.log(`${has.size} of ${app.programs.length} program files have a sample plan; ${rows.length} plans, ${Math.round((Date.now() - t0) / 1000)} s`);
const line = (r) => `  +${r.longer} ${r.start.padEnd(6)} ${r.key.padEnd(74)} UVU ${r.sample.n} (${r.sample.credits.join('/')} = ${r.sample.total})  ours ${r.n} (${r.credits.join('/')} = ${r.total})${r.cause ? `  ${r.cause}` : ''}${r.floor > r.sample.n ? ` [needs ${r.floor} at this limit]` : ''}`;
for (const start of STARTS) {
  const l = rows.filter((r) => r.start === start.season), up = l.filter((r) => r.longer > 0);
  const by = (f) => Object.entries(up.reduce((a, r) => { const k = f(r); a[k] = (a[k] || 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]);
  console.log(`\n${start.season} start: ${up.length} of ${l.length} longer than UVU's sample (${by((r) => `+${r.longer}`).map(([k, n]) => `${k}: ${n}`).join(', ')}); ${l.filter((r) => r.longer < 0).length} shorter; ${l.filter((r) => r.thin.length).length} with a near-empty semester; ${l.filter((r) => r.swaps.length).length} with classes in another order`);
  console.log(`  current catalog ${up.filter((r) => r.yr === 'current').length}, bachelor's ${up.filter((r) => /-(bs|ba|bfa|bas|bm)$/.test(r.id)).length}`);
  for (const [k, n] of by((r) => r.cause)) console.log(`  ${String(n).padStart(4)}  ${CAUSES[k]}`);
}
if (arg('list') || only) { console.log(''); for (const r of rows.filter((x) => x.longer > 0 || only).sort((a, b) => b.longer - a.longer || (a.key < b.key ? -1 : 1))) { console.log(line(r)); if (arg('order')) console.log(`      other order: ${r.swaps.map((s) => s.join(' before ')).join(', ')}`); } }
if (arg('out')) writeFileSync(arg('out'), JSON.stringify(rows));
if (arg('write')) {
  const file = new URL('./fixtures/sample-lengths.json', import.meta.url);
  let old = {}; try { old = JSON.parse(readFileSync(file, 'utf8')); } catch { /* first time */ }
  const longer = {};
  for (const r of rows) if (r.longer > 0) longer[`${r.key} (${r.start})`] = { by: r.longer, why: r.cause };
  writeFileSync(file, JSON.stringify({ note: old.note || 'Default plans longer than UVU\'s own sample plan, by how many semesters and why. Lower it with node tests/check-samples.mjs --write; never raise it.', longer }, null, 1) + '\n');
}
