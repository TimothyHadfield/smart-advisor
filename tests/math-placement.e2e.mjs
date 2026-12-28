// Math placement (headless WebKit: iPhone 15 and a 1280px laptop). Made-up classes and a made-up audit only.
//   1. serve the repo:   python -m http.server 8137 --bind 127.0.0.1
//   2. run:              APP_URL=... node --test tests/math-placement.e2e.mjs   (SHOTS=<dir> saves screenshots)
// Tim, 2026-12-27: plans assume students start in their program's first math class; one line says so and undoes it.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';

const { webkit, devices } = createRequire(join(homedir(), '.claude/tools/'))('playwright');
const APP = process.env.APP_URL || 'http://localhost:8137/';
const browser = await webkit.launch({ headless: true });
after(() => browser.close());

const KEY = 'smart-advisor:v1';
const EE = 'electrical-engineering-bs';
const seed = (done = [], settings = {}) => ({
  plan: { programs: [EE], catalogYear: null }, done: { [EE]: done }, grades: { [EE]: {} },
  // (a Fall start on purpose: a Spring one takes EE a semester longer either way)
  settings: { max: 16, summers: false, start: `Fall ${new Date().getFullYear() + 1}`, grades: true, ...settings },
});
async function page({ laptop = false, saved = seed() } = {}) {
  const ctx = await browser.newContext(laptop ? { viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' } : { ...devices['iPhone 15'], serviceWorkers: 'block' });
  await ctx.route(/gstatic\.com\/firebasejs/, (r) => r.abort());
  await ctx.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, [KEY, JSON.stringify(saved)]);
  const p = await ctx.newPage();
  p.laptop = laptop;
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(String(e)));
  await p.goto(APP);
  await p.click('#hmGo [data-go="flow"]');
  await p.waitForSelector('#main[data-tab="flow"] .box[data-id="MATH 1210"]');
  await view(p, 'plan');
  return p;
}
const view = async (p, v) => { if (!p.laptop && await p.getAttribute('#main', 'data-tab') !== v) { await p.click(`#fpSeg [data-v="${v}"]`); await p.waitForSelector(`#main[data-tab="${v}"]`); } };
const stored = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), KEY);
const line = (p) => p.$eval('#mathLine', (e) => e.textContent).catch(() => null);
const chart = (p) => p.$$eval('.box', (l) => l.map((b) => b.dataset.id));
const sems = (p) => p.$$eval('.sem', (l) => l.map((s) => [...s.querySelectorAll('li')].map((x) => x.dataset.item)));
const lineIs = (p, re) => p.waitForFunction((s) => new RegExp(s).test(document.querySelector('#mathLine')?.textContent || ''), re.source);
const done = async (p) => { assert.deepEqual(p.errors, []); await p.context().close(); };
const SHOTS = process.env.SHOTS;

for (const laptop of [false, true]) {
  test(`${laptop ? 'laptop' : 'phone'}: the plan starts in Calculus I and says so; "I need earlier math" brings the old plan back, and it survives a reload`, async () => {
    const p = await page({ laptop });
    assert.equal(await line(p), 'Assumes you start in MATH 1210. I need earlier math');
    const eight = await sems(p);
    assert.equal(eight.length, 8);
    assert.ok(eight[0].includes('MATH 1210'));
    assert.ok(!(await chart(p)).includes('MATH 1080'));
    const r = await p.$eval('#mathLine button', (e) => e.getBoundingClientRect().toJSON());
    assert.ok(r.width > 0 && r.bottom < (await p.evaluate(() => innerHeight)), 'visible without scrolling');
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/math-${laptop ? 'laptop' : 'phone'}.png` });

    await p.click('#mathLine button');
    await lineIs(p, /^Includes the math before MATH 1210/);
    assert.equal(await line(p), 'Includes the math before MATH 1210. I start in MATH 1210');
    let now = await sems(p);
    assert.equal(now.length, 9);
    assert.ok(now[0].includes('MATH 1080'));
    assert.ok((await chart(p)).includes('MATH 1080'));
    assert.deepEqual((await stored(p)).settings.intro.math, { code: 'MATH 1210', start: false });
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/math-earlier-${laptop ? 'laptop' : 'phone'}.png` });

    await p.reload();
    await p.waitForSelector('.sem');
    await lineIs(p, /^Includes/);
    assert.equal((await sems(p)).length, 9);

    await p.click('#mathLine button');
    await lineIs(p, /^Assumes/);
    assert.deepEqual(await sems(p), eight);
    assert.ok(!(await chart(p)).includes('MATH 1080'));
    assert.equal((await stored(p)).settings.intro?.math, undefined, 'the default isn’t saved');
    await done(p);
  });
}

