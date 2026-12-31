// Run: node --test tests/terms.test.mjs
// Which semester is "in session". A semester stays plannable until UVU's registration for it closes (data/uvu-dates.json
// openEnds), then it counts as in session. Before 2026-12-31 it flipped on Jan 1: every plan skipped Spring, ten days
// before Spring classes began, and the Schedule's Spring tab filled itself with the audit's Fall classes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as P from '../js/planner.js';
import { currentTermCode, defaultTerm, splitTerms, termInfo, groupSections, codeOfLabel } from '../js/schedule.js';
import { initMine } from '../js/mineui.js';
import { registration } from '../js/calendar.js';
import { upcomingTerms } from '../scripts/lib/banner.mjs';
import { termOfDate } from '../scripts/build-seasons.mjs';

const J = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url), 'utf8'));
const DATES = J('uvu-dates.json').terms, TERMS = ['202640', '202720', '202730'];
const at = (s, h = '12:00:00') => new Date(`${s}T${h}`);
const term = (label) => { const [season, year] = label.split(' '); return { season, year: +year }; };

// day -> in session · a plan starts · a plan with summers starts · the Schedule opens on
const DAYS = [
  ['2026-10-15', 'Fall 2026', 'Spring 2027', 'Spring 2027', 'Spring 2027'],
  ['2026-12-15', 'Fall 2026', 'Spring 2027', 'Spring 2027', 'Spring 2027'],
  ['2026-12-31', 'Fall 2026', 'Spring 2027', 'Spring 2027', 'Spring 2027'],
  ['2027-01-01', 'Fall 2026', 'Spring 2027', 'Spring 2027', 'Spring 2027'],
  ['2027-01-10', 'Fall 2026', 'Spring 2027', 'Spring 2027', 'Spring 2027'],
  ['2027-01-11', 'Fall 2026', 'Spring 2027', 'Spring 2027', 'Spring 2027'], // classes begin; adding is still open
  ['2027-01-19', 'Fall 2026', 'Spring 2027', 'Spring 2027', 'Spring 2027'], // the last day to register
  ['2027-01-20', 'Spring 2027', 'Fall 2027', 'Summer 2027', 'Summer 2027'],
  ['2027-02-01', 'Spring 2027', 'Fall 2027', 'Summer 2027', 'Summer 2027'],
  ['2027-05-01', 'Spring 2027', 'Fall 2027', 'Summer 2027', 'Summer 2027'],
  ['2027-05-10', 'Spring 2027', 'Fall 2027', 'Summer 2027', 'Summer 2027'],
  ['2027-05-17', 'Spring 2027', 'Fall 2027', 'Summer 2027', 'Summer 2027'],
  ['2027-05-18', 'Summer 2027', 'Fall 2027', 'Fall 2027', null],
  ['2027-08-01', 'Summer 2027', 'Fall 2027', 'Fall 2027', null],
  ['2027-08-19', 'Summer 2027', 'Fall 2027', 'Fall 2027', null],
  ['2027-08-25', 'Summer 2027', 'Fall 2027', 'Fall 2027', null],
  ['2027-08-26', 'Fall 2027', 'Spring 2028', 'Spring 2028', null],
  ['2027-10-15', 'Fall 2027', 'Spring 2028', 'Spring 2028', null],
  ['2027-12-15', 'Fall 2027', 'Spring 2028', 'Spring 2028', null],
];
for (const [day, now, start, summer, opens] of DAYS) {
  test(`${day}: ${now} is in session, a plan starts ${start}`, () => {
    for (const h of ['00:00:01', '12:00:00', '23:59:59']) {
      const date = at(day, h);
      assert.equal(P.termLabel(P.currentTerm(date)), now, 'planner');
      assert.equal(termInfo(currentTermCode(date)).label, now, 'schedule');
      assert.equal(termInfo(termOfDate(date)).label, now, 'seasons builder');
      assert.equal(P.termLabel(P.defaultStartTerm(date)), start);
      assert.equal(P.termLabel(P.defaultStartTerm(date, true)), summer);
    }
    // a Start saved for that semester, and one saved long ago
    assert.equal(P.termLabel(P.planStart(term(start), { date: at(day) })), start);
    assert.equal(P.termLabel(P.planStart(term('Fall 2025'), { date: at(day) })), start);
    if (opens) assert.equal(defaultTerm(TERMS, at(day)), codeOfLabel(opens));
  });
}

