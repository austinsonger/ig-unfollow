# Filters, Persistent Whitelist, Exports & Unfollow Log — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add follower-status filters, whitelisted/non-whitelisted tabs, a localStorage-persisted whitelist with backup tools, filter-aware bulk selection, a scan summary, result exports, a searchable unfollow log, a pre-run confirmation, and paginated account rows to the Instagram Bulk Unfollower.

**Architecture:** The current single-file IIFE (`instagram-unfollower.js`) is split into ES modules under `src/`. Everything that is pure logic — merging/filtering accounts, the whitelist store, selection math, pagination, grouping, exports, the summary, and the log model — lives in `src/core/*.js` with no DOM dependency and is unit-tested with `node:test`. The browser-only layers (`state`, `dom`, `api`, `runner`, `ui/*`) import those pure modules. `src/console/entry.js` is bundled by `build.mjs` into the two paste-able console files, which become generated artifacts.

**Selection model (the central change):** a row checkbox now means **"unfollow this account"**, not "keep it". Two independent sets:

- `state.selection` — ephemeral set of normalized usernames queued for unfollow.
- `state.whitelist` — persistent set of normalized usernames that are *protected*. A whitelisted account can never be selected and never appears in the unfollow queue.

`Start unfollow` acts on `selected ∩ youFollow ∩ not-whitelisted`.

**Tech Stack:** Plain ES modules (no framework), esbuild (build-only devDependency), Node built-in `node:test`, browser `localStorage`, `Blob`/`URL.createObjectURL` for downloads, `navigator.clipboard` for copy.

## Global Constraints

Every task's requirements implicitly include this section. Pacing values copied verbatim from `SPEC.md` §4.6.

- `DELAY_BETWEEN_MS = 4000`
- `PAUSE_AFTER_EVERY = 5`
- `INITIAL_PAUSE_DURATION_MS = 30000`
- `RANDOM_PAUSE_MINUTES = [4, 5, 6, 7]`
- `RANDOM_PHASE_START_MINUTES = 30`
- `PAGE_SIZE = 100` — rows per page in the account list.
- No data leaves the browser. All actions are client-side; no third-party network calls. The only persistence is `localStorage` under the key `ig-unfollow:whitelist:<viewerId>`.
- Zero **runtime** dependencies. esbuild is a build-only devDependency; tests use only Node built-ins.
- Node ESM project: `package.json` has `"type": "module"`; source modules are `.js`; tests are `*.test.js` under `tests/`.
- Every username used as a set key is normalized with `normalizeUsername()` (trim, strip leading `@`, lowercase). Sets never hold raw display usernames.
- Never call `alert()`, `confirm()`, or `prompt()` — every confirmation uses the in-modal promise-based `askConfirm()` dialog.
- Git author is "Austin Songer" (`user.name "Austin Songer"`, `user.email "asonger.pixel@gmail.com"`). No co-author or "Generated with" trailers.
- The generated console files (`instagram-unfollower.js`, `instagram-unfollower.min.js`) stay tracked in git — they are the artifacts users copy from the repo.

---

## File Structure

```
ig-unfollow/
├── package.json                      # NEW  type:module, scripts, esbuild devDep
├── .gitignore                        # NEW  node_modules/, dist/
├── build.mjs                         # MODIFY  bundles src/console/entry.js
├── src/
│   ├── core/
│   │   ├── config.js                 # NEW  CONFIG constants (pure)
│   │   ├── pacing.js                 # NEW  sleep, shuffleArray, computeBatchPause (pure)
│   │   ├── username.js               # NEW  normalizeUsername (pure)
│   │   ├── accounts.js               # NEW  normalize/merge/filter/sort accounts (pure)
│   │   ├── whitelist.js              # NEW  localStorage store + import/export (pure w/ injected storage)
│   │   ├── selection.js              # NEW  selection math + unfollow targets (pure)
│   │   ├── pagination.js             # NEW  paginate (pure)
│   │   ├── grouping.js               # NEW  groupAlphabetically (pure)
│   │   ├── exports.js                # NEW  JSON/CSV/clipboard serializers (pure)
│   │   ├── summary.js                # NEW  computeSummary (pure)
│   │   ├── log.js                    # NEW  unfollow-log model (pure)
│   │   ├── state.js                  # NEW  shared mutable singleton (browser)
│   │   ├── dom.js                    # NEW  $, escapeHtml, download, clipboard (browser)
│   │   ├── api.js                    # NEW  cookies, headers, scanAll, enrich, unfollow (browser)
│   │   ├── runner.js                 # NEW  runUnfollow loop (browser)
│   │   └── ui/
│   │       ├── styles.js             # NEW  createStyles()
│   │       ├── markup.js             # NEW  modalMarkup()
│   │       ├── view.js               # NEW  refresh() + all render functions
│   │       ├── events.js             # NEW  bindEvents()
│   │       └── index.js              # NEW  launch()
│   └── console/
│       └── entry.js                  # NEW  imports launch(); runs it
├── tests/
│   ├── pacing.test.js                # NEW
│   ├── accounts.test.js              # NEW
│   ├── whitelist.test.js             # NEW
│   ├── selection.test.js             # NEW
│   ├── pagination.test.js            # NEW
│   ├── grouping.test.js              # NEW
│   ├── exports.test.js               # NEW
│   ├── summary.test.js               # NEW
│   └── log.test.js                   # NEW
├── instagram-unfollower.js           # GENERATED (was hand-written source)
├── instagram-unfollower.min.js       # GENERATED
├── SPEC.md                           # MODIFY
└── README.md                         # MODIFY
```

**Module dependency graph (acyclic):**

```
config.js      (no imports)
pacing.js      (no imports)                 <- tested
username.js    (no imports)                 <- tested
pagination.js  (no imports)                 <- tested
summary.js     (no imports)                 <- tested
log.js         (no imports)                 <- tested
grouping.js    (no imports)                 <- tested
accounts.js    -> username                  <- tested
whitelist.js   -> username, config          <- tested
selection.js   -> username                  <- tested
exports.js     -> (no imports)              <- tested
state.js       (no imports)
dom.js         (no imports)
api.js         -> config, pacing, accounts, dom
runner.js      -> config, state, pacing, api, dom, log
ui/styles.js   (no imports)
ui/markup.js   (no imports — owns the label tables)
ui/view.js     -> state, dom, accounts, selection, pagination, grouping, summary, log, config
ui/events.js   -> state, dom, api, runner, ui/view, whitelist, selection, exports, config
ui/index.js    -> ui/styles, ui/markup, ui/view, ui/events, whitelist, api, state
console/entry.js -> ui/index.js
```

**Account shape** (produced by `mergeFriendships`, consumed everywhere):

```js
{
  id: '123',            // string
  username: 'Alice',    // raw, for display
  key: 'alice',         // normalized — the only thing used in Sets
  full_name: 'Alice A',
  avatar: 'https://…',  // '' when absent
  is_private: false,
  is_verified: false,
  has_photo: true,
  followsYou: true,
  youFollow: false,
  followerOrder: 0,     // index in the followers list, or null
  followingOrder: null, // index in the following list, or null
  details: null,        // enrichment payload or null
}
```

---

### Task 1: Commit the baseline, scaffold the ESM project, extract pacing

Folds the project scaffold into the first pure module because the tests need it. Also commits the currently-staged working tree first, so the pre-refactor `instagram-unfollower.js` has a stable git ref — Task 9 copies its CSS verbatim.

**Files:**
- Commit: existing staged changes (no edits)
- Create: `package.json`
- Create: `.gitignore`
- Create: `src/core/config.js`
- Create: `src/core/pacing.js`
- Test: `tests/pacing.test.js`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `CONFIG` (object, `config.js`) — all tuning constants; fields listed in Step 3.
  - `sleep(ms: number) => Promise<void>`
  - `shuffleArray(arr: T[], rng = Math.random) => T[]` — new array, input not mutated.
  - `computeBatchPause({ elapsedMin: number, pauseQueue: number[], config: CONFIG, rng = Math.random }) => { pauseMs: number, pauseQueue: number[] }` — pure; no `Date.now`, no shared state.

- [ ] **Step 1: Commit the existing working tree as the pre-refactor baseline**

```bash
git -C /Users/austin-songer/ig-unfollow add -A
git -C /Users/austin-songer/ig-unfollow commit -m "chore: commit working baseline before module refactor"
git -C /Users/austin-songer/ig-unfollow rev-parse --short HEAD
```

Record the printed SHA — Task 9 Step 1 needs it to recover the original CSS if the working file has already been regenerated.

- [ ] **Step 2: Create `package.json`**

```json
{
  "name": "ig-unfollow",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "description": "Instagram Bulk Unfollower — copy-paste console script.",
  "scripts": {
    "test": "node --test",
    "build": "node build.mjs"
  },
  "devDependencies": {
    "esbuild": "^0.28.1"
  }
}
```

- [ ] **Step 3: Create `.gitignore`**

```gitignore
node_modules/
dist/
```

- [ ] **Step 4: Create `src/core/config.js`**

```js
export const CONFIG = {
  // Unfollow pacing (SPEC.md §4.6 — do not change without updating the spec).
  DELAY_BETWEEN_MS: 4000,
  PAUSE_AFTER_EVERY: 5,
  INITIAL_PAUSE_DURATION_MS: 30000,
  RANDOM_PAUSE_MINUTES: [4, 5, 6, 7],
  RANDOM_PHASE_START_MINUTES: 30,

  // List scanning.
  SCROLL_INTERVAL_MS: 600,
  MAX_EMPTY_SCROLLS: 3,
  API_PAGE_SIZE: 50,
  DEFAULT_APP_ID: '936619743392459',
  API_MAX_PAGES: 1000,
  MAX_RETRIES: 4,
  RATE_LIMIT_BACKOFF_MS: 60000,
  // A scan is only trusted if it collects at least this share of the count
  // Instagram reports for the account.
  COMPLETENESS_TOLERANCE: 0.98,
  // Per-account detail lookups are one request each — paced separately.
  ENRICH_DELAY_MS: 400,

  // UI.
  PAGE_SIZE: 100,
  CONFIRM_PREVIEW_COUNT: 10,
  STORAGE_PREFIX: 'ig-unfollow:whitelist:',
};
```

- [ ] **Step 5: Write the failing test `tests/pacing.test.js`**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shuffleArray, computeBatchPause } from '../src/core/pacing.js';
import { CONFIG } from '../src/core/config.js';

test('shuffleArray returns a permutation of the input', () => {
  const out = shuffleArray([4, 5, 6, 7], () => 0.5);
  assert.deepEqual([...out].sort((a, b) => a - b), [4, 5, 6, 7]);
});

test('shuffleArray does not mutate the input', () => {
  const input = [1, 2, 3];
  shuffleArray(input, () => 0);
  assert.deepEqual(input, [1, 2, 3]);
});

test('computeBatchPause returns the fixed initial pause before the random phase', () => {
  const { pauseMs, pauseQueue } = computeBatchPause({
    elapsedMin: 10, pauseQueue: [], config: CONFIG,
  });
  assert.equal(pauseMs, CONFIG.INITIAL_PAUSE_DURATION_MS);
  assert.deepEqual(pauseQueue, []);
});

test('computeBatchPause refills then drains a shuffled queue in the random phase', () => {
  let r = computeBatchPause({ elapsedMin: 45, pauseQueue: [], config: CONFIG, rng: () => 0 });
  assert.ok(CONFIG.RANDOM_PAUSE_MINUTES.includes(r.pauseMs / 60000));
  assert.equal(r.pauseQueue.length, CONFIG.RANDOM_PAUSE_MINUTES.length - 1);

  const seen = [r.pauseMs];
  while (r.pauseQueue.length) {
    r = computeBatchPause({ elapsedMin: 45, pauseQueue: r.pauseQueue, config: CONFIG, rng: () => 0 });
    seen.push(r.pauseMs);
  }
  assert.deepEqual(
    seen.map((ms) => ms / 60000).sort((a, b) => a - b),
    [...CONFIG.RANDOM_PAUSE_MINUTES].sort((a, b) => a - b)
  );
});
```

- [ ] **Step 6: Run the test to verify it fails**

Run: `npm test`
Expected: FAIL — `Cannot find module '.../src/core/pacing.js'`.

- [ ] **Step 7: Create `src/core/pacing.js`**

```js
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function shuffleArray(arr, rng = Math.random) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// Pure: given elapsed runtime and the remaining shuffled queue, return the next
// batch-pause duration and the queue to carry forward. No Date.now / no shared
// state, so the rotation is unit-testable with an injected rng.
export function computeBatchPause({ elapsedMin, pauseQueue, config, rng = Math.random }) {
  if (elapsedMin < config.RANDOM_PHASE_START_MINUTES) {
    return { pauseMs: config.INITIAL_PAUSE_DURATION_MS, pauseQueue };
  }
  let queue = pauseQueue;
  if (queue.length === 0) {
    queue = shuffleArray(config.RANDOM_PAUSE_MINUTES, rng).map((m) => m * 60000);
  }
  const [next, ...rest] = queue;
  return { pauseMs: next, pauseQueue: rest };
}
```

- [ ] **Step 8: Run the test to verify it passes**

Run: `npm test`
Expected: PASS — 4 tests green.

- [ ] **Step 9: Commit**

```bash
git add package.json .gitignore src/core/config.js src/core/pacing.js tests/pacing.test.js
git commit -m "feat: add ESM scaffold and extract pure pacing module"
```

---

### Task 2: Pure account model — normalize, merge, filter, sort

Extracts the existing scan/filter logic and adds the follower-status filter set and the whitelisted/non-whitelisted tab split. `filterAccounts` becomes the single source of truth for what the list shows.

**Files:**
- Create: `src/core/username.js`
- Create: `src/core/accounts.js`
- Test: `tests/accounts.test.js`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `normalizeUsername(value: unknown) => string` (`username.js`) — trims, strips leading `@`, lowercases.
  - `normalizeListUser(apiUser: object) => BaseAccount` — `{id, username, key, full_name, avatar, is_private, is_verified, has_photo}`.
  - `mergeFriendships(followers: BaseAccount[], following: BaseAccount[]) => Account[]` — union keyed by id, adds `followsYou`, `youFollow`, `followerOrder`, `followingOrder`, `details: null`.
  - `matchRelationship(account, relationship: 'all'|'followers'|'nonfollowers'|'mutual'|'fans') => boolean`
  - `attrValue(account, key: 'private'|'verified'|'nophoto'|'business'|'creator'|'noposts') => boolean|null`
  - `matchAttr(mode: 'any'|'only'|'exclude', value: boolean|null) => boolean|null` — `null` means "unknown, needs details".
  - `SORTERS` — map of sort key to comparator; keys listed in Step 3.
  - `filterAccounts(accounts, { tab, relationship, search, attr, sort, whitelist }) => { items: Account[], hiddenUnknown: number }`

- [ ] **Step 1: Write the failing test `tests/accounts.test.js`**

```js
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test`
Expected: FAIL — `Cannot find module '.../src/core/username.js'`.

- [ ] **Step 3: Create `src/core/username.js` and `src/core/accounts.js`**

`src/core/username.js`:

```js
// The one canonical key for an account. Every Set (selection, whitelist) holds
// this form, never the raw display username — otherwise an imported "@Alice"
// and an API "alice" would be two different accounts.
export function normalizeUsername(value) {
  return String(value == null ? '' : value).trim().replace(/^@+/, '').toLowerCase();
}
```

`src/core/accounts.js`:

```js
import { normalizeUsername } from './username.js';

