# Code review, 2026-12-08

A review of the whole codebase before sharing it beyond the Platform team. Status as of 2026-12-08: 1, 2, 4 and 8 are fixed; 5 is fixed for recording and checking.

## Fix before wider use

1. **Fixed: re-recording overwrote the only good recording** (`record.mjs`, `daily.mjs`). New recordings now go to `captures/<id>/next/` and only replace the current copy once they pass the offline check. The replaced copy moves to `history/`. Tested by forcing a failed re-record (current copy unchanged, exit code 3) and a passing one.
2. **Fixed: the app cached replays until restart** (`app.mjs`, `getReplay`). The cache is now keyed on the file's modified time and size, and failed loads are dropped. Tested by re-recording a creative while the app ran: its page showed the new recording without a restart.
3. **The server is reachable from the network, and sync has no protection** (`app.mjs`). It listens on every interface, so anyone on the same Wi-Fi can open the archive. `POST /api/campaigns/<id>/sync` accepts posts from any web page. Fix: listen on 127.0.0.1 only and check the request's origin on the sync endpoint.
4. **Done in this repo:** `.env.example` is now committed (it was missing from the original folder).

## Worth fixing

5. **Paths depended on the current folder.** Fixed for `record.mjs`, `replay.mjs` and `import-capture.mjs`, which now resolve from the project folder. `scripts.mjs --backfill` still needs to run from the project folder.
6. **Failing creatives are retried first on every run** (`daily.mjs`). With no attempt count, a group that always fails can take every slot in each run.
7. **The offline check and the app choose different fallback files** (`replay.mjs` vs `replay-handler.mjs`). When no exact URL matches, the check takes the first recorded entry for the path and the app prefers the original without a query string, so what passed is not always what is served. Fix: share one lookup.
8. **Fixed: the Discovery page said it ran daily at 07:00.** It now says discovery runs by hand, and the Campaigns header no longer says "Daily".
9. **The launchd file is a template** (`launchd/`). Its Node and project paths must be edited before installing.
