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

Limits, not yet tested:

- **Click-throughs:** "Discover more" and other links open the brand's site. They fail offline, as expected.
- **Unrecorded steps:** anything the session does not trigger is not captured, for example the two Grand Seiko videos never requested. Each creative needs a session that reaches all its panels, or a fallback that downloads every file hash in the compiled bundle.
- **Viewport:** images are resized for the screen size, so a replay must use the recorded device.
- **Fonts:** this creative used none from Typekit or Google Fonts. Licensed web fonts may not load from a copy.
- **Licensing:** the compiled bundle contains Celtra's runtime. Check the Celtra contract before using copies after we leave.

This contradicts the brief's assumption that Celtra creatives "will not work" once we leave Celtra, at least for this creative.

## Decision
