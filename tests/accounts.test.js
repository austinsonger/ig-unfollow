import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeUsername } from '../src/core/username.js';
import {
  normalizeListUser, mergeFriendships, matchRelationship,
  matchAttr, filterAccounts,
} from '../src/core/accounts.js';

test('normalizeUsername strips @, trims and lowercases', () => {
  assert.equal(normalizeUsername('  @Alice '), 'alice');
  assert.equal(normalizeUsername(null), '');
});

test('normalizeListUser flags default avatars as no-photo', () => {
  const withPhoto = normalizeListUser({ pk: 1, username: 'Alice', profile_pic_url: 'https://x/a.jpg' });
  assert.equal(withPhoto.has_photo, true);
  assert.equal(withPhoto.key, 'alice');

  const flagged = normalizeListUser({ pk: 2, username: 'bob', has_anonymous_profile_picture: true });
  assert.equal(flagged.has_photo, false);

  const byUrl = normalizeListUser({ pk: 3, username: 'cara', profile_pic_url: 'https://x/anonymousUser.jpg' });
  assert.equal(byUrl.has_photo, false);
});

const followers = [
  normalizeListUser({ pk: 1, username: 'Alice', is_verified: true }),
  normalizeListUser({ pk: 4, username: 'dave' }),
];
const following = [
  normalizeListUser({ pk: 1, username: 'Alice', is_verified: true }),
  normalizeListUser({ pk: 2, username: 'bob', is_private: true }),
  normalizeListUser({ pk: 3, username: 'cara', has_anonymous_profile_picture: true }),
];

test('mergeFriendships unions both lists with independent flags and orders', () => {
  const merged = mergeFriendships(followers, following);
  const byKey = Object.fromEntries(merged.map((a) => [a.key, a]));

  assert.equal(merged.length, 4);
  assert.deepEqual(
    [byKey.alice.followsYou, byKey.alice.youFollow], [true, true]);
  assert.deepEqual(
    [byKey.dave.followsYou, byKey.dave.youFollow], [true, false]);
  assert.deepEqual(
    [byKey.bob.followsYou, byKey.bob.youFollow], [false, true]);
  assert.equal(byKey.alice.followerOrder, 0);
  assert.equal(byKey.alice.followingOrder, 0);
  assert.equal(byKey.dave.followingOrder, null);
  assert.equal(byKey.bob.followerOrder, null);
  assert.equal(byKey.bob.details, null);
});

test('matchRelationship covers the five follower-status views', () => {
  const merged = mergeFriendships(followers, following);
  const names = (rel) => merged.filter((a) => matchRelationship(a, rel)).map((a) => a.key).sort();

  assert.deepEqual(names('all'), ['alice', 'bob', 'cara', 'dave']);
  assert.deepEqual(names('followers'), ['alice', 'dave']);
  assert.deepEqual(names('nonfollowers'), ['bob', 'cara']);
  assert.deepEqual(names('mutual'), ['alice']);
  assert.deepEqual(names('fans'), ['dave']);
});

test('matchAttr returns null for unknown values so they can be counted, not guessed', () => {
  assert.equal(matchAttr('any', null), true);
  assert.equal(matchAttr('only', true), true);
  assert.equal(matchAttr('only', false), false);
  assert.equal(matchAttr('exclude', false), true);
  assert.equal(matchAttr('only', null), null);
  assert.equal(matchAttr('exclude', null), null);
});

test('filterAccounts splits the whitelisted and non-whitelisted tabs', () => {
  const merged = mergeFriendships(followers, following);
  const whitelist = new Set(['alice']);

  const active = filterAccounts(merged, { tab: 'active', whitelist });
  assert.deepEqual(active.items.map((a) => a.key), ['bob', 'cara', 'dave']);

  const listed = filterAccounts(merged, { tab: 'whitelisted', whitelist });
  assert.deepEqual(listed.items.map((a) => a.key), ['alice']);
});

test('filterAccounts combines relationship, attribute and search filters', () => {
  const merged = mergeFriendships(followers, following);

  const verified = filterAccounts(merged, { attr: { verified: 'only' } });
  assert.deepEqual(verified.items.map((a) => a.key), ['alice']);

  const priv = filterAccounts(merged, { attr: { private: 'only' } });
  assert.deepEqual(priv.items.map((a) => a.key), ['bob']);

  const nophoto = filterAccounts(merged, { attr: { nophoto: 'only' } });
  assert.deepEqual(nophoto.items.map((a) => a.key), ['cara']);

  const combined = filterAccounts(merged, { relationship: 'nonfollowers', search: 'CAR' });
  assert.deepEqual(combined.items.map((a) => a.key), ['cara']);
});

test('filterAccounts hides accounts whose enriched attribute is unknown and counts them', () => {
  const merged = mergeFriendships(followers, following);
  const out = filterAccounts(merged, { attr: { business: 'only' } });
  assert.deepEqual(out.items, []);
  assert.equal(out.hiddenUnknown, 4);
});

test('filterAccounts sorts, pinning unknown numeric values last in both directions', () => {
  const merged = mergeFriendships(followers, following);
  merged.find((a) => a.key === 'bob').details = { follower_count: 10, media_count: 0, is_business: false, is_creator: false, category: null, following_count: 1 };
  merged.find((a) => a.key === 'cara').details = { follower_count: 99, media_count: 3, is_business: false, is_creator: false, category: null, following_count: 1 };

  const desc = filterAccounts(merged, { sort: 'followers_desc' });
  assert.deepEqual(desc.items.slice(0, 2).map((a) => a.key), ['cara', 'bob']);
  assert.deepEqual(desc.items.slice(2).map((a) => a.key).sort(), ['alice', 'dave']);

  const asc = filterAccounts(merged, { sort: 'followers_asc' });
  assert.deepEqual(asc.items.slice(0, 2).map((a) => a.key), ['bob', 'cara']);
  assert.deepEqual(asc.items.slice(2).map((a) => a.key).sort(), ['alice', 'dave']);

  const az = filterAccounts(merged, { sort: 'username_asc' });
  assert.deepEqual(az.items.map((a) => a.key), ['alice', 'bob', 'cara', 'dave']);
});
