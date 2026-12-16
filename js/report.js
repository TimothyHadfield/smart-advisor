// Report a mistake, the pure parts (no DOM, no Firebase, so Node tests can run them).
//
// A report is one small Firestore doc in reports/{auto id}, written by anyone (signed in or not) and readable
// only by the site's owner (firestore.rules):
//   { text, program?, programId?, year?, code?, title?, page?, build?, at }
// text = what the student typed · the rest = where they were, filled in by the page (js/reportui.js) ·
// at = the server's time (js/account.js adds it). No name, email or account id is ever put in a report.
// firestore.rules holds the same field list and sizes: change both together (tests/rules.emulator.mjs).
export const MAX = { text: 1000, field: 200 };
export const FIELDS = ['program', 'programId', 'year', 'code', 'title', 'page', 'build'];
// one device: a pause between two reports, and a few a day (the rules can't count for someone with no account)
export const GAP_MS = 30_000;
export const PER_DAY = 10;
const DAY_MS = 86_400_000;

const oneLine = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

/** The doc to store, or null when nothing was typed. Everything is trimmed and cut to the rule's sizes. */
export function reportDoc(ctx = {}, text = '') {
  const t = String(text ?? '').replace(/\r\n?/g, '\n').trim().slice(0, MAX.text);
  if (!t) return null;
  const doc = { text: t };
  for (const k of FIELDS) {
    const v = oneLine(ctx?.[k]).slice(0, MAX.field);
    if (v) doc[k] = v;
  }
  return doc;
}

/** What the sheet shows under its title, so the student sees what goes with their words. */
export function contextLine(ctx = {}) {
  return [oneLine(ctx.program) || oneLine(ctx.programId), [oneLine(ctx.code), oneLine(ctx.title)].filter(Boolean).join(' '), oneLine(ctx.year)].filter(Boolean).join(' · ');
}

const times = (log) => (Array.isArray(log) ? log.filter((t) => Number.isFinite(t)) : []);

/** May this device send one now? '' = yes · 'wait' = one was just sent · 'day' = too many today. */
export function sendCheck(log, now) {
  const recent = times(log).filter((t) => t <= now && now - t < DAY_MS);
  if (recent.some((t) => now - t < GAP_MS)) return 'wait';
  return recent.length >= PER_DAY ? 'day' : '';
}

/** The log after a report went out (only the last day is kept). */
export function logSent(log, now) {
  return [...times(log).filter((t) => t <= now && now - t < DAY_MS), now];
}