export function normalizeListUser(user) {
  const avatar = user.profile_pic_url || '';
  // Instagram flags default avatars explicitly; the URL pattern is a backstop.
  const anonymous =
    user.has_anonymous_profile_picture === true ||
    /anonymousUser|44884218_345707102882519/.test(avatar);
  const username = user.username || '';
  return {
    id: String(user.pk || user.pk_id || user.id),
    username,
    key: normalizeUsername(username),
    full_name: user.full_name || '',
    avatar,
    is_private: !!user.is_private,
    is_verified: !!user.is_verified,
    has_photo: !anonymous,
  };
}

/**
 * Builds the union of both lists. Every account carries followsYou and youFollow
 * independently, which is what makes the follower-status views possible — a model
 * that stored only accounts you follow has nowhere to put "follows me, I don't".
 *
 * List order is reverse-chronological, so the index is a usable proxy for "when";
 * the API exposes no follow timestamp.
 */
export function mergeFriendships(followers, following) {
  const byId = new Map();

  followers.forEach((account, index) => {
    byId.set(account.id, {
      ...account,
      followsYou: true,
      youFollow: false,
      followerOrder: index,
      followingOrder: null,
      details: null,
    });
  });

  following.forEach((account, index) => {
    const existing = byId.get(account.id);
    if (existing) {
      existing.youFollow = true;
      existing.followingOrder = index;
    } else {
      byId.set(account.id, {
        ...account,
        followsYou: false,
        youFollow: true,
        followerOrder: null,
        followingOrder: index,
        details: null,
      });
    }
  });

  return Array.from(byId.values());
}

export function matchRelationship(account, relationship) {
  switch (relationship) {
    case 'followers': return account.followsYou;
    case 'nonfollowers': return !account.followsYou;
    case 'mutual': return account.followsYou && account.youFollow;
    case 'fans': return account.followsYou && !account.youFollow;
    default: return true;
  }
}

export function attrValue(account, key) {
  switch (key) {
    case 'private': return account.is_private;
    case 'verified': return account.is_verified;
    case 'nophoto': return !account.has_photo;
    case 'business': return account.details ? account.details.is_business : null;
    case 'creator': return account.details ? account.details.is_creator : null;
    case 'noposts': return account.details ? account.details.media_count === 0 : null;
    default: return null;
  }
}

/**
 * 'any' passes everything. Otherwise an unknown value (details not loaded) fails
 * both directions rather than guessing — guessing would either hide accounts that
 * qualify or queue ones that don't. Callers surface the dropped count.
 */
export function matchAttr(mode, value) {
  if (mode === 'any') return true;
  if (value === null || value === undefined) return null;
  return mode === 'only' ? value === true : value === false;
}

function detailNum(account, key) {
  return account.details && typeof account.details[key] === 'number' ? account.details[key] : null;
}

/**
 * Sorts by a numeric key with unknowns pinned last in BOTH directions. Reversing
 * by swapping the comparator's arguments would also reverse the null handling,
 * floating unknown accounts to the top of every descending sort — so direction is
 * applied only to the comparison itself.
 */
export function nullsLast(getter, dir) {
  return (a, b) => {
    const x = getter(a);
    const y = getter(b);
    if (x === null && y === null) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    return dir === 'desc' ? y - x : x - y;
  };
}

// List order is reverse-chronological, so index 0 is the most recent.
export const SORTERS = {
  username_asc: (a, b) => a.key.localeCompare(b.key),
  username_desc: (a, b) => b.key.localeCompare(a.key),
  followed_recent: nullsLast((a) => a.followingOrder, 'asc'),
  followed_oldest: nullsLast((a) => a.followingOrder, 'desc'),
  follower_recent: nullsLast((a) => a.followerOrder, 'asc'),
  follower_oldest: nullsLast((a) => a.followerOrder, 'desc'),
  followers_desc: nullsLast((a) => detailNum(a, 'follower_count'), 'desc'),
  followers_asc: nullsLast((a) => detailNum(a, 'follower_count'), 'asc'),
  posts_desc: nullsLast((a) => detailNum(a, 'media_count'), 'desc'),
  posts_asc: nullsLast((a) => detailNum(a, 'media_count'), 'asc'),
};

/**
 * Single source of truth for the visible list: tab, follower status, every
 * attribute filter, and the search text combined — then sorted.
 */
export function filterAccounts(accounts, {
  tab = 'active',
  relationship = 'all',
  search = '',
  attr = {},
  sort = 'username_asc',
  whitelist = new Set(),
} = {}) {
  const q = String(search || '').trim().toLowerCase();
  let hiddenUnknown = 0;

  const items = accounts.filter((account) => {
    const listed = whitelist.has(account.key);
    if (tab === 'whitelisted' ? !listed : listed) return false;

    if (!matchRelationship(account, relationship)) return false;

    if (q) {
      const hit =
        account.key.includes(q) ||
        (account.full_name && account.full_name.toLowerCase().includes(q));
      if (!hit) return false;
    }

    let unknown = false;
    for (const key of Object.keys(attr)) {
      const result = matchAttr(attr[key], attrValue(account, key));
      if (result === false) return false;
      if (result === null) unknown = true;
    }
    if (unknown) {
      hiddenUnknown++;
      return false;
    }

    return true;
  });

  items.sort(SORTERS[sort] || SORTERS.username_asc);
  return { items, hiddenUnknown };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test`
Expected: PASS — pacing + accounts tests green.

- [ ] **Step 5: Commit**

```bash
git add src/core/username.js src/core/accounts.js tests/accounts.test.js
git commit -m "feat: extract pure account model with follower-status filters and tab split"
```

---

### Task 3: Persistent whitelist store and backup tools

The whitelist survives reloads in `localStorage`, keyed per viewer so two accounts on one browser don't share a list. Import is deliberately tolerant: it accepts our export shape, a bare array of usernames, or a results export with an `accounts` array.

**Files:**
- Create: `src/core/whitelist.js`
- Test: `tests/whitelist.test.js`

**Interfaces:**
- Consumes: `normalizeUsername` (username.js), `CONFIG` (config.js).
- Produces:
  - `storageKey(viewerId: string|null) => string` — `ig-unfollow:whitelist:<viewerId>`, `…:unknown` when absent.
  - `loadWhitelist(viewerId, storage) => Set<string>` — never throws; unreadable or corrupt data yields an empty Set.
  - `saveWhitelist(viewerId, keys: Iterable<string>, storage, now = Date.now()) => boolean` — false when storage throws (quota/private mode).
  - `clearStoredWhitelist(viewerId, storage) => boolean`
  - `serializeWhitelist(viewerId, keys, now = Date.now()) => string` — pretty JSON, usernames normalized/deduped/sorted.
  - `parseWhitelistFile(text: string) => { usernames: string[], error: string|null }`
  - `mergeWhitelist(current: Iterable<string>, incoming: Iterable<string>) => Set<string>`
  - `replaceWhitelist(incoming: Iterable<string>) => Set<string>`

- [ ] **Step 1: Write the failing test `tests/whitelist.test.js`**

```js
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test`
Expected: FAIL — `Cannot find module '.../src/core/whitelist.js'`.

- [ ] **Step 3: Create `src/core/whitelist.js`**

```js
import { CONFIG } from './config.js';
import { normalizeUsername } from './username.js';

export function storageKey(viewerId) {
  return `${CONFIG.STORAGE_PREFIX}${viewerId || 'unknown'}`;
}

function toKeys(iterable) {
  return [...new Set([...(iterable || [])].map(normalizeUsername).filter(Boolean))].sort();
}

export function serializeWhitelist(viewerId, keys, now = Date.now()) {
  const usernames = toKeys(keys);
  return JSON.stringify({
    version: 1,
    kind: 'ig-unfollow-whitelist',
    viewerId: viewerId || null,
    exportedAt: new Date(now).toISOString(),
    count: usernames.length,
    usernames,
  }, null, 2);
}

/**
 * Deliberately tolerant: our own export, a bare array of usernames, or a results
 * export with an `accounts` array all import cleanly. A user restoring a backup
 * should not have to reshape a file by hand.
 */
export function parseWhitelistFile(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return { usernames: [], error: 'Not valid JSON.' };
  }

  let raw = null;
  if (Array.isArray(data)) raw = data;
  else if (data && Array.isArray(data.usernames)) raw = data.usernames;
  else if (data && Array.isArray(data.accounts)) {
    raw = data.accounts.map((a) => (a && typeof a === 'object' ? a.username : a));
  }
  if (!raw) return { usernames: [], error: 'No "usernames" or "accounts" array found.' };

  const usernames = toKeys(raw);
  if (usernames.length === 0) return { usernames: [], error: 'File contained no usernames.' };
  return { usernames, error: null };
}

// Storage access is wrapped everywhere: Safari private mode and blocked
// third-party storage throw on both read and write, and losing the whitelist UI
// to an exception would be worse than losing persistence.
export function loadWhitelist(viewerId, storage) {
  if (!storage) return new Set();
  let raw = null;
  try {
    raw = storage.getItem(storageKey(viewerId));
  } catch (e) {
    return new Set();
  }
  if (!raw) return new Set();
  return new Set(parseWhitelistFile(raw).usernames);
}

export function saveWhitelist(viewerId, keys, storage, now = Date.now()) {
  if (!storage) return false;
  try {
    storage.setItem(storageKey(viewerId), serializeWhitelist(viewerId, keys, now));
    return true;
  } catch (e) {
    return false;
  }
}

export function clearStoredWhitelist(viewerId, storage) {
  if (!storage) return false;
  try {
    storage.removeItem(storageKey(viewerId));
    return true;
  } catch (e) {
    return false;
  }
}

export function mergeWhitelist(current, incoming) {
  return new Set([...toKeys(current), ...toKeys(incoming)]);
}

