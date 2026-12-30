#!/usr/bin/env node
// Compares the stored programs with UVU's own catalog pages, read a second way (docs/catalog-compare.md).
//   node scripts/compare-catalog.mjs --cache <dir> [--only id,id] [--kind K] [--json out.json]
// <dir>/current/program-<id>.html = the pages, as scripts/fetch-all.mjs saves them (--year current --pages-only
// --delay 1500 --cache <dir>). Nothing is fetched here.
// The reader below is deliberately NOT scripts/fetch-program.mjs: it knows only table rows (area line, comment line,
// class line, "or" line, indent) and compares what it sees with data/programs/<id>.json, so a mistake of the parser
// shows up as a difference. Every finding is one line for a person to look at: some are UVU's own oddities.
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CODE = /\b([A-Z]{2,5}) ?(\d{4}[A-Z]{0,2})\b/g;
const ent = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&(?:rsquo|#39);/g, "'").replace(/&quot;/g, '"').replace(/&[a-z]+;/g, ' ');
const plain = (h) => ent(h.replace(/<sup>[\s\S]*?<\/sup>/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
// the classes a piece of a page links to (a link reading "1010L" takes the subject of its title)
const linked = (h) => [...h.matchAll(/<a href="[^"]*" title="([^"]+)" class="bubblelink code"/g)].flatMap((m) => {
  const t = ent(m[1]).replace(/\s+/g, ' ').trim();
  const x = t.match(/^([A-Z]{2,5})(?:\/[A-Z]{2,5})? ?(\d{4}[A-Z]{0,2})$/);
  return x ? [`${x[1]} ${x[2]}`] : [];
});
const written = (t) => [...t.matchAll(CODE)].map((m) => `${m[1]} ${m[2]}`);
const uniq = (l) => [...new Set(l)];

// ---------- the page ----------
export function readPage(html) {
  const tab = (id) => { const a = html.indexOf(`id="${id}textcontainer"`); if (a < 0) return ''; const b = html.indexOf('<!--end #', a); return html.slice(a, b < 0 ? undefined : b); };
  const req = /sc_courselist/.test(tab('requirements')) ? tab('requirements') : html; // (Dance BS has its table outside the tab)
  const tables = [...req.matchAll(/<table class="sc_courselist"[\s\S]*?<\/table>/g)].map((m) => ({ html: m[0], before: plain(req.slice(Math.max(0, m.index - 400), m.index)).slice(-160) }));
  const rowsOf = (t) => [...t.matchAll(/<tr class="([^"]*)"[^>]*>([\s\S]*?)<\/tr>/g)].filter((m) => !/hidden/.test(m[1])).map(([, cls, h]) => {
    const cells = [...h.matchAll(/<td([^>]*)>([\s\S]*?)<\/td>/g)].map((m) => ({ a: m[1], h: m[2] }));
    const code = cells.find((c) => /codecol/.test(c.a)), hrs = cells.find((c) => /hourscol/.test(c.a));
    const hours = hrs ? plain(hrs.h).match(/\d+(?:\.\d+)?/)?.[0] : null;
    const kind = /listsum/.test(cls) ? 'total' : /areaheader|areasubheader/.test(cls) || /areaheader/.test(h) ? 'area' : /orclass/.test(cls) ? 'or' : code && linked(code.h).length ? 'class' : 'comment';
    return { kind, sub: /areasubheader/.test(cls + h), codes: linked(code?.h || ''), text: plain(cells.filter((c) => c !== hrs).map((c) => c.h).join(' ')), hours: hours == null ? null : +hours, indent: /blockindent|commentindent/.test(h) ? 1 : 0, all: linked(h) };
  });
  const list = tables.map((t) => ({ ...t, rows: rowsOf(t.html) }));
  const total = list.flatMap((t) => t.rows).filter((r) => r.kind === 'total').map((r) => r.hours);
  const plan = [...tab('graduationplan').matchAll(/<td class="codecol[^"]*"[^>]*>([\s\S]*?)<\/td>/g)].flatMap((m) => linked(m[1]));
  const mat = tab('admissionrequirements') || (() => { const a = html.search(/<h[2-4][^>]*>[^<]*(?:Matriculation|Admission) Requirements/i); if (a < 0) return ''; const e = html.indexOf('id="requirementstextcontainer"', a); return html.slice(a, e < 0 ? a + 6000 : e); })();
  return { tables: list, total, plan, mat: uniq(linked(mat)), matText: plain(mat).slice(0, 400), name: plain((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [, ''])[1]), notes: plain(req) };
}

// ---------- the comparison ----------
const reqCodes = (it) => [...(it.code ? [it.code] : []), ...(it.alts || []), ...(Array.isArray(it.recommended) ? it.recommended : []), ...(it.options || []).flatMap((o) => [...(o.codes || []), ...(o.alts || [])])];
export function comparePage(page, prog) {
  const out = [], V = (kind, detail) => out.push({ kind, detail });
  const main = page.tables.filter((t) => t.rows.length);
  if (!main.length) { V('no-table', 'the page has no requirement table'); return out; }
  // 1. total credits
  //    (an emphasis page has two tables; Political Science writes the program's total on its first area line)
  const sums = [...page.total, ...main[0].rows.filter((r) => r.kind === 'area').map((r) => r.hours)];
  if (page.total.length && prog.totalCredits !== page.total[0] && !(main.length > 1 && prog.totalCredits === Math.max(...sums))) V('total', `page ${page.total[0]}, stored ${prog.totalCredits}`);
  // 2. every class of the tables is somewhere in the stored requirements, and nothing else is
  const mine = new Set(prog.requirements.flatMap(reqCodes));
  const mineText = new Set([...prog.requirements.flatMap((r) => written(JSON.stringify(r))), ...written(JSON.stringify(prog.otherTables || []))]);
  const theirs = uniq(main.flatMap((t) => t.rows.flatMap((r) => r.all)));
  const lost = theirs.filter((c) => !mine.has(c));
  const quiet = lost.filter((c) => mineText.has(c)), gone = lost.filter((c) => !mineText.has(c));
  if (gone.length) V('class-missing', gone.join(', '));
  if (quiet.length) V('class-only-in-text', quiet.join(', '));
  const words = new Set([...written(page.notes), ...page.plan]);
  const extra = [...mine].filter((c) => !theirs.includes(c));
  if (extra.length) V(extra.every((c) => words.has(c)) ? 'class-from-text' : 'class-extra', extra.join(', '));
  // 3. each area's credits
  //    ("English Requirements 96" over a line "Complete the requirements" stands for the second table; the stored area
  //    of that table starts with "Core Requirements: ")
  const areas = new Map(), core = (a) => (a || '').replace(/^Core Requ\w+: /, '').replace(/[:.]$/, '');
  for (const t of main) t.rows.forEach((r, i) => {
    if (r.kind !== 'area' || r.sub || r.hours == null || /^total/i.test(r.text) || (main.length > 1 && /^complete (?:the |core )*requi/i.test(t.rows[i + 1]?.text || ''))) return;
    const k = core(r.text); areas.set(k, (areas.get(k) || 0) + r.hours);
  });
  for (const [k, cr] of areas) {
    const l = prog.requirements.filter((x) => core(x.area) === k);
    if (!l.length) { V('area-missing', `${k} (${cr})`); continue; }
    const sum = l.reduce((a, x) => a + (x.credits || 0), 0);
    if (Math.abs(sum - cr) > 0.01) V('area-credits', `${k}: page ${cr}, stored ${sum}`);
  }
  // 4. a class line at the left edge with its own hours is required; its "or" lines are its alternatives
  const required = new Map(prog.requirements.filter((x) => x.type === 'course').map((x) => [x.code, x]));
  const inOption = (c) => prog.requirements.filter((x) => x.type === 'choice' && (x.options || []).some((o) => [...o.codes, ...(o.alts || [])].includes(c)));
  for (const t of main) {
    let under = null; // the comment line above that holds the hours of the lines after it
    t.rows.forEach((r, i) => {
      if (r.kind === 'area') { under = null; return; }
      // a heading inside a list ("Technical Elective Courses", "Students are also encouraged to consider ...:") is not a new list
      if (r.kind === 'comment' && under?.picks.length && r.hours == null && !/^(?:complete|choose|select|take|at most)\b/i.test(r.text) && (t.rows[i + 1]?.indent || t.rows[i + 1]?.kind === 'comment')) return;
      if (r.kind === 'comment') { under = { ...r, picks: [] }; if (r.hours != null || /\b(?:choose|complete|select|from the following|one of)\b/i.test(r.text)) t.groups = [...(t.groups || []), under]; return; }
      if (r.kind === 'or') return;
      if (r.kind !== 'class') return;
      const ors = []; for (let j = i + 1; t.rows[j]?.kind === 'or'; j++) ors.push(...t.rows[j].codes);
      if (under && (r.indent || r.hours == null)) { under.picks.push([...r.codes, ...ors]); return; }
      if (r.hours == null || r.indent) return;
      for (const c of r.codes) {
        const q = required.get(c) || prog.requirements.find((x) => x.type === 'course' && (x.alts || []).includes(c));
        if (!q) { if (mine.has(c)) V('required-as-option', `${c} (${r.hours}) is its own line on the page, stored inside ${inOption(c).map((x) => `"${x.label}"`).join(', ')}`); continue; }
        if (r.codes.length === 1 && q.credits !== r.hours) V('class-credits', `${c}: page ${r.hours}, stored ${q.credits}`);
        const a = uniq(ors).sort().join(), b = uniq([q.code, ...(q.alts || [])]).filter((x) => x !== c).sort().join();
        if (r.codes.length === 1 && a !== b) V('or-differs', `${c}: page or ${a || 'nothing'}, stored or ${b || 'nothing'}`);
      }
    });
    // 5. a comment line with hours and indented classes under it is a list: the same classes, the same credits
    for (const g of t.groups || []) {
      if (!g.picks.length) continue;
      const codes = uniq(g.picks.flat());
      const held = prog.requirements.filter((x) => x.type === 'choice' && codes.some((c) => reqCodes(x).includes(c)));
      const best = held.map((x) => ({ x, n: codes.filter((c) => reqCodes(x).includes(c)).length })).sort((a, b) => b.n - a.n)[0];
      if (!best) { if (codes.some((c) => mine.has(c)) && /\b(?:one|two|three|\d+)\b.*\b(?:of|from)\b/i.test(g.text)) V('list-as-required', `"${g.text.slice(0, 90)}" (${codes.slice(0, 6).join(', ')}) has no list in the data`); continue; }
      const not = codes.filter((c) => !reqCodes(best.x).includes(c)), more = uniq(reqCodes(best.x)).filter((c) => !codes.includes(c));
      if (not.length && !best.x.tracks) V('list-short', `"${g.text.slice(0, 90)}": not in the stored list: ${not.join(', ')}`);
      if (more.length && !best.x.tracks) V('list-long', `"${g.text.slice(0, 90)}": only in the stored list: ${more.slice(0, 12).join(', ')}`);
      if (g.hours != null && !best.x.tracks && best.x.credits !== g.hours) V('list-credits', `"${g.text.slice(0, 90)}": page ${g.hours}, stored ${best.x.credits}`);
      const say = /\b(?:complete|choose|select|take)\b[^.;:]*?\b(one|two|three|four|five|\d+)\b(?!\s*(?:credit|semester|hour|\d))[^.;:]*?\b(?:of|from|course|class)/i.exec(g.text), N = { one: 1, two: 2, three: 3, four: 4, five: 5 };
      const want = say && (N[say[1].toLowerCase()] ?? +say[1]);
      if (want && want < 10 && best.x.pick?.count != null && best.x.pick.count !== want) V('list-count', `"${g.text.slice(0, 90)}": page ${want}, stored ${best.x.pick.count}`);
      const cr = /\b(\d{1,2})(?: or more)? (?:additional |elective )?credits?\b/i.exec(g.text);
      if (cr && /\b(?:complete|choose|select)\b/i.test(g.text) && best.x.pick?.credits != null && best.x.pick.credits !== +cr[1] && !best.x.tracks) V('list-pick-credits', `"${g.text.slice(0, 90)}": stored ${best.x.pick.credits}`);
    }
  }
  // 5b. words of a table line that are nowhere in the stored file; a list that asks for more credits than it holds
  const flat = (s) => s.toLowerCase().replace(/<[^>]+>/g, ' ').replace(/[^a-z0-9]+/g, '');
  const all = flat(JSON.stringify(prog).replace(/\\[nt]/g, ' '));
  for (const t of main) for (const r of t.rows) if (r.kind === 'comment' && r.text.length > 5) {
    const w = flat(r.text);
    const heading = r.hours == null && !r.indent && (/:$/.test(r.text) || /^(?:complete the following|semester \d|total credit hours|[\w /&-]*(?:requirements?|requirme?mts|requireme?mts|courses?|core|component|electives?|english))$/i.test(r.text));
    if (!heading && !/^complete (?:the |core )*requi/i.test(r.text) && w.length > 4 && !all.includes(w.slice(0, 60))) V(r.hours != null ? 'line-lost-credits' : r.indent ? 'line-lost-option' : 'line-lost', `"${r.text.slice(0, 200)}" ${r.hours ?? ''}`);
  }
  for (const x of prog.requirements) if (x.type === 'choice' && !x.tracks) {
    const of = (c) => { const n = prog.courses?.[c]?.credits; return Array.isArray(n) ? n[1] : prog.courses?.[c]?.creditsMax ?? n; };
    const max = (x.options || []).map((o) => o.codes.reduce((a, c) => a + (of(c) ?? 99), 0) * (/R$/.test(o.codes[0] || '') ? 9 : 1));
    const sum = max.reduce((a, b) => a + b, 0), need = x.pick?.credits ?? x.credits;
    if (need && sum + 0.01 < need) V('list-cannot-fill', `"${x.label}" asks for ${need}, its classes hold ${sum}`);
  }
  // 6. the sample plan names the same classes
  const planMine = new Set((prog.gradPlan || []).flatMap((s) => s.items.flatMap((x) => [x.code, ...(x.alts || []), ...(x.codes || []), ...written(x.label || '')])).filter(Boolean));
  const pm = uniq(page.plan).filter((c) => !planMine.has(c));
  if (pm.length) V('plan-missing', pm.join(', '));
  // 7. what to finish before applying
  const before = prog.admissionInfo?.before || [];
  if (page.mat.length) {
    const nb = page.mat.filter((c) => !before.includes(c) && !JSON.stringify(prog.admissionInfo || {}).includes(c));
    if (nb.length) V('admission-missing', nb.join(', '));
    if (!prog.admissionInfo) V('admission-none', page.matText.slice(0, 160));
  } else if (page.matText && !prog.admissionInfo && !prog.admissionNote) V('admission-text', page.matText.slice(0, 200));
  // 8. grades the requirement lines ask for
  const grades = (t) => uniq([...t.matchAll(/\b([A-D][+-]?)(?= (?:grade )?or (?:higher|better|above))|\bgrade of (?:an? )?"?([A-D][+-]?)/g)].map((m) => m[1] || m[2]));
  const gm = uniq(prog.requirements.flatMap((r) => [r.minGrade, ...(r.subs || []).map((s) => s.minGrade), ...Object.values(r.trackGrades || {})]).filter(Boolean));
  const gp = grades(main.map((t) => t.rows.map((r) => r.text).join('. ')).join('. '));
  const gx = gp.filter((x) => !gm.includes(x) && prog.admissionInfo?.minGrade !== x);
  if (gx.length) V('grade', `page rows ask for ${gx.join(', ')}; stored ${gm.join(', ') || 'none'}`);
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (k) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? null : process.argv[i + 1]; };
  const dir = join(arg('cache'), 'current'), only = arg('only')?.split(','), kind = arg('kind');
  const yr = JSON.parse(readFileSync(join(ROOT, 'data/programs/_year.json'), 'utf8'));
  const res = {}, count = {}; let n = 0; const noPage = [];
  for (const p of yr.programs) {
    if (only && !only.includes(p.id)) continue;
    const f = join(dir, `program-${p.id}.html`), d = join(ROOT, `data/programs/${p.id}.json`);
    if (!existsSync(f) || !existsSync(d)) { noPage.push(p.id); continue; }
    n++;
    const l = comparePage(readPage(readFileSync(f, 'utf8')), JSON.parse(readFileSync(d, 'utf8')));
    if (l.length) res[p.id] = l;
    for (const k of new Set(l.map((x) => x.kind))) count[k] = (count[k] || 0) + 1;
  }
  if (arg('json')) writeFileSync(arg('json'), JSON.stringify(res, null, 1));
  for (const [id, l] of Object.entries(res)) for (const x of l) if (!kind || kind === x.kind) console.log(`${x.kind} | ${id} | ${x.detail}`);
  console.log(`compared ${n} programs with their pages; ${n - Object.keys(res).length} with no difference${noPage.length ? `; no page or no file: ${noPage.join(', ')}` : ''}`);
  console.log(Object.entries(count).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));
}
