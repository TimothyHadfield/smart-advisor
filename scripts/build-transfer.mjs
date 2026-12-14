// Builds data/transfer/index.json + data/transfer/<school>.json: what each class from another Utah school becomes at
// UVU, from UVU's own Transfer Guide (its public lookup page, no login). What the guide leaves open ("Being Evaluated",
// "More Info Needed") is kept as "ask". Evidence and how completeness is proven: docs/transfer-evidence.md.
// Run: node scripts/build-transfer.mjs [slcc byu …]   (a failed, incomplete or odd read keeps that school's old file)
//
// data/transfer/<id>.json, read by transferOf() in js/incoming.js:
//   c { SUBJ: { number: [title, uvu, ge?] } }  a UVU class, or credit for a Gen Ed area. uvu: "A&B" = both,
//       "A|B" = the guide says one or the other, "?…" = the guide's and/or can't be read: ask. ge: "QL HH GI"
//   e { SUBJ: { "ACC 1900": "201 202" } }      only elective credit (no titles, to keep the file small)
//   n { SUBJ: "051,099" }                      not accepted
//   q { SUBJ: "101,102" }                      UVU hasn't decided: ask
//   m [[[codes needed together], "A&B"]]       classes that count only together ("?…" = ask)
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const SCHOOLS = [
  ['slcc', '004290', 'Salt Lake Community College', 'SLCC'],
  ['byu', '004266', 'Brigham Young University', 'BYU'],
  ['byui', '000926', 'Brigham Young University-Idaho', 'BYU-Idaho'],
  ['uofu', '004274', 'University Of Utah', 'U of U'],
  ['usu', '004276', 'Utah State University', 'USU'],
  ['weber', '004282', 'Weber State University', 'Weber State'],
  ['snow', '004273', 'Snow College', 'Snow'],
  ['suu', '004271', 'Southern Utah University', 'SUU'],
  ['utahtech', '004272', 'Utah Tech University', 'Utah Tech'],
  ['ensign', '004270', 'Ensign College', 'Ensign'],
];
export const PAGE = 'https://userve.uvu.edu/BannerExtensibility/customPage/page/SZSTUTRANS'; // the guide itself
export const GUIDE = 'https://www.uvu.edu/transfer/credit/guide.html'; // UVU's page about it
const API = 'https://userve.uvu.edu/BannerExtensibility/internalPb/virtualDomains.sztrnart_';
const SIZE = 2000; // rows a page; the server stops at 5000
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PENDING = /evaluated|more info|info needed|shatatr|challenge\s*\/|eligible|applicable/i;
const ELECTIVE = /\belec(t|tiv|tives?|itve|ive)?\b|\bdistrib(ution)?\b|^general education$|^quantitative literacy ql/i;
const NONE = /^not acceptable$/i;
const uvuOf = (r) => `${r.SHRTATC_SUBJ_CODE_INST} ${r.SHRTATC_CRSE_NUMB_INST}`.trim();
const GE = /\b(CC|QL|AS|PG|FF|HH|BB|PP|SS|GI) - /g;
const geOf = (r) => [...String(r.UVU_ATTRIBUTES || '').matchAll(GE)].map((m) => m[1]);
const clean = (t) => String(t || '').replace(/\*+\s*$/, '').replace(/\s+/g, ' ').trim();

/** Every row of one table. Throws unless the read is provably whole: the server's own total on every page, rows
 *  numbered 1..total with none missing, and (single classes) no row twice. get(url) -> { rows, total } */
export async function readAll(get, kind, code, name, wait = () => sleep(450)) {
  const rows = [];
  let total = null;
  for (;;) {
    const r = await get(`${API}${kind}_courses?max=${SIZE}&offset=${rows.length}&hold_sbgi=${code}&pfilter=`);
    if (!Number.isInteger(r.total) || r.total < 0) throw new Error(`${kind}: no total from the server`);
    if (total !== null && r.total !== total) throw new Error(`${kind}: the total changed while reading (${total} -> ${r.total})`);
    total = r.total;
    rows.push(...r.rows);
    await wait();
    if (rows.length >= total) break;
    if (!r.rows.length) throw new Error(`${kind}: stopped at ${rows.length} of ${total}`);
  }
  if (rows.length !== total) throw new Error(`${kind}: ${rows.length} rows, the server says ${total}`);
  rows.forEach((r, i) => { if (r.ROW_NUMBER !== i + 1) throw new Error(`${kind}: row ${i + 1} is numbered ${r.ROW_NUMBER}`); });
  if (kind === 'single' && new Set(rows.map(({ ROW_NUMBER, ...r }) => JSON.stringify(r))).size !== total) throw new Error('single: a row twice');
  const other = rows.find((r) => (r.STVSBGI_DESC ?? r.T_SCHOOL) !== name);
  if (other) throw new Error(`${kind}: a row of ${other.STVSBGI_DESC ?? other.T_SCHOOL}`);
  return rows;
}

