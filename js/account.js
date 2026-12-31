// Accounts: Google sign-in + one Firestore doc per student (users/{uid}), synced live.
//
// Guest by default: the app saves to localStorage as before and works fully if Firebase never loads.
// Firebase (pinned v10, gstatic) loads after the first paint. Signing in on a device with guest data
// merges it into the account (js/sync.js); later edits are written after a short pause and other
// devices update live (onSnapshot). Edits the account hasn't got yet are merged into its newest copy, key by key; for the
// same thing changed on two devices the last write wins. Signing out clears this device's copy.
// Google sign-in uses signInWithPopup, never redirect (redirect breaks on iOS Safari + GitHub Pages).
import { reconcile, sameDoc, idsOf, addId } from './sync.js';
import { whenReleased } from './press.js';

export const SDK = 'https://www.gstatic.com/firebasejs/10.14.1';
export const CONFIG = {
  apiKey: 'AIzaSyAJ4aWUczMGfJgVyvD0WLdk0HmiEFPVUnY',
  authDomain: 'smart-advisor-th.firebaseapp.com',
  projectId: 'smart-advisor-th',
  storageBucket: 'smart-advisor-th.firebasestorage.app',
  messagingSenderId: '9736275579',
  appId: '1:9736275579:web:ab75635f941892172784de',
};
// local testing against the emulators (firebase.json ports): http://localhost:<port>/?emu
export const EMU = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('emu');
// whose data the local copy is: {uid, dirty} (dirty = edits not yet on the server), plus the last account copy and the
// writes not confirmed yet (js/sync.js reconcile). Absent = a guest's.
const OWNER = 'smart-advisor:owner';
const WRITE_MS = 800, RETRY_MS = 15000;

const $ = (id) => document.getElementById(id);
let hooks;          // { local(): doc, apply(doc), clear() } from app.js
let fb = null;      // { auth, db, A: auth module, F: firestore module } once loaded
let failed = false; // Firebase couldn't load (offline, blocked)
let user = null;
let synced = false; // first server copy seen for this sign-in
let heard = false;  // the server's copy was seen since this page last came into view
let ids = [];       // the writes the account's copy was built on (js/sync.js idsOf)
let unsub = null, timer = 0, slow = 0, again = 0, gen = 0, sending = 0;
let status = '';    // 'saving' | 'saved' | 'offline' | 'refused' (the rules said no) | ''
let deaf = false;   // the live updates stopped with an error: listen again (Firestore never does by itself)

// (read once: it describes this page's copy, and another tab of the site has its own)
let own;
function owner() {
  if (own === undefined) try { own = JSON.parse(localStorage.getItem(OWNER)); } catch { own = null; }
  return own;
}
function setOwner(o) {
  own = o;
  const put = (v) => { try { localStorage.setItem(OWNER, JSON.stringify(v)); return true; } catch { return false; } };
  if (!o) { try { localStorage.removeItem(OWNER); } catch {} } else if (!put(o)) put({ uid: o.uid, dirty: o.dirty }); // (no room: at least that)
}

// an older build saves the whole doc without the scores: put this device's back in the account
function heal(remote) { if (remote?.settings && !('credit' in remote.settings) && hooks.local().settings?.credit) changed(); }

export function initAccount(h) {
  hooks = h;
  wireSheet();
  render();
  // an older build kept no synced copy: a copy without unsaved edits is that copy (read once app.js has finished starting)
  queueMicrotask(() => { const o = owner(); if (o && !o.dirty && !o.base) own = { ...o, base: hooks.local() }; });
  const go = () => load().catch(() => { failed = true; render(); });
  if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 1500 }); else setTimeout(go, 300);
  addEventListener('pagehide', (e) => { if (!e?.persisted) leave(); else if (timer) flush(); });
  addEventListener('online', () => resend());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (timer) flush(); return; }
    heard = false; // (a phone may have slept for hours: other devices' changes haven't arrived yet)
    resend();
  });
  return { changed, report };
}

