// The first days of January, end to end in headless WebKit (guest, Firebase blocked): Spring 2027 is still planned, the
// saved choices are there, and no semester shows another one's classes. The page's clock is pinned.
//   1. serve the repo:   python -m http.server 8137 --bind 127.0.0.1
//   2. run:              node --test tests/terms.e2e.mjs        (APP_URL=... for another address, SHOTS=<folder> saves pictures)
// Made-up students only, never the real audit.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';

const { webkit, devices } = createRequire(join(homedir(), '.claude/tools/'))('playwright');
const APP = process.env.APP_URL || 'http://localhost:8137/', SHOTS = process.env.SHOTS || '';
const browser = await webkit.launch({ headless: true });
after(() => browser.close());

const KEY = 'smart-advisor:v1', EE = 'electrical-engineering-bs';
const SECTIONS = JSON.parse(readFileSync(new URL('../data/sections/202720.json', import.meta.url), 'utf8')).sections;
const CS = SECTIONS.find((s) => s.subj === 'CS' && s.num === '1400' && s.seats > 0 && s.days && s.campus === 'Main Campus' && !/^HS/.test(s.pt || ''));
const AUDIT = ['ENGL 1010', 'MATH 1210', 'MATH 1220', 'CHEM 1210', 'ECE 1000', 'PHYS 2210', 'MATH 2210', 'ECE 2250'];
const STUDENT = {
  plan: { programs: [EE], catalogYear: null },
  done: { [EE]: AUDIT },
  grades: { [EE]: { 'ENGL 1010': 'A', 'MATH 1210': 'B+', 'MATH 1220': 'A-', 'CHEM 1210': 'C+', 'ECE 1000': 'A', 'PHYS 2210': 'B', 'MATH 2210': 'IP', 'ECE 2250': 'IP' } },
  settings: {
    max: 16, summers: false, start: null, grades: true, lastTerm: 'Fall 2026',
    src: { [EE]: Object.fromEntries(AUDIT.map((c) => [c, 'audit'])) },
    when: { 'ENGL 1010': 'Fall 2025', 'MATH 1210': 'Fall 2025', 'CHEM 1210': 'Fall 2025', 'ECE 1000': 'Fall 2025', 'MATH 1220': 'Spring 2026', 'PHYS 2210': 'Spring 2026', 'MATH 2210': 'Fall 2026', 'ECE 2250': 'Fall 2026' },
    sched: { terms: { 202640: { ip: ['MATH 2210', 'ECE 2250'] }, 202720: { add: [], drop: [], pin: { 'CS 1400': CS.crn }, crns: [] } } },
  },
};
const NEW = { plan: { programs: [EE], catalogYear: null }, done: {}, grades: {}, settings: { max: 16, summers: false, start: null, grades: true } };

async function page(saved, day, { desktop = false } = {}) {
  const ctx = await browser.newContext(desktop ? { viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' } : { ...devices['iPhone 15'], viewport: { width: 393, height: 659 }, serviceWorkers: 'block' });
  await ctx.route(/gstatic\.com\/firebasejs/, (r) => r.abort());
  await ctx.addInitScript((d) => { const T = new Date(`${d}T12:00:00`).getTime(), D = Date; globalThis.Date = class extends D { constructor(...a) { super(...(a.length ? a : [T])); } static now() { return T; } }; }, day);
  await ctx.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, [KEY, JSON.stringify(saved)]);
  const p = await ctx.newPage();
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(String(e)));
  await p.goto(APP);
  await p.waitForFunction(() => /\d/.test(document.querySelector('#hmGoSched')?.textContent || '')); // the plan is in
  return p;
}
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: join(SHOTS, `${name}.png`) }); };
const heads = (p) => p.$$eval('#sems .sem h3', (els) => els.map((h) => h.firstChild.textContent));
const wide = (p) => p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
async function openPlan(p) {
  await p.click('#hmGo [data-go="flow"]');
  await p.waitForSelector('#main[data-tab="flow"]');
  if (await p.isVisible('#fpSeg')) { await p.click('#fpSeg [data-v="plan"]'); await p.waitForSelector('#main[data-tab="plan"]'); }
}
async function openSched(p) {
  if (await p.getAttribute('#main', 'data-tab') !== 'home') { await p.click('#back'); await p.waitForSelector('#main[data-tab="home"]'); }
  await p.click('#hmGo [data-go="sched"]');
  await p.waitForSelector('#scList .sc-row');
}

