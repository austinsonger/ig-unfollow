import { CONFIG } from './config.js';
import { normalizeUsername } from './username.js';

export function storageKey(viewerId) {
  return `${CONFIG.STORAGE_PREFIX}${viewerId || 'unknown'}`;
}

function toKeys(iterable) {
  return [...new Set([...(iterable || [])].map(normalizeUsername).filter(Boolean))].sort();
}

export function serializeWhitelist(viewerId, keys, now = Date.now()) {
  const usernames = toKeys(keys);
  return JSON.stringify({
    version: 1,
    kind: 'ig-unfollow-whitelist',
    viewerId: viewerId || null,
    exportedAt: new Date(now).toISOString(),
    count: usernames.length,
    usernames,
  }, null, 2);
}

/**
 * Deliberately tolerant: our own export, a bare array of usernames, or a results
 * export with an `accounts` array all import cleanly. A user restoring a backup
 * should not have to reshape a file by hand.
 */
export function parseWhitelistFile(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return { usernames: [], error: 'Not valid JSON.' };
  }

  let raw = null;
  if (Array.isArray(data)) raw = data;
  else if (data && Array.isArray(data.usernames)) raw = data.usernames;
  else if (data && Array.isArray(data.accounts)) {
    raw = data.accounts.map((a) => (a && typeof a === 'object' ? a.username : a));
  }
  if (!raw) return { usernames: [], error: 'No "usernames" or "accounts" array found.' };

  const usernames = toKeys(raw);
  if (usernames.length === 0) return { usernames: [], error: 'File contained no usernames.' };
  return { usernames, error: null };
}

// Storage access is wrapped everywhere: Safari private mode and blocked
// third-party storage throw on both read and write, and losing the whitelist UI
// to an exception would be worse than losing persistence.
export function loadWhitelist(viewerId, storage) {
  if (!storage) return new Set();
  let raw = null;
  try {
    raw = storage.getItem(storageKey(viewerId));
  } catch (e) {
    return new Set();
  }
  if (!raw) return new Set();
  return new Set(parseWhitelistFile(raw).usernames);
}

export function saveWhitelist(viewerId, keys, storage, now = Date.now()) {
  if (!storage) return false;
  try {
    storage.setItem(storageKey(viewerId), serializeWhitelist(viewerId, keys, now));
    return true;
  } catch (e) {
    return false;
  }
}

export function clearStoredWhitelist(viewerId, storage) {
  if (!storage) return false;
  try {
    storage.removeItem(storageKey(viewerId));
    return true;
  } catch (e) {
    return false;
  }
}

export function mergeWhitelist(current, incoming) {
  return new Set([...toKeys(current), ...toKeys(incoming)]);
}

export function replaceWhitelist(incoming) {
  return new Set(toKeys(incoming));
}
