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

### Daily discovery

`daily.mjs` is run by hand. It used to run once a day at 07:00 through launchd (`launchd/com.mobkoi.celtra-catalog.daily.plist`); that schedule was removed on 2026-12-03 and the installed copy moved to `~/Backups/celtra-archive/launchagents-disabled/`. To turn it back on, copy the plist into `~/Library/LaunchAgents` and run `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.mobkoi.celtra-catalog.daily.plist`. Use `caffeinate -i node daily.mjs` so the Mac does not sleep mid-recording. Each run:

1. **Indexes every campaign.** One API request.
2. **Syncs details.** It picks campaigns that are new or changed since discovery began, plus any left over from earlier runs, and syncs their details at 3 requests each.
3. **Saves previews.** For creatives that are not archived and have no passing recording (or have changed since theirs), it records, fetches every file and checks the replay offline. That makes them **Synced**.

It is gentle by default: API calls go one per second, at most 20 campaigns and 25 creatives per run, and creatives are recorded one at a time. Anything over the limits waits for the next run. Older campaigns are not part of the daily run; backfilling them is a separate decision.

Each run is a row in the `runs` table and a line in `data/daily.log`. The app's Discovery page lists them.

- `node daily.mjs --dry-run` lists what a run would do, and sends only the index request.
- `launchctl kickstart gui/$(id -u)/com.mobkoi.celtra-catalog.daily` runs it now.
- `launchctl bootout gui/$(id -u)/com.mobkoi.celtra-catalog.daily` removes it.

First runs, 2026-12-02:

- **Dry run:** found 2 new campaigns (Rolex Zendaya HK, Pisa 1940) and 53 creatives awaiting a preview.
- **Small real run:** limited to 1 campaign and 2 creatives. It synced Rolex Zendaya HK and saved 2 LA Times creatives, both passing, in 5 API requests.
- **Next dry run:** Pisa 1940, left over, was first in line.

Fix found on the way: a recording used to re-import its creative from disk, which overwrote the API's row and blanked the campaign link and archived flag. Now API metadata always wins, and the import only fills creatives the API has not seen.

### Interface

