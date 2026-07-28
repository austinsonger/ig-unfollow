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
