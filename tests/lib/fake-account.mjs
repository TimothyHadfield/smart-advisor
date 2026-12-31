// js/account.js as shipped, with the Firebase SDK swapped for an in-memory server and the page for a few stubs, so the
// whole sync can be tested in Node: several devices, a page closed in the middle of a save, no connection, an older build.
//   JS_DIR=<js folder> runs another build's code instead (how a new test is seen failing on the old one).
import { readFileSync, writeFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('../../js/', import.meta.url));
export const JS = process.env.JS_DIR ? resolve(process.env.JS_DIR) : HERE;
// the accounts code that was live until 2026-12-31: what an old cached copy of the site runs
export const OLD = fileURLToPath(new URL('../fixtures/build-2026-12-30/', import.meta.url));
export const OWNER ='smart-advisor:owner', KEY = 'smart-advisor:v1';
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = [];
process.on('exit', () => { for (const d of tmp) rmSync(d, { recursive: true, force: true }); });

// Every device is its own world: globalThis.W[n] = { user, auth, net, ... }; the server is shared.
const FILES = {
  'firebase-app.js': () => 'export const initializeApp = () => ({});',
  'firebase-auth.js': (n) => `const W = globalThis.W[${n}];
export const getAuth = () => ({});
export const onAuthStateChanged = (a, f) => { W.auth = f; if (!W.holdAuth) f(W.user); };
export const signOut = async () => { W.signedOut = true; W.user = null; W.auth(null); };
export class GoogleAuthProvider { setCustomParameters() {} }`,
  'firebase-firestore.js': (n) => `const W = globalThis.W[${n}], S = globalThis.SERVER;
export const getFirestore = () => ({});
export const collection = (db, c) => ({ c });
export const doc = (a, c, id) => ({ id: id ?? 'auto' + ++S.auto, c: c ?? a.c });
export const serverTimestamp = () => ({ __now: true });
export const increment = (n) => n;
const never = () => new Promise(() => {});
const no = (code) => Promise.reject(Object.assign(new Error(code), { code }));
const stamp = (v) => (v && typeof v === 'object' ? v.__now ? ++S.clock : Array.isArray(v) ? v.map(stamp) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, stamp(x)])) : v);
const snap = () => ({ exists: () => !!S.doc, data: () => structuredClone(S.doc), metadata: { fromCache: false, hasPendingWrites: false } });
function put(d) { S.doc = stamp(structuredClone(d)); S.writes++; for (const l of [...S.listeners]) l.tell(); }
export const onSnapshot = (r, o, f, err) => {
  const l = { w: W, err, tell: () => setTimeout(() => { if (S.listeners.has(l) && !W.closed && W.net !== 'offline') f(snap()); }, 2) };
  S.listeners.add(l); W.listener = l; W.listens = (W.listens || 0) + 1; l.tell();
  return () => S.listeners.delete(l);
};
W.online = () => { W.net = 'ok'; for (const g of W.queue.splice(0)) g(); for (const l of S.listeners) if (l.w === W) l.tell(); for (const f of W.on.online || []) f(); };
// ('closing': the write reaches the server, its answer never reaches the page)
export const setDoc = (r, d) => {
  if (r.c === 'reports') return W.report ? W.report(r, d) : Promise.resolve();
  if (W.refuse) return no(W.refuse);
  if (W.net === 'offline') return new Promise((ok) => W.queue.push(() => { put(d); ok(); }));
  put(d);
  return W.net === 'closing' ? never() : Promise.resolve();
};
export const addDoc = (c, d) => { const x = { id: 'auto' + ++S.auto }; return W.report ? W.report(x, d) : Promise.resolve(x); };
export const deleteDoc = async () => { S.doc = null; };
export const runTransaction = async (db, fn) => {
  if (W.closed) return never();
  if (W.net === 'offline') return no('unavailable');
  let out = null;
  const v = await fn({ get: async () => (await 0, snap()), set: (r, d) => { out = d; } });
  if (W.closed || W.net === 'closing') return never();
  if (out) { if (W.refuse) return no(W.refuse); put(out); }
  return v;
};`,
};

