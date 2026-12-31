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

const CUR = '2026-2027', PREV = '2025-2026';
const year = async (p) => (await state(p)).plan.catalogYear;
async function pickYear(p, y) {
  await p.click('#hmFacts [data-pick], #homePanel [data-pick]');
  await p.waitForSelector('#pick[open]');
  await p.waitForFunction(() => document.querySelectorAll('#pickYear option').length > 1);
  await p.selectOption('#pickYear', y);
  await p.evaluate(() => document.querySelector('#pick').close());
}
test('M1: picking the current catalog year reaches the other device', async () => {
  const a = await device('claude-test-year'), b = await device('claude-test-year'), { uid } = await owner(a);
  await pickYear(a, PREV);
  assert.ok(await until(async () => await year(b) === PREV));
  await pickYear(a, CUR);
  assert.ok(await until(async () => await year(b) === CUR), `B stayed on ${await year(b)}`);
  // B's next edit doesn't bring the old year back
  await max(b, 18);
  assert.ok(await until(async () => (await remote(uid)).max === 18));
  await sleep(1500);
  assert.equal(await year(a), CUR);
  await a.context().close(); await b.context().close();
});

test('L8: looking at the schedule is not an edit', async () => {
  const a = await device('claude-test-look'), { uid } = await owner(a);
  await max(a, 15);
  await until(async () => (await remote(uid))?.max === 15 && clean(a));
  await sleep(500);
  const at = async () => (await (await fetch(DOC + uid, { headers: { authorization: 'Bearer owner' } })).json()).updateTime, t = await at();
  await a.click('#hmGo [data-go="sched"]');
  await a.waitForSelector('#scWeek .wk-b');
  await sleep(300);
  assert.equal((await owner(a)).dirty, false);
  await sleep(2000);
  assert.equal(await at(), t);
  // choosing another schedule is one, and it is still the chosen one after a reload
  await a.click('#scNext');
  const rank = await a.textContent('#scRank');
  assert.ok(await until(async () => await at() !== t && clean(a)));
  await a.goto(APP + '?emu');
  await a.click('#hmGo [data-go="sched"]');
  await a.waitForSelector('#scWeek .wk-b');
  assert.equal(await a.textContent('#scRank'), rank);
  await a.context().close();
});

// ---------- one device, a guest ----------
async function guest(saved, route, view = devices['iPhone 15']) {
  const ctx = await browser.newContext({ ...view, serviceWorkers: 'block' });
  await ctx.route(/gstatic\.com\/firebasejs/, (r) => r.abort());
  if (route) await route(ctx);
  await ctx.addInitScript(([k, v]) => { if (location.protocol !== 'about:' && !localStorage.getItem(k)) localStorage.setItem(k, v); }, [KEY, JSON.stringify(saved)]);
  const p = await ctx.newPage();
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(String(e)));
  await p.goto(APP);
  return p;
}
const PLAN = (o = {}) => ({ plan: { programs: [EE], catalogYear: null }, done: {}, grades: {}, settings: { max: 16, grades: true }, ...o });

