// Registration day + calendar file on the Schedule (headless WebKit, made-up audit, clock pinned to 2026-10-23).
//   APP_URL=... node --test tests/calendar.e2e.mjs   (SHOTS=<dir> saves screenshots)
// Tim picked (2026-10-22): "Registration + calendar (registration date, seat counts, Copy CRNs, export schedule to iPhone/Google Calendar)".
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';

const { webkit, devices } = createRequire(join(homedir(), '.claude/tools/'))('playwright');
const APP = process.env.APP_URL || 'http://localhost:8137/';
const browser = await webkit.launch({ headless: true });
after(() => browser.close());

const KEY = 'smart-advisor:v1';
const EE = 'electrical-engineering-bs';
const AUDIT = ['ENGL 1010', 'MATH 1210', 'MATH 1220', 'CHEM 1210', 'ECE 1000', 'PHYS 2210', 'MATH 2210', 'ECE 2250'];
// a made-up audit import: two past terms with grades, two classes in progress this term
const SAVED = {
  plan: { programs: [EE], catalogYear: null },
  done: { [EE]: AUDIT },
  grades: { [EE]: { 'ENGL 1010': 'A', 'MATH 1210': 'B+', 'MATH 1220': 'A-', 'CHEM 1210': 'C+', 'ECE 1000': 'A', 'PHYS 2210': 'B', 'MATH 2210': 'IP', 'ECE 2250': 'IP' } },
  settings: {
    max: 16, summers: false, start: null, grades: true, lastTerm: 'Fall 2026',
    src: { [EE]: Object.fromEntries(AUDIT.map((c) => [c, 'audit'])) },
    when: { 'ENGL 1010': 'Fall 2025', 'MATH 1210': 'Fall 2025', 'CHEM 1210': 'Fall 2025', 'ECE 1000': 'Fall 2025', 'MATH 1220': 'Spring 2026', 'PHYS 2210': 'Spring 2026', 'MATH 2210': 'Fall 2026', 'ECE 2250': 'Fall 2026' },
  },
};
const NO_AUDIT = { plan: { programs: [EE], catalogYear: null }, done: {}, grades: {}, settings: { max: 16, summers: false, start: null, grades: true } };

async function page(saved, { desktop = false, dark = false } = {}) {
  const ctx = await browser.newContext(desktop ? { viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', colorScheme: dark ? 'dark' : 'light' } : { ...devices['iPhone 15'], viewport: { width: 393, height: 659 }, serviceWorkers: 'block', colorScheme: dark ? 'dark' : 'light' });
  await ctx.route(/gstatic\.com\/firebasejs/, (r) => r.abort());
  await ctx.addInitScript(() => { const T = new Date('2026-10-23T12:00:00').getTime(), D = Date; globalThis.Date = class extends D { constructor(...a) { super(...(a.length ? a : [T])); } static now() { return T; } }; });
  await ctx.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, [KEY, JSON.stringify(saved)]);
  const p = await ctx.newPage();
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(String(e)));
  await p.goto(APP);
  await p.waitForSelector('#hmGo [data-go="sched"]');
  return p;
}
async function openSched(p) {
  await p.waitForFunction(() => /\d/.test(document.querySelector('#hmGoSched')?.textContent || '')); // the plan is in
  await p.click('#hmGo [data-go="sched"]');
  await p.waitForSelector('#main[data-tab="sched"]');
}
const SHOTS = process.env.SHOTS;
const shot = (p, n) => (SHOTS ? p.screenshot({ path: `${SHOTS}/${n}.png` }) : null);
const reg = (p) => p.$eval('#scList li.sc-reg', (e) => e.innerText);
const lines = (p) => p.$eval('#scList li.sc-reg', (e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight) - .2));
const save = async (p) => { const [d] = await Promise.all([p.waitForEvent('download'), p.click('#scCal')]); return { name: d.suggestedFilename(), text: readFileSync(await d.path(), 'utf8') }; };
const bar = (p) => p.$eval('.sc-bar', (b) => [...b.children].filter((c) => c.offsetWidth).map((c) => { const r = c.getBoundingClientRect(); return [r.left, r.right]; }));

