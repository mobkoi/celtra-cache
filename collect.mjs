// Collect Celtra metadata into the local catalog (data/catalog.sqlite).
//
// Needs a Celtra API app: set CELTRA_APP_ID and CELTRA_APP_SECRET in the
// environment. Read-only: it only sends GET requests.
//
//   node collect.mjs --creative 479dd40b c57f6d45    one or more creatives
//   node collect.mjs --campaign 2c7a13d7             every creative in a campaign
//   node collect.mjs --all [--since 2025-01-01]      every campaign, newest first
//   options: --force (refetch unchanged campaigns), --limit N (campaigns), --rate 3 (requests per second)
import { openDb, upsertCampaign, upsertCreative, replaceFiles, upsertAttributeValues } from './db.mjs';
import { existsSync } from 'node:fs';

// Credentials can live in a git-ignored .env next to this script.
const envFile = new URL('./.env', import.meta.url).pathname;
if (existsSync(envFile)) process.loadEnvFile(envFile);

const ACCOUNT_ID = process.env.CELTRA_ACCOUNT_ID || '4ae29c59';
const API = 'https://hub.celtra.com/api';
const { CELTRA_APP_ID, CELTRA_APP_SECRET } = process.env;
if (!CELTRA_APP_ID || !CELTRA_APP_SECRET) {
  console.error('Set CELTRA_APP_ID and CELTRA_APP_SECRET (a Celtra API app) in .env next to this script, or in the environment. See .env.example.');
  process.exit(1);
}
const auth = 'Basic ' + Buffer.from(`${CELTRA_APP_ID}:${CELTRA_APP_SECRET}`).toString('base64');

const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const listAfter = (n) => { const i = args.indexOf(`--${n}`); if (i < 0) return []; const out = []; for (const a of args.slice(i + 1)) { if (a.startsWith('--')) break; out.push(a); } return out; };