export function replaceWhitelist(incoming) {
  return new Set(toKeys(incoming));
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test`
Expected: PASS — pacing + accounts + whitelist tests green.

- [ ] **Step 5: Commit**

```bash
git add src/core/whitelist.js tests/whitelist.test.js
git commit -m "feat: add persistent whitelist store with import/export"
```

---

### Task 4: Selection math and unfollow targets

Selection is the new checkbox meaning: selected = will be unfollowed. Every function returns a new `Set` so the UI can compare before/after and so the rules are testable without a DOM.

**Files:**
- Create: `src/core/selection.js`
- Test: `tests/selection.test.js`

**Interfaces:**
- Consumes: `normalizeUsername` (username.js).
- Produces:
  - `isSelectable(account, whitelist: Set) => boolean` — `account.youFollow && !whitelist.has(account.key)`.
  - `PREDICATES` — `{ all, verified, private: privatePredicate, nophoto }`, each `(account) => boolean`.
  - `addToSelection(selection: Set, accounts: Account[], whitelist: Set, predicate = PREDICATES.all) => Set`
  - `removeFromSelection(selection: Set, accounts: Account[]) => Set`
  - `toggleSelection(selection: Set, username: string) => Set`
  - `pruneSelection(selection: Set, accounts: Account[], whitelist: Set) => Set` — drops keys that no longer exist or are no longer selectable.
  - `computeTargets(accounts: Account[], selection: Set, whitelist: Set) => Account[]`
  - `countHiddenSelected(selection: Set, visible: Account[]) => number`

- [ ] **Step 1: Write the failing test `tests/selection.test.js`**

```js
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test`
Expected: FAIL — `Cannot find module '.../src/core/selection.js'`.

- [ ] **Step 3: Create `src/core/selection.js`**

```js
import { normalizeUsername } from './username.js';

// Only accounts you actually follow can be queued. Unfollowing someone you don't
// follow is a no-op request, and a stray "select all" must not be able to queue
// thousands of them. Whitelisted accounts are protected at this same choke point,
// so no UI path can select one.
export function isSelectable(account, whitelist) {
  return !!account.youFollow && !whitelist.has(account.key);
}

export const PREDICATES = {
  all: () => true,
  verified: (a) => a.is_verified === true,
  private: (a) => a.is_private === true,
  nophoto: (a) => a.has_photo === false,
};

export function addToSelection(selection, accounts, whitelist, predicate = PREDICATES.all) {
  const next = new Set(selection);
  for (const account of accounts) {
    if (isSelectable(account, whitelist) && predicate(account)) next.add(account.key);
  }
  return next;
}

export function removeFromSelection(selection, accounts) {
  const next = new Set(selection);
  for (const account of accounts) next.delete(account.key);
  return next;
}

export function toggleSelection(selection, username) {
  const key = normalizeUsername(username);
  const next = new Set(selection);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

export function pruneSelection(selection, accounts, whitelist) {
  const next = new Set();
  for (const account of accounts) {
    if (selection.has(account.key) && isSelectable(account, whitelist)) next.add(account.key);
  }
  return next;
}

export function computeTargets(accounts, selection, whitelist) {
  return accounts.filter((a) => selection.has(a.key) && isSelectable(a, whitelist));
}

export function countHiddenSelected(selection, visible) {
  const shown = new Set(visible.map((a) => a.key));
  let count = 0;
  for (const key of selection) if (!shown.has(key)) count++;
  return count;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test`
Expected: PASS — all four suites green.

- [ ] **Step 5: Commit**

```bash
git add src/core/selection.js tests/selection.test.js
git commit -m "feat: add selection math and unfollow target computation"
```

---

### Task 5: Pagination and alphabetical grouping

Replaces the old 400-row render cap. Pages are 100 rows; grouping headers only make sense when the list is sorted by username, so grouping is switched off for every other sort.

**Files:**
- Create: `src/core/pagination.js`
- Create: `src/core/grouping.js`
- Test: `tests/pagination.test.js`
- Test: `tests/grouping.test.js`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `paginate(items: T[], { page = 0, pageSize = 100 }) => { page, pageCount, pageSize, start, end, items }` — `page` is clamped into range and echoed back; `pageCount` is at least 1; `start`/`end` are 0-based, `end` exclusive.
  - `groupLetter(account) => string` — `A`–`Z` or `#`.
  - `groupAlphabetically(accounts, { enabled = true }) => [{ letter: string|null, accounts: Account[] }]` — one group with `letter: null` when disabled.

- [ ] **Step 1: Write the failing tests**

`tests/pagination.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paginate } from '../src/core/pagination.js';

const items = Array.from({ length: 250 }, (_, i) => i);

test('paginate slices the requested page', () => {
  const out = paginate(items, { page: 1, pageSize: 100 });
  assert.equal(out.page, 1);
  assert.equal(out.pageCount, 3);
  assert.equal(out.start, 100);
  assert.equal(out.end, 200);
  assert.deepEqual(out.items[0], 100);
  assert.equal(out.items.length, 100);
});

test('paginate returns a short final page', () => {
  const out = paginate(items, { page: 2, pageSize: 100 });
  assert.equal(out.start, 200);
  assert.equal(out.end, 250);
  assert.equal(out.items.length, 50);
});

test('paginate clamps out-of-range pages instead of returning nothing', () => {
  assert.equal(paginate(items, { page: 99, pageSize: 100 }).page, 2);
  assert.equal(paginate(items, { page: -5, pageSize: 100 }).page, 0);
});

test('paginate handles an empty list without dividing by zero', () => {
  const out = paginate([], { page: 3, pageSize: 100 });
  assert.deepEqual(out.items, []);
  assert.equal(out.pageCount, 1);
  assert.equal(out.page, 0);
  assert.equal(out.start, 0);
  assert.equal(out.end, 0);
});

test('paginate refuses a zero or negative page size', () => {
  assert.equal(paginate(items, { page: 0, pageSize: 0 }).pageSize, 1);
});
```

`tests/grouping.test.js`:

```js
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
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test`
Expected: FAIL — `Cannot find module '.../src/core/pagination.js'` and `.../grouping.js`.

- [ ] **Step 3: Create `src/core/pagination.js` and `src/core/grouping.js`**

`src/core/pagination.js`:

```js
// Clamps rather than returning an empty slice: filters shrink the list under the
// user's feet, and landing on a blank page 7 of 3 reads as "everything vanished".
export function paginate(items, { page = 0, pageSize = 100 } = {}) {
  const size = Math.max(1, Math.floor(pageSize) || 1);
  const pageCount = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(Math.max(0, Math.floor(page) || 0), pageCount - 1);
  const start = current * size;
  const end = Math.min(start + size, items.length);
  return { page: current, pageCount, pageSize: size, start, end, items: items.slice(start, end) };
}
```

`src/core/grouping.js`:

```js
export function groupLetter(account) {
  const ch = String(account.username || '').trim().charAt(0).toUpperCase();
  return /[A-Z]/.test(ch) ? ch : '#';
}

/**
 * Groups an already-sorted list into consecutive runs. It never re-sorts — a
 * headed group only means "these adjacent rows share a first letter", which is
 * why grouping is disabled for every sort other than username.
 */
export function groupAlphabetically(accounts, { enabled = true } = {}) {
  if (accounts.length === 0) return [];
  if (!enabled) return [{ letter: null, accounts: [...accounts] }];

  const groups = [];
  let current = null;
  for (const account of accounts) {
    const letter = groupLetter(account);
    if (!current || current.letter !== letter) {
      current = { letter, accounts: [] };
      groups.push(current);
    }
    current.accounts.push(account);
  }
  return groups;
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test`
Expected: PASS — pagination and grouping suites green.

- [ ] **Step 5: Commit**

```bash
git add src/core/pagination.js src/core/grouping.js tests/pagination.test.js tests/grouping.test.js
git commit -m "feat: add list pagination and alphabetical grouping"
```

---

### Task 6: Result exports — clipboard, JSON, CSV

All three act on the *displayed* (filtered) accounts, whatever the current tab and filters are.

**Files:**
- Create: `src/core/exports.js`
- Test: `tests/exports.test.js`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `CSV_COLUMNS: string[]` — the header row, in order.
  - `csvCell(value: unknown) => string` — RFC 4180 quoting.
  - `accountRow(account, { whitelist, selection }) => object` — one flat record; keys match `CSV_COLUMNS`.
  - `accountsToText(accounts) => string` — `@username` per line.
  - `accountsToCsv(accounts, { whitelist, selection }) => string` — header + CRLF-separated rows.
  - `accountsToJson(accounts, { viewerId, exportedAt, filterLabel, whitelist, selection }) => string` — pretty JSON.

- [ ] **Step 1: Write the failing test `tests/exports.test.js`**

```js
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test`
Expected: FAIL — `Cannot find module '.../src/core/exports.js'`.

- [ ] **Step 3: Create `src/core/exports.js`**

```js
export const CSV_COLUMNS = [
  'username', 'full_name', 'follows_you', 'you_follow',
  'verified', 'private', 'has_photo', 'whitelisted', 'selected', 'profile_url',
];

// RFC 4180: quote a field only when it contains a comma, quote, CR or LF, and
// escape inner quotes by doubling them.
export function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function accountRow(account, { whitelist = new Set(), selection = new Set() } = {}) {
  return {
    username: account.username,
    full_name: account.full_name || '',
    follows_you: !!account.followsYou,
    you_follow: !!account.youFollow,
    verified: !!account.is_verified,
    private: !!account.is_private,
    has_photo: !!account.has_photo,
    whitelisted: whitelist.has(account.key),
    selected: selection.has(account.key),
    profile_url: `https://www.instagram.com/${account.username}/`,
  };
}

export function accountsToText(accounts) {
  return accounts.map((a) => `@${a.username}`).join('\n');
}

export function accountsToCsv(accounts, options = {}) {
  const header = CSV_COLUMNS.join(',');
  const rows = accounts.map((account) => {
    const row = accountRow(account, options);
    return CSV_COLUMNS.map((column) => csvCell(row[column])).join(',');
  });
  // CRLF is what Excel expects for a downloaded .csv.
  return [header, ...rows].join('\r\n');
}

export function accountsToJson(accounts, {
  viewerId = null, exportedAt = Date.now(), filterLabel = '',
  whitelist = new Set(), selection = new Set(),
} = {}) {
  return JSON.stringify({
    version: 1,
    kind: 'ig-unfollow-results',
    viewerId: viewerId || null,
    exportedAt: new Date(exportedAt).toISOString(),
    filter: filterLabel,
    count: accounts.length,
    accounts: accounts.map((a) => accountRow(a, { whitelist, selection })),
  }, null, 2);
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test`
Expected: PASS — exports suite green.

- [ ] **Step 5: Commit**

```bash
git add src/core/exports.js tests/exports.test.js
git commit -m "feat: add clipboard, JSON and CSV exports for displayed results"
```

---

### Task 7: Scan summary and unfollow-log model

**Files:**
- Create: `src/core/summary.js`
- Create: `src/core/log.js`
- Test: `tests/summary.test.js`
- Test: `tests/log.test.js`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `computeSummary({ accounts, filtered, whitelist }) => { scanned, displayed, nonFollowers, verified, private: number, whitelisted }` — every count except `displayed` is over all scanned accounts; `displayed` is the filtered length.
  - `createLogEntry({ username, ok, message = '', at = Date.now() }) => { username, ok, message, at }`
  - `filterLogEntries(entries, { status: 'all'|'ok'|'failed', search: string }) => LogEntry[]`
  - `formatLogEntry(entry) => string` — `✓ @user` or `✗ @user — reason`.
  - `logCounts(entries) => { total, ok, failed }`

- [ ] **Step 1: Write the failing tests**

`tests/summary.test.js`:

```js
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
```

`tests/log.test.js`:

```js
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
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test`
Expected: FAIL — `Cannot find module '.../src/core/summary.js'` and `.../log.js`.

- [ ] **Step 3: Create `src/core/summary.js` and `src/core/log.js`**

`src/core/summary.js`:

```js
/**
 * `displayed` answers "how many rows am I looking at"; every other count answers
 * "what is in my account", so they are computed over the whole scan and do not
 * move when the user changes a filter. `whitelisted` counts only whitelist
 * entries that matched a scanned account — a stale entry for an account you no
 * longer follow should not inflate the number.
 */
export function computeSummary({ accounts = [], filtered = [], whitelist = new Set() } = {}) {
  let nonFollowers = 0;
  let verified = 0;
  let isPrivate = 0;
  let whitelisted = 0;

  for (const account of accounts) {
    if (!account.followsYou) nonFollowers++;
    if (account.is_verified) verified++;
    if (account.is_private) isPrivate++;
    if (whitelist.has(account.key)) whitelisted++;
  }

  return {
    scanned: accounts.length,
    displayed: filtered.length,
    nonFollowers,
    verified,
    private: isPrivate,
    whitelisted,
  };
}
```

`src/core/log.js`:

```js
export function createLogEntry({ username, ok, message = '', at = Date.now() }) {
  return {
    username: String(username || ''),
    ok: !!ok,
    message: String(message || ''),
    at,
  };
}

export function filterLogEntries(entries, { status = 'all', search = '' } = {}) {
  const q = String(search || '').trim().toLowerCase();
  return entries.filter((entry) => {
    if (status === 'ok' && !entry.ok) return false;
    if (status === 'failed' && entry.ok) return false;
    if (!q) return true;
    return entry.username.toLowerCase().includes(q) || entry.message.toLowerCase().includes(q);
  });
}

export function formatLogEntry(entry) {
  return `${entry.ok ? '✓' : '✗'} @${entry.username}${entry.message ? ` — ${entry.message}` : ''}`;
}

export function logCounts(entries) {
  let ok = 0;
  for (const entry of entries) if (entry.ok) ok++;
  return { total: entries.length, ok, failed: entries.length - ok };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test`
Expected: PASS — all seven pure suites green.

- [ ] **Step 5: Commit**

```bash
git add src/core/summary.js src/core/log.js tests/summary.test.js tests/log.test.js
git commit -m "feat: add scan summary and searchable unfollow log model"
```

---

### Task 8: Browser layers — state, dom, api, runner

Moves the network and DOM plumbing out of the monolith. These modules use browser globals and are **not** unit-tested; the gate is that they bundle cleanly (all imports resolve, no syntax errors). Functional verification is Task 10.

**Files:**
- Create: `src/core/state.js`
- Create: `src/core/dom.js`
- Create: `src/core/api.js`
- Create: `src/core/runner.js`

**Interfaces:**
- Consumes: `CONFIG`; `sleep`, `computeBatchPause`; `normalizeListUser`, `mergeFriendships`; `createLogEntry`.
- Produces:
  - `state` (state.js) — shared mutable singleton; fields in Step 1.
  - `$(sel, root = document)`, `escapeHtml(str)`, `setText(sel, text)`, `setHtml(sel, html)`, `setBar(sel, done, total)`, `downloadFile(filename, text, mime)`, `copyToClipboard(text) => Promise<boolean>` (dom.js).
  - `getViewerUserId() => string`, `getAppId() => string`, `scanAll(onProgress) => Promise<{ accounts, issues }>`, `enrichAccounts(accounts, hooks) => Promise<{ done, failed }>`, `unfollowAccount(account) => Promise<void>` (api.js).
  - `runUnfollow(targets, hooks) => Promise<void>` (runner.js) — `hooks` is `{ onStatus(text), onProgress(done, total), onResult(account, entry), onDone(cancelled) }`.

- [ ] **Step 1: Create `src/core/state.js`**

```js
export const state = {
  viewerId: null,
  accounts: [],
  filtered: [],
  hiddenUnknown: 0,

  // View
  tab: 'active',          // 'active' (non-whitelisted) | 'whitelisted'
  page: 0,                // 0-based, clamped by paginate()
  relationship: 'all',    // all | followers | nonfollowers | mutual | fans
  attr: {
    verified: 'any', private: 'any', nophoto: 'any',
    business: 'any', creator: 'any', noposts: 'any',
  },
  search: '',
  sort: 'username_asc',

  // Sets hold normalized usernames (account.key), never display names.
  selection: new Set(),
  whitelist: new Set(),
  whitelistPersisted: true, // false once a save is refused (private mode/quota)

  // Scan
  scanIssues: [],
  overrideIncompleteScan: false,
  scanProgress: { done: 0, total: 0 },
  isScanning: false,

  // Run
  isRunning: false,
  isPaused: false,
  cancelRequested: false,
  unfollowProgress: { done: 0, total: 0 },
  startTime: null,
  pauseQueue: [],

  // Enrichment
  isEnriching: false,
  enrichCancel: false,

  // Log
  logEntries: [],
  logFilter: 'all',       // all | ok | failed
  logSearch: '',
};
```

- [ ] **Step 2: Create `src/core/dom.js`**

```js
export function $(selector, root = document) {
  return root.querySelector(selector);
}

export function escapeHtml(str) {
  return String(str === null || str === undefined ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function setText(selector, text) {
  const el = $(selector);
  if (el) el.textContent = text;
}

export function setHtml(selector, html) {
  const el = $(selector);
  if (el) el.innerHTML = html;
}

export function setBar(selector, done, total) {
  const el = $(selector);
  if (el) el.style.width = total ? `${Math.min(100, (done / total) * 100)}%` : '0%';
}

// Object URLs are revoked on the next tick: revoking synchronously can race the
// download in Safari, and never revoking leaks the blob for the page's lifetime.
export function downloadFile(filename, text, mime = 'application/json') {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

// navigator.clipboard is unavailable in some embedded contexts and rejects when
// the document is not focused, so fall back to the textarea + execCommand path.
export async function copyToClipboard(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) {
    // fall through
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch (e) {
    return false;
  }
}
```

- [ ] **Step 3: Create `src/core/api.js`**

```js
import { CONFIG } from './config.js';
import { sleep } from './pacing.js';
import { normalizeListUser, mergeFriendships } from './accounts.js';

function getCookie(name) {
  const parts = ('; ' + document.cookie).split('; ' + name + '=');
  return parts.length === 2 ? parts.pop().split(';').shift() : null;
}

export function getViewerUserId() {
  const id = getCookie('ds_user_id');
  if (!id) throw new Error('ds_user_id cookie not found. Are you logged in to Instagram?');
  return id;
}

function getCsrfToken() {
  const token = getCookie('csrftoken');
  if (!token) throw new Error('csrftoken cookie not found.');
  return token;
}

// The web app identifies itself with this header on every /api/v1/ call. It is a
// stable constant, but read it off the page when possible.
let cachedAppId = null;
export function getAppId() {
  if (cachedAppId) return cachedAppId;
  for (const script of document.querySelectorAll('script')) {
    const match = (script.textContent || '').match(/"(?:X-IG-App-ID|APP_ID|appId)"\s*:\s*"(\d{6,20})"/);
    if (match) {
      cachedAppId = match[1];
      return cachedAppId;
    }
  }
  cachedAppId = CONFIG.DEFAULT_APP_ID;
  return cachedAppId;
}

function apiHeaders() {
  return {
    'x-ig-app-id': getAppId(),
    'x-csrftoken': getCsrfToken(),
    'x-requested-with': 'XMLHttpRequest',
  };
}

async function apiGet(path) {
  const res = await fetch(`https://www.instagram.com${path}`, {
    headers: apiHeaders(),
    credentials: 'include',
  });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

// 429 is the documented throttle; 560/500 show up as soft throttles too.
function isRateLimit(err) {
  return err && (err.status === 429 || err.status === 560 || err.status === 500);
}

async function fetchCounts() {
  try {
    const json = await apiGet(`/api/v1/users/${getViewerUserId()}/info/`);
    const user = json.user || {};
    return { following: user.following_count || 0, followers: user.follower_count || 0 };
  } catch (e) {
    return { following: 0, followers: 0 };
  }
}

/**
 * Walks /api/v1/friendships/{id}/{following|followers}/ page by page.
 *
 * Returns { accounts, complete, reason }. `complete` is the important part: when
 * Instagram throttles it answers with an empty page and no next_max_id, which is
 * indistinguishable from "end of list" unless the total collected is checked
 * against `expected`. A short followers list silently turns mutuals into
 * unfollow targets, so a caller must never treat accounts as authoritative when
 * complete is false.
 */
async function fetchFriendships(kind, expected, onProgress) {
  const accounts = [];
  const seenIds = new Set();
  const userId = getViewerUserId();
  let maxId = null;
  let emptyStreak = 0;
  let outcome = { complete: false, reason: `stopped at the ${CONFIG.API_MAX_PAGES}-page cap` };

  for (let page = 0; page < CONFIG.API_MAX_PAGES; page++) {
    let json = null;

    for (let attempt = 1; attempt <= CONFIG.MAX_RETRIES; attempt++) {
      try {
        let path = `/api/v1/friendships/${userId}/${kind}/?count=${CONFIG.API_PAGE_SIZE}`;
        if (maxId) path += `&max_id=${encodeURIComponent(maxId)}`;
        json = await apiGet(path);
        break;
      } catch (err) {
        const throttled = isRateLimit(err);
        if (attempt === CONFIG.MAX_RETRIES) {
          console.warn(`[ig-unfollower] ${kind} page ${page + 1} gave up after ${attempt} attempts:`, err.message);
          break;
        }
        const wait = throttled
          ? CONFIG.RATE_LIMIT_BACKOFF_MS * attempt
          : 2000 + Math.random() * 2000;
        console.warn(`[ig-unfollower] ${kind} page ${page + 1} ${err.message}; waiting ${Math.round(wait / 1000)}s (attempt ${attempt}/${CONFIG.MAX_RETRIES})`);
        if (onProgress) {
          onProgress(kind, accounts.length, expected, throttled
            ? `rate limited — waiting ${Math.round(wait / 1000)}s`
            : `retrying (${err.message})`);
        }
        await sleep(wait);
      }
    }

    if (!json) {
      outcome = { complete: false, reason: `request failed at page ${page + 1}` };
      break;
    }

    const users = json.users || [];
    for (const user of users) {
      const account = normalizeListUser(user);
      if (seenIds.has(account.id)) continue; // pages can overlap on the cursor
      seenIds.add(account.id);
      accounts.push(account);
    }

    if (onProgress) onProgress(kind, accounts.length, expected);

    if (users.length === 0) {
      emptyStreak++;
      if (emptyStreak >= CONFIG.MAX_EMPTY_SCROLLS) {
        outcome = { complete: false, reason: `${emptyStreak} empty pages in a row (usually throttling)` };
        break;
      }
    } else {
      emptyStreak = 0;
    }

    maxId = json.next_max_id;
    if (!maxId) {
      outcome = { complete: true, reason: 'reached end of list' };
      break;
    }

    await sleep(CONFIG.SCROLL_INTERVAL_MS);
  }

  // Instagram's own count is the ground truth. Trust the walk only if it got
  // essentially all of it.
  if (outcome.complete && expected > 0) {
    const ratio = accounts.length / expected;
    if (ratio < CONFIG.COMPLETENESS_TOLERANCE) {
      outcome = {
        complete: false,
        reason: `only ${accounts.length} of ${expected} ${kind} returned (${Math.round(ratio * 100)}%)`,
      };
    }
  }

  console.log(`[ig-unfollower] ${kind}: ${accounts.length} collected, expected ${expected || '?'} — ${outcome.complete ? 'complete' : 'INCOMPLETE: ' + outcome.reason}`);
  return { accounts, ...outcome };
}

/**
 * Scans both lists and returns the merged union plus any trust issues. Followers
 * are scanned first, deliberately: both lists compete for the same rate-limit
 * budget, but truncating followers is the dangerous one — it turns mutuals into
 * unfollow targets. Truncating following only yields fewer candidates.
 */
export async function scanAll(onProgress) {
  const counts = await fetchCounts();
  console.log('[ig-unfollower] App ID:', getAppId(), '· counts:', counts);

  const followersScan = await fetchFriendships('followers', counts.followers, onProgress);
  await sleep(1200);
  const followingScan = await fetchFriendships('following', counts.following, onProgress);

  const issues = [];
  if (!followersScan.complete) {
    issues.push(
      `Followers list incomplete — ${followersScan.reason}. ` +
      'Accounts that do follow you may be shown as non-followers.'
    );
  }
  if (!followingScan.complete) {
    issues.push(`Following list incomplete — ${followingScan.reason}.`);
  }

  return { accounts: mergeFriendships(followersScan.accounts, followingScan.accounts), issues };
}

function deriveDetails(user) {
  // account_type is the reliable signal when present: 1 personal, 2 creator,
  // 3 business. Older payloads only carry is_business, so fall back to it.
  const type = typeof user.account_type === 'number' ? user.account_type : null;
  let isBusiness;
  let isCreator;
  if (type !== null) {
    isBusiness = type === 3;
    isCreator = type === 2;
  } else {
    isBusiness = !!user.is_business;
    isCreator = !!(user.is_professional_account && !user.is_business);
  }
  return {
    media_count: typeof user.media_count === 'number' ? user.media_count : null,
    follower_count: typeof user.follower_count === 'number' ? user.follower_count : null,
    following_count: typeof user.following_count === 'number' ? user.following_count : null,
    is_business: isBusiness,
    is_creator: isCreator,
    category: user.category || user.category_name || null,
  };
}

/**
 * Fetches details for the given accounts, one request each. Only ever called on a
 * narrow subset — running it across several thousand accounts would be throttled
 * long before it finished. `hooks.shouldCancel()` is polled between accounts.
 */
export async function enrichAccounts(accounts, hooks = {}) {
  const pending = accounts.filter((a) => !a.details);
  let done = 0;
  let failed = 0;

  for (const account of pending) {
    if (hooks.shouldCancel && hooks.shouldCancel()) break;

    let ok = false;
    for (let attempt = 1; attempt <= CONFIG.MAX_RETRIES; attempt++) {
      try {
        const json = await apiGet(`/api/v1/users/${account.id}/info/`);
        account.details = deriveDetails(json.user || {});
        ok = true;
        break;
      } catch (err) {
        if (err.status === 404) break; // deleted account — leave details null
        if (!isRateLimit(err) || attempt === CONFIG.MAX_RETRIES) break;
        const wait = CONFIG.RATE_LIMIT_BACKOFF_MS * attempt;
        if (hooks.onStatus) {
          hooks.onStatus(`Loading details… ${done}/${pending.length} — rate limited, waiting ${Math.round(wait / 1000)}s`);
        }
        await sleep(wait);
      }
    }

    if (!ok) failed++;
    done++;
    if (hooks.onProgress) hooks.onProgress(done, pending.length, failed);
    if (done < pending.length) await sleep(CONFIG.ENRICH_DELAY_MS);
  }

  console.log(`[ig-unfollower] details loaded for ${done - failed}/${pending.length} accounts (${failed} unavailable)`);
  return { done, failed };
}

export async function unfollowAccount(account) {
  const res = await fetch(`https://www.instagram.com/api/v1/friendships/destroy/${account.id}/`, {
    headers: Object.assign(
      { 'content-type': 'application/x-www-form-urlencoded' },
      apiHeaders()
    ),
    method: 'POST',
    mode: 'cors',
    credentials: 'include',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}
```

- [ ] **Step 4: Create `src/core/runner.js`**

```js
import { CONFIG } from './config.js';
import { state } from './state.js';
import { sleep, computeBatchPause } from './pacing.js';
import { unfollowAccount } from './api.js';
import { createLogEntry } from './log.js';

/**
 * Walks a pre-computed target list. The targets are frozen at Start so that
 * filter changes, whitelist edits, or the list re-rendering mid-run cannot
 * silently add accounts to a run the user already confirmed.
 */
export async function runUnfollow(targets, hooks = {}) {
  const status = hooks.onStatus || (() => {});
  const progress = hooks.onProgress || (() => {});

  state.isRunning = true;
  state.cancelRequested = false;
  state.startTime = Date.now();
  state.pauseQueue = [];
  state.unfollowProgress = { done: 0, total: targets.length };

  status(`Unfollowing ${targets.length} accounts…`);
  progress(0, targets.length);

  let succeeded = 0;

  for (let i = 0; i < targets.length; i++) {
    if (state.cancelRequested) break;
    while (state.isPaused) {
      status('Paused. Click Resume to continue.');
      await sleep(500);
      if (state.cancelRequested) break;
    }
    if (state.cancelRequested) break;

    const account = targets[i];
    status(`Unfollowing @${account.username} (${i + 1}/${targets.length})…`);

    let entry;
    try {
      await unfollowAccount(account);
      succeeded++;
      entry = createLogEntry({ username: account.username, ok: true, message: 'unfollowed' });
    } catch (err) {
      entry = createLogEntry({ username: account.username, ok: false, message: err.message });
    }

    state.unfollowProgress = { done: i + 1, total: targets.length };
    progress(i + 1, targets.length);
    if (hooks.onResult) hooks.onResult(account, entry);

    if (state.cancelRequested) break;

    if (i < targets.length - 1) {
      // Pace on successful unfollows only — a run that is failing every request
      // should not earn shorter waits by counting the failures.
      if (succeeded > 0 && succeeded % CONFIG.PAUSE_AFTER_EVERY === 0) {
        const elapsedMin = (Date.now() - state.startTime) / 60000;
        const { pauseMs, pauseQueue } = computeBatchPause({
          elapsedMin, pauseQueue: state.pauseQueue, config: CONFIG,
        });
        state.pauseQueue = pauseQueue;
        status(`Pausing ${(pauseMs / 60000).toFixed(1)}m after ${CONFIG.PAUSE_AFTER_EVERY} unfollows…`);
        await sleep(pauseMs);
      } else {
        await sleep(CONFIG.DELAY_BETWEEN_MS);
      }
    }
  }

  const cancelled = state.cancelRequested;
  state.isRunning = false;
  state.isPaused = false;
  if (hooks.onDone) hooks.onDone(cancelled);
}
```

- [ ] **Step 5: Verify the browser layers parse and their imports resolve**

`api.js` and `runner.js` reference browser globals, so they cannot be imported in Node. esbuild resolves and parses without executing, which is the gate here.

Run:
```bash
npx esbuild src/core/runner.js src/core/api.js src/core/dom.js src/core/state.js \
  --bundle --format=iife --target=es2020 --outdir=/tmp/iguf-check --log-level=warning
```
Expected: exit code 0, no warnings. Any unresolved import or syntax error fails here.

- [ ] **Step 6: Commit**

```bash
git add src/core/state.js src/core/dom.js src/core/api.js src/core/runner.js
git commit -m "feat: extract browser state, dom, api and unfollow runner modules"
```

---

### Task 9: UI shell — styles, markup, and the render layer

Builds the new modal: tabs, follower-status filters, summary strip, bulk-selection and whitelist toolbars, paginated grouped rows, the log panel, the progress strip, and the confirmation dialog. Rendering only — no event wiring yet (Task 10).

**Files:**
- Create: `src/core/ui/styles.js`
- Create: `src/core/ui/markup.js`
- Create: `src/core/ui/view.js`

**Interfaces:**
- Consumes: `CONFIG`; `state`; `$`, `escapeHtml`, `setText`, `setHtml`, `setBar`; `filterAccounts`; `isSelectable`, `computeTargets`; `paginate`; `groupAlphabetically`; `computeSummary`; `filterLogEntries`, `formatLogEntry`, `logCounts`.
- Produces:
  - `createStyles() => HTMLStyleElement` (styles.js).
  - `RELATIONSHIPS`, `ATTRS`, `SORT_OPTIONS`, `modalMarkup() => string` (markup.js).
  - From view.js: `refresh()`, `currentPageAccounts() => Account[]`, `filterLabel() => string`, `renderScanWarning()`, `renderControls()`, `updateStatus(text)`, `askConfirm({ title, bodyHtml, confirmLabel, danger }) => Promise<boolean>`, `closeConfirm(result)`, `scanIsTrustworthy() => boolean`.

- [ ] **Step 1: Create `src/core/ui/styles.js`**

Take the CSS **verbatim** from the pre-refactor `instagram-unfollower.js` — the entire template literal assigned to `style.textContent` in `createStyles()`, lines 693–858 of the file as committed in Task 1 Step 1. Recover it with `git show <BASELINE_SHA>:instagram-unfollower.js` if the working copy has already been regenerated. Then append the new rules below inside the same template literal, after the existing `#ig-unfollow-log` rule.

```js
export function createStyles() {
  const style = document.createElement('style');
  style.textContent = `
    /* PASTE VERBATIM: the CSS from the baseline instagram-unfollower.js,
       lines 693–858 (the value assigned to style.textContent). */

    /* --- added by this plan --- */
    #ig-unfollow-modal { width: 640px; }

    #ig-unfollow-tabs { display: flex; gap: 6px; margin-bottom: 10px; }
    #ig-unfollow-tabs button {
      flex: 1; padding: 8px 6px; border: 1px solid #dbdbdb; background: #fff;
      border-radius: 8px; cursor: pointer; font-size: 13px; color: #262626; font-weight: 600;
    }
    .iguf-dark #ig-unfollow-tabs button { background: #1c1c1c; border-color: #444; color: #f5f5f5; }
    #ig-unfollow-tabs button.iguf-on { background: #0095f6; border-color: #0095f6; color: #fff; }

    .iguf-toolbar { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin-bottom: 6px; }
    .iguf-toolbar button {
      padding: 6px 11px; border: 1px solid #dbdbdb; background: #fafafa;
      border-radius: 6px; cursor: pointer; font-size: 12px; color: #262626;
    }
    .iguf-dark .iguf-toolbar button { background: #262626; border-color: #444; color: #f5f5f5; }
    .iguf-toolbar button:disabled { opacity: 0.45; cursor: not-allowed; }
    .iguf-toolbar .iguf-danger-text { color: #ed4956; }

    #ig-unfollow-summary {
      display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0;
      font-size: 12px; color: #8e8e8e;
    }
    .iguf-stat {
      padding: 4px 9px; border: 1px solid #dbdbdb; border-radius: 999px; white-space: nowrap;
    }
    .iguf-dark .iguf-stat { border-color: #444; }
    .iguf-stat b { color: #262626; font-weight: 600; }
    .iguf-dark .iguf-stat b { color: #f5f5f5; }

    .iguf-group-header {
      position: sticky; top: 0; z-index: 1;
      padding: 4px 12px; font-size: 11px; font-weight: 700; letter-spacing: 0.06em;
      background: #fafafa; color: #8e8e8e; border-bottom: 1px solid #efefef;
    }
    .iguf-dark .iguf-group-header { background: #262626; color: #b3b3b3; border-color: #333; }

    .iguf-account a.iguf-username { text-decoration: none; color: inherit; }
    .iguf-account a.iguf-username:hover { text-decoration: underline; }
    .iguf-account.iguf-locked { opacity: 0.7; }
    .iguf-badge-verified { background: #e7f0fd; color: #1864ab; }
    .iguf-dark .iguf-badge-verified { background: #16304d; color: #6ab0f3; }
    .iguf-badge-private { background: #f3ecfa; color: #6b3fa0; }
    .iguf-dark .iguf-badge-private { background: #2d2140; color: #b98ce8; }
    .iguf-badge-locked { background: #fff3cd; color: #8a6d3b; }
    .iguf-dark .iguf-badge-locked { background: #3a3320; color: #f0c36d; }

    #ig-unfollow-pager {
      display: flex; align-items: center; gap: 6px; margin: 8px 0;
      font-size: 12px; color: #8e8e8e;
    }
    #ig-unfollow-pager button {
      padding: 4px 9px; border: 1px solid #dbdbdb; background: #fafafa;
      border-radius: 6px; cursor: pointer; font-size: 12px; color: #262626;
    }
    .iguf-dark #ig-unfollow-pager button { background: #262626; border-color: #444; color: #f5f5f5; }
    #ig-unfollow-pager button:disabled { opacity: 0.4; cursor: not-allowed; }

    #ig-unfollow-log-controls { display: flex; gap: 6px; align-items: center; margin-bottom: 6px; }
    #ig-unfollow-log-controls button {
      padding: 4px 9px; border: 1px solid #dbdbdb; background: #fafafa;
      border-radius: 6px; cursor: pointer; font-size: 12px; color: #262626;
    }
    .iguf-dark #ig-unfollow-log-controls button { background: #262626; border-color: #444; color: #f5f5f5; }
    #ig-unfollow-log-controls button.iguf-on { background: #0095f6; border-color: #0095f6; color: #fff; }
    #ig-unfollow-log-search {
      flex: 1; padding: 5px 9px; border: 1px solid #dbdbdb; border-radius: 6px;
      font-size: 12px; background: #fff; color: #262626; box-sizing: border-box;
    }
    .iguf-dark #ig-unfollow-log-search { background: #262626; border-color: #444; color: #f5f5f5; }

    #ig-unfollow-log {
      max-height: 120px; overflow-y: auto; font-size: 12px; color: inherit;
      border: 1px solid #dbdbdb; border-radius: 8px; padding: 6px 8px;
    }
    .iguf-dark #ig-unfollow-log { border-color: #444; }
    .iguf-log-row { padding: 2px 0; white-space: pre-wrap; word-break: break-word; }
    .iguf-log-ok { color: #2e7d32; }
    .iguf-log-fail { color: #ed4956; }
    .iguf-dark .iguf-log-ok { color: #7bc47f; }

    #ig-unfollow-stats {
      display: flex; flex-wrap: wrap; gap: 10px;
      font-size: 12px; color: #8e8e8e; min-height: 16px;
    }
    #ig-unfollow-stats b { color: #262626; font-weight: 600; }
    .iguf-dark #ig-unfollow-stats b { color: #f5f5f5; }

    #ig-unfollow-confirm {
      position: absolute; inset: 0; background: rgba(0,0,0,0.55);
      display: flex; align-items: center; justify-content: center; padding: 20px; z-index: 5;
    }
    #ig-unfollow-confirm-box {
      background: #fff; color: #262626; border-radius: 12px; padding: 18px 20px;
      max-width: 420px; width: 100%; max-height: 80%; overflow-y: auto;
      box-shadow: 0 8px 30px rgba(0,0,0,0.3);
    }
    .iguf-dark #ig-unfollow-confirm-box { background: #262626; color: #f5f5f5; }
    #ig-unfollow-confirm-title { margin: 0 0 8px; font-size: 15px; font-weight: 700; }
    #ig-unfollow-confirm-body { font-size: 13px; line-height: 1.5; }
    #ig-unfollow-confirm-body ul { margin: 8px 0 0; padding-left: 18px; }
    #ig-unfollow-confirm-actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 14px; }
    #ig-unfollow-confirm-actions button {
      padding: 8px 15px; border: none; border-radius: 8px; cursor: pointer;
      font-weight: 600; font-size: 13px;
    }
  `;
  return style;
}
```

The confirm overlay is positioned against the modal, so add `position: relative;` to the existing `#ig-unfollow-modal` rule when pasting it, or append `#ig-unfollow-modal { position: relative; }` alongside the width override above.

- [ ] **Step 2: Create `src/core/ui/markup.js`**

```js
export const RELATIONSHIPS = [
  { key: 'all', label: 'All' },
  { key: 'followers', label: 'Followers' },
  { key: 'nonfollowers', label: 'Non-followers' },
  { key: 'mutual', label: 'Mutual' },
  { key: 'fans', label: "Follow me — I don't" },
];

export const ATTRS = [
  { key: 'verified', label: 'Verified' },
  { key: 'private', label: 'Private' },
  { key: 'nophoto', label: 'No profile picture' },
  { key: 'business', label: 'Business', enriched: true },
  { key: 'creator', label: 'Creator', enriched: true },
  { key: 'noposts', label: 'No posts', enriched: true },
];

export const SORT_OPTIONS = [
  { key: 'username_asc', label: 'Username A→Z' },
  { key: 'username_desc', label: 'Username Z→A' },
  { key: 'followed_recent', label: 'I followed — newest first' },
  { key: 'followed_oldest', label: 'I followed — oldest first' },
  { key: 'follower_recent', label: 'They followed me — newest first' },
  { key: 'follower_oldest', label: 'They followed me — oldest first' },
  { key: 'followers_desc', label: 'Follower count — high to low *' },
  { key: 'followers_asc', label: 'Follower count — low to high *' },
  { key: 'posts_desc', label: 'Post count — high to low *' },
  { key: 'posts_asc', label: 'Post count — low to high *' },
];

export function modalMarkup() {
  const relButtons = RELATIONSHIPS.map(
    (r) => `<button data-rel="${r.key}" class="${r.key === 'all' ? 'iguf-on' : ''}">${r.label}</button>`
  ).join('');

  const attrChips = ATTRS.map(
    (a) => `<button class="iguf-chip" data-attr="${a.key}">${a.label}</button>`
  ).join('');

  const sortOptions = SORT_OPTIONS.map(
    (s) => `<option value="${s.key}">${s.label}</option>`
  ).join('');

  return `
    <div id="ig-unfollow-modal">
      <div id="ig-unfollow-header">
        <h2>Instagram Bulk Unfollower</h2>
        <button id="ig-unfollow-close" title="Close">×</button>
      </div>
      <div id="ig-unfollow-body">
        <div style="font-size:12px;color:#ed4956;margin-bottom:10px;">
          ⚠️ Instagram may limit or flag automated actions. Use at your own risk.
        </div>
        <div id="ig-unfollow-warning" style="display:none;"></div>

        <div id="ig-unfollow-tabs">
          <button data-tab="active" class="iguf-on">Non-whitelisted (<span id="ig-unfollow-count-active">0</span>)</button>
          <button data-tab="whitelisted">Whitelisted (<span id="ig-unfollow-count-listed">0</span>)</button>
        </div>

        <input id="ig-unfollow-search" type="text" placeholder="Search username or name…" />

        <div class="iguf-label">Follower status</div>
        <div id="ig-unfollow-rel">${relButtons}</div>

        <div class="iguf-label">Filters — click to cycle: any → only → exclude</div>
        <div id="ig-unfollow-attrs">${attrChips}</div>

        <div class="iguf-label">Sort <span style="text-transform:none;letter-spacing:0">(* needs loaded details)</span></div>
        <select id="ig-unfollow-sort">${sortOptions}</select>

        <div id="ig-unfollow-enrich-bar">
          <span id="ig-unfollow-enrich-text"></span>
          <button id="ig-unfollow-enrich">Load details</button>
        </div>

        <div id="ig-unfollow-summary"></div>

        <div class="iguf-label">Select (checked = will be unfollowed)</div>
        <div class="iguf-toolbar" id="ig-unfollow-select-actions">
          <button id="ig-unfollow-select-filtered">All filtered</button>
          <button id="ig-unfollow-select-page">This page</button>
          <button id="ig-unfollow-select-verified">Verified</button>
          <button id="ig-unfollow-select-private">Private</button>
          <button id="ig-unfollow-select-nophoto">No picture</button>
          <button id="ig-unfollow-select-clear">Clear selection</button>
        </div>

        <div class="iguf-label">Whitelist (protected — never unfollowed)</div>
        <div class="iguf-toolbar" id="ig-unfollow-wl-actions">
          <button id="ig-unfollow-wl-add">Whitelist selected</button>
          <button id="ig-unfollow-wl-remove">Remove from whitelist</button>
          <button id="ig-unfollow-wl-export">Export</button>
          <button id="ig-unfollow-wl-import">Import…</button>
          <button id="ig-unfollow-wl-clear" class="iguf-danger-text">Clear</button>
          <input id="ig-unfollow-wl-file" type="file" accept="application/json,.json" style="display:none;" />
        </div>

        <div class="iguf-label">Export displayed results</div>
        <div class="iguf-toolbar" id="ig-unfollow-export-actions">
          <button id="ig-unfollow-copy">Copy</button>
          <button id="ig-unfollow-export-json">JSON</button>
          <button id="ig-unfollow-export-csv">CSV</button>
          <span id="ig-unfollow-scope"></span>
        </div>

        <div id="ig-unfollow-list"><div class="iguf-empty">Click Scan to begin.</div></div>
        <div id="ig-unfollow-pager"></div>

        <div class="iguf-label">Unfollow log</div>
        <div id="ig-unfollow-log-controls">
          <button data-logfilter="all" class="iguf-on">All</button>
          <button data-logfilter="ok">Succeeded</button>
          <button data-logfilter="failed">Failed</button>
          <input id="ig-unfollow-log-search" type="text" placeholder="Search log…" />
        </div>
        <div id="ig-unfollow-log"><div class="iguf-empty">No unfollow attempts yet.</div></div>
      </div>
      <div id="ig-unfollow-footer">
        <div id="ig-unfollow-stats"></div>
        <div id="ig-unfollow-status">Ready.</div>
        <div id="ig-unfollow-progress-bg"><div id="ig-unfollow-progress-fill"></div></div>
        <div id="ig-unfollow-controls">
          <button id="ig-unfollow-scan" class="iguf-btn-secondary">Scan</button>
          <button id="ig-unfollow-start" class="iguf-btn-primary" disabled>Start unfollow</button>
          <button id="ig-unfollow-pause" class="iguf-btn-secondary" disabled>Pause</button>
          <button id="ig-unfollow-cancel" class="iguf-btn-danger" disabled>Cancel</button>
        </div>
      </div>
      <div id="ig-unfollow-confirm" style="display:none;">
        <div id="ig-unfollow-confirm-box">
          <h3 id="ig-unfollow-confirm-title"></h3>
          <div id="ig-unfollow-confirm-body"></div>
          <div id="ig-unfollow-confirm-actions">
            <button id="ig-unfollow-confirm-cancel" class="iguf-btn-secondary">Cancel</button>
            <button id="ig-unfollow-confirm-ok" class="iguf-btn-primary">Confirm</button>
          </div>
        </div>
      </div>
    </div>
  `;
}
```

- [ ] **Step 3: Create `src/core/ui/view.js`**

```js
import { CONFIG } from '../config.js';
import { state } from '../state.js';
import { $, escapeHtml, setText, setHtml, setBar } from '../dom.js';
import { filterAccounts } from '../accounts.js';
import { isSelectable, computeTargets } from '../selection.js';
import { paginate } from '../pagination.js';
import { groupAlphabetically } from '../grouping.js';
import { computeSummary } from '../summary.js';
import { filterLogEntries, formatLogEntry, logCounts } from '../log.js';
import { RELATIONSHIPS, ATTRS } from './markup.js';

const BLANK_AVATAR =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

export function updateStatus(text) {
  setText('#ig-unfollow-status', text);
}

export function filterLabel() {
  const rel = RELATIONSHIPS.find((r) => r.key === state.relationship);
  const attrs = ATTRS
    .filter((a) => state.attr[a.key] !== 'any')
    .map((a) => `${state.attr[a.key] === 'only' ? '' : 'no '}${a.label.toLowerCase()}`);
  const parts = [state.tab === 'whitelisted' ? 'whitelisted' : 'non-whitelisted', rel ? rel.label : 'All'];
  if (attrs.length) parts.push(attrs.join(' + '));
  if (state.search.trim()) parts.push(`search "${state.search.trim()}"`);
  return parts.join(' · ');
}

function pageInfo() {
  return paginate(state.filtered, { page: state.page, pageSize: CONFIG.PAGE_SIZE });
}

export function currentPageAccounts() {
  return pageInfo().items;
}

export function scanIsTrustworthy() {
  return state.scanIssues.length === 0 || state.overrideIncompleteScan;
}

/**
 * The single entry point for "state changed, redraw". Everything reads from
 * state; nothing here mutates it except the clamped page number, which paginate()
 * owns — a filter change that shortens the list must not strand the user on a
 * page that no longer exists.
 */
export function refresh() {
  const { items, hiddenUnknown } = filterAccounts(state.accounts, {
    tab: state.tab,
    relationship: state.relationship,
    search: state.search,
    attr: state.attr,
    sort: state.sort,
    whitelist: state.whitelist,
  });
  state.filtered = items;
  state.hiddenUnknown = hiddenUnknown;
  state.page = paginate(items, { page: state.page, pageSize: CONFIG.PAGE_SIZE }).page;

  renderTabs();
  renderFilters();
  renderSummary();
  renderList();
  renderPager();
  renderEnrichBar();
  renderLog();
  renderStats();
  renderControls();
}

function renderTabs() {
  let listed = 0;
  for (const account of state.accounts) if (state.whitelist.has(account.key)) listed++;
  setText('#ig-unfollow-count-active', String(state.accounts.length - listed));
  setText('#ig-unfollow-count-listed', String(listed));
  for (const btn of document.querySelectorAll('#ig-unfollow-tabs button')) {
    btn.classList.toggle('iguf-on', btn.dataset.tab === state.tab);
  }
}

function renderFilters() {
  for (const btn of document.querySelectorAll('#ig-unfollow-rel button')) {
    btn.classList.toggle('iguf-on', btn.dataset.rel === state.relationship);
  }

  for (const chip of document.querySelectorAll('.iguf-chip')) {
    const key = chip.dataset.attr;
    const mode = state.attr[key];
    const meta = ATTRS.find((a) => a.key === key);
    chip.classList.toggle('iguf-chip-only', mode === 'only');
    chip.classList.toggle('iguf-chip-exclude', mode === 'exclude');
    chip.classList.toggle('iguf-chip-locked', !!meta.enriched && mode === 'any');
    chip.textContent =
      mode === 'only' ? `Only ${meta.label.toLowerCase()}`
      : mode === 'exclude' ? `No ${meta.label.toLowerCase()}`
      : meta.label + (meta.enriched ? ' *' : '');
  }

  const sort = $('#ig-unfollow-sort');
  if (sort) sort.value = state.sort;
  const search = $('#ig-unfollow-search');
  if (search && search.value !== state.search) search.value = state.search;
}

function stat(label, value) {
  return `<span class="iguf-stat">${label} <b>${value.toLocaleString()}</b></span>`;
}

function renderSummary() {
  const s = computeSummary({
    accounts: state.accounts,
    filtered: state.filtered,
    whitelist: state.whitelist,
  });
  setHtml('#ig-unfollow-summary',
    stat('Scanned', s.scanned) +
    stat('Displayed', s.displayed) +
    stat('Non-followers', s.nonFollowers) +
    stat('Verified', s.verified) +
    stat('Private', s.private) +
    stat('Whitelisted', s.whitelisted));

  setText('#ig-unfollow-scope', `acts on ${state.filtered.length.toLocaleString()} displayed`);
}

function formatCount(n) {
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
  return String(n);
}

function relationshipBadge(account) {
  if (account.followsYou && account.youFollow) {
    return '<span class="iguf-badge iguf-badge-mutual">mutual</span>';
  }
  if (account.followsYou) {
    return '<span class="iguf-badge iguf-badge-fan">follows you — you don\'t</span>';
  }
  return '<span class="iguf-badge">doesn\'t follow you</span>';
}

function detailBadges(account) {
  const tags = [];
  if (account.is_verified) tags.push({ text: '✓ verified', cls: 'iguf-badge-verified' });
  if (account.is_private) tags.push({ text: 'private', cls: 'iguf-badge-private' });
  if (!account.has_photo) tags.push({ text: 'no picture', cls: '' });
  if (state.whitelist.has(account.key)) tags.push({ text: '🔒 whitelisted', cls: 'iguf-badge-locked' });
  if (account.details) {
    if (account.details.is_business) tags.push({ text: 'business', cls: '' });
    if (account.details.is_creator) tags.push({ text: 'creator', cls: '' });
    if (account.details.media_count === 0) tags.push({ text: 'no posts', cls: '' });
    else if (typeof account.details.media_count === 'number') {
      tags.push({ text: `${account.details.media_count} posts`, cls: '' });
    }
    if (typeof account.details.follower_count === 'number') {
      tags.push({ text: `${formatCount(account.details.follower_count)} followers`, cls: '' });
    }
  }
  return tags
    .map((t) => `<span class="iguf-badge ${t.cls}">${escapeHtml(t.text)}</span>`)
    .join('');
}

function rowHtml(account) {
  const selectable = isSelectable(account, state.whitelist);
  const checked = state.selection.has(account.key) ? 'checked' : '';
  const title = selectable
    ? 'Checked = will be unfollowed'
    : state.whitelist.has(account.key)
      ? 'Whitelisted — protected from unfollowing'
      : "You don't follow this account";
  const profile = `https://www.instagram.com/${encodeURIComponent(account.username)}/`;

  return `
    <div class="iguf-account${selectable ? '' : ' iguf-locked'}" data-key="${escapeHtml(account.key)}">
      <img src="${escapeHtml(account.avatar) || BLANK_AVATAR}" alt="" loading="lazy" />
      <div class="iguf-info">
        <a class="iguf-username" href="${escapeHtml(profile)}" target="_blank" rel="noopener noreferrer">${escapeHtml(account.username)}</a>
        <span class="iguf-name">${escapeHtml(account.full_name)}</span>
        <span class="iguf-tags">${relationshipBadge(account)}${detailBadges(account)}</span>
      </div>
      <input type="checkbox" ${checked} ${selectable ? '' : 'disabled'} title="${escapeHtml(title)}" />
    </div>`;
}

// One HTML string with delegated events — per-row appendChild and per-row
// listeners are far too slow at several thousand accounts.
function renderList() {
  const list = $('#ig-unfollow-list');
  if (!list) return;

  if (state.accounts.length === 0) {
    list.innerHTML = '<div class="iguf-empty">Click Scan to begin.</div>';
    return;
  }

  const page = pageInfo();
  if (page.items.length === 0) {
    list.innerHTML = `<div class="iguf-empty">No accounts match these filters.${
      state.hiddenUnknown ? ` ${state.hiddenUnknown} hidden until details are loaded.` : ''
    }</div>`;
    return;
  }

  // Alphabetical headers only mean something when adjacent rows are alphabetical.
  const grouped = groupAlphabetically(page.items, {
    enabled: state.sort === 'username_asc' || state.sort === 'username_desc',
  });

  list.innerHTML = grouped.map((group) => {
    const header = group.letter
      ? `<div class="iguf-group-header">${escapeHtml(group.letter)}</div>`
      : '';
    return header + group.accounts.map(rowHtml).join('');
  }).join('');
}

function renderPager() {
  const el = $('#ig-unfollow-pager');
  if (!el) return;

  const page = pageInfo();
  if (state.filtered.length === 0) {
    el.innerHTML = '';
    return;
  }

  const first = page.start + 1;
  el.innerHTML = `
    <button data-page="prev" ${page.page === 0 ? 'disabled' : ''}>‹ Prev</button>
    <button data-page="next" ${page.page >= page.pageCount - 1 ? 'disabled' : ''}>Next ›</button>
    <span>Page ${page.page + 1} of ${page.pageCount} — showing ${first.toLocaleString()}–${page.end.toLocaleString()} of ${state.filtered.length.toLocaleString()}</span>
  `;
}

function renderEnrichBar() {
  const bar = $('#ig-unfollow-enrich-bar');
  if (!bar) return;

  const enrichedAttrs = ATTRS.filter((a) => a.enriched).map((a) => a.key);
  const enrichedSorts = ['followers_desc', 'followers_asc', 'posts_desc', 'posts_asc'];
  const relevant =
    enrichedSorts.includes(state.sort) || enrichedAttrs.some((key) => state.attr[key] !== 'any');
  const missing = state.filtered.filter((a) => !a.details).length;

  if (state.accounts.length && (relevant || state.hiddenUnknown)) {
    bar.style.display = 'flex';
    const scope = state.hiddenUnknown
      ? `${state.hiddenUnknown} account${state.hiddenUnknown === 1 ? '' : 's'} hidden — details not loaded.`
      : `${missing} displayed account${missing === 1 ? '' : 's'} missing details.`;
    setText('#ig-unfollow-enrich-text', `${scope} One request each, so load a narrow list.`);
    const btn = $('#ig-unfollow-enrich');
    btn.disabled = state.isEnriching;
    btn.textContent = state.isEnriching ? 'Loading…' : 'Load details';
  } else {
    bar.style.display = 'none';
  }
}

function renderLog() {
  const el = $('#ig-unfollow-log');
  if (!el) return;

  for (const btn of document.querySelectorAll('#ig-unfollow-log-controls button')) {
    btn.classList.toggle('iguf-on', btn.dataset.logfilter === state.logFilter);
  }

  const counts = logCounts(state.logEntries);
  if (counts.total === 0) {
    el.innerHTML = '<div class="iguf-empty">No unfollow attempts yet.</div>';
    return;
  }

  const rows = filterLogEntries(state.logEntries, {
    status: state.logFilter,
    search: state.logSearch,
  });

  if (rows.length === 0) {
    el.innerHTML = `<div class="iguf-empty">No log entries match (${counts.ok} succeeded, ${counts.failed} failed).</div>`;
    return;
  }

  // Newest first — during a long run the interesting line is the last one.
  el.innerHTML = rows
    .slice()
    .reverse()
    .map((entry) => `<div class="iguf-log-row ${entry.ok ? 'iguf-log-ok' : 'iguf-log-fail'}">${escapeHtml(formatLogEntry(entry))}</div>`)
    .join('');
}

function renderStats() {
  const scan = state.scanProgress;
  const run = state.unfollowProgress;
  const page = pageInfo();
  const selected = computeTargets(state.accounts, state.selection, state.whitelist).length;

  setHtml('#ig-unfollow-stats',
    `<span>Scan <b>${scan.done.toLocaleString()}${scan.total ? `/${scan.total.toLocaleString()}` : ''}</b></span>` +
    `<span>Unfollow <b>${run.done.toLocaleString()}${run.total ? `/${run.total.toLocaleString()}` : ''}</b></span>` +
    `<span>Page <b>${state.filtered.length ? page.page + 1 : 0}/${state.filtered.length ? page.pageCount : 0}</b></span>` +
    `<span>Selected <b>${selected.toLocaleString()}</b></span>`);

  const bg = $('#ig-unfollow-progress-bg');
  if (bg) {
    const active = state.isScanning || state.isRunning || state.isEnriching;
    bg.style.display = active || run.total ? 'block' : 'none';
  }
  if (state.isScanning) setBar('#ig-unfollow-progress-fill', scan.done, scan.total);
  else setBar('#ig-unfollow-progress-fill', run.done, run.total);
}

export function renderControls() {
  const start = $('#ig-unfollow-start');
  if (!start) return;

  const busy = state.isRunning || state.isEnriching || state.isScanning;
  const targets = computeTargets(state.accounts, state.selection, state.whitelist).length;

  start.disabled = busy || targets === 0 || !scanIsTrustworthy();
  start.textContent = targets ? `Start unfollow (${targets.toLocaleString()})` : 'Start unfollow';
  $('#ig-unfollow-pause').disabled = !state.isRunning;
  $('#ig-unfollow-cancel').disabled = !state.isRunning && !state.isEnriching;
  $('#ig-unfollow-scan').disabled = busy;
  $('#ig-unfollow-pause').textContent = state.isPaused ? 'Resume' : 'Pause';

  for (const btn of document.querySelectorAll('#ig-unfollow-select-actions button, #ig-unfollow-wl-actions button')) {
    btn.disabled = busy || state.accounts.length === 0;
  }
  // Import and Clear operate on the stored whitelist, which is meaningful even
  // before a scan.
  const importBtn = $('#ig-unfollow-wl-import');
  const clearBtn = $('#ig-unfollow-wl-clear');
  const exportBtn = $('#ig-unfollow-wl-export');
  if (importBtn) importBtn.disabled = busy;
  if (clearBtn) clearBtn.disabled = busy || state.whitelist.size === 0;
  if (exportBtn) exportBtn.disabled = busy || state.whitelist.size === 0;
}

export function renderScanWarning() {
  const el = $('#ig-unfollow-warning');
  if (!el) return;

  if (!state.scanIssues.length) {
    el.style.display = 'none';
    el.innerHTML = '';
    state.overrideIncompleteScan = false;
    return;
  }

  el.style.display = 'block';
  el.innerHTML = `
    <strong>Scan incomplete — unfollowing is blocked.</strong>
    <div style="margin:6px 0;">${state.scanIssues.map(escapeHtml).join('<br>')}</div>
    <div>Wait a few minutes for Instagram's rate limit to clear, then scan again.</div>
    <label style="display:flex;gap:6px;align-items:center;margin-top:8px;font-weight:600;">
      <input type="checkbox" id="ig-unfollow-override" />
      Unfollow anyway (I accept the list may be wrong)
    </label>
  `;

  $('#ig-unfollow-override').addEventListener('change', (e) => {
    state.overrideIncompleteScan = e.target.checked;
    renderControls();
  });
}

// The in-modal replacement for window.confirm(): non-blocking, styled, and
// awaitable. `bodyHtml` is inserted as markup, so callers must escape any
// user-controlled text before passing it in.
let confirmResolver = null;

export function askConfirm({ title, bodyHtml = '', confirmLabel = 'Confirm', danger = false }) {
  const box = $('#ig-unfollow-confirm');
  if (!box) return Promise.resolve(false);

  setText('#ig-unfollow-confirm-title', title);
  setHtml('#ig-unfollow-confirm-body', bodyHtml);
  const ok = $('#ig-unfollow-confirm-ok');
  ok.textContent = confirmLabel;
  ok.className = danger ? 'iguf-btn-danger' : 'iguf-btn-primary';
  box.style.display = 'flex';

  return new Promise((resolve) => {
    // A second prompt while one is open resolves the first as declined rather
    // than orphaning its promise.
    if (confirmResolver) confirmResolver(false);
    confirmResolver = resolve;
  });
}

export function closeConfirm(result) {
  const box = $('#ig-unfollow-confirm');
  if (box) box.style.display = 'none';
  const resolve = confirmResolver;
  confirmResolver = null;
  if (resolve) resolve(result);
}
```

- [ ] **Step 4: Verify the render layer parses and its imports resolve**

Run:
```bash
npx esbuild src/core/ui/view.js --bundle --format=iife --target=es2020 \
  --outfile=/dev/null --log-level=warning
```
Expected: exit code 0, no output.

- [ ] **Step 5: Commit**

```bash
git add src/core/ui/styles.js src/core/ui/markup.js src/core/ui/view.js
git commit -m "feat: add tabbed, paginated UI shell with summary, log and confirm dialog"
```

---

### Task 10: Event wiring and launch

Connects every control: tabs, filters with selection protection, pagination, bulk selection, whitelist add/remove/export/import/clear, result exports, log filtering, scan, enrich, and the confirmed unfollow run.

**Files:**
- Create: `src/core/ui/events.js`
- Create: `src/core/ui/index.js`
- Create: `src/console/entry.js`

**Interfaces:**
- Consumes: everything from Tasks 1–9.
- Produces:
  - `bindEvents()` (events.js).
  - `launch()` (index.js) — `destroy(); build DOM; load whitelist; bindEvents(); refresh()`.
  - `destroy()` (index.js) — removes the overlay if present.
  - `src/console/entry.js` — calls `launch()`.

- [ ] **Step 1: Create `src/core/ui/events.js`**

```js
import { CONFIG } from '../config.js';
import { state } from '../state.js';
import { $, escapeHtml, downloadFile, copyToClipboard } from '../dom.js';
import { filterAccounts } from '../accounts.js';
import { scanAll, enrichAccounts, getViewerUserId } from '../api.js';
import { runUnfollow } from '../runner.js';
import {
  PREDICATES, addToSelection, removeFromSelection, toggleSelection,
  pruneSelection, computeTargets, countHiddenSelected,
} from '../selection.js';
import {
  loadWhitelist, saveWhitelist, clearStoredWhitelist,
  serializeWhitelist, parseWhitelistFile, mergeWhitelist, replaceWhitelist,
} from '../whitelist.js';
import { accountsToText, accountsToCsv, accountsToJson } from '../exports.js';
import {
  refresh, renderControls, renderScanWarning, updateStatus,
  currentPageAccounts, filterLabel, askConfirm, closeConfirm, scanIsTrustworthy,
} from './view.js';

function storage() {
  try {
    return window.localStorage;
  } catch (e) {
    return null; // blocked in some privacy modes — the app still runs, unpersisted
  }
}

export function persistWhitelist() {
  const ok = saveWhitelist(state.viewerId, state.whitelist, storage());
  state.whitelistPersisted = ok;
  if (!ok) updateStatus('Whitelist could not be saved — browser storage is unavailable.');
  return ok;
}

function timestamp() {
  return new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
}

function previewList(accounts) {
  const shown = accounts.slice(0, CONFIG.CONFIRM_PREVIEW_COUNT);
  const rest = accounts.length - shown.length;
  return `<ul>${shown.map((a) => `<li>@${escapeHtml(a.username)}</li>`).join('')}</ul>` +
    (rest > 0 ? `<div style="margin-top:6px;">…and ${rest.toLocaleString()} more.</div>` : '');
}

/**
 * Every filter/tab/search change goes through here. Selection is deliberately
 * kept across filter changes — a user narrows the list precisely to build a
 * selection — but selected accounts that scroll out of view are easy to forget,
 * so the user is offered a clear once the change has been applied and they can
 * see the new list.
 */
async function applyViewChange(mutate) {
  mutate();
  state.page = 0;
  refresh();

  if (state.selection.size === 0) return;
  const hidden = countHiddenSelected(state.selection, state.filtered);
  if (hidden === 0) return;

  const confirmed = await askConfirm({
    title: 'Selected accounts are now hidden',
    bodyHtml:
      `<div>${hidden.toLocaleString()} selected account${hidden === 1 ? ' is' : 's are'} not shown by the current filters. ` +
      'They are still queued for unfollow.</div>' +
      '<div style="margin-top:8px;">Clear the whole selection?</div>',
    confirmLabel: 'Clear selection',
    danger: true,
  });
  if (confirmed) {
    state.selection = new Set();
    refresh();
  }
}

function selectScope(predicate) {
  state.selection = addToSelection(state.selection, state.filtered, state.whitelist, predicate);
  refresh();
}

async function startUnfollow() {
  if (state.isRunning) return;
  if (!scanIsTrustworthy()) return;

  const targets = computeTargets(state.accounts, state.selection, state.whitelist);
  if (targets.length === 0) return;

  const minutes = Math.round(
    (targets.length * CONFIG.DELAY_BETWEEN_MS +
      Math.floor(targets.length / CONFIG.PAUSE_AFTER_EVERY) * CONFIG.INITIAL_PAUSE_DURATION_MS) / 60000
  );

  const confirmed = await askConfirm({
    title: `Unfollow ${targets.length.toLocaleString()} account${targets.length === 1 ? '' : 's'}?`,
    bodyHtml:
      '<div>This cannot be undone from here. Whitelisted accounts are excluded.</div>' +
      `<div style="margin-top:6px;">At the configured pacing this takes at least ~${minutes} minute${minutes === 1 ? '' : 's'}. You can pause or cancel at any time.</div>` +
      previewList(targets),
    confirmLabel: `Unfollow ${targets.length.toLocaleString()}`,
    danger: true,
  });
  if (!confirmed) {
    updateStatus('Unfollow cancelled before it started.');
    return;
  }

  state.logEntries = [];
  renderControls();

  await runUnfollow(targets, {
    onStatus: updateStatus,
    onProgress: () => refresh(),
    onResult: (account, entry) => {
      state.logEntries.push(entry);
      if (entry.ok) {
        // Reflect reality immediately: the account is no longer followed, so it
        // drops out of the unfollow-eligible pool and its badges update.
        account.youFollow = false;
        state.selection.delete(account.key);
      }
      refresh();
    },
    onDone: (cancelled) => {
      updateStatus(cancelled ? 'Cancelled.' : 'Done.');
      refresh();
    },
  });
}

async function runScan() {
  state.isScanning = true;
  state.scanProgress = { done: 0, total: 0 };
  renderControls();

  try {
    updateStatus('Loading your profile…');
    state.viewerId = getViewerUserId();
    state.whitelist = loadWhitelist(state.viewerId, storage());

    const { accounts, issues } = await scanAll((label, loaded, total, note) => {
      state.scanProgress = { done: loaded, total: total || 0 };
      updateStatus(note
        ? `Scanning ${label}… ${loaded}/${total || '?'} — ${note}`
        : `Scanning ${label}… ${loaded}/${total || '?'}`);
      refresh();
    });

    state.accounts = accounts;
    state.scanIssues = issues;
    state.overrideIncompleteScan = false;
    // A previous run's selection cannot be trusted against a fresh account list.
    state.selection = new Set();
    renderScanWarning();
    updateStatus(`Scan complete — ${accounts.length.toLocaleString()} accounts.`);
  } catch (err) {
    updateStatus(`Error: ${err.message}`);
    console.error('[ig-unfollower]', err);
  } finally {
    state.isScanning = false;
    refresh();
  }
}

async function loadDetails() {
  if (state.isEnriching) return;
  // Accounts hidden by an unknown attribute are not in state.filtered, so enrich
  // the tab+relationship+search matches and let the attribute filters
  // re-evaluate once the data arrives.
  const scope = filterAccounts(state.accounts, {
    tab: state.tab,
    relationship: state.relationship,
    search: state.search,
    attr: {},
    sort: state.sort,
    whitelist: state.whitelist,
  }).items;

  state.isEnriching = true;
  state.enrichCancel = false;
  refresh();

  await enrichAccounts(scope, {
    shouldCancel: () => state.enrichCancel,
    onStatus: updateStatus,
    onProgress: (done, total, failed) => {
      updateStatus(`Loading details… ${done}/${total}${failed ? ` (${failed} unavailable)` : ''}`);
    },
  });

  state.isEnriching = false;
  updateStatus(state.enrichCancel ? 'Detail loading cancelled.' : 'Details loaded.');
  refresh();
}

async function importWhitelistFile(file) {
  const text = await file.text();
  const { usernames, error } = parseWhitelistFile(text);
  if (error) {
    updateStatus(`Import failed: ${error}`);
    return;
  }

  const merged = await askConfirm({
    title: `Import ${usernames.length.toLocaleString()} whitelisted account${usernames.length === 1 ? '' : 's'}`,
    bodyHtml:
      `<div>Your whitelist currently has ${state.whitelist.size.toLocaleString()} account${state.whitelist.size === 1 ? '' : 's'}.</div>` +
      '<div style="margin-top:8px;"><b>Merge</b> keeps both lists. <b>Replace</b> discards your current whitelist.</div>',
    confirmLabel: 'Merge',
  });

  if (merged) {
    state.whitelist = mergeWhitelist(state.whitelist, usernames);
  } else {
    const replaced = await askConfirm({
      title: 'Replace the whitelist?',
      bodyHtml: `<div>Your current ${state.whitelist.size.toLocaleString()} whitelisted account${state.whitelist.size === 1 ? '' : 's'} will be discarded and replaced with the ${usernames.length.toLocaleString()} from the file.</div>`,
      confirmLabel: 'Replace',
      danger: true,
    });
    if (!replaced) {
      updateStatus('Import cancelled.');
      return;
    }
    state.whitelist = replaceWhitelist(usernames);
  }

  state.selection = pruneSelection(state.selection, state.accounts, state.whitelist);
  persistWhitelist();
  updateStatus(`Whitelist now has ${state.whitelist.size.toLocaleString()} accounts.`);
  refresh();
}

export function bindEvents(destroy) {
  $('#ig-unfollow-close').addEventListener('click', destroy);
  $('#ig-unfollow-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'ig-unfollow-overlay') destroy();
  });

  // --- Confirm dialog ---
  $('#ig-unfollow-confirm-ok').addEventListener('click', () => closeConfirm(true));
  $('#ig-unfollow-confirm-cancel').addEventListener('click', () => closeConfirm(false));

  // --- Tabs, filters, search, sort ---
  $('#ig-unfollow-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-tab]');
    if (!btn) return;
    applyViewChange(() => { state.tab = btn.dataset.tab; });
  });

  $('#ig-unfollow-rel').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-rel]');
    if (!btn) return;
    applyViewChange(() => { state.relationship = btn.dataset.rel; });
  });

  // any -> only -> exclude -> any
  $('#ig-unfollow-attrs').addEventListener('click', (e) => {
    const chip = e.target.closest('.iguf-chip');
    if (!chip) return;
    const key = chip.dataset.attr;
    const next = { any: 'only', only: 'exclude', exclude: 'any' };
    applyViewChange(() => { state.attr[key] = next[state.attr[key]]; });
  });

  $('#ig-unfollow-sort').addEventListener('change', (e) => {
    state.sort = e.target.value;
    state.page = 0;
    refresh();
  });

  $('#ig-unfollow-search').addEventListener('input', (e) => {
    // Typing is not a deliberate scope change, so it re-renders without the
    // hidden-selection prompt; the prompt fires on tab/filter changes.
    state.search = e.target.value;
    state.page = 0;
    refresh();
  });

  // --- Pagination ---
  $('#ig-unfollow-pager').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-page]');
    if (!btn) return;
    state.page += btn.dataset.page === 'next' ? 1 : -1;
    refresh();
    const list = $('#ig-unfollow-list');
    if (list) list.scrollTop = 0;
  });

  // --- Bulk selection ---
  $('#ig-unfollow-select-filtered').addEventListener('click', () => selectScope(PREDICATES.all));
  $('#ig-unfollow-select-verified').addEventListener('click', () => selectScope(PREDICATES.verified));
  $('#ig-unfollow-select-private').addEventListener('click', () => selectScope(PREDICATES.private));
  $('#ig-unfollow-select-nophoto').addEventListener('click', () => selectScope(PREDICATES.nophoto));
  $('#ig-unfollow-select-page').addEventListener('click', () => {
    state.selection = addToSelection(state.selection, currentPageAccounts(), state.whitelist);
    refresh();
  });
  $('#ig-unfollow-select-clear').addEventListener('click', () => {
    state.selection = new Set();
    refresh();
  });

  // --- Whitelist ---
  $('#ig-unfollow-wl-add').addEventListener('click', () => {
    const selected = state.accounts.filter((a) => state.selection.has(a.key));
    if (selected.length === 0) {
      updateStatus('Nothing selected to whitelist.');
      return;
    }
    state.whitelist = mergeWhitelist(state.whitelist, selected.map((a) => a.key));
    state.selection = pruneSelection(state.selection, state.accounts, state.whitelist);
    persistWhitelist();
    updateStatus(`Whitelisted ${selected.length.toLocaleString()} account${selected.length === 1 ? '' : 's'}.`);
    refresh();
  });

  $('#ig-unfollow-wl-remove').addEventListener('click', () => {
    // On the Whitelisted tab checkboxes are disabled, so removal acts on the
    // accounts currently displayed there.
    const scope = state.tab === 'whitelisted'
      ? state.filtered
      : state.accounts.filter((a) => state.selection.has(a.key));
    if (scope.length === 0) {
      updateStatus('Nothing to remove from the whitelist.');
      return;
    }
    const next = new Set(state.whitelist);
    for (const account of scope) next.delete(account.key);
    state.whitelist = next;
    persistWhitelist();
    updateStatus(`Removed ${scope.length.toLocaleString()} account${scope.length === 1 ? '' : 's'} from the whitelist.`);
    refresh();
  });

  $('#ig-unfollow-wl-export').addEventListener('click', () => {
    downloadFile(
      `ig-whitelist-${timestamp()}.json`,
      serializeWhitelist(state.viewerId, state.whitelist),
      'application/json'
    );
    updateStatus(`Exported ${state.whitelist.size.toLocaleString()} whitelisted accounts.`);
  });

  $('#ig-unfollow-wl-import').addEventListener('click', () => $('#ig-unfollow-wl-file').click());
  $('#ig-unfollow-wl-file').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = ''; // let the same file be picked twice in a row
    if (!file) return;
    try {
      await importWhitelistFile(file);
    } catch (err) {
      updateStatus(`Import failed: ${err.message}`);
    }
  });

  $('#ig-unfollow-wl-clear').addEventListener('click', async () => {
    const confirmed = await askConfirm({
      title: 'Clear the whitelist?',
      bodyHtml:
        `<div>All ${state.whitelist.size.toLocaleString()} whitelisted account${state.whitelist.size === 1 ? '' : 's'} will lose their protection, here and in browser storage.</div>` +
        '<div style="margin-top:8px;">Export a backup first if you might want it back.</div>',
      confirmLabel: 'Clear whitelist',
      danger: true,
    });
    if (!confirmed) return;
    state.whitelist = new Set();
    clearStoredWhitelist(state.viewerId, storage());
    updateStatus('Whitelist cleared.');
    refresh();
  });

  // --- Result exports ---
  $('#ig-unfollow-copy').addEventListener('click', async () => {
    const ok = await copyToClipboard(accountsToText(state.filtered));
    updateStatus(ok
      ? `Copied ${state.filtered.length.toLocaleString()} usernames to the clipboard.`
      : 'Copy failed — your browser blocked clipboard access.');
  });

  $('#ig-unfollow-export-json').addEventListener('click', () => {
    downloadFile(`ig-results-${timestamp()}.json`, accountsToJson(state.filtered, {
      viewerId: state.viewerId,
      filterLabel: filterLabel(),
      whitelist: state.whitelist,
      selection: state.selection,
    }), 'application/json');
    updateStatus(`Exported ${state.filtered.length.toLocaleString()} accounts as JSON.`);
  });

  $('#ig-unfollow-export-csv').addEventListener('click', () => {
    downloadFile(`ig-results-${timestamp()}.csv`, accountsToCsv(state.filtered, {
      whitelist: state.whitelist,
      selection: state.selection,
    }), 'text/csv');
    updateStatus(`Exported ${state.filtered.length.toLocaleString()} accounts as CSV.`);
  });

  // --- Log ---
  $('#ig-unfollow-log-controls').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-logfilter]');
    if (!btn) return;
    state.logFilter = btn.dataset.logfilter;
    refresh();
  });
  $('#ig-unfollow-log-search').addEventListener('input', (e) => {
    state.logSearch = e.target.value;
    refresh();
  });

  // --- Row selection (delegated so thousands of rows cost nothing to wire up) ---
  $('#ig-unfollow-list').addEventListener('click', (e) => {
    if (e.target.closest('a')) return; // opening a profile is not a selection
    const row = e.target.closest('.iguf-account');
    if (!row) return;
    const checkbox = row.querySelector('input');
    if (!checkbox || checkbox.disabled) return;
    if (e.target !== checkbox) checkbox.checked = !checkbox.checked;
    state.selection = toggleSelection(state.selection, row.dataset.key);
    refresh();
  });

  // --- Run controls ---
  $('#ig-unfollow-scan').addEventListener('click', runScan);
  $('#ig-unfollow-start').addEventListener('click', startUnfollow);
  $('#ig-unfollow-enrich').addEventListener('click', loadDetails);

  $('#ig-unfollow-pause').addEventListener('click', () => {
    state.isPaused = !state.isPaused;
    updateStatus(state.isPaused ? 'Paused.' : 'Resuming…');
    renderControls();
  });

  $('#ig-unfollow-cancel').addEventListener('click', () => {
    state.cancelRequested = true;
    state.enrichCancel = true;
    state.isPaused = false;
    updateStatus('Cancelling…');
  });
}
```

Note: `toggleSelection` is given `row.dataset.key`, which is already normalized, and normalizing an already-normalized key is a no-op.

- [ ] **Step 2: Create `src/core/ui/index.js`**

```js
import { state } from '../state.js';
import { $ } from '../dom.js';
import { loadWhitelist } from '../whitelist.js';
import { getViewerUserId } from '../api.js';
import { createStyles } from './styles.js';
import { modalMarkup } from './markup.js';
import { bindEvents } from './events.js';
import { refresh, updateStatus } from './view.js';

