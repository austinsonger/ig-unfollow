# Instagram Bulk Unfollower — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build a single-file browser-console script that scans Instagram’s Following list, lets the user whitelist accounts, and bulk-unfollows the rest with paced delays and a randomized post-30-minute batch-pause rotation.

**Architecture:** One self-contained IIFE in `instagram-unfollower.js` injected via the DevTools console. It relies on semantic DOM selectors (`[role="dialog"]`, `a[href^="/"]`, button text matching) to survive Instagram’s obfuscated class names. State is kept in memory; no external network calls or persistence. Timing logic has two phases: a fixed 30 s pause for the first 30 minutes of runtime, then a shuffled rotation of 4/5/6/7 minute pauses after every 5 unfollows.

**Tech Stack:** Vanilla JavaScript (ES6+), browser DOM APIs, no dependencies, no build step.

---

## Skills & References

- @writing-plans — plan structure and execution handoff.
- @security-review — user warnings, ToS notice, and local-only data handling.
- @frontend-dev-guidelines — minimal DOM manipulation patterns and event handling.

---

### Task 1: Create project skeleton

**Files:**
- Create: `instagram-unfollower.js`
- Modify: `README.md` (if it exists later; skip for now)

**Step 1: Add file header and IIFE scaffold**

Create `instagram-unfollower.js` with the following content:

```javascript
/**
 * Instagram Bulk Unfollower — Browser Console Script
 *
 * 1. Navigate to https://www.instagram.com/YOUR_USERNAME/following/
 * 2. Open DevTools → Console.
 * 3. Paste this entire script and press Enter.
 * 4. Use the modal to whitelist accounts, then click Start.
 *
 * WARNING: Instagram's Terms of Service discourage automation. Use slowly and
 * at your own risk. This script runs entirely in your browser; no data is sent
 * anywhere.
 */
(function () {
  'use strict';

  // Configuration
  const CONFIG = {
    DELAY_BETWEEN_MS: 4000,
    PAUSE_AFTER_EVERY: 5,
    INITIAL_PAUSE_DURATION_MS: 30000,
    RANDOM_PAUSE_MINUTES: [4, 5, 6, 7],
    RANDOM_PHASE_START_MINUTES: 30,
    SCROLL_INTERVAL_MS: 800,
    MAX_EMPTY_SCROLLS: 3,
    POST_CLICK_WAIT_MS: 500,
  };

  const state = {
    accounts: [],
    whitelist: new Set(),
    filtered: [],
    isRunning: false,
    isPaused: false,
    cancelRequested: false,
    unfollowedCount: 0,
    startTime: null,
    status: 'idle',
    pauseQueue: [],
  };

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // TODO: implement remaining functions in following tasks

  // Remove any existing instance and boot
  destroy();
  buildUI();
  updateStatus('Open your Following list, then click Scan following.');
})();
```

**Step 2: Verify file exists**

Run: `ls -la instagram-unfollower.js`

Expected: file is listed with non-zero size.

**Step 3: Commit**

```bash
git add instagram-unfollower.js
git commit -m "chore: scaffold instagram-unfollower.js"
```

---

### Task 2: Implement DOM helpers

**Files:**
- Modify: `instagram-unfollower.js`

**Step 1: Add selector and dialog helpers**

Insert after the `sleep` utility:

```javascript
/* ---------- DOM helpers ---------- */

function $(selector, root = document) {
  return root.querySelector(selector);
}

function $$(selector, root = document) {
  return Array.from(root.querySelectorAll(selector));
}

function findFollowingDialog() {
  const dialogs = $$('[role="dialog"]');
  for (const dialog of dialogs) {
    const text = (dialog.innerText || dialog.textContent || '').toLowerCase();
    if (text.includes('following')) return dialog;
  }
  return null;
}

function findScrollableContainer(dialog) {
  const candidates = dialog.querySelectorAll('*');
  for (const el of candidates) {
    if (el.scrollHeight > el.clientHeight + 10) return el;
  }
  return dialog;
}

function findButtonByText(root, texts) {
  const buttons = root.querySelectorAll('button');
  const targets = texts.map((t) => t.toLowerCase());
  for (const btn of buttons) {
    const text = (btn.innerText || btn.textContent || '').trim().toLowerCase();
    if (targets.includes(text)) return btn;
  }
  return null;
}
```

