#!/usr/bin/env node
// Read the stored programs' admission rules again with today's parser rules (fetch-program.mjs gateOf, lib/post.mjs
// admissionInfo), offline: rows once marked "needs admission" by words about what to finish FOR it, and the
// before/gated lists. With --pages <dir> (saved catalog pages, <program id>.html) a current program's
// "Matriculation Requirements" section is read again too. Then run build-prereq-courses, build-minors, build-short-titles.
// Usage: node scripts/regate.mjs [--check] [--pages dir]     --check: write nothing, exit 1 when a file would change
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gateOf, matriculationSection, admissionInfo } from './fetch-program.mjs';

import { GENED_FIRST } from './lib/post.mjs';

const admText = (h) => h.slice(Math.max(0, h.indexOf('<main'))).replace(/<[^>]+>/g, ' ').replace(/&#160;|&nbsp;/g, ' ').replace(/\s+/g, ' ');
const DATA = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'data');
const CHECK = process.argv.includes('--check'), at = process.argv.indexOf('--pages'), PAGES = at > 0 ? process.argv[at + 1] : null;
const CODES = /\b[A-Z]{2,5} \d{4}[A-Z]{0,2}\b/g;
// (the stored words can start mid-sentence, after the "2." of "a GPA of 2.7")
const forIt = (t) => !gateOf(t) || /^\d+ before (?:they|students?) are (?:formally )?(?:admitted|accepted)\b/i.test(t);
let changed = 0, files = 0;
for (const y of ['', ...readdirSync(DATA).filter((d) => /^\d{4}-\d{4}$/.test(d))]) {
  const dir = join(DATA, y, 'programs');
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json') && x !== 'index.json' && !x.startsWith('_'))) {
    files++;
    const raw = readFileSync(join(dir, f), 'utf8'), p = JSON.parse(raw), was = JSON.stringify(p), rows = []; let all = false;
    for (const r of p.requirements) if (r.gate === 'admission' && r.gateText && forIt(r.gateText)) { rows.push(r.code || r.label); all ||= /Teacher Preparation Program/.test(r.gateText); delete r.gate; delete r.gateText; }
    const page = !y && PAGES && existsSync(join(PAGES, f.replace('.json', '.html'))) ? readFileSync(join(PAGES, f.replace('.json', '.html')), 'utf8') : null;
    const info = p.admissionInfo;
    const matric = page ? matriculationSection(page) : info?.text ? { text: info.text, codes: [...new Set(info.text.match(CODES) || [])], ...(info.minGrade ? { minGrade: info.minGrade } : {}) } : null;
    const note = typeof p.admissionNote === 'string' ? p.admissionNote : '';
    // only where a rule changed the answer (the stored text is cut at 1,500 letters, so it can't rebuild every list)
    const wrongNote = note && !admissionInfo(`<main>${note}</main>`, [], {}, [], null).admission;
    const wrongText = page && (matric?.text || '') !== (info?.text || '');
    // (every Gen Ed first: said on the page, or in the words kept from it)
    if (info && !info.beforeGened && GENED_FIRST.test(page ? admText(page) : `${info.text || ''} ${info.note || ''}`)) info.beforeGened = true;
    if (rows.length || wrongNote || wrongText || (matric && !info?.text)) {
      // (a page not at hand: its note on the teacher programs' rows, cut short in the stored words, says it again)
      const now = admissionInfo(page || `<main>${note}${all ? '<p>Students must complete all Pre-Professional and General Education courses.</p>' : ''}</main>`, p.requirements, p.courses, p.gradPlan, matric);
      delete p.admission; delete p.admissionNote; delete p.admissionInfo;
      Object.assign(p, now);
    }
    if (JSON.stringify(p) === was) continue;
    changed++;
    const old = JSON.parse(was), sizes = (q) => (q.admissionInfo ? `${q.admissionInfo.before.length} before, ${q.admissionInfo.gated.length} gated` : 'none');
    console.log(`${y ? y + '/' : ''}${f}: ${rows.length} rows freed · ${sizes(old)} -> ${sizes(p)}${old.admission !== p.admission ? ` · flag ${!!old.admission} -> ${!!p.admission}` : ''}${old.admissionInfo?.text !== p.admissionInfo?.text ? ' · text' : ''}`);
    if (!CHECK) { const s = JSON.stringify(p, null, 1) + '\n'; writeFileSync(join(dir, f), raw.includes('\r\n') ? s.replace(/\n/g, '\r\n') : s); }
  }
}
console.log(`${files} programs, ${changed} ${CHECK ? 'would change' : 'changed'}`);
process.exit(CHECK && changed ? 1 : 0);