// "1998 FALL" -> 19983; "The Beginning of Time" -> 0
export function termNo(t) {
  if (/beginning of time/i.test(t || '')) return 0;
  const m = /^(\d{4})\s+(?:CEU\s+)?(winter|spring|summer|fall)/i.exec(t || '');
  return m ? +m[1] * 10 + { winter: 0, spring: 1, summer: 2, fall: 3 }[m[2].toLowerCase()] : null;
}

/** One class's rows (the newest term's) -> { none } | { ask } | { uvu, ge, elective } */
export function decide(rows) {
  const t = (r) => String(r.SHRTATC_INST_TITLE || '').trim();
  if (rows.every((r) => NONE.test(t(r)))) return { none: true };
  if (rows.some((r) => PENDING.test(t(r)) || NONE.test(t(r)) || !/^[A-Z]{2,5} \d{4}[A-Z]{0,2}$/.test(uvuOf(r)) || r.SHRTATC_SUBJ_CODE_INST === 'ZZZ')) return { ask: true };
  const codes = [...new Set(rows.map(uvuOf))];
  const joins = rows.slice(0, -1).map((r) => r.SHRTATC_CONNECTOR);
  const how = joins.every((c) => c === 'AND') ? '&' : joins.every((c) => c === 'OR') ? '|' : '?';
  const odd = how === '?' || rows.at(-1).SHRTATC_CONNECTOR; // "A and B or C", no and/or, or one left hanging
  const ges = rows.map(geOf);
  const ge = how === '&' ? [...new Set(ges.flat())] : ges[0].filter((g) => ges.every((x) => x.includes(g)));
  return { uvu: (odd ? '?' : '') + codes.join(how === '&' && !odd ? '&' : '|'), ge, elective: rows.length === 1 && ELECTIVE.test(t(rows[0])) };
}

/** Both tables of a school -> the compact file's c, e, n, q, m + counts. */
export function compact(single, multiple) {
  const by = new Map();
  for (const r of single) {
    const s = String(r.SHBTATC_SUBJ_CODE_TRNS || '').trim(), n = String(r.SHBTATC_CRSE_NUMB_TRNS || '').trim();
    if (!s || !n || n.includes(',')) throw new Error(`a class without a code: "${s}" "${n}"`);
    const term = termNo(r.STVTERM_DESC);
    if (term === null) throw new Error(`unknown term "${r.STVTERM_DESC}"`);
    const k = `${s}|${n}`, x = by.get(k);
    if (!x || term > x.term) by.set(k, { s, n, term, rows: [r] }); else if (term === x.term) x.rows.push(r);
  }
  const c = {}, e = {}, n = {}, q = {}, count = { class: 0, elective: 0, none: 0, ask: 0 };
  for (const x of by.values()) {
    const d = decide(x.rows);
    if (d.none) { (n[x.s] ??= []).push(x.n); count.none++; } else if (d.ask) { (q[x.s] ??= []).push(x.n); count.ask++; } else if (d.elective && !d.ge.length) { ((e[x.s] ??= {})[d.uvu] ??= []).push(x.n); count.elective++; } else {
      (c[x.s] ??= {})[x.n] = [clean(x.rows[0].SHBTATC_TRNS_TITLE), d.uvu, ...(d.ge.length ? [d.ge.join(' ')] : [])];
      if (d.uvu[0] === '?') count.ask++; else count.class++;
    }
  }
  const groups = new Map();
  for (const r of multiple) { const k = r.SHBTATC_GROUPX; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  const m = [...groups.values()].map((rows) => {
    const need = [...new Set(rows.map((r) => `${r.SHBTATC_SUBJ_CODE_TRNS} ${r.SHBTATC_CRSE_NUMB_TRNS}`))];
    const give = rows.filter((r) => r.SHRTATC_SUBJ_CODE_INST);
    // a group whose rows start in different semesters is two answers run together
    const bad = new Set(rows.map((r) => r.SHBTATC_TERM_CODE_EFF_TRNS)).size > 1 || need.length < 2 || !give.length || give.some((r) => PENDING.test(r.SHRTATC_INST_TITLE || '') || r.SHRTATC_SUBJ_CODE_INST === 'ZZZ');
    return [need, (bad ? '?' : '') + [...new Set(give.map(uvuOf))].join('&')];
  });
  const join = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.join(',')]));
  return { data: { c, e: Object.fromEntries(Object.entries(e).map(([k, v]) => [k, join(v)])), n: join(n), q: join(q), m }, count: { ...count, classes: by.size, together: m.length } };
}