export function destroy() {
  const overlay = $('#ig-unfollow-overlay');
  if (overlay) overlay.remove();
}

export function launch() {
  destroy();

  const overlay = document.createElement('div');
  overlay.id = 'ig-unfollow-overlay';
  if (document.documentElement.classList.contains('dark')) overlay.classList.add('iguf-dark');
  overlay.innerHTML = modalMarkup();

  document.body.appendChild(createStyles());
  document.body.appendChild(overlay);

  bindEvents(destroy);

  // The whitelist is loaded before any scan so the Whitelisted tab is populated
  // on open and a returning user sees their protections immediately.
  try {
    state.viewerId = getViewerUserId();
    state.whitelist = loadWhitelist(state.viewerId, window.localStorage);
  } catch (e) {
    state.viewerId = null;
  }

  refresh();
  updateStatus(state.viewerId
    ? `Click Scan to load your followers and following. ${state.whitelist.size} account(s) whitelisted.`
    : 'Not logged in to Instagram — log in, reload, and run this again.');
}
```

- [ ] **Step 3: Create `src/console/entry.js`**

```js
/**
 * Instagram Bulk Unfollower — browser console script.
 *
 * 1. Navigate to https://www.instagram.com/ while logged in.
 * 2. Open DevTools → Console.
 * 3. Paste this entire script and press Enter.
 * 4. Click "Scan", pick accounts, then click Start unfollow.
 *
 * WARNING: Instagram's Terms of Service discourage automation. Use slowly and at
 * your own risk. This script runs entirely in your browser; no data is sent
 * anywhere. The whitelist is stored in this browser's localStorage.
 */
