import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLogEntry, filterLogEntries, formatLogEntry, logCounts } from '../src/core/log.js';

const entries = [
  createLogEntry({ username: 'alice', ok: true, at: 1 }),
  createLogEntry({ username: 'bob', ok: false, message: 'HTTP 429', at: 2 }),
  createLogEntry({ username: 'cara', ok: true, at: 3 }),
];

test('createLogEntry normalizes its fields', () => {
  const entry = createLogEntry({ username: 'alice', ok: 1, at: 5 });
  assert.deepEqual(entry, { username: 'alice', ok: true, message: '', at: 5 });
});

test('filterLogEntries filters by status', () => {
  assert.deepEqual(filterLogEntries(entries, { status: 'all' }).length, 3);
  assert.deepEqual(filterLogEntries(entries, { status: 'ok' }).map((e) => e.username), ['alice', 'cara']);
  assert.deepEqual(filterLogEntries(entries, { status: 'failed' }).map((e) => e.username), ['bob']);
});

test('filterLogEntries searches username and message case-insensitively', () => {
  assert.deepEqual(filterLogEntries(entries, { search: 'CAR' }).map((e) => e.username), ['cara']);
  assert.deepEqual(filterLogEntries(entries, { search: '429' }).map((e) => e.username), ['bob']);
  assert.deepEqual(filterLogEntries(entries, { status: 'ok', search: '429' }), []);
});

test('formatLogEntry marks success and failure', () => {
  assert.equal(formatLogEntry(entries[0]), '✓ @alice');
  assert.equal(formatLogEntry(entries[1]), '✗ @bob — HTTP 429');
});

test('logCounts totals successes and failures', () => {
  assert.deepEqual(logCounts(entries), { total: 3, ok: 2, failed: 1 });
});
