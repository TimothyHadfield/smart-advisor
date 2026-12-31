// js/press.js: what waits while a finger is down, and when it goes on. (In the page: taps.e2e.mjs, account-sync.e2e.mjs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pressGate, whenReleased } from '../js/press.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function gate(opts) {
  const on = {}, log = [];
  const g = pressGate((t, fn) => { on[t] = fn; }, { hold: 200, gap: 60, ...opts });
  return { ...g, log, say: (x) => g.whenReleased(() => log.push(x)), ev: (t, e = {}) => on[t]({ isPrimary: true, button: 0, ...e }) };
}

test('nothing pressed: at once', () => {
  const g = gate();
  g.say('a');
  assert.deepEqual(g.log, ['a']);
  let ran = false;
  whenReleased(() => { ran = true; }); // (and without a page, as in these tests)
  assert.ok(ran);
});

test('pressed: waits for the click, goes on after it, in order', async () => {
  const g = gate();
  g.ev('pointerdown');
  g.say('a');
  g.released().then(() => g.log.push('file'));
  await sleep(80);
  g.ev('pointerup');
  await sleep(10);
  assert.deepEqual(g.log, [], 'not between release and click either');
  g.ev('click');
  assert.deepEqual(g.log, [], 'the button answers first');
  g.say('b'); // (never ahead of what already waits)
  await sleep(20);
  assert.deepEqual(g.log, ['a', 'b', 'file']);
  g.say('c');
  assert.equal(g.log.at(-1), 'c');
});

test('a press without a click (a scroll, a drag, a finger that rests) lets go too', async () => {
  for (const [how, wait] of [['pointercancel', 30], ['pointerup', 100], [null, 260]]) {
    const g = gate();
    g.ev('pointerdown');
    g.say('a');
    if (how) g.ev(how);
    await sleep(wait);
    assert.deepEqual(g.log, ['a'], String(how));
    g.say('b');
    assert.deepEqual(g.log, ['a', 'b'], String(how));
  }
});

test('the right button and a second finger hold nothing; a press from before the code started does', async () => {
  const g = gate();
  g.ev('pointerdown', { button: 2 });
  g.ev('pointerdown', { isPrimary: false });
  g.say('a');
  assert.deepEqual(g.log, ['a']);
  const e = gate({ early: { down: true } });
  e.say('a');
  assert.deepEqual(e.log, []);
  e.ev('click');
  await sleep(20);
  assert.deepEqual(e.log, ['a']);
});

test('one redraw that fails does not stop the others', async () => {
  const g = gate(), errors = [];
  const keep = process.listeners('uncaughtException');
  process.removeAllListeners('uncaughtException');
  process.once('uncaughtException', (e) => errors.push(e.message));
  g.ev('pointerdown');
  g.whenReleased(() => { throw new Error('boom'); });
  g.say('a');
  g.ev('click');
  await sleep(20);
  for (const fn of keep) process.on('uncaughtException', fn);
  assert.deepEqual(g.log, ['a']);
  assert.deepEqual(errors, ['boom']);
});

test('every data file goes through the gate, and index.html notes early taps before anything else', () => {
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8'), html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.equal(app.match(/\bfetch\(/g).length, 1, 'getJSON is the one place that loads a file');
  assert.match(app, /fetch\(path\)[^\n]*\n[^\n]*released\(\)/);
  assert.ok(html.indexOf('saEarly') > 0 && html.indexOf('saEarly') < html.indexOf('<button'));
});
