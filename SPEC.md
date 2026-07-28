# Instagram Bulk Unfollower — Specification

> **Approach:** Browser console script (single-file, copy-paste) that uses Instagram's internal GraphQL web API.
> A standalone tool would require Instagram authentication, session management, and likely violate CORS/ToS restrictions. The console script runs in the user's already-authenticated Instagram session with the least moving parts.

## 1. Goal

Give an Instagram user a lightweight way to review everyone they follow and bulk-unfollow selected accounts with human-like pacing:

- **4,000 ms** delay between each unfollow action.
- **30,000 ms** pause after every 5 unfollows for the first 30 minutes of runtime.
- After 30 minutes of runtime, the post-batch pause rotates randomly through **4, 5, 6, and 7 minutes**.
- Visual progress, pause/resume, and cancel controls.

## 2. Scope

### In scope

- Run from the browser DevTools console while logged into Instagram on `https://www.instagram.com/`.
- Fetch the full Following list via Instagram's authenticated GraphQL API (`/graphql/query/?query_hash=3dec7e2c57367ef3da3d987d89f9dbc8`).
- Render a modal UI that lets the user:
  - Search/filter accounts.
  - Check/uncheck accounts to keep (whitelisted).
  - Select/deselect all.
  - Export the list to a JSON file.
  - Import a previously exported JSON list.
  - Start the unfollow run.
- Perform unfollow actions via the authenticated web API (`POST /api/v1/friendships/destroy/{userId}/`) with the requested delays.
- Show live progress and log errors per-account.

### Out of scope

- Headless/automated login.
- Mobile app automation.
- Persisting data across sessions (local storage could be added later, but not required).
- Any behavior that evades Instagram's anti-automation measures beyond slow pacing.

## 3. User Flow

1. User logs into Instagram in a desktop browser and opens DevTools Console.
2. Pastes/runs the script. A modal titled "Instagram Bulk Unfollower" appears.
3. User clicks **Load following list**. The script fetches the full following list via Instagram's GraphQL API, paginating through `end_cursor`.
4. Each account appears as a row with a checkbox. **Checked = keep following (whitelisted). Unchecked = will be unfollowed.**
5. User reviews, searches, and checks any accounts they want to keep.
6. (Optional) User clicks **Export list** to download a JSON backup.
7. User clicks **Start Unfollow**.
8. Script unfollows unchecked accounts one at a time via API calls:
   - Wait 4,000 ms between each unfollow.
   - After every 5 unfollows, pause 30,000 ms for the first 30 minutes of runtime.
   - After 30 minutes of runtime, the post-batch pause rotates randomly through 4, 5, 6, and 7 minutes.
9. Progress bar updates; user can cancel at any time.

## 4. Technical Design

### 4.1 Authentication & headers

The script runs inside the authenticated Instagram tab. It reads:

- `ds_user_id` cookie for the viewer's numeric user ID.
- `csrftoken` cookie for the `X-CSRFToken` header.

Required headers for API calls (same-origin, credentials included):

- `X-CSRFToken`
- `X-IG-App-ID: 936619743392459`
- `X-ASBD-ID: 129477`
- `X-IG-WWW-Claim: 0`
- `X-Requested-With: XMLHttpRequest`

### 4.2 Collection algorithm

```text
function fetchAllFollowing():
    userId = read ds_user_id cookie
    cursor = ''
    accounts = []
    while true:
        response = GET /graphql/query/?query_hash=3dec7e2c57367ef3da3d987d89f9dbc8
                   &variables={"id":userId,"include_reel":"true","fetch_mutual":"false","first":"24","after":cursor}
        followData = response.data.user.edge_follow
        for edge in followData.edges:
            accounts.push(edge.node)
        if not followData.page_info.has_next_page: break
        cursor = followData.page_info.end_cursor
        sleep 800 ms between pages
    return accounts
```

### 4.3 Unfollow algorithm

