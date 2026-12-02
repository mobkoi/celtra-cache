// Content tags for synced creatives, from Claude Haiku 5.5 (test).
// Reads each creative's saved recording only: screenshots, its largest images,
// and the click-through domains in the compiled creative. Nothing is fetched
// from Celtra. Results go to the content_tags table with tokens and cost.
//
//   node tag.mjs                      tag synced creatives that have no tags yet
//   node tag.mjs 479dd40b 0382d1e9    tag these creatives (again)
//   node tag.mjs --count              count input tokens only (free), no tagging
//   options: --limit N
//
// Needs ANTHROPIC_API_KEY in .env next to this file (git-ignored).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { openDb } from './db.mjs';

const here = new URL('.', import.meta.url).pathname;
if (existsSync(`${here}.env`)) process.loadEnvFile(`${here}.env`);

const MODEL = 'claude-haiku-5-5';
const PRICE = { input: 0.10, output: 0.50 }; // USD per million tokens, list price for prompts up to 100K tokens
const MAX_ASSETS = 3;

const args = process.argv.slice(2);
const COUNT_ONLY = args.includes('--count');
const limitAt = args.indexOf('--limit');
const LIMIT = limitAt >= 0 ? Number(args[limitAt + 1]) : Infinity;
const ids = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--limit');

const Tags = z.object({
  brand: z.string().describe('Brand advertised, as shown or written in the creative'),
  products: z.array(z.string()).describe('Products or services shown, most prominent first'),
  product_category: z.string().describe('Short category, e.g. "Luxury watches", "Sports betting", "Fragrance"'),
  iab_category: z.string().describe('Closest IAB Content Taxonomy tier 1 category, e.g. "Style & Fashion", "Automotive", "Sports"'),
  market_tier: z.enum(['Luxury', 'Premium', 'Mass Market', 'B2B', 'Unknown']),
  sensitive: z.object({
    gambling: z.boolean(),
    alcohol: z.boolean(),
    tobacco_or_vaping: z.boolean(),
    pharma_or_health_claims: z.boolean(),
    financial_trading_or_crypto: z.boolean(),
    adult: z.boolean(),
    political: z.boolean(),
  }).describe('True only when the creative itself shows or promotes this'),
  on_screen_text: z.array(z.string()).describe('Copy visible in the creative, verbatim'),
  call_to_action: z.string().describe('Main call to action text, or "" if none'),
  mechanic: z.string().describe('How a viewer interacts, e.g. "scroll-reveal with hotspots", "swipe gallery", "autoplay video"'),
  visual_style: z.array(z.string()).describe('A few style tags, e.g. "product close-up", "lifestyle", "dark palette"'),
  summary: z.string().describe('One sentence describing the creative for someone searching the archive'),
  confidence: z.enum(['high', 'medium', 'low']),
});

const SYSTEM = `You tag past advertising creatives for an internal archive, so people can find them by content.
You get screenshots of one creative as it ran on a mobile page, some of its image assets, and what is already known about it.
Describe only what the creative shows. Copy on-screen text exactly. Use the metadata as context, but when it disagrees with the images, trust the images and lower confidence.
Mark a sensitive category only when the creative itself shows or promotes it.`;

const db = openDb();
db.exec(`CREATE TABLE IF NOT EXISTS content_tags (
  creative_id TEXT PRIMARY KEY, model TEXT, tagged_at TEXT, brand TEXT, product_category TEXT, iab_category TEXT,
  market_tier TEXT, sensitive TEXT, summary TEXT, confidence TEXT, tags_json TEXT,
  images_sent INTEGER, input_tokens INTEGER, output_tokens INTEGER, cost_usd REAL, stop_reason TEXT)`);

// Synced creatives: their latest capture passed the offline check.
const synced = db.prepare(`SELECT k.id, k.name, k.format, k.creative_type, k.secondary_creative_type, k.kpi, k.size,
    c.name campaign, c.sector FROM creatives k LEFT JOIN campaigns c ON c.id = k.campaign_id
  WHERE (SELECT status FROM captures x WHERE x.creative_id = k.id ORDER BY x.id DESC LIMIT 1) = 'replay_ok'
  ${ids.length ? `AND k.id IN (${ids.map(() => '?').join(',')})` : 'AND k.id NOT IN (SELECT creative_id FROM content_tags)'}
  ORDER BY k.modified_at DESC`).all(...ids).slice(0, LIMIT);
if (!synced.length) { console.log('No synced creatives to tag.'); process.exit(0); }

const client = new Anthropic();

