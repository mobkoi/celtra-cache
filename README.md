---
title: Celtra offline replay
status: running
spec:
created: 2026-12-02
outcome:
---

# Celtra offline replay

**Brief:** [[creative-and-asset-library]] (no spec yet). Related: [[creative-retrieval-and-screenshots]].

## What we're testing
Can a Celtra creative be saved once and then replayed, working and interactive, with no request reaching Celtra?

The brief assumes Celtra creatives stop working once we leave Celtra, so only assets, data and videos are kept. If a saved copy replays offline, case studies could show the real creative instead of a video.

Test creative: Bulgari - Holiday Q426 - MISCRL - Hotspots - Reactive Touch (`0382d1e9`), an interscroller with hotspots.

## How to run it

```bash
npm install
npx playwright install chromium
node record.mjs 0382d1e9            # needs internet; writes captures/0382d1e9/session.har
node replay.mjs 0382d1e9 --explore  # no network; serves everything from the HAR
node serve.mjs 0382d1e9 4317        # try it yourself at http://localhost:4317/
```

- `serve.mjs` serves a recording from localhost, so it can be tried by hand in any browser at phone width. It rewrites every `*.celtra.com` address in the recorded pages and scripts to `localhost:4317/r/<host>/…` and answers from the HAR. Anything missing gets a 404 and is logged. In the app's browser pane it is the `celtra-offline-replay` entry in `.claude/launch.json`.
- `replay-shim.js` is injected by `serve.mjs` into the replay page, before Celtra's scripts. Click-throughs and tracking would otherwise navigate away and lose the ad. The shim catches `window.open` in the page and every same-origin ad frame, cancels navigations away from the page (Navigation API), and catches `navigator.sendBeacon`. It shows a message at the top of the screen instead, for example "Click-through to https://www.grand-seiko.com/ · Celtra click tracker fired · opens in new window". Celtra click trackers carry their payload as base64 JSON in the path (`track.celtra.com/json/<base64>` with `events`, `pixels` and `dest`), and the shim decodes it to show the destination, the tracked events and any third-party pixels. The server answers any `track.celtra.com` request with an empty 204 and logs it as `TRACKER`. Nothing is sent.
- `session.mjs` is the scripted session, shared by both scripts. It opens the creative's public preview (`preview-sandbox.celtra.com/preview/{id}/frame?rp.standalonePreview=1`) on an emulated iPhone 13, scrolls the interscroller into view, presses and holds two hotspots, and scrolls past. It takes a screenshot at each step.
- `record.mjs` saves every response to `captures/{id}/session.har`.
- `replay.mjs` launches Chrome with DNS disabled (`--host-resolver-rules=MAP * ~NOTFOUND`), so nothing can reach Celtra. It answers each request from the HAR: by exact URL first, then by the same URL with any query string. Anything else is aborted and listed as missing. `--explore` also presses the two hotspots the recording never touched.
- `captures/` is git-ignored.

No Celtra login is needed. The preview URL and everything it loads are public.

## Result

The Bulgari creative replays fully offline, including interactions that were never recorded.

- **Capture:** 24 requests, 1.0 MB in total. These are the preview page, Celtra's preview scripts, the ad loader (`cdn.celtra.com/ads/{id}/web.js`), the compiled creative (`cache-ssl.celtra.com/api/creatives/{id}/compiled/web.js`, 629 KB), 11 resized images and 1 runtime asset.
- **Replay:** all 24 requests were served from the HAR. 23 matched exactly. The ad loader matched by path, because its query string carries a timestamp and time zone. Nothing was missing, and the page threw no errors.
- **Visual match:** the first three of the five replay screenshots are byte-identical to the recording. The other two differ by under 1% in file size, which is most likely animation timing.
- **Unrecorded interactions:** the two hotspots the recording never touched also work offline. Each opens its product card ("Serpenti Viper Ring", "Bvlgari Tubogas Bracelet"). The creative loads all four product images up front, so they were already in the HAR.
- **Tracking:** no calls to `track.celtra.com` were made, because the preview has `purpose=preview` set. Replays create no events.

### Second creative: Grand Seiko - Winter Dials - MISCRL - Tabs (`c57f6d45`)

An interscroller with a hero video and a swipeable carousel. It also replays offline, video included.

