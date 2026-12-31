// The account sync as shipped (js/account.js + js/sync.js) with a made-up server (tests/lib/fake-account.mjs): what one
// device saved must never be lost because another one was closed, offline or running an older build.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { server, open, wait, OWNER, KEY, JS, OLD } from './lib/fake-account.mjs';

const { toDoc, applyDoc } = await import(pathToFileURL(join(JS, 'sync.js')).href);
const EE = 'electrical-engineering-bs', NUR = 'nursing-bs';

// one device: its localStorage and the app's state on top of it, as js/app.js keeps them
function device(init) {
  const store = {};
  const d = { store };
  const save = () => { store[KEY] = JSON.stringify(d.state); };
  const app = {
    local: () => toDoc(d.state, d.state.plan.programs[0]),
    apply: (doc) => { d.applied = (d.applied || 0) + 1; applyDoc(d.state, doc, d.state.plan.programs[0]); save(); },
    clear: () => { d.cleared = true; d.state = fresh(); delete store[KEY]; },
  };
  d.open = async (opts) => { d.state = store[KEY] ? JSON.parse(store[KEY]) : d.state; d.w = await open(store, app, opts); return d; };
  d.edit = (f) => { f(d.state); save(); d.w.api.changed(); return d; };
  d.reopen = (opts) => { d.w.quit(); return d.open(opts); };
  d.state = init;
  save();
  return d;
}
const fresh = (taken = [], extra = {}) => ({ settings: { max: 12, summers: false, start: null, grades: true, sched: { prefs: {}, terms: {} }, credit: [], ...extra },
  done: { [EE]: taken }, grades: { [EE]: {} }, plan: { programs: [EE], catalogYear: '2025-2026' } });
// a signed-in device whose copy is the account's
async function pair(taken = ['MATH 1210']) {
  server(toDoc(fresh(taken), EE));
  const phone = device(fresh(taken)), laptop = device(fresh(taken));
  for (const d of [phone, laptop]) { d.store[OWNER] = JSON.stringify({ uid: 'u1', dirty: false }); await d.open(); }
  return { phone, laptop };
}
const acct = () => globalThis.SERVER.doc;
const SEND = 900; // js/account.js WRITE_MS and a little
const done = (d) => [...d.state.done[EE]].sort();

test('H3: a phone closed right after an edit does not put its old copy over what the laptop changed later', async () => {
  const { phone, laptop } = await pair();
  phone.edit((s) => { s.settings.max = 13; s.done[EE].push('ENGL 1010'); });
  phone.w.close();
  await wait(20);
  assert.equal(acct().settings.max, 13, 'the write reached the server');
  assert.equal(phone.w.owner().dirty, true, 'but the phone never heard so');
  laptop.edit((s) => { s.settings.max = 18; s.done[EE] = s.done[EE].filter((c) => c !== 'ENGL 1010'); s.done[EE].push('PHYS 2210'); });
  await wait(SEND);
  await phone.reopen();
  await wait(SEND);
  assert.equal(acct().settings.max, 18, 'the laptop\'s change stands');
  assert.equal(phone.state.settings.max, 18, 'and the phone has it');
  assert.deepEqual([...acct().taken].sort(), ['MATH 1210', 'PHYS 2210'], 'a class the laptop removed stays removed');
  assert.deepEqual(done(phone), ['MATH 1210', 'PHYS 2210']);
  assert.equal(phone.w.owner().dirty, false);
});

test('H3: a phone that edited offline and was closed: both devices\' changes are kept', async () => {
  const { phone, laptop } = await pair();
  phone.w.net = 'offline';
  phone.edit((s) => { s.done[EE].push('ENGL 1010'); s.settings.moves = { [EE]: { 'ECE 2700': 'Fall 2027' } }; });
  await wait(SEND);
  phone.w.close();
  laptop.edit((s) => { s.done[EE].push('PHYS 2210'); s.settings.max = 18; s.settings.moves = { [EE]: { 'ECE 3300': 'Spring 2028' } }; });
  await wait(SEND);
  await phone.reopen();
  await wait(SEND);
  for (const doc of [acct(), toDoc(phone.state, EE), toDoc(laptop.state, EE)]) {
    assert.deepEqual([...doc.taken].sort(), ['ENGL 1010', 'MATH 1210', 'PHYS 2210']);
    assert.deepEqual(doc.settings.moves[EE], { 'ECE 2700': 'Fall 2027', 'ECE 3300': 'Spring 2028' });
    assert.equal(doc.settings.max, 18);
  }
});