function inputsFor(k) {
  const dir = `${here}captures/${k.id}`;
  const shots = readdirSync(`${dir}/record`).filter((f) => /^0[2-9].*\.png$/.test(f)).sort().slice(0, 4)
    .map((f) => ({ label: `screenshot ${f}`, media: 'image/png', data: readFileSync(`${dir}/record/${f}`) }));
  const har = JSON.parse(readFileSync(`${dir}/session.har`, 'utf8'));
  const bundle = har.log.entries.find((e) => /\/compiled\/web\.js/.test(e.request.url))?.response.content.text || '';
  const domains = [...new Set([...bundle.matchAll(/https?:\\?\/\\?\/(?:www\.)?([a-z0-9.-]+\.[a-z]{2,})/gi)].map((m) => m[1].toLowerCase()))]
    .filter((d) => !/celtra|mobkoi|google|gstatic|facebook|twitter|apple|typekit|w3\.org|example|\.test$/.test(d));
  // The largest original images in the recording (no resize transform).
  const assets = har.log.entries
    .filter((e) => /\/api\/blobs\/[0-9a-f]{64}\/[^?]+$/.test(e.request.url) && /image\/(png|jpeg|webp|gif)/.test(e.response.content.mimeType || '') && e.response.content.text)
    .sort((a, b) => (b.response.content.size || 0) - (a.response.content.size || 0))
    .slice(0, MAX_ASSETS)
    .map((e) => ({ label: `asset ${decodeURIComponent(e.request.url.split('/').pop())}`, media: e.response.content.mimeType.split(';')[0], data: Buffer.from(e.response.content.text, 'base64') }));
  const known = [
    `Creative name: ${k.name}`, `Campaign: ${k.campaign || 'unknown'}`, `Sector in Celtra: ${k.sector || 'not set'}`,
    `Format: ${k.format || ''} ${k.size ? `(${k.size})` : ''}`, `Creative type: ${[k.creative_type, k.secondary_creative_type].filter(Boolean).join(', ') || 'not set'}`,
    `KPI: ${k.kpi || 'not set'}`, `Click-through domains: ${domains.join(', ') || 'none found'}`,
  ].join('\n');
  const content = [];
  for (const img of [...shots, ...assets]) {
    content.push({ type: 'text', text: img.label });
    content.push({ type: 'image', source: { type: 'base64', media_type: img.media, data: img.data.toString('base64') } });
  }
  content.push({ type: 'text', text: `What we already know:\n${known}\n\nTag this creative.` });
  return { content, images: shots.length + assets.length };
}

const save = db.prepare(`INSERT OR REPLACE INTO content_tags (creative_id, model, tagged_at, brand, product_category, iab_category, market_tier,
  sensitive, summary, confidence, tags_json, images_sent, input_tokens, output_tokens, cost_usd, stop_reason)
  VALUES (@id, @model, @at, @brand, @product_category, @iab_category, @market_tier, @sensitive, @summary, @confidence, @json, @images, @in, @out, @cost, @stop)`);

let totalIn = 0, totalOut = 0;
for (const k of synced) {
  const { content, images } = inputsFor(k);
  const request = { model: MODEL, system: SYSTEM, messages: [{ role: 'user', content }] };
  if (COUNT_ONLY) {
    const { input_tokens } = await client.messages.countTokens(request);
    totalIn += input_tokens;
    console.log(`${k.id}  ${images} images  ${input_tokens} input tokens  ${k.name}`);
    continue;
  }
  try {
    const r = await client.messages.parse({
      ...request,
      max_tokens: 4000,
      output_config: { effort: 'low', format: zodOutputFormat(Tags) },
    });
    const inT = r.usage.input_tokens, outT = r.usage.output_tokens;
    totalIn += inT; totalOut += outT;
    const cost = (inT * PRICE.input + outT * PRICE.output) / 1e6;
    if (r.stop_reason === 'refusal' || !r.parsed_output) {
      console.log(`${k.id}  no tags (${r.stop_reason})  ${k.name}`);
      continue;
    }
    const t = r.parsed_output;
    save.run({
      id: k.id, model: MODEL, at: new Date().toISOString(), brand: t.brand, product_category: t.product_category, iab_category: t.iab_category,
      market_tier: t.market_tier, sensitive: JSON.stringify(Object.keys(t.sensitive).filter((s) => t.sensitive[s])), summary: t.summary,
      confidence: t.confidence, json: JSON.stringify(t), images, in: inT, out: outT, cost, stop: r.stop_reason,
    });
    const flags = Object.keys(t.sensitive).filter((s) => t.sensitive[s]);
    console.log(`${k.id}  ${t.brand} · ${t.product_category} · ${t.market_tier}${flags.length ? ` · SENSITIVE: ${flags.join(', ')}` : ''} · ${t.confidence}  (${inT}+${outT} tokens, $${cost.toFixed(5)})`);
    console.log(`          ${t.summary}`);
  } catch (e) {
    console.log(`${k.id}  FAILED ${e.status || ''} ${e.message.slice(0, 160)}`);
  }
}
const cost = (totalIn * PRICE.input + totalOut * PRICE.output) / 1e6;
console.log(`\n${synced.length} creatives · ${totalIn} input + ${totalOut} output tokens${COUNT_ONLY ? ' (count only, nothing sent for tagging)' : ` · $${cost.toFixed(4)} at list price`}`
  + ` · about $${((COUNT_ONLY ? totalIn * PRICE.input / 1e6 : cost) / synced.length * 50000).toFixed(0)} per 50,000 creatives at this rate${COUNT_ONLY ? ', input only' : ''}`);
