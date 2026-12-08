// Celtra archive app: find campaigns and creatives, sync campaign details from
// the Celtra API, and open each creative's card. A creative's preview plays
// from its saved recording; until it has one it is awaiting a preview.
// Nothing shown here loads from Celtra. Styles come from Tabler, served
// locally from node_modules so the app works offline.
//
//   node app.mjs [port]     then open http://127.0.0.1:<port>/
//
// Pages are served on 127.0.0.1 and saved replays on localhost, so Celtra's
// runtime stops at the phone frame (see serve.mjs).
import http from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, normalize, join } from 'node:path';
import { openDb } from './db.mjs';
import { Celtra } from './celtra.mjs';
import { loadReplay, readShim, SHIM_PATH, hasCapture, capturePath } from './replay-handler.mjs';
import { campaignsView, creativesView, campaignView, creativeView, discoveryView, lastRunSummary, notFound, hasShot, shotFile } from './views.mjs';

const port = Number(process.argv[2] || process.env.PORT || 4320);
// Where pages and replays are served. On a server, set both to two hostnames
// (see deploy/README.md); they must be different origins.
const PAGE = new URL(process.env.PAGE_ORIGIN || `http://127.0.0.1:${port}`);
const REPLAY = new URL(process.env.REPLAY_ORIGIN || `http://localhost:${port}`);
const LISTEN = process.env.LISTEN_HOST; // e.g. 127.0.0.1 behind a proxy; every interface if unset
const here = new URL('.', import.meta.url).pathname;
const db = openDb();
let celtra = null;
try { celtra = new Celtra({ rate: 1 }); } catch (e) { console.warn(`Sync disabled: ${e.message}`); }
const SCHEDULE = 'Runs by hand (node daily.mjs), not on a schedule.';

const send = (res, status, body, type = 'text/html; charset=utf-8') => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
const json = (res, status, obj) => send(res, status, JSON.stringify(obj), 'application/json');

// Static files from node_modules: Tabler CSS/JS and its icon font.
const VENDOR = { tabler: join(here, 'node_modules/@tabler/core/dist'), icons: join(here, 'node_modules/@tabler/icons-webfont/dist'), inter: join(here, 'node_modules/@fontsource-variable/inter'), brand: join(here, 'brand') };
const MIME = { '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.png': 'image/png' };
function sendFile(res, file, maxAge = 86400) {
  if (!existsSync(file) || !statSync(file).isFile()) return send(res, 404, 'Not found', 'text/plain');
  res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': `max-age=${maxAge}` });
  createReadStream(file).pipe(res);
}

// ---------- sync jobs ----------
const jobs = new Map();
function startSync(id) {
  const cur = jobs.get(id);
  if (cur && (cur.state === 'queued' || cur.state === 'running')) return cur;
  const job = { state: 'queued', step: '', at: Date.now() };
  jobs.set(id, job);
  (async () => {
    try { job.state = 'running'; job.result = await celtra.syncCampaign(db, id, (s) => { job.step = s; }); job.state = 'done'; }
    catch (e) { job.state = 'error'; job.error = e.message; }
  })();
  return job;
}

// Loaded recordings, reloaded when the file changes (a new copy replaced it).
// A load that fails is dropped, so the next request tries again.
const replays = new Map();
const getReplay = (id) => {
  const s = statSync(capturePath(id));
  const key = `${s.mtimeMs}:${s.size}`;
  const cur = replays.get(id);
  if (cur && cur.key === key) return cur.load;
  const load = loadReplay(id, `//${REPLAY.host}/c/${id}/r/`, REPLAY.protocol);
  replays.set(id, { key, load });
  load.catch(() => { if (replays.get(id)?.load === load) replays.delete(id); });
  return load;
};

http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://localhost:${port}`);
    const onPageHost = (req.headers.host || '') === PAGE.host;

    // Saved replays, the replay shim, vendor files and screenshots.
    if (u.pathname === SHIM_PATH) return send(res, 200, await readShim(), 'text/javascript');
    const rm = u.pathname.match(/^\/c\/([0-9a-z]+)\/r\/(.+)$/);
    if (rm) return hasCapture(rm[1]) ? (await getReplay(rm[1])).handle(req, res, rm[2], u.search) : send(res, 404, 'No capture', 'text/plain');
    const vm = u.pathname.match(/^\/vendor\/(tabler|icons|inter|brand)\/(.+)$/);
    if (vm) {
      const file = normalize(join(VENDOR[vm[1]], vm[2]));
      return file.startsWith(VENDOR[vm[1]]) ? sendFile(res, file) : send(res, 403, 'Forbidden', 'text/plain');
    }
    const shm = u.pathname.match(/^\/shots\/([0-9a-z]+)\.png$/);
    if (shm) return hasShot(shm[1]) ? sendFile(res, shotFile(shm[1]), 300) : send(res, 404, 'No screenshot', 'text/plain');

    // API
    const sm = u.pathname.match(/^\/api\/campaigns\/([0-9a-z]+)\/sync$/);
    if (sm && req.method === 'POST') return celtra ? json(res, 202, startSync(sm[1])) : json(res, 503, { error: 'Sync needs Celtra API credentials in .env' });
    const jm = u.pathname.match(/^\/api\/sync\/([0-9a-z]+)$/);
    if (jm) return json(res, 200, jobs.get(jm[1]) || { state: 'none' });

    // Pages live on the page host.
    if (!onPageHost) { res.writeHead(302, { location: `${PAGE.origin}${u.pathname}${u.search}` }); return res.end(); }
    if (u.pathname === '/') return send(res, 200, campaignsView(db, u, { canSync: !!celtra, lastRun: lastRunSummary(db) }));
    if (u.pathname === '/creatives') return send(res, 200, creativesView(db, u));
    if (u.pathname === '/discovery') return send(res, 200, discoveryView(db, { schedule: SCHEDULE }));
    const cm = u.pathname.match(/^\/campaigns\/([0-9a-z]+)$/);
    if (cm) { const html = campaignView(db, cm[1], { canSync: !!celtra }); return send(res, html ? 200 : 404, html || notFound('Campaign')); }
    const km = u.pathname.match(/^\/creatives\/([0-9a-z]+)$/);
    if (km) {
      const ok = db.prepare(`SELECT status FROM captures WHERE creative_id = ? ORDER BY id DESC LIMIT 1`).get(km[1])?.status === 'replay_ok';
      const replay = ok && hasCapture(km[1]) ? await getReplay(km[1]) : null;
      const html = creativeView(db, km[1], replay);
      return send(res, html ? 200 : 404, html || notFound('Creative'));
    }
    send(res, 404, notFound('Page'));
  } catch (e) {
    console.error(e);
    send(res, 500, `Error: ${String(e.message).replace(/</g, '&lt;')}`);
  }
}).listen(port, LISTEN, () => console.log(`Celtra archive at ${PAGE.origin}/${celtra ? '' : ' (sync disabled)'}`));
