# Chrome & Firefox Extension Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Package the existing Instagram Bulk Unfollower console script as Manifest V3 browser extensions for Chrome and Firefox, launched by clicking the toolbar icon, while keeping the copy-paste console script working from a single shared core.

**Architecture:** Extract the current single-file IIFE (`instagram-unfollower.js`) into ES modules under `src/core/`, split so the pure logic (pacing, account diffing, filtering) has no DOM dependency and is unit-testable in Node. Two thin entry points import the core: `src/console/entry.js` (bundled to the paste-able console files) and `src/extension/content.js` (bundled and injected into the active `instagram.com` tab). A background service worker injects the content bundle when the toolbar icon is clicked. `build.mjs` produces the console files plus `dist/chrome/` and `dist/firefox/` folders and sideload zips from one source.

**Tech Stack:** Plain ES modules (no framework), esbuild (build-only), Node built-in `node:test`, MV3 WebExtensions APIs (`chrome.*` / `browser.*`), `zip` CLI for packaging.

## Global Constraints

Every task's requirements implicitly include this section. Values copied verbatim from `SPEC.md` §4.6.

- `DELAY_BETWEEN_MS = 4000`
- `PAUSE_AFTER_EVERY = 5`
- `INITIAL_PAUSE_DURATION_MS = 30000`
- `RANDOM_PAUSE_MINUTES = [4, 5, 6, 7]`
- `RANDOM_PHASE_START_MINUTES = 30`
- No data leaves the browser; all actions are client-side. No third-party network calls.
- Manifest V3 for **both** Chrome and Firefox, from one source.
- Zero **runtime** dependencies. esbuild is a build-only devDependency; tests use only Node built-ins.
- Node ESM project: `package.json` has `"type": "module"`; source modules are `.js`; tests are `*.test.js` under `tests/`.
- Git author is "Austin Songer" (`user.name "Austin Songer"`, `user.email "asonger.pixel@gmail.com"`). No co-author or "Generated with" trailers.
- The generated console files (`instagram-unfollower.js`, `instagram-unfollower.min.js`) stay tracked in git — they are the artifacts users copy from the repo.

---

## File Structure

```
ig-unfollow/
├── package.json                      # NEW  type:module, scripts, esbuild devDep
├── .gitignore                        # NEW  ignore node_modules/ and dist/
├── build.mjs                         # MODIFY  builds console + chrome + firefox
├── src/
│   ├── core/
│   │   ├── config.js                 # NEW  CONFIG constants (pure)
│   │   ├── pacing.js                 # NEW  sleep, shuffleArray, computeBatchPause (pure)
│   │   ├── accounts.js               # NEW  computeAccounts, initialWhitelist, filterAccounts (pure)
│   │   ├── state.js                  # NEW  shared mutable `state` singleton
│   │   ├── dom.js                    # NEW  $, escapeHtml, updateStatus/Progress, log, updateControls
│   │   ├── api.js                    # NEW  cookies, headers, fetch, collectAccounts, unfollowAccount
│   │   ├── runner.js                 # NEW  runUnfollow loop
│   │   ├── ui.js                     # NEW  styles, buildUI, list rendering, events
│   │   └── index.js                  # NEW  launch()
│   ├── console/
│   │   └── entry.js                  # NEW  imports launch(); runs it
│   └── extension/
│       ├── content.js                # NEW  inject-guard + launch()
│       ├── background.js             # NEW  action.onClicked -> executeScript
│       ├── manifest.chrome.json      # NEW  MV3 (service_worker background)
│       └── manifest.firefox.json     # NEW  MV3 (scripts background + gecko id)
├── tests/
│   ├── pacing.test.js                # NEW  unit tests for pacing.js
│   └── accounts.test.js              # NEW  unit tests for accounts.js
├── instagram-unfollower.js           # GENERATED (was hand-written source)
├── instagram-unfollower.min.js       # GENERATED
├── dist/                             # GENERATED (gitignored)
│   ├── chrome/{manifest.json,background.js,content.js}
│   ├── firefox/{manifest.json,background.js,content.js}
│   ├── ig-unfollow-chrome.zip
│   └── ig-unfollow-firefox.zip
├── SPEC.md                           # MODIFY  add extension section
└── README.md                         # MODIFY  add install/use instructions
```

**Module dependency graph (acyclic):**

```
config.js   (no imports)
state.js    (no imports)
pacing.js   (no imports)          <- unit tested
accounts.js (no imports)          <- unit tested
dom.js      -> state.js
api.js      -> config, state, pacing, accounts, dom
runner.js   -> config, state, pacing, api, dom
ui.js       -> state, dom, accounts, api, runner
index.js    -> ui, dom
console/entry.js    -> core/index.js
extension/content.js -> core/index.js
```

The one wiring change that removes the original file's circular risk: `collectAccounts()` no longer calls `applyFilters()`. The scan click handler in `ui.js` awaits `collectAccounts()` and then calls `applyFilters()`.

---

### Task 1: Pure pacing module + project scaffold

Creates the ESM project (`package.json`, `.gitignore`), the `tests/` dir, and the first pure module with unit tests. Setup is folded in here because the tests need it.

**Files:**
- Create: `package.json`
- Create: `.gitignore`
- Create: `src/core/config.js`
- Create: `src/core/pacing.js`
- Test: `tests/pacing.test.js`

