// reports.html: the mistake reports students sent (js/report.js), newest first. Only the site's owner can
// read them: firestore.rules checks the sign-in, so for anyone else the list simply doesn't load. The page
// itself holds no secret and names nobody. Delete removes a handled report (two taps).
import { SDK, CONFIG, EMU } from './account.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const say = (t) => { $('rpState').textContent = t; };
let fb = null;

const when = (ts) => { const d = ts?.toDate ? ts.toDate() : null; return d ? d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''; };
// the site, opened on the report's program(s)
const openURL = (r) => (r.programId ? `./?p=${encodeURIComponent(String(r.programId).split('+').join(','))}` : '');

function row(id, r) {
  const what = [r.program || r.programId, [r.code, r.title].filter(Boolean).join(' '), r.year].filter(Boolean).join(' · ');
  const small = [when(r.at), r.page, r.build ? `site ${String(r.build).slice(0, 16).replace('T', ' ')}` : ''].filter(Boolean).join(' · ');
  const url = openURL(r);
  return `<li data-id="${esc(id)}"><b>${esc(what) || 'No program'}</b><p>${esc(r.text)}</p><small>${esc(small)}</small>`
    + `<span class="rp-act">${url ? `<a href="${esc(url)}">Open program</a>` : ''}<button type="button" class="ghost" data-del>Delete</button></span></li>`;
}

async function show(user) {
  $('rpList').innerHTML = '';
  $('rpSign').hidden = !!user;
  $('rpOut').hidden = !user;
  if (!user) { say('Sign in to read the reports.'); return; }
  say('Loading…');
  try {
    const { F, db } = fb;
    const snap = await F.getDocs(F.query(F.collection(db, 'reports'), F.orderBy('at', 'desc'), F.limit(200)));
    say(snap.empty ? 'No reports.' : `${snap.size} report${snap.size === 1 ? '' : 's'}${snap.size === 200 ? ' (the newest 200)' : ''}`);
    $('rpList').innerHTML = snap.docs.map((d) => row(d.id, d.data())).join('');
  } catch (e) {
    say(e?.code === 'permission-denied' ? `Only the site’s owner can read these. Signed in as ${user.email || 'another account'}.` : 'Could not load. Check your connection and reload.');
  }
}

async function start() {
  const [appM, A, F] = await Promise.all([
    import(`${SDK}/firebase-app.js`), import(`${SDK}/firebase-auth.js`), import(`${SDK}/firebase-firestore.js`)]);
  const app = appM.initializeApp(CONFIG);
  const auth = A.getAuth(app), db = F.getFirestore(app);
  if (EMU) {
    A.connectAuthEmulator(auth, 'http://127.0.0.1:9106', { disableWarnings: true });
    F.connectFirestoreEmulator(db, '127.0.0.1', 8086);
    window.__saEmuSignIn = (sub, email, name) => A.signInWithCredential(auth,
      A.GoogleAuthProvider.credential(JSON.stringify({ sub, email, name, email_verified: true })));
  }
  fb = { A, F, auth, db };
  A.onAuthStateChanged(auth, show);
  $('rpSign').addEventListener('click', () => {
    const p = new A.GoogleAuthProvider();
    p.setCustomParameters({ prompt: 'select_account' });
    A.signInWithPopup(auth, p).catch((e) => { if (!/popup-closed|cancelled-popup/.test(e?.code || '')) say('Sign-in failed. Try again.'); });
  });
  $('rpOut').addEventListener('click', () => A.signOut(auth));
  // Delete: the first tap asks, the second deletes
  $('rpList').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-del]');
    if (!b) return;
    if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Delete forever'; setTimeout(() => { if (b.isConnected) { b.dataset.armed = ''; b.textContent = 'Delete'; } }, 4000); return; }
    const li = b.closest('li');
    try { await F.deleteDoc(F.doc(db, 'reports', li.dataset.id)); li.remove(); } catch { say('Not deleted. Try again.'); }
  });
}

start().catch(() => say('Could not load. Check your connection and reload.'));
