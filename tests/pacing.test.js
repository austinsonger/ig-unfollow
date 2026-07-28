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
