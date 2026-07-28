import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeSummary } from '../src/core/summary.js';

const account = (key, extra = {}) => ({
  key, username: key, is_verified: false, is_private: false,
  followsYou: true, youFollow: true, ...extra,
});

const accounts = [
  account('alice', { is_verified: true }),
  account('bob', { is_private: true, followsYou: false }),
  account('cara', { followsYou: false }),
  account('dave'),
];

test('computeSummary counts over everything scanned, and displayed over the filter', () => {
  const out = computeSummary({
    accounts,
    filtered: [accounts[1], accounts[2]],
    whitelist: new Set(['alice', 'ghost']),
  });
  assert.deepEqual(out, {
    scanned: 4, displayed: 2, nonFollowers: 2,
    verified: 1, private: 1, whitelisted: 1,
  });
});

test('computeSummary handles an empty scan', () => {
  assert.deepEqual(computeSummary({}), {
    scanned: 0, displayed: 0, nonFollowers: 0, verified: 0, private: 0, whitelisted: 0,
  });
});
