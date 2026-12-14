// Outside credit (headless WebKit: iPhone 15 and a 1440px laptop, light and dark). Made-up classes only.
//   APP_URL=... node --test tests/credit.e2e.mjs   (SHOTS=<dir> saves screenshots)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';

const { webkit, devices } = createRequire(join(homedir(), '.claude/tools/'))('playwright');
const APP = process.env.APP_URL || 'http://localhost:8137/';
const browser = await webkit.launch({ headless: true });
after(() => browser.close());
const KEY = 'smart-advisor:v1', CS = 'computer-science-bs';
const SEED = {
  plan: { programs: [CS], catalogYear: null },
  done: { [CS]: ['ENGL 1010'] }, grades: { [CS]: { 'ENGL 1010': 'A' } },
  settings: { max: 16, summers: false, start: null, grades: true, src: { [CS]: { 'ENGL 1010': 'audit' } } },
};
async function page({ laptop = false, dark = false, saved = SEED } = {}) {
  const ctx = await browser.newContext({ ...(laptop ? { viewport: { width: 1440, height: 900 } } : devices['iPhone 15']), serviceWorkers: 'block', colorScheme: dark ? 'dark' : 'light' });
  await ctx.route(/gstatic\.com\/firebasejs/, (r) => r.abort());
  await ctx.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, [KEY, JSON.stringify(saved)]);
  const p = await ctx.newPage();
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(String(e)));
  await p.goto(APP);
  await p.waitForSelector('#hmFacts [data-prog]');
  return p;
}
const stored = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), KEY);
const shot = (p, n) => (process.env.SHOTS ? p.screenshot({ path: `${process.env.SHOTS}/${n}.png` }) : null);
const rows = (p) => p.$$eval('#crList li', (l) => l.map((x) => x.innerText.replace(/\s+/g, ' ').trim()));
const open = async (p) => { await p.click('#profile'); await p.click('#pfCredit'); await p.waitForFunction(() => document.querySelector('#crDlg').open && !/Loading/.test(document.querySelector('#crList').textContent)); };
async function add(p, t, id, score) {
  await p.click('#crAdd');
  await p.click(`#crSeg [data-t="${t}"]`);
  await p.click(`#crList [data-exam="${id}"]`);
  await p.click(`#crList [data-score="${score}"]`);
}
const tags = (p, id) => p.$eval(`.box[data-id="${id}"]`, (e) => [e.classList.contains('done'), e.innerText.replace(/\s+/g, ' ')]);