**Step 2: Verify syntax**

Run: `node --check instagram-unfollower.js`

Expected: `node --check` passes (it ignores browser globals; if it errors on `document`, wrap the file contents temporarily or use a linter that tolerates browser globals).

Alternative verification: open the file in VS Code and confirm no syntax errors.

**Step 3: Commit**

```bash
git add instagram-unfollower.js
git commit -m "feat: add DOM selector helpers"
```

---

### Task 3: Implement account row parsing and collection

**Files:**
- Modify: `instagram-unfollower.js`

**Step 1: Add row parsing**

Insert after DOM helpers:

```javascript
function findAccountRows(dialog) {
  const links = dialog.querySelectorAll('a[href^="/"]');
  const rows = [];
  for (const link of links) {
    const href = link.getAttribute('href') || '';
    if (!/^\/[A-Za-z0-9_.]{1,30}\/?$/.test(href)) continue;

    let row = link.parentElement;
    let depth = 0;
    while (row && row !== dialog && depth < 12) {
      if (row.querySelector('button')) break;
      row = row.parentElement;
      depth++;
    }
    if (row && row !== dialog && !rows.includes(row)) rows.push(row);
  }
  return rows;
}

function parseAccountRow(row) {
  const link = row.querySelector('a[href^="/"]');
  if (!link) return null;

  const href = link.getAttribute('href') || '';
  const username = href.replace(/^\/|\/$/g, '');
  if (!username) return null;

  const img = row.querySelector('img');
  const avatar = img ? img.src : '';

  const spans = $$(link.tagName === 'SPAN' ? 'span' : 'span, div', row);
  let displayName = '';
  for (const el of spans) {
    const txt = (el.innerText || el.textContent || '').trim();
    if (txt && txt !== username && txt.length < 60) {
      displayName = txt;
      break;
    }
  }

  return { username, displayName, avatar, element: row };
}
```

**Step 2: Add collection function**

Insert after parsing helpers:

```javascript
async function collectAccounts() {
  updateStatus('Scanning your Following list…');

  const dialog = findFollowingDialog();
  if (!dialog) {
    throw new Error(
      'Could not find the Following dialog. Open your profile, click "Following", then run this script.'
    );
  }

  const container = findScrollableContainer(dialog);
  let emptyScrolls = 0;
  let previousCount = 0;
  const seen = new Set();

  while (emptyScrolls < CONFIG.MAX_EMPTY_SCROLLS) {
    const rows = findAccountRows(dialog);
    let added = 0;
    for (const row of rows) {
      const account = parseAccountRow(row);
      if (account && !seen.has(account.username)) {
        seen.add(account.username);
        state.accounts.push(account);
        added++;
      }
    }

    if (state.accounts.length === previousCount && added === 0) {
      emptyScrolls++;
    } else {
      emptyScrolls = 0;
      previousCount = state.accounts.length;
    }

    container.scrollTop = container.scrollHeight;
    await sleep(CONFIG.SCROLL_INTERVAL_MS);
  }

  state.accounts.sort((a, b) => a.username.localeCompare(b.username));
  state.accounts.forEach((a) => state.whitelist.add(a.username));
  state.filtered = [...state.accounts];
}
```

**Step 3: Verify with manual test**

Manual test procedure (must be done in a browser on Instagram):
1. Open `instagram.com/<your-username>/following/`.
2. Paste the current script into the console.
3. Confirm no syntax errors and that `collectAccounts` is defined in the IIFE scope.

Expected: no console errors from parsing/collection functions.

**Step 4: Commit**

```bash
git add instagram-unfollower.js
git commit -m "feat: collect accounts from Following dialog"
```

---

### Task 4: Implement unfollow action and timing logic

**Files:**
- Modify: `instagram-unfollower.js`

**Step 1: Add single-account unfollow**

Insert after collection:

