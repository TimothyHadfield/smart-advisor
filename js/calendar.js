// UVU's published dates per semester (data/uvu-dates.json, read from https://www.uvu.edu/schedule/…) and the calendar
// file (.ics) of a schedule. Pure: js/app.js and Node tests.
import { meetingsOf, codeOf } from './schedule.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const utc = (iso) => new Date(`${iso}T00:00:00Z`);
const iso = (d) => d.toISOString().slice(0, 10);
export const dayLabel = (s) => `${DOW[utc(s).getUTCDay()]} ${MON[+s.slice(5, 7) - 1]} ${+s.slice(8)}`;

// the day a student with these earned credits may register: the first of UVU's bands they reach
export function registerDay(term, earned) {
  return (term?.priority || []).find((b) => earned >= b.min) || null;
}
// The credits a student has earned, from the Classes view's groups (js/classes.js classGroups): classes in progress,
// failed, withdrawn or left incomplete don't count, AP and transfer do. null = some class's credits aren't known.
const NOT_EARNED = /^(E|F|W|UW|I|IP|NC|U|AU|NR)$/i;
export function earnedCredits(groups) {
  const rows = groups.filter((g) => ['taken', 'apce', 'other'].includes(g.key)).flatMap((g) => g.rows).filter((r) => !NOT_EARNED.test(String(r.grade || '').trim()));
  if (rows.some((r) => !(Number(r.credits) >= 0) || r.credits == null)) return null;
  return Math.round(rows.reduce((a, r) => a + Number(r.credits), 0) * 2) / 2;
}
// What the Schedule says about registering, or null when UVU has posted no dates for the term.
//   earned: credits finished (classes in progress not counted: UVU says "credit hours earned")
//   known:  whether the student's credits are known (an audit was read); without, the days' whole range is said
//   today:  "2026-12-01"
// -> { text, until } (until = the last day to add a class without permission)
export function registration(term, { earned = 0, known = false, today }) {
  if (!term?.priority?.length) return null;
  const bands = term.priority, first = bands[0].date, last = bands[bands.length - 1].date;
  const until = term.openEnds;
  if (today > until) return { text: `Registration closed ${dayLabel(until)}`, until };
  const mine = known ? registerDay(term, earned) : null;
  // (7 a.m.: on the day itself it says the time, the day after it is simply open)
  const from = mine ? mine.date : last;
  if (today > from) return { text: `Registration open until ${dayLabel(until)}`, until };
  if (mine) return { text: `Register from ${dayLabel(mine.date)}, 7 am (${mine.min ? `${mine.min}+ credits earned` : 'under 15 credits earned'}; you have ${earned})`, until };
  return { text: `Registration opens ${dayLabel(first)} – ${dayLabel(last)}, by credits earned`, until };
}

// ---------- calendar file ----------
const ICS_DAY = { M: 'MO', T: 'TU', W: 'WE', R: 'TH', F: 'FR', S: 'SA', U: 'SU' };
const DOW_OF = { U: 0, M: 1, T: 2, W: 3, R: 4, F: 5, S: 6 };
const text = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const stamp = (day, min) => `${day.replace(/-/g, '')}T${String(Math.floor(min / 60)).padStart(2, '0')}${String(min % 60).padStart(2, '0')}00`;
// lines over 75 bytes are folded
function fold(line) {
  const enc = new TextEncoder();
  let out = '', n = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (n + b > 73) { out += '\r\n '; n = 1; }
    out += ch; n += b;
  }
  return out;
}
const ZONE = ['BEGIN:VTIMEZONE', 'TZID:America/Denver',
  'BEGIN:DAYLIGHT', 'DTSTART:20070311T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU', 'TZOFFSETFROM:-0700', 'TZOFFSETTO:-0600', 'TZNAME:MDT', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'DTSTART:20071104T020000', 'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU', 'TZOFFSETFROM:-0600', 'TZOFFSETTO:-0700', 'TZNAME:MST', 'END:STANDARD',
  'END:VTIMEZONE'];