// A mistake report (js/report.js): one small doc in reports/, from anyone, signed in or not. Nothing about
// the account goes with it. Rejects when Firebase didn't load, the rules refuse it, or it takes too long.
// The same report sent again after a slow answer keeps its id, so it can't arrive twice: the rules allow no change to a
// report, so "refused" then means it is there already.
let late = null; // the last report that got no answer in time: { key, ref }
async function report(doc) {
  if (!fb) throw new Error('offline');
  const key = JSON.stringify(doc), again = late?.key === key;
  const ref = again ? late.ref : fb.F.doc(fb.F.collection(fb.db, 'reports'));
  late = { key, ref };
  const write = fb.F.setDoc(ref, { ...doc, at: fb.F.serverTimestamp() }).catch((e) => {
    if (!again) late = null;
    if (!again || e?.code !== 'permission-denied') throw e;
  });
  await Promise.race([write, new Promise((_, no) => setTimeout(() => no(new Error('slow')), 10000))]);
  late = null;
}

async function load() {
  const [appM, A, F] = await Promise.all([
    import(`${SDK}/firebase-app.js`), import(`${SDK}/firebase-auth.js`), import(`${SDK}/firebase-firestore.js`)]);
  const app = appM.initializeApp(CONFIG);
  const auth = A.getAuth(app);
  const db = F.getFirestore(app);
  if (EMU) {
    A.connectAuthEmulator(auth, 'http://127.0.0.1:9106', { disableWarnings: true });
    F.connectFirestoreEmulator(db, '127.0.0.1', 8086);
    // the Google popup can't be scripted; tests sign in with an emulator-only Google credential
    window.__saEmuSignIn = (sub, email, name) => A.signInWithCredential(auth,
      A.GoogleAuthProvider.credential(JSON.stringify({ sub, email, name, email_verified: true })));
  }
  fb = { auth, db, A, F };
  A.onAuthStateChanged(auth, onUser);
}

const ref = (uid) => fb.F.doc(fb.db, 'users', uid);
function provider() {
  const p = new fb.A.GoogleAuthProvider();
  p.setCustomParameters({ prompt: 'select_account' });
  return p;
}

// ---------- session ----------
function onUser(u) {
  stopSync();
  user = u;
  if (!u) {
    // signed out somewhere else (or the session ended): don't leave their classes on this device
    if (owner()) { setOwner(null); hooks.clear(); }
    setStatus('');
    render();
    return;
  }
  render();
  listen();
}

function listen() {
  synced = false;
  const uid = user.uid;
  unsub = fb.F.onSnapshot(ref(uid), { includeMetadataChanges: true }, (snap) => {
    if (user?.uid !== uid) return;
    if (snap.metadata.fromCache) { if (!synced) setStatus('offline'); return; } // wait for the server's copy
    if (snap.metadata.hasPendingWrites) return; // our own write
    settle(snap.exists() ? snap.data() : null);
  }, () => { if (user?.uid === uid) { deaf = true; setStatus('offline'); } });
}

// the server's copy: the first one after signing in on this device, or another device changed it
function settle(remote) {
  const first = !synced;
  synced = heard = true;
  if (!remote && !first && !owner()?.dirty) { setStatus('saved'); return; }
  ids = idsOf(remote);
  const r = reconcile({ owner: owner(), uid: user.uid, local: hooks.local(), remote });
  setOwner(r.owner);
  if (r.doc) hooks.apply(r.doc);
  if (r.push) { flush(); return; }
  clearTimeout(timer); timer = 0;
  setStatus('saved');
  heal(remote);
}

function stopSync() {
  if (unsub) unsub();
  unsub = null;
  synced = heard = deaf = false;
  clearTimeout(timer); timer = 0;
  clearTimeout(again); again = 0;
}

// app.js calls this after every local save
function changed() {
  const o = owner();
  if (!user) {
    // a signed-in student editing before Google has answered: keep the edit for the next sync
    if (o) setOwner({ ...o, dirty: true });
    return;
  }
  if (!o || o.uid !== user.uid) return; // the first-sign-in merge hasn't run yet; it will include this
  setOwner({ ...o, dirty: true });
  if (!synced) return;
  clearTimeout(timer);
  timer = setTimeout(flush, WRITE_MS);
  setStatus('saving');
}