**Interfaces:**
- Produces:
  - `CONFIG` (object) — the config constants from Global Constraints, exported from `config.js`.
  - `sleep(ms: number) => Promise<void>`
  - `shuffleArray(arr: T[], rng = Math.random) => T[]` — returns a new array (does not mutate input).
  - `computeBatchPause({ elapsedMin: number, pauseQueue: number[], config: CONFIG, rng = Math.random }) => { pauseMs: number, pauseQueue: number[] }` — pure; no `Date.now`, no shared state. Before the random phase returns the fixed initial pause and the queue unchanged; in the random phase refills the queue with a shuffled `RANDOM_PAUSE_MINUTES` (in ms) when empty, then shifts one value off.

- [ ] **Step 1: Create `package.json`**

```json
{
  "name": "ig-unfollow",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "description": "Instagram Bulk Unfollower — console script and Chrome/Firefox extension.",
  "scripts": {
    "test": "node --test",
    "build": "node build.mjs",
    "build:console": "node build.mjs console"
  },
  "devDependencies": {
    "esbuild": "^0.28.1"
  }
}
```

- [ ] **Step 2: Create `.gitignore`**

```gitignore
node_modules/
dist/
```

- [ ] **Step 3: Create `src/core/config.js`**

```js
export const CONFIG = {
  DELAY_BETWEEN_MS: 4000,
  PAUSE_AFTER_EVERY: 5,
  INITIAL_PAUSE_DURATION_MS: 30000,
  RANDOM_PAUSE_MINUTES: [4, 5, 6, 7],
  RANDOM_PHASE_START_MINUTES: 30,
  SCROLL_INTERVAL_MS: 600,
  MAX_EMPTY_SCROLLS: 3,
  POST_CLICK_WAIT_MS: 500,
  API_PAGE_SIZE: 50,
  DEFAULT_APP_ID: '936619743392459',
  API_MAX_PAGES: 1000,
};
```

- [ ] **Step 4: Write the failing test `tests/pacing.test.js`**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shuffleArray, computeBatchPause } from '../src/core/pacing.js';
import { CONFIG } from '../src/core/config.js';

