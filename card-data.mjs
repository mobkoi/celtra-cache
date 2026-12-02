// Shapes a creative's catalog rows into what card.mjs renders.
import { readFileSync } from 'node:fs';
import { getCreativeCard } from './db.mjs';

const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };

export function cardData(db, id) {
  const row = getCreativeCard(db, id);
  if (!row) {
    let meta = null;
    try { meta = JSON.parse(readFileSync(new URL(`./captures/${id}/meta.json`, import.meta.url), 'utf8')); } catch {}
    return { meta, capture: null };
  }
  const { creative: c, files, capture, campaign } = row;
  return {
    capture,
    meta: {
      id: c.id, name: c.name, format: c.format, product: c.product, sdks: parse(c.sdks) || [], platforms: parse(c.platforms) || [],
      device: c.device, size: c.size, created: c.created_at, modified: c.modified_at, traffickingStatus: c.trafficking_status,
      previewUrl: c.preview_url, thumbnailUrl: c.thumbnail_url, templateName: c.template_name, destinations: parse(c.destinations) || [],
      isArchived: !!c.is_archived,
      creativeAttributes: { KPIs: c.kpi, 'Creative Format': c.creative_format, 'Creative Type': c.creative_type, 'Secondary Creative Type': c.secondary_creative_type },
      campaign: campaign && { id: campaign.id, name: campaign.name, url: campaign.celtra_url, attributes: { Sector: campaign.sector, 'Holding Company': campaign.holding_company } },
      files: files.map((f) => ({ hash: f.blob_hash, name: f.name, type: f.type, size: f.size, width: f.width, height: f.height, duration: f.duration, used: f.is_used })),
    },
  };
}