test('H3: a phone left open offline: back online it adds its edit instead of replacing the account', async () => {
  const { phone, laptop } = await pair();
  phone.w.net = 'offline';
  phone.edit((s) => { s.done[EE].push('ENGL 1010'); });
  await wait(SEND);
  assert.equal(phone.w.status(), 'Offline, will save');
  laptop.edit((s) => { s.done[EE].push('PHYS 2210'); });
  await wait(SEND);
  phone.w.online();
  await wait(SEND);
  assert.deepEqual([...acct().taken].sort(), ['ENGL 1010', 'MATH 1210', 'PHYS 2210']);
  assert.deepEqual(done(laptop), ['ENGL 1010', 'MATH 1210', 'PHYS 2210']);
  assert.equal(phone.w.status(), 'Saved');
});

test('H3: a phone woken after hours edits before the account\'s news arrives: nothing is overwritten', async () => {
  const { phone, laptop } = await pair();
  phone.w.hide();
  for (const l of [...globalThis.SERVER.listeners]) if (l.w === phone.w) globalThis.SERVER.listeners.delete(l); // iOS froze it
  laptop.edit((s) => { s.done[EE].push('PHYS 2210'); });
  await wait(SEND);
  phone.w.show();
  phone.edit((s) => { s.done[EE].push('ENGL 1010'); });
  await wait(SEND + 100);
  assert.deepEqual([...acct().taken].sort(), ['ENGL 1010', 'MATH 1210', 'PHYS 2210']);
});

test('H3: an edit, closed, opened, another edit offline: only what the server never got is added', async () => {
  const { phone, laptop } = await pair();
  phone.edit((s) => { s.done[EE].push('ENGL 1010'); });
  phone.w.close();
  await wait(20);
  laptop.edit((s) => { s.done[EE] = s.done[EE].filter((c) => c !== 'ENGL 1010'); });
  await wait(SEND);
  await phone.reopen({ net: 'offline' });
  phone.edit((s) => { s.done[EE].push('CHEM 1210'); });
  phone.w.quit();
  await phone.reopen();
  await wait(SEND);
  assert.deepEqual([...acct().taken].sort(), ['CHEM 1210', 'MATH 1210']);
});

test('H3: a removal made offline reaches the account', async () => {
  const { phone, laptop } = await pair(['MATH 1210', 'ENGL 1010']);
  phone.w.net = 'offline';
  phone.edit((s) => { s.done[EE] = ['MATH 1210']; });
  phone.w.close();
  laptop.edit((s) => { s.settings.max = 18; });
  await wait(SEND);
  await phone.reopen();
  await wait(SEND);
  assert.deepEqual(acct().taken, ['MATH 1210']);
  assert.equal(acct().settings.max, 18);
});

test('an unsaved copy from the build before this one (no record of what was synced): both sides kept', async () => {
  const { phone, laptop } = await pair();
  phone.w.quit();
  // (what the old build leaves: the edit saved here, the owner record without a synced copy)
  phone.state.done[EE].push('ENGL 1010');
  phone.store[KEY] = JSON.stringify(phone.state);
  phone.store[OWNER] = JSON.stringify({ uid: 'u1', dirty: true });
  laptop.edit((s) => { s.done[EE].push('PHYS 2210'); s.settings.max = 18; });
  await wait(SEND);
  await phone.open();
  await wait(SEND);
  assert.deepEqual([...acct().taken].sort(), ['ENGL 1010', 'MATH 1210', 'PHYS 2210']);
  assert.equal(acct().settings.max, 18);
});

