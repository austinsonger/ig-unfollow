import { normalizeUsername } from './username.js';

// Only accounts you actually follow can be queued. Unfollowing someone you don't
// follow is a no-op request, and a stray "select all" must not be able to queue
// thousands of them. Whitelisted accounts are protected at this same choke point,
// so no UI path can select one.
export function isSelectable(account, whitelist) {
  return !!account.youFollow && !whitelist.has(account.key);
}

export const PREDICATES = {
  all: () => true,
  verified: (a) => a.is_verified === true,
  private: (a) => a.is_private === true,
  nophoto: (a) => a.has_photo === false,
};

export function addToSelection(selection, accounts, whitelist, predicate = PREDICATES.all) {
  const next = new Set(selection);
  for (const account of accounts) {
    if (isSelectable(account, whitelist) && predicate(account)) next.add(account.key);
  }
  return next;
}

export function removeFromSelection(selection, accounts) {
  const next = new Set(selection);
  for (const account of accounts) next.delete(account.key);
  return next;
}

// toggleSelection does not perform eligibility checks (no isSelectable gate). This is safe
// because computeTargets() re-derives the actual unfollow list and enforces the gate there.
// UI disables checkboxes for non-selectable rows to prevent this function from being called
// with ineligible usernames; if it is called anyway, the selected key persists but will be
// excluded when computing targets before any destructive action.
export function toggleSelection(selection, username) {
  const key = normalizeUsername(username);
  const next = new Set(selection);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

export function pruneSelection(selection, accounts, whitelist) {
  const next = new Set();
  for (const account of accounts) {
    if (selection.has(account.key) && isSelectable(account, whitelist)) next.add(account.key);
  }
  return next;
}

export function computeTargets(accounts, selection, whitelist) {
  return accounts.filter((a) => selection.has(a.key) && isSelectable(a, whitelist));
}

export function countHiddenSelected(selection, visible) {
  const shown = new Set(visible.map((a) => a.key));
  let count = 0;
  for (const key of selection) if (!shown.has(key)) count++;
  return count;
}