for (const desktop of [false, true]) {
  const at = desktop ? 'laptop' : 'phone';
  test(`${at}, Jan 5: the plan starts Spring 2027 and the Schedule opens on it with the saved section`, async () => {
    const p = await page(STUDENT, '2027-01-05', { desktop });
    await openPlan(p);
    assert.equal((await heads(p))[0], 'Spring 2027');
    assert.equal(await wide(p), false);
    await shot(p, `plan-${at}`);
    await openSched(p);
    assert.equal(await p.$eval('#scTerms button.on', (b) => b.dataset.term), '202720');
    assert.equal(await p.$eval('#schedPanel', (x) => x.classList.contains('mine')), false, 'the builder, not "my classes"');
    const text = await p.$eval('#scList', (x) => x.textContent);
    assert.match(text, /Registration open until Tue Jan 19/);
    assert.ok(text.includes(CS.crn), 'the section the student picked');
    assert.ok(!(await p.$('#scList [data-mi]')));
    assert.equal(await wide(p), false);
    await shot(p, `schedule-${at}`);
    // Fall keeps its own classes
    await p.click('#scTerms button[data-term="202640"]');
    await p.waitForSelector('#schedPanel.mine #scList [data-mi]');
    assert.equal(await p.$$eval('#scList [data-mi]', (x) => x.length), 2);
    assert.deepEqual(p.errors, []);
    await p.context().close();
  });
}

test('the same plan on Dec 31 and on Jan 1; a new student too', async () => {
  for (const saved of [STUDENT, NEW]) {
    const seen = [];
    for (const day of ['2026-12-31', '2027-01-01']) {
      const p = await page(saved, day);
      await openPlan(p);
      seen.push(await p.$eval('#sems', (x) => x.textContent));
      assert.equal((await heads(p))[0], 'Spring 2027');
      assert.deepEqual(p.errors, []);
      await p.context().close();
    }
    assert.equal(seen[1], seen[0]);
  }
});

test('an audit imported on Jan 5: each semester gets its own in-progress classes', async () => {
  const p = await page(NEW, '2027-01-05');
  await p.click('#gear');
  await p.waitForSelector('#settings[open]');
  assert.equal(await p.$eval('#setStart option', (o) => o.textContent), 'Spring 2027');
  await p.click('#importBtn');
  await p.fill('#impText', ['ENGL 1010 Introduction to Academic Writing A 3 Fall 2025', 'MATH 1210 Calculus I IP (4) Fall 2026', 'CS 1400 Fundamentals of Programming IP (3) Spring 2027'].join('\n'));
  await p.click('#impGo');
  await p.waitForSelector('#impStep2:not([hidden])');
  await p.click('#impGo');
  await p.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).settings.lastTerm === 'Spring 2027', KEY);
  const terms = await p.evaluate((k) => JSON.parse(localStorage.getItem(k)).settings.sched.terms, KEY);
  assert.deepEqual([terms['202640']?.ip, terms['202720']?.ip], [['MATH 1210'], ['CS 1400']]);
  await openSched(p);
  await p.click('#scTerms button[data-term="202720"]').catch(() => {});
  await p.waitForSelector('#schedPanel.mine #scList [data-mi]');
  assert.match(await p.$eval('#scList', (x) => x.textContent), /Programming/);
  assert.deepEqual(p.errors, []);
  await p.context().close();
});
