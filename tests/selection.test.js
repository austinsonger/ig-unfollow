import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isSelectable, PREDICATES, addToSelection, removeFromSelection,
  toggleSelection, pruneSelection, computeTargets, countHiddenSelected,
} from '../src/core/selection.js';

const account = (key, extra = {}) => ({
  id: key, username: key, key, full_name: '',
  is_verified: false, is_private: false, has_photo: true,
  followsYou: false, youFollow: true, ...extra,
});

const accounts = [
  account('alice', { is_verified: true }),
  account('bob', { is_private: true }),
  account('cara', { has_photo: false }),
  account('dave', { youFollow: false, followsYou: true }), // a fan — not selectable
];

test('isSelectable requires youFollow and rejects whitelisted accounts', () => {
  assert.equal(isSelectable(accounts[0], new Set()), true);
  assert.equal(isSelectable(accounts[0], new Set(['alice'])), false);
  assert.equal(isSelectable(accounts[3], new Set()), false);
});

test('addToSelection skips fans and whitelisted accounts', () => {
  const out = addToSelection(new Set(), accounts, new Set(['bob']));
  assert.deepEqual([...out].sort(), ['alice', 'cara']);
});

test('addToSelection with a predicate selects only matching accounts', () => {
  assert.deepEqual([...addToSelection(new Set(), accounts, new Set(), PREDICATES.verified)], ['alice']);
  assert.deepEqual([...addToSelection(new Set(), accounts, new Set(), PREDICATES.private)], ['bob']);
  assert.deepEqual([...addToSelection(new Set(), accounts, new Set(), PREDICATES.nophoto)], ['cara']);
});

test('addToSelection is additive and does not mutate the input set', () => {
  const start = new Set(['alice']);
  const out = addToSelection(start, [accounts[1]], new Set());
  assert.deepEqual([...start], ['alice']);
  assert.deepEqual([...out].sort(), ['alice', 'bob']);
});

test('removeFromSelection drops only the given accounts', () => {
  const out = removeFromSelection(new Set(['alice', 'bob']), [accounts[0]]);
  assert.deepEqual([...out], ['bob']);
});

test('toggleSelection normalizes the username it is given', () => {
  const on = toggleSelection(new Set(), '@Alice');
  assert.deepEqual([...on], ['alice']);
  assert.deepEqual([...toggleSelection(on, 'alice')], []);
});

test('toggleSelection does not gate on selectability — computeTargets is the gate', () => {
  // toggleSelection can add non-selectable keys (e.g., fans or whitelisted accounts),
  // but computeTargets re-derives the actual unfollow list and excludes them.
  const selection = toggleSelection(new Set(), 'dave'); // dave is not selectable (youFollow: false)
  assert.deepEqual([...selection], ['dave']);
  const targets = computeTargets(accounts, selection, new Set());
  assert.deepEqual(targets.map((a) => a.key), []); // dave is excluded by computeTargets

  // Same holds for whitelisted accounts
  const selection2 = toggleSelection(new Set(), 'bob');
  assert.deepEqual([...selection2], ['bob']);
  const targets2 = computeTargets(accounts, selection2, new Set(['bob']));
  assert.deepEqual(targets2.map((a) => a.key), []); // bob is excluded by computeTargets
});

test('pruneSelection drops unknown keys and newly whitelisted accounts', () => {
  const out = pruneSelection(new Set(['alice', 'bob', 'ghost']), accounts, new Set(['bob']));
  assert.deepEqual([...out], ['alice']);
});

test('computeTargets returns only selected, followed, non-whitelisted accounts', () => {
  const targets = computeTargets(accounts, new Set(['alice', 'bob', 'dave']), new Set(['bob']));
  assert.deepEqual(targets.map((a) => a.key), ['alice']);
});

test('countHiddenSelected counts selected accounts missing from the visible list', () => {
  assert.equal(countHiddenSelected(new Set(['alice', 'bob']), [accounts[0]]), 1);
  assert.equal(countHiddenSelected(new Set(), accounts), 0);
});
