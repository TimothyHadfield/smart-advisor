// End-to-end account checks in headless WebKit (Playwright from ~/.claude/tools), against the emulators.
//   1. serve the repo:   python -m http.server 8137 --bind 127.0.0.1
//   2. run:              firebase emulators:exec --only auth,firestore --project smart-advisor-th "node tests/accounts.e2e.mjs"
// Never touches the real project: the page connects to the emulators (?emu on localhost) and signs in
// with an emulator-only Google credential (the real Google popup can't be scripted).
// Also checks the app works as a guest with Firebase blocked. Not part of the plain suite.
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

async function page({ blockFirebase = false } = {}) {
  const ctx = await browser.newContext({ ...devices['iPhone 15'], serviceWorkers: 'block' });
  if (blockFirebase) await ctx.route(/gstatic\.com\/firebasejs/, (r) => r.abort());
  // a guest who picked a program (a first visit has none, so no chart); once per device, so sign-out's clearing shows
  await ctx.addInitScript(() => { if (localStorage.getItem('test:seeded')) return; localStorage.setItem('test:seeded', '1');
    localStorage.setItem('smart-advisor:v1', JSON.stringify({ plan: { programs: ['electrical-engineering-bs'], catalogYear: null }, done: {}, grades: {}, settings: { max: 16, grades: true } })); });
  const p = await ctx.newPage();
  // the app opens on Home (2026-10-22); these checks start on the flowchart, as they did before Home
  { const go = p.goto.bind(p); p.goto = async (...a) => { const r = await go(...a); await p.evaluate(() => { if (document.querySelector('#main')?.dataset.tab === 'home') document.querySelector('#hmGo [data-go="flow"]')?.click(); }); return r; }; }
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(String(e)));
  p.on('console', (m) => { if (m.type() === 'error') p.errors.push(m.text()); });
  return p;
}
const taken = (p) => p.evaluate(() => { const s = JSON.parse(localStorage.getItem('smart-advisor:v1') || '{}'); return Object.values(s.done || {}).flat(); }); // under any program: nothing left means nothing anywhere
// a tap opens the class sheet; Taken is ticked there
async function tap(p, id) {
  if (await p.getAttribute('#main', 'data-tab') !== 'flow') await goTab(p, 'flow');
  await p.click(`.box[data-id="${id}"]`);
  await p.waitForSelector('#clsDlg[open]');
  await p.check('#clsTaken');
  await p.keyboard.press('Escape');
  await p.waitForSelector('#clsDlg[open]', { state: 'detached' });
}
async function remote(uid) {
  const r = await fetch(`${FS}/users/${uid}`, { headers: { authorization: 'Bearer owner' } });
  if (r.status === 404) return null;
  const f = (await r.json()).fields;
  return { taken: (f.taken.arrayValue.values || []).map((v) => v.stringValue), max: +f.settings.mapValue.fields.max.integerValue };
}
async function until(fn, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 150)); }
}

