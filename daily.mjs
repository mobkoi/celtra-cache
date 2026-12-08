// Daily discovery: find Celtra campaigns that are new or changed, sync their
// details, then save a preview of each of their creatives (record, then check
// the recording offline). Meant to run once a day (see launchd/README).
//
//   node daily.mjs                     normal run
//   node daily.mjs --dry-run           list what it would do; only the index request is sent
//   options: --max-campaigns 20  --max-creatives 25  --max-tags 50  --no-tag  --since 2026-12-01
//            --record-minutes 10 (time limit per recording)  --creatives id1,id2 (only these)
// After saving previews it tags synced creatives with Claude Haiku 5.5 (tag.mjs),
// when ANTHROPIC_API_KEY is in .env.
//
// Gentle by design: Celtra API calls go one per second; creatives are
// recorded one at a time; anything over the limits waits for the next run.
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { openDb } from './db.mjs';
import { Celtra } from './celtra.mjs';

const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const DRY = flag('dry-run');
const MAX_CAMPAIGNS = Number(opt('max-campaigns', 20));
const MAX_CREATIVES = Number(opt('max-creatives', 25));
const MAX_TAGS = Number(opt('max-tags', 50));
const RECORD_MINUTES = Number(opt('record-minutes', 10));
const ONLY = opt('creatives', '') ? new Set(opt('creatives', '').split(',').map((s) => s.trim()).filter(Boolean)) : null;
const here = new URL('.', import.meta.url).pathname;

mkdirSync(`${here}data`, { recursive: true });
const logFile = `${here}data/daily.log`;
const log = (...a) => {
  const line = `${new Date().toISOString()} ${a.join(' ')}`;
  console.log(line);
  appendFileSync(logFile, line + '\n');
};

const db = openDb();
const celtra = new Celtra({ rate: 1 });
const errors = [];

// Window: campaigns modified since discovery began (the first real run's
// start, or 2 days before it). It stays fixed, so a campaign left over when a
// run hits its limit, or one that changes later, is picked up by the next run.
// Older campaigns are a separate backfill, not part of the daily run.
const firstRun = db.prepare(`SELECT since FROM runs WHERE dry_run = 0 ORDER BY id LIMIT 1`).get();
const since = opt('since', firstRun ? firstRun.since : new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 19).replace('T', ' '));
const runId = db.prepare(`INSERT INTO runs (started_at, since, dry_run, status) VALUES (?, ?, ?, 'running')`).run(new Date().toISOString(), since, DRY ? 1 : 0).lastInsertRowid;
log(`Run ${runId}${DRY ? ' (dry run)' : ''}: campaigns modified since ${since}`);

// 1. Discover: one request lists every campaign with its modified time.
const indexed = await celtra.indexCampaigns(db);
const candidates = db.prepare(`
  SELECT id, name, modified_at, synced_at FROM campaigns
  WHERE folder_clazz = 'Campaign' AND is_archived = 0
    AND (synced_at IS NULL OR replace(substr(synced_at, 1, 19), 'T', ' ') < modified_at)
    AND modified_at >= ?
  ORDER BY modified_at DESC`).all(since);
const toSync = candidates.slice(0, MAX_CAMPAIGNS);
log(`Indexed ${indexed} folders. ${candidates.length} campaigns new or changed; syncing ${toSync.length}.`);
for (const c of toSync) log(`  campaign ${c.id}  ${c.name}`);

// 2. Sync details of each campaign: 3 requests each.
const synced = [];
if (!DRY) {
  for (const c of toSync) {
    try {
      const r = await celtra.syncCampaign(db, c.id);
      synced.push(c.id);
      log(`  synced ${c.id}: ${r.creatives} creatives, ${r.placements} placements`);
    } catch (e) {
      errors.push(`sync ${c.id}: ${e.message}`);
      log(`  FAILED sync ${c.id}: ${e.message}`);
    }
  }
}

// 3. Save previews: creatives in any campaign with details, not archived,
//    without a passing recording, or changed since it. Newest campaigns first.
const pending = db.prepare(`
  SELECT k.id, k.name, k.campaign_id FROM creatives k
  JOIN campaigns c ON c.id = k.campaign_id
  LEFT JOIN (SELECT creative_id, MAX(id) id FROM captures GROUP BY creative_id) last ON last.creative_id = k.id
  LEFT JOIN captures x ON x.id = last.id
  WHERE COALESCE(k.is_archived, 0) = 0 AND COALESCE(k.is_deleted, 0) = 0
    AND (x.id IS NULL OR x.status <> 'replay_ok' OR replace(substr(x.recorded_at, 1, 19), 'T', ' ') < k.modified_at)
    AND COALESCE(x.status, '') <> 'skipped'
  ORDER BY c.modified_at DESC, k.modified_at DESC`).all().filter((k) => !ONLY || ONLY.has(k.id));
