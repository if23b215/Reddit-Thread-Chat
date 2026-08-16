# Reddit Thread Chat

Browser add-on that turns a Reddit comment thread into a chat overlay by scraping pages visible to the browser.

## Install In Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Click `Load Temporary Add-on...`.
3. Select `manifest.json` from the project directory.
4. Open any Reddit post URL under `/r/{subreddit}/comments/{post_id}/...`.

The add-on injects a `Thread Chat` button in the lower-right corner of the Reddit page.
The overlay includes refresh interval and `Delay` selectors. Drag the top-left corner of the chat panel to resize it.

## How It Updates

- Scrapes comments already visible in the current Reddit page DOM.
- Polls the matching `old.reddit.com` HTML page through the extension background script.
- Parses top-level comment nodes, tracks comment IDs, and appends unseen comments.
- Skips replies to comments.
- Shows batches of new comments one at a time using the configured delay.
- Flushes the pending queue immediately when 20 or more new comments are waiting.
- Alternates message backgrounds for easier scanning.
- Uses your browser's normal Reddit access. It does not bypass private communities, login walls, content restrictions, or network blocks.

## Optional Helper Page

The included local server only serves the install instructions:

```powershell
node server.mjs
```

Then open `http://127.0.0.1:4173/`.
