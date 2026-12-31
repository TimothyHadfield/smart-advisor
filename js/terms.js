// Which UVU semester is it? The one answer for the plan (js/planner.js), the Schedule (js/schedule.js) and the data
// scripts (scripts/lib/banner.mjs, scripts/build-seasons.mjs). Pure.
//
// A semester can be planned until UVU's registration for it closes; the day after, it counts as in session (Tim's go,
// 2026-12-31). So on Jan 1 to 19 the plan still starts with Spring, and "in session" is still Fall.

// the last day to register, the same calendar day each year as far as UVU has posted (data/uvu-dates.json "openEnds")
const LAST_DAY = { Spring: '01-19', Summer: '05-17', Fall: '08-25' };
// semesters where UVU's day differs from that: { 202820: '2028-01-18' } (tests/terms.test.mjs compares every posted one)
const EXACT = {};
const SEASON_CODE = { Spring: 20, Summer: 30, Fall: 40 };

const lastDay = (season, year) => EXACT[`${year}${SEASON_CODE[season]}`] || `${year}-${LAST_DAY[season]}`;
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The semester in session on a date: the latest one whose registration has closed. { season, year } */
export function currentTerm(date = new Date()) {
  const day = ymd(date), year = date.getFullYear();
  for (const season of ['Fall', 'Summer', 'Spring']) if (day > lastDay(season, year)) return { season, year };
  return { season: 'Fall', year: year - 1 };
}

/** The same as a Banner code: yyyy20 = Spring, yyyy30 = Summer, yyyy40 = Fall. */
export function currentTermCode(date = new Date()) {
  const t = currentTerm(date);
  return `${t.year}${SEASON_CODE[t.season]}`;
}

/** "Fall 2026" -> "202640"; null when it names no semester. */
const codeOf = (label) => { const m = /^(Spring|Summer|Fall) (\d{4})$/.exec(label || ''); return m ? `${m[2]}${SEASON_CODE[m[1]]}` : null; };

// ---------- an audit's in-progress classes, each under its own semester ----------
/** An audit's in-progress rows ([{ code, term? }]) by semester code; a row that names none belongs to the one in session. */
export function ipByTerm(rows, now = currentTermCode()) {
  const out = {};
  for (const r of rows) (out[codeOf(r.term) || now] ??= []).push(r.code);
  return out;
}

/**
 * The in-progress classes that belong to one semester, never another's.
 *   code: "202720" · saved: the ones an import filed under it (imports before 2026-12-31 filed every semester's there)
 *   all: every in-progress class · when: class -> "Fall 2026" (from the audit) · last: the audit's latest semester
 */
export function ipOfTerm({ code, saved = [], all = [], when = {}, last = null, now = currentTermCode() }) {
  const known = (c) => codeOf(when[c]);
  if (saved.length) return saved.filter((c) => (known(c) || code) === code);
  // a class with no semester (an import before 2026-10-18): the audit's latest one
  return all.filter((c) => (known(c) || codeOf(last) || now) === code);
}