test('Firebase blocked: guest works, saves locally, sheet says sign-in unavailable, no errors', async () => {
  const p = await page({ blockFirebase: true });
  await p.goto(APP);
  await p.waitForSelector('.box[data-id="COMM 1020"]');
  await tap(p, 'COMM 1020');
  assert.deepEqual(await taken(p), ['COMM 1020']);
  await p.waitForTimeout(2000);
  await goTab(p, 'profile');
  assert.equal(await p.textContent('#acctGoogle'), 'Sign-in unavailable offline');
  assert.ok(await p.isDisabled('#acctGoogle'));
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

test('first sign-in merges guest classes into the account; a second device sees it and updates live', async () => {
  // the account already has a class from another device
  const a = await page();
  await a.goto(APP + '?emu');
  await a.waitForFunction(() => window.__saEmuSignIn);
  await a.evaluate(() => window.__saEmuSignIn('claude-test-1', 'claude-test@example.com', 'Claude Test'));
  await a.waitForFunction(() => document.getElementById('profile').classList.contains('in'));
  await tap(a, 'ENGL 1010');
  const uid = await until(() => a.evaluate(() => JSON.parse(localStorage.getItem('smart-advisor:owner'))?.uid));
  assert.deepEqual((await until(async () => { const d = await remote(uid); return d?.taken.length && d; })).taken, ['ENGL 1010']);

  // device B: a guest taps COMM 1020, then signs in -> union
  const b = await page();
  await b.goto(APP + '?emu');
  await b.waitForSelector('.box[data-id="COMM 1020"]');
  await tap(b, 'COMM 1020');
  await b.waitForFunction(() => window.__saEmuSignIn);
  await b.evaluate(() => window.__saEmuSignIn('claude-test-1', 'claude-test@example.com', 'Claude Test'));
  const merged = await until(async () => { const d = await remote(uid); return d?.taken.length === 2 && d; });
  assert.deepEqual(merged.taken.sort(), ['COMM 1020', 'ENGL 1010']);
  assert.deepEqual((await taken(b)).sort(), ['COMM 1020', 'ENGL 1010']);
  // ...and device A got COMM 1020 live, without a reload
  assert.ok(await until(async () => (await taken(a)).includes('COMM 1020')));
  assert.ok(await a.evaluate(() => document.querySelector('.box[data-id="COMM 1020"]').classList.contains('done')));

  // a settings change on A reaches B
  await openGear(a);
  await a.selectOption('#setMax', '12');
  await a.keyboard.press('Escape');
  assert.ok(await until(async () => (await remote(uid))?.max === 12));
  assert.ok(await until(() => b.evaluate(() => JSON.parse(localStorage.getItem('smart-advisor:v1')).settings.max === 12)));

  // the sheet shows who and "Saved"
  await goTab(b, 'profile');
  assert.equal(await b.textContent('#acctEmail'), 'claude-test@example.com');
  assert.equal(await until(() => b.textContent('#acctSyncText').then((t) => t === 'Saved' && t)), 'Saved');

  // sign out on B: this device forgets the classes, the account keeps them
  await b.click('#acctSignOut');
  await b.waitForFunction(() => !document.getElementById('profile').classList.contains('in'));
  assert.deepEqual(await taken(b), []);
  assert.equal(await b.evaluate(() => localStorage.getItem('smart-advisor:owner')), null);
  assert.equal(await b.evaluate(() => document.querySelectorAll('.box.done').length), 0);
  assert.equal((await remote(uid)).taken.length, 2);

  // reload B signed out: still empty. Sign in again: the classes come back
  await b.reload();
  await b.waitForFunction(() => window.__saEmuSignIn);
  assert.deepEqual(await taken(b), []);
  await b.evaluate(() => window.__saEmuSignIn('claude-test-1', 'claude-test@example.com', 'Claude Test'));
  assert.ok(await until(async () => (await taken(b)).length === 2));

  // reload A while signed in: the session resumes and keeps syncing
  await a.reload();
  await a.waitForFunction(() => document.getElementById('profile').classList.contains('in'));
  await tap(a, 'CS 1400');
  assert.ok(await until(async () => (await remote(uid))?.taken.includes('CS 1400')));
  assert.ok(await until(async () => (await taken(b)).includes('CS 1400')));

  // delete the account from B (signed in just now, so no re-auth popup): doc gone, B empty
  await goTab(b, 'profile');
  await b.click('#acctMore');
  await b.click('#acctDelete');
  assert.equal(await b.textContent('#acctDelete'), 'Delete forever');
  await b.click('#acctDelete');
  assert.ok(await until(async () => (await remote(uid)) === null));
  await b.waitForFunction(() => !document.getElementById('profile').classList.contains('in'));
  assert.deepEqual(await taken(b), []);
  // A was signed in to the deleted account: it gets signed out and forgets too (next token refresh;
  // not waited for here)

  // WebKit logs the Firestore channel that a reload cuts off as "access control checks"; harmless
  assert.deepEqual(a.errors.filter((e) => !/auth\/user-token-expired|user-not-found|permission|Firestore\/(Listen|Write)\/channel.*access control/i.test(e)), []);
  assert.deepEqual(b.errors, []);
  await a.context().close();
  await b.context().close();
});

// sections open from Home's rows (2026-10-23: no tab bar): back to Home, then the section's row
// (2026-10-23: no Plan or Profile box on Home. The plan is the Flowchart's "Plan" view on a phone (the Chart | Plan
// switch) and sits beside the chart on a laptop; the profile is the circle's menu, top right)
async function goTab(p, tab) {
  if (await p.getAttribute('#main', 'data-tab') !== 'home') { await p.click('#back'); await p.waitForSelector('#main[data-tab="home"]'); }
  if (tab === 'profile') { await p.click('#profile'); await p.waitForSelector('#pfDlg[open]'); return; }
  const go = tab === 'plan' ? 'flow' : tab;
  await p.click(`#hmGo [data-go="${go}"]`);
  await p.waitForSelector(`#main[data-tab="${go}"]`);
  if (tab === 'plan' && await p.isVisible('#fpSeg')) { await p.click('#fpSeg [data-v="plan"]'); await p.waitForSelector('#main[data-tab="plan"]'); }
}
// the gear (site settings) lives on Home
async function openGear(p) {
  if (await p.getAttribute('#main', 'data-tab') !== 'home') { await p.click('#back'); await p.waitForSelector('#main[data-tab="home"]'); }
  await p.click('#gear');
  await p.waitForSelector('#settings[open]');
}
