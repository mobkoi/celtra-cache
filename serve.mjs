// Serve a recorded Celtra creative from localhost, so it can be tried in any browser.
// Every *.celtra.com address, and every other host in the recording, is rewritten to
// http://localhost:<port>/r/<host>/..., and each request is answered from the HAR.
// Nothing is fetched from Celtra. Requests missing from the HAR get a 404 and are logged.
// Usage: node serve.mjs <creativeId> [port]
// The product card is at http://127.0.0.1:<port>/ and the replay runs in a
// phone frame from http://localhost:<port>/. The two origins differ on purpose:
// Celtra's runtime looks for the highest window it can reach, and must stop at
// the phone frame instead of measuring the card around it.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { renderCard } from './card.mjs';
import { openDb, getCreativeCard } from './db.mjs';

const id = process.argv[2] || '0382d1e9';
const port = Number(process.argv[3] || process.env.PORT || 4317);
const local = `//localhost:${port}/r/`;
const previewPath = `/r/preview-sandbox.celtra.com/preview/${id}/frame?rp.standalonePreview=1`;

const harPath = `captures/${id}/session.har`;
const har = JSON.parse(await readFile(harPath, 'utf8'));
const meta = await readFile(`captures/${id}/meta.json`, 'utf8').then(JSON.parse).catch(() => null);
const exact = new Map();
const byPath = new Map();
for (const e of har.log.entries) {
  if (e.response.status === 0 || !e.request.url.startsWith('http')) continue;
  const u = new URL(e.request.url);
  const key = u.host + u.pathname;
  exact.set(key + u.search, e);
  // Prefer the untransformed original (no query string) as the fallback.
  if (!byPath.has(key) || !u.search) byPath.set(key, e);
}

// Raw assets in the recording, by file name, for the card's assets table.
const assets = [];
for (const [key, e] of byPath) {
  const m = key.match(/^cache-ssl\.celtra\.com\/api\/blobs\/[0-9a-f]{64}\/([^/]+)$/);
  if (!m) continue;
  assets.push({ name: decodeURIComponent(m[1]), mime: e.response.content.mimeType || '', type: (e.response.content.mimeType || '').split('/')[0], url: `http:${local}${key}` });
}
const recording = {
  requests: har.log.entries.length,
  bytes: har.log.entries.reduce((s, e) => s + Math.max(0, e.response.content.size || 0), 0),
  recorded: (await stat(harPath)).mtime.toISOString().slice(0, 10),
};

// The card reads the catalog on every request, so it shows the latest collect
// and replay results. Without a catalog row it falls back to meta.json.
const db = openDb();
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
function cardData() {
  const row = getCreativeCard(db, id);
  if (!row) return { meta, capture: null };
  const { creative: c, files, capture, campaign } = row;
  return {
    capture,
    meta: {
      id: c.id, name: c.name, format: c.format, product: c.product, sdks: parse(c.sdks) || [], platforms: parse(c.platforms) || [],
      device: c.device, size: c.size, created: c.created_at, modified: c.modified_at, traffickingStatus: c.trafficking_status,
      previewUrl: c.preview_url,
      creativeAttributes: { KPIs: c.kpi, 'Creative Format': c.creative_format, 'Creative Type': c.creative_type, 'Secondary Creative Type': c.secondary_creative_type },
      campaign: campaign && { name: campaign.name, url: campaign.celtra_url, attributes: { Sector: campaign.sector, 'Holding Company': campaign.holding_company } },
      files: files.map((f) => ({ name: f.name, type: f.type, size: f.size, width: f.width, height: f.height, duration: f.duration })),
    },
  };
}

// Point every Celtra host, and every other host the recording used (for example
// Mobkoi's own scripts on static.mobkoi.com), at this server, in plain and
// JSON-escaped form. "https://host" becomes "http://localhost/r/host"; a bare
// "//host" (the page often adds location.protocol itself) becomes "//localhost/r/host".
const recordedHosts = [...new Set([...exact.keys()].map((k) => k.split('/')[0]))]
  .filter((h) => !h.endsWith('celtra.com'))
  .map((h) => h.replace(/\./g, '\\.'));
const host = `([a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.celtra\\.com${recordedHosts.map((h) => `|${h}`).join('')})`;
const rewrite = (text) =>
  text
    .replace(new RegExp(`(https?:)?//${host}`, 'gi'), (_, proto, h) => `${proto ? 'http:' : ''}${local}${h}`)
    .replace(new RegExp(`(https?:)?\\\\/\\\\/${host}`, 'gi'),
      (_, proto, h) => `${proto ? 'http:' : ''}${local}${h}`.replace(/\//g, '\\/'));

const shim = await readFile(new URL('./replay-shim.js', import.meta.url), 'utf8');

const isText = (mime = '') => /html|javascript|css|json|text/.test(mime);

http
  .createServer((req, res) => {
    const u = new URL(req.url, `http://localhost:${port}`);
    const onCardHost = /^127\.0\.0\.1(:|$)/.test(req.headers.host || '');
    if (u.pathname === '/' && !onCardHost) {
      res.writeHead(302, { location: `http://127.0.0.1:${port}/` });
      return res.end();
    }
    if (u.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(renderCard({ id, ...cardData(), assets, recording, previewSrc: `http://localhost:${port}${previewPath}` }));
    }
    if (u.pathname === '/replay') {
      res.writeHead(302, { location: `http://localhost:${port}${previewPath}` });
      return res.end();
    }
    if (u.pathname === '/__replay/shim.js') {
      res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
      return res.end(shim);
    }
    const m = u.pathname.match(/^\/r\/([^/]+)(\/.*)$/);
    const key = m ? m[1] + m[2] : null;

    // Tracking is never recorded or sent. Log it here and answer with nothing,
    // so the page carries on. The injected shim shows it on the page.
    if (m && m[1] === 'track.celtra.com') {
      let body = '';
      req.on('data', (d) => (body += d));
      req.on('end', () => {
        console.log('TRACKER', req.method, m[2], body.slice(0, 300) || u.search.slice(0, 300));
        res.writeHead(204, { 'access-control-allow-origin': '*' });
        res.end();
      });
      return;
    }
    const entry = key && (exact.get(key + u.search) || byPath.get(key));
    if (!entry) {
      console.log('MISSING', req.url.replace(/[0-9a-f]{32,}/g, '<hash>').slice(0, 160));
      res.writeHead(404);
      return res.end();
    }
    const { content } = entry.response;
    let body = content.text
      ? Buffer.from(content.text, content.encoding === 'base64' ? 'base64' : 'utf8')
      : Buffer.alloc(0);
    if (isText(content.mimeType)) {
      let text = rewrite(body.toString('utf8'));
      // Load the shim first in every HTML page, before Celtra's own scripts.
      if (/html/.test(content.mimeType)) text = text.replace(/<head[^>]*>/i, (h) => `${h}<script src="/__replay/shim.js"></script>`);
      body = Buffer.from(text);
    }
    res.writeHead(200, {
      'content-type': content.mimeType || 'application/octet-stream',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
    });
    res.end(body);
  })
  .listen(port, () => console.log(`Replaying ${id} at http://localhost:${port}/`));
