// Celtra API client and sync logic, shared by collect.mjs (command line) and
// app.mjs (the catalog app). Read-only: it only sends GET requests.
// Credentials come from a git-ignored .env next to this file: CELTRA_APP_ID,
// CELTRA_APP_SECRET, and optionally CELTRA_ACCOUNT_ID.
import { existsSync } from 'node:fs';
import {
  upsertCampaign, upsertCreative, replaceFiles, upsertAttributeValues, indexCampaign,
  markCampaignSynced, setCreativeExtras, replacePlacements,
} from './db.mjs';
import { extractClickPoints } from './clickpoints.mjs';

const envFile = new URL('./.env', import.meta.url).pathname;
if (existsSync(envFile)) process.loadEnvFile(envFile);

export const ACCOUNT_ID = process.env.CELTRA_ACCOUNT_ID || '4ae29c59';
const API = 'https://hub.celtra.com/api';

const CREATIVE_FIELDS = [
  'id', 'name', 'clazz', 'folderId', 'product', 'platforms', 'sdks', 'intendedDeviceType', 'sizeDescription', 'customAttributes',
  'traffickingStatus', 'isArchived', 'isDeleted', 'creationTimestamp', 'lastModificationTimestamp', 'securePreviewUrl', 'thumbnailUrl',
  'files', 'templateName', 'workflowStatus', 'isPublished', 'version', 'sourceCreativeId', 'destinations', 'authoringToolUrl',
].join(',');
const FOLDER_FIELDS = 'id,name,clazz,parentFolderId,rootFolderId,brandId,customAttributes,isArchived,creationTimestamp,lastModificationTimestamp';
const CAMPAIGN_FIELDS = [
  FOLDER_FIELDS, 'countries', 'goals', 'creativeCount', 'archivedCreativeCount', 'placementCount', 'creativeFormats',
  'productCreativeCounts', 'subFolderIds', 'destinations', 'folderPageUrl',
].join(',');
const PLACEMENT_FIELDS = 'id,name,previewUrl,supplierId,folderId,isArchived,creativesIds,creativeSelectionAlgo,customAttributes,destinations';

export class Celtra {
  constructor({ rate = 1 } = {}) {
    const { CELTRA_APP_ID, CELTRA_APP_SECRET } = process.env;
    if (!CELTRA_APP_ID || !CELTRA_APP_SECRET) throw new Error('Set CELTRA_APP_ID and CELTRA_APP_SECRET in .env (see .env.example).');
    this.auth = 'Basic ' + Buffer.from(`${CELTRA_APP_ID}:${CELTRA_APP_SECRET}`).toString('base64');
    this.interval = 1000 / rate;
    this.queue = Promise.resolve();
    this.requests = 0;
  }

