// The unattended program refresh: what it may read (robots.txt), when it must change nothing, and that the
// subject pages it reads give the same class entries as the data on the site.  node --test tests/refresh-guard.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as guard from '../scripts/lib/refresh-guard.mjs';
import * as fp from '../scripts/fetch-program.mjs';
import { programText } from '../scripts/fetch-all.mjs';

const { robotsAllows, verdict, datesNote, keepDate, LIMITS } = guard;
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

// the steps of the workflow file: { name: its text }
const steps = () => Object.fromEntries(R('.github/workflows/refresh-programs.yml').replace(/\r\n/g, '\n').split(/^      - (?=name: )/m).slice(1).map((s) => [s.match(/^name: (.*)/)[1], s]));

test('the refresh puts nothing on the site that its tests have not seen, and a failed push leaves a note', () => {
  const all = steps(), commit = all['Commit the changed data'];
  assert.match(commit, /^        id: commit$/m);
  assert.doesNotMatch(commit, /git pull/, 'what arrives between the check and the push would go live untested');
  assert.match(commit, /git diff --name-only "\$BASE" origin\/main -- data scripts js/);
  assert.ok(commit.indexOf('exit 1') > 0 && commit.indexOf('exit 1') < commit.indexOf('git rebase'), 'it stops before it rebases');
  for (const name of ['Leave a note when a person is needed', 'Mark the run failed when nothing could be changed']) assert.match(all[name].match(/if: (.*)/)[1], /steps\.commit\.outcome == 'failure'/, name);
});

