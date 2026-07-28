import { normalizeUsername } from './username.js';

export function normalizeListUser(user) {
  const avatar = user.profile_pic_url || '';
  // Instagram flags default avatars explicitly; the URL pattern is a backstop.
  const anonymous =
    user.has_anonymous_profile_picture === true ||
    /anonymousUser|44884218_345707102882519/.test(avatar);
  const username = user.username || '';
  return {
    id: String(user.pk || user.pk_id || user.id),
    username,
    key: normalizeUsername(username),
    full_name: user.full_name || '',
    avatar,
    is_private: !!user.is_private,
    is_verified: !!user.is_verified,
    has_photo: !anonymous,
  };
}

/**
 * Builds the union of both lists. Every account carries followsYou and youFollow
 * independently, which is what makes the follower-status views possible — a model
 * that stored only accounts you follow has nowhere to put "follows me, I don't".
 *
 * List order is reverse-chronological, so the index is a usable proxy for "when";
 * the API exposes no follow timestamp.
 */
export function mergeFriendships(followers, following) {
  const byId = new Map();

  followers.forEach((account, index) => {
    byId.set(account.id, {
      ...account,
      followsYou: true,
      youFollow: false,
      followerOrder: index,
      followingOrder: null,
      details: null,
    });
  });

  following.forEach((account, index) => {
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

  return Array.from(byId.values());
}

export function matchRelationship(account, relationship) {
  switch (relationship) {
    case 'followers': return account.followsYou;
    case 'nonfollowers': return !account.followsYou;
    case 'mutual': return account.followsYou && account.youFollow;
    case 'fans': return account.followsYou && !account.youFollow;
    default: return true;
  }
}

export function attrValue(account, key) {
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
 * 'any' passes everything. Otherwise an unknown value (details not loaded) fails
 * both directions rather than guessing — guessing would either hide accounts that
 * qualify or queue ones that don't. Callers surface the dropped count.
 */
export function matchAttr(mode, value) {
  if (mode === 'any') return true;
  if (value === null || value === undefined) return null;
  return mode === 'only' ? value === true : value === false;
}

function detailNum(account, key) {
  return account.details && typeof account.details[key] === 'number' ? account.details[key] : null;
}

/**
 * Sorts by a numeric key with unknowns pinned last in BOTH directions. Reversing
 * by swapping the comparator's arguments would also reverse the null handling,
 * floating unknown accounts to the top of every descending sort — so direction is
 * applied only to the comparison itself.
 */
export function nullsLast(getter, dir) {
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
export const SORTERS = {
  username_asc: (a, b) => a.key.localeCompare(b.key),
  username_desc: (a, b) => b.key.localeCompare(a.key),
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
 * Single source of truth for the visible list: tab, follower status, every
 * attribute filter, and the search text combined — then sorted.
 */
export function filterAccounts(accounts, {
  tab = 'active',
  relationship = 'all',
  search = '',
  attr = {},
  sort = 'username_asc',
  whitelist = new Set(),
} = {}) {
  const q = String(search || '').trim().toLowerCase();
  let hiddenUnknown = 0;

  const items = accounts.filter((account) => {
    const listed = whitelist.has(account.key);
    if (tab === 'whitelisted' ? !listed : listed) return false;

    if (!matchRelationship(account, relationship)) return false;

    if (q) {
      const hit =
        account.key.includes(q) ||
        (account.full_name && account.full_name.toLowerCase().includes(q));
      if (!hit) return false;
    }

    let unknown = false;
    for (const key of Object.keys(attr)) {
      const result = matchAttr(attr[key], attrValue(account, key));
      if (result === false) return false;
      if (result === null) unknown = true;
    }
    if (unknown) {
      hiddenUnknown++;
      return false;
    }

    return true;
  });

  items.sort(SORTERS[sort] || SORTERS.username_asc);
  return { items, hiddenUnknown };
}
