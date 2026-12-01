// Heavy semesters in the plan (headless WebKit: iPhone 15 and a 1280px laptop). Made-up classes only.
//   APP_URL=... node --test tests/balance.e2e.mjs   (SHOTS=<dir> saves screenshots)
// Tim picked (2026-10-22): "Difficulty balance (flag heavy semesters from RMP difficulty/labs/upper-level)".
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
const box = (id) => `.box[data-id="${id}"]`;
const rect = (p, sel) => p.$eval(sel, (e) => e.getBoundingClientRect().toJSON());
const SHOTS = process.env.SHOTS;
const shot = (p, n) => (SHOTS ? p.screenshot({ path: `${SHOTS}/${n}.png` }) : null);

for (const laptop of [false, true]) test(`${laptop ? 'laptop' : 'phone'}: Heavy opens the hard classes with reasons and Move`, async () => {
  const dev = laptop ? 'laptop' : 'phone';
  const p = await page({ laptop });
  if (!laptop) { await p.click('#fpSeg [data-v="plan"]'); await p.waitForSelector('#main[data-tab="plan"]'); }
  const h = await p.$$('.sem-heavy');
  assert.ok(h.length, 'an EE plan has a heavy semester');
  assert.ok(h.length < (await p.$$('.sem')).length, 'not every semester is heavy');
  // the heading still fits: the term, Heavy, the credits and the padlock side by side
  for (const s of await p.$$eval('.sem h3', (l) => l.map((x) => { const r = x.getBoundingClientRect(), k = [...x.children].map((c) => c.getBoundingClientRect()); return { over: k[k.length - 1].right > r.right + 1, hit: k.some((c, i) => i && c.left < k[i - 1].right - 0.5), h: r.height, cut: x.querySelector('.sem-go').scrollWidth > x.querySelector('.sem-go').clientWidth + 1 }; }))) assert.ok(!s.over && !s.hit && !s.cut && s.h < 46, JSON.stringify(s));
  await h[h.length - 1].scrollIntoViewIfNeeded();
  await shot(p, `heavy-plan-${dev}`);
  await h[h.length - 1].click();
  await p.waitForSelector('#loadDlg[open]');
  await p.waitForTimeout(300);
  await shot(p, `heavy-sheet-${dev}`);
  const rows = await p.$$eval('#loadList button', (l) => l.map((b) => b.innerText));
  assert.ok(rows.length >= 2);
  assert.ok(rows.every((r) => /rated \d\.\d|lab|upper-level/.test(r)), rows.join(' | '));
  assert.ok(await p.$('#loadSrc a[href*="ratemyprofessors"]'));
  await p.click('#loadList button');
  await p.waitForSelector('#moveDlg[open]');
  await p.click('#moveDlg button.ok');
  if (laptop) {
    // Explore: the reasons, no Move
    await p.click('#exploreBtn');
    const e = await p.$('.sem-heavy');
    if (e) { await e.click(); assert.equal(await p.$('#loadList button:not(:disabled)'), null); await p.click('#loadDlg button.ok'); }
  }
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(p.errors, []);
  await p.context().close();
});