// Every day a class meets, as weekly events. A section's own start/end dates, never past the last day of classes
// (finals are at other times), never on a day UVU is closed.
//   secs: section rows · term: data/uvu-dates.json terms[code] · name(sec): its title
// -> [{ sec, name, days, s, e, first, last, skip: [iso days] }], and the sections with no meeting time
// (UVU's weekend classes, Fridays and Saturdays, have their own first and last day)
const isWeekend = (sec, term) => !!term.weekend && (sec.sd === term.weekend.begin || meetingsOf(sec).some((m) => m.day === 'S'));
export function weeklyEvents(secs, term, name = (s) => s.title || codeOf(s)) {
  const events = [], untimed = [];
  for (const sec of secs) {
    const by = new Map();
    for (const m of meetingsOf(sec)) {
      // (a class added by hand has no dates of its own: the whole semester)
      const from = [m.sd, term.begin].filter(Boolean).sort().pop(), to = [m.ed, isWeekend(sec, term) ? term.weekend.end : term.end].filter(Boolean).sort()[0];
      const k = `${m.s}-${m.e}-${from}-${to}`;
      if (!by.has(k)) by.set(k, { s: m.s, e: m.e, from, to, days: [] });
      by.get(k).days.push(m.day);
    }
    if (!by.size) untimed.push(sec);
    // (UVU lists some meetings twice, e.g. every date on its own and the whole semester: a day goes in once)
    const seen = new Set();
    for (const x of [...by.values()].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))) {
      const on = new Set(x.days.map((d) => DOW_OF[d])), off = new Set(term.noClass || []);
      const all = [];
      for (let d = utc(x.from); iso(d) <= x.to; d.setUTCDate(d.getUTCDate() + 1)) if (on.has(d.getUTCDay())) all.push(iso(d));
      const meets = all.filter((d) => !off.has(d) && !seen.has(`${d} ${x.s} ${x.e}`)), in_ = new Set(meets);
      for (const d of meets) seen.add(`${d} ${x.s} ${x.e}`);
      if (!meets.length) continue;
      events.push({ sec, name: name(sec), days: [...new Set(x.days)], s: x.s, e: x.e, first: meets[0], last: meets[meets.length - 1], skip: all.filter((d) => d > meets[0] && d < meets[meets.length - 1] && !in_.has(d)) });
    }
  }
  return { events, untimed };
}
export function buildICS(secs, term, { name, room = () => '', now = new Date(), code = '' } = {}) {
  const { events } = weeklyEvents(secs, term, name);
  const dt = now.toISOString().replace(/[-:]|\.\d+/g, '');
  const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Smart Advisor//Schedule//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', ...ZONE];
  events.forEach((v, i) => {
    const s = v.sec;
    out.push('BEGIN:VEVENT', `UID:${code}-${s.crn || codeOf(s).replace(/\W/g, '')}-${i}@smart-advisor`, `DTSTAMP:${dt}`,
      `DTSTART;TZID=America/Denver:${stamp(v.first, v.s)}`, `DTEND;TZID=America/Denver:${stamp(v.first, v.e)}`,
      `RRULE:FREQ=WEEKLY;WKST=SU;UNTIL=${untilUTC(v.last)};BYDAY=${v.days.map((d) => ICS_DAY[d]).join(',')}`,
      ...(v.skip.length ? [`EXDATE;TZID=America/Denver:${v.skip.map((d) => stamp(d, v.s)).join(',')}`] : []),
      `SUMMARY:${text(v.name === codeOf(s) || !v.name ? codeOf(s) : `${v.name} (${codeOf(s)})`)}`);
    if (room(s)) out.push(`LOCATION:${text(room(s))}`);
    const d = [s.crn ? `CRN ${s.crn}` : '', s.sec ? `Section ${s.sec}` : '', s.instr ? s.instr.split(',')[0] : ''].filter(Boolean).join(' · ');
    if (d) out.push(`DESCRIPTION:${text(d)}`);
    out.push('END:VEVENT');
  });
  out.push('END:VCALENDAR');
  return `${out.map(fold).join('\r\n')}\r\n`;
}
// the end of that day in Utah, whatever the season, is before 07:00 UTC the next morning
function untilUTC(day) {
  const d = utc(day); d.setUTCDate(d.getUTCDate() + 1);
  return `${iso(d).replace(/-/g, '')}T060000Z`;
}
