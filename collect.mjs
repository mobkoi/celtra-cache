// Collect Celtra metadata into the local catalog (data/catalog.sqlite).
// Read-only. Credentials come from .env (see .env.example).
//
//   node collect.mjs --index                         list every campaign (one request), for search
//   node collect.mjs --campaign 2c7a13d7 [...]       full sync of one or more campaigns
//   node collect.mjs --creative 479dd40b [...]       one or more creatives
//   node collect.mjs --recent 10                     full sync of the N most recently modified campaigns
//   options: --rate 1 (requests per second, default 1)
import { openDb } from './db.mjs';
import { Celtra } from './celtra.mjs';

const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const listAfter = (n) => { const i = args.indexOf(`--${n}`); if (i < 0) return []; const out = []; for (const a of args.slice(i + 1)) { if (a.startsWith('--')) break; out.push(a); } return out; };

let celtra;
try { celtra = new Celtra({ rate: Number(opt('rate', 1)) }); } catch (e) { console.error(e.message); process.exit(1); }
const db = openDb();
const started = Date.now();

if (flag('index') || flag('recent')) {
  const n = await celtra.indexCampaigns(db);
  console.log(`Indexed ${n} top-level folders.`);
}
const ids = [...listAfter('campaign')];
if (flag('recent')) {
  const n = Number(opt('recent', 10));
  ids.push(...db.prepare(`SELECT id FROM campaigns WHERE folder_clazz = 'Campaign' AND is_archived = 0 ORDER BY modified_at DESC LIMIT ?`).all(n).map((r) => r.id));
}
for (const id of ids) {
  const r = await celtra.syncCampaign(db, id);
  console.log(`${id}  ${r.creatives} creatives, ${r.placements} placements  ${r.name}`);
}
for (const id of listAfter('creative')) console.log(`${id}  ${(await celtra.syncCreative(db, id)).name}`);
if (!ids.length && !flag('index') && !listAfter('creative').length) {
  console.error('Pass --index, --campaign, --creative or --recent.');
  process.exit(1);
}

const t = db.prepare(`SELECT (SELECT COUNT(*) FROM campaigns) c, (SELECT COUNT(*) FROM campaigns WHERE synced_at IS NOT NULL) s,
  (SELECT COUNT(*) FROM creatives) k, (SELECT COUNT(*) FROM placements) p, (SELECT COUNT(*) FROM files) f`).get();
console.log(`Done in ${Math.round((Date.now() - started) / 1000)}s, ${celtra.requests} requests. Catalog: ${t.c} campaigns (${t.s} synced), ${t.k} creatives, ${t.p} placements, ${t.f} files.`);