for (const laptop of [false, true]) for (const dark of [false, true]) test(`${laptop ? 'laptop' : 'phone'} ${dark ? 'dark' : 'light'}: add scores, what they change, undo, remove`, async () => {
  const n = `${laptop ? 'laptop' : 'phone'}-${dark ? 'dark' : 'light'}`;
  const p = await page({ laptop, dark });
  const pct0 = await p.$eval('#hmFacts [data-prog]', (e) => e.textContent);
  await p.click('#profile');
  await p.waitForTimeout(200);
  assert.ok(await p.$eval('#pfCredit', (e) => { const r = e.getBoundingClientRect(); return r.bottom <= innerHeight && r.height >= 40; }));
  await shot(p, `credit-menu-${n}`);
  await p.keyboard.press('Escape');
  await open(p);
  assert.deepEqual(await rows(p), ['No scores yet']);
  await p.click('#crAdd');
  await p.waitForTimeout(150);
  await shot(p, `credit-exams-${n}`);
  // the buttons stay in view; the list scrolls
  assert.ok(await p.$eval('#crDlg', (d) => d.scrollHeight <= d.clientHeight + 1 && d.querySelector('#crBack').getBoundingClientRect().bottom <= d.getBoundingClientRect().bottom && d.querySelector('#crList').clientHeight > 150));
  assert.ok((await rows(p)).some((r) => /African American Studies Not accepted/.test(r)));
  await p.click('#crList [data-exam="AP Calculus AB/AB Subscore"]');
  assert.deepEqual(await rows(p), ['3 MATH 1050: ask UVU + MATH 1060 · 3 cr', '4–5 MATH 1210 · 4 cr + Elective · 2 cr', 'Below 3 No credit']);
  await shot(p, `credit-score-${n}`);
  await p.click('#crList [data-score="4"]');
  await add(p, 'AP', 'AP Psychology', 3);
  await add(p, 'CLEP', 'CLEP Calculus', 64);
  await add(p, 'IB', 'IB Business Management SL', 0);
  await p.waitForTimeout(250);
  const r = await rows(p);
  assert.match(r[0], /^AP Calculus AB\/AB Subscore · 4–5 MATH 1210 · 4 cr \+ Elective · 2 cr Remove$/);
  assert.match(r[1], /^AP Psychology · 3–5 PSY 1010 \(Social & Behavioral Sciences\) · 3 cr/);
  assert.match(r[2], /MATH 1210: already counted/);
  assert.match(r[3], /Business Management SL No credit/);
  assert.match(await p.$eval('#crNote', (e) => e.innerText), /30 needed, 10 in your last 45[\s\S]*9 of 50 credits at most/);
  const fit = await p.$eval('#crDlg', (e) => [e.scrollWidth - e.clientWidth, document.documentElement.scrollWidth - innerWidth, document.querySelector('#crDlg .ok').getBoundingClientRect().bottom - innerHeight]);
  assert.ok(fit[0] <= 0 && fit[1] <= 0 && fit[2] <= 0, fit.join());
  await shot(p, `credit-list-${n}`);
  // only the scores are saved
  const s = await stored(p);
  assert.deepEqual(s.done, SEED.done);
  assert.deepEqual(s.grades[CS], SEED.grades[CS]);
  assert.deepEqual(s.settings.credit.map((e) => [e.id, e.s]), [['AP Calculus AB/AB Subscore', 4], ['AP Psychology', 3], ['CLEP Calculus', 64], ['IB Business Management SL', 0]]);
  // remove + undo
  await p.click('#crList [data-del="AP Psychology"]');
  assert.equal((await rows(p)).length, 3);
  await p.click('#crUndo');
  assert.equal((await rows(p)).length, 4);
  assert.equal(await p.isVisible('#crUndo'), false);
  await p.click('#crDlg .ok');
  assert.notEqual(await p.$eval('#hmFacts [data-prog]', (e) => e.textContent), pct0);
  assert.equal(await p.$eval('#hmGpa', (e) => e.textContent), '4.00');
  await p.click('#hmGo [data-go="flow"]');
  await p.waitForSelector('#main[data-tab="flow"] .box[data-id="MATH 1210"]');
  await p.waitForTimeout(300);
  await shot(p, `credit-flow-${n}`);
  const [done, text] = await tags(p, 'MATH 1210');
  assert.ok(done && /TR/.test(text), text);
  assert.ok((await tags(p, 'ph:8'))[0] && /PSY 1010/.test((await tags(p, 'ph:8'))[1]));
  // the Taken switch doesn't take it back (and saves nothing)
  await p.click('.box[data-id="MATH 1210"]');
  await p.waitForSelector('#clsDlg[open]');
  await p.evaluate(() => document.querySelector('#clsTaken').click());
  assert.deepEqual((await stored(p)).done, SEED.done);
  assert.ok((await tags(p, 'MATH 1210'))[0]);
  assert.ok(await p.$$eval('*', (l) => l.some((e) => !e.children.length && e.textContent === 'Counted from Outside credit')));
  // taken by hand somewhere else: only that class is saved
  await p.evaluate(() => document.querySelector('#clsDlg').open && document.querySelector('#clsDlg').close());
  await p.evaluate(() => document.querySelector('.box[data-id="ENGL 2010"]').click());
  await p.waitForFunction(() => document.querySelector('#clsDlg').open && !document.querySelector('#clsTaken').checked);
  await p.evaluate(() => document.querySelector('#clsTaken').click());
  assert.deepEqual((await stored(p)).done[CS], ['ENGL 1010', 'ENGL 2010']);
  await p.evaluate(() => document.querySelector('#clsDlg').open && document.querySelector('#clsDlg').close());
  // Explore and back: nothing written
  const own = (await stored(p)).done;
  await p.click('#exploreBtn');
  await p.click('#exploreBtn');
  assert.deepEqual((await stored(p)).done, own);
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

test('the saved scores come back after a reload; an old save without them looks the same as before', async () => {
  const a = await page({ saved: { ...SEED, settings: { ...SEED.settings, credit: [{ id: 'AP Calculus BC', s: 4 }] } } });
  await a.click('#hmGo [data-go="flow"]');
  await a.waitForSelector('#main[data-tab="flow"] .box[data-id="MATH 1210"]');
  assert.ok((await tags(a, 'MATH 1210'))[0] && await a.$('.box[data-id="MATH 1210"]'));
  assert.deepEqual((await stored(a)).done, SEED.done);
  await a.context().close();
  const b = await page();
  await b.click('#hmGo [data-go="flow"]');
  await b.waitForSelector('#main[data-tab="flow"] .box[data-id="MATH 1210"]');
  assert.ok(!(await tags(b, 'MATH 1210'))[0]);
  assert.ok(!('credit' in (await stored(b)).settings));
  await b.context().close();
});

test('Classes: a score’s class sits in AP/CE, opens Outside credit, and isn’t "Tapped"', async () => {
  const p = await page({ laptop: true, saved: { ...SEED, settings: { ...SEED.settings, credit: [{ id: 'AP Calculus BC', s: 3 }] } } });
  await p.click('#hmGo [data-go="flow"]');
  await p.waitForSelector('#planSeg [data-v="classes"]');
  await p.click('#planSeg [data-v="classes"]');
  await p.waitForFunction(() => /Elective/.test(document.querySelector('#clList').textContent));
  const t = await p.$eval('#clList', (e) => e.innerText.replace(/\s+/g, ' '));
  assert.match(t, /AP\/CE ?2 Elective · AP Calculus BC 2 TR MATH 1210 Calc(?:ulus)? (?:I|1) 4 TR/i);
  assert.ok(!/Tapped/.test(t));
  await p.evaluate(() => [...document.querySelectorAll('#clList .cl-row')].find((b) => /MATH 1210/.test(b.textContent)).click());
  await p.waitForSelector('#crDlg[open]');
  await p.context().close();
});

test('file 10 s late on opening: nothing of a score is saved, then it counts', async () => {
  const ctx = await browser.newContext({ ...devices['iPhone 15'], serviceWorkers: 'block' });
  await ctx.route(/gstatic\.com\/firebasejs/, (r) => r.abort());
  await ctx.route(/outside-credit\.json/, async (r) => { await new Promise((ok) => setTimeout(ok, 10000)); await r.continue(); });
  await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify({ ...SEED, settings: { ...SEED.settings, credit: [{ id: 'AP Calculus BC', s: 4 }] } })]);
  const p = await ctx.newPage();
  await p.goto(APP);
  for (let i = 0; i < 8; i++) {
    await p.waitForTimeout(1000);
    await p.evaluate(() => { for (const b of document.querySelectorAll('.box')) b.click(); document.querySelector('#exploreBtn')?.click(); });
    const s = await stored(p);
    assert.ok(!/MATH 12[12]0|credit:/.test(JSON.stringify([s.done, s.settings.hypo || {}])));
  }
  await p.waitForSelector('.box[data-id="MATH 1210"].done', { state: 'attached', timeout: 15000 });
  assert.deepEqual((await stored(p)).done, SEED.done);
  await ctx.close();
});

