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

  // TODO: implement remaining functions in following tasks

  // Remove any existing instance and boot
  destroy();
  buildUI();
  updateStatus('Open your Following list, then click Scan following.');
})();
