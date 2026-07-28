import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CSV_COLUMNS, csvCell, accountRow, accountsToText, accountsToCsv, accountsToJson,
} from '../src/core/exports.js';

const accounts = [
  {
    id: '1', username: 'Alice', key: 'alice', full_name: 'Alice A', avatar: 'https://x/a.jpg',
    is_private: false, is_verified: true, has_photo: true,
    followsYou: true, youFollow: true, followerOrder: 0, followingOrder: 0, details: null,
  },
  {
    id: '2', username: 'bob', key: 'bob', full_name: 'Bob, "The Builder"', avatar: '',
    is_private: true, is_verified: false, has_photo: false,
    followsYou: false, youFollow: true, followerOrder: null, followingOrder: 1, details: null,
  },
];

test('csvCell quotes only cells that need it and doubles inner quotes', () => {
  assert.equal(csvCell('plain'), 'plain');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(true), 'true');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('two\nlines'), '"two\nlines"');
});

test('accountRow reports whitelist and selection membership', () => {
  const row = accountRow(accounts[1], { whitelist: new Set(['bob']), selection: new Set() });
  assert.equal(row.username, 'bob');
  assert.equal(row.follows_you, false);
  assert.equal(row.you_follow, true);
  assert.equal(row.private, true);
  assert.equal(row.has_photo, false);
  assert.equal(row.whitelisted, true);
  assert.equal(row.selected, false);
  assert.equal(row.profile_url, 'https://www.instagram.com/bob/');
});

test('accountsToText writes one @username per line', () => {
  assert.equal(accountsToText(accounts), '@Alice\n@bob');
  assert.equal(accountsToText([]), '');
});

test('accountsToCsv writes the header then one CRLF-separated row per account', () => {
  const csv = accountsToCsv(accounts, { whitelist: new Set(), selection: new Set(['alice']) });
  const lines = csv.split('\r\n');
  assert.equal(lines[0], CSV_COLUMNS.join(','));
  assert.equal(lines.length, 3);
  assert.ok(lines[1].startsWith('Alice,Alice A,true,true,true,false,true,false,true,'));
  assert.ok(lines[2].includes('"Bob, ""The Builder"""'));
});

test('accountsToJson carries metadata and one record per account', () => {
  const json = JSON.parse(accountsToJson(accounts, {
    viewerId: '42', exportedAt: 0, filterLabel: 'Non-followers',
    whitelist: new Set(['bob']), selection: new Set(),
  }));
  assert.equal(json.version, 1);
  assert.equal(json.kind, 'ig-unfollow-results');
  assert.equal(json.viewerId, '42');
  assert.equal(json.filter, 'Non-followers');
  assert.equal(json.exportedAt, '1970-01-01T00:00:00.000Z');
  assert.equal(json.count, 2);
  assert.equal(json.accounts[1].whitelisted, true);
});