// pages are closed by after(); a school that can't be read is never shown as credit
test('UVU’s tables can’t be read: says so, counts nothing', async () => {
  const ctx = await browser.newContext({ ...devices['iPhone 15'], serviceWorkers: 'block' });
  await ctx.route(/gstatic\.com\/firebasejs|outside-credit\.json/, (r) => r.abort());
  await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify({ ...SEED, settings: { ...SEED.settings, credit: [{ id: 'AP Calculus BC', s: 4 }] } })]);
  const p = await ctx.newPage();
  await p.goto(APP);
  await p.waitForSelector('#hmFacts [data-prog]');
  await p.click('#profile');
  await p.click('#pfCredit');
  await p.waitForFunction(() => /Couldn/.test(document.querySelector('#crList').textContent));
  await p.click('#crDlg .ok');
  assert.ok(await p.evaluate(() => /Outside credit didn’t load, so it isn’t counted/.test(document.querySelector('#crMissing')?.textContent || '')));
  if (await p.isVisible('#hmGo [data-go="flow"]')) await p.click('#hmGo [data-go="flow"]');
  if (await p.isVisible('#fpSeg [data-v="plan"]')) await p.click('#fpSeg [data-v="plan"]');
  assert.ok(await p.evaluate(() => { const r = document.querySelector('#crMissing').getBoundingClientRect(); return r.width > 100 && r.bottom < innerHeight; }));
  const s = await stored(p);
  assert.deepEqual([s.done, s.settings.credit], [SEED.done, [{ id: 'AP Calculus BC', s: 4 }]]);
  await ctx.close();
});
