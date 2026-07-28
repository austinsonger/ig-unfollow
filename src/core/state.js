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
