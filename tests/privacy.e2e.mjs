// The privacy page and the two ways to delete your data, end to end in headless WebKit (iPhone 15 and a 1280px
// laptop), against the Auth and Firestore emulators.
//   1. serve the repo:   python -m http.server 8137 --bind 127.0.0.1
//   2. run:              firebase emulators:exec --only auth,firestore --project smart-advisor-th "node --test tests/privacy.e2e.mjs"
// Never touches the real project (the page connects to the emulators with ?emu on localhost); the account is a
// made-up claude-test one. Not part of the plain suite.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';

const { webkit, devices } = createRequire(join(homedir(), '.claude/tools/'))('playwright');
const APP = process.env.APP_URL || 'http://localhost:8137/';
const FS = 'http://127.0.0.1:8086/v1/projects/smart-advisor-th/databases/(default)/documents';
const AUTH = 'http://127.0.0.1:9106/identitytoolkit.googleapis.com/v1/projects/smart-advisor-th/accounts:query';
const browser = await webkit.launch({ headless: true });
after(() => browser.close());

const EE = 'electrical-engineering-bs';
const SEED = { plan: { programs: [EE], catalogYear: null }, done: { [EE]: ['ENGL 1010'] }, grades: { [EE]: { 'ENGL 1010': 'A' } }, settings: { max: 16, grades: true } };
async function page({ laptop = false } = {}) {
  const ctx = await browser.newContext(laptop ? { viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' } : { ...devices['iPhone 15'], serviceWorkers: 'block' });
  // once per device, so that what a delete clears stays cleared on the next page
  await ctx.addInitScript((v) => { if (localStorage.getItem('test:seeded')) return; localStorage.setItem('test:seeded', '1'); localStorage.setItem('smart-advisor:v1', v); }, JSON.stringify(SEED));
  const p = await ctx.newPage();
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(String(e)));
  return p;
}
async function until(fn, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 150)); }
}
const inView = (p, sel) => p.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; });
const taken = (p) => p.evaluate(() => { const s = JSON.parse(localStorage.getItem('smart-advisor:v1') || '{}'); return Object.values(s.done || {}).flat(); });
// the audit file the site keeps on the device (js/auditfile.js): put a made-up one there, and look for it
const putAudit = (p) => p.evaluate(() => new Promise((done, fail) => {
  const r = indexedDB.open('smart-advisor-files', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('files');
  r.onerror = () => fail(r.error);
  r.onsuccess = () => { const t = r.result.transaction('files', 'readwrite'); t.objectStore('files').put({ kind: 'text', name: 'Pasted audit.txt', type: 'text/plain', data: 'Claude Test · ENGL 1010 A', saved: new Date().toISOString() }, 'audit'); t.oncomplete = () => { r.result.close(); done(); }; t.onerror = () => fail(t.error); };
}));
const hasAudit = (p) => p.evaluate(async () => {
  if (!(await indexedDB.databases()).some((d) => d.name === 'smart-advisor-files')) return false;
  return new Promise((done) => {
    const r = indexedDB.open('smart-advisor-files', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onerror = () => done(false);
    r.onsuccess = () => { const q = r.result.transaction('files').objectStore('files').get('audit'); q.onsuccess = () => { r.result.close(); done(!!q.result); }; q.onerror = () => done(false); };
  });
});
const remote = async (uid) => (await fetch(`${FS}/users/${uid}`, { headers: { authorization: 'Bearer owner' } })).status !== 404;
// every sign-in the Auth emulator holds, by user id
const signIns = async () => ((await (await fetch(AUTH, { method: 'POST', headers: { authorization: 'Bearer owner', 'content-type': 'application/json' }, body: '{}' })).json()).userInfo || []).map((u) => u.localId);

for (const laptop of [false, true]) {
  test(`${laptop ? 'laptop' : 'phone'}: Privacy opens from Settings and from the account menu, reads as one plain page, and leads back`, async () => {
    const p = await page({ laptop });
    await p.goto(APP);
    await p.click('#gear');
    await p.waitForSelector('#settings[open]');
    assert.ok(await until(() => inView(p, '#settings a[href="privacy.html"]'), 3000), 'the link shows in Settings without scrolling');
    assert.ok(await inView(p, '#setReport'), 'next to Report a mistake');
    await p.keyboard.press('Escape');
    await p.click('#profile');
    await p.waitForSelector('#pfDlg[open]');
    assert.ok(await until(() => inView(p, '#pfDlg a[href="privacy.html"]'), 3000), 'the link shows in the account menu without scrolling');
    await p.click('#pfDlg a[href="privacy.html"]');
    await p.waitForURL(/privacy\.html$/);
    assert.equal(await p.textContent('h1'), 'Privacy');
    assert.ok(await inView(p, '.doc-back'));
    assert.ok(await inView(p, 'h1'));
    assert.ok(await p.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth), 'no sideways scroll');
    const small = await p.evaluate(() => [...document.querySelectorAll('main *')].filter((e) => e.childNodes.length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12).map((e) => e.textContent.slice(0, 30)));
    assert.deepEqual(small, [], 'no text under 12px');
    assert.ok(await p.$eval('#pvErase', (b) => b.getBoundingClientRect().height >= 40), 'the button is big enough to tap');
    await p.click('.doc-back');
    await p.waitForSelector('#main[data-tab="home"]');
    assert.deepEqual(await taken(p), ['ENGL 1010'], 'reading the page changed nothing');
    assert.deepEqual(p.errors, []);
    await p.context().close();
  });
}

test('Delete what’s saved on this device: two taps, then the plan, the audit file and the sign-in are gone from the browser', async () => {
  const p = await page();
  await p.goto(APP);
  await p.waitForSelector('#main[data-tab="home"]');
  await putAudit(p);
  await p.evaluate(() => { localStorage.setItem('smart-advisor:reports', '[1]'); sessionStorage.setItem('smart-advisor:fresh', 'x'); });
  await p.goto(APP + 'privacy.html');
  await p.click('#pvErase');
  assert.equal(await p.textContent('#pvErase'), 'Tap again to delete');
  assert.deepEqual(await taken(p), ['ENGL 1010'], 'one tap deletes nothing');
  assert.equal(await hasAudit(p), true);
  await p.click('#pvErase');
  assert.equal(await until(() => p.textContent('#pvMsg')), 'Deleted from this device.');
  assert.deepEqual(await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('smart-advisor'))), []);
  assert.deepEqual(await p.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('smart-advisor'))), []);
  assert.equal(await hasAudit(p), false, 'the audit file is gone');
  assert.deepEqual(await p.evaluate(async () => (await indexedDB.databases()).map((d) => d.name).filter((n) => /smart-advisor|firebase/.test(n))), []);
  // back on the site: a first visit, nothing kept
  await p.click('.doc-back');
  await p.waitForSelector('#main');
  assert.deepEqual(await taken(p), []);
  // WebKit logs a download that leaving the page cut off as "access control checks"; harmless (accounts.e2e too)
  assert.deepEqual(p.errors.filter((e) => !/due to access control checks/.test(e)), []);
  await p.context().close();
});