/** What's wrong with a school's new file ([] = nothing). old = its entry in the index, or null. */
export function problems(count, old) {
  const bad = [];
  if (count.classes < 500) bad.push(`only ${count.classes} classes`);
  if (old && (count.classes < old.classes * 0.95 || count.classes > old.classes * 1.2)) bad.push(`${count.classes} classes, was ${old.classes}`);
  if (count.class < count.classes * 0.1) bad.push(`only ${count.class} give a UVU class`);
  if (old && count.class < old.class * 0.9) bad.push(`${count.class} give a UVU class, was ${old.class}`);
  if (count.ask > count.classes * 0.15) bad.push(`${count.ask} to ask about`);
  return bad;
}

async function get(url) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return { total: Number(r.headers.get('x-hedtech-totalcount') ?? NaN), rows: await r.json() };
    } catch (e) { if (i >= 2) throw e; await sleep(3000); }
  }
}
const save = (file, text) => { JSON.parse(text); const tmp = file.replace(/json$/, 'tmp'); writeFileSync(tmp, text); renameSync(tmp, file); };
const lines = (o) => `{${Object.entries(o).map(([k, v]) => `\n${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',')}}`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const DIR = fileURLToPath(new URL('../data/transfer/', import.meta.url));
  mkdirSync(DIR, { recursive: true });
  let old = { schools: [] };
  try { old = JSON.parse(readFileSync(`${DIR}index.json`, 'utf8')); } catch {}
  const only = process.argv.slice(2), read = new Date().toISOString().slice(0, 10), out = [];
  let failed = 0;
  for (const [id, code, name, short] of SCHOOLS) {
    const was = old.schools.find((s) => s.id === id) || null;
    const keep = () => { if (was) out.push(was); };
    if (only.length && !only.includes(id)) { keep(); continue; }
    try {
      const single = await readAll(get, 'single', code, name), multiple = await readAll(get, 'multiple', code, name);
      const { data, count } = compact(single, multiple);
      const bad = problems(count, was);
      if (bad.length) throw new Error(bad.join('; '));
      const text = `{"school":${JSON.stringify(name)},"code":"${code}","source":"${PAGE}","read":"${read}",\n"c":${lines(data.c)},\n"e":${lines(data.e)},\n"n":${JSON.stringify(data.n)},\n"q":${JSON.stringify(data.q)},\n"m":[${data.m.map((x) => `\n${JSON.stringify(x)}`).join(',')}]}\n`;
      save(`${DIR}${id}.json`, text);
      out.push({ id, code, name, short, file: `${id}.json`, read, rows: single.length, ...count });
      console.log(`${short}: ${single.length} rows, ${count.classes} classes: ${count.class} a UVU class or Gen Ed, ${count.elective} elective, ${count.none} none, ${count.ask} ask; ${count.together} together; ${Math.round(text.length / 1000)} KB`);
    } catch (e) { failed++; console.error(`${short}: kept as it was: ${e.message}`); keep(); }
  }
  save(`${DIR}index.json`, `{"source":"${PAGE}","about":"${GUIDE}","read":"${out.map((s) => s.read).sort().pop() || read}",\n"schools":[\n${out.map((s) => JSON.stringify(s)).join(',\n')}\n]}\n`);
  if (failed) process.exit(1);
}
