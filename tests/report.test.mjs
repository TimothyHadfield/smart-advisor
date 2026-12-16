// js/report.js: what a mistake report holds, its size caps, and the per-device limit.
// Also: the page no longer sends anyone to GitHub to report, and firestore.rules names the same fields.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reportDoc, contextLine, sendCheck, logSent, MAX, FIELDS, GAP_MS, PER_DAY } from '../js/report.js';

const ROOT = new URL('../', import.meta.url);
const read = (f) => readFileSync(new URL(f, ROOT), 'utf8');
// a real context: the EE major with a minor, a class from its flowchart (names as data/programs has them)
const CTX = { program: 'Electrical Engineering, B.S. + Mathematics, Minor', programId: 'electrical-engineering-bs+mathematics-minor', year: '2026-2027',
  code: 'ECE 2250', title: 'Circuit Theory', page: 'flow · class', build: '2026-12-15T23:10:00.000Z' };

test('a report carries the typed words and where the student was', () => {
  assert.deepEqual(reportDoc(CTX, '  ECE 2250 needs MATH 1220, not 1210.\r\nSee the catalog. '), { text: 'ECE 2250 needs MATH 1220, not 1210.\nSee the catalog.', ...CTX });
});

test('nothing typed = no report; empty context fields are left out', () => {
  assert.equal(reportDoc(CTX, '   \n '), null);
  assert.equal(reportDoc(CTX, null), null);
  assert.deepEqual(reportDoc({ program: 'Nursing, B.S.', code: '', title: null, year: undefined }, 'Wrong'), { text: 'Wrong', program: 'Nursing, B.S.' });
  assert.deepEqual(reportDoc(undefined, 'Wrong'), { text: 'Wrong' });
});

test('sizes are cut to what the rules allow; nothing but the known fields goes out', () => {
  const d = reportDoc({ ...CTX, program: 'P'.repeat(900), uid: 'abc', email: 'x@example.com', taken: ['MATH 1210'] }, 'x'.repeat(5000));
  assert.equal(d.text.length, MAX.text);
  assert.equal(d.program.length, MAX.field);
  assert.deepEqual(Object.keys(d).sort(), ['text', ...FIELDS].sort());
});

test('the line under the title: program · class · catalog year', () => {
  assert.equal(contextLine(CTX), 'Electrical Engineering, B.S. + Mathematics, Minor · ECE 2250 Circuit Theory · 2026-2027');
  assert.equal(contextLine({ programId: 'nursing-bs' }), 'nursing-bs');
  assert.equal(contextLine({}), '');
});

test('one device: a pause between reports, and a daily cap', () => {
  const now = Date.parse('2026-12-15T20:00:00Z');
  assert.equal(sendCheck([], now), '');
  assert.equal(sendCheck(null, now), '');
  assert.equal(sendCheck('garbage', now), '');
  assert.equal(sendCheck([now - 5000], now), 'wait');
  assert.equal(sendCheck([now - GAP_MS], now), '');
  const many = Array.from({ length: PER_DAY }, (_, i) => now - (i + 1) * 600_000);
  assert.equal(sendCheck(many, now), 'day');
  assert.equal(sendCheck(many.slice(1), now), '');
  // yesterday's don't count, and are dropped from the log
  const old = Array.from({ length: PER_DAY }, (_, i) => now - 86_400_000 - i * 1000);
  assert.equal(sendCheck(old, now), '');
  assert.deepEqual(logSent([...old, now - 60_000], now), [now - 60_000, now]);
});

test('firestore.rules names the same fields and sizes as js/report.js', () => {
  const rules = read('firestore.rules');
  const keys = rules.match(/hasOnly\(\[([^\]]+)\]\)[^;]*?d\.text/s)?.[1].match(/'(\w+)'/g).map((s) => s.slice(1, -1));
  assert.deepEqual([...keys].sort(), ['text', 'at', ...FIELDS].sort());
  assert.match(rules, new RegExp(`d\\.text\\.size\\(\\) <= ${MAX.text}\\b`));
  assert.match(rules, new RegExp(`\\[k\\]\\.size\\(\\) <= ${MAX.field}\\b`));
});

test('reporting never sends the student to GitHub', () => {
  const html = read('index.html');
  for (const id of ['clsReport', 'matReport']) {
    const tag = html.match(new RegExp(`<[^>]*id="${id}"[^>]*>`))?.[0] || '';
    assert.match(tag, /^<button type="button"/, `${id} is a button, not a link`);
  }
  assert.match(html, /<dialog id="rptDlg"/);
  for (const f of ['js/app.js', 'js/uistate.js', 'js/reportui.js']) assert.doesNotMatch(read(f), /issues\/new/, f);
});