import { launch } from '../core/ui/index.js';

launch();
```

- [ ] **Step 4: Verify the whole console entry bundles cleanly**

Run:
```bash
npx esbuild src/console/entry.js --bundle --format=iife --target=es2020 \
  --outfile=/dev/null --log-level=warning
```
Expected: exit code 0, no output. Any unresolved import, import cycle, or syntax error fails here.

- [ ] **Step 5: Run the full unit suite to confirm nothing regressed**

Run: `npm test`
Expected: PASS — all pure-module suites still green.

- [ ] **Step 6: Commit**

```bash
git add src/core/ui/events.js src/core/ui/index.js src/console/entry.js
git commit -m "feat: wire tabs, whitelist tools, bulk selection, exports and confirmed unfollow"
```

---

### Task 11: Generate the console files from `src/` and verify on Instagram

`instagram-unfollower.js` stops being hand-written source and becomes a build artifact bundled from `src/console/entry.js`. Both files stay tracked — they are what users copy from the repo.

**Files:**
- Modify: `build.mjs` (full rewrite — content below)
- Regenerate: `instagram-unfollower.js`, `instagram-unfollower.min.js`

**Interfaces:**
- Consumes: `src/console/entry.js` (Task 10).
- Produces: `npm run build` writes `instagram-unfollower.js` (readable bundled IIFE) and `instagram-unfollower.min.js` (minified, one line, with banner).

- [ ] **Step 1: Rewrite `build.mjs`**

```js
/**
 * Builds the copy-paste console files from the shared core in src/.
 *
 *   node build.mjs   -> instagram-unfollower.js + instagram-unfollower.min.js
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync, readFileSync } from 'node:fs';

const SRC = 'src/console/entry.js';
const OUT = 'instagram-unfollower.js';
const MIN_OUT = 'instagram-unfollower.min.js';
const BANNER = '/* Instagram Bulk Unfollower - minified copy-paste console script */';