test('shuffleArray returns a permutation of the input', () => {
  const input = [4, 5, 6, 7];
  const out = shuffleArray(input, () => 0.5);
  assert.equal(out.length, input.length);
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
  assert.equal(r.pauseMs % 60000, 0);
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

- [ ] **Step 5: Run the test to verify it fails**

Run: `npm test`
Expected: FAIL — `Cannot find module '.../src/core/pacing.js'` (config.js exists, pacing.js does not yet).

- [ ] **Step 6: Create `src/core/pacing.js`**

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
// state, so the rotation logic is unit-testable with an injected rng.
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

- [ ] **Step 7: Run the test to verify it passes**

Run: `npm test`
Expected: PASS — 4 pacing tests green.

- [ ] **Step 8: Commit**

```bash
git add package.json .gitignore src/core/config.js src/core/pacing.js tests/pacing.test.js
git commit -m "feat: extract pure pacing module with tests; add ESM project scaffold"
```

---

### Task 2: Pure accounts module (diff / whitelist / filter)

**Files:**
- Create: `src/core/accounts.js`
- Test: `tests/accounts.test.js`

**Interfaces:**
- Consumes: nothing (pure).
- Produces:
  - `computeAccounts(following: Account[], followers: Account[]) => Account[]` — returns following sorted by `username.localeCompare`, each with an added `followsYou: boolean` computed by case-insensitive username membership in `followers`. `Account` shape: `{ id, username, full_name, avatar, is_private, is_verified }`.
  - `initialWhitelist(accounts: Account[]) => Set<string>` — usernames of accounts where `followsYou` is true (mutuals start checked/kept).
  - `filterAccounts(accounts: Account[], { relationship: 'all'|'follows'|'nonfollowers', search: string }) => Account[]` — filters by relationship then by case-insensitive substring match against `username` or `full_name`.

- [ ] **Step 1: Write the failing test `tests/accounts.test.js`**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeAccounts, initialWhitelist, filterAccounts } from '../src/core/accounts.js';

const following = [
  { id: '1', username: 'Bob', full_name: 'Bob B' },
  { id: '2', username: 'alice', full_name: 'Alice A' },
  { id: '3', username: 'carol', full_name: '' },
];
const followers = [
  { username: 'ALICE' }, // case-insensitive match against 'alice'
  { username: 'dave' },
];

test('computeAccounts flags followsYou case-insensitively and sorts by username', () => {
  const out = computeAccounts(following, followers);
  assert.deepEqual(out.map((a) => a.username), ['alice', 'Bob', 'carol']);
  assert.deepEqual(out.map((a) => a.followsYou), [true, false, false]);
});

test('initialWhitelist contains only mutuals', () => {
  const out = computeAccounts(following, followers);
  assert.deepEqual([...initialWhitelist(out)], ['alice']);
});

test('filterAccounts: nonfollowers relationship drops mutuals', () => {
  const out = computeAccounts(following, followers);
  const filtered = filterAccounts(out, { relationship: 'nonfollowers', search: '' });
  assert.deepEqual(filtered.map((a) => a.username), ['Bob', 'carol']);
});

test('filterAccounts: follows relationship keeps only mutuals', () => {
  const out = computeAccounts(following, followers);
  const filtered = filterAccounts(out, { relationship: 'follows', search: '' });
  assert.deepEqual(filtered.map((a) => a.username), ['alice']);
});

test('filterAccounts: search matches username or full name, case-insensitively', () => {
  const out = computeAccounts(following, followers);
  assert.deepEqual(
    filterAccounts(out, { relationship: 'all', search: 'BO' }).map((a) => a.username),
    ['Bob']
  );
  assert.deepEqual(
    filterAccounts(out, { relationship: 'all', search: 'alice a' }).map((a) => a.username),
    ['alice']
  );
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test`
Expected: FAIL — `Cannot find module '.../src/core/accounts.js'`.

- [ ] **Step 3: Create `src/core/accounts.js`**

```js
export function computeAccounts(following, followers) {
  const followerUsernames = new Set(followers.map((f) => f.username.toLowerCase()));
  return following
    .map((a) => ({ ...a, followsYou: followerUsernames.has(a.username.toLowerCase()) }))
    .sort((a, b) => a.username.localeCompare(b.username));
}

export function initialWhitelist(accounts) {
  return new Set(accounts.filter((a) => a.followsYou).map((a) => a.username));
}

export function filterAccounts(accounts, { relationship, search }) {
  const q = (search || '').trim().toLowerCase();
  return accounts.filter((a) => {
    if (relationship === 'follows' && !a.followsYou) return false;
    if (relationship === 'nonfollowers' && a.followsYou) return false;
    if (!q) return true;
    return (
      a.username.toLowerCase().includes(q) ||
      (a.full_name && a.full_name.toLowerCase().includes(q))
    );
  });
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test`
Expected: PASS — all pacing + accounts tests green.

- [ ] **Step 5: Commit**

```bash
git add src/core/accounts.js tests/accounts.test.js
git commit -m "feat: extract pure accounts diff/whitelist/filter module with tests"
```

---

### Task 3: Browser core modules (state, dom, api, runner, ui, index) + console entry

Moves the DOM/API/UI code out of `instagram-unfollower.js` into modules that import the pure modules from Tasks 1–2. These modules use browser globals (`document`, `fetch`, `window`) and are **not** unit-tested; the gate for this task is that the console entry bundles cleanly (all imports resolve, no syntax errors). Full functional verification happens in Task 4.

**Files:**
- Create: `src/core/state.js`
- Create: `src/core/dom.js`
- Create: `src/core/api.js`
- Create: `src/core/runner.js`
- Create: `src/core/ui.js`
- Create: `src/core/index.js`
- Create: `src/console/entry.js`

**Interfaces:**
- Consumes: `CONFIG` (config.js); `sleep`, `computeBatchPause` (pacing.js); `computeAccounts`, `initialWhitelist`, `filterAccounts` (accounts.js).
- Produces:
  - `state` (state.js) — shared mutable singleton (fields listed in Step 1).
  - `$(sel, root=document)`, `escapeHtml(str)`, `updateStatus(text)`, `updateProgress(done, total)`, `log(msg)`, `updateControls()` (dom.js).
  - `getViewerUserId() => string`, `getAppId() => string`, `collectAccounts() => Promise<void>` (sets `state.accounts` and `state.whitelist`), `unfollowAccount(account) => Promise<{skipped: boolean, reason?: string}>` (api.js).
  - `runUnfollow() => Promise<void>` (runner.js).
  - `buildUI()`, `destroy()`, `applyFilters()`, `renderList()` (ui.js).
  - `launch()` (index.js) — the entry every host calls: `destroy(); buildUI(); updateStatus('Click Scan following to load your list.')`.

- [ ] **Step 1: Create `src/core/state.js`**

```js
export const state = {
  accounts: [],
  whitelist: new Set(),
  filtered: [],
  isRunning: false,
  isPaused: false,
  cancelRequested: false,
  unfollowedCount: 0,
  startTime: null,
  pauseQueue: [],
  search: '',
  relationship: 'all', // 'all' | 'follows' | 'nonfollowers'
};
```

Note: the original `state.status` field is dropped — it was write-only (set in `updateStatus`, never read).

- [ ] **Step 2: Create `src/core/dom.js`**

```js
import { state } from './state.js';

export function $(selector, root = document) {
  return root.querySelector(selector);
}

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function updateStatus(text) {
  const el = $('#ig-unfollow-status');
  if (el) el.textContent = text;
}

export function updateProgress(done, total) {
  const bg = $('#ig-unfollow-progress-bg');
  const fill = $('#ig-unfollow-progress-fill');
  if (!bg || !fill) return;
  bg.style.display = 'block';
  fill.style.width = total ? `${(done / total) * 100}%` : '0%';
}

export function log(message) {
  const el = $('#ig-unfollow-log');
  if (el) el.textContent += message + '\n';
  console.log('[ig-unfollower]', message);
}

export function updateControls() {
  const start = $('#ig-unfollow-start');
  const pause = $('#ig-unfollow-pause');
  const cancel = $('#ig-unfollow-cancel');
  const scan = $('#ig-unfollow-scan');
  if (!start) return;

  start.disabled = state.isRunning || state.accounts.length === 0;
  pause.disabled = !state.isRunning;
  cancel.disabled = !state.isRunning;
  scan.disabled = state.isRunning;
  pause.textContent = state.isPaused ? 'Resume' : 'Pause';
}
```

- [ ] **Step 3: Create `src/core/api.js`**

```js
import { CONFIG } from './config.js';
import { state } from './state.js';
import { sleep } from './pacing.js';
import { computeAccounts, initialWhitelist } from './accounts.js';
import { updateStatus, updateProgress } from './dom.js';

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
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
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

async function fetchFriendships(kind, total, onProgress) {
  const accounts = [];
  const userId = getViewerUserId();
  let maxId = null;
  let emptyStreak = 0;

  for (let page = 0; page < CONFIG.API_MAX_PAGES; page++) {
    let json;
    let retries = 3;
    while (retries-- > 0) {
      try {
        let path = `/api/v1/friendships/${userId}/${kind}/?count=${CONFIG.API_PAGE_SIZE}`;
        if (maxId) path += `&max_id=${encodeURIComponent(maxId)}`;
        json = await apiGet(path);
        break;
      } catch (err) {
        console.warn(`[ig-unfollower] ${kind} fetch retry:`, err.message);
        if (retries <= 0) throw err;
        await sleep(2000 + Math.random() * 2000);
      }
    }

    const users = (json && json.users) || [];
    if (users.length === 0) {
      emptyStreak++;
      if (emptyStreak >= CONFIG.MAX_EMPTY_SCROLLS) break;
    } else {
      emptyStreak = 0;
    }

    for (const user of users) {
      accounts.push({
        id: String(user.pk || user.pk_id || user.id),
        username: user.username,
        full_name: user.full_name || '',
        avatar: user.profile_pic_url,
        is_private: !!user.is_private,
        is_verified: !!user.is_verified,
      });
    }

    if (onProgress) onProgress(kind, accounts.length, total || accounts.length);

    maxId = json && json.next_max_id;
    if (!maxId) break;

    await sleep(CONFIG.SCROLL_INTERVAL_MS);
  }

  return accounts;
}

export async function collectAccounts() {
  updateStatus('Loading your profile…');
  state.accounts = [];
  state.whitelist.clear();
  state.filtered = [];

  const counts = await fetchCounts();
  console.log('[ig-unfollower] App ID:', getAppId(), '· counts:', counts);

  const onProgress = (label, loaded, total) => {
    const progress = total ? Math.round((loaded / total) * 100) : 0;
    updateStatus(`Scanning ${label}… ${loaded}/${total || '?'} (${progress}%)`);
    updateProgress(loaded, total || loaded);
  };

  updateStatus('Scanning your Following list…');
  const following = await fetchFriendships('following', counts.following, onProgress);

  await sleep(1200);

  const followers = await fetchFriendships('followers', counts.followers, onProgress);

  state.accounts = computeAccounts(following, followers);
  state.whitelist = initialWhitelist(state.accounts);

  const nonFollowerCount = state.accounts.filter((a) => !a.followsYou).length;
  console.log('[ig-unfollower]', following.length, 'following ·', followers.length, 'followers ·', nonFollowerCount, "don't follow back");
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
  return { skipped: false };
}
```

- [ ] **Step 4: Create `src/core/runner.js`**

```js
import { CONFIG } from './config.js';
import { state } from './state.js';
import { sleep, computeBatchPause } from './pacing.js';
import { unfollowAccount } from './api.js';
import { updateStatus, updateProgress, log, updateControls } from './dom.js';

export async function runUnfollow() {
  state.isRunning = true;
  state.cancelRequested = false;
  state.unfollowedCount = 0;
  state.startTime = Date.now();
  state.pauseQueue = [];

  const targets = state.accounts.filter((a) => !state.whitelist.has(a.username));
  updateStatus(`Unfollowing ${targets.length} accounts…`);
  updateProgress(0, targets.length);

  for (let i = 0; i < targets.length; i++) {
    if (state.cancelRequested) break;
    while (state.isPaused) {
      updateStatus('Paused. Click Resume to continue.');
      await sleep(500);
      if (state.cancelRequested) break;
    }
    if (state.cancelRequested) break;

    const account = targets[i];
    updateStatus(`Unfollowing @${account.username} (${i + 1}/${targets.length})…`);

    try {
      const result = await unfollowAccount(account);
      if (!result.skipped) {
        state.unfollowedCount++;
        updateProgress(state.unfollowedCount, targets.length);
      } else {
        log(`@${account.username}: ${result.reason}`);
      }
    } catch (err) {
      log(`@${account.username}: error — ${err.message}`);
    }

    if (state.cancelRequested) break;

    if (i < targets.length - 1) {
      if (state.unfollowedCount > 0 && state.unfollowedCount % CONFIG.PAUSE_AFTER_EVERY === 0) {
        const elapsedMin = state.startTime ? (Date.now() - state.startTime) / 60000 : 0;
        const { pauseMs, pauseQueue } = computeBatchPause({
          elapsedMin, pauseQueue: state.pauseQueue, config: CONFIG,
        });
        state.pauseQueue = pauseQueue;
        updateStatus(`Pausing ${(pauseMs / 60000).toFixed(1)}m after ${CONFIG.PAUSE_AFTER_EVERY} unfollows…`);
        await sleep(pauseMs);
      } else {
        await sleep(CONFIG.DELAY_BETWEEN_MS);
      }
    }
  }

  state.isRunning = false;
  state.isPaused = false;
  updateStatus(state.cancelRequested ? 'Cancelled.' : 'Done.');
  updateControls();
}
```

- [ ] **Step 5: Create `src/core/ui.js`**

Move `createStyles()` **verbatim** from the current `instagram-unfollower.js` (lines 315–499 — the entire function including the full CSS template literal; no changes). Move the `buildUI()` `overlay.innerHTML` markup **verbatim** from lines 506–542 (unchanged). Everything else in the file below is the full, final content — type it exactly. Note the wiring changes vs. the original: `renderList`/`escapeHtml` now come from imports; `applyFilters` uses the pure `filterAccounts`; the scan handler calls `collectAccounts()` then `applyFilters()` and re-enables the scan button in a `finally`.

```js
import { state } from './state.js';
import { $, escapeHtml, updateStatus, updateControls } from './dom.js';
import { filterAccounts } from './accounts.js';
import { collectAccounts } from './api.js';
import { runUnfollow } from './runner.js';

function createStyles() {
  const style = document.createElement('style');
  style.textContent = `
    /* MOVE VERBATIM: the entire CSS string from instagram-unfollower.js
       lines 317–497 (the value assigned to style.textContent). */
  `;
  return style;
}

export function buildUI() {
  const overlay = document.createElement('div');
  overlay.id = 'ig-unfollow-overlay';
  if (document.documentElement.classList.contains('dark')) overlay.classList.add('iguf-dark');

  overlay.innerHTML = `
    /* MOVE VERBATIM: the #ig-unfollow-modal markup from
       instagram-unfollower.js lines 507–541. */
  `;

  document.body.appendChild(createStyles());
  document.body.appendChild(overlay);

  bindEvents();
}

export function destroy() {
  const overlay = $('#ig-unfollow-overlay');
  if (overlay) overlay.remove();
}

export function renderList() {
  const list = $('#ig-unfollow-list');
  if (state.filtered.length === 0) {
    list.innerHTML = '<div style="padding:20px;text-align:center;color:#8e8e8e;">No accounts found.</div>';
    return;
  }

  list.innerHTML = '';
  for (const account of state.filtered) {
    const row = document.createElement('div');
    row.className = 'iguf-account';
    row.innerHTML = `
      <img src="${account.avatar || 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'}" alt="" />
      <div class="iguf-info">
        <span class="iguf-username">${escapeHtml(account.username)}<span class="iguf-badge ${account.followsYou ? 'iguf-badge-mutual' : ''}">${account.followsYou ? 'follows you' : "doesn't follow you"}</span></span>
        <span class="iguf-name">${escapeHtml(account.full_name)}</span>
      </div>
      <input type="checkbox" ${state.whitelist.has(account.username) ? 'checked' : ''} data-username="${escapeHtml(account.username)}" />
    `;
    row.addEventListener('click', (e) => {
      if (e.target.tagName !== 'INPUT') {
        const cb = row.querySelector('input');
        cb.checked = !cb.checked;
        toggleAccount(account.username, cb.checked);
      }
    });
    row.querySelector('input').addEventListener('change', (e) => {
      toggleAccount(account.username, e.target.checked);
    });
    list.appendChild(row);
  }
}

export function applyFilters() {
  state.filtered = filterAccounts(state.accounts, {
    relationship: state.relationship,
    search: state.search,
  });
  renderList();
  updateCount();
}

function toggleAccount(username, keep) {
  if (keep) state.whitelist.add(username);
  else state.whitelist.delete(username);
  updateCount();
}

// Act on the visible rows only. Acting on every account would let "Deselect all"
// under a filter silently queue hidden mutuals for unfollow.
function setAll(value) {
  state.filtered.forEach((a) => {
    if (value) state.whitelist.add(a.username);
    else state.whitelist.delete(a.username);
  });
  renderList();
  updateCount();
}

function invertSelection() {
  state.filtered.forEach((a) => {
    if (state.whitelist.has(a.username)) state.whitelist.delete(a.username);
    else state.whitelist.add(a.username);
  });
  renderList();
  updateCount();
}

function updateCount() {
  const kept = state.whitelist.size;
  const total = state.accounts.length;
  updateStatus(`${kept} kept / ${total - kept} to unfollow / ${total} total`);

  const scope = $('#ig-unfollow-scope');
  if (scope) {
    scope.textContent =
      state.filtered.length === total
        ? `acts on all ${total}`
        : `acts on ${state.filtered.length} shown`;
  }
}

function bindEvents() {
  $('#ig-unfollow-close').addEventListener('click', destroy);
  $('#ig-unfollow-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'ig-unfollow-overlay') destroy();
  });

  $('#ig-unfollow-scan').addEventListener('click', async () => {
    try {
      $('#ig-unfollow-scan').disabled = true;
      await collectAccounts();
      applyFilters();
      $('#ig-unfollow-start').disabled = state.accounts.length === 0;
    } catch (err) {
      updateStatus(`Error: ${err.message}`);
      console.error('[ig-unfollower]', err);
    } finally {
      $('#ig-unfollow-scan').disabled = state.isRunning;
    }
  });

  $('#ig-unfollow-start').addEventListener('click', () => {
    if (state.isRunning) return;
    runUnfollow();
    updateControls();
  });

  $('#ig-unfollow-pause').addEventListener('click', () => {
    state.isPaused = !state.isPaused;
    $('#ig-unfollow-pause').textContent = state.isPaused ? 'Resume' : 'Pause';
    updateStatus(state.isPaused ? 'Paused.' : 'Resuming…');
  });

  $('#ig-unfollow-cancel').addEventListener('click', () => {
    state.cancelRequested = true;
    state.isPaused = false;
    updateStatus('Cancelling…');
  });

  $('#ig-unfollow-select-all').addEventListener('click', () => setAll(true));
  $('#ig-unfollow-deselect-all').addEventListener('click', () => setAll(false));
  $('#ig-unfollow-invert').addEventListener('click', invertSelection);

  $('#ig-unfollow-search').addEventListener('input', (e) => {
    state.search = e.target.value;
    applyFilters();
  });

  for (const btn of document.querySelectorAll('.iguf-filter')) {
    btn.addEventListener('click', () => {
      state.relationship = btn.dataset.rel;
      for (const other of document.querySelectorAll('.iguf-filter')) {
        other.classList.toggle('iguf-filter-active', other === btn);
      }
      applyFilters();
    });
  }
}
```

- [ ] **Step 6: Create `src/core/index.js`**

```js
import { buildUI, destroy } from './ui.js';
import { updateStatus } from './dom.js';

export function launch() {
  destroy();
  buildUI();
  updateStatus('Click Scan following to load your list.');
}
```

- [ ] **Step 7: Create `src/console/entry.js`**

```js
import { launch } from '../core/index.js';

launch();
```

- [ ] **Step 8: Verify the console entry bundles cleanly (import graph + syntax gate)**

Run: `npx esbuild src/console/entry.js --bundle --format=iife --target=es2020 --outfile=/dev/null --log-level=warning`
Expected: exit code 0, no output. Any unresolved import, cycle error, or syntax error fails here.

- [ ] **Step 9: Delete the old monolith source now that the code lives in `src/`**

The console output files are regenerated in Task 4; the hand-written monolith is fully superseded.

Run: `git rm instagram-unfollower.js` (leave `instagram-unfollower.min.js` in place until Task 4 regenerates both).
Expected: staged deletion.

- [ ] **Step 10: Commit**

```bash
git add src/core src/console
git commit -m "refactor: split console script into browser core modules"
```

---

### Task 4: Build the console files from the shared core

Rewrites `build.mjs` so `node build.mjs console` regenerates the two paste-able console files from `src/console/entry.js`. Verified by a real load in an Instagram console.

**Files:**
- Modify: `build.mjs` (full rewrite — content below)
- Regenerate: `instagram-unfollower.js`, `instagram-unfollower.min.js`

**Interfaces:**
- Consumes: `src/console/entry.js` (Task 3).
- Produces: `node build.mjs console` writes `instagram-unfollower.js` (bundled, readable IIFE) and `instagram-unfollower.min.js` (minified, single line with banner). `node build.mjs` (no arg) will additionally build extensions in Task 6 — this task only needs the console path working, but write the full dispatcher now.

- [ ] **Step 1: Rewrite `build.mjs`**

```js
/**
 * Builds the copy-paste console files and the Chrome/Firefox extension
 * packages from the shared core in src/.
 *
 *   node build.mjs           -> console files + dist/chrome + dist/firefox + zips
 *   node build.mjs console   -> console files only
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync, readFileSync, mkdirSync, rmSync, copyFileSync } from 'node:fs';

const CONSOLE_SRC = 'src/console/entry.js';
const CONTENT_SRC = 'src/extension/content.js';
const CONSOLE_OUT = 'instagram-unfollower.js';
const CONSOLE_MIN_OUT = 'instagram-unfollower.min.js';
const BANNER = '/* Instagram Bulk Unfollower - minified copy-paste console script */';

function bundle(entry, { minify }) {
  const args = [
    entry, '--bundle', '--format=iife', '--target=es2020',
    '--charset=utf8', '--log-level=warning',
  ];
  if (minify) args.push('--minify');
  return execFileSync('esbuild', args, { encoding: 'utf8' });
}

function buildConsole() {
  writeFileSync(CONSOLE_OUT, bundle(CONSOLE_SRC, { minify: false }));

  const minified = bundle(CONSOLE_SRC, { minify: true });
  // esbuild emits the program on one line, but any leftover newline sits inside
  // a template literal (the CSS block, the modal markup). Neither is
  // whitespace-sensitive, so collapsing keeps the single line the paste flow wants.
  const oneLine = minified.replace(/\s*\n\s*/g, ' ').trim();
  writeFileSync(CONSOLE_MIN_OUT, `${BANNER}\n${oneLine}\n`);

  console.log(`${CONSOLE_OUT}: ${readFileSync(CONSOLE_OUT).length} bytes`);
  console.log(`${CONSOLE_MIN_OUT}: ${readFileSync(CONSOLE_MIN_OUT).length} bytes`);
}

function buildExtension(target) {
  const outDir = `dist/${target}`;
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  writeFileSync(`${outDir}/content.js`, bundle(CONTENT_SRC, { minify: false }));
  copyFileSync('src/extension/background.js', `${outDir}/background.js`);
  copyFileSync(`src/extension/manifest.${target}.json`, `${outDir}/manifest.json`);

  const zipName = `ig-unfollow-${target}.zip`;
  rmSync(`dist/${zipName}`, { force: true });
  execFileSync('zip', ['-r', `../${zipName}`, '.'], { cwd: outDir, stdio: 'inherit' });
  console.log(`dist/${target}/ + dist/${zipName}`);
}

mkdirSync('dist', { recursive: true });

const arg = process.argv[2];
if (arg === 'console') {
  buildConsole();
} else {
  buildConsole();
  buildExtension('chrome');
  buildExtension('firefox');
}
```

- [ ] **Step 2: Build the console files**

Run: `npm run build:console`
Expected: writes both files and prints their byte sizes. (`node build.mjs console` skips the extension path, which needs Task 5's files.)

- [ ] **Step 3: Functional smoke test in a real Instagram console**

Do this manually — there is no automated harness for the live Instagram API.
1. Log in at `https://www.instagram.com/` in a desktop browser.
2. Open DevTools → Console. Paste the full contents of `instagram-unfollower.js` and press Enter.
3. Verify: the modal titled "Instagram Bulk Unfollower" appears.
4. Click **Scan following**. Verify the status cycles through "Scanning following…/followers…" and the list populates with rows; mutuals show a green "follows you" badge and start checked.
5. Click the **Doesn't follow me** filter, type in search — verify the list filters live.
6. Verify **Start unfollow** enables after a scan. (Do not run a real unfollow unless you intend to; if you do, confirm the first delay is ~4s and cancel works.)
7. Repeat once with `instagram-unfollower.min.js` to confirm the minified paste also runs.

Expected: all UI behaviors match the pre-refactor script.

- [ ] **Step 4: Commit**

```bash
git add build.mjs instagram-unfollower.js instagram-unfollower.min.js
git commit -m "build: generate console files from shared core"
```

---

### Task 5: Extension content script, background worker, and manifests

**Files:**
- Create: `src/extension/content.js`
- Create: `src/extension/background.js`
- Create: `src/extension/manifest.chrome.json`
- Create: `src/extension/manifest.firefox.json`

**Interfaces:**
- Consumes: `launch()` from `src/core/index.js` (Task 3).
- Produces: `content.js` (bundled in Task 6) that, when injected into an `instagram.com` tab, opens the modal and is safe to re-inject. `background.js` that injects `content.js` into the active tab on toolbar-icon click. Two MV3 manifests differing only in the background declaration and Firefox's `browser_specific_settings`.

- [ ] **Step 1: Create `src/extension/content.js`**

Re-injection (clicking the icon again) runs this file again in the same content-script world, so guard on a window flag and reuse the stored `launch` to re-open the modal instead of stacking state.

```js
import { launch } from '../core/index.js';

if (window.__IG_UNFOLLOW__) {
  window.__IG_UNFOLLOW__.launch();
} else {
  window.__IG_UNFOLLOW__ = { launch };
  launch();
}
```

- [ ] **Step 2: Create `src/extension/background.js`**

Plain script (no imports — copied as-is by the build, not bundled). Works in both browsers via the `browser`/`chrome` fallback; MV3 `scripting.executeScript` and `action.onClicked` are promise-based in both. On the icon click, `activeTab` grants access to the active tab (including its URL) without a broad `tabs` permission.

```js
const ext = globalThis.browser || globalThis.chrome;

ext.action.onClicked.addListener(async (tab) => {
  if (!tab || !tab.id) return;

  const url = tab.url || '';
  if (!/^https:\/\/(www\.)?instagram\.com\//.test(url)) {
    // Not on Instagram — open it so the user can log in, then click again.
    await ext.tabs.create({ url: 'https://www.instagram.com/' });
    return;
  }

  try {
    await ext.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
  } catch (err) {
    console.error('[ig-unfollower] injection failed:', err);
  }
});
```

- [ ] **Step 3: Create `src/extension/manifest.chrome.json`**

```json
{
  "manifest_version": 3,
  "name": "Instagram Bulk Unfollower",
  "version": "1.0.0",
  "description": "Review who you follow and bulk-unfollow with human-like pacing. Runs only on instagram.com; no data leaves your browser.",
  "permissions": ["scripting", "activeTab"],
  "host_permissions": ["https://www.instagram.com/*"],
  "background": { "service_worker": "background.js" },
  "action": { "default_title": "Instagram Bulk Unfollower" }
}
```

- [ ] **Step 4: Create `src/extension/manifest.firefox.json`**

Firefox MV3 uses an event-page `background.scripts` (not `service_worker`) and requires a `gecko` id.

```json
{
  "manifest_version": 3,
  "name": "Instagram Bulk Unfollower",
  "version": "1.0.0",
  "description": "Review who you follow and bulk-unfollow with human-like pacing. Runs only on instagram.com; no data leaves your browser.",
  "permissions": ["scripting", "activeTab"],
  "host_permissions": ["https://www.instagram.com/*"],
  "background": { "scripts": ["background.js"] },
  "action": { "default_title": "Instagram Bulk Unfollower" },
  "browser_specific_settings": {
    "gecko": { "id": "ig-unfollow@austinsonger", "strict_min_version": "115.0" }
  }
}
```

- [ ] **Step 5: Verify both manifests are valid JSON and the content entry bundles**

Run:
```bash
node -e "JSON.parse(require('fs').readFileSync('src/extension/manifest.chrome.json','utf8')); JSON.parse(require('fs').readFileSync('src/extension/manifest.firefox.json','utf8')); console.log('manifests OK')"
npx esbuild src/extension/content.js --bundle --format=iife --target=es2020 --outfile=/dev/null --log-level=warning
```
Expected: prints `manifests OK`; esbuild exits 0.

- [ ] **Step 6: Commit**

```bash
git add src/extension
git commit -m "feat: add extension content script, background worker, and MV3 manifests"
```

---

### Task 6: Build extension packages and verify load in both browsers

Runs the full `build.mjs`, then loads each package unpacked/temporary to confirm the icon-click flow works end to end.

**Files:**
- Uses: `build.mjs` (Task 4, already handles the extension path).
- Produces: `dist/chrome/`, `dist/firefox/`, `dist/ig-unfollow-chrome.zip`, `dist/ig-unfollow-firefox.zip`.

**Interfaces:**
- Consumes: everything from Tasks 3–5.
- Produces: loadable extension folders and zips.

- [ ] **Step 1: Run the full build**

Run: `npm run build`
Expected output includes the console byte sizes and, for each target, `dist/<target>/ + dist/ig-unfollow-<target>.zip`.

- [ ] **Step 2: Verify the build outputs exist and are well-formed**

Run:
```bash
ls -1 dist/chrome dist/firefox dist/ig-unfollow-chrome.zip dist/ig-unfollow-firefox.zip
node -e "JSON.parse(require('fs').readFileSync('dist/chrome/manifest.json','utf8')); JSON.parse(require('fs').readFileSync('dist/firefox/manifest.json','utf8')); console.log('dist manifests OK')"
```
Expected: each `dist/<target>/` lists `background.js`, `content.js`, `manifest.json`; both zips exist; prints `dist manifests OK`.

- [ ] **Step 3: Manual verification in Chrome**

1. Open `chrome://extensions`, enable **Developer mode**.
2. Click **Load unpacked**, select `dist/chrome/`.
3. Confirm no manifest/service-worker errors are shown on the card. Click the service-worker link and confirm the console is clean.
4. Open `https://www.instagram.com/` (logged in). Click the extension's toolbar icon.
5. Verify the modal appears. Run the same scan/filter checks as Task 4 Step 3.
6. Click the toolbar icon again — verify the modal re-opens without stacking or errors.

- [ ] **Step 4: Manual verification in Firefox**

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…**, select `dist/firefox/manifest.json`.
3. Confirm it loads without manifest errors (check the "Inspect" console for the background).
4. Open `https://www.instagram.com/` (logged in). Click the toolbar icon (pin it from the overflow if needed).
5. Verify the modal appears and scan/filter behave as in Chrome.

- [ ] **Step 5: Commit**

Only source and generated console files are tracked; `dist/` is gitignored, so this commits nothing new unless the build touched tracked files. Skip if `git status` is clean.

```bash
git status
# if instagram-unfollower.* changed from the full build, then:
git add instagram-unfollower.js instagram-unfollower.min.js
git commit -m "build: refresh console artifacts from full build"
```

---

### Task 7: Update documentation

**Files:**
- Modify: `README.md`
- Modify: `SPEC.md`

**Interfaces:** none (docs only).

- [ ] **Step 1: Add an extension section to `README.md`**

Insert after the existing "How to use" (console) section:

```markdown
## Install as a browser extension

The extension adds a toolbar button that opens the same tool on Instagram — no console pasting.

### Build

```bash
npm install     # first time only (installs esbuild)
npm run build   # writes dist/chrome/ and dist/firefox/ plus sideload zips
```

### Chrome / Edge / Brave

1. Go to `chrome://extensions`, turn on **Developer mode**.
2. Click **Load unpacked** and select `dist/chrome/`.
3. Open Instagram (logged in) and click the toolbar icon.

### Firefox

1. Go to `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select `dist/firefox/manifest.json`.
   (Temporary add-ons are removed when Firefox restarts.)
3. Open Instagram (logged in) and click the toolbar icon.

The extension requests access only to `instagram.com` and injects the tool
into the active tab when you click the icon. It sends no data anywhere.
```

- [ ] **Step 2: Update `SPEC.md`**

- In §5 "File Structure", replace the old four-file tree with the layout from this plan's File Structure section (src/core, src/console, src/extension, tests, dist, generated console files).
- Add a short subsection **§4.7 Extension packaging**: MV3 for Chrome (`background.service_worker`) and Firefox (`background.scripts` + `browser_specific_settings.gecko`); toolbar-icon click triggers `scripting.executeScript` of the bundled content script into the active `instagram.com` tab; permissions `scripting`, `activeTab`, host `https://www.instagram.com/*`; one shared core builds both the console files and the extension bundles.
- Add to §6 Acceptance Criteria:
  - `- [ ] Clicking the toolbar icon on instagram.com opens the modal in Chrome.`
  - `- [ ] Clicking the toolbar icon on instagram.com opens the modal in Firefox.`
  - `- [ ] npm run build produces dist/chrome, dist/firefox, and both sideload zips.`
  - `- [ ] Pure logic (pacing rotation, follower diff, filtering) is covered by npm test.`

- [ ] **Step 3: Commit**

```bash
git add README.md SPEC.md
git commit -m "docs: document extension build and install for Chrome and Firefox"
```

---

## Notes & deferred items

- **Icons:** the manifests intentionally omit `icons`/`default_icon`; browsers show a generated placeholder, and the extension loads and functions without them. Add real PNG icons (16/48/128) plus `"icons"` and `"action.default_icon"` before any store submission. Store submission (Chrome Web Store, Firefox AMO) is out of scope for this plan — the chosen path is unpacked/temporary sideloading via the zips.
- **Re-injection during a run:** the content-script world persists across icon clicks, so `state` survives a re-open. Clicking the icon mid-run re-opens the existing modal rather than starting a second run; it does not interrupt the in-flight loop. This is acceptable for v1.
- **Export/import JSON** (SPEC §4.4) is described in the spec but not implemented in the current script; this plan preserves current behavior and does not add it. Track separately if wanted.

## Self-Review

- **Spec coverage:** Timing constants and pacing (§1, §4.3) → carried verbatim in `config.js`/`pacing.js` with tests (Task 1). Following/followers collection and non-follower diff (§4.2, README) → `api.js` + `accounts.js` with tests (Tasks 2–3). UI requirements (§4.5) → `ui.js` moved verbatim (Task 3). Safety/no-exfiltration (§4.6) → Global Constraints + manifest scoped to instagram.com (Task 5). New extension goal → Tasks 5–6. Docs → Task 7. Export/import (§4.4) explicitly deferred (matches current code, which lacks it).
- **Placeholder scan:** the only "move verbatim" references are the large `createStyles` CSS and `buildUI` markup, cited by exact line numbers in the existing tracked file — concrete, not TODOs. All logic changes are shown in full.
- **Type consistency:** `launch`, `collectAccounts`, `unfollowAccount`, `runUnfollow`, `applyFilters`, `computeBatchPause`, `computeAccounts`, `initialWhitelist`, `filterAccounts`, `updateControls`, `state` are used with identical names/signatures across Tasks 1–6.
