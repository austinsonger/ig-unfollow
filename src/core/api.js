import { CONFIG } from './config.js';
import { sleep } from './pacing.js';
import { normalizeListUser, mergeFriendships } from './accounts.js';

function getCookie(name) {
  const parts = ('; ' + document.cookie).split('; ' + name + '=');
  return parts.length === 2 ? parts.pop().split(';').shift() : null;
}

export function getViewerUserId() {
  const id = getCookie('ds_user_id');
  if (!id) throw new Error('ds_user_id cookie not found. Are you logged in to Instagram?');
  return id;
}

function getCsrfToken() {
  const token = getCookie('csrftoken');
  if (!token) throw new Error('csrftoken cookie not found.');
  return token;
}

// The web app identifies itself with this header on every /api/v1/ call. It is a
// stable constant, but read it off the page when possible.
let cachedAppId = null;
export function getAppId() {
  if (cachedAppId) return cachedAppId;
  for (const script of document.querySelectorAll('script')) {
    const match = (script.textContent || '').match(/"(?:X-IG-App-ID|APP_ID|appId)"\s*:\s*"(\d{6,20})"/);
    if (match) {
      cachedAppId = match[1];
      return cachedAppId;
    }
  }
  cachedAppId = CONFIG.DEFAULT_APP_ID;
  return cachedAppId;
}

function apiHeaders() {
  return {
    'x-ig-app-id': getAppId(),
    'x-csrftoken': getCsrfToken(),
    'x-requested-with': 'XMLHttpRequest',
  };
}