```javascript
/* ---------- Unfollow logic ---------- */

async function unfollowAccount(account) {
  if (!account.element || !document.body.contains(account.element)) {
    const dialog = findFollowingDialog();
    if (!dialog) throw new Error('Following dialog disappeared.');
    const rows = findAccountRows(dialog);
    const refreshed = rows
      .map(parseAccountRow)
      .find((a) => a && a.username === account.username);
    if (!refreshed) throw new Error('Account row no longer visible.');
    account.element = refreshed.element;
  }

  const followingBtn = findButtonByText(account.element, ['Following']);
  if (!followingBtn) {
    const followBtn = findButtonByText(account.element, ['Follow', 'Follow Back']);
    if (followBtn) return { skipped: true, reason: 'already not following' };
    throw new Error('Could not find Following button.');
  }

  followingBtn.click();
  await sleep(CONFIG.POST_CLICK_WAIT_MS);

  let unfollowBtn = findButtonByText(document.body, ['Unfollow']);
  for (let i = 0; i < 5 && !unfollowBtn; i++) {
    await sleep(200);
    unfollowBtn = findButtonByText(document.body, ['Unfollow']);
  }

  if (!unfollowBtn) {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    throw new Error('Unfollow confirmation button not found.');
  }

  unfollowBtn.click();
  await sleep(CONFIG.POST_CLICK_WAIT_MS);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  return { skipped: false };
}
```

**Step 2: Add randomized batch-pause helper**

Insert after `unfollowAccount`:

```javascript
function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function getBatchPauseDuration() {
  const elapsedMin = state.startTime
    ? (Date.now() - state.startTime) / 60000
    : 0;

  if (elapsedMin < CONFIG.RANDOM_PHASE_START_MINUTES) {
    return CONFIG.INITIAL_PAUSE_DURATION_MS;
  }

  if (state.pauseQueue.length === 0) {
    state.pauseQueue = shuffleArray(CONFIG.RANDOM_PAUSE_MINUTES).map((m) => m * 60000);
  }
  return state.pauseQueue.shift();
}
```

**Step 3: Add run loop**

Insert after pause helper:

```javascript
async function runUnfollow() {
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
      if (
        state.unfollowedCount > 0 &&
        state.unfollowedCount % CONFIG.PAUSE_AFTER_EVERY === 0
      ) {
        const pauseMs = getBatchPauseDuration();
        updateStatus(
          `Pausing ${(pauseMs / 60000).toFixed(1)}m after ${CONFIG.PAUSE_AFTER_EVERY} unfollows…`
        );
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

**Step 4: Verify syntax**

Run: `node --check instagram-unfollower.js` (tolerating browser globals).

Expected: no syntax errors.

**Step 5: Commit**

```bash
git add instagram-unfollower.js
git commit -m "feat: implement unfollow action and phased timing"
```

---

### Task 5: Build the modal UI

**Files:**
- Modify: `instagram-unfollower.js`

**Step 1: Add style injection**

Insert before the `/* ---------- Entry ---------- */` placeholder:

```javascript
/* ---------- UI ---------- */