for (const desktop of [false, true]) test(`${desktop ? 'laptop' : 'phone'}: registration day, the calendar file of the schedule on screen`, async () => {
  const p = await page(SAVED, { desktop });
  await openSched(p);
  await p.click('#scTerms button[data-term="202720"]');
  await p.waitForSelector('#scWeek .wk-b');
  // 4 + 4 + 3 + 4 + 4 + ECE 1000 finished; MATH 2210 and ECE 2250 in progress don't count
  // (never one day as fact: every earlier day is there for a student with more credits than the app counted)
  assert.match((await reg(p)).replace(/\s+/g, ' '), /^With 2\d(\.5)? credits: Mon Oct 26, 7 am · 30\+ Oct 23 · 60\+ Oct 22 · 80\+ Oct 21 · 100\+ Oct 20 · 110\+ Oct 19 · Confirm ↗$/);
  assert.ok(await lines(p) <= 2, 'one line or two');
  assert.equal(await p.$eval('#scList li.sc-reg a', (a) => a.href), 'https://www.uvu.edu/schedule/spring/');
  const r = await p.$eval('#scList li.sc-reg', (e) => { const b = e.getBoundingClientRect(); return [b.top, b.bottom, innerHeight]; });
  assert.ok(r[1] <= r[2], 'seen without scrolling');
  const k = await bar(p), w = p.viewportSize().width;
  assert.ok(k.every(([a, b], i) => a >= 0 && b <= w && (!i || a >= k[i - 1][1])), JSON.stringify(k));
  await shot(p, `cal-${desktop ? 'laptop' : 'phone'}`);
  const f = await save(p);
  assert.equal(f.name, 'Spring-2027-classes.ics');
  const crns = [...f.text.matchAll(/CRN (\d+)/g)].map((m) => m[1]);
  const shown = await p.$$eval('#scList .crn', (l) => l.flatMap((e) => e.textContent.replace('CRN ', '').split('+')));
  assert.ok(crns.length && crns.every((c) => shown.includes(c)));
  assert.equal(new Set(crns).size, await p.$$eval('#scWeek .wk-b', (l) => new Set(l.map((e) => e.title)).size), 'every class on the grid');
  assert.match(f.text, /SUMMARY:Intro to Programming \(CS 1400\)/);
  assert.match(await p.$eval('#toast', (e) => e.innerText), /\d+ class(es)? saved/);
  await p.waitForTimeout(300);
  await shot(p, `cal-saved-${desktop ? 'laptop' : 'phone'}`);
  // "my schedule" (the term in session): its bar, and a class added by hand
  await p.click('#scTerms button[data-term="202640"]');
  await p.waitForSelector('#schedPanel.mine');
  assert.match(await reg(p), /^Registration closed Tue Aug 25/);
  const m = await bar(p);
  assert.ok(m.every(([a, b], i) => a >= 0 && b <= w && (!i || a >= m[i - 1][1])), JSON.stringify(m));
  await p.click('[data-hand]');
  await p.fill('#handCode', 'MATH 2210'); await p.fill('#handDays', 'MW'); await p.fill('#handStart', '09:00'); await p.fill('#handEnd', '09:50');
  await p.click('#handSave');
  await p.waitForFunction(() => !document.querySelector('#scCal').disabled);
  await shot(p, `cal-mine-${desktop ? 'laptop' : 'phone'}`);
  assert.match((await save(p)).text, /DTSTART;TZID=America\/Denver:20260819T090000/);
  assert.match(await p.$eval('#toast', (e) => e.innerText), /^2 classes saved · no section: MATH 2210/);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(p.errors, []);
  await p.context().close();
});
test('the fewest credits, so the most days, on a phone: still two lines', async () => {
  const s = structuredClone(SAVED);
  s.done[EE] = ['ENGL 1010', 'MATH 2210', 'ECE 2250'];
  const p = await page(s);
  await openSched(p);
  await p.click('#scTerms button[data-term="202720"]');
  await p.waitForSelector('#scWeek .wk-b');
  assert.match(await reg(p), /^With [34] credits: Tue Oct 27, 7 am · 15\+ Oct 26 .*110\+ Oct 19/);
  await shot(p, 'cal-few-phone');
  assert.ok(await lines(p) <= 2, String(await lines(p)));
  await p.context().close();
});
test('no audit: the whole range of days, nobody\'s credits; in Explore too', async () => {
  const p = await page(NO_AUDIT);
  await openSched(p);
  await p.click('#scTerms button[data-term="202720"]');
  await p.waitForSelector('#scList li.sc-reg');
  assert.match(await reg(p), /^Registration opens Mon Oct 19 – Tue Oct 27, by credits earned/);
  await p.context().close();
  const q = await page(SAVED, { desktop: true });
  await q.click('#hmGo [data-go="flow"]');
  await q.click('#exploreBtn');
  await q.click('#back');
  await openSched(q);
  await q.click('#scTerms button[data-term="202720"]');
  await q.waitForSelector('#scList li.sc-reg');
  assert.match(await reg(q), /^Registration opens Mon Oct 19 – Tue Oct 27, by credits earned/);
  await q.context().close();
});
test('UVU\'s dates missing: only the link, no file', async () => {
  const p = await page(SAVED);
  await p.route(/uvu-dates\.json/, (r) => r.abort());
  await p.reload();
  await openSched(p);
  await p.click('#scTerms button[data-term="202720"]');
  await p.waitForSelector('#scWeek .wk-b');
  assert.equal((await reg(p)).trim(), 'UVU dates ↗');
  assert.equal(await p.$eval('#scList li.sc-reg a', (a) => a.href), 'https://www.uvu.edu/schedule/');
  assert.equal(await p.$eval('#scCal', (b) => b.disabled), true);
  await p.context().close();
});
