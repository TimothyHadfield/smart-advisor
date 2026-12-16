// Report a mistake, end to end in headless WebKit (iPhone 15 and a 1280px laptop), against the Auth and Firestore
// emulators (Auth only for reports.html, the owner's list: a report itself needs no account).
//   1. serve the repo:   python -m http.server 8137 --bind 127.0.0.1
//   2. run:              firebase emulators:exec --only auth,firestore --project smart-advisor-th "node --test tests/report.e2e.mjs"
// Never touches the real project (the page connects to the emulators with ?emu on localhost). Not part of the plain suite.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';

const { webkit, devices } = createRequire(join(homedir(), '.claude/tools/'))('playwright');
const APP = process.env.APP_URL || 'http://localhost:8137/';
const FS = 'http://127.0.0.1:8086/v1/projects/smart-advisor-th/databases/(default)/documents';
const browser = await webkit.launch({ headless: true });
after(() => browser.close());

const EE = 'electrical-engineering-bs';
const SEED = { plan: { programs: [EE, 'mathematics-minor'], catalogYear: null }, done: { [EE]: ['ENGL 1010'] }, grades: {}, settings: { max: 16, grades: true } };
async function page({ laptop = false, blockFirebase = false } = {}) {
  const ctx = await browser.newContext(laptop ? { viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' } : { ...devices['iPhone 15'], serviceWorkers: 'block' });
  if (blockFirebase) await ctx.route(/gstatic\.com\/firebasejs/, (r) => r.abort());
  await ctx.addInitScript((v) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('smart-advisor:v1', v); sessionStorage.setItem('seeded', '1'); } }, JSON.stringify(SEED));
  const p = await ctx.newPage();
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(String(e)));
  await p.goto(APP + '?emu');
  await p.click('#hmGo [data-go="flow"]');
  await p.waitForSelector('#main[data-tab="flow"] .box[data-id="MATH 1210"]');
  return p;
}
// every report in the emulator, as plain objects (the emulator's "owner" token skips the rules)
async function reports() {
  const r = await fetch(`${FS}/reports?pageSize=300`, { headers: { authorization: 'Bearer owner' } });
  const docs = (await r.json()).documents || [];
  return docs.map((d) => Object.fromEntries(Object.entries(d.fields).map(([k, v]) => [k, v.stringValue ?? v.timestampValue])));
}
async function until(fn, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 150)); }
}
const inView = (p, sel) => p.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; });

for (const laptop of [false, true]) {
  test(`${laptop ? 'laptop' : 'phone'}: a class's mistake is reported in two taps, with where the student was and no name`, async () => {
    const p = await page({ laptop });
    await p.click('.box[data-id="MATH 1210"]');
    await p.waitForSelector('#clsDlg[open]');
    assert.ok(await until(() => inView(p, '#clsReport'), 3000), 'Report a mistake shows without opening More or scrolling'); // (the phone's sheet slides up first)
    await p.click('#clsReport'); // tap 1
    await p.waitForSelector('#rptDlg[open]');
    assert.match(await p.textContent('#rptCtx'), /Electrical Engineering.*MATH 1210.*20\d\d-20\d\d/);
    assert.ok(await until(() => inView(p, '#rptSend'), 3000), 'Send is in view');
    assert.equal(await p.evaluate(() => document.activeElement?.id), 'rptText', 'ready to type');
    const words = `Needs MATH 1050 first (${laptop ? 'laptop' : 'phone'} ${Date.now()})`;
    await p.fill('#rptText', words);
    await p.click('#rptSend'); // tap 2
    const got = await until(async () => (await reports()).find((r) => r.text === words));
    assert.ok(got, 'the report reached the database');
    assert.equal(got.programId, `${EE}+mathematics-minor`);
    assert.match(got.program, /^Electrical Engineering, B\.S\..* \+ Mathematics/);
    assert.equal(got.code, 'MATH 1210');
    assert.match(got.title, /Calculus I/);
    assert.match(got.year, /^20\d\d-20\d\d$/);
    assert.equal(got.page, 'flow · class');
    assert.match(got.build, /^20\d\d-\d\d-\d\dT/);
    assert.match(got.at, /^20\d\d-/);
    assert.deepEqual(Object.keys(got).sort(), ['at', 'build', 'code', 'page', 'program', 'programId', 'text', 'title', 'year'], 'nothing else is sent');
    await p.waitForSelector('#rptDlg[open]', { state: 'detached' });
    assert.equal(await p.textContent('#toastText'), 'Sent. Thank you.');
    assert.ok(await p.isVisible('#toast.on'));
    assert.ok(p.url().startsWith(APP), 'never left the site');
    assert.ok(await p.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth), 'no sideways scroll');
    assert.deepEqual(p.errors, []);
    await p.context().close();
  });
}

