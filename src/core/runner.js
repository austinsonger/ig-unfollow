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
