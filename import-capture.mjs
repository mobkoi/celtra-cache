// Load what is already on disk for a creative into the catalog, without the
// Celtra API: captures/<id>/meta.json (if present), the full file list from
// the compiled creative inside the recording, and the recording's stats.
// Usage: node import-capture.mjs <creativeId> [...]
import { readFile, stat } from 'node:fs/promises';
import { openDb, upsertCampaign, upsertCreative, replaceFiles, addCapture, addReplay, setFileUsage } from './db.mjs';
import { filesFromBundle } from './session.mjs';
import { scriptsFromBundle, saveScripts } from './scripts.mjs';
import { captureDir } from './captures.mjs';

export async function importCapture(db, id, { withReplay = true } = {}) {
  const dir = captureDir(id);
  const meta = await readFile(`${dir}/meta.json`, 'utf8').then(JSON.parse).catch(() => null);
  const harPath = `${dir}/session.har`;
  const har = JSON.parse(await readFile(harPath, 'utf8'));
  const bundle = har.log.entries.find((e) => /\/compiled\/web\.js/.test(e.request.url))?.response.content.text || '';
  const files = filesFromBundle(bundle);
  const title = (har.log.pages?.[0]?.title || '').trim();

  // Metadata from the Celtra API wins. Only fill in from disk (meta.json and
  // the recording) when the API has not written this creative yet.
  const known = db.prepare('SELECT campaign_id FROM creatives WHERE id = ?').get(id);
  if (!known?.campaign_id) {
    if (meta?.campaign?.id && !db.prepare('SELECT 1 FROM campaigns WHERE id = ?').get(meta.campaign.id)) {
      const a = meta.campaign.attributes || {};
      upsertCampaign(db, {
        id: meta.campaign.id, name: meta.campaign.name, brand_id: meta.campaign.brandId, sector: a.Sector,
        holding_company: a['Holding Company'], secondary_brand: a['Secondary Brand'], created_at: meta.campaign.created,
        modified_at: meta.campaign.modified, celtra_url: meta.campaign.url, raw: meta.campaign,
      });
    }
    const ca = meta?.creativeAttributes || {};
    upsertCreative(db, {
      id, campaign_id: meta?.campaign?.id, folder_id: meta?.folderId, name: meta?.name || title || id, format: meta?.format,
      product: meta?.product, sdks: meta?.sdks, platforms: meta?.platforms, device: meta?.device, size: meta?.size,
      kpi: ca.KPIs, creative_format: ca['Creative Format'], creative_type: ca['Creative Type'],
      secondary_creative_type: ca['Secondary Creative Type'], osl_activation: ca['OSL Activation'],
      trafficking_status: meta?.traffickingStatus, is_archived: meta?.isArchived ?? false, created_at: meta?.created, modified_at: meta?.modified,
      preview_url: meta?.previewUrl, raw: meta, fetched_at: meta ? (await stat(`${dir}/meta.json`)).mtime.toISOString() : undefined,
    });
    if (files.length) replaceFiles(db, id, files);
  }
  // Which files the creative's elements actually use (others are leftovers).
  if (files.length) setFileUsage(db, id, files);
  // Custom-code scripts, tagged with the Mobkoi template they come from.
  if (db.prepare('SELECT 1 FROM creatives WHERE id = ?').get(id)) saveScripts(db, id, scriptsFromBundle(bundle));

  const hashes = new Set(har.log.entries.map((e) => (e.request.url.match(/\/api\/blobs\/([0-9a-f]{64})\//) || [])[1]).filter(Boolean));
  const recorded = await readFile(`${dir}/record/result.json`, 'utf8').then(JSON.parse).catch(() => null);
  addCapture(db, {
    creative_id: id, recorded_at: (await stat(harPath)).mtime.toISOString(), har_path: harPath,
    requests: har.log.entries.length, bytes: har.log.entries.reduce((s, e) => s + Math.max(0, e.response.content.size || 0), 0),
    referenced_files: files.length, files_loaded: recorded?.alreadyLoaded ?? files.filter((f) => hashes.has(f.blobHash)).length,
    files_prefetched: recorded?.fetched ?? null, files_failed: recorded?.failed ?? files.filter((f) => !hashes.has(f.blobHash)).map((f) => f.name),
    hosts: recorded?.hosts, blocked: recorded?.blocked, page_errors: recorded?.pageErrors,
  });
  const report = withReplay ? await readFile(`${dir}/replay/report.json`, 'utf8').then(JSON.parse).catch(() => null) : null;
  if (report) addReplay(db, id, { served: (report.servedExact || 0) + (report.servedByPath?.length || 0), missing: report.missing || [], pageErrors: report.pageErrors || [] });
  return { id, name: meta?.name || title, files: files.length, inRecording: files.filter((f) => hashes.has(f.blobHash)).length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = openDb();
  for (const id of process.argv.slice(2)) console.log(await importCapture(db, id));
}