The app uses [Tabler](https://tabler.io) (`@tabler/core` 1.7.5 and `@tabler/icons-webfont` 3.52.0). Both are served from `node_modules`, so the app works offline.

- **Campaigns:**
  - A filter sidebar with counts for sector, year created, folder type, details, previews and status.
  - Search by name that updates the results and the counts as you type, without reloading.
  - Sorting by modified, created, name or most synced creatives.
  - A table with a progress bar of synced creatives per campaign.
- **Creatives:** searches creatives across all campaigns by creative or campaign name, with filters for preview state, creative type, format, KPI, sector and status. It shows cards with the recording's screenshot, or "Awaiting preview". This is the page for finding past work for case studies.
- **Campaign:** stat cards, details, creative type chips that link to the filtered creatives, the creatives list, and placements with IDs.
- **Creative:** details and assets beside the phone preview, plus the offline check result.
- **Discovery:** the daily runs, with how many campaigns and creatives each one synced, how many are waiting, and its errors.

`card.mjs` remains for `serve.mjs`, the single-creative server.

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

### Used and unused files

A creative's file list in Celtra includes files that nothing in the ad uses. They are usually left over from the template it was copied from, sometimes from another brand. Grand Seiko - Winter Dials lists 3 videos, but only IceForest-VV.mp4 plays. The other two show someone in sunglasses and someone in black leather.

- **How usage is worked out:** each element of the creative points to its files by local ID (`fileLocalId`, `videoLocalId`, `pictureLocalId` and so on). A file is used when any element points to it. Element names can mislead: Nike's tile elements are still called `Tile_Img1@2x`, but point to `1a@2x.jpg`.
- **Counts:** Bulgari uses 11 of 63 files, Grand Seiko 26 of 70, Nike 20 of 47, and each LA Times creative uses 1 of 5 or 6.
- **Where it is stored:** saving a recording stores `files.is_used`, and refreshing a campaign from the API keeps it.
- **In the app:**
  - **Videos panel:** shows the videos the ad plays, with the unused ones collapsed and labelled.
  - **Assets table:** lists used files first and marks each Used or Unused.
  - **Video filter:** "Has video" counts only videos the ad uses.
- **In tagging:** tagging only sends images the ad uses, which nearly halved Bulgari's input tokens. It also checks each image's real type from its bytes, because one Bulgari file was served as a JPEG but is not one.
- **Pre-fetch:** the pre-fetch step still saves unused files, so the archive keeps everything the creative held.

### Click points

`GET /api/creatives/{id}?fields=units` returns a creative's full object tree, which is what the Celtra editor works from (86 KB for Grand Seiko). `clickpoints.mjs` walks it and keeps every object with a trigger, recording:

- **Trigger:** what fires it, e.g. tap, item in view, video complete.
- **Actions:** e.g. `goToURL` with its URL and report label, or `trackCustomEvent` with its label.
- **Kind:** click-through, interaction, or another behaviour such as play or sound.
- **Position:** its box within its container, as the editor shows it. Positions are not combined into screen positions: containers can be wider than the screen (275% for Grand Seiko's sections) and move as the ad is swiped.
- **Hidden at start:** whether the object begins hidden.

The `creativeClickEvents`, `destinationEvents` and `trackingEvents` fields list the same labels, but without objects, positions or URLs.

- **Storage:** click points are stored in `click_points`. The daily task fetches them after each successful save, at one request per creative. `node collect.mjs --click-points` backfills saved creatives: 25 creatives took 25 requests and 25 seconds.
- **Click counts:** counts come from Cube's `creative_engagements`, by creative name and event name, and are matched to labels after normalising (`clickSiteImg9-Panel2` is `Image 9 - Panel 2`). They are stored in `click_stats` as a snapshot. The app has no Cube access, so the snapshot is refreshed by hand for now.
- **Cube coverage:** coverage is thin for the archive. Of the 25 saved creatives, only Nike's served copy is in Cube ("…PGMISCRL…", 1.53 million views), and all 19 of its events match a click point, e.g. Click Footer 505 clicks. The app looks up the creative's name and its "PG" twin.
- **Creative page:** the Click points panel lists click-throughs and interactions with trigger, position and destination, plus clicks and rate where Cube has them. It flags click-throughs to a different site than the rest as "possibly a leftover", e.g. Grand Seiko's tiffany.com and mobkoi.com clicks.
- **On the preview:** Celtra renders each object as an element with id `celtra-object-<localId>`, the same id stored in `click_points`. "Show click points" on the creative page outlines click-throughs (salmon) and interactions (lavender, dashed) on the playing replay, following scroll and animation and clipped to the ad's visible window. Hovering a row in the Click points panel highlights that one. Points on screens or tabs not shown yet appear when the ad reaches them. Drawn by `replay-shim.js`; nothing is sent anywhere.
- **Run from the table:** clicking a row in the Click points panel runs that click point in the preview. The shim calls Celtra's own `fireTriggers(<trigger>)` on the object (tap, gallery item focus or video cue point), after scrolling the ad into view, so the creative's own actions run. Click-throughs show the usual message instead of leaving. Checked on Grand Seiko's footer click-through. Its expanding side tabs run custom JavaScript and showed no visible change from a scripted or a real tap, so interactions are not yet confirmed visually.
- **Interactions panel (from the object tree):** `mechanics.mjs` reads the creative's tree for what it does for the viewer, not what it reports: galleries and card stacks (item count, auto-advance, loop), custom-code widgets, video settings, and each trigger described by its effect ("Tap: runs script goToSection2", "Card comes into view: shows clickSitePanel1"). Tracking labels are secondary text; measurement objects (billing point, CPX Measure) are left out; click-throughs have their own card. The tree is saved in `creative_units` whenever click points are fetched, so it can be re-read without asking Celtra. Only Grand Seiko has a saved tree so far; the other saved creatives need one request each to fetch theirs.
- **Creative page layout (2026-12-02):** one tabbed card beside the pinned preview: Overview (details and videos), Interactions, Click-throughs, Content (AI tags) and Assets, with counts on the tabs. The open tab is kept in the address (e.g. `#tab-interactions`), so links can point at one. Interactions and click-throughs are compact lists, not tables: an icon for action, event or link, then what it does, with clicks and rate on the right where Cube has them. Any row with a play button runs in the preview.
- **Custom code and Mobkoi templates (2026-12-02):** `scripts.mjs` reads each creative's custom-code scripts from its saved recording (no Celtra request), stores them in `creative_scripts`, and tags each with the Mobkoi template it comes from, recognised from the code (wiki link or tell-tale code): Hotspot Reactive Touch, Custom swipe between sections, Custom video controls, Scroll controller. Of the 25 saved: 1 reactive touch (Bulgari), 1 custom swipe (Grand Seiko), 15 with custom video controls. Interactions built in custom code are listed from the template's own settings (e.g. Bulgari's `options.hotspots`: hs1 → Img1 → cta1), not from object names, so any creative built on the same template is covered. `node scripts.mjs --backfill` refreshes them; new recordings save them on import.
- **"Ad scrolls into view" offline:** Celtra's viewability signal does not reach the ad in the offline replay, so `enterView` triggers never fired. Bulgari's intro never played and its hotspots (hidden until frame 60 of that intro) never appeared. The replay shim now fires a screen's `enterView` triggers once, when that screen is at least half on screen; the creative's own "run once" rules stop a double run. Checked on Bulgari: after scrolling, the intro plays, all four hotspots appear, and running hs1 makes the creative log its own `intHotspot-Img1` event. The image under the simulated finger was not caught on screen, so that part is not visually confirmed.
- **Viewer actions vs events:** the Interactions panel lists what the viewer does (tap, swipe, drag, press, shake, tilt) separately from events the creative reacts to (a card coming into view, a screen appearing, the ad scrolling into view, video cue points and endings). Each event shows what usually sets it off, e.g. a card comes into view "after a swipe, or when the gallery moves on by itself". Events are listed in viewing order. Card events can still be set off from the table, by moving the gallery to that card.
- **Running interactions:** tap rows fire Celtra's own trigger. Gallery rows move the gallery (`nextItem` / `goToItem`); when the gallery sits in a section off to the side, the replay first drags the ad across like a viewer (mouse down, 24 moves over half a second, mouse up, 35% of the width), until the gallery is in view. Creatives with their own swipe code (a custom-code widget named like "swipeDetector") also get "Swipe left" and "Swipe right" rows. These move exactly one section: the replay measures where each object named "Section N" starts inside the swipe content, drags that distance slowly and holds still before letting go, so the swipe code's momentum adds nothing (Grand Seiko scrolls freely and does not snap). Checked on Grand Seiko: 0 → Section 2 (281 px) → Section 3 (656 px, the end) and back. Checked on Grand Seiko: Swipe (Cards) brings Section 2 into view and moves the stack on.
- **Grand Seiko's side tabs are broken in the creative itself:** their scripts call `unit.swipeController.scrollTo(...)`, but the swipeDetector code keeps its controller in a local variable and never sets `unit.swipeController`, so the tabs do nothing. This is not caused by the replay. Another script also throws "Cannot read properties of null (reading 'scroller')", looking for a Pannable the creative does not have (a template leftover); these are the page errors in its offline check.
- **Object trees:** `node collect.mjs --trees` saves trees for synced creatives that lack one (one request each). All 25 saved creatives have one (24 fetched on 2026-12-02 in 24 requests). Galleries found: Stack, SwipeyGroup (swipe gallery), Transitions (rotating image); widgets: Pannable, StoreLocator3, Ambience (particle effect).
- **Click-throughs inside the catalog page:** in a cross-origin frame Celtra opens click-throughs with `window.top.location`, which would have taken the catalog page away. The shim now catches Celtra's `SDKAdapter.openBrowser` in each ad frame, and the preview iframe is sandboxed without top navigation as a backstop.
- **Workspace layout (2026-12-02):** on a desktop window (at least 992 by 620 px) the creative page fills the window with no page scroll: details and tabs on the left, the phone in the middle at the full height available, and the live log on the right. Each column scrolls on its own. The ad renders at a real phone width (375 px) and is scaled to fit, so its layout matches a phone. Narrower windows stack the columns and scroll as before. Checked at 1280 by 760, 1920 by 1080 and 900 wide.
- **Reset (2026-12-02):** replaces the Reload icon on the preview. Celtra has no general way to return a running ad to its first frame, so Reset restarts it from the saved recording (local, no Celtra request) and, once the page has loaded, scrolls the ad straight into view. The log gets one "Reset" line. Checked on Grand Seiko (from Section 2 back to the video, in view) and Bulgari (its intro starts again).
- **Click points off by default:** the overlay shows only when "Click points" is pressed. Hovering a row outlines just that point, and running a row no longer turns the overlay on.
- **Rows not on screen:** the preview reports which points are on screen now, and rows whose point is not are dimmed with "Not on screen right now". Gallery and section swipe rows always run, since they move the ad themselves. On Grand Seiko, 6 rows are dimmed before the ad is in view, and 2 (play and replay, hidden while the video plays) once it is.
- **Live log:** under the preview, newest first. It lists runs from the panel, viewer actions and events as Celtra fires them (real taps in the phone included, via Celtra's shared `fireTriggers`), custom events the creative reports (via `Creative.trackCustomEventAction`, e.g. "Reports intExpandSection2", video quartiles), click-throughs it would open, and notes when a run did nothing visible. Celtra's preview sends no tracking, so custom events are caught where the creative reports them, not on the network. Trackers can be hidden with a checkbox. Grand Seiko's broken tabs show up plainly: "Tap · tapTo2", "Reports intExpandSection2", and no movement.

### 20-creative sample, 2026-12-02

`sample.mjs` picked 20 random live campaigns from 2019 to 2026, one mobile-web creative each, using 61 API requests. All 20 were saved and passed the offline check. Tagging all 20 with Claude Haiku 5.5 cost $0.021.

- **Sensitive flags:** they worked where expected: alcohol on The Macallan, trading on BlackRock iShares.
- **Verticals:** most were right. One clear miss: The Macallan was tagged "Beauty-Other" although its subcategory is "Whisky".

### Video recordings of creatives (deferred 2026-12-02)

No video of each creative in action is made yet: the scroll, taps and autoplay. That was deferred because it can be done later, offline. Playwright can record the replay's scripted session from the saved copy, with no request to Celtra, so saved creatives can get videos at any time. Interscrollers and autoplay video would record well. Creatives that need specific taps or swipes need a scripted session to show their best part. Mobkoi branding and client usage rights are separate steps (see [[creative-and-asset-library]]).

### Content tagging (deferred 2026-12-02)

Celtra's Sector field only covers 2024 onwards (92 to 100% filled; 2 to 7% for 2015 to 2023), and it has no gambling or alcohol value. Two ways to add content tags were explored. Neither is built.

- **CRM categories by brand:** Mobkoi's CRM has tier, IAB category and detailed categories, including Gambling (62 campaigns) and Alcoholic Beverages (173). Matching on the brand at the start of each Celtra campaign name links 62% of Celtra campaigns to a CRM brand (5,269 of 8,501, from a partial CRM pull). That includes 54 to 69% of 2018 to 2023, and gambling brands such as PokerStars, Sky Bet and DraftKings.
- **AI tagging:** this would read each synced creative's screenshot and key assets, because on-screen copy is baked into images. The estimate is about 5,000 input and 400 output tokens per creative, unmeasured. For roughly 50,000 creatives that is about $35 on Claude Haiku 5.5 or $700 on Claude Sonnet 5.5 at list prices, half that with the Batch API. Deferred by Nathan. The suggested first step is a test on 50 creatives comparing the two models.

**Haiku test, 2026-12-02:** `tag.mjs` tags synced creatives with Claude Haiku 5.5 at effort `low`, using structured output. For each creative it sends up to 4 recording screenshots, the 3 largest original images and the known metadata, including click-through domains read from the creative. It stores the result in `content_tags`.

Run on the 5 synced creatives:

| Creative | Brand | Category | Tier | Sensitive | Confidence | Tokens (in+out) | Cost |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Grand Seiko - Winter Dials | Grand Seiko | Luxury watches | Luxury | none | medium | 4,914+384 | $0.00068 |
| LA Times - Platoon - Pajaros | Platoon | Classical music recordings, Grammy consideration | Unknown | none | high | 5,260+776 | $0.00091 |
| LA Times - Platoon - Emily | Platoon | Classical music recordings | Unknown | none | medium | 5,261+593 | $0.00082 |
| Bulgari - Holiday Q426 - Hotspots | Bulgari | Luxury jewelry | Luxury | none | high | 12,370+389 | $0.00143 |
| Nike - NikeSKIMS - Stretch Knit | Nike x SKIMS | Activewear and loungewear | Premium | none | high | 3,787+797 | $0.00078 |

- **Cost:** $0.0046 for all 5. That averages $0.0009 per creative, about $46 per 50,000 creatives at list price, or about $23 with the Batch API. Bulgari cost the most because its largest images are big.
- **What it got right:** brand, category, tier and the mechanic were right for all 5. It also noticed an unrelated fashion image among one Platoon creative's files.
- **Issues to fix before scaling:**
  - It missed some on-screen copy, for example Bulgari's "Tap and hold to discover the collection".
  - It counts the publisher's "ADVERTISEMENT" label as copy.
  - For Grand Seiko it named "Spring Drive" and "UFA" watches, which may not be in the creative. The prompt should forbid naming products that are not visible.
- **Coverage:** no sensitive categories appeared in this set, so the gambling and alcohol flags are untested. They need a test on known gambling and alcohol creatives.

**Second pass, same day:**

- **Prompt:** the prompt now tells the model the host page is not part of the ad, and forbids naming products that are not written in the creative. Products are now described from what is visible, for example "steel watch with pale icy-blue textured dial", with no invented model names. Host-page labels such as "ADVERTISEMENT" are also removed in code. Bulgari's small "Tap and hold to discover the collection" line is still missed at effort low, medium and high. Higher effort cost up to twice as much and did not help, so effort stays at low.
- **Granular tags:** tags are now built around what Sales ask for in #askcreative (from the [[creative-and-asset-library]] brief): sectors such as sneakers, sports betting and luxury jewellery; mechanics such as gamification, shade swatches, lead-gen forms and add to basket; and vertical video. Every creative gets:
  - **Vertical:** from the CRM's category list, the same values the Looker Creative Dashboard uses, for example `Jewellery-Ring` or `Entertainment-Gambling`.
  - **Subcategory:** free text, for example "Fine jewellery bracelets".
  - **Features and mechanics:** Celtra's creative types plus Catcher Game, Lead Gen Form, Shade Swatches, Scratch Card and Calendar Save.
  - **Occasions:** for example Christmas & Holiday Season or Awards Season.
  - **Audience, call-to-action type, video orientation, people shown, talent named, colours and language.**
  - **8 to 15 search keywords.**
- **Cost:** the larger schema raised the cost to about $0.0012 per creative, about $62 per 50,000.
- **Misses seen:** one Platoon creative was tagged "Scratch Card", and Grand Seiko's gallery was tagged "Swipe to Like". Brand names still appear in keywords.
- **In the app:**
  - **Text search:** the Creatives search matches every word against names and AI tags, so "gold bracelet" finds Bulgari.
  - **AI filters:** vertical, feature, occasion, market tier, audience, video and sensitive content, each with counts.
  - **Cards:** creative cards show the AI subcategory and tier.
  - **Content card:** each creative page has a Content card with the summary, tag chips that link to filtered searches, products, copy and keywords. It is labelled as AI tags to check before sharing.

Limits, not yet tested:

- **Click-throughs:** "Discover more" and other links open the brand's site. They fail offline, as expected.
- **Unrecorded steps:** anything the session does not trigger is not captured, for example the two Grand Seiko videos never requested. Each creative needs a session that reaches all its panels, or a fallback that downloads every file hash in the compiled bundle.
- **Viewport:** images are resized for the screen size, so a replay must use the recorded device.
- **Fonts:** this creative used none from Typekit or Google Fonts. Licensed web fonts may not load from a copy.
- **Licensing:** the compiled bundle contains Celtra's runtime. Check the Celtra contract before using copies after we leave.

This contradicts the brief's assumption that Celtra creatives "will not work" once we leave Celtra, at least for this creative.

## Decision
