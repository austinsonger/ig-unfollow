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
