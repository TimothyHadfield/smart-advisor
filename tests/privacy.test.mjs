// privacy.html says what the site keeps. These checks tie it to the code, so a new saved thing, a new
// account field or a new outside service fails here until the page (and its "delete" button) is updated.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { SETTINGS } from '../js/sync.js';
import { STORED } from '../js/privacy.js';

const ROOT = new URL('../', import.meta.url);
const read = (f) => readFileSync(new URL(f, ROOT), 'utf8');
const JS = readdirSync(new URL('js/', ROOT)).filter((f) => f.endsWith('.js'));
const page = () => read('privacy.html');
const text = () => page().replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the page exists, is linked from Settings and the account menu, and links back', () => {
  const html = read('index.html');
  const settings = html.match(/<dialog id="settings">[\s\S]*?<\/dialog>/)[0];
  const menu = html.match(/<dialog id="pfDlg"[\s\S]*?<\/dialog>/)[0];
  assert.match(settings, /<a href="privacy\.html"[^>]*>Privacy<\/a>/);
  assert.match(menu, /<a href="privacy\.html"[^>]*>Privacy<\/a>/);
  assert.match(page(), /<a class="doc-back" href="\.\/">/);
  assert.match(page(), /<link rel="stylesheet" href="css\/app\.css">/);
});

test('it says the plain things: not UVU\'s, nothing sold or shared, no tracking, how to delete', () => {
  const t = text();
  assert.match(t, /not an official Utah Valley University site/i);
  assert.match(t, /Nothing is sold/i);
  assert.match(t, /No ads.*no tracking/i);
  assert.match(t, /Delete account/);
  assert.match(t, /Delete what’s saved on this device/);
  assert.ok(t.split(' ').length < 520, `short: ${t.split(' ').length} words`);
});

test('everything the site saves in the browser is listed in js/privacy.js (what the delete button clears)', () => {
  const keys = new Set(), dbs = new Set();
  for (const f of JS) {
    const src = read(`js/${f}`);
    for (const m of src.matchAll(/'(smart-advisor:[\w-]+)'/g)) keys.add(m[1]);
    for (const m of src.matchAll(/\bDB = '([\w-]+)'/g)) dbs.add(m[1]);
  }
  assert.deepEqual([...keys].sort(), [...STORED.local, ...STORED.session].sort(), 'a new saved key: add it to STORED in js/privacy.js and to privacy.html');
  assert.deepEqual([...dbs].sort(), [...STORED.databases].sort());
  assert.ok(keys.size >= 4 && dbs.size >= 1);
});

test('the account fields the page lists are the ones the rules allow', () => {
  const fields = read('firestore.rules').match(/hasOnly\(\[([^\]]+)\]\)/)[1].match(/'(\w+)'/g).map((s) => s.slice(1, -1));
  assert.deepEqual(fields.sort(), ['catalogYear', 'grades', 'program', 'programs', 'settings', 'taken', 'updatedAt'], 'a new account field: say so on privacy.html, then update this list');
  // the synced settings, by what they hold (privacy.html names each group in words)
  assert.deepEqual([...SETTINGS].sort(), ['agrade', 'credit', 'grades', 'hgrade', 'hypo', 'intro', 'labels', 'labelsHand', 'lastTerm', 'locks', 'max', 'moves', 'name', 'sched', 'semColors', 'src', 'start', 'summers', 'tracks', 'when'],
    'a new synced setting: check privacy.html still describes what is saved, then update this list');
  const t = text();
  for (const word of ['programs', 'classes', 'grades', 'schedule', 'test scores', 'name', 'email']) assert.match(t, new RegExp(word, 'i'), word);
});

test('every outside service the page code talks to is named on the page', () => {
  // hosts the browser contacts by itself (links the student taps are in js/sources.js and not counted)
  const NAMED = { 'www.gstatic.com': /Google/, 'cdnjs.cloudflare.com': /Cloudflare/ };
  const OK = new Set(['www.w3.org', 'localhost', '127.0.0.1']); // SVG namespace, local testing
  const hosts = new Set();
  for (const f of JS.filter((f) => f !== 'sources.js')) {
    for (const line of read(`js/${f}`).split('\n')) {
      if (/^\s*\/\//.test(line)) continue;
      for (const m of line.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) hosts.add(m[1]);
    }
  }
  const t = text();
  for (const h of hosts) {
    if (OK.has(h)) continue;
    assert.ok(NAMED[h], `${h}: a new outside service. Name it on privacy.html, then add it here`);
    assert.match(t, NAMED[h], h);
  }
  assert.match(t, /GitHub/, 'the host');
  for (const f of JS) assert.doesNotMatch(read(`js/${f}`), /gtag\(|google-analytics|googletagmanager|sendBeacon|document\.cookie/, `${f}: tracking code? privacy.html says there is none`);
});

test('a mistake report carries no name: the page says what it does carry', () => {
  assert.match(text(), /report a mistake/i);
  assert.match(text(), /No name or email/i);
});