const toRecord = pending.slice(0, MAX_CREATIVES);
log(`${pending.length} creatives awaiting a preview; recording ${toRecord.length}.`);

const run = (script, id) => new Promise((resolve) => {
  const p = spawn(process.execPath, [script, id], { cwd: here, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  p.stdout.on('data', (d) => (out += d));
  p.stderr.on('data', (d) => (out += d));
  const timer = setTimeout(() => p.kill('SIGKILL'), RECORD_MINUTES * 60e3);
  p.on('close', (code) => { clearTimeout(timer); resolve({ code, out }); });
});

const recorded = [];
for (const k of toRecord) {
  if (DRY) { log(`  would record ${k.id}  ${k.name}`); continue; }
  const rec = await run('record.mjs', k.id);
  if (rec.code !== 0) {
    recorded.push({ id: k.id, status: 'record_failed' });
    errors.push(`record ${k.id}: ${rec.out.split('\n').filter(Boolean).slice(-1)[0] || 'exit ' + rec.code}`);
    log(`  FAILED record ${k.id}  ${k.name}${rec.code === null ? ` (stopped at the ${RECORD_MINUTES}-minute limit)` : ''}`);
    continue;
  }
  const rep = await run('replay.mjs', k.id);
  if (rep.code === 3) {
    // The new recording failed its check; the creative keeps its current, working copy.
    recorded.push({ id: k.id, status: 'kept_previous' });
    errors.push(`check ${k.id}: new recording failed, kept the previous copy`);
    log(`  FAILED check ${k.id}  ${k.name} (kept the previous copy)`);
    continue;
  }
  const status = db.prepare('SELECT status FROM captures WHERE creative_id = ? ORDER BY id DESC LIMIT 1').get(k.id)?.status || (rep.code === 0 ? 'recorded' : 'replay_failed');
  recorded.push({ id: k.id, status });
  // Click points and interactions from the creative's object tree (one request).
  if (status === 'replay_ok') {
    try { await celtra.syncClickPoints(db, k.id); }
    catch (e) { errors.push(`click points ${k.id}: ${e.message.slice(0, 120)}`); }
  }
  log(`  ${status === 'replay_ok' ? 'synced' : status} ${k.id}  ${k.name}`);
}

// 4. Content tags: tag synced creatives that have none yet with Claude Haiku 5.5
//    (tag.mjs), up to MAX_TAGS per run. Skipped without ANTHROPIC_API_KEY or with --no-tag.
const runStarted = db.prepare('SELECT started_at FROM runs WHERE id = ?').get(runId).started_at;
let tagged = { n: 0, cost: 0 };
if (!DRY && !flag('no-tag')) {
  if (!process.env.ANTHROPIC_API_KEY) log('Tagging skipped: no ANTHROPIC_API_KEY in .env.');
  else {
    const res = await new Promise((resolve) => {
      const p = spawn(process.execPath, ['tag.mjs', '--limit', String(MAX_TAGS)], { cwd: here, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      p.stdout.on('data', (d) => (out += d));
      p.stderr.on('data', (d) => (out += d));
      const timer = setTimeout(() => p.kill('SIGKILL'), 20 * 60e3);
      p.on('close', (code) => { clearTimeout(timer); resolve({ code, out }); });
    });
    tagged = db.prepare('SELECT COUNT(*) n, COALESCE(SUM(cost_usd), 0) cost FROM content_tags WHERE tagged_at >= ?').get(runStarted);
    if (res.code !== 0) errors.push(`tagging: ${res.out.split('\n').filter(Boolean).slice(-1)[0] || 'exit ' + res.code}`);
    for (const line of res.out.split('\n').filter((l) => /FAILED|no tags/.test(l))) errors.push(`tag ${line.trim().slice(0, 160)}`);
    log(`Tagged ${tagged.n} creatives with Claude Haiku 5.5 for $${tagged.cost.toFixed(4)}.`);
  }
}

db.prepare(`UPDATE runs SET finished_at=?, campaigns_found=?, campaigns_synced=?, campaigns_left=?, creatives_recorded=?, creatives_left=?,
    api_requests=?, errors=?, status=?, creatives_tagged=?, tag_cost_usd=? WHERE id=?`)
  .run(new Date().toISOString(), candidates.length, JSON.stringify(synced), Math.max(0, candidates.length - toSync.length),
    JSON.stringify(recorded), Math.max(0, pending.length - toRecord.length), celtra.requests, JSON.stringify(errors),
    errors.length && !synced.length && !recorded.length && !DRY ? 'failed' : 'done', tagged.n, tagged.cost, runId);
const ok = recorded.filter((r) => r.status === 'replay_ok').length;
log(`Run ${runId} done: ${synced.length} campaigns synced, ${ok} of ${recorded.length} creatives synced, ${tagged.n} tagged, ${errors.length} errors, ${celtra.requests} API requests.`);
