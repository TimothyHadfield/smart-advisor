// A brand-new student chooses classes for the semesters ahead (headless WebKit phone + laptop, clock pinned).
//   APP_URL=... node --test tests/picks.e2e.mjs   (SHOTS=<dir> saves screenshots)
// Both from the new-user test of 2026-12-30: the Schedule left out every row that isn't one fixed class, and choosing
// a class for a planned Gen Ed row marked it taken.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';

const { webkit, devices } = createRequire(join(homedir(), '.claude/tools/'))('playwright');
const APP = process.env.APP_URL || 'http://localhost:8137/';
const browser = await webkit.launch({ headless: true });
after(() => browser.close());
const KEY = 'smart-advisor:v1', PSY = 'psychology-bs';
const NEW = (p = PSY, done = []) => ({ plan: { programs: [p], catalogYear: null }, done: { [p]: done }, grades: {}, settings: { max: 16, summers: false, start: null, grades: true } });

async function page(saved, desktop = false) {
  const ctx = await browser.newContext(desktop ? { viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' } : { ...devices['iPhone 15'], viewport: { width: 393, height: 659 }, serviceWorkers: 'block' });
  await ctx.route(/gstatic\.com\/firebasejs|firestore\.googleapis/, (r) => r.abort());
  await ctx.addInitScript(() => { const T = new Date('2026-12-30T12:00:00').getTime(), D = Date; globalThis.Date = class extends D { constructor(...a) { super(...(a.length ? a : [T])); } static now() { return T; } }; });
  await ctx.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, [KEY, JSON.stringify(saved)]);
  const p = await ctx.newPage();
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(String(e)));
  await p.goto(APP);
  await ready(p);
  return p;
}
const ready = (p) => p.waitForFunction(() => /\d/.test(document.querySelector('#hmGoSched')?.textContent || ''));
const go = async (p, tab) => { await p.click(`#hmGo [data-go="${tab}"]`); await p.waitForSelector(`#main[data-tab="${tab}"]`); };
const stored = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
const SHOTS = process.env.SHOTS;
const shot = (p, n) => (SHOTS ? p.waitForTimeout(350).then(() => p.screenshot({ path: `${SHOTS}/${n}.png` })) : null);
const plan = (p) => p.$$eval('#sems .sem', (l) => l.map((s) => ({ term: s.querySelector('.sem-go').textContent, cr: +s.querySelector('h3 > span').textContent, rows: [...s.querySelectorAll('li')].map((x) => [x.dataset.item, x.firstElementChild.textContent, +x.lastElementChild.textContent]) })));
const sum = (p) => p.$eval('#sum', (e) => /(\d+) credits · \d+ semesters/.exec(e.textContent)[0]);
// the first class of the open list with nothing in the way (one that needs another class says so and closes the list)
const chooseFree = async (p, reopen) => {
  const codes = await p.$$eval('#geList button[data-code]', (l) => l.map((b) => b.dataset.code));
  for (const c of codes.slice(0, 12)) {
    if (!await p.$('#geDlg[open]')) { await reopen(); await p.waitForSelector('#geDlg[open]'); }
    await p.click(`#geList button[data-code="${c}"]`);
    const said = await p.$eval('#toastText', (e) => e.textContent);
    if (!said.startsWith(`${c} needs `)) return c;
  }
  throw new Error('every class of the list needs another one');
};
const planTab = async (p, desktop) => { if (!desktop) { const b = p.locator('button', { hasText: /^Plan$/ }).first(); if (await b.isVisible()) await b.click(); } };
const back = async (p) => { for (let i = 0; i < 4 && await p.evaluate(() => document.querySelector('#main').dataset.tab !== 'home'); i++) { await p.goBack(); await p.waitForTimeout(150); } };