// this device's copy as one write, remembered (owner.sent) until the server confirms it: a page closed before the answer
// can tell later whether it arrived
function newWrite() {
  const id = Math.random().toString(36).slice(2, 10), doc = hooks.local(), o = owner();
  ids = addId(ids, id);
  setOwner({ ...o, uid: user.uid, dirty: true, sent: [...(o?.sent || []), { id, doc }].slice(-3) });
  return { id, doc, data: { ...doc, updatedAt: { at: fb.F.serverTimestamp(), ids } } };
}

// Save. The account is read in the same step, so what another device saved meanwhile is merged, never replaced.
async function flush() {
  clearTimeout(timer); timer = 0;
  clearTimeout(again); again = 0;
  if (!user || !synced) return;
  if (navigator.onLine === false) { setStatus('offline'); return; } // (sent when the connection is back)
  const uid = user.uid, mine = ++gen, was = owner(), w = newWrite();
  sending++;
  setStatus('saving');
  clearTimeout(slow);
  slow = setTimeout(() => { if (mine === gen && status === 'saving') setStatus('offline'); }, 5000);
  try {
    const moved = await fb.F.runTransaction(fb.db, async (tx) => {
      const s = await tx.get(ref(uid)), remote = s.exists() ? s.data() : null;
      if (mine !== gen || user?.uid !== uid) return null; // a newer save is on its way
      const known = !remote || [was?.base, ...(was?.sent || []).map((x) => x.doc)].some((d) => d && sameDoc(d, remote));
      if (!known) return remote;
      tx.set(ref(uid), w.data);
      return null;
    });
    if (mine !== gen || user?.uid !== uid) return;
    if (moved) { settle(moved); return; }
    heard = true;
    // confirmed: it is the synced copy now (an edit made meanwhile stays unsaved)
    // (not in the list any more: settle() already saw it arrive)
    if (owner()?.sent?.some((x) => x.id === w.id)) setOwner({ uid, dirty: !!timer, base: w.doc });
    if (!timer) setStatus('saved');
  } catch (e) {
    if (mine !== gen) return;
    // the rules said no: waiting for a connection won't help (tried again with the next edit or visit)
    if (e?.code === 'permission-denied' || e?.code === 'invalid-argument') { setStatus('refused'); return; }
    setStatus('offline');
    again = setTimeout(resend, RETRY_MS);
  } finally { sending--; }
}
function resend() {
  if (user && deaf) { stopSync(); listen(); return; } // (the first copy that arrives sends what's unsaved)
  if (user && synced && !timer && owner()?.dirty) flush();
}

// The page is going away and can't wait for an answer: send as is. Only when this page has heard from the server since it
// was last in view; otherwise the edit stays marked unsaved and is merged the next time the site opens.
function leave() {
  if (!(timer || sending) || !user || !synced || !heard || navigator.onLine === false) return;
  clearTimeout(timer); timer = 0;
  gen++;
  fb.F.setDoc(ref(user.uid), newWrite().data).catch(() => {});
}

// ---------- actions ----------
function signIn() {
  if (!fb) return;
  msg('');
  // straight from the tap (no await first), or iOS Safari blocks the popup
  fb.A.signInWithPopup(fb.auth, provider()).catch((e) => {
    if (e?.code === 'auth/popup-blocked') msg('Allow pop-ups to sign in');
    else if (!/popup-closed|cancelled-popup/.test(e?.code || '')) msg('Sign-in failed. Try again.');
  });
}

async function signOut() {
  if (!fb || !user) return;
  const u = user, waiting = () => user === u && owner()?.uid === u.uid && owner().dirty;
  const known = status === 'refused'; // they saw "Not saved" before tapping: let them go
  if (timer || waiting()) {
    flush();
    for (let i = 0; i < 40 && waiting() && !/offline|refused/.test(status); i++) await new Promise((r) => setTimeout(r, 100));
    if (user !== u) return;
    // still not in the account: signing out would delete the only copy
    if (waiting() && !known) { if (status !== 'refused') setStatus('offline'); return; }
  }
  stopSync();
  setOwner(null);
  hooks.clear();
  await fb.A.signOut(fb.auth).catch(() => {});
}

