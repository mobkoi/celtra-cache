// Serves one recorded creative from its HAR, under a URL prefix.
// Every *.celtra.com address, and every other host in the recording, is
// rewritten to <base><host>/..., and each request is answered from the HAR.
// Nothing is fetched from Celtra. Used by serve.mjs (one creative) and app.mjs
// (the catalog, many creatives).
import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const shimPath = new URL('./replay-shim.js', import.meta.url);
export const SHIM_PATH = '/__replay/shim.js';
export const readShim = () => readFile(shimPath, 'utf8');

const isText = (mime = '') => /html|javascript|css|json|text/.test(mime);
export const capturePath = (id) => new URL(`./captures/${id}/session.har`, import.meta.url).pathname;
export const hasCapture = (id) => existsSync(capturePath(id));
export const previewPathFor = (id) => `preview-sandbox.celtra.com/preview/${id}/frame?rp.standalonePreview=1`;

// base: protocol-relative prefix, e.g. "//localhost:4320/c/<id>/r/"; proto: "http:" or "https:"
export async function loadReplay(id, base, proto = 'http:') {
  const harPath = capturePath(id);
  const har = JSON.parse(await readFile(harPath, 'utf8'));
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

  const assets = [];
  for (const [key, e] of byPath) {
    const m = key.match(/^cache-ssl\.celtra\.com\/api\/blobs\/([0-9a-f]{64})\/([^/]+)$/);
    if (m) assets.push({ hash: m[1], name: decodeURIComponent(m[2]), mime: e.response.content.mimeType || '', url: `${proto}${base}${key}` });
  }
  const recording = {
    requests: har.log.entries.length,
    bytes: har.log.entries.reduce((s, e) => s + Math.max(0, e.response.content.size || 0), 0),
    recorded: (await stat(harPath)).mtime.toISOString().slice(0, 10),
  };

  // "https://host" -> "<proto><base>host"; a bare "//host" -> "<base>host";
  // the same for JSON-escaped forms ("https:\/\/host").
  const others = [...new Set([...exact.keys()].map((k) => k.split('/')[0]))]
    .filter((h) => !h.endsWith('celtra.com')).map((h) => h.replace(/\./g, '\\.'));
  const host = `([a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.celtra\\.com${others.map((h) => `|${h}`).join('')})`;
  const rewrite = (text) => text
    .replace(new RegExp(`(https?:)?//${host}`, 'gi'), (_, p, h) => `${p ? proto : ''}${base}${h}`)
    .replace(new RegExp(`(https?:)?\\\\/\\\\/${host}`, 'gi'), (_, p, h) => `${p ? proto : ''}${base}${h}`.replace(/\//g, '\\/'));

  // rest: the part after the prefix, "<host>/<path>"; search: "?..." or "".
  function handle(req, res, rest, search, log = console.log) {
    const slash = rest.indexOf('/');
    const h = slash < 0 ? rest : rest.slice(0, slash);
    const key = rest;
    // Tracking is never recorded or sent. Answer with nothing so the page carries on.
    if (h === 'track.celtra.com') {
      let body = '';
      req.on('data', (d) => (body += d));
      req.on('end', () => { log('TRACKER', id, req.method, rest.slice(h.length, 120)); res.writeHead(204, { 'access-control-allow-origin': '*' }); res.end(); });
      return;
    }
    const entry = exact.get(key + search) || byPath.get(key);
    if (!entry) {
      log('MISSING', id, (key + search).replace(/[0-9a-f]{32,}/g, '<hash>').slice(0, 160));
      res.writeHead(404, { 'access-control-allow-origin': '*' });
      return res.end();
    }
    const { content } = entry.response;
    let body = content.text ? Buffer.from(content.text, content.encoding === 'base64' ? 'base64' : 'utf8') : Buffer.alloc(0);
    if (isText(content.mimeType)) {
      let text = rewrite(body.toString('utf8'));
      // Load the shim first in every HTML page, before Celtra's own scripts.
      if (/html/.test(content.mimeType)) text = text.replace(/<head[^>]*>/i, (m) => `${m}<script src="${SHIM_PATH}"></script>`);
      body = Buffer.from(text);
    }
    const headers = { 'content-type': content.mimeType || 'application/octet-stream', 'cache-control': 'no-store', 'access-control-allow-origin': '*', 'accept-ranges': 'bytes' };
    // Byte ranges, so video players can seek within a saved file.
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (range && body.length) {
      let start = range[1] === '' ? body.length - Number(range[2]) : Number(range[1]);
      let end = range[1] !== '' && range[2] !== '' ? Number(range[2]) : body.length - 1;
      start = Math.max(0, start);
      end = Math.min(end, body.length - 1);
      if (start > end) { res.writeHead(416, { 'content-range': `bytes */${body.length}`, 'access-control-allow-origin': '*' }); return res.end(); }
      res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${body.length}`, 'content-length': end - start + 1 });
      return res.end(body.subarray(start, end + 1));
    }
    res.writeHead(200, { ...headers, 'content-length': body.length });
    res.end(body);
  }

  return { id, assets, recording, handle, previewUrl: `${proto}${base}${previewPathFor(id)}` };
}
