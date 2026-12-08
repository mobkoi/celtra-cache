# How it works

Plain Node.js (ES modules), no framework and no build step. SQLite through `better-sqlite3`, Playwright with installed Chrome, and Tabler for the interface, served from `node_modules` so the app works offline.

## The pieces

```
Celtra API ──► celtra.mjs ──► data/catalog.sqlite ◄── views.mjs ◄── app.mjs ◄── browser
 (metadata)     (1 req/s)          ▲                                  │
                                   │                                  ▼
Celtra preview ──► record.mjs ──► captures/<id>/session.har ──► replay-handler.mjs
 (public page)     session.mjs          │                        (+ replay-shim.js)
                                        ▼
                                   replay.mjs (offline check) ──► captures.status
```

| File | Role |
| --- | --- |
| `app.mjs` | The catalog web server: pages, the sync API, saved replays, vendor files. |
| `views.mjs` | Every page as an HTML string, plus the page scripts (preview scaling, live log, click points, Reset). |
| `db.mjs` | Schema, migrations and upserts for `data/catalog.sqlite`. |
| `celtra.mjs` | Celtra API client. Read-only (GET only), one shared queue at a set rate, retries on 429 and 5xx. |
| `collect.mjs`, `daily.mjs`, `sample.mjs` | Command-line runs: sync, discovery, test samples. |
| `session.mjs` | The scripted session shared by recording and checking: open the preview, scroll the ad in, run any per-creative taps or swipes, scroll past, then fetch every file the creative references. |
| `captures.mjs` | Where saved copies live, and how a new one replaces the current one. |
| `record.mjs` | Records the session in Chrome into a HAR in a staging folder, with tracking and popups blocked. |
| `replay.mjs` | Runs the same session with DNS disabled, answering every request from the HAR. Missing requests fail the check. Keeps a new recording only if it passes. |
| `import-capture.mjs` | Adds a recording to the catalog: capture stats, the creative's full file list and which files are used. |
| `replay-handler.mjs` | Serves a recording over HTTP: rewrites every recorded host to the local server, answers from the HAR, supports byte ranges for video. |
| `replay-shim.js` | Injected first into every replayed page (see below). |
| `clickpoints.mjs`, `mechanics.mjs`, `scripts.mjs` | Read the creative's object tree and custom code: click points, galleries, triggers, and which Mobkoi template a script comes from. |
| `tag.mjs` | AI content tags from screenshots, the largest images and metadata, with Claude Haiku 5.5 structured output. |
| `card.mjs`, `card-data.mjs`, `serve.mjs` | The original single-creative card and server, kept for one-off use. |

## Recording and the offline check

1. `record.mjs` opens `preview-sandbox.celtra.com/preview/<id>/frame?rp.standalonePreview=1` on an emulated iPhone 13. This page is public; no Celtra login is needed.
2. The session scrolls the ad into view, runs any steps for that creative (`TAPS` in `session.mjs`), waits for video, and scrolls past.
3. It then reads the compiled creative's file list and downloads every file the session did not load, at full size. Resized images and video streams do not count as the original.
4. The HAR is saved to `captures/<id>/next/session.har`, a staging folder (`captures.mjs`).
5. `replay.mjs` runs the same session in Chrome with DNS disabled. Each request is answered from the HAR, by exact URL and then by URL without the query string (some carry timestamps).
6. If nothing is missing, or the creative has no copy yet, the new recording becomes the current copy: the old one moves to `captures/<id>/history/<time>/`, and a `captures` row is added with status `replay_ok` (or `replay_failed`). If the check fails while a current copy exists, the current copy stays and the new one moves to `captures/<id>/failed/`. A failed re-record never loses a working copy.

The app reloads a recording when its file changes, so a new copy shows without a restart.

## Serving a replay

`app.mjs` serves a recording under `/c/<id>/r/<host>/<path>`. `replay-handler.mjs` rewrites every recorded host in pages, scripts and escaped JSON (`https://cdn.celtra.com/...` becomes `http://localhost:4320/c/<id>/r/cdn.celtra.com/...`), so the creative only ever talks to the local server. `track.celtra.com` is answered with an empty 204 and never forwarded.

### Why two hosts

Pages are served on `127.0.0.1` and replays on `localhost`. To the browser these are different origins. Celtra's runtime looks for the highest window it can reach to measure the page, and the different origin stops it at the phone frame, so it does not measure the catalog page around it. A page request on `localhost` is redirected to `127.0.0.1`.

### The replay shim

`replay-shim.js` is injected into every replayed HTML page before Celtra's scripts. It:

- **Keeps click-throughs on the page:** catches `window.open`, top navigation, `SDKAdapter.openBrowser` and beacons, and shows what would have opened instead.
- **Stands in for viewability:** fires a screen's `enterView` triggers when it is half on screen, since Celtra's viewability signal does not reach the ad offline.
- **Draws click points:** outlines objects (`celtra-object-<localId>`) that match the catalog's click points, following scroll and animation.
- **Runs click points:** calls Celtra's own `fireTriggers` on an object, or moves galleries and swipe sections, when a row is run from the page.
- **Reports to the page:** what is on screen, triggers as they fire, custom events the creative reports, and click-throughs.

The catalog page and the replay talk over `postMessage`. Message types: `rp-ready`, `rp-hotspots`, `rp-hotspots-focus`, `rp-hotspots-run`, `rp-run-result`, `rp-hotspots-count`, `rp-visible`, `rp-log`, `rp-show-ad`. Both sides check the message source.

## The catalog

| Table | One row per |
| --- | --- |
| `campaigns` | Celtra top-level folder. Indexed rows have name, dates and attributes; synced rows add countries, goals, formats and `synced_at`. |
| `creatives` | Creative, with format, product, device, size, KPI, custom attributes and raw JSON. |
| `files` | File a creative lists, with hash, size, dimensions and whether the ad uses it (`is_used`). |
| `placements` | Celtra placement, with the creatives it serves. |
| `captures` | Recording and its offline check. The latest row per creative decides whether it is synced. |
| `click_points`, `creative_units` | Click points and the full object tree they come from. |
| `click_stats` | Clicks and views per click point, a hand-refreshed snapshot from Cube. |
| `creative_scripts` | Custom-code scripts and the Mobkoi template each matches. |
| `content_tags` | AI tags, with tokens and cost. |
| `attribute_values` | Labels for Celtra's custom attribute value ids. |
| `runs` | One discovery run. |

Columns added after the first version are added on startup by `migrate()` in `db.mjs`.

## Celtra API use

All calls are GET requests to `hub.celtra.com/api`, with basic auth from `.env`, through one queue at 1 request per second.

| Call | Used for | Requests |
| --- | --- | --- |
| `/accounts/<id>` | Attribute labels | 1 per process |
| `/folders?accountId=` | Index every campaign | 1 |
| `/folders/<id>`, `/creatives?rootFolderId=`, `/placements?folderId=` | Sync one campaign | 3 |
| `/creatives/<id>?fields=units` | Click points and object tree | 1 per creative |

Recording uses only the public preview, not the API.