test('nothing typed is not sent; a second report right away waits', async () => {
  const p = await page();
  const before = (await reports()).length;
  await p.click('#fpSeg [data-v="plan"]');
  await p.click('#sumReport');
  await p.waitForSelector('#rptDlg[open]');
  assert.doesNotMatch(await p.textContent('#rptCtx'), /MATH/, 'the plan\'s report names the program only');
  await p.click('#rptSend');
  assert.equal(await p.textContent('#rptMsg'), 'Type what looks wrong');
  assert.equal((await reports()).length, before);
  const words = `Plan puts a spring-only class in fall ${Date.now()}`;
  await p.fill('#rptText', words);
  await p.click('#rptSend');
  const got = await until(async () => (await reports()).find((r) => r.text === words));
  assert.equal(got?.page, 'plan · plan summary');
  assert.equal(got.code, undefined);
  await p.waitForSelector('#rptDlg[open]', { state: 'detached' });
  // straight away again: held back on this device
  await p.click('#sumReport');
  await p.fill('#rptText', 'again');
  await p.click('#rptSend');
  assert.equal(await p.textContent('#rptMsg'), 'Just sent one. Try again in a moment.');
  assert.ok(await p.$('#rptDlg[open]'), 'the words stay so they can be sent in a moment');
  assert.equal((await reports()).filter((r) => r.text === 'again').length, 0);
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

test('from Settings; Cancel sends nothing', async () => {
  const p = await page();
  const before = (await reports()).length;
  await p.click('#back');
  await p.click('#gear');
  await p.waitForSelector('#settings[open]');
  assert.ok(await inView(p, '#setReport'));
  await p.click('#setReport');
  await p.waitForSelector('#rptDlg[open]');
  assert.equal(await p.$('#settings[open]'), null, 'Settings made way for it');
  await p.fill('#rptText', 'never mind');
  await p.click('#rptCancel');
  await p.waitForSelector('#rptDlg[open]', { state: 'detached' });
  await p.waitForTimeout(500);
  assert.equal((await reports()).length, before);
  assert.equal(await p.getAttribute('#main', 'data-tab'), 'home');
  // reopened: yesterday's words are not still sitting there
  await p.click('#gear');
  await p.click('#setReport');
  assert.equal(await p.inputValue('#rptText'), '');
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

// reports.html: the owner's list. The emulator signs in a made-up Google account with the owner's address
// (the address lives in firestore.rules only); the real account is never used.
test('reports.html: the owner reads and deletes reports; any other sign-in gets nothing', async () => {
  const { readFileSync } = await import('node:fs');
  const OWNER = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8').match(/token\.email == '([^']+)'/)[1];
  const words = `Inbox check ${Date.now()}`;
  const r = await fetch(`${FS.replace('/documents', '/documents:commit')}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ writes: [{
    update: { name: `projects/smart-advisor-th/databases/(default)/documents/reports/inbox${Date.now()}`, fields: { text: { stringValue: words }, program: { stringValue: 'Nursing, B.S.' }, programId: { stringValue: 'nursing-bs' }, code: { stringValue: 'NURS 2300' }, page: { stringValue: 'flow · class' } } },
    updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }], currentDocument: { exists: false } }] }) });
  assert.equal(r.status, 200, 'a signed-out student sent it (through the rules)');

  for (const laptop of [false, true]) {
    const ctx = await browser.newContext(laptop ? { viewport: { width: 1280, height: 800 } } : { ...devices['iPhone 15'] });
    const p = await ctx.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(String(e)));
    await p.goto(APP + 'reports.html?emu');
    await p.waitForFunction(() => window.__saEmuSignIn && document.getElementById('rpState').textContent !== 'Loading…');
    assert.equal(await p.textContent('#rpState'), 'Sign in to read the reports.');
    assert.ok(await p.isVisible('#rpSign'));
    // someone else
    await p.evaluate(() => window.__saEmuSignIn('claude-test-2', 'claude-test@example.com', 'Claude Test'));
    await p.waitForFunction(() => /owner/.test(document.getElementById('rpState').textContent));
    assert.equal(await p.textContent('#rpState'), 'Only the site’s owner can read these. Signed in as claude-test@example.com.');
    assert.equal(await p.$$eval('#rpList li', (l) => l.length), 0);
    await p.click('#rpOut');
    await p.waitForFunction(() => /Sign in/.test(document.getElementById('rpState').textContent));
    // the owner
    await p.evaluate((email) => window.__saEmuSignIn('claude-test-owner', email, 'Site Owner'), OWNER);
    await p.waitForSelector('#rpList li');
    const li = p.locator('#rpList li', { hasText: words });
    assert.match(await li.textContent(), /Nursing, B\.S\. · NURS 2300/);
    assert.equal(await li.locator('a').getAttribute('href'), './?p=nursing-bs');
    assert.match(await p.textContent('#rpState'), /^\d+ reports?/);
    assert.ok(await p.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth), 'no sideways scroll');
    if (laptop) {
      await li.locator('button[data-del]').click();
      assert.equal((await reports()).filter((x) => x.text === words).length, 1, 'one tap does not delete');
      await li.locator('button[data-del]').click();
      assert.ok(await until(async () => !(await reports()).some((x) => x.text === words)), 'the second tap deletes it');
      assert.equal(await p.locator('#rpList li', { hasText: words }).count(), 0);
    }
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

test('database unreachable: says so and keeps the words', async () => {
  const p = await page({ blockFirebase: true });
  await p.click('.box[data-id="MATH 1210"]');
  await p.waitForSelector('#clsDlg[open]');
  await p.click('#clsReport');
  await p.fill('#rptText', 'Wrong credits');
  await p.click('#rptSend');
  await p.waitForFunction(() => document.getElementById('rptMsg').textContent !== '');
  assert.equal(await p.textContent('#rptMsg'), 'Not sent. Check your connection and try again.');
  assert.equal(await p.inputValue('#rptText'), 'Wrong credits');
  assert.equal(await p.evaluate(() => localStorage.getItem('smart-advisor:reports')), null, 'a failed send does not count toward the limit');
  await p.context().close();
});
