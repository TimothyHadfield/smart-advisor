// New builds reach phones without a hard refresh.
//
// GitHub Pages serves every file with `Cache-Control: max-age=600` and one shared Last-Modified (the
// deploy time), so a phone can keep running an old build from its cache for up to 10 minutes after a
// deploy. On load, and when the tab comes back into view (at most once a minute), this asks the server
// for the page's live Last-Modified. "What I'm running" is the oldest Last-Modified among the page and
// the startup code files as the browser cached them. A newer live date is only a hint, because GitHub's
// servers stamp one deploy a few seconds apart: the live files are then compared with the cached ones.
// If they really differ: refetch those files past the cache, then reload once. Any error or missing header = do nothing.
// Loaded by its own <script> tag so a crash in app.js can't stop it. Also shows the version in Settings.
import { released } from './press.js';

// css + every module loaded at startup (static imports from js/app.js down; pdftext.js and Firebase
// load later and are not needed for the first paint). tests/fresh.test.mjs checks this list.
export const STARTUP = ['css/app.css', 'js/fresh.js', 'js/app.js', 'js/planner.js', 'js/phases.js', 'js/rules.js', 'js/gened.js', 'js/home.js', 'js/layout.js',
  'js/audit.js', 'js/sync.js', 'js/account.js', 'js/programs.js', 'js/schedule.js', 'js/uistate.js',
  'js/mysched.js', 'js/mineui.js', 'js/classes.js', 'js/hover.js', 'js/matric.js', 'js/application.js', 'js/sources.js', 'js/clsinfo.js', 'js/glossary.js',
  'js/groups.js', 'js/shortnames.js', 'js/picknames.js', 'js/curprereqs.js', 'js/touch.js', 'js/auditfile.js', 'js/difficulty.js', 'js/calendar.js', 'js/minors.js', 'js/credit.js',
  'js/terms.js', 'js/panel.js', 'js/incoming.js', 'js/start.js', 'js/startui.js', 'js/report.js', 'js/reportui.js', 'js/plancap.js', 'js/rows.js', 'js/press.js'];

const KEY = 'smart-advisor:fresh'; // sessionStorage: the live Last-Modified we already reloaded for
const SAME_KEY = 'smart-advisor:fresh-same'; // sessionStorage: the live Last-Modified whose files proved the same as ours
const EVERY_MS = 60_000;
const SKEW_MS = 10_000;     // one deploy's dates lie within this (seen: 1-6 s)
const ONE_BUILD_MS = 60_000; // cached files further apart than this come from different deploys

// ms since epoch, or NaN for a missing/unparseable date
export const toMs = (s) => (s ? Date.parse(s) : NaN);

// Reload when the live build is newer than the oldest thing running, unless we already reloaded for
// this live value (loop guard). Anything missing or unparseable = no.
export function shouldReload({ live, running, reloadedFor = null }) {
  const l = toMs(live);
  if (!Number.isFinite(l) || !running?.length) return false;
  const r = running.map(toMs);
  if (r.some((x) => !Number.isFinite(x))) return false;
  if (reloadedFor && Math.abs(l - toMs(reloadedFor)) <= SKEW_MS) return false;
  return l > Math.min(...r);
}

// The hint said "newer". pairs = [{ was, wasAt, now, nowAt }]: each file's cached text and date, its live text
// and date. 'new' = really another build; 'same' = the same files under another date (another server, or a
// deploy of notes); 'wait' = a server that doesn't have the new files yet. Cached dates from two deploys =
// a mix of builds (or the page's own copy is gone from the cache): 'new', as before.
export function compareBuilds({ live, pageAt, pairs }) {
  const dates = [toMs(pageAt), ...pairs.map((p) => toMs(p.wasAt))];
  if (dates.some((d) => !Number.isFinite(d))) return 'wait';
  if (Math.max(...dates) - Math.min(...dates) > ONE_BUILD_MS) return 'new';
  if (pairs.some((p) => !(toMs(p.nowAt) >= toMs(live) - ONE_BUILD_MS))) return 'wait';
  return pairs.some((p) => p.was !== p.now) ? 'new' : 'same';
}

// "Oct 17, 2026, 6:52 PM"
export const versionText = (d) => {
  const t = d instanceof Date ? d : new Date(d);
  return Number.isNaN(t.getTime()) ? '' : 'Version ' + t.toLocaleString('en-US',
    { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
};

const busy = () => {
  if (document.querySelector('dialog[open]')) return true;
  const a = document.activeElement;
  return !!a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
};

// the address this page was opened with (the app rewrites it later): the cache holds the running copy under it
const openedAt = typeof location === 'undefined' ? '' : location.href.split('#')[0];
let last = 0, inFlight = false, foundNew = false;
async function check() {
  if (inFlight || busy()) return;
  inFlight = true;
  last = Date.now();
  try {
    const base = new URL('../', import.meta.url);
    const head = await fetch(location.pathname, { method: 'HEAD', cache: 'no-store' });
    const live = head.ok ? head.headers.get('last-modified') : null;
    if (!live) return;
    const files = STARTUP.map((f) => new URL(f, base).href);
    const cached = await Promise.all(files.map((u) => fetch(u, { cache: 'force-cache' })));
    const at = (r) => (r.ok ? r.headers.get('last-modified') : null);
    let reloadedFor = null, same = null;
    try { reloadedFor = sessionStorage.getItem(KEY); same = sessionStorage.getItem(SAME_KEY); } catch {}
    if (Math.abs(toMs(live) - toMs(same)) <= SKEW_MS || !shouldReload({ live, running: [document.lastModified, ...cached.map(at)], reloadedFor })) return;
    const was = await Promise.all([await fetch(openedAt, { cache: 'force-cache' }), ...cached].map(async (r) => ({ was: await r.text(), wasAt: at(r) })));
    // 'reload' also refreshes the HTTP cache, so a reload below gets the new files without a second download
    const now = await Promise.all([openedAt, ...files].map((u) => fetch(u, { cache: 'reload' })));
    if (now.some((r) => !r.ok && r.status !== 404)) return;
    const pairs = await Promise.all(was.map(async (w, i) => ({ ...w,
      now: now[i].ok ? await now[i].text() : null, nowAt: now[i].ok ? at(now[i]) : live })));
    // files proven the same under a newer date: the page counts as that newer deploy (its cached files now do)
    const pageAt = toMs(same) > toMs(document.lastModified) ? same : document.lastModified;
    const verdict = foundNew ? 'new' : compareBuilds({ live, pageAt, pairs });
    if (verdict === 'same') try { sessionStorage.setItem(SAME_KEY, live); } catch {}
    if (verdict !== 'new') return;
    foundNew = true; // if the student is typing now, the next check reloads (the cache is already new)
    await Promise.all([location.href.split('#')[0], location.pathname].map((u) => fetch(u, { cache: 'reload' })));
    await released(); // (a tap under way counts first)
    if (busy()) return;
    try { sessionStorage.setItem(KEY, live); } catch {}
    location.reload();
  } catch {
    // offline or blocked: keep running what we have
  } finally {
    inFlight = false;
  }
}

function start() {
  const v = document.getElementById('setVer');
  if (v) v.textContent = versionText(document.lastModified);
  const on = location.hostname.endsWith('.github.io') || new URLSearchParams(location.search).has('fresh');
  if (!on) return;
  check();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - last >= EVERY_MS) check();
  });
}

if (typeof document !== 'undefined') start();