- **Session:** tap play, let the video run, then swipe three times. The first swipe opens a product panel and the second a grid of four watches.
- **Capture:** 38 requests, 4.3 MB. It includes the 1.4 MB hero video, captured in full. It also includes two of Mobkoi's own scripts from outside Celtra: `static.mobkoi.com/scripts/celtra/mobkoi-celtra-video.es.js` and `storage.googleapis.com/mobkoi-formats/celtra/mobkoi-celtra-scroll.umd.js`.
- **Replay:** all 38 requests were served from the HAR, with nothing missing. 5 of 9 screenshots are byte-identical. The others differ only in the video frame shown at that moment.
- **Page error:** `instructionScene.stopSceneAction is not a function` appears in replay and also online, so it is a bug in the creative, not caused by the replay.
- **Video:** the creative has three videos. Only the hero video was ever requested in this session.

What it changed in the tooling:

- **Installed Chrome:** both scripts now run in installed Google Chrome, with autoplay allowed. Playwright's bundled Chromium cannot play H.264 video.
- **Popups and tracking:** recording now closes popups and blocks tracking hosts. An early swipe registered as a tap, and opened the click-through to mobkoi.com in a popup. That popup made 145 requests, including Google Analytics and one `track.celtra.com` click event.
- **Swipes:** sessions support swipes and per-creative steps (`TAPS` in `session.mjs`), and find the ad on the page instead of using fixed positions.
- **Other hosts:** `serve.mjs` rewrites every host in the recording, not only Celtra's.

### Third creative, picked at random: Nike - NikeSKIMS - Stretch Knit (`479dd40b`)

An animated display interscroller with tiles (Fashion, KPI CTR), from campaign Nike - NikeSKIMS - USA - 26Q1. It replays offline with the default session, with no creative-specific steps.

- **Default session:** the session alone captured only 20 of the creative's 47 files. All 27 `Tile_Img` images were missing, although the compiled bundle references each of them.
- **Pre-fetch step:** every session now ends by reading the bundle's file list (`{"name", "blobHash"}` pairs) and fetching any file the session did not reach, at full size. With it, all 47 files are saved and the recording is 2.9 MB. The replay served all 60 requests, with nothing missing and no page errors. Replays run the same step, which also confirms the files are in the recording.

### Product card

`serve.mjs` now opens on a product card for the creative (`http://127.0.0.1:<port>/`, built by `card.mjs`). It shows three panels, top to bottom:

- **Creative:** the metadata from `captures/<id>/meta.json`, which comes from the Celtra API. That covers campaign, sector, format, creative format and type, KPI, product, delivery, device, dates and trafficking status, plus counts for the assets and the recording.
- **Assets:** every file with a thumbnail served from the recording, file name, type, pixel size, length, file size, and whether a copy is saved. Each links to the full-size file.
- **Preview:** the offline replay in a phone frame. Click-through messages appear inside it.

The phone frame loads from `localhost` while the card is on `127.0.0.1`. The different origin stops Celtra's runtime at the phone frame, so it doesn't measure the card around it. Tested in Chrome: the ad renders in the frame, and Shop Now shows "Click-through to https://www.nike.com/w/nikeskims-21jwlz4csx8zb2asd" without leaving the page.

`meta.json` was written by hand from the Celtra API for this creative. A batch export would write it automatically.

### Catalog database

Collected information goes into a local SQLite catalog, `data/catalog.sqlite`, which is git-ignored. The schema is in `db.mjs` and maps one to one onto BigQuery or Postgres later.

| Table | One row per | Holds |
| --- | --- | --- |
| `campaigns` | Celtra campaign (top-level folder) | name, brand id, sector, holding company, secondary brand, dates, archived, raw JSON |
| `creatives` | creative | campaign, name, format, product, SDKs, platforms, device, size, KPI, creative format and type, trafficking status, dates, preview and thumbnail URLs, raw JSON |
| `files` | file a creative uses | blob hash, name, type, size, width, height, duration |
| `captures` | recording | request count and size, files referenced, loaded and pre-fetched, page errors, and the offline replay result (`replay_ok` or `replay_failed`) |
| `attribute_values` | custom attribute value | Celtra's value id and its label, e.g. Sector = Fashion |
| `catalog` (view) | creative | creative joined with campaign, file count and size, and latest capture status |

How it fills:

- **`collect.mjs`** reads the Celtra API: attribute labels, every campaign folder, then one creatives call per campaign with its files. It is read-only and throttled, and it skips campaigns whose modified time has not changed. It needs a Celtra API app in `CELTRA_APP_ID` and `CELTRA_APP_SECRET`. Not yet run: no API credentials were available. The calls and fields are the ones tested through the browser.
- **`record.mjs`** adds a capture row after each recording. **`replay.mjs`** stores the offline replay result on it.
- **`import-capture.mjs`** loads a creative from what is on disk, without the API. That is `meta.json` if present, plus the full file list (name, hash, size, dimensions) read from the compiled creative inside the recording.

