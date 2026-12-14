// Move a class / lock a semester (headless WebKit: iPhone 15 and a 1280px laptop). Made-up classes only.
//   1. serve the repo:   python -m http.server 8137 --bind 127.0.0.1
//   2. run:              APP_URL=... node --test tests/moves.e2e.mjs   (SHOTS=<dir> saves screenshots)
// Tim picked (2026-10-22): "Move a class / lock a semester (plan re-flows)".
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
const plan = (p) => p.$$eval('.sem', (l) => l.map((s) => ({ term: s.querySelector('.sem-go').textContent, locked: s.querySelector('.sem-lock')?.getAttribute('aria-pressed') === 'true', items: [...s.querySelectorAll('li')].map((x) => x.dataset.item) })));
const at = async (p, id) => (await plan(p)).find((s) => s.items.includes(id))?.term;
async function toPlan(p, laptop) { if (!laptop) { await p.click('#fpSeg [data-v="plan"]'); await p.waitForSelector('#main[data-tab="plan"]'); } }

for (const laptop of [false, true]) {
  const dev = laptop ? 'laptop' : 'phone';
  test(`${dev}: move a class later, the rest re-flows, Undo move puts it back`, async () => {
    const p = await page({ laptop });
    await toPlan(p, laptop);
    const before = await plan(p);
    await shot(p, `move-plan-${dev}`);
    const id = 'ECE 2700', was = await at(p, id);
    assert.ok(was);
    await p.click(`.sem li[data-item="${id}"]`);
    await p.waitForSelector('#clsDlg[open] [data-move]');
    await p.waitForTimeout(300);
    await shot(p, `move-class-${dev}`);
    const r = await rect(p, '#clsDlg [data-move]');
    assert.ok(r.bottom < (await p.evaluate(() => innerHeight)), 'Move visible without scrolling');
    await p.click('#clsDlg [data-move]');
    await p.waitForSelector('#moveDlg[open]');
    await p.waitForTimeout(300);
    await shot(p, `move-sheet-${dev}`);
    const rows = await p.$$eval('#moveList button', (l) => l.map((b) => ({ term: b.querySelector('b').textContent, ok: !b.disabled, why: b.querySelector('span').textContent, over: b.scrollWidth > b.clientWidth })));
    assert.ok(rows.every((x) => x.ok || x.why), 'every blocked semester says why');
    assert.ok(rows.every((x) => !x.over));
    const to = rows.find((x, i) => x.ok && i > rows.findIndex((y) => y.term === was));
    await p.click(`#moveList button:has(b:text-is("${to.term}"))`);
    await p.waitForSelector('#moveDlg:not([open])', { state: 'attached' });
    assert.equal(await at(p, id), to.term);
    assert.equal((await stored(p)).settings.moves[EE][id], to.term);
    assert.ok((await p.textContent('#clsFacts')).includes(to.term), 'the open class shows its new semester');
    await p.click('#clsDlg .row button.ok');
    assert.ok(await p.$(`.sem li.moved[data-item="${id}"]`));
    await p.waitForTimeout(300);
    await shot(p, `move-after-${dev}`);
    await p.click('#movesReset');
    assert.deepEqual((await plan(p)).map((s) => s.items), before.map((s) => s.items));
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(p.errors, []);
    await p.context().close();
  });
  test(`${dev}: lock a semester: it stays put when another class moves, and nothing in it can move`, async () => {
    const p = await page({ laptop });
    await toPlan(p, laptop);
    const before = await plan(p), sem = before[1];
    await p.click(`[data-lock="${sem.term}"]`);
    let now = await plan(p);
    assert.equal(now[1].locked, true);
    assert.deepEqual(now.map((s) => s.items), before.map((s) => s.items), 'locking changes nothing');
    // a class in it: every other semester is refused
    await p.click(`.sem li[data-item="${sem.items[0]}"]`);
    await p.click('#clsDlg[open] [data-move]');
    assert.equal(await p.$$eval('#moveList button:not(:disabled)', (l) => l.length), 1);
    await shot(p, `lock-sheet-${dev}`);
    await p.click('#moveDlg button.ok');
    await p.click('#clsDlg .row button.ok');
    // survives a reload
    await p.reload();
    await p.waitForSelector('.sem');
    now = await plan(p);
    assert.deepEqual(now[1], { ...sem, locked: true });
    // Explore shows nothing personal: no lock, no Move
    if (laptop) {
      await p.click('#exploreBtn');
      assert.equal(await p.$('.sem-lock'), null);
      await p.click('#exploreBtn');
    }
    await p.click(`[data-lock="${sem.term}"]`);
    assert.equal((await plan(p))[1].locked, false);
    assert.deepEqual(p.errors, []);
    await p.context().close();
  });
}
