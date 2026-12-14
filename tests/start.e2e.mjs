// Starting out, end to end (headless WebKit as an iPhone 15): Home's first questions, the sheet per kind of
// student, Compare majors, and the class panel they lead to.
//   APP_URL=http://127.0.0.1:8137/ node --test tests/start.e2e.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';

const { webkit, devices } = createRequire(join(homedir(), '.claude/tools/'))('playwright');
const APP = process.env.APP_URL || 'http://localhost:8137/';
const browser = await webkit.launch({ headless: true });
after(() => browser.close());
const KEY = 'smart-advisor:v1', EE = 'electrical-engineering-bs';
const saved = (intro, programs = [EE]) => ({ plan: { programs, catalogYear: null }, done: {}, grades: {}, settings: { max: 16, summers: false, start: null, grades: true, intro } });

async function page(state, ready) {
  const ctx = await browser.newContext({ ...devices['iPhone 15'], serviceWorkers: 'block' });
  await ctx.route(/gstatic\.com\/firebasejs/, (r) => r.abort());
  if (state) await ctx.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, [KEY, JSON.stringify(state)]);
  const p = await ctx.newPage();
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(String(e)));
  await p.goto(APP);
  await p.waitForSelector(ready, { timeout: 20000 });
  return p;
}
const done = async (p) => { assert.deepEqual(p.errors, []); await p.context().close(); };
const state = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), KEY);
const text = (p, s) => p.textContent(s);

test('a high schooler picks a major, then sees the AP exams and CE classes that count', async () => {
  const p = await page(null, '.st-who');
  await p.click('.st-who [data-who="hs"]');
  assert.equal((await state(p)).settings.intro.who, 'hs');
  await p.click('#hmFacts [data-pick]');
  await p.click(`#pickList button[data-id="${EE}"]`);
  await p.click('#pick .ok');
  await p.click('.hm-next button');
  await p.waitForSelector('#stList .st-row');
  assert.match(await text(p, '#stList'), /Calculus AB\s*MATH 1210/);
  assert.doesNotMatch(await text(p, '#stList'), /Subscore/);
  await p.click('#stKind [data-k="ce"]');
  await p.waitForFunction(() => /PHYS|ENGL 1010 Introduction/.test(document.querySelector('#stList').textContent));
  assert.ok(await p.$('#stSrc a[href*="uvu.edu"]'), 'links UVU’s list');
  await done(p);
});

test('a transfer student adds only the classes UVU’s guide is sure about', async () => {
  const p = await page(saved({ who: 'transfer' }), '.hm-next button');
  await p.click('.hm-next button');
  await p.waitForFunction(() => document.querySelector('#stSchool').options.length > 5);
  await p.selectOption('#stSchool', 'slcc');
  await p.fill('#stCodes', 'MATH 1210, ENGL 1010, MATH 1050, ACCT 1110, ZZZ 1234');
  await p.waitForFunction(() => document.querySelectorAll('#stList .st-row').length === 5);
  assert.deepEqual(await p.$$eval('#stList em', (l) => l.map((x) => x.textContent)), ['Counts', 'Counts', 'Ask', 'Elective', 'Ask']);
  assert.equal(await text(p, '#stAct'), 'Add 2 to my classes');
  await p.click('#stAct');
  const s = await state(p);
  assert.deepEqual([...s.done[EE]].sort(), ['ENGL 1010', 'MATH 1210']);
  assert.equal(s.grades[EE]['MATH 1210'], 'TR');
  await done(p);
});

test('not sure: compare majors, see what they share, choose one', async () => {
  const p = await page(null, '.st-maj');
  await p.click('[data-st="compare"]');
  await p.waitForSelector('#cmpList button[data-id]');
  assert.equal(await p.isDisabled('#cmpGo'), true);
  for (const id of [EE, 'computer-science-bs']) await p.click(`#cmpList button[data-id="${id}"]`);
  await p.click('#cmpGo');
  await p.waitForSelector('#cmpList [data-choose]');
  assert.match(await text(p, '#cmpList'), /Counts in both.*MATH 1210/s);
  await p.click('#cmpList [data-choose="computer-science-bs"]');
  await p.waitForFunction(() => /Computer Science/.test(document.querySelector('#hmFacts').textContent));
  assert.deepEqual((await state(p)).plan.programs, ['computer-science-bs']);
  await done(p);
});

test('a current student with no major yet can open the audit import, and a junk audit can’t be applied', async () => {
  const p = await page(saved({ who: 'current' }, []), '.st-up');
  await p.click('.st-up');
  await p.waitForSelector('#importDlg[open]');
  await p.fill('#impText', 'Catalog year 2026-2027\nENGL 1010 Intro to Writing A 3 Fall 2025');
  await p.click('#impGo');
  await p.waitForSelector('#impStep2:not([hidden])');
  assert.equal(await p.isDisabled('#impGo'), true);
  await done(p);
});

test('Starting out stays reachable from the account menu', async () => {
  const p = await page(saved(undefined), '.hm-prog');
  assert.equal(await p.$('.hm-next'), null, 'nobody who skipped the question gets a new line on Home');
  await p.click('#profile');
  await p.click('#pfDlg [data-st="sheet"]');
  await p.waitForSelector('#stDlg[open] .st-row');
  assert.match(await text(p, '#stList'), /Don’t put these off.*MATH 1080/s);
  await done(p);
});
