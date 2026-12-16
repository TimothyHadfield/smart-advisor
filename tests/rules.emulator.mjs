// Firestore rules, against the emulator (needs Java 21):
//   firebase emulators:exec --only firestore --project smart-advisor-th "node tests/rules.emulator.mjs"
// Talks REST with unsigned test tokens (the emulator doesn't check signatures). Named .emulator.mjs so `node --test tests/*.test.mjs` skips it.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8086';
const BASE = `http://${HOST}/v1/projects/smart-advisor-th/databases/(default)/documents`;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (uid) => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: uid, user_id: uid, aud: 'smart-advisor-th', iss: 'https://securetoken.google.com/smart-advisor-th', iat: 1, exp: 9999999999, firebase: { sign_in_provider: 'google.com' } })}.`;

// Firestore REST value encoding
const enc = (v) => v === null ? { nullValue: null } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) }
  : typeof v === 'string' ? { stringValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } }
  : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
const fields = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, enc(v)]));

async function call(method, uid, path, body) {
  const headers = { 'content-type': 'application/json' };
  if (uid) headers.authorization = `Bearer ${uid === 'owner' ? 'owner' : token(uid)}`;
  const r = await fetch(`${BASE}/${path}`, { method, headers, body: body && JSON.stringify(body) });
  return r.status;
}
const put = (uid, path, doc) => call('PATCH', uid, path, { fields: fields(doc) });

const AUDIT = ['ENGL 1010', 'MATH 1210', 'MATH 1220', 'PHYS 2210', 'ECE 2250', 'ECE 2255', 'ph:6', 'choice:3'];
const GOOD = { taken: AUDIT, grades: { 'MATH 1210': 'A-', 'ECE 2250': 'IP', 'ENGL 1010': '' },
  settings: { max: 16, summers: false, start: null, grades: true }, program: 'ee-bs', catalogYear: '2025-2026' };

test('a student writes, reads and deletes their own doc', async () => {
  assert.equal(await put('alice', 'users/alice', GOOD), 200);
  assert.equal(await call('GET', 'alice', 'users/alice'), 200);
  assert.equal(await call('DELETE', 'alice', 'users/alice'), 200);
});

test('nobody reads or writes someone else\'s doc, signed out included', async () => {
  assert.equal(await put('alice', 'users/alice', GOOD), 200);
  assert.equal(await call('GET', 'bob', 'users/alice'), 403);
  assert.equal(await put('bob', 'users/alice', GOOD), 403);
  assert.equal(await call('DELETE', 'bob', 'users/alice'), 403);
  assert.equal(await call('GET', null, 'users/alice'), 403);
  assert.equal(await put(null, 'users/alice', GOOD), 403);
});

test('only the known fields, and lists stay small', async () => {
  assert.equal(await put('alice', 'users/alice', { ...GOOD, name: 'Jane' }), 403);
  assert.equal(await put('alice', 'users/alice', { ...GOOD, taken: Array.from({ length: 501 }, (_, i) => `X ${i}`) }), 403);
  assert.equal(await put('alice', 'users/alice', { ...GOOD, taken: 'MATH 1210' }), 403);
  assert.equal(await put('alice', 'users/alice', { ...GOOD, taken: Array.from({ length: 120 }, (_, i) => `X ${i}`) }), 200);
});

test('a major + minor list (programs) is allowed, small', async () => {
  const two = ['electrical-engineering-bs', 'environmental-science-management-minor'];
  assert.equal(await put('alice', 'users/alice', { ...GOOD, program: two[0], programs: two }), 200);
  assert.equal(await put('alice', 'users/alice', { ...GOOD, programs: Array.from({ length: 7 }, (_, i) => `p${i}`) }), 403);
  assert.equal(await put('alice', 'users/alice', { ...GOOD, programs: 'electrical-engineering-bs' }), 403);
});

test('nothing outside users/ is readable or writable', async () => {
  assert.equal(await put('alice', 'other/x', { a: 1 }), 403);
  assert.equal(await call('GET', 'alice', 'other/x'), 403);
});

// ---------- mistake reports (js/report.js): anyone sends, only the site's owner reads ----------
const ROOT = `projects/smart-advisor-th/databases/(default)/documents`;
// a create the way the page does it (addDoc + serverTimestamp): the doc plus "at = the server's time"
let seq = 0;
async function send(bearer, doc, { id = `r${Date.now()}_${++seq}`, stamp = true } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (bearer) headers.authorization = `Bearer ${bearer}`;
  const write = { update: { name: `${ROOT}/reports/${id}`, fields: fields(doc) }, currentDocument: { exists: false } };
  if (stamp) write.updateTransforms = [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }];
  const r = await fetch(`http://${HOST}/v1/${ROOT}:commit`, { method: 'POST', headers, body: JSON.stringify({ writes: [write] }) });
  return { status: r.status, id };
}
const REPORT = { text: 'ECE 2250 needs MATH 1220, not MATH 1210.', program: 'Electrical Engineering, B.S.', programId: 'electrical-engineering-bs',
  year: '2026-2027', code: 'ECE 2250', title: 'Circuit Theory', page: 'flow · class', build: '2026-12-15T23:10:00.000Z' };
