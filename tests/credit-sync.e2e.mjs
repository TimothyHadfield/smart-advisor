// Outside credit in a signed-in account (headless WebKit, emulators only, claude-test). Not part of the plain suite:
//   serve the repo, then: APP_URL=... firebase emulators:exec --only auth,firestore --project smart-advisor-th "node tests/credit-sync.e2e.mjs"
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';

const { webkit, devices } = createRequire(join(homedir(), '.claude/tools/'))('playwright');
const APP = process.env.APP_URL || 'http://localhost:8137/';
const DOC = 'http://127.0.0.1:8086/v1/projects/smart-advisor-th/databases/(default)/documents/users/';
const OWN = { authorization: 'Bearer owner', 'content-type': 'application/json' };
const browser = await webkit.launch({ headless: true });
after(() => browser.close());
const KEY = 'smart-advisor:v1', CS = 'computer-science-bs';
async function until(fn, ms = 10000) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 150)); } }
async function device(sub = 'claude-test-credit', signIn = true) {
  const ctx = await browser.newContext({ ...devices['iPhone 15'], serviceWorkers: 'block' });
  await ctx.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [KEY, JSON.stringify({ plan: { programs: [CS], catalogYear: null }, done: {}, grades: {}, settings: { max: 16, grades: true } })]);
  const p = await ctx.newPage();
  await p.goto(APP + '?emu');
  await p.waitForFunction(() => window.__saEmuSignIn);
  if (!signIn) return p;
  await p.evaluate((s) => window.__saEmuSignIn(s, `${s}@example.com`, 'Claude Test'), sub); // (the emulator links one email to one account)
  await p.waitForFunction(() => document.getElementById('profile').classList.contains('in'));
  return p;
}
const state = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), KEY);
const scores = async (p) => ((await state(p)).settings?.credit || []).map((e) => `${e.id} ${e.s}`);
const has = (p, list) => until(async () => JSON.stringify(await scores(p)) === JSON.stringify(list));
const uidOf = (p) => until(() => p.evaluate(() => JSON.parse(localStorage.getItem('smart-advisor:owner'))?.uid));
const doc = async (uid) => { const r = await fetch(DOC + uid, { headers: OWN }); return r.ok ? r.json() : null; };
const list = (v) => v && (v.values || []).map((x) => x.mapValue.fields.id.stringValue); // null: the account has no list
const remote = async (uid) => list((await doc(uid))?.fields.settings.mapValue.fields.credit?.arrayValue ?? null);
const open = async (p) => { await p.click('#profile'); await p.click('#pfCredit'); await p.waitForFunction(() => document.querySelector('#crDlg').open && !/Loading/.test(document.querySelector('#crList').textContent)); };
async function add(p, id, s) { await open(p); await p.click('#crAdd'); await p.click(`#crList [data-exam="${id}"]`); await p.click(`#crList [data-score="${s}"]`); await p.click('#crDlg .ok'); }
async function del(p, id) { await open(p); await p.click(`#crList [data-del="${id}"]`); await p.click('#crDlg .ok'); }
// what a build from before outside credit saves: the whole doc, without the scores
async function olderClient(uid) {
  const d = await doc(uid);
  delete d.fields.settings.mapValue.fields.credit;
  d.fields.settings.mapValue.fields.max = { integerValue: '12' };
  d.fields.updatedAt = { timestampValue: new Date().toISOString() };
  const r = await fetch(DOC + uid, { method: 'PATCH', headers: OWN, body: JSON.stringify({ fields: d.fields }) });
  assert.ok(r.ok, await r.text());
}

test('added on one device, shown on the other; removed; emptied; an older build doesn’t erase it', async () => {
  const a = await device(), uid = await uidOf(a), b = await device();
  await uidOf(b);
  await add(a, 'AP Calculus BC', 4);
  assert.ok(await has(b, ['AP Calculus BC 4']), 'B gets it');
  await b.click('#hmGo [data-go="flow"]');
  assert.ok(await until(() => b.evaluate(() => document.querySelector('.box[data-id="MATH 1210"]')?.classList.contains('done'))), 'B counts it');
  await b.click('#back');
  await add(b, 'AP Psychology', 3);
  assert.ok(await has(a, ['AP Calculus BC 4', 'AP Psychology 3']), 'A gets B’s');
  await del(a, 'AP Calculus BC');
  assert.ok(await has(b, ['AP Psychology 3']), 'removed on B');
  // never classes
  for (const p of [a, b]) assert.deepEqual(Object.values((await state(p)).done || {}).flat(), []);
  assert.deepEqual((await doc(uid)).fields.taken.arrayValue.values || [], []);

  // an older build saves the doc while both are open
  await until(async () => (await remote(uid))?.join() === 'AP Psychology');
  await new Promise((r) => setTimeout(r, 1500));
  await olderClient(uid);
  assert.ok(await until(async () => (await state(a)).settings.max === 12), 'A got the older build’s change');
  assert.deepEqual(await scores(a), ['AP Psychology 3']);
  assert.ok(await until(async () => (await remote(uid))?.join() === 'AP Psychology'), 'back in the account');
  // ...and while both are closed: the next open puts it back
  await new Promise((r) => setTimeout(r, 2000));
  await b.context().close();
  await a.goto('about:blank');
  await olderClient(uid);
  await a.goto(APP + '?emu');
  assert.ok(await until(async () => (await remote(uid))?.join() === 'AP Psychology'), 'back after a reopen');
  assert.deepEqual(await scores(a), ['AP Psychology 3']);

  // the last one removed: empty on the other device too
  const c = await device();
  assert.ok(await has(c, ['AP Psychology 3']), 'a new device gets it');
  await del(a, 'AP Psychology');
  assert.ok(await until(async () => Array.isArray((await state(c)).settings.credit) && !(await scores(c)).length), 'emptied on C');
  assert.deepEqual(await remote(uid) ?? [], []);
  await a.context().close();
  await c.context().close();
});