test('a new class or requirement without a short name does not stop the month: the note names it', () => {
  const run = R('scripts/refresh-programs.mjs'), all = steps();
  assert.match(run, /build-short-titles\.mjs', '--new-names'/);
  assert.match(run, /names=\$\{/);
  assert.match(all['Leave a note when a person is needed'].match(/if: (.*)/)[1], /steps\.read\.outputs\.names == 'yes'/);
  assert.match(R('.github/workflows/refresh-programs.yml'), /^      NEW_NAMES: \S+/m, 'set for the whole job: the name tests excuse exactly the names the note lists');
});

// two classes as catalog.uvu.edu/courses/ece/ prints them (read 2026-12-15)
const SUBJECT = `<div class="sc_sccoursedescs">
<div class="courseblock"><div class="cols noindent"><span class="text detail-code margin--tiny text--semibold text--big"><strong>ECE 1000.</strong></span>  <span class="text detail-title margin--tiny text--semibold text--big"><strong>Introduction to Electrical and Computer Engineering.</strong></span>  <span class="text detail-hours_html margin--tiny text--semibold text--big"><strong>(3 Credits)</strong></span>  </div><div class="noindent"></div><div class="noindent"><div class="courseblockextra noindent">Prerequisite(s): <a href="/search/?P=MATH%201060" title="MATH 1060" class="bubblelink code" onclick="return showCourse(this, 'MATH 1060');">MATH 1060</a> or higher<br/>
Introduces engineering-problem-solving techniques.<br/>
Lab access fee of $45 applies.</div></div></div><div class="courseblock"><div class="cols noindent"><span class="text detail-code margin--tiny text--semibold text--big"><strong>ECE 2250.</strong></span>  <span class="text detail-title margin--tiny text--semibold text--big"><strong>Circuit Theory.</strong></span>  <span class="text detail-hours_html margin--tiny text--semibold text--big"><strong>(3 Credits)</strong></span>  </div><div class="noindent"></div><div class="noindent"><div class="courseblockextra noindent">Prerequisite(s): <a href="/search/?P=MATH%201210" title="MATH 1210" class="bubblelink code" onclick="return showCourse(this, 'MATH 1210');">MATH 1210</a>, <a href="/search/?P=PHYS%202220" title="PHYS 2220" class="bubblelink code" onclick="return showCourse(this, 'PHYS 2220');">PHYS 2220</a>, <a href="/search/?P=ECE%201000" title="ECE 1000" class="bubblelink code" onclick="return showCourse(this, 'ECE 1000');">ECE 1000</a><br/>
Develops linear circuit theory and its application in the analysis and design of RLC active circuits.<br/>
Lab access fee of $45 for computers applies.</div></div></div>
</div><footer>UVU</footer>`;

// What the site stored for these classes on 2026-12-15 (data/courses.json), frozen here: a test that read the live
// file would fail, and so block the refresh, the first time UVU really changes one of them.
test('a subject page gives the same class entries the site already has', () => {
  const page = fp.parseSubjectPage(SUBJECT);
  assert.deepEqual(Object.keys(page), ['ECE 1000', 'ECE 2250']);
  assert.equal(JSON.stringify(page['ECE 1000']), '{"title":"Introduction to Electrical and Computer Engineering","credits":3,"prereqText":"MATH 1060 or higher","prereqs":"MATH 1060"}');
  assert.equal(JSON.stringify(page['ECE 2250']), '{"title":"Circuit Theory","credits":3,"prereqText":"MATH 1210 , PHYS 2220 , ECE 1000","prereqs":{"and":["MATH 1210","PHYS 2220","ECE 1000"]}}');
});

// ---- a second read of an unchanged catalog must give the stored files back, byte for byte ----
// tests/fixtures/refresh/: catalog.uvu.edu pages saved on 2026-12-15 (the Accounting minor's page whole; the class
// blocks it needs cut out of /courses/acc/, plus CS 3060 from /courses/cs/ and DCPR 1010L from /courses/dcpr/), and
// accounting-minor.json = data/programs/accounting-minor.json as it stood that day (read 2026-10-18).
const FIX = (f) => R('tests/fixtures/refresh/' + f).replace(/\r\n/g, '\n');
const BLOCKS = fp.parseSubjectPage(FIX('subject-blocks.html'));

test('an unchanged program read again on a later day gives the stored file back, byte for byte', async () => {
  const stored = FIX('accounting-minor.json');
  assert.equal(JSON.parse(stored).fetched, '2026-10-18');
  const { prog } = await fp.buildProgram(FIX('program-accounting-minor.html'), {
    id: 'accounting-minor', name: 'Accounting, Minor', url: 'https://catalog.uvu.edu/business/accounting/accounting-minor/', catalogYear: '2026-2027',
    getCourse: async (code) => BLOCKS[code] ?? null,
  });
  assert.notEqual(prog.fetched, '2026-10-18', 'the fresh read carries today\'s date');
  assert.equal(programText(prog, stored), stored, 'only the day it was read differs, so the file must not change');
  // a real change keeps the new date: the file changes, and says when
  const changed = { ...prog, totalCredits: prog.totalCredits + 1 };
  assert.equal(JSON.parse(programText(changed, stored)).fetched, prog.fetched);
  assert.equal(programText(prog, ''), JSON.stringify(prog, null, 1) + '\n', 'a new program has no stored copy');
  assert.equal(programText(prog, stored.replace(/\n/g, '\r\n')), stored, 'a Windows checkout (CRLF) is the same file');
});

test('a class with a prerequisite sentence read by hand comes back in the stored shape (key order too)', () => {
  // data/courses.json "CS 3060" on 2026-12-15: byMajor is the last key (the hand readings were put in afterwards)
  assert.equal(JSON.stringify(BLOCKS['CS 3060']), '{"title":"Operating Systems Theory","credits":3,"prereqText":"CS 2370 , CS 2420 , and University Advanced Standing. If a computer science or software engineering major, also CS 2810 and matriculation to computer science or software engineering. If a computer engineering major, also ECE 2700 and ECE 3730","prereqs":{"and":["CS 2370","CS 2420"]},"prereqNonCourse":true,"prereqWords":["University Advanced Standing","If a computer science or software engineering major","matriculation to computer science or software engineering","If a computer engineering major"],"gate":"admission","gateText":"also CS 2810 and matriculation to computer science or software engineering","byMajor":[{"field":"prereqs","majors":["Computer Science","Software Engineering"],"read":{"and":["CS 2370","CS 2420","CS 2810"]}},{"field":"prereqs","majors":["Computer Engineering"],"read":{"and":["CS 2370","CS 2420","ECE 2700","ECE 3730"]}}]}');
  // and a class UVU really changed is seen as changed: DCPR 1010L was stored with 2 credits, the page now says 1
  assert.equal(JSON.stringify(BLOCKS['DCPR 1010L']), '{"title":"Film Production Analysis I Lab","credits":1,"coreqText":"DCPR 1010","coreqs":["DCPR 1010"]}');
});

test('a file that only carries a new date keeps its stored date; any other difference keeps the new one', () => {
  const old = JSON.stringify({ generated: '2026-12-14', titles: { A: 'a' } }, null, 1) + '\n';
  assert.deepEqual(keepDate({ generated: '2026-12-16', titles: { A: 'a' } }, old, 'generated'), { generated: '2026-12-14', titles: { A: 'a' } });
  assert.equal(keepDate({ generated: '2026-12-16', titles: { A: 'b' } }, old, 'generated').generated, '2026-12-16');
  assert.equal(keepDate({ generated: '2026-12-16', titles: { A: 'a' }, more: 1 }, old, 'generated').generated, '2026-12-16');
  assert.equal(keepDate({ generated: '2026-12-16' }, '', 'generated').generated, '2026-12-16', 'no stored copy');
  assert.equal(keepDate({ generated: '2026-12-16' }, '{ broken', 'generated').generated, '2026-12-16');
  // the two refresh steps that stamp a date use it
  assert.match(R('scripts/build-short-titles.mjs'), /keepDate\(/);
  assert.match(R('scripts/fetch-all.mjs'), /programText\(prog, /);
});

// The review of 2026-12-31: 14 of the 21 programs a refresh would have rewritten differed only in the order of their fields.
test('the same content with its fields in another order gives the stored file back, byte for byte', () => {
  const doc = JSON.parse(R('data/programs/social-work-bsw.json')), stored = JSON.stringify(doc, null, 1) + '\n';
  assert.ok(Object.keys(doc.admissionInfo).length > 2);
  const turned = { ...doc, fetched: '2027-01-03', admissionInfo: Object.fromEntries(Object.entries(doc.admissionInfo).reverse()) };
  assert.equal(programText(turned, stored), stored);
  // the order of a list is content: the same rows in another order is a change
  assert.equal(JSON.parse(programText({ ...turned, requirements: [...doc.requirements].reverse() }, stored)).fetched, '2027-01-03');
  assert.equal(JSON.parse(programText({ ...turned, admissionInfo: { ...turned.admissionInfo, minGrade: 'F' } }, stored)).fetched, '2027-01-03');
});

test('"Matriculation Courses" stays in the wording above its classes, and gates none of them', () => {
  // UVU's row (Substance Use Disorder Counseling certificate, read 2026-12-30)
  const row = (code, title) => `<tr class="odd"><td class="codecol"><a href="/search/?P=x" title="${code}" class="bubblelink code">${code}</a></td><td>${title}</td><td class="hourscol">3</td></tr>`;
  const { items } = fp.parseTable(`<table class="sc_courselist"><tbody><tr class="pdf-border-after listsum"><td colspan="2">Total Credit Hours</td><td class="hourscol">26</td></tr> <tr class="even firstrow"><td colspan="2"><span class="courselistcomment">Matriculation Courses</span></td><td class="hourscol"></td></tr> ${row('ENGL 2010', 'Intermediate Academic Writing')}${row('PSY 1010', 'General Psychology')}</tbody></table>`);
  assert.deepEqual(items.map((x) => x.src), ['Matriculation Courses › ENGL 2010 Intermediate Academic Writing | 3', 'Matriculation Courses › PSY 1010 General Psychology | 3']);
  assert.ok(items.every((x) => !x.gate), 'these come before admission: none of them needs it');
});

const snap = (o = {}) => ({
  year: '2026-2027',
  programs: Object.fromEntries(Array.from({ length: 413 }, (_, i) => [`p${i}`, 'ok'])),
  hashes: Object.fromEntries(Array.from({ length: 413 }, (_, i) => [`p${i}`, 'h'])),
  courses: Object.fromEntries(Array.from({ length: 3900 }, (_, i) => [`C ${1000 + i}`, true])),
  derived: { 'data/courses.json': 'c' },
  sentences: 2900,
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
  // every program changing is still refused once the date is out of the way (run 49708665747 was 413 of 413)
  assert.match(verdict(b, edit(b, (s) => { for (const id of Object.keys(s.hashes)) s.hashes[id] = 'x'; })).reasons[0], /413 of 413 programs changed/);
  assert.equal(verdict(b, edit(b, (s) => { for (let i = 0; i < 62; i++) s.hashes[`p${i}`] = 'x'; })).ok, false, '15% of the programs');
  assert.equal(verdict(b, edit(b, (s) => { for (let i = 0; i < 12; i++) s.hashes[`p${i}`] = 'x'; })).ok, true, 'a dozen is a normal month');
});

test('a page layout change that empties fields changes nothing', () => {
  const b = snap();
  // the classes are all still there, but their prerequisite sentences are gone
  const v = verdict(b, { ...b, sentences: 2700 });
  assert.equal(v.ok, false);
  assert.match(v.reasons[0], /prerequisite or corequisite sentence fell from 2900 to 2700/);
  assert.equal(verdict(b, { ...b, sentences: 2890 }).ok, true, 'a few sentences dropped by UVU is a normal month');
  assert.equal(verdict(b, { ...b, sentences: 2950 }).ok, true);
  // measured on the real class blocks: UVU renaming the block that holds the sentences empties every one of them
  const count = (page) => Object.values(page).filter((c) => c && (c.prereqText || c.coreqText || c.precoreqText)).length;
  const moved = fp.parseSubjectPage(FIX('subject-blocks.html').replace(/courseblockextra/g, 'courseblockmore'));
  assert.equal(Object.keys(moved).length, Object.keys(BLOCKS).length, 'every class still has an entry, so the lost-class checks see nothing');
  assert.ok(count(BLOCKS) >= 20);
  assert.equal(count(moved), 0);
  assert.equal(verdict({ ...b, sentences: count(BLOCKS) }, { ...b, sentences: count(moved) }).ok, false);
  // and a renamed class block leaves no classes at all
  assert.deepEqual(fp.parseSubjectPage(FIX('subject-blocks.html').replace(/class="courseblock"/g, 'class="course"')), {});
  assert.match(R('scripts/refresh-programs.mjs'), /sentences:/, 'the refresh counts the sentences before and after');
});

// ---- what is inside the programs (the review of 2026-12-31: 60 programs cut to half their rows were accepted) ----
// The site's real program files; the damage is done to copies in memory, nothing is written.
const PROGRAMS = readdirSync(new URL('../data/programs/', import.meta.url)).filter((f) => /^[a-z].*\.json$/.test(f) && !['index.json', 'ee-bs.json'].includes(f)).map((f) => R('data/programs/' + f));
const YEAR = JSON.parse(R('data/programs/_year.json'));
const real = (harm = (p) => p, status = {}) => {
  const docs = PROGRAMS.map((t) => harm(JSON.parse(t)));
  return {
    year: YEAR.catalogYear, courses: { 'ECE 1000': true }, derived: {}, sentences: 1,
    programs: { ...Object.fromEntries(YEAR.programs.map((p) => [p.id, p.status])), ...status },
    hashes: Object.fromEntries(docs.map((p) => [p.id, createHash('sha1').update(JSON.stringify(p)).digest('hex')])),
    sizes: Object.fromEntries(docs.map((p) => [p.id, guard.programSize?.(p)])),
  };
};
const BIG = PROGRAMS.map((t) => JSON.parse(t)).filter((p) => p.requirements.length > 20 && p.gradPlan.length).slice(0, 60).map((p) => p.id);
const damage = (ids, fn) => (p) => (ids.includes(p.id) ? { ...p, ...fn(p) } : p);

test('programs that lose their requirements, their graduation plan or their credits change nothing, and each is named', () => {
  assert.equal(BIG.length, 60);
  const b = real();
  assert.deepEqual(verdict(b, real()), { ok: true, changed: false, reasons: [], lines: [] });
  // the review's damage: 60 programs, half their rows, no graduation plan
  const half = verdict(b, real(damage(BIG, (p) => ({ requirements: p.requirements.slice(0, Math.ceil(p.requirements.length / 2)), gradPlan: [] }))));
  assert.equal(half.ok, false);
  for (const id of BIG) assert.ok(half.reasons.some((r) => r.includes(id)), `${id} is named`);
  // each kind of damage alone, in one program
  const one = [BIG[7]];
  const alone = (fn) => verdict(b, real(damage(one, fn)));
  for (const [fn, says] of [
    [(p) => ({ requirements: p.requirements.slice(0, Math.floor(p.requirements.length * 0.7)) }), /lost more than a quarter of (?:its|their) requirement rows/],
    [() => ({ gradPlan: [] }), /graduation plan/],
    [() => ({ totalCredits: null }), /total credits/],
    [() => ({ totalCredits: 0 }), /total credits/],
  ]) {
    const v = alone(fn);
    assert.equal(v.ok, false, String(fn));
    assert.match(v.reasons.join('\n'), says);
    assert.ok(v.reasons[0].includes(one[0]));
  }
  // a normal month: a row or two fewer, a term fewer in the plan, other credits, more rows
  for (const fn of [(p) => ({ requirements: p.requirements.slice(2) }), (p) => ({ gradPlan: p.gradPlan.slice(1) }), (p) => ({ totalCredits: p.totalCredits - 3 }), (p) => ({ requirements: [...p.requirements, ...p.requirements] })]) assert.equal(alone(fn).ok, true, String(fn));
  // a small certificate that goes from 6 rows to 4 lost a third, but only 2 rows
  const size = (rows) => ({ rows, credits: 18, plan: 2 });
  assert.equal(verdict({ ...snap(), sizes: { p1: size(6) } }, { ...snap(), sizes: { p1: size(4) } }).ok, true);
  assert.equal(verdict({ ...snap(), sizes: { p1: size(6) } }, { ...snap(), sizes: { p1: size(3) } }).ok, false);
  // a program that never had a plan or a total is not news
  assert.equal(verdict({ ...snap(), sizes: { p1: { rows: 6, credits: null, plan: 0 } } }, { ...snap(), sizes: { p1: { rows: 6, credits: null, plan: 0 } } }).ok, true);
  assert.match(R('scripts/refresh-programs.mjs'), /programSize\(/, 'the refresh measures every program before and after');
});

test('programs that start to read oddly: up to 3 pass and are in the note, more change nothing', () => {
  const b = snap(), odd = (n) => edit(b, (s) => { for (let i = 0; i < n; i++) s.programs[`p${i}`] = 'warn'; });
  const three = verdict(b, odd(3));
  assert.equal(three.ok, true);
  assert.match(three.lines.join('\n'), /p0 ok -> warn, p1 ok -> warn, p2 ok -> warn/);
  const four = verdict(b, odd(4));
  assert.equal(four.ok, false);
  assert.match(four.reasons[0], /4 programs .*p0, p1, p2, p3/);
  // the other way is good news: listed, never refused
  const better = verdict(odd(60), b);
  assert.equal(better.ok, true);
  assert.match(better.lines.join('\n'), /p59 warn -> ok/, 'every status change is listed');
});

test('semester dates stay by hand; the refresh only reminds when they are about to run out', () => {
  const dates = JSON.parse(R('data/uvu-dates.json'));
  const last = Object.values(dates.terms).map((t) => t.end).sort().pop();
  assert.equal(datesNote(dates, '2026-12-15'), '', 'today: three semesters ahead');
  assert.match(datesNote(dates, last), /ends on \d{4}-\d\d-\d\d\. Add the next semester\./);
  assert.match(datesNote({ terms: {} }, '2026-12-15'), /no semester dates/);
});