The product card reads the catalog on each request, and shows the replay check, for example "Passed · 106 requests served, 0 missing".

The catalog now holds the three creatives tested here. All have every file saved and passed offline replay:

| Creative | Campaign | Sector | Type | Files | Recording |
| --- | --- | --- | --- | --- | --- |
| Bulgari - Holiday Q426 - Hotspots (`0382d1e9`) | Miki's Test | DEMOS | Hotspot | 63 (17.2 MB) | 18.1 MB |
| Grand Seiko - Winter Dials - Tabs (`c57f6d45`) | Grand Seiko - Winter Dials - FR - 26Q4 | Luxury Accessories | Tabs | 70 (13.7 MB) | 17.2 MB |
| Nike - NikeSKIMS - Stretch Knit (`479dd40b`) | Nike - NikeSKIMS - USA - 26Q1 | Fashion | Display Animated | 47 (1.7 MB) | 3.0 MB |

The pre-fetch step now counts a file as loaded only when its original was downloaded. A resized image (`?transform=…`) or a video played through Celtra's 480p stream (`/videoStream/`) is not the original. Before this change, Grand Seiko's 2.9 MB hero video was saved only as the stream, and Nike's tiles only resized.

### Catalog app

`node app.mjs 4320` opens a catalog at `http://127.0.0.1:4320/`. It is the `celtra-catalog` entry in `.claude/launch.json`. Sync needs the Celtra API credentials in `.env`.

- **Campaigns:** every Celtra campaign by name, from one indexing request (8,584 top-level folders, 8,501 of them campaigns). Search by name, and filter by sector, folder type (campaign, template, demo folder) and sync state. Synced campaigns list first, with creative and placement counts. Each row has a Sync or Resync button.
- **Campaign page:**
  - The campaign's metadata: sector, holding company, countries, creative formats, goals, brand id, dates and a link to Celtra.
  - Counts of creatives, placements, distinct files (and how often they are reused), total size and creatives saved offline, plus a chip for each creative type.
  - A grid of creatives with Celtra thumbnails, and the placements table showing which creative each serves.
- **Creative page:** the product card. A synced creative plays from its recording, served by the app under `/c/<id>/r/`.

The app never shows Celtra's live creatives.

- **Synced creatives:** a creative counts as synced only once its preview has been recorded and has passed the offline check. Its grid thumbnail is the recording's own screenshot.
- **Every other creative:** marked **Not synced · Awaiting preview**. Its card shows a placeholder phone, and its files are listed from the metadata without thumbnails. No page loads anything from Celtra.
- **Campaign wording:** pulling a campaign's metadata is called syncing its **details**, so "synced" always refers to a creative's preview.
- **Placements:** the placements table lists each Celtra placement ID.

Syncing a campaign takes 3 requests (folder, creatives with files, placements), sent through one shared limiter at 1 request per second. The button shows each step and reloads when done. `collect.mjs` uses the same code (`celtra.mjs`) from the command line, for example `node collect.mjs --recent 10`.

Synced so far: the 10 most recently modified live campaigns, from one run of 32 requests in 51 seconds. They include Cartier - Love - GLOABL - 27Q1 (13 creatives, 12 placements, 39 distinct files used 132 times), Hennessy, Rolex, Creed and Puma. Together that is 63 creatives and 35 placements. Campaign placement names often encode the deal route, for example `CEL_EQUPG_US_PGMISCRL`.

Limits, not yet tested:

- **Click-throughs:** "Discover more" and other links open the brand's site. They fail offline, as expected.
- **Unrecorded steps:** anything the session does not trigger is not captured, for example the two Grand Seiko videos never requested. Each creative needs a session that reaches all its panels, or a fallback that downloads every file hash in the compiled bundle.
- **Viewport:** images are resized for the screen size, so a replay must use the recorded device.
- **Fonts:** this creative used none from Typekit or Google Fonts. Licensed web fonts may not load from a copy.
- **Licensing:** the compiled bundle contains Celtra's runtime. Check the Celtra contract before using copies after we leave.

This contradicts the brief's assumption that Celtra creatives "will not work" once we leave Celtra, at least for this creative.

## Decision
