import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupLetter, groupAlphabetically } from '../src/core/grouping.js';

const account = (username) => ({ username, key: username.toLowerCase() });

test('groupLetter uppercases the first letter and buckets the rest under #', () => {
  assert.equal(groupLetter(account('alice')), 'A');
  assert.equal(groupLetter(account('Bob')), 'B');
  assert.equal(groupLetter(account('7eleven')), '#');
  assert.equal(groupLetter(account('_ghost')), '#');
  assert.equal(groupLetter(account('')), '#');
});

test('groupAlphabetically groups consecutive runs in list order', () => {
  const groups = groupAlphabetically(
    ['alice', 'ana', 'Bob', '9lives'].map(account), { enabled: true });
  assert.deepEqual(groups.map((g) => g.letter), ['A', 'B', '#']);
  assert.deepEqual(groups[0].accounts.map((a) => a.username), ['alice', 'ana']);
});

test('groupAlphabetically returns a single unlabeled group when disabled', () => {
  const groups = groupAlphabetically(['alice', 'Bob'].map(account), { enabled: false });
  assert.equal(groups.length, 1);
  assert.equal(groups[0].letter, null);
  assert.equal(groups[0].accounts.length, 2);
});

test('groupAlphabetically returns no groups for an empty list', () => {
  assert.deepEqual(groupAlphabetically([], { enabled: true }), []);
});