function bundle({ minify }) {
  const args = [
    SRC, '--bundle', '--format=iife', '--target=es2020',
    '--charset=utf8', '--log-level=warning',
  ];
  if (minify) args.push('--minify');
  return execFileSync('npx', ['esbuild', ...args], { encoding: 'utf8' });
}

writeFileSync(OUT, bundle({ minify: false }));

// esbuild emits the program on one line, so any newline left in the output sits
// inside a template literal — here, the CSS block in createStyles() and the
// markup in modalMarkup(). Neither is whitespace-sensitive, so collapsing them
// keeps the file to the single line the console paste flow expects.
const oneLine = bundle({ minify: true }).replace(/\s*\n\s*/g, ' ').trim();
writeFileSync(MIN_OUT, `${BANNER}\n${oneLine}\n`);

for (const file of [OUT, MIN_OUT]) {
  const text = readFileSync(file, 'utf8');
  console.log(`${file}: ${Buffer.byteLength(text)} bytes, ${text.trimEnd().split('\n').length} lines`);
}
```

- [ ] **Step 2: Install esbuild and build**

Run:
```bash
npm install
npm run build
```
Expected: both files written; the minified file reports exactly 2 lines (banner + program).

- [ ] **Step 3: Verify the generated files are syntactically valid**

Run:
```bash
node --check instagram-unfollower.js && node --check instagram-unfollower.min.js && echo "syntax OK"
```
Expected: prints `syntax OK`.

- [ ] **Step 4: Functional smoke test in a real Instagram console**

Do this manually — there is no automated harness for the live Instagram API. Use an account with a modest following list.

1. Log in at `https://www.instagram.com/` in a desktop browser; open DevTools → Console.
2. Paste all of `instagram-unfollower.js`, press Enter. The modal appears with two tabs and the status line naming the whitelist size.
3. Click **Scan**. Verify the status cycles through "Scanning followers…/following…", the progress strip shows `Scan n/total`, and the summary strip fills in with Scanned / Displayed / Non-followers / Verified / Private / Whitelisted.
4. Verify the list is paginated: 100 rows, `Page 1 of N`, Prev disabled, Next working, and the list scrolls back to the top on page change.
5. Verify rows show the avatar, a clickable username (opens the profile in a new tab and does **not** toggle the checkbox), full name, a relationship badge, and verified/private/no-picture badges. With the A→Z sort, letter headers appear.
6. Click **Non-followers**, then **Verified**, then a chip cycle any → only → exclude — verify the list and the Displayed count change.
7. Click **This page**, then **All filtered** — verify the Selected count in the footer and the `Start unfollow (n)` label update, and that no whitelisted or "doesn't follow you" row can be checked.
8. Click **Whitelist selected**. Verify those accounts move to the Whitelisted tab, the tab counts change, and the selection count drops. Reload the page and re-paste the script: the whitelist is still there.
9. On the Whitelisted tab, click **Remove from whitelist** and confirm the accounts return to the other tab. Re-whitelist a couple for the next steps.
10. Click **Export** under Whitelist — a `ig-whitelist-*.json` downloads. Click **Clear**, confirm the dialog, then **Import…** the file and choose **Merge**; verify the count is restored. Import again and choose **Cancel** on Merge then **Replace** — verify the replace path works.
11. Click **Copy**, **JSON**, **CSV** under Export displayed results — verify the clipboard holds `@username` lines and the two files download and open correctly (the CSV opens in a spreadsheet with the header row).
12. Select some accounts, then change the relationship filter so they are hidden — verify the "Selected accounts are now hidden" prompt appears and that **Clear selection** empties it while cancelling keeps it.
13. Click **Start unfollow**. Verify the confirmation dialog shows the count, the time estimate, and a preview of up to 10 usernames, and that **Cancel** aborts without unfollowing anything.
14. If you intend to actually unfollow: confirm, and verify the first delay is ~4s, the log fills with `✓ @user` rows, the log filter buttons and log search work, Pause/Resume works, and Cancel stops the run. Verify a successful unfollow removes the row from the unfollow-eligible pool.
15. Repeat steps 2–4 with `instagram-unfollower.min.js` to confirm the minified paste also runs.