```text
function getBatchPause(elapsedMinutes, counter):
    if elapsedMinutes < 30:
        return 30,000 ms
    else:
        return next value from shuffled rotation [4 min, 5 min, 7 min, 6 min]

for each account not whitelisted:
    if paused or cancelled: stop
    POST /api/v1/friendships/destroy/{userId}/
    body: container_module=profile&nav_chain=...&user_id={userId}
    increment counter
    update progress UI
    sleep 4,000 ms
    if counter % 5 == 0:
        pauseDuration = getBatchPause(elapsed runtime in minutes, counter)
        sleep pauseDuration
```

The random rotation must shuffle the four values and consume them one at a time. When the shuffled list is exhausted, reshuffle and continue. This avoids immediate repeats while keeping the distribution unpredictable.

### 4.4 File format

Exported JSON:

```json
{
  "exportedAt": "2026-07-27T12:00:00.000Z",
  "viewerId": "1234567890",
  "count": 42,
  "accounts": [
    {
      "id": "1234567890",
      "username": "example",
      "fullName": "Example Account",
      "avatar": "https://..."
    }
  ]
}
```

### 4.5 UI requirements

- Fixed overlay modal, centered, z-index above Instagram's UI.
- Header with title and close button.
- Search input to filter by username/display name.
- Relationship filter (exclusive): "All," "Follows me," "Doesn't follow me."
- Attribute filters for "Verified" and "Private," each cycling any → only → exclude. They combine with the relationship filter and the search text.
- Account list with a scrollable container (max height ~40vh).
- Each row: avatar, username, display name, relationship badge, verified/private badges, checkbox.
- Bulk actions: "Select All," "Deselect All," "Invert Selection."
- List actions: "Load following list," "Export list," "Import list."
- Start/Cancel/Pause buttons.
- Progress bar + status text during unfollow run.

### 4.6 Safety & compliance

- Include a prominent warning that Instagram's Terms of Service discourage automation and that aggressive use may trigger rate limits or account review.
- Do not store or transmit any data outside the browser.
- Keep all actions client-side.
- Expose configuration at the top of the script so delays are easy to change:
  - `DELAY_BETWEEN_MS = 4000`
  - `PAUSE_AFTER_EVERY = 5`
  - `INITIAL_PAUSE_DURATION_MS = 30000`
  - `RANDOM_PAUSE_MINUTES = [4, 5, 6, 7]`
  - `RANDOM_PHASE_START_MINUTES = 30`

## 5. File Structure

```
ig-unfollow/
├── SPEC.md                  # This document
├── README.md                # User-facing usage guide
├── instagram-unfollower.js  # Copy-paste console script (source)
└── instagram-unfollower.min.js  # Minified copy-paste console script
```

## 6. Acceptance Criteria

- [ ] Script can be pasted into the console on `https://www.instagram.com/` while logged in and opens a modal.
- [ ] Script fetches the full following list via Instagram's GraphQL API.
- [ ] User can check/uncheck accounts to whitelist them.
- [ ] User can export the list to JSON.
- [ ] User can import a previously exported JSON list.
- [ ] Clicking Start unfollows only unchecked accounts.
- [ ] Each unfollow is spaced by 4,000 ms.
- [ ] For the first 30 minutes of runtime, after every 5 unfollows the script pauses for 30,000 ms.
- [ ] After 30 minutes of runtime, after every 5 unfollows the script pauses for a randomly rotated value from [4, 5, 6, 7] minutes.
- [ ] Cancel button stops the run immediately.
- [ ] Errors for individual accounts are shown without crashing the run.
- [ ] Rate-limit/security-check responses stop the run to protect the account.

## 7. Risks & Mitigations

| Risk | Mitigation |
|------|------------|
| Instagram GraphQL query hash or response shape changes | Surface errors clearly; the query hash is centralized in the `API` config object. |
| Account rate-limit or suspension | Pacing, clear ToS warning, no batch sizes larger than user explicitly triggers, stop on 429/checkpoint responses. |
| Missing `ds_user_id` / `csrftoken` cookies | Error message tells user to log in and refresh. |
| User wants to resume later | Export/import JSON file support. |

## 8. Future Enhancements (not in v1)

- Persist whitelist to `localStorage`.
- Export/import following list as CSV.
- Support the Followers list for mutual-cleanup use cases.
- Keyboard shortcuts (Ctrl+A select all, Esc close modal).