test('a student in a lower math class gets the earlier math without asking; taking Calculus I hides the line', async () => {
  const p = await page({ saved: seed(['MAT 1010', 'ENGL 1010']) });
  await lineIs(p, /^Includes the math before MATH 1210/);
  assert.ok((await sems(p))[0].includes('MATH 1080'));
  // they can still say they start in Calculus I
  await p.click('#mathLine button');
  await lineIs(p, /^Assumes/);
  assert.deepEqual((await stored(p)).settings.intro.math, { code: 'MATH 1210', start: true });
  await done(p);
  const q = await page({ saved: seed(['MATH 1210', 'ENGL 1010']) });
  assert.equal(await line(q), null);
  assert.ok(!(await chart(q)).includes('MATH 1080'));
  await done(q);
});

test('adding a lower math class in Classes brings the earlier math in; removing it takes it out', async () => {
  const p = await page({ laptop: true });
  await lineIs(p, /^Assumes/);
  await p.click('#planSeg button[data-v="classes"]');
  await p.click('#clAdd');
  await p.waitForSelector('#editDlg[open]');
  await p.fill('#edQ', 'math 1050');
  await p.click('#edList button[data-code="MATH 1050"]');
  await p.click('#edSave');
  await p.waitForSelector('.box[data-id="MATH 1080"], .box[data-id="MATH 1060"]');
  await p.click('#clList li:has(b:text-is("MATH 1050"))');
  await p.waitForSelector('#editDlg[open]');
  await p.click('#edRemove');
  await p.waitForFunction(() => !document.querySelector('.box[data-id="MATH 1080"], .box[data-id="MATH 1060"]'));
  await done(p);
});

test('Explore: a hypothetical tap changes nothing real, and the assumption stays', async () => {
  const p = await page({ laptop: true });
  await p.click('#exploreBtn');
  await p.click('.box[data-id="ENGL 1010"]');
  await lineIs(p, /^Assumes/);
  assert.ok(!(await chart(p)).includes('MATH 1080'));
  await p.click('.box[data-id="MATH 1210"]');
  await p.waitForFunction(() => !document.querySelector('#mathLine'));
  await p.click('#exploreBtn');
  await lineIs(p, /^Assumes/);
  assert.deepEqual((await stored(p)).done[EE], []);
  await done(p);
});

test('a made-up audit with a lower math class: matched on import, and the plan keeps the earlier math', async () => {
  const p = await page();
  await p.click('#back');
  await p.waitForSelector('#main[data-tab="home"]');
  await p.click('#gear');
  await p.waitForSelector('#settings[open]');
  await p.click('#importBtn');
  await p.fill('#impText', ['ENGL 1010 Introduction to Academic Writing A 3 Fall 2025', 'MATH 1050 College Algebra B 4 Fall 2025'].join('\n'));
  await p.click('#impGo');
  await p.waitForSelector('#impStep2:not([hidden])');
  await p.click('#impGo');
  await p.waitForFunction((k) => (JSON.parse(localStorage.getItem(k)).done?.['electrical-engineering-bs'] || []).includes('MATH 1050'), KEY);
  await p.reload();
  await p.waitForSelector('.box[data-id="MATH 1210"]', { state: 'attached' });
  const s = await stored(p);
  assert.equal(s.settings.intro?.math, undefined);
  const ids = await chart(p);
  assert.ok(ids.includes('MATH 1080') || ids.includes('MATH 1060'), 'the rest of the earlier math is planned');
  await done(p);
});
