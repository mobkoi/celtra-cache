# Code review, 2026-12-08

A review of the whole codebase before sharing it beyond the Platform team. None of these is fixed yet. The first four matter before anyone else runs it day to day.

## Fix before wider use

1. **Re-recording overwrites the only good recording** (`record.mjs`, `daily.mjs`). Discovery re-records a creative when it changes in Celtra, writing straight over `captures/<id>/session.har`. If the new recording or its offline check fails, the working copy is already gone. Fix: record into a temporary folder and keep the previous recording until the new one passes.
2. **The app caches replays until restart** (`app.mjs`, `getReplay`). A re-recorded creative keeps playing the old recording, and one that failed to load (for example, read while being written) errors until restart. Fix: key the cache on the HAR's modified time and drop failed loads.
3. **The server is reachable from the network, and sync has no protection** (`app.mjs`). It listens on every interface, so anyone on the same Wi-Fi can open the archive. `POST /api/campaigns/<id>/sync` accepts posts from any web page. Fix: listen on 127.0.0.1 only and check the request's origin on the sync endpoint.
4. **Done in this repo:** `.env.example` is now committed (it was missing from the original folder).

## Worth fixing

5. **Paths depend on the current folder** (`record.mjs`, `replay.mjs`, `import-capture.mjs`). They use `captures/<id>` relative to where you run them, while the app resolves from the project folder. Run commands from the project folder until fixed.
6. **Failing creatives are retried first on every run** (`daily.mjs`). With no attempt count, a group that always fails can take every slot in each run.
7. **The offline check and the app choose different fallback files** (`replay.mjs` vs `replay-handler.mjs`). When no exact URL matches, the check takes the first recorded entry for the path and the app prefers the original without a query string, so what passed is not always what is served. Fix: share one lookup.
8. **The Discovery page still says it runs daily at 07:00** (`app.mjs`, `SCHEDULE`). The schedule was removed on 2026-12-03.
9. **The launchd file is a template** (`launchd/`). Its Node and project paths must be edited before installing.