// the owner's sign-in as the rules name it (kept in firestore.rules only)
const { readFileSync } = await import('node:fs');
const OWNER_EMAIL = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8').match(/token\.email == '([^']+)'/)?.[1];
const claims = (uid, extra) => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: uid, user_id: uid, aud: 'smart-advisor-th', iss: 'https://securetoken.google.com/smart-advisor-th', iat: 1, exp: 9999999999, firebase: { sign_in_provider: 'google.com' }, ...extra })}.`;
const get = async (bearer, path) => (await fetch(`${BASE}/${path}`, { method: 'GET', headers: bearer ? { authorization: `Bearer ${bearer}` } : {} })).status;
const patch = async (bearer, path, doc) => (await fetch(`${BASE}/${path}`, { method: 'PATCH', headers: { 'content-type': 'application/json', ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) }, body: JSON.stringify({ fields: fields(doc) }) })).status;
const del = async (bearer, path) => (await fetch(`${BASE}/${path}`, { method: 'DELETE', headers: bearer ? { authorization: `Bearer ${bearer}` } : {} })).status;

test('anyone can send a mistake report, signed in or not', async () => {
  assert.equal((await send(null, REPORT)).status, 200);
  assert.equal((await send(token('alice'), REPORT)).status, 200);
  assert.equal((await send(null, { text: 'Wrong prerequisite' })).status, 200, 'the words alone are enough');
});

test('nobody reads, changes or deletes a report: not signed out, not another student, not its sender', async () => {
  const { status, id } = await send(token('alice'), REPORT);
  assert.equal(status, 200);
  for (const who of [null, token('alice'), token('bob')]) {
    assert.equal(await get(who, `reports/${id}`), 403);
    assert.equal(await get(who, 'reports'), 403, 'no listing');
    assert.equal(await del(who, `reports/${id}`), 403);
    assert.equal(await patch(who, `reports/${id}`, { text: 'changed' }), 403);
  }
});

test('a report is small and holds only the known fields, stamped by the server', async () => {
  const bad = async (doc, opt) => assert.equal((await send(null, doc, opt)).status, 403, JSON.stringify(doc).slice(0, 80));
  await bad({ ...REPORT, text: '' });
  await bad({ program: 'Nursing, B.S.' });
  await bad({ ...REPORT, text: 'x'.repeat(1001) });
  await bad({ ...REPORT, text: 7 });
  await bad({ ...REPORT, program: 'P'.repeat(201) });
  await bad({ ...REPORT, code: ['ECE 2250'] });
  await bad({ ...REPORT, uid: 'alice' });
  await bad({ ...REPORT, email: 'someone@example.com' });
  await bad(REPORT, { stamp: false }); // no time
  await bad({ ...REPORT, at: '2020-01-01T00:00:00Z' }, { stamp: false }); // a made-up time
  assert.equal((await send(null, { ...REPORT, text: 'x'.repeat(1000), program: 'P'.repeat(200) })).status, 200, 'right at the caps');
});

test('only the site owner\'s verified Google sign-in reads and deletes reports', async () => {
  assert.ok(OWNER_EMAIL, 'firestore.rules names the owner');
  const { id } = await send(null, REPORT);
  const owner = claims('owner-uid', { email: OWNER_EMAIL, email_verified: true });
  assert.equal(await get(claims('eve', { email: 'eve@example.com', email_verified: true }), `reports/${id}`), 403);
  assert.equal(await get(claims('eve', { email: OWNER_EMAIL, email_verified: false }), `reports/${id}`), 403, 'unverified email');
  assert.equal(await get(claims('eve', { email: OWNER_EMAIL, email_verified: true, firebase: { sign_in_provider: 'password' } }), `reports/${id}`), 403, 'not a Google sign-in');
  assert.equal(await get(owner, `reports/${id}`), 200);
  assert.equal(await get(owner, 'reports'), 200);
  assert.equal(await patch(owner, `reports/${id}`, { text: 'edited' }), 403, 'reports are never edited');
  assert.equal(await del(owner, `reports/${id}`), 200);
  // being the owner gives nothing in a student's own doc
  assert.equal(await put('alice', 'users/alice', GOOD), 200);
  assert.equal(await get(owner, 'users/alice'), 403);
});