async function apiGet(path) {
  const res = await fetch(`https://www.instagram.com${path}`, {
    headers: apiHeaders(),
    credentials: 'include',
  });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

// 429 is the documented throttle; 560/500 show up as soft throttles too.
function isRateLimit(err) {
  return err && (err.status === 429 || err.status === 560 || err.status === 500);
}

async function fetchCounts() {
  try {
    const json = await apiGet(`/api/v1/users/${getViewerUserId()}/info/`);
    const user = json.user || {};
    return { following: user.following_count || 0, followers: user.follower_count || 0 };
  } catch (e) {
    return { following: 0, followers: 0 };
  }
}

/**
 * Walks /api/v1/friendships/{id}/{following|followers}/ page by page.
 *
 * Returns { accounts, complete, reason }. `complete` is the important part: when
 * Instagram throttles it answers with an empty page and no next_max_id, which is
 * indistinguishable from "end of list" unless the total collected is checked
 * against `expected`. A short followers list silently turns mutuals into
 * unfollow targets, so a caller must never treat accounts as authoritative when
 * complete is false.
 */
async function fetchFriendships(kind, expected, onProgress) {
  const accounts = [];
  const seenIds = new Set();
  const userId = getViewerUserId();
  let maxId = null;
  let emptyStreak = 0;
  let outcome = { complete: false, reason: `stopped at the ${CONFIG.API_MAX_PAGES}-page cap` };

  for (let page = 0; page < CONFIG.API_MAX_PAGES; page++) {
    let json = null;

    for (let attempt = 1; attempt <= CONFIG.MAX_RETRIES; attempt++) {
      try {
        let path = `/api/v1/friendships/${userId}/${kind}/?count=${CONFIG.API_PAGE_SIZE}`;
        if (maxId) path += `&max_id=${encodeURIComponent(maxId)}`;
        json = await apiGet(path);
        break;
      } catch (err) {
        const throttled = isRateLimit(err);
        if (attempt === CONFIG.MAX_RETRIES) {
          console.warn(`[ig-unfollower] ${kind} page ${page + 1} gave up after ${attempt} attempts:`, err.message);
          break;
        }
        const wait = throttled
          ? CONFIG.RATE_LIMIT_BACKOFF_MS * attempt
          : 2000 + Math.random() * 2000;
        console.warn(`[ig-unfollower] ${kind} page ${page + 1} ${err.message}; waiting ${Math.round(wait / 1000)}s (attempt ${attempt}/${CONFIG.MAX_RETRIES})`);
        if (onProgress) {
          onProgress(kind, accounts.length, expected, throttled
            ? `rate limited — waiting ${Math.round(wait / 1000)}s`
            : `retrying (${err.message})`);
        }
        await sleep(wait);
      }
    }

    if (!json) {
      outcome = { complete: false, reason: `request failed at page ${page + 1}` };
      break;
    }

    const users = json.users || [];
    for (const user of users) {
      const account = normalizeListUser(user);
      if (seenIds.has(account.id)) continue; // pages can overlap on the cursor
      seenIds.add(account.id);
      accounts.push(account);
    }

    if (onProgress) onProgress(kind, accounts.length, expected);

    if (users.length === 0) {
      emptyStreak++;
      if (emptyStreak >= CONFIG.MAX_EMPTY_SCROLLS) {
        outcome = { complete: false, reason: `${emptyStreak} empty pages in a row (usually throttling)` };
        break;
      }
    } else {
      emptyStreak = 0;
    }

    maxId = json.next_max_id;
    if (!maxId) {
      outcome = { complete: true, reason: 'reached end of list' };
      break;
    }

    await sleep(CONFIG.SCROLL_INTERVAL_MS);
  }

  // Instagram's own count is the ground truth. Trust the walk only if it got
  // essentially all of it.
  if (outcome.complete && expected > 0) {
    const ratio = accounts.length / expected;
    if (ratio < CONFIG.COMPLETENESS_TOLERANCE) {
      outcome = {
        complete: false,
        reason: `only ${accounts.length} of ${expected} ${kind} returned (${Math.round(ratio * 100)}%)`,
      };
    }
  }

  console.log(`[ig-unfollower] ${kind}: ${accounts.length} collected, expected ${expected || '?'} — ${outcome.complete ? 'complete' : 'INCOMPLETE: ' + outcome.reason}`);
  return { accounts, ...outcome };
}

/**
 * Scans both lists and returns the merged union plus any trust issues. Followers
 * are scanned first, deliberately: both lists compete for the same rate-limit
 * budget, but truncating followers is the dangerous one — it turns mutuals into
 * unfollow targets. Truncating following only yields fewer candidates.
 */
export async function scanAll(onProgress) {
  const counts = await fetchCounts();
  console.log('[ig-unfollower] App ID:', getAppId(), '· counts:', counts);

  const followersScan = await fetchFriendships('followers', counts.followers, onProgress);
  await sleep(1200);
  const followingScan = await fetchFriendships('following', counts.following, onProgress);

  const issues = [];
  if (!followersScan.complete) {
    issues.push(
      `Followers list incomplete — ${followersScan.reason}. ` +
      'Accounts that do follow you may be shown as non-followers.'
    );
  }
  if (!followingScan.complete) {
    issues.push(`Following list incomplete — ${followingScan.reason}.`);
  }

  return { accounts: mergeFriendships(followersScan.accounts, followingScan.accounts), issues };
}

function deriveDetails(user) {
  // account_type is the reliable signal when present: 1 personal, 2 creator,
  // 3 business. Older payloads only carry is_business, so fall back to it.
  const type = typeof user.account_type === 'number' ? user.account_type : null;
  let isBusiness;
  let isCreator;
  if (type !== null) {
    isBusiness = type === 3;
    isCreator = type === 2;
  } else {
    isBusiness = !!user.is_business;
    isCreator = !!(user.is_professional_account && !user.is_business);
  }
  return {
    media_count: typeof user.media_count === 'number' ? user.media_count : null,
    follower_count: typeof user.follower_count === 'number' ? user.follower_count : null,
    following_count: typeof user.following_count === 'number' ? user.following_count : null,
    is_business: isBusiness,
    is_creator: isCreator,
    category: user.category || user.category_name || null,
  };
}

/**
 * Fetches details for the given accounts, one request each. Only ever called on a
 * narrow subset — running it across several thousand accounts would be throttled
 * long before it finished. `hooks.shouldCancel()` is polled between accounts.
 */
export async function enrichAccounts(accounts, hooks = {}) {
  const pending = accounts.filter((a) => !a.details);
  let done = 0;
  let failed = 0;

  for (const account of pending) {
    if (hooks.shouldCancel && hooks.shouldCancel()) break;

    let ok = false;
    for (let attempt = 1; attempt <= CONFIG.MAX_RETRIES; attempt++) {
      try {
        const json = await apiGet(`/api/v1/users/${account.id}/info/`);
        account.details = deriveDetails(json.user || {});
        ok = true;
        break;
      } catch (err) {
        if (err.status === 404) break; // deleted account — leave details null
        if (!isRateLimit(err) || attempt === CONFIG.MAX_RETRIES) break;
        const wait = CONFIG.RATE_LIMIT_BACKOFF_MS * attempt;
        if (hooks.onStatus) {
          hooks.onStatus(`Loading details… ${done}/${pending.length} — rate limited, waiting ${Math.round(wait / 1000)}s`);
        }
        await sleep(wait);
      }
    }

    if (!ok) failed++;
    done++;
    if (hooks.onProgress) hooks.onProgress(done, pending.length, failed);
    if (done < pending.length) await sleep(CONFIG.ENRICH_DELAY_MS);
  }

  console.log(`[ig-unfollower] details loaded for ${done - failed}/${pending.length} accounts (${failed} unavailable)`);
  return { done, failed };
}

export async function unfollowAccount(account) {
  const res = await fetch(`https://www.instagram.com/api/v1/friendships/destroy/${account.id}/`, {
    headers: Object.assign(
      { 'content-type': 'application/x-www-form-urlencoded' },
      apiHeaders()
    ),
    method: 'POST',
    mode: 'cors',
    credentials: 'include',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}
