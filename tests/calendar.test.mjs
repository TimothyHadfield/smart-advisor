// Registration day + calendar file. Run: node --test tests/calendar.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registration, registerDay, earnedCredits, weeklyEvents, buildICS, dayLabel } from '../js/calendar.js';
import { meetingsOf, usable } from '../js/schedule.js';

const read = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const DATES = read('uvu-dates.json').terms;
const SUMMER = DATES['202730'], SPRING = DATES['202720'];

// ---------- an independent reader of the file: every date and time it puts a class on ----------
const DAY = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
function readICS(ics) {
  const lines = ics.replace(/\r\n /g, '').split('\r\n');
  const out = [];
  let ev = null;
  for (const l of lines) {
    if (l === 'BEGIN:VEVENT') { ev = {}; continue; }
    if (l === 'END:VEVENT') {
      const [, d, t] = /:(\d{8})T(\d{4})00$/.exec(ev.DTSTART);
      const end = /T(\d{4})00$/.exec(ev.DTEND)[1];
      const rule = Object.fromEntries(ev.RRULE.split(':')[1].split(';').map((x) => x.split('=')));
      const on = new Set(rule.BYDAY.split(',').map((x) => DAY[x]));
      const ex = new Set((ev.EXDATE ? ev.EXDATE.split(':')[1].split(',') : []).map((x) => x.slice(0, 8)));
      const until = rule.UNTIL; // UTC
      const dates = [];
      for (let x = Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6)); ; x += 864e5) {
        const day = new Date(x), s = day.toISOString().slice(0, 10).replace(/-/g, '');
        // Utah is 6 or 7 hours behind: the class start in UTC, the later of the two
        const at = new Date(x + (+t.slice(0, 2) + 6) * 36e5 + +t.slice(2) * 6e4).toISOString().replace(/[-:]|\.\d+/g, '');
        if (at > until) break;
        if (on.has(day.getUTCDay()) && !ex.has(s)) dates.push(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}`);
      }
      out.push({ ...ev, t, end, dates });
      ev = null; continue;
    }
    if (ev) { const k = /^[A-Z]+/.exec(l)[0]; ev[k] = l; }
  }
  return out;
}
// what the dates should be, worked out from the section row alone
const U = { U: 0, M: 1, T: 2, W: 3, R: 4, F: 5, S: 6 };
const hm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + String(m % 60).padStart(2, '0');
function expected(sec, d) {
  const out = new Set();
  for (const m of meetingsOf(sec)) {
    const weekend = d.weekend && (sec.sd === d.weekend.begin || meetingsOf(sec).some((x) => x.day === 'S'));
    const last = weekend ? d.weekend.end : d.end;
    for (let x = Date.parse(`${d.begin}T00:00:00Z`); x <= Date.parse(`${last}T00:00:00Z`); x += 864e5) {
      const day = new Date(x), s = day.toISOString().slice(0, 10);
      if (day.getUTCDay() !== U[m.day] || s < (m.sd || d.begin) || s > (m.ed || last) || d.noClass.includes(s)) continue;
      out.add(`${s} ${hm(m.s)}-${hm(m.e)}`);
    }
  }
  return [...out].sort();
}
for (const term of ['202640', '202720']) test(`${term}: every section's file has exactly its class days`, () => {
  const d = DATES[term], rows = read(`sections/${term}.json`).sections.filter(usable);
  let n = 0, days = 0;
  for (const sec of rows) {
    const got = readICS(buildICS([sec], d, { code: term })).flatMap((e) => e.dates.map((x) => `${x} ${e.t}-${e.end}`)).sort();
    assert.deepEqual([...new Set(got)], expected(sec, d), `${sec.subj} ${sec.num} ${sec.crn}`);
    assert.equal(new Set(got).size, got.length, `${sec.crn}: a day twice`);
    if (got.length) { n++; days += got.length; }
  }
  assert.ok(n > 1000 && days > 20000, `${n} sections, ${days} days`);
});
test('the file is valid: CRLF, folded, zone, unique ids, escaped', () => {
  const rows = read('sections/202720.json').sections.filter((s) => usable(s) && meetingsOf(s).length).slice(0, 400);
  const ics = buildICS(rows, SPRING, { code: '202720', name: () => 'A, B; C\\D and a very long name that certainly runs past the seventy-five byte limit é', room: () => 'CS 404' });
  const raw = ics.split('\r\n');
  assert.equal(raw.pop(), '');
  assert.ok(raw.every((l) => Buffer.byteLength(l) <= 75 && !l.includes('\n')));
  const ids = raw.filter((l) => l.startsWith('UID:'));
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ics.includes('BEGIN:VTIMEZONE') && ics.includes('A\\, B\\; C\\\\D'));
});
test('a class added by hand: the whole semester, skipping UVU holidays', () => {
  const ev = readICS(buildICS([{ subj: 'MATH', num: '1210', days: 'MW', start: '0900', end: '0950' }], SPRING));
  assert.equal(ev.length, 1);
  assert.equal(ev[0].dates[0], '2027-01-11');
  assert.equal(ev[0].dates.at(-1), '2027-04-26');
  for (const x of ['2027-01-18', '2027-02-15', '2027-03-15', '2027-03-17']) assert.ok(!ev[0].dates.includes(x), x);
});
test('no times: not in the file, and named', () => {
  const r = weeklyEvents([{ subj: 'ENGL', num: '2010', mode: 'online' }], SPRING);
  assert.equal(r.events.length, 0);
  assert.equal(r.untimed.length, 1);
});
test('registration day: UVU\'s credit bands, each edge', () => {
  const day = (n) => registerDay(SUMMER, n).date;
  assert.deepEqual([0, 14.5, 15, 29.5, 30, 60, 80, 100, 109.5, 110, 150].map(day),
    ['2027-02-17', '2027-02-17', '2027-02-16', '2027-02-16', '2027-02-12', '2027-02-11', '2027-02-10', '2027-02-09', '2027-02-09', '2027-02-08', '2027-02-08']);
  const say = (o) => registration(SUMMER, o).text;
  // the app's count can be short (classes it wasn't told about): the count's day is only ever "with N credits", with every
  // earlier day beside it, and never "open" before everyone may register
  const at64 = 'With 64 credits: Thu Feb 11, 7 am · 80+ Feb 10 · 100+ Feb 9 · 110+ Feb 8';
  for (const today of ['2026-12-01', '2027-02-11', '2027-02-12', '2027-02-17']) assert.equal(say({ earned: 64, known: true, today }), at64, today);
  assert.equal(say({ earned: 3, known: true, today: '2026-12-01' }), 'With 3 credits: Wed Feb 17, 7 am · 15+ Feb 16 · 30+ Feb 12 · 60+ Feb 11 · 80+ Feb 10 · 100+ Feb 9 · 110+ Feb 8');
  assert.equal(say({ earned: 120, known: true, today: '2026-12-01' }), 'With 120 credits: Mon Feb 8, 7 am');
  assert.equal(say({ today: '2026-12-01' }), 'Registration opens Mon Feb 8 – Wed Feb 17, by credits earned');
  for (const known of [true, false]) assert.equal(say({ earned: 64, known, today: '2027-02-18' }), 'Registration open until Mon May 17');
  assert.equal(say({ today: '2027-05-18' }), 'Registration closed Mon May 17');
  // an entry without its days says nothing
  assert.equal(registration({ url: 'x', priority: [{ min: 0, date: '2027-02-17' }] }, { today: '2026-12-01' }), null);
  assert.equal(registration(undefined, { today: '2026-12-01' }), null);
  for (const t of Object.values(DATES)) {
    assert.ok(t.priority.every((b, i, l) => !i || (b.min < l[i - 1].min && b.date > l[i - 1].date)));
    assert.equal(t.priority.at(-1).min, 0);
    assert.ok(t.priority.at(-1).date < t.openEnds && t.begin < t.end && /^https:\/\/www\.uvu\.edu\//.test(t.url));
    // the weekday in the label is the date's own
    for (const b of t.priority) assert.equal(dayLabel(b.date).slice(0, 3), new Date(`${b.date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }));
  }
});
test('credits earned: in progress, failed and withdrawn don\'t count; AP does; an unknown one = not known', () => {
  const g = (key, ...rows) => ({ key, rows: rows.map(([credits, grade]) => ({ credits, grade })) });
  assert.equal(earnedCredits([g('taken', [4, 'A'], [3, 'E'], [3, 'W'], [3, 'D-'], [2, '']), g('apce', [8, 'AP']), g('ip', [4, 'IP']), g('need', [3, '']), g('other', [3, 'B'])]), 20);
  assert.equal(earnedCredits([g('taken', [4, 'A'], [null, 'B'])]), null);
});
