// Local catalog of Celtra creatives: what we know about each one, its files,
// and every capture we have made of it. One SQLite file, data/catalog.sqlite,
// git-ignored. The tables map one to one onto BigQuery or Postgres later.
import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';

export const DB_PATH = new URL('./data/catalog.sqlite', import.meta.url).pathname;

export function openDb(path = DB_PATH) {
  mkdirSync(new URL('./data/', import.meta.url).pathname, { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

// Columns added after the first version. SQLite has no ADD COLUMN IF NOT EXISTS.
const ADDED_COLUMNS = {
  campaigns: {
    folder_clazz: 'TEXT', countries: 'TEXT', goals: 'TEXT', creative_count: 'INTEGER', archived_creative_count: 'INTEGER',
    placement_count: 'INTEGER', creative_formats: 'TEXT', subfolder_count: 'INTEGER', synced_at: 'TEXT',
  },
  runs: { creatives_tagged: 'INTEGER', tag_cost_usd: 'REAL' },
  // 1 when an element of the creative uses the file, 0 for leftovers, NULL until a recording shows which.
  files: { is_used: 'INTEGER' },
  creatives: {
    template_name: 'TEXT', workflow_status: 'TEXT', is_published: 'INTEGER', version: 'INTEGER', source_creative_id: 'TEXT',
    destinations: 'TEXT', authoring_url: 'TEXT',
  },
};
function migrate(db) {
  // Tables first, then any columns they gained later.
  createLaterTables(db);
  for (const [table, cols] of Object.entries(ADDED_COLUMNS)) {
    const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
    for (const [col, type] of Object.entries(cols)) if (!have.has(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  }
}

function createLaterTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS creative_units (
      creative_id   TEXT PRIMARY KEY REFERENCES creatives(id),
      units         TEXT NOT NULL,
      fetched_at    TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS placements (
      id            TEXT PRIMARY KEY,
      campaign_id   TEXT REFERENCES campaigns(id),
      folder_id     TEXT,
      name          TEXT,
      creative_id   TEXT,   -- for a fixed creative selection
      creative_ids  TEXT,   -- JSON array, for rotations
      selection     TEXT,   -- Celtra creativeSelectionAlgo clazz, e.g. Fixed
      supplier_id   TEXT,
      is_archived   INTEGER,
      preview_url   TEXT,
      raw_json      TEXT,
      fetched_at    TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS placements_campaign ON placements(campaign_id);

    -- AI content tags per creative (tag.mjs).
    CREATE TABLE IF NOT EXISTS content_tags (
      creative_id TEXT PRIMARY KEY, model TEXT, tagged_at TEXT, brand TEXT, product_category TEXT, iab_category TEXT,
      market_tier TEXT, sensitive TEXT, summary TEXT, confidence TEXT, tags_json TEXT,
      images_sent INTEGER, input_tokens INTEGER, output_tokens INTEGER, cost_usd REAL, stop_reason TEXT,
      vertical TEXT, subcategory TEXT, features TEXT, occasions TEXT, audience TEXT, cta_type TEXT, video TEXT, search_text TEXT
    );

    -- Click points and interactions per creative, from its Celtra object tree (clickpoints.mjs).
    CREATE TABLE IF NOT EXISTS click_points (
      creative_id TEXT NOT NULL, object_local_id INTEGER, object_name TEXT, object_clazz TEXT, trigger TEXT,
      kind TEXT, label TEXT, url TEXT, actions TEXT, screen TEXT, parent TEXT,
      left_pct REAL, top_pct REAL, width_pct REAL, height_pct REAL, hidden_initially INTEGER, fetched_at TEXT
    );
    CREATE INDEX IF NOT EXISTS click_points_creative ON click_points(creative_id);

    -- Engagement counts per click point and creative name, from Cube's creative_engagements.
    CREATE TABLE IF NOT EXISTS click_stats (
      creative_name TEXT NOT NULL, pretty_name TEXT NOT NULL, clicks INTEGER, views INTEGER, fetched_at TEXT,
      PRIMARY KEY (creative_name, pretty_name)
    );

    -- One row per daily discovery run (daily.mjs).
    CREATE TABLE IF NOT EXISTS runs (
      id                   INTEGER PRIMARY KEY AUTOINCREMENT,
      started_at           TEXT NOT NULL,
      finished_at          TEXT,
      since                TEXT,     -- campaigns modified on or after this were considered
      dry_run              INTEGER,
      campaigns_found      INTEGER,  -- new or changed since the last sync
      campaigns_synced     TEXT,     -- JSON array of ids
      campaigns_left       INTEGER,  -- over the per-run limit, picked up next run
      creatives_recorded   TEXT,     -- JSON array of { id, status }
      creatives_left       INTEGER,
      api_requests         INTEGER,
      errors               TEXT,     -- JSON array
      status               TEXT      -- running, done, failed
    );
    CREATE INDEX IF NOT EXISTS campaigns_name ON campaigns(name);
  `);
}

// Light upsert from the account-wide folder list: name, dates and attributes
// only, so it never overwrites what a full campaign sync stored.
export function indexCampaign(db, c) {
  db.prepare(`INSERT INTO campaigns (id, name, brand_id, sector, holding_company, secondary_brand, is_archived, created_at, modified_at, celtra_url, folder_clazz, fetched_at)
    VALUES (@id, @name, @brand_id, @sector, @holding_company, @secondary_brand, @is_archived, @created_at, @modified_at, @celtra_url, @folder_clazz, @fetched_at)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name, brand_id=excluded.brand_id, sector=excluded.sector, holding_company=excluded.holding_company,
      secondary_brand=excluded.secondary_brand, is_archived=excluded.is_archived, created_at=excluded.created_at, modified_at=excluded.modified_at,
      folder_clazz=excluded.folder_clazz`).run({
    id: c.id, name: c.name ?? null, brand_id: c.brand_id ?? null, sector: c.sector ?? null, holding_company: c.holding_company ?? null,
    secondary_brand: c.secondary_brand ?? null, is_archived: c.is_archived ? 1 : 0, created_at: c.created_at ?? null, modified_at: c.modified_at ?? null,
    celtra_url: `https://mobkoi-uk.celtra.com/#/campaigns/${c.id}`, folder_clazz: c.folder_clazz ?? null, fetched_at: new Date().toISOString(),
  });
}

export function markCampaignSynced(db, id, d) {
  db.prepare(`UPDATE campaigns SET countries=?, goals=?, creative_count=?, archived_creative_count=?, placement_count=?, creative_formats=?,
      subfolder_count=?, synced_at=? WHERE id=?`)
    .run(JSON.stringify(d.countries ?? []), JSON.stringify(d.goals ?? null), d.creative_count ?? null, d.archived_creative_count ?? null,
      d.placement_count ?? null, JSON.stringify(d.creative_formats ?? []), d.subfolder_count ?? null, new Date().toISOString(), id);
}

export function setCreativeExtras(db, id, d) {
  db.prepare(`UPDATE creatives SET template_name=?, workflow_status=?, is_published=?, version=?, source_creative_id=?, destinations=?, authoring_url=? WHERE id=?`)
    .run(d.template_name ?? null, d.workflow_status ?? null, d.is_published == null ? null : d.is_published ? 1 : 0, d.version ?? null,
      d.source_creative_id ?? null, JSON.stringify(d.destinations ?? []), d.authoring_url ?? null, id);
}

export function replacePlacements(db, campaignId, rows) {
  const del = db.prepare('DELETE FROM placements WHERE campaign_id = ?');
  const ins = db.prepare(`INSERT OR REPLACE INTO placements (id, campaign_id, folder_id, name, creative_id, creative_ids, selection, supplier_id, is_archived, preview_url, raw_json, fetched_at)
    VALUES (@id, @campaign_id, @folder_id, @name, @creative_id, @creative_ids, @selection, @supplier_id, @is_archived, @preview_url, @raw_json, @fetched_at)`);
  const at = new Date().toISOString();
  db.transaction(() => {
    del.run(campaignId);
    for (const p of rows) ins.run({
      id: p.id, campaign_id: campaignId, folder_id: p.folderId ?? null, name: p.name ?? null,
      creative_id: p.creativeSelectionAlgo?.creativeId ?? null, creative_ids: JSON.stringify(p.creativesIds ?? []),
      selection: p.creativeSelectionAlgo?.clazz ?? null, supplier_id: p.supplierId ?? null, is_archived: p.isArchived ? 1 : 0,
      preview_url: p.previewUrl ? p.previewUrl.replace(/^http:/, 'https:') : null, raw_json: JSON.stringify(p), fetched_at: at,
    });
  })();
}

const SCHEMA = `
-- A Celtra campaign is a top-level folder.
CREATE TABLE IF NOT EXISTS campaigns (
  id               TEXT PRIMARY KEY,
  name             TEXT,
  brand_id         TEXT,
  sector           TEXT,
  holding_company  TEXT,
  secondary_brand  TEXT,
  is_archived      INTEGER,
  created_at       TEXT,
  modified_at      TEXT,
  celtra_url       TEXT,
  raw_json         TEXT,
  fetched_at       TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS creatives (
  id                       TEXT PRIMARY KEY,
  campaign_id              TEXT REFERENCES campaigns(id),
  folder_id                TEXT,
  name                     TEXT,
  format                   TEXT,  -- Celtra clazz, e.g. Interscroller
  product                  TEXT,  -- RICH, STDA, DYNAMICVIDEO, APPLENEWS
  sdks                     TEXT,  -- JSON array
  platforms                TEXT,  -- JSON array
  device                   TEXT,
  size                     TEXT,
  kpi                      TEXT,
  creative_format          TEXT,  -- custom attribute, e.g. MISCRL
  creative_type            TEXT,  -- custom attribute, e.g. Hotspot
  secondary_creative_type  TEXT,
  osl_activation           TEXT,
  trafficking_status       TEXT,
  is_archived              INTEGER,
  is_deleted               INTEGER,
  created_at               TEXT,
  modified_at              TEXT,
  preview_url              TEXT,
  thumbnail_url            TEXT,
  raw_json                 TEXT,
  fetched_at               TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS creatives_campaign ON creatives(campaign_id);
CREATE INDEX IF NOT EXISTS creatives_type ON creatives(creative_type);

-- Files (assets) a creative uses, as Celtra lists them.
CREATE TABLE IF NOT EXISTS files (
  creative_id  TEXT NOT NULL REFERENCES creatives(id),
  blob_hash    TEXT NOT NULL,
  name         TEXT NOT NULL,
  type         TEXT,
  size         INTEGER,
  width        INTEGER,
  height       INTEGER,
  duration     REAL,
  has_audio    INTEGER,
  is_asset     INTEGER,
  PRIMARY KEY (creative_id, blob_hash, name)
);
CREATE INDEX IF NOT EXISTS files_hash ON files(blob_hash);

-- Each recording of a creative, and how its offline replay went.
CREATE TABLE IF NOT EXISTS captures (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  creative_id          TEXT NOT NULL,
  recorded_at          TEXT NOT NULL,
  har_path             TEXT,
  requests             INTEGER,
  bytes                INTEGER,
  referenced_files     INTEGER,
  files_loaded         INTEGER,
  files_prefetched     INTEGER,
  files_failed         TEXT,   -- JSON array of file names
  hosts                TEXT,   -- JSON object, requests by host
  blocked              TEXT,   -- JSON array
  page_errors          TEXT,   -- JSON array
  replayed_at          TEXT,
  replay_served        INTEGER,
  replay_missing       TEXT,   -- JSON array of URLs
  replay_page_errors   TEXT,   -- JSON array
  status               TEXT    -- recorded, replay_ok, replay_failed
);
CREATE INDEX IF NOT EXISTS captures_creative ON captures(creative_id);

-- Labels for Celtra's custom attribute value ids, per account.
CREATE TABLE IF NOT EXISTS attribute_values (
  id          TEXT PRIMARY KEY,
  attribute   TEXT,   -- e.g. Sector, Creative Type
  key         TEXT,   -- e.g. campaignSector, creativeType
  label       TEXT
);

-- One view that joins it all, for cards and exports.
CREATE VIEW IF NOT EXISTS catalog AS
SELECT c.*, p.name AS campaign_name, p.sector, p.holding_company, p.brand_id,
       (SELECT COUNT(*) FROM files f WHERE f.creative_id = c.id) AS file_count,
       (SELECT SUM(size) FROM files f WHERE f.creative_id = c.id) AS file_bytes,
       (SELECT status FROM captures k WHERE k.creative_id = c.id ORDER BY k.id DESC LIMIT 1) AS capture_status
FROM creatives c LEFT JOIN campaigns p ON p.id = c.campaign_id;
`;

const now = () => new Date().toISOString();
const j = (v) => (v == null ? null : JSON.stringify(v));
const b = (v) => (v == null ? null : v ? 1 : 0);

export function upsertCampaign(db, c) {
  db.prepare(`INSERT INTO campaigns (id, name, brand_id, sector, holding_company, secondary_brand, is_archived, created_at, modified_at, celtra_url, raw_json, fetched_at)
    VALUES (@id, @name, @brand_id, @sector, @holding_company, @secondary_brand, @is_archived, @created_at, @modified_at, @celtra_url, @raw_json, @fetched_at)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name, brand_id=excluded.brand_id, sector=excluded.sector, holding_company=excluded.holding_company,
      secondary_brand=excluded.secondary_brand, is_archived=excluded.is_archived, created_at=excluded.created_at, modified_at=excluded.modified_at,
      celtra_url=excluded.celtra_url, raw_json=excluded.raw_json, fetched_at=excluded.fetched_at`).run({
    id: c.id, name: c.name ?? null, brand_id: c.brand_id ?? null, sector: c.sector ?? null, holding_company: c.holding_company ?? null,
    secondary_brand: c.secondary_brand ?? null, is_archived: b(c.is_archived), created_at: c.created_at ?? null, modified_at: c.modified_at ?? null,
    celtra_url: c.celtra_url ?? `https://mobkoi-uk.celtra.com/#/campaigns/${c.id}`, raw_json: j(c.raw), fetched_at: c.fetched_at ?? now(),
  });
}

export function upsertCreative(db, c) {
  db.prepare(`INSERT INTO creatives (id, campaign_id, folder_id, name, format, product, sdks, platforms, device, size, kpi, creative_format, creative_type,
      secondary_creative_type, osl_activation, trafficking_status, is_archived, is_deleted, created_at, modified_at, preview_url, thumbnail_url, raw_json, fetched_at)
    VALUES (@id, @campaign_id, @folder_id, @name, @format, @product, @sdks, @platforms, @device, @size, @kpi, @creative_format, @creative_type,
      @secondary_creative_type, @osl_activation, @trafficking_status, @is_archived, @is_deleted, @created_at, @modified_at, @preview_url, @thumbnail_url, @raw_json, @fetched_at)
    ON CONFLICT(id) DO UPDATE SET campaign_id=excluded.campaign_id, folder_id=excluded.folder_id, name=excluded.name, format=excluded.format,
      product=excluded.product, sdks=excluded.sdks, platforms=excluded.platforms, device=excluded.device, size=excluded.size, kpi=excluded.kpi,
      creative_format=excluded.creative_format, creative_type=excluded.creative_type, secondary_creative_type=excluded.secondary_creative_type,
      osl_activation=excluded.osl_activation, trafficking_status=excluded.trafficking_status, is_archived=excluded.is_archived,
      is_deleted=excluded.is_deleted, created_at=excluded.created_at, modified_at=excluded.modified_at, preview_url=excluded.preview_url,
      thumbnail_url=excluded.thumbnail_url, raw_json=excluded.raw_json, fetched_at=excluded.fetched_at`).run({
    id: c.id, campaign_id: c.campaign_id ?? null, folder_id: c.folder_id ?? null, name: c.name ?? null, format: c.format ?? null,
    product: c.product ?? null, sdks: j(c.sdks), platforms: j(c.platforms), device: c.device ?? null, size: c.size ?? null, kpi: c.kpi ?? null,
    creative_format: c.creative_format ?? null, creative_type: c.creative_type ?? null, secondary_creative_type: c.secondary_creative_type ?? null,
    osl_activation: c.osl_activation ?? null, trafficking_status: c.trafficking_status ?? null, is_archived: b(c.is_archived), is_deleted: b(c.is_deleted),
    created_at: c.created_at ?? null, modified_at: c.modified_at ?? null, preview_url: c.preview_url ?? `https://mobkoi-uk.celtra.com/preview/${c.id}`,
    thumbnail_url: c.thumbnail_url ?? null, raw_json: j(c.raw), fetched_at: c.fetched_at ?? now(),
  });
}

// Replaces the creative's file list. Files without a known hash use '' so
// they still show; a later API collect fills the hash in.
export function replaceFiles(db, creativeId, files) {
  // Keep what a recording learned about usage when the API list is refreshed.
  const prior = new Map(db.prepare('SELECT blob_hash, is_used FROM files WHERE creative_id = ?').all(creativeId).map((r) => [r.blob_hash, r.is_used]));
  const del = db.prepare('DELETE FROM files WHERE creative_id = ?');
  const ins = db.prepare(`INSERT OR REPLACE INTO files (creative_id, blob_hash, name, type, size, width, height, duration, has_audio, is_asset, is_used)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  db.transaction(() => {
    del.run(creativeId);
    for (const f of files) {
      const hash = f.blobHash || f.blob_hash || '';
      const used = f.used != null ? b(f.used) : prior.get(hash) ?? null;
      ins.run(creativeId, hash, f.name, f.type ?? null, f.size ?? null,
        f.width ?? null, f.height ?? null, f.duration ?? null, b(f.hasAudio ?? f.has_audio), b(f.isAsset ?? f.is_asset), used);
    }
  })();
}

// Which of a creative's files its elements use, from the compiled creative.
export function setFileUsage(db, creativeId, files) {
  const upd = db.prepare('UPDATE files SET is_used = ? WHERE creative_id = ? AND blob_hash = ?');
  db.transaction(() => { for (const f of files) upd.run(b(f.used), creativeId, f.blobHash); })();
}

export function addCapture(db, c) {
  return db.prepare(`INSERT INTO captures (creative_id, recorded_at, har_path, requests, bytes, referenced_files, files_loaded, files_prefetched,
      files_failed, hosts, blocked, page_errors, status)
    VALUES (@creative_id, @recorded_at, @har_path, @requests, @bytes, @referenced_files, @files_loaded, @files_prefetched,
      @files_failed, @hosts, @blocked, @page_errors, 'recorded')`).run({
    creative_id: c.creative_id, recorded_at: c.recorded_at ?? now(), har_path: c.har_path ?? null, requests: c.requests ?? null, bytes: c.bytes ?? null,
    referenced_files: c.referenced_files ?? null, files_loaded: c.files_loaded ?? null, files_prefetched: c.files_prefetched ?? null,
    files_failed: j(c.files_failed ?? []), hosts: j(c.hosts ?? {}), blocked: j(c.blocked ?? []), page_errors: j(c.page_errors ?? []),
  }).lastInsertRowid;
}

// Stores the replay result on the creative's latest capture.
export function addReplay(db, creativeId, r) {
  const ok = r.missing.length === 0;
  db.prepare(`UPDATE captures SET replayed_at=?, replay_served=?, replay_missing=?, replay_page_errors=?, status=?
    WHERE id = (SELECT id FROM captures WHERE creative_id = ? ORDER BY id DESC LIMIT 1)`)
    .run(now(), r.served, j(r.missing), j(r.pageErrors), ok ? 'replay_ok' : 'replay_failed', creativeId);
}

export function upsertAttributeValues(db, keys) {
  const ins = db.prepare(`INSERT OR REPLACE INTO attribute_values (id, attribute, key, label) VALUES (?, ?, ?, ?)`);
  db.transaction(() => {
    for (const k of keys) for (const v of k.listValues || []) ins.run(v.id, k.label, k.key, v.label ?? v.name);
  })();
}

export function getCreativeCard(db, id) {
  const c = db.prepare('SELECT * FROM catalog WHERE id = ?').get(id);
  if (!c) return null;
  const files = db.prepare('SELECT * FROM files WHERE creative_id = ? ORDER BY rowid').all(id);
  const capture = db.prepare('SELECT * FROM captures WHERE creative_id = ? ORDER BY id DESC LIMIT 1').get(id);
  const campaign = c.campaign_id ? db.prepare('SELECT * FROM campaigns WHERE id = ?').get(c.campaign_id) : null;
  return { creative: c, files, capture, campaign };
}
