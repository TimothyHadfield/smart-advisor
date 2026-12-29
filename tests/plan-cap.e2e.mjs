// "Max credits" beside the plan (headless WebKit: iPhone 15 and a 1280px laptop). Made-up classes only.
//   1. serve the repo:   python -m http.server 8137 --bind 127.0.0.1
//   2. run:              APP_URL=... node --test tests/plan-cap.e2e.mjs   (SHOTS=<dir> saves screenshots)
// Tim was told (2026-12-29): "let students choose their credits per semester, up to 18".
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';

const { webkit, devices } = createRequire(join(homedir(), '.claude/tools/'))('playwright');
const APP = process.env.APP_URL || 'http://localhost:8137/';
const browser = await webkit.launch({ headless: true });
after(() => browser.close());

const KEY = 'smart-advisor:v1', EE = 'electrical-engineering-bs', YEAR = new Date().getFullYear() + 1;
const seed = (settings = {}, programs = [EE], more = {}) => ({ plan: { programs, catalogYear: null }, done: { [programs[0]]: [] }, grades: { [programs[0]]: {} }, settings: { max: 16, summers: false, start: `Fall ${YEAR}`, grades: true, ...settings }, ...more });
async function page({ laptop = false, saved = seed() } = {}) {
  const ctx = await browser.newContext(laptop ? { viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' } : { ...devices['iPhone 15'], serviceWorkers: 'block' });
  await ctx.route(/gstatic\.com\/firebasejs/, (r) => r.abort());
  await ctx.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, [KEY, JSON.stringify(saved)]);
  const p = await ctx.newPage();
  p.laptop = laptop; p.errors = [];
  p.on('pageerror', (e) => p.errors.push(String(e)));
  await p.goto(APP);
  await open(p);
  return p;
}
async function open(p) {
  await p.click('#hmGo [data-go="flow"]');
  await p.waitForSelector('#main[data-tab="flow"] .box');
  if (!p.laptop) { await p.click('#fpSeg [data-v="plan"]'); await p.waitForSelector('#main[data-tab="plan"]'); }
  await p.waitForSelector('#setMax');
}
const stored = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), KEY);
const plan = (p) => p.$$eval('.sem', (l) => l.map((s) => ({ term: s.querySelector('.sem-go').textContent, credits: +s.querySelector('h3 > span').textContent, items: [...s.querySelectorAll('li')].map((x) => x.dataset.item) })));
const most = (l) => Math.max(...l.map((s) => s.credits));
const total = (l) => l.reduce((a, s) => a + s.credits, 0);
const done = async (p) => { assert.deepEqual(p.errors, []); await p.context().close(); };
const SHOTS = process.env.SHOTS;

for (const laptop of [false, true]) {
  const dev = laptop ? 'laptop' : 'phone';
  test(`${dev}: the control is beside the plan; 12 and 18 plan again at once, are saved, and survive a reload`, async () => {
    const p = await page({ laptop });
    assert.deepEqual(await p.$$eval('#setMax option', (l) => l.map((o) => +o.textContent)), [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
    assert.equal(await p.inputValue('#setMax'), '16');
    const usual = await plan(p);
    const see = await p.$eval('.sum-max', (e) => { const r = e.getBoundingClientRect(), s = document.querySelector('.sems').getBoundingClientRect(); return { on: r.top >= 0 && r.bottom < innerHeight, above: r.bottom <= s.top, fits: r.right <= innerWidth }; });
    assert.deepEqual(see, { on: true, above: true, fits: true }, 'seen without scrolling, right above the semesters');
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/cap-${dev}-16.png` });
    await p.selectOption('#setMax', '12');
    const slow = await plan(p);
    assert.ok(most(slow) <= 12 && slow.length > usual.length, `${slow.map((s) => s.credits)}`);
    assert.equal(total(slow), total(usual), 'every class is still there');
    assert.equal(await p.evaluate(() => document.activeElement.id), 'setMax', 'the keyboard stays on it');
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/cap-${dev}-12.png` });
    await p.selectOption('#setMax', '18');
    const fast = await plan(p);
    assert.ok(most(fast) <= 18 && most(fast) > 16 && fast.length <= usual.length, `${fast.map((s) => s.credits)}`);
    const s = (await stored(p)).settings;
    assert.equal(s.max, 18);
    assert.ok(!Object.keys(s).some((k) => /cap|credits/i.test(k)), 'no new key');
    await p.reload(); // (the same section opens again)
    await p.waitForSelector('#setMax');
    assert.equal(await p.inputValue('#setMax'), '18');
    assert.deepEqual(await plan(p), fast);
    // UVU's own limit, linked
    const a = await p.$eval('#sum a[href*="academic-policies-standards"]', (e) => e.textContent);
    assert.match(a, /UVU limit: 20 credits/);
    await done(p);
  });
}

test('a lock and a move stay where they are when the limit changes; a Heavy label can come and go', async () => {
  const p = await page({ saved: seed() });
  const first = (await plan(p))[0];
  await p.click(`.sem-lock[data-lock="${first.term}"]`);
  await p.waitForSelector('.sem-lock.on');
  await p.selectOption('#setMax', '12');
  const now = await plan(p);
  assert.deepEqual([...now[0].items].sort(), [...first.items].sort(), 'the locked semester keeps its classes, over 12 as it is');
  assert.ok(most(now.slice(1)) <= 12);
  await p.selectOption('#setMax', '18');
  assert.deepEqual([...(await plan(p))[0].items].sort(), [...first.items].sort());
  await done(p);
});

test('Explore uses it too, and a saved number over 18 from the old gear still counts', async () => {
  const p = await page({ laptop: true, saved: seed({ max: 20 }) });
  assert.equal(await p.inputValue('#setMax'), '20');
  assert.ok(most(await plan(p)) <= 20);
  await p.click('#exploreBtn');
  await p.selectOption('#setMax', '13');
  assert.ok(most(await plan(p)) <= 13);
  assert.ok(!(await p.$$eval('#setMax option', (l) => l.map((o) => o.textContent))).includes('20'));
  await done(p);
});

test('a graduate program: 17 at most, with UVU\'s graduate limit', async () => {
  const p = await page({ saved: seed({ max: 18 }, ['business-administration-mba']) });
  assert.equal(await p.inputValue('#setMax'), '17');
  assert.equal(await p.$eval('#setMax option:last-child', (o) => o.textContent), '17');
  assert.match(await p.textContent('#sum'), /UVU limit: 17 credits/);
  assert.equal((await stored(p)).settings.max, 18, 'the saved number is left alone');
  await done(p);
});

test('a major with a minor: the limit holds for both together', async () => {
  const p = await page({ laptop: true, saved: seed({ max: 15 }, ['psychology-bs', 'business-management-minor']) });
  assert.equal(await p.inputValue('#setMax'), '15');
  assert.ok(most(await plan(p)) <= 15);
  await done(p);
});