test('every semester in uvu-dates.json: plannable on its last registration day, in session the day after', () => {
  for (const [code, d] of Object.entries(DATES)) {
    const after = new Date(at(d.openEnds)); after.setDate(after.getDate() + 1);
    const fix = `UVU's last registration day for ${code} is ${d.openEnds}: put it in EXACT in js/terms.js`;
    assert.ok(currentTermCode(at(d.openEnds, '23:59:59')) < code, fix);
    assert.equal(currentTermCode(after), code, fix);
    // the Schedule's registration line changes on the same day
    assert.match(registration(d, { today: d.openEnds }).text, /open until/);
    assert.match(registration(d, { today: after.toISOString().slice(0, 10) }).text, /closed/);
  }
});

test('Jan 5: Spring is in the term bar with the sections UVU has posted, and the weekly read keeps Fall and Spring', () => {
  const bar = splitTerms({ sections: TERMS, current: currentTermCode(at('2027-01-05')), past: ['Spring 2026', 'Fall 2026'], planned: ['Spring 2027', 'Fall 2027'] });
  assert.deepEqual(bar, { past: ['202620'], current: ['202640', '202720', '202730'], future: ['202740'] });
  const listed = ['202620', '202640', '202720', '202730'].map((code) => ({ code, description: code }));
  assert.deepEqual(upcomingTerms(listed, at('2027-01-04')).map((t) => t.code), ['202640', '202720', '202730']);
  assert.deepEqual(upcomingTerms(listed, at('2027-01-20')).map((t) => t.code), ['202720', '202730']);
});

// ---------- the students ----------
const model = P.buildModel(J('programs/electrical-engineering-bs.json'), { extraCourses: J('prereq-courses.json'), gened: J('gened.json'), seasons: J('seasons.json'), mathPlacement: true });
const groups = Object.fromEntries(TERMS.map((t) => [t, groupSections(J(`sections/${t}.json`).sections)]));
const FALL = ['ECE 2250', 'MATH 2210'], SPRING = ['ECE 2700', 'MATH 2250'];

/** What the Schedule shows for `code` on a day: null = the schedule builder, else the "my classes" list. */
function shown(day, code, { last = null, ip = [], when = {}, terms = {}, starts = null } = {}) {
  const Real = Date, now = at(day).getTime(), html = {};
  const plan = starts ?? P.makePlan(model, new Set(), { start: P.planStart(null, { date: at(day), lastTerm: last && term(last) }) }).semesters.map((s) => s.term);
  const el = (id) => (html[id] ??= { dataset: {}, classList: { toggle() {}, add() {}, remove() {} }, addEventListener() {} });
  globalThis.Date = class extends Real { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } };
  try {
    const mine = initMine({ $: el, esc: String, openDlg() {}, save() { throw new Error('looking must not save'); }, toast() {}, sched: {}, drawWeek() {},
      ratingBadge: () => '', lastName: String, whenFull: () => '', roomOf: () => '', schedCredits: () => '', crLine: () => '', nameLine: (c) => `[${c}]`, schedName: () => '',
      termState: (c) => (terms[c] ??= {}), lastTerm: () => last, planHas: (c) => plan.includes(termInfo(c).label), ipCodes: () => ip, when: () => when });
    if (!mine.isMine(code)) return null;
    mine.render(code, groups[code]);
    return (html.scList.innerHTML.match(/\[[A-Z]+ \d+\w?\]/g) || []).map((x) => x.slice(1, -1));
  } finally { globalThis.Date = Real; }
}
const inTerm = (codes, label) => Object.fromEntries(codes.map((c) => [c, label]));

test('a new student with nothing entered: Spring is the builder until Jan 19', () => {
  for (const d of ['2026-12-31', '2027-01-01', '2027-01-05', '2027-01-11', '2027-01-19']) assert.equal(shown(d, '202720'), null, d);
  assert.deepEqual(shown('2027-01-20', '202720'), [], 'in session: my classes, empty until they are added');
});