test('emulator account: sign out forgets the audit file; Delete account removes the saved plan, the sign-in and this device’s copy', async () => {
  const who = [`claude-test-privacy-${Date.now()}`, `claude-test-${Date.now()}@example.com`, 'Claude Test']; // a new made-up account each run
  const p = await page();
  await p.goto(APP + '?emu');
  await p.waitForFunction(() => window.__saEmuSignIn);
  await p.evaluate((w) => window.__saEmuSignIn(...w), who);
  await p.waitForFunction(() => document.getElementById('profile').classList.contains('in'));
  // (the database's first answer can take 10 s on a busy laptop; the device is the account's only after it)
  const uid = await until(() => p.evaluate(() => JSON.parse(localStorage.getItem('smart-advisor:owner'))?.uid), 30000);
  assert.ok(uid, 'signed in, and the database answered');
  assert.ok(await until(() => remote(uid), 30000), 'the account holds the plan');
  assert.ok((await signIns()).includes(uid));

  // sign out: the device forgets the classes and the audit file; the account keeps its copy
  await putAudit(p);
  await p.click('#profile');
  await p.waitForSelector('#pfDlg[open]');
  await p.click('#acctSignOut');
  await p.waitForFunction(() => !document.getElementById('profile').classList.contains('in'));
  assert.deepEqual(await taken(p), []);
  assert.equal(await until(async () => !(await hasAudit(p))), true, 'signing out removes the audit file from this device');
  assert.equal(await remote(uid), true);

  // sign in again, then Delete account (two taps)
  await p.reload();
  await p.waitForFunction(() => window.__saEmuSignIn);
  await p.evaluate((w) => window.__saEmuSignIn(...w), who);
  await p.waitForFunction(() => document.getElementById('profile').classList.contains('in'));
  assert.ok(await until(async () => (await taken(p)).includes('ENGL 1010'), 30000), 'the plan came back from the account');
  await putAudit(p);
  await p.click('#profile');
  await p.waitForSelector('#pfDlg[open]');
  await p.click('#acctMore');
  await p.click('#acctDelete');
  assert.equal(await p.textContent('#acctDelete'), 'Delete forever');
  await p.click('#acctDelete');
  assert.ok(await until(async () => !(await remote(uid)), 30000), 'the saved plan is gone from the database');
  await p.waitForFunction(() => !document.getElementById('profile').classList.contains('in'));
  assert.ok(await until(async () => !(await signIns()).includes(uid)), 'the sign-in is gone');
  assert.deepEqual(await taken(p), [], 'this device is cleared');
  assert.equal(await p.evaluate(() => localStorage.getItem('smart-advisor:owner')), null);
  assert.equal(await until(async () => !(await hasAudit(p))), true, 'the audit file is gone from this device');
  assert.deepEqual(p.errors, []);
  await p.context().close();
});
