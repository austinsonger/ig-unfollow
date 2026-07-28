/**
 * Instagram Bulk Unfollower — Browser Console Script
 *
 * 1. Navigate to https://www.instagram.com/ while logged in.
 * 2. Open DevTools → Console.
 * 3. Paste this entire script and press Enter.
 * 4. Click "Scan", review the list, then click Start.
 *
 * WARNING: Instagram's Terms of Service discourage automation. Use slowly and
 * at your own risk. This script runs entirely in your browser; no data is sent
 * anywhere.
 */
(function () {
  'use strict';

  // Configuration
  const CONFIG = {
    DELAY_BETWEEN_MS: 4000,
    PAUSE_AFTER_EVERY: 5,
    INITIAL_PAUSE_DURATION_MS: 30000,
    RANDOM_PAUSE_MINUTES: [4, 5, 6, 7],
    RANDOM_PHASE_START_MINUTES: 30,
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
    // Rows are built as one HTML string; past a few hundred the DOM is the
    // bottleneck, so cap what is painted and tell the user to narrow instead.
    RENDER_LIMIT: 400,
  };

  const state = {
    accounts: [],
    whitelist: new Set(),
    filtered: [],
    isRunning: false,
    isPaused: false,
    cancelRequested: false,
    unfollowedCount: 0,
    startTime: null,
    status: 'idle',
    pauseQueue: [],
    search: '',
    relationship: 'all', // all | mutual | fans | nonfollowers
    attr: {
      private: 'any',
      verified: 'any',
      business: 'any',
      creator: 'any',
      nophoto: 'any',
      noposts: 'any',
    },
    sort: 'username_asc',
    hiddenUnknown: 0,
    scanIssues: [],
    overrideIncompleteScan: false,
    isEnriching: false,
    enrichCancel: false,
  };

  // Attributes that can only be answered by a per-account detail lookup.
  const ENRICHED_ATTRS = ['business', 'creator', 'noposts'];
  const ENRICHED_SORTS = ['followers_desc', 'followers_asc', 'posts_desc', 'posts_asc'];

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  /* ---------- DOM + auth helpers ---------- */

  function $(selector, root = document) {
    return root.querySelector(selector);
  }

  function getCookie(name) {
    const parts = ('; ' + document.cookie).split('; ' + name + '=');
    return parts.length === 2 ? parts.pop().split(';').shift() : null;
  }

  function getViewerUserId() {
    const id = getCookie('ds_user_id');
    if (!id) throw new Error('ds_user_id cookie not found. Are you logged in to Instagram?');
    return id;
  }

  function getCsrfToken() {
    const token = getCookie('csrftoken');
    if (!token) throw new Error('csrftoken cookie not found.');
    return token;
  }

  // The web app identifies itself with this header on every /api/v1/ call.
  // It is a stable constant, but read it off the page when possible.
  let cachedAppId = null;
  function getAppId() {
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
      return {
        following: user.following_count || 0,
        followers: user.follower_count || 0,
      };
    } catch (e) {
      return { following: 0, followers: 0 };
    }
  }

  /* ---------- List scanning ---------- */

  function normalizeListUser(user) {
    const avatar = user.profile_pic_url || '';
    // Instagram flags default avatars explicitly; the URL pattern is a backstop.
    const anonymous =
      user.has_anonymous_profile_picture === true ||
      /anonymousUser|44884218_345707102882519/.test(avatar);
    return {
      id: String(user.pk || user.pk_id || user.id),
      username: user.username,
      full_name: user.full_name || '',
      avatar,
      is_private: !!user.is_private,
      is_verified: !!user.is_verified,
      has_photo: !anonymous,
    };
  }

  /**
   * Walks /api/v1/friendships/{id}/{following|followers}/ page by page.
   *
   * Returns { accounts, complete, reason }. `complete` is the important part:
   * when Instagram throttles it answers with an empty page and no next_max_id,
   * which is indistinguishable from "end of list" unless the total collected is
   * checked against `expected`. A short followers list silently turns mutuals
   * into unfollow targets, so a caller must never treat accounts as
   * authoritative when complete is false.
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
   * Builds the union of both lists. Every account carries followsYou and
   * youFollow independently, which is what makes the three relationship views
   * possible — the old model stored only accounts you follow, so "followers I
   * don't follow back" had nowhere to live.
   */
  async function collectAccounts() {
    updateStatus('Loading your profile…');
    state.accounts = [];
    state.whitelist.clear();
    state.filtered = [];

    const counts = await fetchCounts();
    console.log('[ig-unfollower] App ID:', getAppId(), '· counts:', counts);

    const onProgress = (label, loaded, total, note) => {
      const progress = total ? Math.round((loaded / total) * 100) : 0;
      updateStatus(
        note
          ? `Scanning ${label}… ${loaded}/${total || '?'} — ${note}`
          : `Scanning ${label}… ${loaded}/${total || '?'} (${progress}%)`
      );
      updateProgress(loaded, total || loaded);
    };

    // Followers first, deliberately. Both lists compete for the same rate-limit
    // budget, but truncating followers is the dangerous one — it turns mutuals
    // into unfollow targets. Truncating following only yields fewer candidates.
    updateStatus('Scanning your Followers list…');
    const followersScan = await fetchFriendships('followers', counts.followers, onProgress);

    await sleep(1200);

    updateStatus('Scanning your Following list…');
    const followingScan = await fetchFriendships('following', counts.following, onProgress);

    state.scanIssues = [];
    if (!followersScan.complete) {
      state.scanIssues.push(
        `Followers list incomplete — ${followersScan.reason}. ` +
        'Accounts that do follow you may be shown as non-followers.'
      );
    }
    if (!followingScan.complete) {
      state.scanIssues.push(`Following list incomplete — ${followingScan.reason}.`);
    }

    const byId = new Map();

    followersScan.accounts.forEach((account, index) => {
      byId.set(account.id, {
        ...account,
        followsYou: true,
        youFollow: false,
        // List order is reverse-chronological, so the index is a usable proxy
        // for "when" — the API exposes no actual follow timestamp.
        followerOrder: index,
        followingOrder: null,
        details: null,
      });
    });

    followingScan.accounts.forEach((account, index) => {
      const existing = byId.get(account.id);
      if (existing) {
        existing.youFollow = true;
        existing.followingOrder = index;
      } else {
        byId.set(account.id, {
          ...account,
          followsYou: false,
          youFollow: true,
          followerOrder: null,
          followingOrder: index,
          details: null,
        });
      }
    });

    state.accounts = Array.from(byId.values());

    // Mutuals start checked (kept). Accounts you don't follow are never
    // unfollow targets regardless of checkbox state, so they need no default.
    state.accounts.forEach((a) => {
      if (a.followsYou && a.youFollow) state.whitelist.add(a.username);
    });

    const mutual = state.accounts.filter((a) => a.followsYou && a.youFollow).length;
    const fans = state.accounts.filter((a) => a.followsYou && !a.youFollow).length;
    const nonFollowers = state.accounts.filter((a) => a.youFollow && !a.followsYou).length;
    console.log(
      `[ig-unfollower] ${state.accounts.length} unique accounts · ${mutual} mutual · ${fans} follow you only · ${nonFollowers} you follow only`
    );

    renderScanWarning();
    applyFilters();
  }

  /* ---------- Per-account detail lookups ---------- */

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
   * Fetches details for the given accounts, one request each. Only ever called
   * on the current filtered subset — running it across several thousand
   * accounts would be throttled long before it finished.
   */
  async function enrichAccounts(accounts) {
    const pending = accounts.filter((a) => !a.details);
    if (pending.length === 0) {
      updateStatus('All shown accounts already have details.');
      return;
    }

    state.isEnriching = true;
    state.enrichCancel = false;
    updateControls();

    let done = 0;
    let failed = 0;

    for (const account of pending) {
      if (state.enrichCancel) break;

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
          updateStatus(`Loading details… ${done}/${pending.length} — rate limited, waiting ${Math.round(wait / 1000)}s`);
          await sleep(wait);
        }
      }

      if (!ok) failed++;
      done++;
      updateStatus(`Loading details… ${done}/${pending.length}${failed ? ` (${failed} unavailable)` : ''}`);
      updateProgress(done, pending.length);

      if (done < pending.length) await sleep(CONFIG.ENRICH_DELAY_MS);
    }

    state.isEnriching = false;
    console.log(`[ig-unfollower] details loaded for ${done - failed}/${pending.length} accounts (${failed} unavailable)`);
    applyFilters();
    updateControls();
    if (state.enrichCancel) updateStatus('Detail loading cancelled.');
  }

  /* ---------- Filtering + sorting ---------- */

  function attrValue(account, key) {
    switch (key) {
      case 'private': return account.is_private;
      case 'verified': return account.is_verified;
      case 'nophoto': return !account.has_photo;
      case 'business': return account.details ? account.details.is_business : null;
      case 'creator': return account.details ? account.details.is_creator : null;
      case 'noposts': return account.details ? account.details.media_count === 0 : null;
      default: return null;
    }
  }

  /**
   * 'any' passes everything. Otherwise an unknown value (details not loaded)
   * fails both directions rather than guessing — guessing here would either
   * hide accounts that qualify or queue ones that don't. The count of accounts
   * dropped this way is surfaced in the UI.
   */
  function matchAttr(mode, value) {
    if (mode === 'any') return true;
    if (value === null || value === undefined) return null; // unknown
    return mode === 'only' ? value === true : value === false;
  }

  function matchRelationship(account) {
    switch (state.relationship) {
      case 'mutual': return account.followsYou && account.youFollow;
      case 'fans': return account.followsYou && !account.youFollow;
      case 'nonfollowers': return account.youFollow && !account.followsYou;
      default: return true;
    }
  }

  function detailNum(account, key) {
    return account.details && typeof account.details[key] === 'number' ? account.details[key] : null;
  }

  /**
   * Sorts by a numeric key with unknowns pinned to the bottom in BOTH
   * directions. Reversing by swapping the comparator's arguments would also
   * reverse the null handling, floating unknown accounts to the top of every
   * descending sort — so direction is applied only to the comparison itself.
   */
  function nullsLast(getter, dir) {
    return (a, b) => {
      const x = getter(a);
      const y = getter(b);
      if (x === null && y === null) return 0;
      if (x === null) return 1;
      if (y === null) return -1;
      return dir === 'desc' ? y - x : x - y;
    };
  }

  // List order is reverse-chronological, so index 0 is the most recent.
  const SORTERS = {
    username_asc: (a, b) => a.username.localeCompare(b.username),
    username_desc: (a, b) => b.username.localeCompare(a.username),
    followed_recent: nullsLast((a) => a.followingOrder, 'asc'),
    followed_oldest: nullsLast((a) => a.followingOrder, 'desc'),
    follower_recent: nullsLast((a) => a.followerOrder, 'asc'),
    follower_oldest: nullsLast((a) => a.followerOrder, 'desc'),
    followers_desc: nullsLast((a) => detailNum(a, 'follower_count'), 'desc'),
    followers_asc: nullsLast((a) => detailNum(a, 'follower_count'), 'asc'),
    posts_desc: nullsLast((a) => detailNum(a, 'media_count'), 'desc'),
    posts_asc: nullsLast((a) => detailNum(a, 'media_count'), 'asc'),
  };

  /**
   * Single source of truth for the visible list: relationship, every attribute
   * filter, and the search text, combined — then sorted.
   */
  function applyFilters() {
    const q = state.search.trim().toLowerCase();
    let hiddenUnknown = 0;

    state.filtered = state.accounts.filter((account) => {
      if (!matchRelationship(account)) return false;

      if (q) {
        const hit =
          account.username.toLowerCase().includes(q) ||
          (account.full_name && account.full_name.toLowerCase().includes(q));
        if (!hit) return false;
      }

      let unknown = false;
      for (const key of Object.keys(state.attr)) {
        const result = matchAttr(state.attr[key], attrValue(account, key));
        if (result === false) return false;
        if (result === null) unknown = true;
      }
      if (unknown) {
        hiddenUnknown++;
        return false;
      }

      return true;
    });

    state.hiddenUnknown = hiddenUnknown;
    state.filtered.sort(SORTERS[state.sort] || SORTERS.username_asc);

    renderList();
    updateCount();
    renderFilterState();
  }

  function needsEnrichment() {
    if (ENRICHED_SORTS.includes(state.sort)) return true;
    return ENRICHED_ATTRS.some((key) => state.attr[key] !== 'any');
  }

  /* ---------- Unfollow ---------- */

  // Only accounts you actually follow are ever eligible. Unfollowing someone
  // you don't follow is a no-op request, and a stray "select all" must not be
  // able to queue thousands of them.
  function eligibleAccounts() {
    return state.accounts.filter((a) => a.youFollow);
  }

  function unfollowTargets() {
    return eligibleAccounts().filter((a) => !state.whitelist.has(a.username));
  }

  async function unfollowAccount(account) {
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
    return { skipped: false };
  }

  function shuffleArray(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function getBatchPauseDuration() {
    const elapsedMin = state.startTime ? (Date.now() - state.startTime) / 60000 : 0;

    if (elapsedMin < CONFIG.RANDOM_PHASE_START_MINUTES) {
      return CONFIG.INITIAL_PAUSE_DURATION_MS;
    }

    if (state.pauseQueue.length === 0) {
      state.pauseQueue = shuffleArray(CONFIG.RANDOM_PAUSE_MINUTES).map((m) => m * 60000);
    }
    return state.pauseQueue.shift();
  }

  async function runUnfollow() {
    state.isRunning = true;
    state.cancelRequested = false;
    state.unfollowedCount = 0;
    state.startTime = Date.now();
    state.pauseQueue = [];

    const targets = unfollowTargets();
    updateStatus(`Unfollowing ${targets.length} accounts…`);
    updateProgress(0, targets.length);

    for (let i = 0; i < targets.length; i++) {
      if (state.cancelRequested) break;
      while (state.isPaused) {
        updateStatus('Paused. Click Resume to continue.');
        await sleep(500);
        if (state.cancelRequested) break;
      }
      if (state.cancelRequested) break;

      const account = targets[i];
      updateStatus(`Unfollowing @${account.username} (${i + 1}/${targets.length})…`);

      try {
        const result = await unfollowAccount(account);
        if (!result.skipped) {
          state.unfollowedCount++;
          updateProgress(state.unfollowedCount, targets.length);
        }
      } catch (err) {
        log(`@${account.username}: error — ${err.message}`);
      }

      if (state.cancelRequested) break;

      if (i < targets.length - 1) {
        if (state.unfollowedCount > 0 && state.unfollowedCount % CONFIG.PAUSE_AFTER_EVERY === 0) {
          const pauseMs = getBatchPauseDuration();
          updateStatus(`Pausing ${(pauseMs / 60000).toFixed(1)}m after ${CONFIG.PAUSE_AFTER_EVERY} unfollows…`);
          await sleep(pauseMs);
        } else {
          await sleep(CONFIG.DELAY_BETWEEN_MS);
        }
      }
    }

    state.isRunning = false;
    state.isPaused = false;
    updateStatus(state.cancelRequested ? 'Cancelled.' : 'Done.');
    updateControls();
  }

  /* ---------- UI ---------- */

  const RELATIONSHIPS = [
    { key: 'all', label: 'All' },
    { key: 'mutual', label: 'Mutual' },
    { key: 'fans', label: "Follow me — I don't" },
    { key: 'nonfollowers', label: "I follow — they don't" },
  ];

  const ATTRS = [
    { key: 'private', label: 'Private' },
    { key: 'verified', label: 'Verified' },
    { key: 'business', label: 'Business', enriched: true },
    { key: 'creator', label: 'Creator', enriched: true },
    { key: 'nophoto', label: 'No photo' },
    { key: 'noposts', label: 'No posts', enriched: true },
  ];

  const SORT_OPTIONS = [
    { key: 'username_asc', label: 'Username A→Z' },
    { key: 'username_desc', label: 'Username Z→A' },
    { key: 'followed_recent', label: 'I followed — newest first' },
    { key: 'followed_oldest', label: 'I followed — oldest first' },
    { key: 'follower_recent', label: 'They followed me — newest first' },
    { key: 'follower_oldest', label: 'They followed me — oldest first' },
    { key: 'followers_desc', label: 'Follower count — high to low *' },
    { key: 'followers_asc', label: 'Follower count — low to high *' },
    { key: 'posts_desc', label: 'Post count — high to low *' },
    { key: 'posts_asc', label: 'Post count — low to high *' },
  ];

  function createStyles() {
    const style = document.createElement('style');
    style.textContent = `
      #ig-unfollow-overlay {
        position: fixed;
        inset: 0;
        background: rgba(0,0,0,0.75);
        z-index: 99999;
        display: flex;
        align-items: center;
        justify-content: center;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      }
      #ig-unfollow-modal {
        background: #fff;
        color: #262626;
        width: 560px;
        max-width: 94vw;
        max-height: 90vh;
        border-radius: 12px;
        display: flex;
        flex-direction: column;
        overflow: hidden;
        box-shadow: 0 10px 40px rgba(0,0,0,0.35);
      }
      .iguf-dark #ig-unfollow-modal { background: #1c1c1c; color: #f5f5f5; }
      #ig-unfollow-header {
        padding: 14px 20px;
        border-bottom: 1px solid #dbdbdb;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .iguf-dark #ig-unfollow-header { border-color: #333; }
      #ig-unfollow-header h2 { margin: 0; font-size: 17px; }
      #ig-unfollow-close { background: none; border: none; font-size: 22px; cursor: pointer; color: inherit; }
      #ig-unfollow-body { padding: 14px 20px; overflow-y: auto; flex: 1; }
      #ig-unfollow-warning {
        border: 1px solid #ed4956;
        background: #fff5f5;
        color: #a3252f;
        border-radius: 8px;
        padding: 10px 12px;
        margin-bottom: 12px;
        font-size: 13px;
        line-height: 1.45;
      }
      .iguf-dark #ig-unfollow-warning { background: #3a1c1f; color: #ff8d97; }
      #ig-unfollow-search {
        width: 100%;
        padding: 9px 12px;
        border: 1px solid #dbdbdb;
        border-radius: 8px;
        margin-bottom: 10px;
        font-size: 14px;
        box-sizing: border-box;
      }
      .iguf-dark #ig-unfollow-search { background: #262626; border-color: #444; color: #f5f5f5; }
      .iguf-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: #8e8e8e; margin: 10px 0 5px; }
      #ig-unfollow-rel { display: flex; gap: 5px; }
      #ig-unfollow-rel button {
        flex: 1;
        padding: 7px 4px;
        border: 1px solid #dbdbdb;
        background: #fff;
        border-radius: 6px;
        cursor: pointer;
        font-size: 12px;
        color: #262626;
      }
      .iguf-dark #ig-unfollow-rel button { background: #1c1c1c; border-color: #444; color: #f5f5f5; }
      #ig-unfollow-rel button.iguf-on {
        background: #0095f6; border-color: #0095f6; color: #fff; font-weight: 600;
      }
      #ig-unfollow-attrs { display: flex; flex-wrap: wrap; gap: 5px; }
      .iguf-chip {
        padding: 5px 10px;
        border: 1px solid #dbdbdb;
        background: #fff;
        border-radius: 999px;
        cursor: pointer;
        font-size: 12px;
        color: #262626;
      }
      .iguf-dark .iguf-chip { background: #1c1c1c; border-color: #444; color: #f5f5f5; }
      .iguf-chip-only { background: #0095f6; border-color: #0095f6; color: #fff; font-weight: 600; }
      .iguf-chip-exclude { background: #ed4956; border-color: #ed4956; color: #fff; font-weight: 600; }
      .iguf-chip-locked { opacity: 0.55; }
      #ig-unfollow-sort {
        width: 100%;
        padding: 7px 10px;
        border: 1px solid #dbdbdb;
        border-radius: 6px;
        font-size: 13px;
        background: #fff;
        color: #262626;
        box-sizing: border-box;
      }
      .iguf-dark #ig-unfollow-sort { background: #262626; border-color: #444; color: #f5f5f5; }
      #ig-unfollow-enrich-bar {
        display: none;
        align-items: center;
        gap: 8px;
        margin-top: 8px;
        padding: 8px 10px;
        border: 1px solid #f0c36d;
        background: #fffaf0;
        border-radius: 8px;
        font-size: 12px;
        color: #8a6d3b;
      }
      .iguf-dark #ig-unfollow-enrich-bar { background: #3a3320; color: #f0c36d; }
      #ig-unfollow-enrich {
        padding: 5px 10px; border: none; border-radius: 6px;
        background: #0095f6; color: #fff; cursor: pointer; font-size: 12px; font-weight: 600;
        margin-left: auto; white-space: nowrap;
      }
      #ig-unfollow-enrich:disabled { opacity: 0.5; cursor: not-allowed; }
      #ig-unfollow-actions { display: flex; gap: 8px; margin: 12px 0; flex-wrap: wrap; align-items: center; }
      #ig-unfollow-actions button {
        padding: 6px 12px; border: 1px solid #dbdbdb; background: #fafafa;
        border-radius: 6px; cursor: pointer; font-size: 13px;
      }
      .iguf-dark #ig-unfollow-actions button { background: #262626; border-color: #444; color: #f5f5f5; }
      #ig-unfollow-scope { font-size: 12px; color: #8e8e8e; margin-left: auto; }
      #ig-unfollow-list { max-height: 38vh; overflow-y: auto; border: 1px solid #dbdbdb; border-radius: 8px; }
      .iguf-dark #ig-unfollow-list { border-color: #444; }
      .iguf-account {
        display: flex; align-items: center; gap: 11px;
        padding: 9px 12px; border-bottom: 1px solid #efefef; cursor: pointer;
      }
      .iguf-dark .iguf-account { border-color: #333; }
      .iguf-account:last-child { border-bottom: none; }
      .iguf-account:hover { background: #fafafa; }
      .iguf-dark .iguf-account:hover { background: #262626; }
      .iguf-account img { width: 34px; height: 34px; border-radius: 50%; object-fit: cover; flex-shrink: 0; }
      .iguf-account input { margin-left: auto; width: 17px; height: 17px; flex-shrink: 0; }
      .iguf-account input:disabled { opacity: 0.35; }
      .iguf-info { display: flex; flex-direction: column; min-width: 0; }
      .iguf-username { font-weight: 600; font-size: 13px; }
      .iguf-name { font-size: 12px; color: #8e8e8e; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .iguf-tags { margin-top: 2px; display: flex; flex-wrap: wrap; gap: 4px; }
      .iguf-badge { font-size: 10px; padding: 1px 5px; border-radius: 4px; background: #efefef; color: #8e8e8e; }
      .iguf-dark .iguf-badge { background: #333; color: #b3b3b3; }
      .iguf-badge-mutual { background: #e3f2e6; color: #2e7d32; }
      .iguf-dark .iguf-badge-mutual { background: #1e3a20; color: #7bc47f; }
      .iguf-badge-fan { background: #e7f0fd; color: #1864ab; }
      .iguf-dark .iguf-badge-fan { background: #16304d; color: #6ab0f3; }
      .iguf-empty { padding: 20px; text-align: center; color: #8e8e8e; font-size: 13px; }
      #ig-unfollow-footer {
        padding: 12px 20px; border-top: 1px solid #dbdbdb;
        display: flex; flex-direction: column; gap: 9px;
      }
      .iguf-dark #ig-unfollow-footer { border-color: #333; }
      #ig-unfollow-status { font-size: 13px; color: #8e8e8e; min-height: 18px; }
      #ig-unfollow-progress-bg { height: 6px; background: #efefef; border-radius: 3px; overflow: hidden; display: none; }
      #ig-unfollow-progress-fill { height: 100%; width: 0%; background: #0095f6; transition: width 0.3s ease; }
      #ig-unfollow-controls { display: flex; gap: 9px; justify-content: flex-end; flex-wrap: wrap; }
      #ig-unfollow-controls button {
        padding: 8px 15px; border: none; border-radius: 8px;
        cursor: pointer; font-weight: 600; font-size: 14px;
      }
      .iguf-btn-primary { background: #0095f6; color: #fff; }
      .iguf-btn-secondary { background: #efefef; color: #262626; }
      .iguf-btn-danger { background: #ed4956; color: #fff; }
      #ig-unfollow-controls button:disabled { opacity: 0.5; cursor: not-allowed; }
      #ig-unfollow-log { max-height: 70px; overflow-y: auto; font-size: 12px; color: #ed4956; white-space: pre-wrap; }
    `;
    return style;
  }

  function buildUI() {
    const overlay = document.createElement('div');
    overlay.id = 'ig-unfollow-overlay';
    if (document.documentElement.classList.contains('dark')) overlay.classList.add('iguf-dark');

    const relButtons = RELATIONSHIPS.map(
      (r) => `<button data-rel="${r.key}" class="${r.key === 'all' ? 'iguf-on' : ''}">${r.label}</button>`
    ).join('');

    const attrChips = ATTRS.map(
      (a) => `<button class="iguf-chip" data-attr="${a.key}">${a.label}</button>`
    ).join('');

    const sortOptions = SORT_OPTIONS.map(
      (s) => `<option value="${s.key}">${s.label}</option>`
    ).join('');

    overlay.innerHTML = `
      <div id="ig-unfollow-modal">
        <div id="ig-unfollow-header">
          <h2>Instagram Bulk Unfollower</h2>
          <button id="ig-unfollow-close">×</button>
        </div>
        <div id="ig-unfollow-body">
          <div style="font-size:12px;color:#ed4956;margin-bottom:10px;">
            ⚠️ Instagram may limit or flag automated actions. Use at your own risk.
          </div>
          <div id="ig-unfollow-warning" style="display:none;"></div>
          <input id="ig-unfollow-search" type="text" placeholder="Search username or name…" />
          <div class="iguf-label">Relationship</div>
          <div id="ig-unfollow-rel">${relButtons}</div>
          <div class="iguf-label">Filters — click to cycle: any → only → exclude</div>
          <div id="ig-unfollow-attrs">${attrChips}</div>
          <div class="iguf-label">Sort <span style="text-transform:none;letter-spacing:0">(* needs loaded details)</span></div>
          <select id="ig-unfollow-sort">${sortOptions}</select>
          <div id="ig-unfollow-enrich-bar">
            <span id="ig-unfollow-enrich-text"></span>
            <button id="ig-unfollow-enrich">Load details</button>
          </div>
          <div id="ig-unfollow-actions">
            <button id="ig-unfollow-select-all">Select all</button>
            <button id="ig-unfollow-deselect-all">Deselect all</button>
            <button id="ig-unfollow-invert">Invert</button>
            <span id="ig-unfollow-scope"></span>
          </div>
          <div id="ig-unfollow-list"><div class="iguf-empty">Click Scan to begin.</div></div>
        </div>
        <div id="ig-unfollow-footer">
          <div id="ig-unfollow-status">Ready.</div>
          <div id="ig-unfollow-progress-bg"><div id="ig-unfollow-progress-fill"></div></div>
          <div id="ig-unfollow-controls">
            <button id="ig-unfollow-scan" class="iguf-btn-secondary">Scan</button>
            <button id="ig-unfollow-start" class="iguf-btn-primary" disabled>Start unfollow</button>
            <button id="ig-unfollow-pause" class="iguf-btn-secondary" disabled>Pause</button>
            <button id="ig-unfollow-cancel" class="iguf-btn-danger" disabled>Cancel</button>
          </div>
          <div id="ig-unfollow-log"></div>
        </div>
      </div>
    `;

    document.body.appendChild(createStyles());
    document.body.appendChild(overlay);

    bindEvents();
  }

  function destroy() {
    const overlay = $('#ig-unfollow-overlay');
    if (overlay) overlay.remove();
  }

  const BLANK_AVATAR =
    'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

  function relationshipBadge(account) {
    if (account.followsYou && account.youFollow) {
      return '<span class="iguf-badge iguf-badge-mutual">mutual</span>';
    }
    if (account.followsYou) {
      return '<span class="iguf-badge iguf-badge-fan">follows you — you don\'t</span>';
    }
    return '<span class="iguf-badge">doesn\'t follow you</span>';
  }

  function detailBadges(account) {
    const tags = [];
    if (account.is_private) tags.push('private');
    if (account.is_verified) tags.push('verified');
    if (!account.has_photo) tags.push('no photo');
    if (account.details) {
      if (account.details.is_business) tags.push('business');
      if (account.details.is_creator) tags.push('creator');
      if (account.details.media_count === 0) tags.push('no posts');
      else if (typeof account.details.media_count === 'number') tags.push(`${account.details.media_count} posts`);
      if (typeof account.details.follower_count === 'number') {
        tags.push(`${formatCount(account.details.follower_count)} followers`);
      }
    }
    return tags.map((t) => `<span class="iguf-badge">${escapeHtml(t)}</span>`).join('');
  }

  function formatCount(n) {
    if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
    if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
    return String(n);
  }

  // Built as one HTML string with delegated events — per-row appendChild and
  // per-row listeners are far too slow at several thousand accounts.
  function renderList() {
    const list = $('#ig-unfollow-list');
    if (!list) return;

    if (state.filtered.length === 0) {
      list.innerHTML = `<div class="iguf-empty">No accounts match these filters.${
        state.hiddenUnknown ? ` ${state.hiddenUnknown} hidden until details are loaded.` : ''
      }</div>`;
      return;
    }

    const visible = state.filtered.slice(0, CONFIG.RENDER_LIMIT);
    const rows = visible.map((account) => {
      const checked = state.whitelist.has(account.username) ? 'checked' : '';
      const disabled = account.youFollow ? '' : 'disabled';
      return `
        <div class="iguf-account" data-username="${escapeHtml(account.username)}">
          <img src="${escapeHtml(account.avatar) || BLANK_AVATAR}" alt="" loading="lazy" />
          <div class="iguf-info">
            <span class="iguf-username">${escapeHtml(account.username)}</span>
            <span class="iguf-name">${escapeHtml(account.full_name)}</span>
            <span class="iguf-tags">${relationshipBadge(account)}${detailBadges(account)}</span>
          </div>
          <input type="checkbox" ${checked} ${disabled} title="${
            account.youFollow ? 'Checked = keep' : "You don't follow this account"
          }" />
        </div>`;
    }).join('');

    const more = state.filtered.length > visible.length
      ? `<div class="iguf-empty">Showing ${visible.length} of ${state.filtered.length}. Narrow the filters to see the rest — buttons above still act on all ${state.filtered.length}.</div>`
      : '';

    list.innerHTML = rows + more;
  }

  function renderFilterState() {
    for (const btn of document.querySelectorAll('#ig-unfollow-rel button')) {
      btn.classList.toggle('iguf-on', btn.dataset.rel === state.relationship);
    }

    for (const chip of document.querySelectorAll('.iguf-chip')) {
      const key = chip.dataset.attr;
      const mode = state.attr[key];
      const meta = ATTRS.find((a) => a.key === key);
      chip.classList.toggle('iguf-chip-only', mode === 'only');
      chip.classList.toggle('iguf-chip-exclude', mode === 'exclude');
      chip.classList.toggle('iguf-chip-locked', !!meta.enriched && mode === 'any');
      chip.textContent =
        mode === 'only' ? `Only ${meta.label.toLowerCase()}`
        : mode === 'exclude' ? `No ${meta.label.toLowerCase()}`
        : meta.label + (meta.enriched ? ' *' : '');
    }

    const bar = $('#ig-unfollow-enrich-bar');
    const text = $('#ig-unfollow-enrich-text');
    const btn = $('#ig-unfollow-enrich');
    if (!bar) return;

    const missing = state.filtered.filter((a) => !a.details).length;
    const relevant = needsEnrichment();

    if (state.accounts.length && (relevant || state.hiddenUnknown)) {
      bar.style.display = 'flex';
      const scope = state.hiddenUnknown
        ? `${state.hiddenUnknown} account${state.hiddenUnknown === 1 ? '' : 's'} hidden — details not loaded.`
        : `${missing} shown account${missing === 1 ? '' : 's'} missing details.`;
      text.textContent = `${scope} One request each, so load a narrow list.`;
      btn.disabled = state.isEnriching;
      btn.textContent = state.isEnriching ? 'Loading…' : 'Load details';
    } else {
      bar.style.display = 'none';
    }
  }

  function renderScanWarning() {
    const el = $('#ig-unfollow-warning');
    if (!el) return;

    if (!state.scanIssues.length) {
      el.style.display = 'none';
      el.innerHTML = '';
      state.overrideIncompleteScan = false;
      return;
    }

    el.style.display = 'block';
    el.innerHTML = `
      <strong>Scan incomplete — unfollowing is blocked.</strong>
      <div style="margin:6px 0;">${state.scanIssues.map(escapeHtml).join('<br>')}</div>
      <div>Wait a few minutes for Instagram's rate limit to clear, then scan again.</div>
      <label style="display:flex;gap:6px;align-items:center;margin-top:8px;font-weight:600;">
        <input type="checkbox" id="ig-unfollow-override" />
        Unfollow anyway (I accept the list may be wrong)
      </label>
    `;

    $('#ig-unfollow-override').addEventListener('change', (e) => {
      state.overrideIncompleteScan = e.target.checked;
      updateControls();
    });
  }

  function scanIsTrustworthy() {
    return state.scanIssues.length === 0 || state.overrideIncompleteScan;
  }

  function toggleAccount(username, keep) {
    if (keep) state.whitelist.add(username);
    else state.whitelist.delete(username);
    updateCount();
  }

  // These act on every filtered row, including ones past the render cap, but
  // never on accounts hidden by the current filters.
  function setAll(value) {
    state.filtered.forEach((a) => {
      if (value) state.whitelist.add(a.username);
      else state.whitelist.delete(a.username);
    });
    renderList();
    updateCount();
  }

  function invertSelection() {
    state.filtered.forEach((a) => {
      if (state.whitelist.has(a.username)) state.whitelist.delete(a.username);
      else state.whitelist.add(a.username);
    });
    renderList();
    updateCount();
  }

  function updateCount() {
    const following = eligibleAccounts().length;
    const targets = unfollowTargets().length;
    updateStatus(`${targets} to unfollow · ${following} you follow · ${state.accounts.length} accounts total`);

    const scope = $('#ig-unfollow-scope');
    if (scope) {
      scope.textContent = `buttons act on ${state.filtered.length} filtered`;
    }
  }

  function updateStatus(text) {
    state.status = text;
    const el = $('#ig-unfollow-status');
    if (el) el.textContent = text;
  }

  function updateProgress(done, total) {
    const bg = $('#ig-unfollow-progress-bg');
    const fill = $('#ig-unfollow-progress-fill');
    if (!bg || !fill) return;
    bg.style.display = 'block';
    fill.style.width = total ? `${(done / total) * 100}%` : '0%';
  }

  function updateControls() {
    const start = $('#ig-unfollow-start');
    const pause = $('#ig-unfollow-pause');
    const cancel = $('#ig-unfollow-cancel');
    const scan = $('#ig-unfollow-scan');
    if (!start) return;

    const busy = state.isRunning || state.isEnriching;
    start.disabled = busy || unfollowTargets().length === 0 || !scanIsTrustworthy();
    pause.disabled = !state.isRunning;
    cancel.disabled = !state.isRunning && !state.isEnriching;
    scan.disabled = busy;
    pause.textContent = state.isPaused ? 'Resume' : 'Pause';
  }

  function log(message) {
    const el = $('#ig-unfollow-log');
    if (el) el.textContent += message + '\n';
    console.log('[ig-unfollower]', message);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function bindEvents() {
    $('#ig-unfollow-close').addEventListener('click', destroy);
    $('#ig-unfollow-overlay').addEventListener('click', (e) => {
      if (e.target.id === 'ig-unfollow-overlay') destroy();
    });

    $('#ig-unfollow-scan').addEventListener('click', async () => {
      try {
        $('#ig-unfollow-scan').disabled = true;
        await collectAccounts();
      } catch (err) {
        updateStatus(`Error: ${err.message}`);
        console.error('[ig-unfollower]', err);
      } finally {
        // Re-enable Scan so a throttled run can be retried, and let
        // updateControls apply the incomplete-scan gate to Start.
        updateControls();
      }
    });

    $('#ig-unfollow-start').addEventListener('click', () => {
      if (state.isRunning) return;
      runUnfollow();
      updateControls();
    });

    $('#ig-unfollow-pause').addEventListener('click', () => {
      state.isPaused = !state.isPaused;
      $('#ig-unfollow-pause').textContent = state.isPaused ? 'Resume' : 'Pause';
      updateStatus(state.isPaused ? 'Paused.' : 'Resuming…');
    });

    $('#ig-unfollow-cancel').addEventListener('click', () => {
      state.cancelRequested = true;
      state.enrichCancel = true;
      state.isPaused = false;
      updateStatus('Cancelling…');
    });

    $('#ig-unfollow-select-all').addEventListener('click', () => setAll(true));
    $('#ig-unfollow-deselect-all').addEventListener('click', () => setAll(false));
    $('#ig-unfollow-invert').addEventListener('click', invertSelection);

    $('#ig-unfollow-search').addEventListener('input', (e) => {
      state.search = e.target.value;
      applyFilters();
    });

    $('#ig-unfollow-rel').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-rel]');
      if (!btn) return;
      state.relationship = btn.dataset.rel;
      applyFilters();
    });

    // any -> only -> exclude -> any
    $('#ig-unfollow-attrs').addEventListener('click', (e) => {
      const chip = e.target.closest('.iguf-chip');
      if (!chip) return;
      const key = chip.dataset.attr;
      const next = { any: 'only', only: 'exclude', exclude: 'any' };
      state.attr[key] = next[state.attr[key]];
      applyFilters();
    });

    $('#ig-unfollow-sort').addEventListener('change', (e) => {
      state.sort = e.target.value;
      applyFilters();
    });

    $('#ig-unfollow-enrich').addEventListener('click', () => {
      if (state.isEnriching) return;
      // Hidden-by-unknown accounts are not in state.filtered, so enrich the
      // relationship+search matches instead and let the attribute filters
      // re-evaluate once the data arrives.
      const scope = state.accounts.filter((a) => {
        if (!matchRelationship(a)) return false;
        const q = state.search.trim().toLowerCase();
        if (!q) return true;
        return (
          a.username.toLowerCase().includes(q) ||
          (a.full_name && a.full_name.toLowerCase().includes(q))
        );
      });
      enrichAccounts(scope);
    });

    // Delegated so thousands of rows cost nothing to wire up.
    $('#ig-unfollow-list').addEventListener('click', (e) => {
      const row = e.target.closest('.iguf-account');
      if (!row) return;
      const checkbox = row.querySelector('input');
      if (!checkbox || checkbox.disabled) return;
      if (e.target !== checkbox) checkbox.checked = !checkbox.checked;
      toggleAccount(row.dataset.username, checkbox.checked);
    });
  }

  /* ---------- Entry ---------- */
  destroy();
  buildUI();
  renderFilterState();
  updateStatus('Click Scan to load your followers and following.');
})();