test('the first open after the update: an edit made before the account\'s copy arrives stands', async () => {
  const { phone, laptop } = await pair();
  phone.w.quit();
  phone.store[OWNER] = JSON.stringify({ uid: 'u1', dirty: false }); // (the old build's record)
  laptop.edit((s) => { s.settings.summers = true; s.done[EE] = ['PHYS 2210']; });
  await wait(SEND);
  await phone.open({ net: 'offline' });
  phone.edit((s) => { s.settings.max = 18; });
  phone.w.online();
  await wait(SEND);
  assert.equal(acct().settings.max, 18);
  assert.equal(acct().settings.summers, true);
  assert.deepEqual(acct().taken, ['PHYS 2210']);
});

test('M5: an edit made while the sign-in is still loading is kept', async () => {
  const { phone, laptop } = await pair();
  await phone.reopen({ holdAuth: true });
  phone.edit((s) => { s.settings.max = 15; }); // (Firebase has loaded, Google hasn't answered)
  assert.equal(phone.w.owner().dirty, true);
  phone.w.auth(phone.w.user);
  await wait(SEND);
  for (const d of [acct(), phone.state, laptop.state]) assert.equal(d.settings.max, 15);
});

test('M6: signing out without a connection keeps the unsaved edits and the sign-in', async () => {
  const { phone } = await pair();
  phone.w.net = 'offline';
  phone.edit((s) => { s.done[EE].push('ENGL 1010'); });
  await phone.w.click('acctSignOut');
  assert.equal(phone.cleared, undefined);
  assert.equal(phone.w.signedOut, undefined);
  assert.deepEqual(done(phone), ['ENGL 1010', 'MATH 1210']);
  assert.equal(phone.w.status(), 'Offline, will save');
  // still working: back online it saves, and then the sign-out goes through
  phone.w.online();
  await wait(SEND);
  assert.deepEqual([...acct().taken].sort(), ['ENGL 1010', 'MATH 1210']);
  await phone.w.click('acctSignOut');
  assert.ok(phone.cleared && phone.w.signedOut);
});

test('signing out with an edit still waiting saves it first', async () => {
  const { phone, laptop } = await pair();
  phone.edit((s) => { s.done[EE].push('ENGL 1010'); });
  await phone.w.click('acctSignOut');
  assert.ok(phone.cleared && phone.w.signedOut);
  await wait(20);
  assert.deepEqual([...acct().taken].sort(), ['ENGL 1010', 'MATH 1210']);
  assert.deepEqual(done(laptop), ['ENGL 1010', 'MATH 1210']);
});

test('L3: a save the rules refuse does not say "Offline, will save" and does not trap the student', async () => {
  const { phone } = await pair();
  phone.w.refuse = 'permission-denied';
  phone.edit((s) => { s.settings.max = 15; });
  await wait(SEND);
  assert.equal(phone.w.status(), 'Not saved');
  assert.equal(phone.w.owner().dirty, true);
  assert.equal(phone.state.settings.max, 15);
  await phone.w.click('acctSignOut'); // (the status said so before the tap)
  assert.ok(phone.cleared && phone.w.signedOut);
});

test('L9: after a listener error, showing the page again brings live updates back', async () => {
  const { phone, laptop } = await pair();
  phone.w.listener.err(Object.assign(new Error('x'), { code: 'permission-denied' }));
  globalThis.SERVER.listeners.delete(phone.w.listener);
  const n = phone.w.listens;
  for (let i = 0; i < 2; i++) { phone.w.hide(); phone.w.show(); }
  await wait(20);
  laptop.edit((s) => { s.settings.max = 18; });
  await wait(SEND);
  assert.equal(phone.state.settings.max, 18);
  assert.equal(phone.w.listens, n + 1, 'one new listener');
  assert.equal(phone.w.status(), 'Saved');
});