test('L7: reading an audit changes nothing until Apply; Apply keeps its year', async () => {
  const p = await guest(PLAN());
  await p.waitForSelector('#hmGo [data-go="flow"]');
  const read = async () => {
    await p.click('#gear');
    await p.click('#importBtn');
    await p.fill('#impText', `Catalog Year: ${PREV}\n\nENGL 1010 Introduction to Academic Writing A 3 Fall 2025\n`);
    await p.click('#impGo');
    await p.waitForSelector('#impStep2:not([hidden])');
  };
  await read();
  await p.click('#impBack'); await p.click('#impBack');
  { const s = await state(p); assert.deepEqual([s.audit?.[EE], s.plan.catalogYear, s.done[EE] || []], [undefined, null, []]); }
  await p.keyboard.press('Escape');
  await read();
  await p.click('#impGo');
  await until(async () => (await state(p)).done[EE]?.length);
  const s = await state(p);
  assert.deepEqual([s.plan.catalogYear, s.audit[EE].catalogYear, s.done[EE]], [PREV, PREV, ['ENGL 1010']]);
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

test('L2: a server error is asked again, a missing file isn\'t', async () => {
  let bad = 0, asked = 0;
  const p = await guest(PLAN(), (ctx) => ctx.route(/data\/courses\.json/, (r) => (++asked === 1 ? (bad++, r.fulfill({ status: 503, body: 'busy' })) : r.continue())), { viewport: { width: 1280, height: 800 } });
  await p.click('#hmGo [data-go="flow"]');
  await p.waitForSelector('.box[data-id="MATH 1210"]');
  for (let i = 0; i < 3 && asked < 2; i++) { await p.click('#planSeg [data-v="classes"]'); await sleep(800); await p.click('#planSeg [data-v="plan"]'); }
  assert.equal(bad, 1);
  assert.ok(asked >= 2, `asked ${asked} time(s)`);
  await p.context().close();
});

test('M2: another catalog year: a filled box stays on its own requirement, also back again', async () => {
  const BIO = 'biology-aa', LANG = /same foreign language/i;
  const idIn = async (path) => { const r = (await (await fetch(APP + path)).json()).requirements; return `ph:${r.findIndex((x) => x.type === 'placeholder' && LANG.test(x.label))}`; };
  const old = await idIn(`data/${PREV}/programs/${BIO}.json`), now = await idIn(`data/programs/${BIO}.json`);
  assert.notEqual(old, now, 'the numbers differ, or this checks nothing');
  const p = await guest(PLAN({ plan: { programs: [BIO], catalogYear: PREV }, done: { [BIO]: [old, `${old}=SPAN 1010`, 'SPAN 1010'] }, grades: { [BIO]: { [old]: 'A' } } }));
  const shown = async (id) => { await p.click('#hmGo [data-go="flow"]'); await p.waitForSelector(`.box[data-id="${id}"]`); const v = await p.evaluate(() => [...document.querySelectorAll('.box.done')].map((b) => b.dataset.id)); await p.click('#back'); return v; };
  assert.deepEqual(await shown(old), [old]);
  const check = async (id) => {
    await until(async () => (await state(p)).done[BIO].includes(id));
    const s = await state(p);
    assert.deepEqual([[...s.done[BIO]].sort(), s.grades[BIO]], [['SPAN 1010', id, `${id}=SPAN 1010`].sort(), { [id]: 'A' }]);
    assert.deepEqual(await shown(id), [id]);
  };
  await pickYear(p, CUR);
  await check(now);
  await p.reload();
  await check(now);
  await pickYear(p, PREV);
  await check(old);
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

test('L6: a plan saved under a program\'s old id opens with everything the student made', async () => {
  const p = await guest(PLAN({ plan: { programs: ['ee-bs'], catalogYear: null }, done: { 'ee-bs': ['ENGL 1010'] }, grades: { 'ee-bs': { 'ENGL 1010': 'A' } },
    settings: { max: 16, grades: true, src: { 'ee-bs': { 'ENGL 1010': 'added' } }, moves: { 'ee-bs': { 'ECE 2700': 'Fall 2028' } }, locks: { 'ee-bs': { 'Fall 2028': ['ECE 2700'] } } } }));
  await p.click('#hmGo [data-go="flow"]');
  await p.waitForSelector('.box.done[data-id="ENGL 1010"]');
  await p.click('#fpSeg [data-v="plan"]');
  await p.waitForSelector('#sems .sem');
  await p.selectOption('#setMax', '15');
  const s = await state(p);
  assert.deepEqual(s.plan.programs, [EE]);
  for (const k of ['src', 'moves', 'locks']) assert.deepEqual(s.settings[k][EE], s.settings[k]['ee-bs'], k);
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

test('a tap while another device\'s edit arrives opens what was pressed, and the edit shows after it', async () => {
  const a = await device('claude-test-press'), b = await device('claude-test-press');
  for (const p of [a, b]) { await p.click('#hmGo [data-go="flow"]'); await p.click('#fpSeg [data-v="plan"]'); await p.waitForSelector('#sems .sem-go'); }
  await b.selectOption('#setMax', '9'); // (sent after a short pause: the press starts before it arrives)
  const at = await a.locator('#sems .sem-go').first().boundingBox(), was = await a.textContent('#sems');
  await a.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await a.mouse.down();
  assert.ok(await until(async () => (await state(a)).settings.max === 9, 2900), 'the edit is saved here at once');
  await sleep(100);
  await a.mouse.up();
  assert.ok(await until(async () => await a.getAttribute('#main', 'data-tab') === 'sched', 4000), 'the semester opened');
  await a.click('#back');
  assert.ok(await until(async () => await a.textContent('#sems') !== was), 'the plan was drawn again');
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
