// Serve one recorded Celtra creative: its product card at
// http://127.0.0.1:<port>/ and the offline replay at http://localhost:<port>/r/...
// The two origins differ on purpose: Celtra's runtime looks for the highest
// window it can reach, and must stop at the phone frame instead of measuring
// the card around it. For many creatives at once, use app.mjs.
// Usage: node serve.mjs <creativeId> [port]
import http from 'node:http';
import { renderCard } from './card.mjs';
import { openDb } from './db.mjs';
import { loadReplay, readShim, SHIM_PATH } from './replay-handler.mjs';
import { cardData } from './card-data.mjs';

const id = process.argv[2] || '0382d1e9';
const port = Number(process.argv[3] || process.env.PORT || 4317);
const replay = await loadReplay(id, `//localhost:${port}/r/`);
const shim = await readShim();
const db = openDb();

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
      return res.end(renderCard({ id, ...cardData(db, id), assets: replay.assets, recording: replay.recording, previewSrc: replay.previewUrl }));
    }
    if (u.pathname === '/replay') {
      res.writeHead(302, { location: replay.previewUrl });
      return res.end();
    }
    if (u.pathname === SHIM_PATH) {
      res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
      return res.end(shim);
    }
    if (u.pathname.startsWith('/r/')) return replay.handle(req, res, u.pathname.slice(3), u.search);
    res.writeHead(404);
    res.end();
  })
  .listen(port, () => console.log(`Replaying ${id} at http://localhost:${port}/`));