test('L4: a report that answered too late is one report, however often it is sent', async () => {
  const { phone } = await pair();
  const got = [], refused = () => Promise.reject(Object.assign(new Error('x'), { code: 'permission-denied' }));
  phone.w.report = (ref, d) => { if (got.some((g) => g.id === ref.id)) return refused(); got.push({ id: ref.id, text: d.text }); return new Promise(() => {}); };
  const real = globalThis.setTimeout;
  globalThis.setTimeout = (f, ms, ...a) => real(f, ms === 10000 ? 20 : ms, ...a);
  try {
    await assert.rejects(phone.w.api.report({ text: 'wrong credits' }), /slow/);
    await phone.w.api.report({ text: 'wrong credits' }).catch((e) => { if (e.message !== 'slow') throw e; }); // refused: it is there already
    assert.deepEqual(got.map((g) => g.text), ['wrong credits']);
    phone.w.report = (ref, d) => { got.push({ id: ref.id, text: d.text }); return Promise.resolve(); };
    await phone.w.api.report({ text: 'another one' });
    await phone.w.api.report({ text: 'another one' });
    assert.equal(new Set(got.map((g) => g.id)).size, 3, 'a new report each time once the last one was sent');
    phone.w.report = refused;
    await assert.rejects(phone.w.api.report({ text: 'refused at once' }), 'refused the first time: not sent');
  } finally { globalThis.setTimeout = real; }
});

test('an old cached copy on the laptop, the new build on the phone: both devices\' classes are kept', async () => {
  const { phone, laptop } = await pair();
  await laptop.reopen({ js: OLD });
  phone.edit((s) => { s.settings.max = 13; s.done[EE].push('ENGL 1010'); });
  phone.w.close();
  await wait(20);
  assert.ok(done(laptop).includes('ENGL 1010'), 'the old build reads what the new one saves');
  laptop.edit((s) => { s.settings.max = 18; s.done[EE].push('PHYS 2210'); });
  await wait(SEND);
  await phone.reopen();
  await wait(SEND);
  assert.equal(acct().settings.max, 18);
  assert.deepEqual([...acct().taken].sort(), ['ENGL 1010', 'MATH 1210', 'PHYS 2210']);
  assert.deepEqual(done(phone), ['ENGL 1010', 'MATH 1210', 'PHYS 2210']);
  // and the new build's next save reaches the old one
  phone.edit((s) => { s.done[EE].push('CHEM 1210'); });
  await wait(SEND);
  assert.ok(done(laptop).includes('CHEM 1210') && done(laptop).includes('PHYS 2210'));
});

test('one device that runs the new build, an old cached copy, then the new one again: nothing is lost', async () => {
  const { phone, laptop } = await pair();
  phone.edit((s) => { s.done[EE].push('ENGL 1010'); });
  await wait(SEND);
  await phone.reopen({ js: OLD });
  phone.edit((s) => { s.done[EE].push('PHYS 2210'); });
  await wait(SEND);
  phone.w.net = 'offline';
  phone.edit((s) => { s.done[EE].push('CHEM 1210'); });
  phone.w.quit();
  laptop.edit((s) => { s.done[EE].push('ECE 1000'); });
  await wait(SEND);
  await phone.reopen();
  await wait(SEND);
  const all = ['CHEM 1210', 'ECE 1000', 'ENGL 1010', 'MATH 1210', 'PHYS 2210'];
  assert.deepEqual([...acct().taken].sort(), all);
  assert.deepEqual(done(phone), all);
  assert.deepEqual(done(laptop), all);
});

test('one device alone: edits save, a reopen changes nothing and writes nothing', async () => {
  const { phone } = await pair();
  phone.edit((s) => { s.settings.max = 15; });
  await wait(SEND);
  assert.equal(acct().settings.max, 15);
  assert.equal(phone.w.status(), 'Saved');
  const writes = globalThis.SERVER.writes;
  await phone.reopen();
  await wait(SEND);
  assert.equal(globalThis.SERVER.writes, writes);
  assert.equal(phone.state.settings.max, 15);
});

test('an edit made while a save is on its way is still marked unsaved', async () => {
  const { phone } = await pair();
  phone.edit((s) => { s.settings.max = 15; });
  await wait(SEND);
  phone.edit((s) => { s.settings.max = 16; });
  await wait(5);
  assert.equal(phone.w.owner().dirty, true);
  await wait(SEND);
  assert.equal(acct().settings.max, 16);
});

test('no room on the device for the synced copy: the edit is still marked unsaved and saved', async () => {
  const { phone } = await pair();
  phone.w.full = 60;
  phone.w.api.changed();
  assert.equal(phone.w.owner().dirty, true);
  await wait(SEND);
  assert.equal(phone.w.owner().dirty, false);
});
