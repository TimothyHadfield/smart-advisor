// Report a mistake: the small sheet (#rptDlg). Two taps from wherever the student is: "Report a mistake"
// (the class panel, the Matriculation sheet, the plan's summary, Settings), type what's wrong, Send.
// Where they were (program, class, catalog year, screen, the site's version) goes with it; no name or
// account does. Stored in the site's own Firestore (js/account.js `report`), so nobody needs GitHub.
import { reportDoc, contextLine, sendCheck, logSent, MAX } from './report.js';

const KEY = 'smart-advisor:reports'; // this device's send times (the per-device limit, js/report.js)
const WORDS = {
  empty: 'Type what looks wrong',
  wait: 'Just sent one. Try again in a moment.',
  day: 'That’s a lot for one day. Try again tomorrow.',
  fail: 'Not sent. Check your connection and try again.',
  sent: 'Sent. Thank you.',
};

/** deps: $ · openDlg(dialog) · toast(text) · send(doc) -> Promise · context() -> { program, programId, year, page } */
export function initReport({ $, openDlg, toast, send, context }) {
  const dlg = $('rptDlg'), box = $('rptText'), go = $('rptSend');
  let ctx = {}, busy = false;
  const log = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
  const msg = (t) => { $('rptMsg').textContent = t; };
  // the site's version, as Settings shows it (the page's deploy time)
  const build = () => { const d = new Date(document.lastModified); return Number.isNaN(d.getTime()) ? '' : d.toISOString(); };

  box.maxLength = MAX.text;
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  $('rptCancel').addEventListener('click', () => dlg.close());
  // closing hands the focus back to the class panel under it: no focus ring around a whole sheet
  dlg.addEventListener('close', () => { const a = document.activeElement; if (a?.tagName === 'DIALOG') a.blur(); });
  box.addEventListener('input', () => msg(''));
  go.addEventListener('click', async () => {
    if (busy) return;
    const doc = reportDoc(ctx, box.value);
    if (!doc) { msg(WORDS.empty); box.focus(); return; }
    const why = sendCheck(log(), Date.now());
    if (why) { msg(WORDS[why]); return; }
    busy = true; go.disabled = true; msg('');
    try {
      await send(doc);
      try { localStorage.setItem(KEY, JSON.stringify(logSent(log(), Date.now()))); } catch {}
      dlg.close();
      toast(WORDS.sent);
    } catch {
      msg(WORDS.fail);
    } finally {
      busy = false; go.disabled = false;
    }
  });

  /** Open the sheet. extra = { code, title, page } for the thing the student was looking at. */
  return function open(extra = {}) {
    const base = context();
    ctx = { ...base, ...extra, page: [base.page, extra.page].filter(Boolean).join(' · '), build: build() };
    $('rptCtx').textContent = contextLine(ctx);
    box.value = '';
    msg('');
    openDlg(dlg);
    box.focus(); // the keyboard comes up with the sheet: type, then Send
  };
}