test('the credit file arrives 10 s late: taps meanwhile save only what was tapped, then it counts', async () => {
  const a = await device(), uid = await uidOf(a);
  await add(a, 'AP Calculus BC', 4);
  await until(async () => (await remote(uid))?.join() === 'AP Calculus BC');
  // B is signed out and on the flowchart; signing in brings the scores, then the file is slow
  const ctx = await browser.newContext({ ...devices['iPhone 15'], serviceWorkers: 'block' });
  await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify({ plan: { programs: [CS], catalogYear: null }, done: {}, grades: {}, settings: { max: 16, grades: true } })]);
  let asked = false;
  await ctx.route(/outside-credit\.json/, async (r) => { asked = true; await new Promise((ok) => setTimeout(ok, 10000)); await r.continue(); });
  const b = await ctx.newPage();
  await b.goto(APP + '?emu');
  await b.waitForFunction(() => window.__saEmuSignIn);
  await b.click('#hmGo [data-go="flow"]');
  await b.waitForSelector('.box[data-id="MATH 1210"]');
  await b.evaluate(() => window.__saEmuSignIn('claude-test-credit', 'claude-test-credit@example.com', 'Claude Test'));
  assert.ok(await until(() => asked));
  const tap = async (id, sheet) => {
    await b.evaluate((i) => document.querySelector(`.box[data-id="${i}"]`).click(), id);
    if (sheet) { await b.waitForFunction(() => document.querySelector('#clsDlg').open); await b.evaluate(() => { document.querySelector('#clsTaken').click(); document.querySelector('#clsDlg').close(); }); }
  };
  assert.ok(await until(() => b.evaluate(() => /Outside credit didn’t load/.test(document.querySelector('#main').textContent))), 'says it isn’t counted');
  await tap('ENGL 1010', true);
  await b.click('#exploreBtn');
  await tap('CS 2300', false);
  await b.click('#exploreBtn');
  const check = async () => {
    const s = await state(b);
    assert.deepEqual(s.done[CS], ['ENGL 1010']);
    assert.ok(!/MATH 12[12]0|credit:/.test(JSON.stringify([s.done, s.settings.hypo])), JSON.stringify(s.settings.hypo));
  };
  await check();
  assert.ok(await until(() => b.evaluate(() => document.querySelector('.box[data-id="MATH 1210"]').classList.contains('done')), 15000), 'counted once it arrives');
  assert.ok(!(await b.evaluate(() => !!document.querySelector('#crMissing'))));
  await check();
  await b.click('#exploreBtn'); await tap('CS 2300', false); await b.click('#exploreBtn');
  await check();
  await tap('ENGL 1010', true); // untick and tick again with the scores laid over
  await tap('ENGL 1010', true);
  await check();
  await ctx.close();
  await a.context().close();
});

// first sign-in on a device with a guest's scores: both lists, the account's score for the same exam
for (const [name, account, want] of [['account scores', [['AP Calculus BC', 4], ['AP Biology', 3]], ['AP Calculus BC 4', 'AP Biology 3', 'AP Psychology 3']], ['an emptied account list', [], ['AP Calculus BC 3', 'AP Psychology 3']]]) {
  test(`guest scores on A, ${name} on B: A signs in and keeps both`, async () => {
    const sub = 'claude-test-credit-' + (account.length ? 'both' : 'empty');
    const b = await device(sub), uid = await uidOf(b);
    for (const [id, s] of account) await add(b, id, s);
    if (!account.length) { await add(b, 'AP Biology', 3); await del(b, 'AP Biology'); }
    assert.ok(await until(async () => { const r = await remote(uid); return r && r.length === account.length; }), 'saved');
    if (!account.length) assert.ok(await until(async () => Array.isArray((await state(b)).settings.credit)));
    const a = await device(sub, false);
    await add(a, 'AP Calculus BC', 3);
    await add(a, 'AP Psychology', 3);
    await a.evaluate((s) => window.__saEmuSignIn(s, `${s}@example.com`, 'Claude Test'), sub);
    assert.equal(await uidOf(a), uid);
    for (const p of [a, b]) assert.ok(await has(p, want), JSON.stringify(await scores(p)));
    assert.deepEqual(await remote(uid), want.map((w) => w.replace(/ \d$/, '')));
    // removal still spreads
    await del(a, 'AP Psychology');
    assert.ok(await has(b, want.slice(0, -1)), 'removed on B');
    await a.context().close();
    await b.context().close();
  });
}
