// Test sample: pick random creatives from random live campaigns across all
// years, sync those campaigns' details, save a preview of each creative
// (record, then check offline), then tag them with Claude Haiku 5.5.
//
//   node sample.mjs [--n 20] [--max-campaigns 40]
//
// One creative per campaign, for variety. Only creatives that run on mobile
// web and are not VAST video, because the recorder emulates a phone page.
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { openDb } from './db.mjs';
import { Celtra } from './celtra.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const N = Number(opt('n', 20));
const MAX_CAMPAIGNS = Number(opt('max-campaigns', 40));
const here = new URL('.', import.meta.url).pathname;
mkdirSync(`${here}data`, { recursive: true });
const log = (...a) => { const line = `${new Date().toISOString()} ${a.join(' ')}`; console.log(line); appendFileSync(`${here}data/sample.log`, line + '\n'); };

const db = openDb();
const celtra = new Celtra({ rate: 1 });

const campaigns = db.prepare(`SELECT id, name, substr(created_at, 1, 4) yr, synced_at FROM campaigns
  WHERE folder_clazz = 'Campaign' AND is_archived = 0 AND name NOT LIKE '%test%' AND name NOT LIKE '%demo%' AND name NOT LIKE '%sandbox%'
  ORDER BY random() LIMIT ?`).all(MAX_CAMPAIGNS);

const pickCreative = db.prepare(`SELECT k.id, k.name FROM creatives k
  WHERE k.campaign_id = ? AND COALESCE(k.is_archived, 0) = 0 AND COALESCE(k.is_deleted, 0) = 0
    AND k.sdks LIKE '%MobileWeb%' AND COALESCE(k.product, '') <> 'DYNAMICVIDEO'
    AND NOT EXISTS (SELECT 1 FROM captures x WHERE x.creative_id = k.id AND x.status = 'replay_ok')
  ORDER BY random() LIMIT 1`);

log(`Sample: up to ${N} creatives from up to ${MAX_CAMPAIGNS} random campaigns.`);
const chosen = [];
let tried = 0;
for (const c of campaigns) {
  if (chosen.length >= N) break;
  tried++;
  try {
    if (!c.synced_at) await celtra.syncCampaign(db, c.id);
  } catch (e) {
    log(`  sync failed ${c.id}: ${e.message.slice(0, 120)}`);
    continue;
  }
  const k = pickCreative.get(c.id);
  if (!k) { log(`  no eligible creative in ${c.yr} ${c.name}`); continue; }
  chosen.push({ ...k, campaign: c.name, yr: c.yr });
  log(`  picked ${k.id} (${c.yr}) ${k.name}`);
}
log(`${chosen.length} creatives picked from ${tried} campaigns, ${celtra.requests} API requests.`);

const run = (script, extra = []) => new Promise((resolve) => {
  const p = spawn(process.execPath, [script, ...extra], { cwd: here, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  p.stdout.on('data', (d) => (out += d));
  p.stderr.on('data', (d) => (out += d));
  const timer = setTimeout(() => p.kill('SIGKILL'), 6 * 60e3);
  p.on('close', (code) => { clearTimeout(timer); resolve({ code, out }); });
});

for (const k of chosen) {
  const rec = await run('record.mjs', [k.id]);
  if (rec.code !== 0) { k.status = 'record_failed'; k.note = rec.out.split('\n').filter(Boolean).slice(-1)[0]; log(`  FAILED record ${k.id}: ${k.note?.slice(0, 160)}`); continue; }
  await run('replay.mjs', [k.id]);
  const cap = db.prepare('SELECT status, requests, bytes, referenced_files, page_errors, replay_missing FROM captures WHERE creative_id = ? ORDER BY id DESC LIMIT 1').get(k.id);
  k.status = cap?.status || 'unknown';
  k.capture = cap;
  log(`  ${k.status} ${k.id} (${k.yr}) ${cap?.requests} requests, ${(cap?.bytes / 1e6).toFixed(1)} MB, ${cap?.referenced_files} files  ${k.name}`);
}

const ok = chosen.filter((k) => k.status === 'replay_ok');
if (ok.length && process.env.ANTHROPIC_API_KEY) {
  const t = await run('tag.mjs', ok.map((k) => k.id));
  log(t.out.trim().split('\n').slice(-1)[0]);
}
log(`Done: ${ok.length} of ${chosen.length} synced; ${chosen.filter((k) => k.status !== 'replay_ok').map((k) => `${k.id} ${k.status}`).join(', ') || 'no failures'}.`);
