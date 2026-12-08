# Celtra archive

An offline archive of Mobkoi's past Celtra creatives. Each creative is recorded once from its public Celtra preview, checked to play with no network, and then replays in a phone frame on your machine: interactive, with video, and with nothing sent to Celtra. A local catalog lists every Celtra campaign and creative, with search, filters, AI content tags, click points and interactions.

It is built for case studies and for finding past work ("show me a luxury jewellery hotspot ad"), and so that the work survives leaving Celtra.

- **Status:** working prototype, run on one Mac. 8,504 campaigns indexed, 37 with details, about 60 creatives recorded and passing.
- **Owner:** Platform team.
- **Development history:** [docs/DEVELOPMENT-LOG.md](docs/DEVELOPMENT-LOG.md).
- **How it works:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
- **Known issues:** [docs/CODE-REVIEW.md](docs/CODE-REVIEW.md).

## Ground rules

- **Never show or link live Celtra.** The app only plays saved recordings. Creatives without one show "Awaiting preview".
- **Be gentle with the Celtra API.** Every call goes through one limiter at 1 request per second. Bulk syncs (hundreds of campaigns, or a full backfill) are agreed with the Platform team first.
- **Nothing is tracked.** Recording blocks tracking hosts and popups. Replays answer tracking calls with an empty response and never send them.
- **The data is not in git.** `data/` (the catalog) and `captures/` (the recordings) are git-ignored. Back them up; see [Data and backups](#data-and-backups).
- **Client work.** Recordings are real client creatives. Check usage rights before showing one outside Mobkoi.

## Requirements

- macOS or Linux, with **Node.js 22** or later.
- **Google Chrome** installed. Recording and the offline check run in installed Chrome, not Playwright's Chromium, because only Chrome plays H.264 video.
- A **Celtra API app** (`CELTRA_APP_ID`, `CELTRA_APP_SECRET`) to sync campaigns. Browsing an existing archive needs none.
- Optional: an **Anthropic API key** for AI content tags (Claude Haiku 5.5, about $0.001 per creative).

## Quick start

```bash
git clone <repo-url> celtra-archive
cd celtra-archive
npm install
cp .env.example .env        # then fill in the Celtra and Anthropic keys
npm start                   # http://127.0.0.1:4320/
```

To start from the existing archive rather than an empty one, copy a backup's `data/catalog.sqlite` and `captures/` into the project folder before `npm start`. Ask the Platform team for the latest copy.

Open the app at **http://127.0.0.1:4320/** (use `127.0.0.1`, not `localhost`; see [Why two hosts](docs/ARCHITECTURE.md#why-two-hosts)).

## Using the app

| Page | What it is for |
| --- | --- |
| **Campaigns** | Every Celtra campaign by name, with filters for sector, year, folder type and sync state. **Sync details** pulls one campaign's creatives and placements (3 API requests). |
| **Creatives** | Search across all creatives by name or by what they show ("gold bracelet"), with filters for preview state, type, format, KPI, sector and AI tags. The main page for finding past work. |
| **Campaign** | Details, creative types, the creatives and the placements. |
| **Creative** | The phone preview beside tabs for Overview, Interactions, Click-throughs, Content (AI tags) and Assets. |
| **Discovery** | Each discovery run: what it synced, what is waiting, and its errors. |

On a creative page:

- **The preview** plays the saved recording. Scroll inside the phone to reveal the ad.
- **Click points** outlines every tappable area. Hover a row to outline just that one.
- **Run a row** (Interactions or Click-throughs) to fire it in the preview. Rows whose point is not on screen are dimmed.
- **Live log** lists taps, events the creative reports and click-throughs it would open. Nothing leaves the page.
- **Reset** restarts the ad from its recording and scrolls it into view.

## Adding creatives

A creative is **synced** once its preview has been recorded and has passed the offline check. Three steps, all in `daily.mjs`:

1. **Index:** one request lists every campaign.
2. **Details:** campaigns new or changed since discovery began get their creatives and placements (3 requests each).
3. **Record:** creatives without a passing recording are recorded, every file they reference is fetched, and the replay is checked offline. Then click points are fetched (1 request) and new ones are tagged.

```bash
node daily.mjs --dry-run                                  # what a run would do (1 request)
caffeinate -i node daily.mjs                              # a normal run; keeps the Mac awake
node daily.mjs --max-campaigns 0 --max-creatives 10       # record only, no details sync
node daily.mjs --creatives 60214ebc,a9db0493              # retry these creatives only
```

Options: `--max-campaigns 20`, `--max-creatives 25`, `--max-tags 50`, `--record-minutes 10`, `--no-tag`, `--since 2026-12-01`, `--creatives id1,id2`. Each run is logged in `data/daily.log` and on the Discovery page.

A new recording only replaces a creative's current copy once it passes the offline check. If it fails, the current copy stays and keeps playing, and the attempt is logged as "kept the previous copy". The copy it replaces is kept in `captures/<id>/history/`.

Use `caffeinate -i` on a Mac: if the machine sleeps during a recording, the time limit is hit and the creative fails. Failed creatives are retried on the next run.

There is no schedule. `launchd/com.mobkoi.celtra-catalog.daily.plist` is a macOS template for a daily 07:00 run; edit its paths before installing it.

## Other commands

| Command | Does |
| --- | --- |
| `node collect.mjs --index` | Index every campaign (1 request). |
| `node collect.mjs --campaign <id> [...]` | Sync one or more campaigns' details. |
| `node collect.mjs --recent 10` | Sync the 10 most recently modified campaigns. |
| `node collect.mjs --click-points` / `--trees` | Backfill click points and object trees for synced creatives (1 request each). |
| `node record.mjs <id>` | Record one creative into `captures/<id>/next/` (needs internet, no API key). |
| `node replay.mjs <id>` | Check the new recording offline and keep it if it passes, or re-check the current copy. Exit code 3 means a new recording failed and the current copy was kept. |
| `node import-capture.mjs <id>` | Load a recording on disk into the catalog. |
| `node tag.mjs [--limit N] [ids...]` | AI content tags with Claude Haiku 5.5. `--count` counts tokens for free. |
| `node scripts.mjs --backfill` | Read custom-code scripts from saved recordings and match Mobkoi templates. |
| `node serve.mjs <id> 4317` | Serve one creative on its own, without the catalog. |
| `node sample.mjs --n 20` | Record a random sample across years (for testing). |

Run every command from the project folder.

## Data and backups

| Path | Holds | Size today |
| --- | --- | --- |
| `data/catalog.sqlite` | Campaigns, creatives, files, captures, click points, tags, runs. | about 10 MB |
| `captures/<id>/` | `session.har` (the recording) plus screenshots and the check report. Earlier copies in `history/`, the last failed attempt in `failed/`. | about 11 MB per creative |
| `data/daily.log` | One line per discovery step. | small |

To back up while the app runs, copy the database with SQLite's backup API (not a plain file copy, because it uses WAL mode) and the captures with `rsync`:

```bash
mkdir -p backup
node -e "require('better-sqlite3')('data/catalog.sqlite').backup('backup/catalog.sqlite')"
rsync -a captures/ backup/captures/
```

At about 11 MB per creative, the whole account (an estimated 50,000 creatives) would need around 500 GB, so recording is selective.

## Limits

- **Recorded device:** images are sized for the screen, so a replay uses the recorded device (iPhone 13).
- **Unreached content:** the session scrolls, and taps where a creative has scripted steps. Every file the creative references is fetched at the end, so assets behind interactions are kept, but anything loaded from outside Celtra on demand may be missing.
- **Creative bugs stay:** some creatives fail online too (for example Grand Seiko's side tabs). The replay shows them as they are.
- **Click-throughs** show what would open instead of leaving.
- **Licensing:** the recordings contain Celtra's runtime. Check the Celtra contract before using copies after Mobkoi leaves Celtra.