Expected: every check passes. Any failure is a bug in Tasks 8–10 — fix there, rebuild, and re-verify.

- [ ] **Step 5: Commit**

```bash
git add build.mjs instagram-unfollower.js instagram-unfollower.min.js
git commit -m "build: generate console files from the modular source"
```

---

### Task 12: Update SPEC.md and README.md

**Files:**
- Modify: `SPEC.md`
- Modify: `README.md`

**Interfaces:** none (documentation only).

- [ ] **Step 1: Update `SPEC.md`**

Make these edits:

- **§2 In scope** — replace the modal bullet list with:

```markdown
- Render a modal UI that lets the user:
  - Switch between Non-whitelisted and Whitelisted tabs.
  - Filter by follower status (All, Followers, Non-followers, Mutual, Follow me — I don't).
  - Filter by attribute (verified, private, no profile picture, business, creator, no posts), each cycling any → only → exclude.
  - Search by username or display name, and sort by username, follow order, follower count, or post count.
  - Page through results 100 rows at a time, grouped alphabetically when sorted by username.
  - Select accounts to unfollow individually or in bulk (all filtered, this page, verified, private, no picture).
  - Whitelist selected accounts; the whitelist persists in localStorage and can be exported, imported (merge or replace), and cleared.
  - Export the displayed results to the clipboard, JSON, or CSV.
  - Review a searchable unfollow log filtered by succeeded/failed.
  - Confirm before a run starts, and pause/cancel during it.
```

