// The unattended program refresh: what it may read (robots.txt), when it must change nothing, and that the
// subject pages it reads give the same class entries as the data on the site.  node --test tests/refresh-guard.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { robotsAllows, verdict, datesNote, LIMITS } from '../scripts/lib/refresh-guard.mjs';
import * as fp from '../scripts/fetch-program.mjs';

const R = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

// catalog.uvu.edu/robots.txt as read on 2026-12-15 (shortened: every line kind it has)
const ROBOTS = `Sitemap: https://catalog.uvu.edu/sitemap.xml
User-agent: *
Disallow: /archives/
Disallow: /admin/
Disallow: /courseleaf/
Disallow: /ribbit/
Disallow: /search/
Disallow: /course-search/api
Disallow: /pdf/
`;

test('robots.txt: program and subject pages may be read; the course API and the archives may not', () => {
  assert.equal(robotsAllows(ROBOTS, '/programs/'), true);
  assert.equal(robotsAllows(ROBOTS, '/courses/ece/'), true);
  assert.equal(robotsAllows(ROBOTS, '/engineering-technology/electrical-computer-engineering/electrical-engineering-bs/'), true);
  assert.equal(robotsAllows(ROBOTS, '/'), true);
  assert.equal(robotsAllows(ROBOTS, '/ribbit/?page=getcourse.rjs&code=ECE%201000'), false);
  assert.equal(robotsAllows(ROBOTS, '/archives/2025-2026/programs/'), false);
  // other shapes of the file
  assert.equal(robotsAllows('User-agent: *\nDisallow: /', '/programs/'), false, 'a site closed to robots');
  assert.equal(robotsAllows('User-agent: *\nDisallow:', '/programs/'), true, 'an empty Disallow allows everything');
  assert.equal(robotsAllows('User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nDisallow: /x/', '/programs/'), true, 'another robot\'s rules are not ours');
  assert.equal(robotsAllows('User-agent: *\nDisallow: /programs/\nAllow: /programs/open/', '/programs/open/a'), true, 'the longest rule wins');
  assert.equal(robotsAllows('User-agent: *\nDisallow: /*.pdf$', '/a/b.pdf'), false);
});

