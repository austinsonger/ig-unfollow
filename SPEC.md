# Instagram Bulk Unfollower — Specification

> **Approach:** Browser console script (single-file, copy-paste).
> A standalone tool would require Instagram authentication, session management, and likely violate CORS/ToS restrictions. The console script runs in the user’s already-authenticated Instagram session with the least moving parts.

## 1. Goal

Give an Instagram user a lightweight way to review everyone they follow, mark accounts they want to keep, and bulk-unfollow the rest with human-like pacing:

- **4,000 ms** delay between each unfollow action.
- **30,000 ms** pause after every 5 unfollows for the first 30 minutes of runtime.
- After 30 minutes of runtime, the post-batch pause rotates randomly through **4, 5, 6, and 7 minutes**.
- Visual progress, pause/resume, and cancel controls.

## 2. Scope

### In scope

- Run from the browser DevTools console while logged into Instagram.
- Detect the Following list on `instagram.com/*/following/`.
- Scroll the list and collect followed accounts (username + display name + avatar).
- Render a modal UI that lets the user:
  - Search/filter accounts.
  - Check/uncheck accounts to keep (whitelist).
  - Select/deselect all.
  - Start the unfollow run.
- Perform unfollow clicks with the requested delays.
- Show live progress and log errors per-account.

### Out of scope

- Headless/automated login.
- Mobile app automation.
- Persisting data across sessions (local storage could be added later, but not required).
- Any behavior that evades Instagram’s anti-automation measures beyond slow pacing.

## 3. User Flow

1. User navigates to their Instagram profile → “Following” tab.
2. Opens DevTools console and pastes/runs the script.
3. Script opens a modal titled “Instagram Bulk Unfollower.”
4. Script scrolls the Following dialog until all accounts are loaded, collecting them.
5. Each account appears as a row with a checkbox. **Checked = keep following (whitelisted). Unchecked = will be unfollowed.**
6. User reviews, searches, and checks any accounts they want to keep.
7. User clicks **Start Unfollow**.
8. Script unfollows unchecked accounts one at a time:
   - Wait 4,000 ms between each unfollow.
   - After every 5 unfollows, pause 30,000 ms for the first 30 minutes of runtime.
   - After 30 minutes of runtime, the post-batch pause rotates randomly through 4, 5, 6, and 7 minutes.
9. Progress bar updates; user can cancel at any time.

## 4. Technical Design

### 4.1 Detection strategy

Instagram uses obfuscated CSS class names, so the script must avoid hard-coding classes. Instead it targets:

- The dialog with `role="dialog"` that contains the following list.
- Profile links matching `a[href^="/"][href*="/"]`, validated by a regex like `^/[A-Za-z0-9_.]+/?$`.
- The parent row of each profile link as the account card.
- Buttons by their text content: `"Follow"`, `"Following"`, `"Unfollow"`.

If detection fails, the script logs the current DOM snapshot to the console and shows a helper message.

### 4.2 Collection algorithm

```text
function collectAccounts():
    while not reached end of scrollable dialog:
        scroll dialog to bottom
        wait 800 ms for lazy load
        parse newly visible account rows
        if no new accounts after 3 scrolls, assume complete
    deduplicate by username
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
    click "Following" button on the account row
    wait for confirmation dialog
    click "Unfollow" in confirmation dialog
    increment counter
    update progress UI
    sleep 4,000 ms
    if counter % 5 == 0:
        pauseDuration = getBatchPause(elapsed runtime in minutes, counter)
        sleep pauseDuration
```

The random rotation must shuffle the four values and consume them one at a time. When the shuffled list is exhausted, reshuffle and continue. This avoids immediate repeats while keeping the distribution unpredictable.

### 4.4 UI requirements

- Fixed overlay modal, centered, z-index above Instagram’s UI.
- Header with title, count, and close button.
- Search input to filter by username/display name.
- Account list with virtual scrolling or a scrollable container (max height ~60vh).
- Each row: avatar, username, display name, checkbox.
- Bulk actions: “Select All,” “Deselect All,” “Invert Selection.”
- Start/Cancel/Pause buttons.
- Progress bar + status text during unfollow run.

### 4.5 Safety & compliance

- Include a prominent warning that Instagram’s Terms of Service discourage automation and that aggressive use may trigger rate limits or account review.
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
└── instagram-unfollower.js  # Copy-paste console script
```

## 6. Acceptance Criteria

- [ ] Script can be pasted into the console on `instagram.com/<username>/following/` and opens a modal.
- [ ] Script collects the full following list by scrolling.
- [ ] User can check/uncheck accounts to whitelist them.
- [ ] Clicking Start unfollows only unchecked accounts.
- [ ] Each unfollow is spaced by 4,000 ms.
- [ ] For the first 30 minutes of runtime, after every 5 unfollows the script pauses for 30,000 ms.
- [ ] After 30 minutes of runtime, after every 5 unfollows the script pauses for a randomly rotated value from [4, 5, 6, 7] minutes.
- [ ] Cancel button stops the run immediately.
- [ ] Errors for individual accounts are shown without crashing the run.

## 7. Risks & Mitigations

| Risk | Mitigation |
|------|------------|
| Instagram DOM changes break selectors | Use semantic/role-based selectors; include DOM-debug logging; document how to update. |
| Account rate-limit or suspension | Pacing, clear ToS warning, no batch sizes larger than user explicitly triggers. |
| Dialog closes mid-scan | Re-detect dialog; if missing, prompt user to reopen Following list. |
| Conflicting Instagram lazy-loading | Retry scroll up to 3 times with no new accounts before stopping. |

## 8. Future Enhancements (not in v1)

- Persist whitelist to `localStorage`.
- Export/import following list as JSON.
- Support the Followers list for mutual-cleanup use cases.
- Keyboard shortcuts (Ctrl+A select all, Esc close modal).