  // Requests go out one at a time, at most `rate` per second, across all callers.
  get(path) {
    const run = this.queue.then(async () => {
      const wait = (this.last || 0) + this.interval - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      for (let attempt = 1; ; attempt++) {
        this.last = Date.now();
        this.requests++;
        const res = await fetch(API + path, { headers: { Authorization: this.auth } });
        if (res.ok) return res.json();
        if ((res.status === 429 || res.status >= 500) && attempt < 4) { await new Promise((r) => setTimeout(r, 3000 * attempt)); continue; }
        throw new Error(`GET ${path.split('?')[0]} failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
      }
    });
    this.queue = run.catch(() => {});
    return run;
  }

  // Attribute labels, so { attributeKey: valueId } can become { Sector: 'Fashion' }.
  async loadAttributes(db) {
    const account = await this.get(`/accounts/${ACCOUNT_ID}?fields=customCreativeAttributeKeys,customCampaignAttributeKeys`);
    const keys = [...(account.customCreativeAttributeKeys || []), ...(account.customCampaignAttributeKeys || [])];
    upsertAttributeValues(db, keys);
    const attributeLabel = new Map(keys.map((k) => [k.key, k.label]));
    const valueLabel = new Map();
    for (const k of keys) for (const v of k.listValues || []) valueLabel.set(v.id, v.label ?? v.name);
    this.attrs = (o) => {
      const out = {};
      for (const [key, val] of Object.entries(o || {})) out[attributeLabel.get(key) ?? key] = valueLabel.get(val) ?? val;
      return out;
    };
  }

  // One request: every top-level folder (campaigns, templates, demo folders),
  // stored with name, dates and attributes so campaigns can be found by name.
  async indexCampaigns(db) {
    if (!this.attrs) await this.loadAttributes(db);
    const folders = await this.get(`/folders?accountId=${ACCOUNT_ID}&fields=${FOLDER_FIELDS}`);
    const roots = folders.filter((f) => !f.parentFolderId);
    db.transaction(() => {
      for (const f of roots) {
        const a = this.attrs(f.customAttributes);
        indexCampaign(db, {
          id: f.id, name: f.name, brand_id: f.brandId, sector: a['Sector'], holding_company: a['Holding Company'],
          secondary_brand: a['Secondary Brand'], is_archived: f.isArchived, created_at: f.creationTimestamp,
          modified_at: f.lastModificationTimestamp, folder_clazz: f.clazz,
        });
      }
    })();
    return roots.length;
  }

  // Everything Celtra has on one campaign: the folder, its creatives with
  // files, and its placements. Three requests.
  async syncCampaign(db, id, progress = () => {}) {
    if (!this.attrs) await this.loadAttributes(db);
    progress('campaign');
    const f = await this.get(`/folders/${id}?fields=${CAMPAIGN_FIELDS}`);
    const a = this.attrs(f.customAttributes);
    upsertCampaign(db, {
      id: f.id, name: f.name, brand_id: f.brandId, sector: a['Sector'], holding_company: a['Holding Company'],
      secondary_brand: a['Secondary Brand'], is_archived: f.isArchived, created_at: f.creationTimestamp,
      modified_at: f.lastModificationTimestamp, celtra_url: f.folderPageUrl, raw: f,
    });
    db.prepare('UPDATE campaigns SET folder_clazz = ? WHERE id = ?').run(f.clazz ?? null, f.id);

    progress('creatives');
    const creatives = await this.get(`/creatives?rootFolderId=${id}&fields=${CREATIVE_FIELDS}`);
    db.transaction(() => { for (const c of creatives) this.saveCreative(db, c, id); })();

    progress('placements');
    const placements = await this.get(`/placements?accountId=${ACCOUNT_ID}&folderId=${id}&fields=${PLACEMENT_FIELDS}`);
    replacePlacements(db, id, placements);

    markCampaignSynced(db, id, {
      countries: f.countries, goals: f.goals, creative_count: f.creativeCount, archived_creative_count: f.archivedCreativeCount,
      placement_count: f.placementCount, creative_formats: f.creativeFormats, subfolder_count: (f.subFolderIds || []).length,
    });
    return { name: f.name, creatives: creatives.length, placements: placements.length };
  }

  // Click points and interactions, from the creative's object tree. One request.
  async syncClickPoints(db, id) {
    const c = await this.get(`/creatives/${id}?fields=id,units`);
    const rows = extractClickPoints(c.units);
    const at = new Date().toISOString();
    const ins = db.prepare(`INSERT INTO click_points (creative_id, object_local_id, object_name, object_clazz, trigger, kind, label, url, actions,
      screen, parent, left_pct, top_pct, width_pct, height_pct, hidden_initially, fetched_at)
      VALUES (@creative_id, @object_local_id, @object_name, @object_clazz, @trigger, @kind, @label, @url, @actions,
      @screen, @parent, @left, @top, @width, @height, @hidden_initially, @fetched_at)`);
    db.transaction(() => {
      // The whole object tree, so interactions can be re-read without asking Celtra again.
      db.prepare('INSERT OR REPLACE INTO creative_units (creative_id, units, fetched_at) VALUES (?, ?, ?)').run(id, JSON.stringify(c.units), at);
      db.prepare('DELETE FROM click_points WHERE creative_id = ?').run(id);
      for (const r of rows) ins.run({ ...r, creative_id: id, fetched_at: at });
    })();
    return rows;
  }

  async syncCreative(db, id) {
    if (!this.attrs) await this.loadAttributes(db);
    const c = await this.get(`/creatives/${id}?fields=${CREATIVE_FIELDS}`);
    const folder = await this.get(`/folders/${c.folderId}?fields=${FOLDER_FIELDS}`);
    const rootId = folder.rootFolderId && folder.rootFolderId !== folder.id ? folder.rootFolderId : folder.id;
    if (!db.prepare('SELECT 1 FROM campaigns WHERE id = ?').get(rootId)) await this.syncCampaign(db, rootId);
    else this.saveCreative(db, c, rootId);
    return { name: c.name };
  }

  saveCreative(db, c, campaignId) {
    const a = this.attrs(c.customAttributes);
    const size = c.sizeDescription && typeof c.sizeDescription === 'object' ? Object.values(c.sizeDescription).flat().join(', ') : c.sizeDescription;
    const platforms = (c.platforms || []).map((x) => (typeof x === 'string' ? x : `${x.platform === 'IOS' ? 'iOS' : x.platform} ${x.minimumVersion}+`));
    upsertCreative(db, {
      id: c.id, campaign_id: campaignId, folder_id: c.folderId, name: c.name, format: c.clazz, product: c.product,
      sdks: c.sdks, platforms, device: c.intendedDeviceType, size,
      kpi: a['KPIs'], creative_format: a['Creative Format'], creative_type: a['Creative Type'],
      secondary_creative_type: a['Secondary Creative Type'], osl_activation: a['OSL Activation'],
      trafficking_status: c.traffickingStatus, is_archived: c.isArchived, is_deleted: c.isDeleted,
      created_at: c.creationTimestamp, modified_at: c.lastModificationTimestamp, preview_url: c.securePreviewUrl,
      thumbnail_url: c.thumbnailUrl, raw: { ...c, files: undefined },
    });
    replaceFiles(db, c.id, c.files || []);
    setCreativeExtras(db, c.id, {
      template_name: c.templateName, workflow_status: c.workflowStatus, is_published: c.isPublished, version: c.version,
      source_creative_id: c.sourceCreativeId, destinations: destinationUrls(c.destinations), authoring_url: c.authoringToolUrl,
    });
  }
}

// Click-through URLs, wherever they sit in Celtra's destinations object.
function destinationUrls(d) {
  const out = new Set();
  const walk = (v) => {
    if (!v) return;
    if (typeof v === 'string') { if (/^https?:\/\//.test(v)) out.add(v); return; }
    if (Array.isArray(v)) return v.forEach(walk);
    if (typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(d);
  return [...out];
}
