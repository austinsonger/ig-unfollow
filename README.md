# Instagram Bulk Unfollower

A single-file browser console script for reviewing and bulk-unfollowing Instagram accounts.

## ⚠️ Warning

Instagram’s Terms of Service discourage automated actions. Using this script may trigger rate limits or account review. Run it slowly, keep the tab active, and use at your own risk. This script does not send any data outside your browser.

## How to use

1. Open Instagram in a desktop browser.
2. Go to your profile and click **Following** (`https://www.instagram.com/YOUR_USERNAME/following/`).
3. Open DevTools (F12) → **Console**.
4. Copy the contents of `instagram-unfollower.js` and paste it into the console, then press Enter.
5. In the modal that appears, click **Scan following**.
6. Review the list. Checked accounts will be **kept**; unchecked accounts will be **unfollowed**.
7. Click **Start unfollow**.

## Timing behavior

- 4 seconds between each unfollow.
- For the first 30 minutes of runtime: 30 seconds pause after every 5 unfollows.
- After 30 minutes of runtime: pauses rotate randomly through 4, 5, 6, and 7 minutes after every 5 unfollows.

You can pause, resume, or cancel at any time.