test('an audit ending in Fall 2026: Spring is planned, and never shows the Fall classes', () => {
  for (const [name, a] of [['imported since October', { when: inTerm(FALL, 'Fall 2026') }], ['imported before semesters were kept', {}]]) {
    const st = { last: 'Fall 2026', ip: FALL, ...a };
    for (const d of ['2026-12-31', '2027-01-01', '2027-01-05', '2027-01-19']) {
      assert.equal(shown(d, '202720', st), null, `${name}, ${d}: the builder`);
      assert.deepEqual(shown(d, '202640', { ...st, terms: { 202640: { ip: FALL } } }), FALL, `${name}, ${d}: Fall keeps its own`);
    }
    // Spring is in session and no newer audit was read
    for (const d of ['2027-01-20', '2027-02-01']) assert.deepEqual(shown(d, '202720', { ...st, terms: { 202640: { ip: FALL } } }), [], `${name}, ${d}`);
    // the same when the plan has nothing in Spring
    assert.deepEqual(shown('2027-01-05', '202720', { ...st, last: 'Spring 2027', when: inTerm(FALL, 'Fall 2026'), starts: ['Fall 2027'] }), [], name);
  }
});

test('an audit with Spring 2027 already in progress: the plan starts Fall 2027, each semester shows its own classes', () => {
  // (an import before this fix saved every in-progress class under the semester in session)
  const when = { ...inTerm(FALL, 'Fall 2026'), ...inTerm(SPRING, 'Spring 2027') }, ip = [...FALL, ...SPRING];
  for (const d of ['2026-12-15', '2026-12-31', '2027-01-01', '2027-01-05', '2027-01-20', '2027-02-01']) {
    assert.equal(P.termLabel(P.earliestStart({ date: at(d), lastTerm: term('Spring 2027') })), 'Fall 2027', d);
    assert.equal(P.termLabel(P.earliestStart({ date: at(d), lastTerm: term('Spring 2027'), summers: true })), 'Summer 2027', d);
    const st = { last: 'Spring 2027', ip, when, terms: { 202640: { ip } } };
    assert.deepEqual(shown(d, '202720', st), SPRING, `${d} Spring`);
    assert.deepEqual(shown(d, '202640', st), FALL, `${d} Fall`);
  }
});

test('a saved Spring schedule, moved classes and a locked semester are the same on Jan 1', () => {
  const crns = [...groups['202720'].get('ECE 2700')].slice(0, 1).map((s) => s.crn), mine = [{ code: 'ECE 2700', crn: crns[0] }];
  for (const d of ['2026-12-31', '2027-01-01', '2027-01-19']) {
    const terms = { 202720: { add: ['ART 1010'], drop: [], pin: { 'ECE 2700': crns[0] }, crns } }, was = structuredClone(terms);
    assert.equal(shown(d, '202720', { last: 'Fall 2026', terms }), null, `${d}: the builder, which reads the saved choices`);
    assert.deepEqual(terms, was, 'nothing changed');
    // classes added with "Add my schedule" show in either case
    assert.deepEqual(shown(d, '202720', { last: 'Fall 2026', terms: { 202720: { mine } } }), ['ECE 2700']);
    // js/app.js keeps a move or a lock while its semester is not before the plan's earliest
    assert.ok(P.termIndex(term('Spring 2027')) >= P.termIndex(P.earliestStart({ date: at(d), lastTerm: term('Fall 2026') })), d);
  }
  assert.deepEqual(shown('2027-01-20', '202720', { last: 'Fall 2026', terms: { 202720: { mine } } }), ['ECE 2700']);
});

test('importing an audit files each in-progress class under its own semester', async () => {
  const { ipByTerm } = await import('../js/terms.js');
  const rows = [...FALL.map((code) => ({ code, term: 'Fall 2026' })), ...SPRING.map((code) => ({ code, term: 'Spring 2027' })), { code: 'ART 1010' }];
  assert.deepEqual(ipByTerm(rows, '202640'), { 202640: [...FALL, 'ART 1010'], 202720: SPRING }); // no semester on the row: the one in session
});