const rate = Number(opt('rate', 3));
let last = 0;
async function get(path) {
  const wait = last + 1000 / rate - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  last = Date.now();
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(API + path, { headers: { Authorization: auth } });
    if (res.ok) return res.json();
    if ((res.status === 429 || res.status >= 500) && attempt < 4) { await new Promise((r) => setTimeout(r, 2000 * attempt)); continue; }
    throw new Error(`GET ${path.split('?')[0]} failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  }
}

const CREATIVE_FIELDS = 'id,name,clazz,folderId,product,platforms,sdks,intendedDeviceType,sizeDescription,customAttributes,traffickingStatus,isArchived,isDeleted,creationTimestamp,lastModificationTimestamp,securePreviewUrl,thumbnailUrl,files';
const FOLDER_FIELDS = 'id,name,clazz,parentFolderId,rootFolderId,brandId,customAttributes,isArchived,creationTimestamp,lastModificationTimestamp';

const db = openDb();

// Custom attributes come back as { attributeKey: valueId }. Turn them into
// { 'Attribute label': 'Value label' }, e.g. { Sector: 'Fashion' }, using the
// account's attribute definitions. Labels are matched, not keys, because the
// labels are what Celtra shows and what we have seen.
const account = await get(`/accounts/${ACCOUNT_ID}?fields=customCreativeAttributeKeys,customCampaignAttributeKeys`);
const allKeys = [...(account.customCreativeAttributeKeys || []), ...(account.customCampaignAttributeKeys || [])];
upsertAttributeValues(db, allKeys);
const attributeLabel = new Map(allKeys.map((k) => [k.key, k.label]));
const valueLabel = new Map();
for (const k of allKeys) for (const v of k.listValues || []) valueLabel.set(v.id, v.label ?? v.name);
const attrs = (o) => {
  const out = {};
  for (const [key, val] of Object.entries(o || {})) out[attributeLabel.get(key) ?? key] = valueLabel.get(val) ?? val;
  return out;
};

const sizeText = (s) => (s && typeof s === 'object' ? Object.values(s).flat().join(', ') : s ?? null);
const platformText = (p) => (p || []).map((x) => (typeof x === 'string' ? x : `${x.platform === 'IOS' ? 'iOS' : x.platform} ${x.minimumVersion}+`));

function saveCampaign(f) {
  const a = attrs(f.customAttributes);
  upsertCampaign(db, {
    id: f.id, name: f.name, brand_id: f.brandId, sector: a['Sector'], holding_company: a['Holding Company'],
    secondary_brand: a['Secondary Brand'], is_archived: f.isArchived, created_at: f.creationTimestamp,
    modified_at: f.lastModificationTimestamp, raw: f,
  });
}

function saveCreative(c, campaignId) {
  const a = attrs(c.customAttributes);
  upsertCreative(db, {
    id: c.id, campaign_id: campaignId, folder_id: c.folderId, name: c.name, format: c.clazz, product: c.product,
    sdks: c.sdks, platforms: platformText(c.platforms), device: c.intendedDeviceType, size: sizeText(c.sizeDescription),
    kpi: a['KPIs'], creative_format: a['Creative Format'], creative_type: a['Creative Type'],
    secondary_creative_type: a['Secondary Creative Type'], osl_activation: a['OSL Activation'],
    trafficking_status: c.traffickingStatus, is_archived: c.isArchived, is_deleted: c.isDeleted,
    created_at: c.creationTimestamp, modified_at: c.lastModificationTimestamp, preview_url: c.securePreviewUrl,
    thumbnail_url: c.thumbnailUrl, raw: { ...c, files: undefined },
  });
  replaceFiles(db, c.id, c.files || []);
}

async function collectCampaign(folder) {
  saveCampaign(folder);
  const creatives = await get(`/creatives?rootFolderId=${folder.id}&fields=${CREATIVE_FIELDS}`);
  db.transaction(() => { for (const c of creatives) saveCreative(c, folder.id); })();
  return creatives.length;
}

const started = Date.now();
let campaigns = 0, creatives = 0;

if (flag('creative')) {
  for (const id of listAfter('creative')) {
    const c = await get(`/creatives/${id}?fields=${CREATIVE_FIELDS}`);
    const folder = await get(`/folders/${c.folderId}?fields=${FOLDER_FIELDS}`);
    const root = folder.rootFolderId && folder.rootFolderId !== folder.id
      ? await get(`/folders/${folder.rootFolderId}?fields=${FOLDER_FIELDS}`) : folder;
    saveCampaign(root);
    saveCreative(c, root.id);
    campaigns++; creatives++;
    console.log(`${id}  ${c.name}`);
  }
} else {
  const ids = listAfter('campaign');
  const folders = await get(`/folders?accountId=${ACCOUNT_ID}&fields=${FOLDER_FIELDS}`);
  let roots = folders.filter((f) => !f.parentFolderId);
  if (ids.length) roots = roots.filter((f) => ids.includes(f.id));
  else if (!flag('all')) { console.error('Pass --creative, --campaign or --all.'); process.exit(1); }
  const since = opt('since');
  if (since) roots = roots.filter((f) => (f.lastModificationTimestamp || f.creationTimestamp || '') >= since);
  roots.sort((x, y) => (y.lastModificationTimestamp || '').localeCompare(x.lastModificationTimestamp || ''));
  roots = roots.slice(0, Number(opt('limit', roots.length)));

  const seen = db.prepare('SELECT modified_at FROM campaigns WHERE id = ?');
  for (const f of roots) {
    const prev = seen.get(f.id);
    if (!flag('force') && prev && prev.modified_at === f.lastModificationTimestamp) continue;
    const n = await collectCampaign(f);
    campaigns++; creatives += n;
    console.log(`${f.id}  ${n} creatives  ${f.name}`);
  }
}

const total = db.prepare('SELECT (SELECT COUNT(*) FROM campaigns) c, (SELECT COUNT(*) FROM creatives) k, (SELECT COUNT(*) FROM files) f').get();
console.log(`Done in ${Math.round((Date.now() - started) / 1000)}s: ${campaigns} campaigns and ${creatives} creatives updated. Catalog now has ${total.c} campaigns, ${total.k} creatives, ${total.f} files.`);
