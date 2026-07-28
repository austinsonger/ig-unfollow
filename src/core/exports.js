export const CSV_COLUMNS = [
  'username', 'full_name', 'follows_you', 'you_follow',
  'verified', 'private', 'has_photo', 'whitelisted', 'selected', 'profile_url',
];

// RFC 4180: quote a field only when it contains a comma, quote, CR or LF, and
// escape inner quotes by doubling them.
export function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function accountRow(account, { whitelist = new Set(), selection = new Set() } = {}) {
  return {
    username: account.username,
    full_name: account.full_name || '',
    follows_you: !!account.followsYou,
    you_follow: !!account.youFollow,
    verified: !!account.is_verified,
    private: !!account.is_private,
    has_photo: !!account.has_photo,
    whitelisted: whitelist.has(account.key),
    selected: selection.has(account.key),
    profile_url: `https://www.instagram.com/${account.username}/`,
  };
}

export function accountsToText(accounts) {
  return accounts.map((a) => `@${a.username}`).join('\n');
}

export function accountsToCsv(accounts, options = {}) {
  const header = CSV_COLUMNS.join(',');
  const rows = accounts.map((account) => {
    const row = accountRow(account, options);
    return CSV_COLUMNS.map((column) => csvCell(row[column])).join(',');
  });
  // CRLF is what Excel expects for a downloaded .csv.
  return [header, ...rows].join('\r\n');
}

export function accountsToJson(accounts, {
  viewerId = null, exportedAt = Date.now(), filterLabel = '',
  whitelist = new Set(), selection = new Set(),
} = {}) {
  return JSON.stringify({
    version: 1,
    kind: 'ig-unfollow-results',
    viewerId: viewerId || null,
    exportedAt: new Date(exportedAt).toISOString(),
    filter: filterLabel,
    count: accounts.length,
    accounts: accounts.map((a) => accountRow(a, { whitelist, selection })),
  }, null, 2);
}