- **§2 Out of scope** — delete the line "Persisting data across sessions (local storage could be added later, but not required)." It is now in scope.

- **§4.4 File format** — replace the single JSON block with the two shapes this tool writes, copied from `src/core/whitelist.js` and `src/core/exports.js`:

```markdown
### 4.4 File formats

Whitelist export (`ig-whitelist-<timestamp>.json`):

```json
{
  "version": 1,
  "kind": "ig-unfollow-whitelist",
  "viewerId": "1234567890",
  "exportedAt": "2026-07-27T12:00:00.000Z",
  "count": 2,
  "usernames": ["alice", "bob"]
}
```

Import also accepts a bare `["alice","bob"]` array or a results export's `accounts` array.

Results export (`ig-results-<timestamp>.json`):

```json
{
  "version": 1,
  "kind": "ig-unfollow-results",
  "viewerId": "1234567890",
  "exportedAt": "2026-07-27T12:00:00.000Z",
  "filter": "non-whitelisted · Non-followers · search \"art\"",
  "count": 1,
  "accounts": [
    {
      "username": "example",
      "full_name": "Example Account",
      "follows_you": false,
      "you_follow": true,
      "verified": false,
      "private": false,
      "has_photo": true,
      "whitelisted": false,
      "selected": true,
      "profile_url": "https://www.instagram.com/example/"
    }
  ]
}
```

The CSV export uses the same columns in the same order, CRLF line endings, and RFC 4180 quoting.
```

- **§4.5 UI requirements** — replace the bullet list with the one from §2 above, plus: "Selection semantics: a checked row will be unfollowed. Whitelisted accounts cannot be checked. `Start unfollow` acts on selected ∩ accounts you follow ∩ not whitelisted."

- **§4.6 Safety & compliance** — add:

```markdown
- The only persisted data is the whitelist, in `localStorage` under `ig-unfollow:whitelist:<viewerId>`. Nothing is transmitted.
- Unfollowing requires an explicit confirmation dialog showing the count, the pacing estimate, and a preview of the queue.
- `PAGE_SIZE = 100` rows per page.
```

- **§5 File Structure** — replace the four-file tree with the tree from this plan's File Structure section.

- **§6 Acceptance Criteria** — append:

```markdown
- [ ] The whitelist persists across reloads and is scoped per logged-in account.
- [ ] The whitelist can be exported, imported (merge or replace), and cleared.
- [ ] Follower-status and attribute filters, search, and sort combine correctly.
- [ ] The list paginates at 100 rows with working page controls and alphabetical grouping.
- [ ] Bulk selection acts on all filtered accounts, the current page, or verified/private/no-picture subsets, and never selects a whitelisted account.
- [ ] The scan summary reports scanned, displayed, non-followers, verified, private, and whitelisted counts.
- [ ] Displayed results export to the clipboard, JSON, and CSV.
- [ ] The unfollow log records each success and failure and can be filtered and searched.
- [ ] Start unfollow shows a confirmation dialog before the first request.
- [ ] Pure logic (pacing, account model, whitelist, selection, pagination, grouping, exports, summary, log) is covered by `npm test`.
```

- **§8 Future Enhancements** — delete "Persist whitelist to `localStorage`." and "Export/import following list as CSV." and "Support the Followers list for mutual-cleanup use cases." All three now ship.

- [ ] **Step 2: Update `README.md`**

Add a "What it does" section covering the new features, and a build/test section:

```markdown
## Features

- **Two tabs** — Non-whitelisted and Whitelisted, so protected accounts stay out of the way.
- **Follower-status filters** — All, Followers, Non-followers, Mutual, "Follow me — I don't".
- **Attribute filters** — verified, private, no profile picture, business, creator, no posts. Each cycles any → only → exclude.
- **Persistent whitelist** — saved in this browser's `localStorage`, scoped to the logged-in account. Export it to JSON, import it (merge or replace), or clear it.
- **Filter-aware bulk selection** — select all filtered accounts, just the current page, or only the verified / private / no-picture ones. A checked row will be unfollowed; whitelisted rows cannot be checked.
- **Scan summary** — scanned, displayed, non-followers, verified, private, and whitelisted counts.
- **Result exports** — copy the displayed usernames, or download them as JSON or CSV.
- **Unfollow log** — every success and failure, filterable by succeeded/failed and searchable.
- **Confirmation before unfollowing** — shows the count, a time estimate, and a preview of the queue.
- **Paginated list** — 100 rows per page, grouped alphabetically when sorted by username.

## Build and test

The pasted files are generated from `src/`. To change the tool, edit `src/` and rebuild:

```bash
npm install     # first time only (installs esbuild)
npm test        # unit tests for the pure logic
npm run build   # regenerates instagram-unfollower.js and .min.js
```

Your whitelist lives in `localStorage` under `ig-unfollow:whitelist:<your-user-id>`. Clearing site data for instagram.com deletes it — export a backup first.
```

Also update any line in the existing README that describes the checkbox as "checked = keep" — it now means "checked = will be unfollowed".

- [ ] **Step 3: Commit**

```bash
git add SPEC.md README.md
git commit -m "docs: document filters, whitelist persistence, exports and the unfollow log"
```

---

## Notes & deferred items

- **The stale extension plan.** `docs/superpowers/plans/2026-07-27-chrome-firefox-extension.md` was written against the pre-refactor monolith and its line references no longer hold. Tasks 1–11 here supersede its Tasks 1–4. If the extension is still wanted, redo it on top of this structure: `src/extension/content.js` imports `launch()` from `src/core/ui/index.js`, and `build.mjs` grows a second output path. Not in scope here.
- **Enrichment cost.** Business / creator / no-posts filters and the follower/post-count sorts need one API request per account. The enrich bar states this; the plan does not add batching because Instagram exposes no batch detail endpoint.
- **Log retention.** `state.logEntries` is cleared at the start of each run and is not persisted. Exporting the log is not implemented; the results export covers the account list, not the run history.
- **Selection is not persisted.** Only the whitelist survives a reload — a selection reflects a scan that may be stale by the next session.

## Self-Review

**1. Spec coverage.** Every requested item maps to a task:

| Requested | Task |
|---|---|
| Follower-status filters (followers, non-followers, verified, private, no picture) | 2 (`matchRelationship`, `attrValue`), 9 (chips), 10 (wiring) |
| Separate Whitelisted / Non-whitelisted tabs | 2 (`filterAccounts` tab split), 9 (markup), 10 (wiring) |
| Persistent whitelist in localStorage | 3 (`loadWhitelist`/`saveWhitelist`), 10 (`persistWhitelist`) |
| Whitelist export / import / merge / replace / clear | 3 (serialize, parse, merge, replace, clear), 10 (`importWhitelistFile`, buttons) |
| Filter-aware bulk selection (all filtered, page, verified, private, no picture) | 4 (`addToSelection` + `PREDICATES`), 10 (buttons) |
| Scan summary (scanned, displayed, non-followers, verified, private, whitelisted) | 7 (`computeSummary`), 9 (`renderSummary`) |
| Result exports (clipboard, JSON, CSV) | 6 (serializers), 9 (`filterLabel`), 10 (buttons + `downloadFile`/`copyToClipboard`) |
| Unfollow log with succeeded/failed filter and search | 7 (`filterLogEntries`), 9 (`renderLog`), 10 (controls), 8 (runner emits entries) |
| Confirmation before unfollowing | 9 (`askConfirm`), 10 (`startUnfollow`) |
| Selection cleared after confirmation on filter change | 4 (`countHiddenSelected`), 10 (`applyViewChange`) |
| Progress display (scan, unfollow, page count, selected count) | 9 (`renderStats`) |
| Detailed rows (verified badge, private label, image, username link, full name, alphabetical grouping) | 5 (`groupAlphabetically`), 9 (`rowHtml`, `detailBadges`) |

**2. Placeholder scan.** The only "paste verbatim" reference is the existing CSS block in Task 9 Step 1, cited by exact line numbers in a file committed in Task 1 Step 1, with a `git show` recovery command. Every other step contains the full content to write. No TBDs, no "add error handling", no "similar to Task N".

**3. Type consistency.** Checked across tasks: `account.key` is the only Set member anywhere (`selection`, `whitelist`, `filterAccounts`, `computeTargets`, `pruneSelection`, `row.dataset.key`). `filterAccounts` returns `{ items, hiddenUnknown }` and every caller destructures both (Task 9 `refresh`, Task 10 `loadDetails`). `computeBatchPause` takes/returns `{ pauseMs, pauseQueue }` in Tasks 1 and 8. `scanAll` returns `{ accounts, issues }`, consumed as such in Task 10. `runUnfollow(targets, hooks)` hook names `onStatus`/`onProgress`/`onResult`/`onDone` match between Tasks 8 and 10. `enrichAccounts(accounts, hooks)` uses `shouldCancel`/`onStatus`/`onProgress` in both. `askConfirm({ title, bodyHtml, confirmLabel, danger })` is called with exactly those keys in Task 10. `PREDICATES.private` is referenced as `PREDICATES.private` (not `privatePredicate`) everywhere. `computeSummary` returns `private`, rendered as `s.private`. Relationship keys `all|followers|nonfollowers|mutual|fans` match between `matchRelationship` (Task 2), `RELATIONSHIPS` (Task 9), and `state.relationship` (Task 8).

One correction applied during review: `src/core/ui/markup.js` has no imports (it owns the label tables), so the dependency graph line `ui/markup.js -> accounts` in the File Structure section should read `ui/markup.js (no imports)`.
