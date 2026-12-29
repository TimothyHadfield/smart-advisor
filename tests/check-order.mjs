// Counts every kind of class-order problem in every program's default plan, started in Fall and in Spring
// (docs/class-order-plan.md).
//   node tests/check-order.mjs                    the table: program files affected + findings, per kind
//   node tests/check-order.mjs --list order-box   every finding of one kind (or --list all)
//   node tests/check-order.mjs --only <program id>
//   node tests/check-order.mjs --js <folder>      plan with another copy of js/ (the code before a fix)
//   node tests/check-order.mjs --out a.json       also save the findings and each plan's shape
//   node tests/check-order.mjs --compare a.json b.json   what changed between two saved runs
//   node tests/check-order.mjs --mutate reverse   self-test: the semesters backwards must light the order kinds up
import { readFileSync, writeFileSync } from 'node:fs';
import { loadAll, checkOrder, planFacts, KINDS, CLEAR, START, STARTS, ti } from './lib/order.mjs';

const arg = (k, d = null) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1] ?? true; };
const pad = (s, n) => String(s).padEnd(n);

if (arg('compare')) {
  const i = process.argv.indexOf('--compare');
  const [a, b] = [process.argv[i + 1], process.argv[i + 2]].map((f) => JSON.parse(readFileSync(f, 'utf8')));
  const keys = Object.keys(a.plans).filter((k) => b.plans[k]);
  const changed = keys.filter((k) => JSON.stringify(a.plans[k].rows) !== JSON.stringify(b.plans[k].rows));
  const later = changed.map((k) => ({ k, by: ti(b.plans[k].graduation) - ti(a.plans[k].graduation), from: a.plans[k].graduation, to: b.plans[k].graduation })).filter((x) => x.by > 0);
  const sooner = changed.filter((k) => ti(b.plans[k].graduation) < ti(a.plans[k].graduation));
  const newCap = keys.filter((k) => b.plans[k].overCap.length > a.plans[k].overCap.length);
  const newWarn = keys.filter((k) => b.plans[k].warnings > a.plans[k].warnings);
  const newApart = keys.filter((k) => b.plans[k].apart > a.plans[k].apart);
  const moreCr = keys.filter((k) => b.plans[k].total !== a.plans[k].total);
  console.log(`plans compared ${keys.length}`);
  console.log(`changed ${changed.length}`);
  console.log(`graduate later ${later.length}${later.length ? ` (by 1 term: ${later.filter((x) => x.by <= 2).length}, by 2: ${later.filter((x) => x.by > 2 && x.by <= 3).length}, more: ${later.filter((x) => x.by > 3).length}; term index steps, Fall->Spring = 1, Spring->Fall = 2)` : ''}`);
  for (const x of later) console.log(`   ${x.k}: ${x.from} -> ${x.to}`);
  console.log(`graduate sooner ${sooner.length}`);
  console.log(`credit limit broken now and not before ${newCap.length}${newCap.length ? ': ' + newCap.join(', ') : ''}`);
  console.log(`more warnings ${newWarn.length}${newWarn.length ? ': ' + newWarn.join(', ') : ''}`);
  console.log(`more coreqs apart ${newApart.length}${newApart.length ? ': ' + newApart.join(', ') : ''}`);
  console.log(`total planned credits differ ${moreCr.length}${moreCr.length ? ': ' + moreCr.slice(0, 40).map((k) => `${k} ${a.plans[k].total}->${b.plans[k].total}`).join(', ') : ''}`);
  if (arg('changed')) for (const k of changed) console.log('  changed', k);
  process.exit(0);
}

const app = await loadAll(arg('js') || undefined);
const only = arg('only'), list = arg('list'), mutate = arg('mutate');
const res = { findings: [], plans: {}, crashes: [] };
const t0 = Date.now();
for (const f of app.programs) for (const start of STARTS) {
  if (only && f.id !== only) continue;
  const key = start === START ? f.key : `${f.key} (${start.season} start)`;
  let model, plan;
  try { model = f.model(); plan = app.plan(model, { start }); } catch (e) { res.crashes.push(`${key}: ${e.message}`); continue; }
  if (mutate === 'reverse') { const it = plan.semesters.map((s) => s.items).reverse(); plan.semesters.forEach((s, k) => { s.items = it[k]; }); }
  res.plans[key] = planFacts(plan, 16, model);
  for (const v of checkOrder(model, plan, app.ctx(f.key))) res.findings.push({ ...v, prog: key });
}
const kinds = Object.keys(KINDS);
console.log(`${Object.keys(res.plans).length} default plans, ${Math.round((Date.now() - t0) / 1000)} s${res.crashes.length ? `, ${res.crashes.length} CRASHED` : ''}`);
for (const c of res.crashes) console.log('  CRASH', c);
console.log(`${pad('kind', 30)} ${pad('files', 6)} ${pad('findings', 9)} meaning`);
for (const k of kinds) {
  const l = res.findings.filter((v) => v.kind === k);
  console.log(`${pad(k, 30)} ${pad(new Set(l.map((v) => v.prog)).size, 6)} ${pad(l.length, 9)} ${CLEAR.includes(k) ? '[clear rule] ' : ''}${KINDS[k]}`);
}
const clear = res.findings.filter((v) => CLEAR.includes(v.kind));
console.log(`clear-rule findings: ${clear.length} in ${new Set(clear.map((v) => v.prog)).size} files`);
const facts = Object.values(res.plans);
console.log(`plans with a semester over the credit limit: ${facts.filter((p) => p.overCap.length).length}; with warnings: ${facts.filter((p) => p.warnings).length}; with coreqs apart: ${facts.filter((p) => p.apart).length}`);
if (list) for (const v of res.findings) if (list === 'all' || v.kind === list) console.log(`${v.kind} | ${v.prog} | ${v.detail}`);
if (arg('out')) writeFileSync(arg('out'), JSON.stringify(res));
