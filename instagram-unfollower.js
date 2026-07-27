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

  // TODO: implement remaining functions in following tasks

  // Remove any existing instance and boot
  destroy();
  buildUI();
  updateStatus('Open your Following list, then click Scan following.');
})();