test('the scheduled refresh reads only what robots.txt allows, slowly, under a plain name', () => {
  const run = R('scripts/refresh-programs.mjs'), yml = R('.github/workflows/refresh-programs.yml');
  assert.match(run, /--subject-pages/, 'classes come from the subject pages');
  assert.doesNotMatch(run, /ribbit|archives\//, 'never the course API or the archives');
  assert.match(run, /robotsAllows\(/, 'robots.txt is read first, every run');
  const delay = +(run.match(/'--delay',\s*'(\d+)'/) || [])[1];
  assert.ok(delay >= 1000, 'at most one request a second');
  const ua = (yml.match(/FETCH_UA:\s*'?([^'\n]+)/) || [])[1] || '';
  assert.ok(ua && !/smart|advisor|github|hadfield|@/i.test(ua), 'the user agent names no person or project');
  assert.match(yml, /schedule:/);
  assert.doesNotMatch(yml, /\$\{\{\s*runner\./, 'GitHub refuses a workflow whose job env reads the runner context');
  assert.doesNotMatch(yml, /git add (-A|\.)(\s|$)/m);
  assert.match(yml, /node --test tests\/\*\.test\.mjs/, 'the tests run before anything is committed');
  // fetch-program's course API is still there for a hand run; the subject-page reader must not fall back to it
  assert.match(R('scripts/fetch-program.mjs'), /process\.env\.FETCH_UA/);
});

// two classes as catalog.uvu.edu/courses/ece/ prints them (read 2026-12-15)
const SUBJECT = `<div class="sc_sccoursedescs">
<div class="courseblock"><div class="cols noindent"><span class="text detail-code margin--tiny text--semibold text--big"><strong>ECE 1000.</strong></span>  <span class="text detail-title margin--tiny text--semibold text--big"><strong>Introduction to Electrical and Computer Engineering.</strong></span>  <span class="text detail-hours_html margin--tiny text--semibold text--big"><strong>(3 Credits)</strong></span>  </div><div class="noindent"></div><div class="noindent"><div class="courseblockextra noindent">Prerequisite(s): <a href="/search/?P=MATH%201060" title="MATH 1060" class="bubblelink code" onclick="return showCourse(this, 'MATH 1060');">MATH 1060</a> or higher<br/>
Introduces engineering-problem-solving techniques.<br/>
Lab access fee of $45 applies.</div></div></div><div class="courseblock"><div class="cols noindent"><span class="text detail-code margin--tiny text--semibold text--big"><strong>ECE 2250.</strong></span>  <span class="text detail-title margin--tiny text--semibold text--big"><strong>Circuit Theory.</strong></span>  <span class="text detail-hours_html margin--tiny text--semibold text--big"><strong>(3 Credits)</strong></span>  </div><div class="noindent"></div><div class="noindent"><div class="courseblockextra noindent">Prerequisite(s): <a href="/search/?P=MATH%201210" title="MATH 1210" class="bubblelink code" onclick="return showCourse(this, 'MATH 1210');">MATH 1210</a>, <a href="/search/?P=PHYS%202220" title="PHYS 2220" class="bubblelink code" onclick="return showCourse(this, 'PHYS 2220');">PHYS 2220</a>, <a href="/search/?P=ECE%201000" title="ECE 1000" class="bubblelink code" onclick="return showCourse(this, 'ECE 1000');">ECE 1000</a><br/>
Develops linear circuit theory and its application in the analysis and design of RLC active circuits.<br/>
Lab access fee of $45 for computers applies.</div></div></div>
</div><footer>UVU</footer>`;

test('a subject page gives the same class entries the site already has', () => {
  const page = fp.parseSubjectPage(SUBJECT);
  assert.deepEqual(Object.keys(page), ['ECE 1000', 'ECE 2250']);
  const store = JSON.parse(R('data/courses.json'));
  for (const code of ['ECE 1000', 'ECE 2250']) {
    const { title, credits, prereqText, prereqs } = store[code];
    assert.deepEqual({ title: page[code].title, credits: page[code].credits, prereqText: page[code].prereqText, prereqs: page[code].prereqs }, { title, credits, prereqText, prereqs }, code);
  }
});

const snap = (o = {}) => ({
  year: '2026-2027',
  programs: Object.fromEntries(Array.from({ length: 413 }, (_, i) => [`p${i}`, 'ok'])),
  hashes: Object.fromEntries(Array.from({ length: 413 }, (_, i) => [`p${i}`, 'h'])),
  courses: Object.fromEntries(Array.from({ length: 3900 }, (_, i) => [`C ${1000 + i}`, true])),
  derived: { 'data/courses.json': 'c' },
  ...o,
});
const edit = (base, fn) => { const s = JSON.parse(JSON.stringify(base)); fn(s); return s; };

test('nothing changed: fine, and nothing to commit', () => {
  assert.deepEqual(verdict(snap(), snap()), { ok: true, changed: false, reasons: [], lines: [] });
});

test('a few real changes pass and are listed', () => {
  const after = edit(snap(), (s) => { s.hashes.p3 = 'x'; s.hashes.p9 = 'y'; s.programs.new1 = 'ok'; s.hashes.new1 = 'n'; delete s.programs.p400; delete s.hashes.p400; s.derived['data/courses.json'] = 'd'; });
  const v = verdict(snap(), after);
  assert.equal(v.ok, true);
  assert.equal(v.changed, true);
  assert.match(v.lines.join('\n'), /New programs: new1/);
  assert.match(v.lines.join('\n'), /No longer listed: p400/);
  assert.match(v.lines.join('\n'), /Changed programs \(2\): p3, p9/);
});

test('a suspicious read changes nothing: programs vanish, a new catalog year, a program stops parsing, too much at once, classes lost', () => {
  const b = snap();
  const many = edit(b, (s) => { for (let i = 0; i < LIMITS.programsGone + 1; i++) { delete s.programs[`p${i}`]; delete s.hashes[`p${i}`]; } });
  assert.equal(verdict(b, many).ok, false);
  assert.match(verdict(b, many).reasons[0], /6 programs vanished/);
  assert.equal(verdict(b, edit(b, (s) => { for (let i = 0; i < LIMITS.programsGone; i++) delete s.programs[`p${i}`]; })).ok, true, 'a handful may go');
  assert.equal(verdict(b, { ...b, programs: {}, hashes: {} }).ok, false, 'an empty list');
  assert.match(verdict(b, { ...b, year: '2027-2028' }).reasons[0], /2027-2028 edition/);
  assert.match(verdict(b, edit(b, (s) => { s.programs.p7 = 'failed'; })).reasons[0], /1 program that read fine before could not be read \(p7\)/);
  assert.equal(verdict(edit(b, (s) => { s.programs.p7 = 'failed'; }), edit(b, (s) => { s.programs.p7 = 'failed'; })).ok, true, 'one that never parsed is not news');
  assert.match(verdict(b, edit(b, (s) => { for (let i = 0; i < 80; i++) s.hashes[`p${i}`] = 'x'; })).reasons[0], /80 of 413 programs changed/);
  assert.match(verdict(b, edit(b, (s) => { for (let i = 0; i < 11; i++) s.courses[`C ${1000 + i}`] = false; })).reasons[0], /11 classes lost their catalog entry/);
  assert.match(verdict(b, edit(b, (s) => { for (let i = 0; i < 200; i++) delete s.courses[`C ${1000 + i}`]; })).reasons[0], /Class entries fell from 3900 to 3700/);
});

test('semester dates stay by hand; the refresh only reminds when they are about to run out', () => {
  const dates = JSON.parse(R('data/uvu-dates.json'));
  const last = Object.values(dates.terms).map((t) => t.end).sort().pop();
  assert.equal(datesNote(dates, '2026-12-15'), '', 'today: three semesters ahead');
  assert.match(datesNote(dates, last), /ends on \d{4}-\d\d-\d\d\. Add the next semester\./);
  assert.match(datesNote({ terms: {} }, '2026-12-15'), /no semester dates/);
});
