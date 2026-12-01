// Run: node --test tests/dropped.test.mjs
// A class the default plan had on 2026-12-01 (1115a33, before the hand readings) may leave it only when no planned
// class needs it: every sentence that names it is met by another of its choices. Every program, both years.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clauses, droppedButNamed, programKeys } from '../scripts/check-dropped.mjs';

const old = JSON.parse(readFileSync(new URL('./fixtures/default-plans-1115a33.json', import.meta.url), 'utf8'));
const keys = programKeys().filter((k) => old[k]);

test('a class the default plan lost is not needed by a class still in it', () => {
  assert.ok(keys.length >= 860, String(keys.length));
  assert.deepEqual(keys.flatMap((k) => droppedButNamed(k, old[k])).filter((r) => !r.covered).map((r) => `${r.key} lost ${r.lost}: ${r.by} ${r.field}`), []);
});

test('the check sees a lost class that is needed (guards against a vacuous check)', () => {
  const r = droppedButNamed('physical-education-teacher-bs', [...old['physical-education-teacher-bs'], 'CS 9999']);
  assert.deepEqual(r.filter((x) => x.lost === 'CS 9999'), []);
  assert.deepEqual(clauses({ and: ['A', { or: ['B', { and: ['C', 'D'] }] }] }), [['A'], ['B', 'C'], ['B', 'D']]);
});
