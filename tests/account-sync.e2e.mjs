// Two signed-in devices against the real Firestore SDK (headless WebKit, emulators only, claude-test): a page closed in the
// middle of a save, no connection, both editing at once. The cases are tests/account-sync.test.mjs's. Not part of the plain suite:
//   serve the repo, then: APP_URL=... firebase emulators:exec --only auth,firestore --project smart-advisor-th "node tests/account-sync.e2e.mjs"
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';

const { webkit, devices } = createRequire(join(homedir(), '.claude/tools/'))('playwright');
const APP = process.env.APP_URL || 'http://localhost:8137/';
const DOC = 'http://127.0.0.1:8086/v1/projects/smart-advisor-th/databases/(default)/documents/users/';
const browser = await webkit.launch({ headless: true });
after(() => browser.close());
const KEY = 'smart-advisor:v1', OWNER = 'smart-advisor:owner', EE = 'electrical-engineering-bs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 12000) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await sleep(150); } }

async function device(sub) {
  const ctx = await browser.newContext({ ...devices['iPhone 15'], serviceWorkers: 'block' });
  await ctx.addInitScript(([k, v]) => { if (location.protocol !== 'about:' && !localStorage.getItem(k)) localStorage.setItem(k, v); }, [KEY, JSON.stringify({ plan: { programs: [EE], catalogYear: null }, done: {}, grades: {}, settings: { max: 16, grades: true } })]);
  const p = await ctx.newPage();
  await p.goto(APP + '?emu');
  await p.waitForFunction(() => window.__saEmuSignIn);
  await p.evaluate((s) => window.__saEmuSignIn(s, `${s}@example.com`, 'Claude Test'), sub);
  await p.waitForFunction(() => document.getElementById('profile').classList.contains('in'));
  await until(() => clean(p));
  return p;
}
const state = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), KEY);
const owner = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k)), OWNER);
const clean = async (p) => { const o = await owner(p); return o && !o.dirty && o; };
const taken = async (p) => [...((await state(p)).done?.[EE] || [])].sort();
const remote = async (uid) => {
  const r = await fetch(DOC + uid, { headers: { authorization: 'Bearer owner' } });
  if (!r.ok) return null;
  const f = (await r.json()).fields;
  return { taken: (f.taken.arrayValue.values || []).map((v) => v.stringValue).sort(), max: +f.settings.mapValue.fields.max.integerValue };
};
async function max(p, n) {
  await p.click('#hmGo [data-go="flow"]');
  await p.click('#fpSeg [data-v="plan"]');
  await p.selectOption('#setMax', String(n));
  await p.click('#back');
  await p.waitForSelector('#main[data-tab="home"]');
}
async function tap(p, id) {
  await p.evaluate((i) => { if (document.querySelector('#main').dataset.tab !== 'flow') document.querySelector('#hmGo [data-go="flow"]').click(); }, id);
  await p.waitForSelector(`.box[data-id="${id}"]`);
  await p.evaluate((i) => document.querySelector(`.box[data-id="${i}"]`).click(), id);
  await p.waitForSelector('#clsDlg[open]');
  await p.evaluate(() => { document.querySelector('#clsTaken').click(); document.querySelector('#clsDlg').close(); });
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

test('closed in the middle of a save, then the other device edits: the later edits stand', async () => {
  const a = await device('claude-test-sync1'), b = await device('claude-test-sync1'), { uid } = await owner(a);
  await tap(a, 'ENGL 1010');
  await a.goto('about:blank'); // (well inside the 0.8 s pause before a save)
  await sleep(1000);
  const sent = await remote(uid);
  if (!sent.taken.includes('ENGL 1010')) console.log('note: the closing write did not arrive; it must arrive on the reopen');
  await max(b, 18);
  await tap(b, 'MATH 1210');
  assert.ok(await until(async () => { const d = await remote(uid); return d.max === 18 && d.taken.includes('MATH 1210'); }), 'B saved');
  await a.goto(APP + '?emu');
  assert.ok(await until(async () => same(await taken(a), ['ENGL 1010', 'MATH 1210']) && clean(a)), JSON.stringify(await taken(a)));
  await sleep(1500);
  assert.deepEqual(await remote(uid), { taken: ['ENGL 1010', 'MATH 1210'], max: 18 });
  assert.equal((await state(a)).settings.max, 18);
  await a.context().close(); await b.context().close();
});

test('edits made without a connection join what the other device saved', async () => {
  const a = await device('claude-test-sync2'), b = await device('claude-test-sync2'), { uid } = await owner(a);
  await a.context().setOffline(true);
  await tap(a, 'ENGL 1010');
  await sleep(1500);
  assert.equal((await owner(a)).dirty, true);
  await max(b, 18);
  await tap(b, 'MATH 1210');
  assert.ok(await until(async () => (await remote(uid))?.taken.includes('MATH 1210')));
  await a.context().setOffline(false);
  await a.evaluate(() => window.dispatchEvent(new Event('online')));
  assert.ok(await until(async () => same(await remote(uid), { taken: ['ENGL 1010', 'MATH 1210'], max: 18 }), 40000), JSON.stringify(await remote(uid)));
  assert.ok(await until(async () => same(await taken(b), ['ENGL 1010', 'MATH 1210'])));
  assert.ok(await until(async () => same(await taken(a), ['ENGL 1010', 'MATH 1210']) && clean(a)));
  await a.context().close(); await b.context().close();
});

test('both devices edit in the same second: both edits are in the account and on both devices', async () => {
  const a = await device('claude-test-sync3'), b = await device('claude-test-sync3'), { uid } = await owner(a);
  await Promise.all([tap(a, 'ENGL 1010'), tap(b, 'MATH 1210')]);
  assert.ok(await until(async () => same((await remote(uid)).taken, ['ENGL 1010', 'MATH 1210'])), JSON.stringify(await remote(uid)));
  for (const p of [a, b]) assert.ok(await until(async () => same(await taken(p), ['ENGL 1010', 'MATH 1210']) && clean(p)), JSON.stringify(await taken(p)));
  // and it settles: nobody keeps writing
  const at = async () => (await (await fetch(DOC + uid, { headers: { authorization: 'Bearer owner' } })).json()).updateTime;
  const t = await at();
  await sleep(3000);
  assert.equal(await at(), t);
  await a.context().close(); await b.context().close();
});
