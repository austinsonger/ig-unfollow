export function groupLetter(account) {
  const ch = String(account.username || '').trim().charAt(0).toUpperCase();
  return /[A-Z]/.test(ch) ? ch : '#';
}

/**
 * Groups an already-sorted list into consecutive runs. It never re-sorts — a
 * headed group only means "these adjacent rows share a first letter", which is
 * why grouping is disabled for every sort other than username.
 */
export function groupAlphabetically(accounts, { enabled = true } = {}) {
  if (accounts.length === 0) return [];
  if (!enabled) return [{ letter: null, accounts: [...accounts] }];

  const groups = [];
  let current = null;
  for (const account of accounts) {
    const letter = groupLetter(account);
    if (!current || current.letter !== letter) {
      current = { letter, accounts: [] };
      groups.push(current);
    }
    current.accounts.push(account);
  }
  return groups;
}