// second tap of "Delete account": deletes the doc, then the sign-in. Google wants a recent sign-in to
// delete an account, so an older session re-confirms in a popup first (opened straight from the tap).
function deleteAccount() {
  const u = user;
  if (!fb || !u) return;
  const recent = Date.now() - Date.parse(u.metadata.lastSignInTime || 0) < 4 * 60e3;
  const ready = recent ? Promise.resolve() : fb.A.reauthenticateWithPopup(u, provider());
  msg('');
  ready.then(async () => {
    const backup = hooks.local();
    stopSync();
    await fb.F.deleteDoc(ref(u.uid));
    try {
      await fb.A.deleteUser(u);
    } catch (e) {
      // not deleted: put their data back
      await fb.F.setDoc(ref(u.uid), { ...backup, updatedAt: fb.F.serverTimestamp() }).catch(() => {});
      if (user?.uid === u.uid) listen();
      throw e;
    }
    setOwner(null);
    hooks.clear();
  }).catch((e) => {
    msg(e?.code === 'auth/user-mismatch' ? 'Pick the same Google account' : /popup-closed|cancelled-popup/.test(e?.code || '') ? '' : 'Not deleted. Try again.');
    armDelete(false);
  });
}

// ---------- the sheet ----------
function msg(t) { $('acctMsg').textContent = t; }
function setStatus(s) {
  status = s;
  render();
}
function armDelete(on) {
  const b = $('acctDelete');
  b.dataset.armed = on ? '1' : '';
  b.textContent = on ? 'Delete forever' : 'Delete account';
}

// (the account's answer never moves the menu's buttons under a finger)
const render = () => whenReleased(draw);
function draw() {
  const signedIn = !!user;
  const p = $('profile');
  p.classList.toggle('in', signedIn);
  p.classList.toggle('warn', signedIn && /offline|refused/.test(status));
  hooks.user?.(signedIn ? { name: user.displayName || '', email: user.email || '' } : null); // Home's greeting
  $('acctOut').hidden = signedIn;
  $('acctIn').hidden = !signedIn;
  $('acctSignOut').hidden = !signedIn;
  // Sign in and Create an account are the same Google sign-in (a new Google sign-in makes the account)
  $('acctGoogle').disabled = $('acctCreate').disabled = !fb;
  $('acctGoogle').textContent = fb || !failed ? 'Sign in' : 'Sign-in unavailable offline';
  if (signedIn) {
    $('acctName').textContent = user.displayName || '';
    $('acctEmail').textContent = user.email || '';
    const s = !synced && !/offline|refused/.test(status) ? 'saving' : status || 'saved';
    $('acctSync').dataset.s = s === 'refused' ? 'offline' : s; // (same color)
    $('acctSyncText').textContent = { saving: 'Saving…', saved: 'Saved', offline: 'Offline, will save', refused: 'Not saved' }[s];
  }
}

// the account part of the profile circle's menu (Home, top right): fresh each time it opens
function wireSheet() {
  $('profile').addEventListener('click', () => {
    msg(''); armDelete(false); $('acctMore').setAttribute('aria-expanded', 'false'); $('acctSettings').hidden = true;
    render();
  });
  $('acctGoogle').addEventListener('click', signIn);
  $('acctCreate').addEventListener('click', signIn);
  $('acctSignOut').addEventListener('click', signOut);
  $('acctMore').addEventListener('click', () => {
    const open = $('acctSettings').hidden;
    $('acctSettings').hidden = !open;
    $('acctMore').setAttribute('aria-expanded', String(open));
    armDelete(false);
  });
  $('acctDelete').addEventListener('click', () => { if ($('acctDelete').dataset.armed) deleteAccount(); else armDelete(true); });
}