for (const desktop of [false, true]) test(`${desktop ? 'laptop' : 'phone'}: a planned Gen Ed choice stays planned, shows on the Schedule, and can be undone`, async () => {
  const n = desktop ? 'laptop' : 'phone', p = await page(NEW(), desktop);
  await go(p, 'flow');
  await planTab(p, desktop);
  const before = await plan(p), total = await sum(p);
  const sem = before[0], row = sem.rows.find((r) => /social|humanities|arts/i.test(r[1])) || sem.rows.find((r) => /elective|class/i.test(r[1]));
  assert.ok(row, JSON.stringify(sem));
  await p.click(`#sems li[data-item="${row[0]}"]`);
  await p.waitForSelector('#clsDlg[open]');
  await p.click('#clsPick');
  await p.waitForSelector('#geDlg[open]');
  const code = await chooseFree(p, () => p.click('#clsPick'));
  await p.waitForSelector('#geDlg:not([open])', { state: 'attached' });
  // planned, not taken: nothing in the taken classes, the credits and semesters as they were
  assert.deepEqual((await stored(p)).done[PSY], []);
  assert.equal(await sum(p), total);
  const now = await plan(p);
  assert.deepEqual(now.map((s) => [s.term, s.cr]), before.map((s) => [s.term, s.cr]));
  assert.notEqual(now[0].rows.find((r) => r[0] === row[0])[1], row[1], 'the row names the class');
  // the class sheet says so, and Taken is still its own, off, switch
  assert.match(await p.$eval('#clsFacts', (e) => e.innerText), new RegExp(`Planned[^]*${code}`));
  assert.equal(await p.$eval('#clsTaken', (e) => e.checked), false);
  assert.match(await p.$eval('#clsPick', (e) => e.textContent), /^Change the class/);
  assert.equal(await p.$eval('#toastText', (e) => e.textContent), `${code} planned for ${sem.term}`);
  await shot(p, `sheet-${n}`);
  await p.reload(); await p.waitForSelector('#sems li');
  assert.equal((await plan(p))[0].rows.find((r) => r[0] === row[0])[1], now[0].rows.find((r) => r[0] === row[0])[1], 'kept after a reload');

  // the Schedule: every row of the semester is there, the chosen class as a class, the others to choose
  await back(p);
  await go(p, 'sched');
  await p.waitForSelector('#scList .sc-open');
  const seen = await p.$$eval('#scList button.sc-row', (l) => l.map((b) => [b.dataset.row || '', b.innerText]));
  assert.equal(seen.length, sem.rows.length, JSON.stringify(seen));
  assert.ok(seen.some(([r, t]) => !r && t.includes(code)));
  const open = seen.filter(([r]) => r);
  assert.ok(open.length);
  for (const [r, t] of open) { const it = sem.rows.find((x) => x[0] === r); assert.ok(t.includes(it[1]) && t.includes(`${it[2]} cr`) && t.includes('Choose a class'), t); }
  const line = await p.$eval('#scList .sc-open', (e) => e.innerText);
  const m = /^(\d+) of (\d+) classes chosen · ([\d.]+) of ([\d.]+) cr$/.exec(line);
  assert.ok(m, line);
  assert.equal(+m[2], sem.rows.length); assert.equal(+m[2] - +m[1], open.length); assert.equal(+m[4], sem.cr);
  assert.ok(await p.$eval('#scList .sc-open', (e) => e.getBoundingClientRect().bottom < innerHeight), 'seen without scrolling');
  await shot(p, `sched-${n}`);
  // choose one more from here; it joins the classes
  const list = [];
  for (const [r] of open) {
    await p.click(`#scList button[data-row="${r}"]`);
    await p.waitForSelector('dialog[open]');
    if (await p.$('#geDlg[open]')) { list.push(r); break; }
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  }
  if (list.length) {
    await p.click('#geList button[data-code]');
    await p.waitForTimeout(300);
    if (!/ needs /.test(await p.$eval('#toastText', (e) => e.textContent))) assert.equal(await p.$(`#scList button[data-row="${list[0]}"]`), null);
    assert.deepEqual((await stored(p)).done[PSY], []);
  }
  // un-pick from the Schedule: the row is back
  await p.locator('#scList button[data-i]', { hasText: code }).click();
  await p.waitForSelector('#secDlg[open]');
  await p.click('#secRemove');
  await p.waitForSelector(`#scList button[data-row="${row[0]}"]`);
  assert.equal(await p.$eval('#scList .sc-open', (e) => +e.innerText.split(' of ')[1].split(' ')[0]), sem.rows.length);
  // Undo brings it back; Remove in the list sheet lets go of it
  await p.click('#toastUndo');
  await p.waitForSelector(`#scList button[data-row="${row[0]}"]`, { state: 'detached' });
  await back(p); await go(p, 'flow'); await planTab(p, desktop);
  await p.click(`#sems li[data-item="${row[0]}"]`);
  await p.click('#clsPick');
  assert.equal(await p.$eval('#geUntake', (b) => b.textContent), 'Remove');
  await shot(p, `list-${n}`);
  await p.click('#geUntake');
  await p.waitForFunction((t) => /Choose a class/.test(document.querySelector('#clsPick').textContent), null);
  assert.equal((await plan(p))[0].rows.find((r) => r[0] === row[0])[1], row[1]);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

test('marking the chosen class taken is a separate step and keeps which class it was', async () => {
  const p = await page(NEW(), true);
  await go(p, 'flow');
  const box = await p.$$eval('#boxes .box.has-list', (l) => l.map((b) => b.dataset.id));
  let id = null;
  for (const b of box) if (/^ph:/.test(b)) { id = b; break; }
  await p.click(`#boxes .box[data-id="${id}"] .gl`);
  await p.waitForSelector('#geDlg[open]');
  const code = await p.$eval('#geList button[data-code]', (b) => b.dataset.code);
  await p.click(`#geList button[data-code="${code}"]`);
  assert.deepEqual((await stored(p)).done[PSY], []);
  assert.equal(await p.$eval(`#boxes .box[data-id="${id}"]`, (e) => e.classList.contains('done')), false);
  await p.click(`#boxes .box[data-id="${id}"] b`);
  await p.waitForSelector('#clsDlg[open]:not(.peek)');
  await p.evaluate(() => document.querySelector('#clsTaken').click());
  assert.deepEqual((await stored(p)).done[PSY].sort(), [id, `${id}=${code}`].sort());
  // off again: planned as before
  await p.evaluate(() => document.querySelector('#clsTaken').click());
  assert.deepEqual((await stored(p)).done[PSY], []);
  assert.match(await p.$eval(`#boxes .box[data-id="${id}"] .pk`, (e) => e.textContent), new RegExp(code));
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

test('someone whose planned choice was already marked taken: nothing changes by itself, Untake undoes it', async () => {
  const p = await page(NEW(PSY, []), true);
  await go(p, 'flow');
  const id = await p.$eval('#boxes .box.has-list[data-id^="ph:"]', (b) => b.dataset.id);
  await p.evaluate(([k, i, m]) => { const s = JSON.parse(localStorage.getItem(k)); s.done[m] = [i, `${i}=HUM 1010`]; localStorage.setItem(k, JSON.stringify(s)); }, [KEY, id, PSY]);
  await p.reload(); await p.waitForSelector(`#boxes .box.done[data-id="${id}"]`);
  assert.deepEqual((await stored(p)).done[PSY], [id, `${id}=HUM 1010`]);
  await p.click(`#boxes .box[data-id="${id}"] b`); // (a taken box: its details, then its list, as before)
  await p.waitForSelector('#clsDlg[open]:not(.peek)');
  await p.click('#clsPick');
  await p.waitForSelector('#geDlg[open]');
  assert.equal(await p.$eval('#geUntake', (b) => b.textContent), 'Untake');
  await p.click('#geUntake');
  assert.deepEqual((await stored(p)).done[PSY], []);
  await p.context().close();
});

test('an elective list: a choice is planned, not taken; a class that needs one not planned yet says so', async () => {
  const p = await page(NEW('computer-science-bs'), true);
  await go(p, 'flow');
  await p.waitForSelector('.gframe.listed');
  const id = await p.$eval('.gframe.listed', (b) => b.dataset.gf), list = () => p.click(`.gframe[data-gf="${id}"] > b`);
  await list();
  await p.waitForSelector('#geDlg[open]');
  const codes = await p.$$eval('#geList button[data-code]', (l) => l.map((b) => b.dataset.code));
  for (const c of codes.slice(0, 6)) {
    if (!await p.$('#geDlg[open]')) { await list(); await p.waitForSelector('#geDlg[open]'); }
    await p.click(`#geList button[data-code="${c}"]`);
    const said = await p.$eval('#toastText', (e) => e.textContent);
    assert.match(said, / planned for (Spring|Fall|Summer) \d{4}$| needs /);
  }
  const s = await stored(p);
  assert.deepEqual(s.done['computer-science-bs'], []);
  assert.ok(Object.keys(s.settings.intro.picks['computer-science-bs']).length);
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

test('"Rated easiest" never offers a new student Intermediate ASL', async () => {
  const p = await page(NEW(), true);
  await go(p, 'flow');
  const li = p.locator('#sems li', { hasText: 'Humanities' }).first();
  await li.click();
  await p.waitForSelector('#clsFacts .ez');
  const t = await p.$eval('#clsFacts .ez', (e) => e.innerText);
  assert.doesNotMatch(t, /2020G/);
  await p.context().close();
});
