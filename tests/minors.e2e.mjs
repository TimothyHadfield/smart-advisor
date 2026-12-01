// Close to a minor (headless WebKit: iPhone 15 and a 1280px laptop). Made-up classes only.
//   APP_URL=... node --test tests/minors.e2e.mjs   (SHOTS=<dir> saves screenshots)
// Tim picked (2026-10-22): "Close to a minor (minors a few classes away from taken+planned)".
import { readFileSync } from 'node:fs';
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
const SEED = {
  plan: { programs: [EE], catalogYear: null },
  done: { [EE]: ['ENGL 1010', 'MATH 1210', 'MATH 1220', 'ECE 1000'] },
  grades: { [EE]: { 'ENGL 1010': 'A', 'MATH 1210': 'B+', 'MATH 1220': 'A-', 'ECE 1000': 'IP' } },
  settings: { max: 16, summers: false, start: null, grades: true, src: { [EE]: { 'MATH 1210': 'audit' } } },
};
async function page({ laptop = false, saved = SEED } = {}) {
  const ctx = await browser.newContext(laptop ? { viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' } : { ...devices['iPhone 15'], serviceWorkers: 'block' });
  await ctx.route(/gstatic\.com\/firebasejs/, (r) => r.abort());
  await ctx.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, [KEY, JSON.stringify(saved)]);
  const p = await ctx.newPage();
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(String(e)));
  await p.goto(APP);
  await p.click('#hmGo [data-go="flow"]');
  await p.waitForSelector('#main[data-tab="flow"] .box[data-id="MATH 1210"]');
  await p.waitForTimeout(300);
  return p;
}
const stored = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), KEY);
const SHOTS = process.env.SHOTS;
const shot = (p, n) => (SHOTS ? p.screenshot({ path: `${SHOTS}/${n}.png` }) : null);

const YEAR = JSON.parse(readFileSync(new URL('../data/minors.json', import.meta.url), 'utf8'));
for (const laptop of [false, true]) test(`${laptop ? 'laptop' : 'phone'}: a close minor, what's left, what it adds, Add and Undo`, async () => {
  const dev = laptop ? 'laptop' : 'phone';
  const p = await page({ laptop });
  if (!laptop) { await p.click('#fpSeg [data-v="plan"]'); await p.waitForSelector('#main[data-tab="plan"]'); }
  const b = await p.$eval('#minBtn', (e) => { const r = e.getBoundingClientRect(); return [r.bottom, innerHeight]; });
  assert.ok(b[0] <= b[1], 'seen without scrolling');
  await shot(p, `min-plan-${dev}`);
  await p.click('#minBtn');
  await p.waitForSelector('#minList button[data-i]');
  await p.waitForTimeout(300);
  await shot(p, `min-list-${dev}`);
  const rows = await p.$$eval('#minList button', (l) => l.map((x) => x.innerText.replace(/\s+/g, ' ')));
  const left = rows.map((r) => (/All planned/.test(r) ? 0 : +/(\d+) class/.exec(r)[1]));
  assert.ok(left.every((n, i) => n <= 4 && (!i || n >= left[i - 1])), rows.join(' | '));
  assert.ok(rows.some((r) => /^Math/.test(r)), rows.join(' | '));
  assert.ok(!rows.some((r) => /Electrical/.test(r)));
  const i = rows.findIndex((r) => /^Math/.test(r));
  await p.click(`#minList button[data-i="${i}"]`);
  await p.waitForFunction(() => /^(Adds|Couldn)/.test(document.querySelector('#minFx').textContent), null, { timeout: 30000 });
  await shot(p, `min-one-${dev}`);
  const fx = await p.$eval('#minFx', (e) => e.textContent);
  const need = await p.$$eval('#minList .need', (l) => l.map((x) => x.innerText));
  assert.ok(need.length);
  const m = YEAR.minors.find((x) => /^Math/.test(x.name) && rows[i].startsWith(x.name.replace(/,?\s*Minor$/i, '').slice(0, 10)));
  assert.ok((await p.$eval('#minSrc a', (a) => a.href)).startsWith(m.url));
  await p.click('#minBack');
  assert.equal((await p.$$('#minList button[data-i]')).length, rows.length);
  assert.equal(await p.$eval('#minAdd', (e) => e.hidden), true);
  await p.click(`#minList button[data-i="${i}"]`);
  await p.waitForFunction(() => !document.querySelector('#minAdd').disabled, null, { timeout: 30000 });
  const before = await p.$eval('#sum', (e) => e.innerText);
  const cr = (s) => +/(\d+(?:\.5)?) credits/.exec(s)[1], grad = (s) => /Graduate (\w+ \d+)/.exec(s)[1];
  await p.click('#minAdd');
  await p.waitForFunction(() => document.querySelector('#toast').innerText.includes('minor added'), null, { timeout: 30000 });
  const after = await p.$eval('#sum', (e) => e.innerText);
  // the plan now is what the sheet said
  const more = cr(after) - cr(before);
  assert.ok(fx.startsWith(more > 0 ? `Adds ${more} credits` : 'Adds no credits'), `${fx} / ${more}`);
  assert.ok(fx.includes(grad(after)), `${fx} / ${grad(after)}`);
  assert.equal((await stored(p)).plan.programs.length, 2);
  await p.click('#toastUndo');
  await p.waitForFunction((t) => document.querySelector('#sum').innerText === t, before, { timeout: 30000 });
  assert.deepEqual((await stored(p)).plan.programs, [EE]);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(p.errors, []);
  if (laptop) { await p.click('#exploreBtn'); assert.equal(await p.$('#minBtn'), null, 'not in Explore'); }
  await p.context().close();
});
test('the list can\'t be read: it says so', async () => {
  const p = await page({ laptop: true });
  await p.route(/minors\.json/, (r) => r.abort());
  await p.click('#minBtn');
  await p.waitForFunction(() => /Couldn/.test(document.querySelector('#minList').innerText));
  await p.context().close();
});