export function server(doc = null) {
  globalThis.W = [];
  return (globalThis.SERVER = { doc: doc && structuredClone(doc), listeners: new Set(), writes: 0, auto: 0, clock: 100 });
}

/**
 * Open the site on a device.
 *   store : its localStorage (keep the object to open the same device again)
 *   app   : { local(), apply(doc), clear() } over the device's own state (tests/account-sync.test.mjs)
 *   js    : the js folder of another build (an old cached copy)
 */
let count = 0;
export async function open(store, app, { js = JS, holdAuth = false, net = 'ok', user = { uid: 'u1', displayName: '', email: '', metadata: {} } } = {}) {
  const n = globalThis.W.length, dir = mkdtempSync(join(tmpdir(), 'sa-sync-'));
  tmp.push(dir);
  const w = { user, holdAuth, net, queue: [], on: {}, els: {}, n };
  globalThis.W.push(w);
  writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
  for (const [f, src] of Object.entries(FILES)) writeFileSync(join(dir, f), src(n));
  // the page's globals, one set per device
  w.localStorage = { getItem: (i) => store[i] ?? null, setItem: (i, v) => { if (w.full && v.length > w.full) throw new Error('quota'); store[i] = String(v); }, removeItem: (i) => { delete store[i]; } };
  w.listen = (k, f) => { (w.on[k] ??= []).push(f); };
  const el = () => new Proxy({ dataset: {}, clicks: [], classList: { toggle() {}, contains() {} }, addEventListener(k, f) { if (k === 'click') this.clicks.push(f); }, setAttribute() {} }, { set: (t, k, v) => (t[k] = v, true) });
  w.document = { hidden: false, getElementById: (i) => (w.els[i] ??= el()), addEventListener: w.listen, get visibilityState() { return w.document.hidden ? 'hidden' : 'visible'; } };
  w.navigator = { get onLine() { return w.net !== 'offline'; } };
  const head = `const { localStorage, document, navigator, listen: addEventListener } = globalThis.W[${n}], location = { hostname: 'x', search: '' }, window = globalThis;
const setTimeout = (f, ms) => { const t = globalThis.setTimeout(f, ms); if (ms > 10000) t.unref?.(); return t; }; // (a retry loop must not keep the tests alive)\n`;
  const old = new Set(readdirSync(js)); // (another build's folder may hold only the files that differ)
  for (const f of readdirSync(HERE).filter((f) => f.endsWith('.js'))) {
    let src = readFileSync(join(old.has(f) ? js : HERE, f), 'utf8');
    if (f === 'account.js') src = head + src.replace(/export const SDK = '[^']+'/, `export const SDK = '${pathToFileURL(dir).href}'`);
    writeFileSync(join(dir, f), src);
  }
  globalThis.requestIdleCallback = (f) => setTimeout(f, 0);
  const { initAccount } = await import(`${pathToFileURL(join(dir, 'account.js')).href}?${++count}`);
  w.api = initAccount({ ...app, user() {} });
  w.fire = (k, e = {}) => { for (const f of w.on[k] || []) f(e); };
  w.hide = () => { w.document.hidden = true; w.fire('visibilitychange'); };
  w.show = () => { w.document.hidden = false; w.fire('visibilitychange'); };
  // swipe the app away: hidden, then gone before any answer comes back
  w.close = () => { if (w.net === 'ok') w.net = 'closing'; w.hide(); w.fire('pagehide', { persisted: false }); w.closed = true; };
  w.quit = () => { w.closed = true; for (const l of [...globalThis.SERVER.listeners]) if (l.w === w) globalThis.SERVER.listeners.delete(l); };
  w.click = (id) => Promise.all(w.document.getElementById(id).clicks.map((f) => f()));
  w.status = () => w.els.acctSyncText?.textContent;
  w.owner = () => JSON.parse(store[OWNER] ?? 'null');
  for (let i = 0; i < 400 && !w.auth; i++) await wait(10); // (a busy computer loads the modules slowly)
  await wait(25);
  return w;
}
