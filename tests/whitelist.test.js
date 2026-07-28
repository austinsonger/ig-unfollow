import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  storageKey, loadWhitelist, saveWhitelist, clearStoredWhitelist,
  serializeWhitelist, parseWhitelistFile, mergeWhitelist, replaceWhitelist,
} from '../src/core/whitelist.js';

function fakeStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: (k) => { delete data[k]; },
  };
}

function throwingStorage() {
  return {
    getItem: () => { throw new Error('denied'); },
    setItem: () => { throw new Error('quota'); },
    removeItem: () => { throw new Error('denied'); },
  };
}

test('storageKey is scoped per viewer', () => {
  assert.equal(storageKey('42'), 'ig-unfollow:whitelist:42');
  assert.equal(storageKey(null), 'ig-unfollow:whitelist:unknown');
});

test('save then load round-trips a normalized, sorted list', () => {
  const storage = fakeStorage();
  assert.equal(saveWhitelist('42', ['@Bob', 'alice', 'alice'], storage, 0), true);

  const stored = JSON.parse(storage.data['ig-unfollow:whitelist:42']);
  assert.equal(stored.version, 1);
  assert.equal(stored.viewerId, '42');
  assert.deepEqual(stored.usernames, ['alice', 'bob']);
  assert.equal(stored.count, 2);

  assert.deepEqual([...loadWhitelist('42', storage)].sort(), ['alice', 'bob']);
});

test('load returns an empty set for missing, corrupt, or unreadable storage', () => {
  assert.deepEqual([...loadWhitelist('42', fakeStorage())], []);
  assert.deepEqual([...loadWhitelist('42', fakeStorage({ 'ig-unfollow:whitelist:42': 'not json' }))], []);
  assert.deepEqual([...loadWhitelist('42', throwingStorage())], []);
  assert.deepEqual([...loadWhitelist('42', null)], []);
});

test('save reports failure instead of throwing when storage refuses', () => {
  assert.equal(saveWhitelist('42', ['alice'], throwingStorage(), 0), false);
  assert.equal(saveWhitelist('42', ['alice'], null, 0), false);
});

test('clearStoredWhitelist removes only this viewer key', () => {
  const storage = fakeStorage({
    'ig-unfollow:whitelist:42': '{"usernames":["alice"]}',
    'ig-unfollow:whitelist:99': '{"usernames":["bob"]}',
  });
  assert.equal(clearStoredWhitelist('42', storage), true);
  assert.equal(storage.getItem('ig-unfollow:whitelist:42'), null);
  assert.ok(storage.getItem('ig-unfollow:whitelist:99'));
});

test('parseWhitelistFile accepts our export shape', () => {
  const text = serializeWhitelist('42', ['Alice', '@bob'], 0);
  assert.deepEqual(parseWhitelistFile(text), { usernames: ['alice', 'bob'], error: null });
});

test('parseWhitelistFile accepts a bare array and a results export', () => {
  assert.deepEqual(
    parseWhitelistFile('["@Alice","bob","bob"]'),
    { usernames: ['alice', 'bob'], error: null });
  assert.deepEqual(
    parseWhitelistFile('{"accounts":[{"username":"Alice"},{"username":"bob"}]}'),
    { usernames: ['alice', 'bob'], error: null });
});

test('parseWhitelistFile reports a usable error instead of throwing', () => {
  assert.equal(parseWhitelistFile('nope').error, 'Not valid JSON.');
  assert.equal(parseWhitelistFile('{"foo":1}').error, 'No "usernames" or "accounts" array found.');
  assert.equal(parseWhitelistFile('[]').error, 'File contained no usernames.');
});

test('mergeWhitelist keeps both sides; replaceWhitelist keeps only the import', () => {
  assert.deepEqual([...mergeWhitelist(['alice'], ['@Bob'])].sort(), ['alice', 'bob']);
  assert.deepEqual([...replaceWhitelist(['@Bob'])], ['bob']);
});
