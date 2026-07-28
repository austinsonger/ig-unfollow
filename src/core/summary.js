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