function createStyles() {
  const style = document.createElement('style');
  style.textContent = `
    #ig-unfollow-overlay {
      position: fixed;
      inset: 0;
      background: rgba(0,0,0,0.75);
      z-index: 99999;
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    }
    #ig-unfollow-modal {
      background: #fff;
      color: #262626;
      width: 480px;
      max-width: 90vw;
      max-height: 85vh;
      border-radius: 12px;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      box-shadow: 0 10px 40px rgba(0,0,0,0.35);
    }
    .iguf-dark #ig-unfollow-modal { background: #1c1c1c; color: #f5f5f5; }
    #ig-unfollow-header {
      padding: 16px 20px;
      border-bottom: 1px solid #dbdbdb;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .iguf-dark #ig-unfollow-header { border-color: #333; }
    #ig-unfollow-header h2 { margin: 0; font-size: 18px; }
    #ig-unfollow-close {
      background: none;
      border: none;
      font-size: 22px;
      cursor: pointer;
      color: inherit;
    }
    #ig-unfollow-body {
      padding: 16px 20px;
      overflow-y: auto;
      flex: 1;
    }
    #ig-unfollow-search {
      width: 100%;
      padding: 10px 12px;
      border: 1px solid #dbdbdb;
      border-radius: 8px;
      margin-bottom: 12px;
      font-size: 14px;
      box-sizing: border-box;
    }
    .iguf-dark #ig-unfollow-search { background: #262626; border-color: #444; color: #f5f5f5; }
    #ig-unfollow-actions {
      display: flex;
      gap: 8px;
      margin-bottom: 12px;
      flex-wrap: wrap;
    }
    #ig-unfollow-actions button {
      padding: 6px 12px;
      border: 1px solid #dbdbdb;
      background: #fafafa;
      border-radius: 6px;
      cursor: pointer;
      font-size: 13px;
    }
    .iguf-dark #ig-unfollow-actions button { background: #262626; border-color: #444; color: #f5f5f5; }
    #ig-unfollow-list {
      max-height: 40vh;
      overflow-y: auto;
      border: 1px solid #dbdbdb;
      border-radius: 8px;
    }
    .iguf-dark #ig-unfollow-list { border-color: #444; }
    .iguf-account {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 12px;
      border-bottom: 1px solid #efefef;
      cursor: pointer;
    }
    .iguf-dark .iguf-account { border-color: #333; }
    .iguf-account:last-child { border-bottom: none; }
    .iguf-account:hover { background: #fafafa; }
    .iguf-dark .iguf-account:hover { background: #262626; }
    .iguf-account img {
      width: 36px;
      height: 36px;
      border-radius: 50%;
      object-fit: cover;
    }
    .iguf-account input { margin-left: auto; width: 18px; height: 18px; }
    .iguf-info { display: flex; flex-direction: column; }
    .iguf-username { font-weight: 600; font-size: 14px; }
    .iguf-name { font-size: 12px; color: #8e8e8e; }
    #ig-unfollow-footer {
      padding: 14px 20px;
      border-top: 1px solid #dbdbdb;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .iguf-dark #ig-unfollow-footer { border-color: #333; }
    #ig-unfollow-status { font-size: 13px; color: #8e8e8e; min-height: 18px; }
    #ig-unfollow-progress-bg {
      height: 6px;
      background: #efefef;
      border-radius: 3px;
      overflow: hidden;
      display: none;
    }
    #ig-unfollow-progress-fill {
      height: 100%;
      width: 0%;
      background: #0095f6;
      transition: width 0.3s ease;
    }
    #ig-unfollow-controls {
      display: flex;
      gap: 10px;
      justify-content: flex-end;
    }
    #ig-unfollow-controls button {
      padding: 8px 16px;
      border: none;
      border-radius: 8px;
      cursor: pointer;
      font-weight: 600;
      font-size: 14px;
    }
    .iguf-btn-primary { background: #0095f6; color: #fff; }
    .iguf-btn-secondary { background: #efefef; color: #262626; }
    .iguf-btn-danger { background: #ed4956; color: #fff; }
    .iguf-btn-primary:disabled, .iguf-btn-danger:disabled { opacity: 0.5; cursor: not-allowed; }
    #ig-unfollow-log {
      max-height: 80px;
      overflow-y: auto;
      font-size: 12px;
      color: #ed4956;
      white-space: pre-wrap;
    }
  `;
  return style;
}
```

**Step 2: Add modal markup builder**

Insert after `createStyles`:

```javascript
function buildUI() {
  const overlay = document.createElement('div');
  overlay.id = 'ig-unfollow-overlay';
  if (document.documentElement.classList.contains('dark')) overlay.classList.add('iguf-dark');

  overlay.innerHTML = `
    <div id="ig-unfollow-modal">
      <div id="ig-unfollow-header">
        <h2>Instagram Bulk Unfollower</h2>
        <button id="ig-unfollow-close">×</button>
      </div>
      <div id="ig-unfollow-body">
        <div style="font-size:13px;color:#ed4956;margin-bottom:10px;">
          ⚠️ Instagram may limit or flag automated actions. Use at your own risk.
        </div>
        <input id="ig-unfollow-search" type="text" placeholder="Search accounts…" />
        <div id="ig-unfollow-actions">
          <button id="ig-unfollow-select-all">Select all</button>
          <button id="ig-unfollow-deselect-all">Deselect all</button>
          <button id="ig-unfollow-invert">Invert</button>
        </div>
        <div id="ig-unfollow-list"><div style="padding:20px;text-align:center;color:#8e8e8e;">Click "Scan following" to begin.</div></div>
      </div>
      <div id="ig-unfollow-footer">
        <div id="ig-unfollow-status">Ready.</div>
        <div id="ig-unfollow-progress-bg"><div id="ig-unfollow-progress-fill"></div></div>
        <div id="ig-unfollow-controls">
          <button id="ig-unfollow-scan" class="iguf-btn-secondary">Scan following</button>
          <button id="ig-unfollow-start" class="iguf-btn-primary" disabled>Start unfollow</button>
          <button id="ig-unfollow-pause" class="iguf-btn-secondary" disabled>Pause</button>
          <button id="ig-unfollow-cancel" class="iguf-btn-danger" disabled>Cancel</button>
        </div>
        <div id="ig-unfollow-log"></div>
      </div>
    </div>
  `;

  document.body.appendChild(createStyles());
  document.body.appendChild(overlay);

  bindEvents();
}
```

**Step 3: Add destroy helper**

Insert after `buildUI`:

```javascript
function destroy() {
  const overlay = $('#ig-unfollow-overlay');
  if (overlay) overlay.remove();
}
```

**Step 4: Commit**

```bash
git add instagram-unfollower.js
git commit -m "feat: add modal UI markup and styles"
```

---

### Task 6: Wire up events, list rendering, and controls

**Files:**
- Modify: `instagram-unfollower.js`

**Step 1: Add list rendering helpers**

Insert after `destroy`:

```javascript
function renderList() {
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
        <span class="iguf-username">${escapeHtml(account.username)}</span>
        <span class="iguf-name">${escapeHtml(account.displayName)}</span>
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

function toggleAccount(username, keep) {
  if (keep) state.whitelist.add(username);
  else state.whitelist.delete(username);
  updateCount();
}

function setAll(value) {
  state.accounts.forEach((a) => {
    if (value) state.whitelist.add(a.username);
    else state.whitelist.delete(a.username);
  });
  renderList();
  updateCount();
}

function invertSelection() {
  state.accounts.forEach((a) => {
    if (state.whitelist.has(a.username)) state.whitelist.delete(a.username);
    else state.whitelist.add(a.username);
  });
  renderList();
  updateCount();
}
```

**Step 2: Add status/progress helpers**

Insert after list rendering:

```javascript
function updateCount() {
  const kept = state.whitelist.size;
  const total = state.accounts.length;
  updateStatus(`${kept} kept / ${total - kept} to unfollow / ${total} total`);
}

function updateStatus(text) {
  state.status = text;
  const el = $('#ig-unfollow-status');
  if (el) el.textContent = text;
}

function updateProgress(done, total) {
  const bg = $('#ig-unfollow-progress-bg');
  const fill = $('#ig-unfollow-progress-fill');
  if (!bg || !fill) return;
  bg.style.display = 'block';
  fill.style.width = total ? `${(done / total) * 100}%` : '0%';
}

function updateControls() {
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

function log(message) {
  const el = $('#ig-unfollow-log');
  if (el) el.textContent += message + '\n';
  console.log('[ig-unfollower]', message);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
```

**Step 3: Add event binding**

Insert after helpers:

```javascript
function bindEvents() {
  $('#ig-unfollow-close').addEventListener('click', destroy);
  $('#ig-unfollow-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'ig-unfollow-overlay') destroy();
  });

  $('#ig-unfollow-scan').addEventListener('click', async () => {
    try {
      $('#ig-unfollow-scan').disabled = true;
      await collectAccounts();
      renderList();
      updateStatus(`Found ${state.accounts.length} accounts. Checked = keep following.`);
      $('#ig-unfollow-start').disabled = state.accounts.length === 0;
    } catch (err) {
      updateStatus(`Error: ${err.message}`);
      console.error('[ig-unfollower]', err);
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
    const q = e.target.value.toLowerCase();
    state.filtered = state.accounts.filter(
      (a) =>
        a.username.toLowerCase().includes(q) ||
        (a.displayName && a.displayName.toLowerCase().includes(q))
    );
    renderList();
  });
}
```

**Step 4: Verify syntax**

Run: `node --check instagram-unfollower.js`

Expected: no syntax errors.

**Step 5: Commit**

```bash
git add instagram-unfollower.js
git commit -m "feat: wire up UI events, list rendering, and controls"
```

---

### Task 7: Add usage instructions and safety documentation

**Files:**
- Create: `README.md`

**Step 1: Write README**

Create `README.md`:

```markdown
# Instagram Bulk Unfollower

A single-file browser console script for reviewing and bulk-unfollowing Instagram accounts.

## ⚠️ Warning

Instagram’s Terms of Service discourage automated actions. Using this script may trigger rate limits or account review. Run it slowly, keep the tab active, and use at your own risk. This script does not send any data outside your browser.

## How to use

1. Open Instagram in a desktop browser.
2. Go to your profile and click **Following** (`https://www.instagram.com/YOUR_USERNAME/following/`).
3. Open DevTools (F12) → **Console**.
4. Copy the contents of `instagram-unfollower.js` and paste it into the console, then press Enter.
5. In the modal that appears, click **Scan following**.
6. Review the list. Checked accounts will be **kept**; unchecked accounts will be **unfollowed**.
7. Click **Start unfollow**.

## Timing behavior

- 4 seconds between each unfollow.
- For the first 30 minutes of runtime: 30 seconds pause after every 5 unfollows.
- After 30 minutes of runtime: pauses rotate randomly through 4, 5, 6, and 7 minutes after every 5 unfollows.

You can pause, resume, or cancel at any time.
```

**Step 2: Commit**

```bash
git add README.md
git commit -m "docs: add usage and safety instructions"
```

---

### Task 8: Final review and manual verification

**Files:**
- Review: `instagram-unfollower.js`
- Review: `README.md`
- Review: `SPEC.md`

**Step 1: Check consistency across files**

Run:

```bash
grep -n "RANDOM_PAUSE_MINUTES" instagram-unfollower.js
```

Expected output: at least the `CONFIG` definition and the `shuffleArray` usage.

Run:

```bash
grep -n "RANDOM_PHASE_START_MINUTES" instagram-unfollower.js
```

Expected output: `CONFIG` definition and `getBatchPauseDuration` usage.

**Step 2: Manual end-to-end test on Instagram**

1. Open `instagram.com/<your-username>/following/` in Chrome/Edge/Firefox.
2. Paste the full `instagram-unfollower.js` into the console.
3. Confirm the modal opens.
4. Click **Scan following** and confirm accounts load.
5. Uncheck a small number of test accounts you are willing to unfollow.
6. Click **Start unfollow**.
7. Confirm:
   - Each unfollow is ~4 seconds apart.
   - After 5 unfollows, the first pause is ~30 seconds.
   - Progress bar and status text update.
   - Pause/Resume and Cancel work.

> Note: validating the post-30-minute random rotation requires either waiting 30 minutes or temporarily lowering `RANDOM_PHASE_START_MINUTES` to `0` for testing, then reverting.

**Step 3: Revert any test-only config changes**

Ensure `RANDOM_PHASE_START_MINUTES` is back to `30` before final commit.

**Step 4: Final commit**

```bash
git add -A
git commit -m "feat: instagram bulk unfollower v1 ready for manual testing"
```

---

## Plan complete and saved to `docs/plans/2026-07-27-instagram-bulk-unfollower.md`.

**Execution options:**

1. **Subagent-Driven (this session)** — I dispatch a fresh subagent per task, review between tasks, and iterate quickly.
2. **Parallel Session (separate)** — Open a new session with `superpowers:executing-plans` and batch the tasks with checkpoints.

Which approach would you like?
