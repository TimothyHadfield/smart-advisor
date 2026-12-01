// data/difficulty.json: the weekly rebuild never replaces it with a broken file. Run: node --test tests/difficulty.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, cpSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as B from '../scripts/build-difficulty.mjs';

const path = (f) => fileURLToPath(new URL('../' + f, import.meta.url));
const read = (f) => JSON.parse(readFileSync(path(f), 'utf8'));
const now = read('data/difficulty.json');

test('the committed file has the documented shape', () => {
  assert.deepEqual(B.problems(now, null), []);
});
test('a broken file is named as broken', () => {
  const bad = (change, old = now) => { const o = structuredClone(now); change(o); return B.problems(o, old).length > 0; };
  const some = Object.keys(now.courses), rated = some.find((k) => now.courses[k].d);
  assert.ok(bad((o) => { o.courses = {}; }));
  assert.ok(bad((o) => { o.courses = {}; }, null));
  assert.ok(bad((o) => { for (const k of some.slice(0, some.length * .4)) delete o.courses[k]; }), '40% of the classes gone');
  assert.ok(bad((o) => { for (const k of some) delete o.courses[k].d; }), 'every rating gone');
  assert.ok(bad((o) => { for (const k of some) delete o.courses[k].lab; }), 'every lab gone');
  for (const d of [0, 5.1, NaN, '3', null]) assert.ok(bad((o) => { o.courses[rated].d = d; }), 'd ' + d);
  assert.ok(bad((o) => { o.courses[rated].n = 2; }));
  assert.ok(bad((o) => { delete o.fetched; }));
  assert.ok(bad((o) => { o.courses['<b>'] = { lab: 1 }; }));
});
// the script itself, on a copy of the real data
function build(change) {
  const d = mkdtempSync(join(tmpdir(), 'diff-'));
  mkdirSync(join(d, 'sections'));
  for (const f of ['rmp.json', 'difficulty.json', 'sections/index.json', ...read('data/sections/index.json').terms.map((t) => 'sections/' + t.term + '.json')]) cpSync(path('data/' + f), join(d, f));
  change(d);
  const r = spawnSync(process.execPath, [path('scripts/build-difficulty.mjs'), d], { encoding: 'utf8' });
  return { status: r.status, err: r.stderr, text: readFileSync(join(d, 'difficulty.json'), 'utf8') };
}
const was = readFileSync(path('data/difficulty.json'), 'utf8');
const edit = (d, f, fn) => { const o = JSON.parse(readFileSync(join(d, f), 'utf8')); fn(o); writeFileSync(join(d, f), JSON.stringify(o)); };
test('the rebuild: good data is written', () => {
  const r = build((d) => edit(d, 'rmp.json', (o) => { o.fetched = '2027-01-04T00:00:00Z'; }));
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.text).fetched, '2027-01-04T00:00:00Z');
});
test('the rebuild: bad data keeps the old file and says so', () => {
  const cases = {
    'no professors': (d) => edit(d, 'rmp.json', (o) => { o.profs = {}; }),
    'ratings out of range': (d) => edit(d, 'rmp.json', (o) => { for (const p of Object.values(o.profs)) p.d = 50; }),
    'ratings as text': (d) => edit(d, 'rmp.json', (o) => { for (const p of Object.values(o.profs)) p.d = 'hard'; }),
    'cut-off ratings': (d) => writeFileSync(join(d, 'rmp.json'), readFileSync(join(d, 'rmp.json'), 'utf8').slice(0, 5000)),
    'no sections': (d) => edit(d, 'sections/202640.json', (o) => { o.sections = []; }) || edit(d, 'sections/202720.json', (o) => { o.sections = []; }),
    'no terms': (d) => edit(d, 'sections/index.json', (o) => { o.terms = []; }),
  };
  for (const [name, change] of Object.entries(cases)) {
    const r = build(change);
    assert.notEqual(r.status, 0, name);
    assert.equal(r.text, was, name);
    assert.match(r.err, /\S/, name + ': says why');
  }
});
test('a first build over an unreadable old file still works', () => {
  assert.equal(build((d) => writeFileSync(join(d, 'difficulty.json'), '{"cour')).status, 0);
});
test('the workflow: keeps the old file, never stops the refresh, needs no secret', () => {
  const y = readFileSync(path('.github/workflows/refresh-data.yml'), 'utf8').replace(/\r/g, '');
  const step = y.split('\n      - name: ').find((s) => s.includes('build-difficulty'));
  assert.match(step, /continue-on-error: true/);
  assert.match(step, /build-difficulty\.mjs && node --test tests\/difficulty\.test\.mjs \|\| \{ echo "::warning::[^"]+"; git checkout -- data\/difficulty\.json; \}/);
  assert.doesNotMatch(y, /secrets\./);
  assert.doesNotMatch(readFileSync(path('scripts/build-difficulty.mjs'), 'utf8'), /fetch\(|https?:/);
});
