#!/usr/bin/env node
// Build data/class-info.json: one very short plain-English summary per UVU class.
//   node scripts/build-class-info.mjs [--cache <dir>]            build from the cache, offline
//   node scripts/build-class-info.mjs --fetch [--delay 400]      first fetch every class missing from the cache from
//       UVU's public course search (Banner; the same description the catalog prints), one request at a time
//   node scripts/build-class-info.mjs --fetch-catalog            the same from the catalog's own course API
//       (catalog.uvu.edu was down on 2026-12-14, so the first build read Banner)
//   --report <file>   also write every class with its description, summary and origin (for reading by hand)
//   --left            print the classes left out
// A hand-written summary (scripts/class-info-hand.json) wins over the rules (scripts/lib/summary.mjs).
// A class with no honest short summary is left out: the page hides the row.
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { decode, text } from './fetch-program.mjs';
import { BannerSession, BANNER, decode as entities } from './lib/banner.mjs';
import { condense } from './lib/summary.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CATALOG = 'https://catalog.uvu.edu';
const UA = 'SmartAdvisor/1.0 (student project)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const read = (p) => JSON.parse(readFileSync(ROOT + p, 'utf8'));

// the description lines of one class: everything that is not a requisite line
const REQ = /^\W*(?:(?:recommended |suggested )?(?:pre|co)-?\s?requisites?|pre-? ?or co-?requisites?|cross-?listed)\b/i;
const descOf = (html) => html.split(/<br\s*\/?>/i).map(text).filter((l) => l && !REQ.test(l)).join(' ');
export const descFromXml = (xml) => {
  const html = decode((xml.match(/<!\[CDATA\[([\s\S]*?)\]\]>/) || [, ''])[1]);
  return descOf((html.match(/<div class="courseblockextra[^"]*">([\s\S]*?)<\/div>/) || [, ''])[1]);
};
export const descFromBanner = (html) => {
  const d = descOf(entities((html.match(/<section[^>]*>([\s\S]*?)<\/section>/) || [, ''])[1]));
  return /^no course description/i.test(d) ? '' : d;
};

const file = (cache, kind, code) => join(cache, `${kind}-${code.replace(/\s/g, '_')}.${kind === 'course' ? 'xml' : 'html'}`);

// fetch what the cache does not have, one at a time; stop when the server stops answering (the cache is kept)
async function fetchAll(codes, cache, kind, delay, ask) {
  let fails = 0, done = 0;
  for (const code of codes) {
    if (existsSync(file(cache, kind, code))) continue;
    try {
      writeFileSync(file(cache, kind, code), await ask(code));
      fails = 0;
      if (++done % 200 === 0) console.log(`fetched ${done}`);
    } catch (e) {
      console.log(`${code}: ${e.message}`);
      if (++fails >= 5) throw new Error('the server is not answering: stopped (run again later, the cache is kept)');
      await sleep(5000 * fails);
    }
    await sleep(delay);
  }
}
async function askCatalog(code) {
  const res = await fetch(`${CATALOG}/ribbit/?page=getcourse.rjs&code=${encodeURIComponent(code)}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60000) });
  const xml = await res.text();
  if (!res.ok || !/<courseinfo/.test(xml)) throw new Error(`HTTP ${res.status}`);
  return xml;
}
async function bannerAsker(term) {
  const form = { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } };
  const b = new BannerSession();
  await b.req('/term/termSelection?mode=courseSearch');
  await b.req('/term/search?mode=courseSearch', { ...form, body: `term=${term}&uniqueSessionId=${b.sid}` });
  return async (code) => {
    const [subject, number] = code.split(' ');
    const html = await (await b.req('/courseSearchResults/getCourseDescription', { ...form, body: `term=${term}&subjectCode=${subject}&courseNumber=${number}` })).text();
    if (!/<section/.test(html)) throw new Error('not a description');
    return html;
  };
}

// code -> { desc, from: 'catalog' | 'banner', date }
export function loadDescs(codes, cache) {
  const out = {};
  for (const code of codes) {
    for (const [kind, from, parse] of [['course', 'catalog', descFromXml], ['banner', 'banner', descFromBanner]]) {
      const f = file(cache, kind, code);
      const desc = existsSync(f) ? parse(readFileSync(f, 'utf8')) : '';
      if (desc) { out[code] = { desc, from, date: statSync(f).mtime.toISOString().slice(0, 10) }; break; }
    }
  }
  return out;
}

export function build(codes, descs, hand, courses) {
  const info = {}, left = [], count = { hand: 0, rule: 0 };
  for (const code of codes) {
    const s = hand[code] || condense(descs[code]?.desc || '', courses[code]?.title || '');
    if (!s) { left.push(code); continue; }
    info[code] = s;
    count[hand[code] ? 'hand' : 'rule']++;
  }
  return { info, left, count };
}

async function main() {
  const arg = (n, d) => { const i = process.argv.indexOf(n); return i < 0 ? d : process.argv[i + 1]; };
  const has = (n) => process.argv.includes(n);
  const cache = arg('--cache', join(tmpdir(), 'claude', 'sa-cache'));
  const delay = Math.max(350, +arg('--delay', 400));
  mkdirSync(cache, { recursive: true });
  const courses = read('data/courses.json');
  const codes = Object.keys(courses);
  if (has('--fetch-catalog')) await fetchAll(codes, cache, 'course', delay, askCatalog);
  if (has('--fetch')) await fetchAll(codes, cache, 'banner', delay, await bannerAsker(read('data/sections/index.json').terms.at(-1).term));

  const descs = loadDescs(codes, cache);
  const used = Object.values(descs);
  if (!used.length) throw new Error(`no descriptions in ${cache}: run with --fetch first`);
  const hand = read('scripts/class-info-hand.json');
  const { info, left, count } = build(codes, descs, hand, courses);
  const banner = used.filter((d) => d.from === 'banner').length;
  const out = {
    source: banner > used.length / 2 ? `${BANNER}/term/termSelection?mode=courseSearch` : `${CATALOG}/courses/`,
    fetched: used.map((d) => d.date).sort().pop(),
    courses: info,
  };
  const target = join(ROOT, 'data/class-info.json');
  writeFileSync(target, JSON.stringify(out).replace(/","/g, '",\n"') + '\n');
  if (arg('--report')) writeFileSync(arg('--report'), JSON.stringify(codes.map((c) => ({ code: c, title: courses[c]?.title || '', desc: descs[c]?.desc || '', sum: info[c] || null, hand: !!hand[c] })), null, 1));
  console.log(`descriptions: ${used.length - banner} catalog, ${banner} Banner, ${codes.length - used.length} none`);
  console.log(`summaries: ${count.hand} hand, ${count.rule} rule, ${left.length} left out, ${(statSync(target).size / 1024).toFixed(0)} KB`);
  if (has('--left')) console.log(left.join(', '));
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await main();
