// privacy.html: the list of everything the site keeps in this browser, and the button that deletes it.
// tests/privacy.test.mjs fails when page code saves under a key that is not listed here.
export const STORED = {
  // localStorage: the plan (programs, classes, grades, settings) · whose copy it is · when reports were sent
  local: ['smart-advisor:v1', 'smart-advisor:owner', 'smart-advisor:reports'],
  // sessionStorage: which site version this tab already reloaded for · which one proved the same as ours
  session: ['smart-advisor:fresh', 'smart-advisor:fresh-same'],
  // IndexedDB: the imported audit file (js/auditfile.js)
  databases: ['smart-advisor-files'],
  // IndexedDB kept by Google's sign-in code (seen in tests/privacy.e2e.mjs): deleting the first signs this device
  // out (the account itself stays); the second is the code's own bookkeeping
  signIn: ['firebaseLocalStorageDb', 'firebase-heartbeat-database'],
};

/** Delete everything above from this browser. Never touches the account's saved copy. */
export async function eraseDevice({ local = globalThis.localStorage, session = globalThis.sessionStorage, idb = globalThis.indexedDB } = {}) {
  for (const k of STORED.local) { try { local.removeItem(k); } catch {} }
  for (const k of STORED.session) { try { session.removeItem(k); } catch {} }
  await Promise.all([...STORED.databases, ...STORED.signIn].map((name) => new Promise((done) => {
    try { const r = idb.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = () => done(); } catch { done(); }
  })));
}

function wire() {
  const b = document.getElementById('pvErase'), msg = document.getElementById('pvMsg');
  if (!b) return;
  let t = 0;
  const arm = (on) => { b.dataset.armed = on ? '1' : ''; b.textContent = on ? 'Tap again to delete' : 'Delete what’s saved on this device'; clearTimeout(t); if (on) t = setTimeout(() => arm(false), 4000); };
  b.addEventListener('click', async () => {
    if (!b.dataset.armed) { msg.textContent = ''; arm(true); return; }
    arm(false);
    b.disabled = true;
    await eraseDevice();
    b.disabled = false;
    msg.textContent = 'Deleted from this device.';
  });
}
if (typeof document !== 'undefined') wire();
