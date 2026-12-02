// Content tags for synced creatives, from Claude Haiku 5.5 (test).
// Reads each creative's saved recording only: screenshots, its largest images,
// and the click-through domains in the compiled creative. Nothing is fetched
// from Celtra. Results go to the content_tags table with tokens and cost.
//
//   node tag.mjs                      tag synced creatives that have no tags yet
//   node tag.mjs 479dd40b 0382d1e9    tag these creatives (again)
//   node tag.mjs --count              count input tokens only (free), no tagging
//   options: --limit N, --effort low|medium|high (default low)
//
// Needs ANTHROPIC_API_KEY in .env next to this file (git-ignored).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { openDb } from './db.mjs';
import { filesFromBundle } from './session.mjs';

const here = new URL('.', import.meta.url).pathname;
if (existsSync(`${here}.env`)) process.loadEnvFile(`${here}.env`);

const MODEL = 'claude-haiku-5-5';
const PRICE = { input: 0.10, output: 0.50 }; // USD per million tokens, list price for prompts up to 100K tokens
const MAX_ASSETS = 3;

const args = process.argv.slice(2);
const COUNT_ONLY = args.includes('--count');
const limitAt = args.indexOf('--limit');
const LIMIT = limitAt >= 0 ? Number(args[limitAt + 1]) : Infinity;
const effortAt = args.indexOf('--effort');
const EFFORT = effortAt >= 0 ? args[effortAt + 1] : 'low';
const ids = args.filter((a, i) => !a.startsWith('--') && !['--limit', '--effort'].includes(args[i - 1]));

// Labels from the mock publisher page and Celtra's preview, never part of the ad.
const HOST_TEXT = /^(advertisement|scroll to continue( with content)?|scroll down to reveal (the )?creative\.?)$/i;

// Verticals: the CRM's category list (also used by the Looker Creative Dashboard),
// so AI tags line up with CRM and dashboard filters.
const VERTICALS = ['Automotive-Cars', 'Automotive-Motorcycle', 'Automotive-Other', 'Beauty-Fragrance', 'Beauty-Makeup', 'Beauty-Skincare', 'Beauty-Mixed', 'Beauty-Other',
  'BusinessServices-Other', 'Charity-Other', 'Education-Other', 'Energy&Chemical-Energy', 'Energy&Chemical-Oil', 'Energy&Chemical-Other',
  'Entertainment-FilmTV', 'Entertainment-Gambling', 'Entertainment-Gaming', 'Entertainment-Music', 'Entertainment-Other',
  'FMCG-Alcohol', 'FMCG-Cleaning', 'FMCG-Coffee', 'FMCG-Food', 'FMCG-Health', 'FMCG-PetFood', 'FMCG-Sweets', 'FMCG-Other',
  'Fashion-Bags', 'Fashion-Clothing', 'Fashion-Eyewear', 'Fashion-Footwear', 'Fashion-Mixed', 'Fashion-Other',
  'Finance-Banking', 'Finance-Insurance', 'Finance-Investment', 'Finance-Other', 'Government-Arts', 'Government-Other',
  'Home-Appliances', 'Home-Decor', 'Home-Furniture', 'Home-Kitchen', 'Home-Other',
  'Jewellery-Bracelet', 'Jewellery-Ring', 'Jewellery-Mixed', 'Jewellery-Other', 'Property-Other', 'Retail-Restaurant', 'Retail-Other',
  'Sports-Equipment', 'Sports-Events', 'Sports-Other', 'Tech-ComputersLaptops', 'Tech-Gadgets', 'Tech-Phones', 'Tech-Software', 'Tech-Other',
  'Travel-Airline', 'Travel-Government', 'Travel-Hotel', 'Travel-Resort', 'Travel-TravelAgent', 'Travel-Other',
  'Watches-Men', 'Watches-Women', 'Watches-Mixed', 'Watches-Other', 'Other-Other'];

// Features and mechanics: Celtra's creative types, plus what people ask for in #askcreative.
const FEATURES = ['360 Slider', '360 Video', '3D Model Viewer', '8D Audio', 'AR Try On', 'Accordion', 'AdTalk', 'All in One', 'Amazon Add to Basket',
  'Auto Rotating Gallery', 'Calendar Save', 'Canvas', 'Catcher Game', 'Configurator', 'Content Cards', 'Countdown', 'Cube', 'Display Animated', 'Display Static',
  'Drag and Drop', 'Film Strip', 'Frame Break', 'Gallery', 'Game', 'Hotspot', 'In Situ Video', 'Inline Video', 'Lead Gen Form', 'Live Stream', 'Locator',
  'Longform Video', 'Magnify', 'Pannable', 'Playlist', 'Podcast Amp', 'Poll', 'Pop In', 'Quiz', 'Reactive Scroll', 'Scratch Card', 'Shade Swatches',
  'Shoppable', 'Slider', 'Splitscreen', 'Stories', 'Swipe to Like', 'Tabs', 'Tap and Hold', 'Tap to Play', 'Tap to Reveal', 'Tiles', 'Vertical Video',
  'Video Selector', 'Virtual Tour', 'Wipeable', 'X-Ray'];

const OCCASIONS = ['Christmas & Holiday Season', 'New Year', "Valentine's Day", "Mother's Day", "Father's Day", 'Black Friday & Cyber Monday', 'Lunar New Year',
  'Ramadan & Eid', 'Diwali', 'Easter', 'Summer', 'Back to School', 'Halloween', 'Sports Event', 'Awards Season', 'Product Launch', 'Sale or Promotion'];

const Tags = z.object({
  brand: z.string().describe('Brand advertised, as shown or written in the creative'),
  vertical: z.enum([...VERTICALS, 'Unknown']).describe('Closest vertical from the list, chosen by the main product the ad sells: watches go under Watches-*, jewellery under Jewellery-*, cars under Automotive-*. Use the audience (Men, Women) part only when the product is clearly for one'),
  subcategory: z.string().describe('The most specific category a salesperson would search for, e.g. "Sneakers", "Sports betting", "Fine jewellery bracelets", "Champagne", "Electric SUV", "Lipstick"'),
  products: z.array(z.string()).describe('Products or services shown, most prominent first. Use a product name only when that name is written in the creative or its metadata; otherwise describe the product generically, e.g. "steel watch with blue dial"'),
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
  features: z.array(z.enum(FEATURES)).describe('Every mechanic or feature the creative uses, from the list. Use the known creative type as a strong hint, and add what the screenshots show'),
  occasions: z.array(z.enum(OCCASIONS)).describe('Occasions or moments the creative is built around, only when the creative shows or says so; empty if none'),
  audience: z.enum(['Women', 'Men', 'Unisex', 'Kids & Family', 'Business', 'Unknown']).describe('Who the creative is aimed at, from what it shows'),
  cta_type: z.enum(['Shop', 'Discover or Learn More', 'Watch', 'Book or Reserve', 'Download or Install', 'Sign Up or Register', 'Bet or Play', 'Find a Store', 'Call', 'Other', 'None']),
  video: z.enum(['None', 'Vertical', 'Horizontal', 'Square']).describe('Video in the creative and its orientation, judged from the screenshots and the creative type'),
  has_people: z.boolean().describe('People or models appear in the creative'),
  talent: z.array(z.string()).describe('Celebrities, ambassadors or artists named in the creative text; empty if none are named'),
  colours: z.array(z.string()).describe('Two to four dominant colours, e.g. "orange", "navy", "gold"'),
  language: z.string().describe('Language of the ad copy as an ISO 639-1 code, e.g. "en", "fr"; "" if there is no copy'),
  on_screen_text: z.array(z.string()).describe('Every piece of copy that belongs to the ad, verbatim and in reading order, including instructions such as "Tap and hold" and text inside product cards. Leave out the host page and preview labels: "ADVERTISEMENT", "SCROLL TO CONTINUE WITH CONTENT", "Scroll down to reveal creative" and similar'),
  call_to_action: z.string().describe('Main call to action text, or "" if none'),
  mechanic: z.string().describe('How a viewer interacts, in a few words, e.g. "scroll-reveal with hotspots", "swipe gallery", "autoplay video"'),
  visual_style: z.array(z.string()).describe('A few style tags, e.g. "product close-up", "lifestyle", "dark palette"'),
  search_keywords: z.array(z.string()).describe('Eight to fifteen short keywords a salesperson might type to find this creative: category words, product types, mechanic, occasion, style. Lower case, no brand names'),
  summary: z.string().describe('One sentence describing the creative for someone searching the archive'),
  confidence: z.enum(['high', 'medium', 'low']),
});

const SYSTEM = `You tag past advertising creatives for an internal archive, so people can find them by content.
You get screenshots of one creative as it ran inside a mock publisher page, some of its image assets, and what is already known about it.

The screenshots also show the host page: grey placeholder blocks, an "ADVERTISEMENT" bar, and prompts such as "Scroll to continue with content" or "Scroll down to reveal creative". These are not part of the ad. Ignore them.

Describe only what the creative shows or says. Read every piece of ad copy carefully, including small instruction text and text baked into images, and copy it exactly.
Do not add knowledge the creative does not give: never name a product, collection or model unless that name is written in the creative or its metadata.
Use the metadata as context, but when it disagrees with the images, trust the images and lower confidence.
Mark a sensitive category only when the creative itself shows or promotes it.`;

const db = openDb();
db.exec(`CREATE TABLE IF NOT EXISTS content_tags (
  creative_id TEXT PRIMARY KEY, model TEXT, tagged_at TEXT, brand TEXT, product_category TEXT, iab_category TEXT,
  market_tier TEXT, sensitive TEXT, summary TEXT, confidence TEXT, tags_json TEXT,
  images_sent INTEGER, input_tokens INTEGER, output_tokens INTEGER, cost_usd REAL, stop_reason TEXT)`);
// Columns added with the granular tags.
for (const [col, type] of Object.entries({ vertical: 'TEXT', subcategory: 'TEXT', features: 'TEXT', occasions: 'TEXT', audience: 'TEXT', cta_type: 'TEXT', video: 'TEXT', search_text: 'TEXT' })) {
  if (!db.prepare('PRAGMA table_info(content_tags)').all().some((c) => c.name === col)) db.exec(`ALTER TABLE content_tags ADD COLUMN ${col} ${type}`);
}

// Synced creatives: their latest capture passed the offline check.
const synced = db.prepare(`SELECT k.id, k.name, k.format, k.creative_type, k.secondary_creative_type, k.kpi, k.size,
    c.name campaign, c.sector FROM creatives k LEFT JOIN campaigns c ON c.id = k.campaign_id
  WHERE (SELECT status FROM captures x WHERE x.creative_id = k.id ORDER BY x.id DESC LIMIT 1) = 'replay_ok'
  ${ids.length ? `AND k.id IN (${ids.map(() => '?').join(',')})` : 'AND k.id NOT IN (SELECT creative_id FROM content_tags)'}
  ORDER BY k.modified_at DESC`).all(...ids).slice(0, LIMIT);
if (!synced.length) { console.log('No synced creatives to tag.'); process.exit(0); }

const client = new Anthropic();

// Image type from the file's first bytes; the served content type is sometimes wrong.
function sniff(b) {
  if (b.length < 12) return null;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (b.toString('ascii', 0, 3) === 'GIF') return 'image/gif';
  return 'unknown';
}

function inputsFor(k) {
  const dir = `${here}captures/${k.id}`;
  const shots = readdirSync(`${dir}/record`).filter((f) => /^0[2-9].*\.png$/.test(f)).sort().slice(0, 4)
    .map((f) => ({ label: `screenshot ${f}`, media: 'image/png', data: readFileSync(`${dir}/record/${f}`) }));
  const har = JSON.parse(readFileSync(`${dir}/session.har`, 'utf8'));
  const bundle = har.log.entries.find((e) => /\/compiled\/web\.js/.test(e.request.url))?.response.content.text || '';
  const domains = [...new Set([...bundle.matchAll(/https?:\\?\/\\?\/(?:www\.)?([a-z0-9.-]+\.[a-z]{2,})/gi)].map((m) => m[1].toLowerCase()))]
    .filter((d) => !/celtra|mobkoi|google|gstatic|facebook|twitter|apple|typekit|w3\.org|example|\.test$/.test(d));
  // The largest original images the creative actually uses. Files no element
  // points to are leftovers (often from another brand's template), so skip them.
  const used = new Set(filesFromBundle(bundle).filter((f) => f.used).map((f) => f.blobHash));
  const assets = har.log.entries
    .filter((e) => /\/api\/blobs\/[0-9a-f]{64}\/[^?]+$/.test(e.request.url) && /image\/(png|jpeg|webp|gif)/.test(e.response.content.mimeType || '') && e.response.content.text)
    .filter((e) => !used.size || used.has(e.request.url.match(/\/api\/blobs\/([0-9a-f]{64})\//)[1]))
    .sort((a, b) => (b.response.content.size || 0) - (a.response.content.size || 0))
    .slice(0, MAX_ASSETS)
    .map((e) => {
      const data = Buffer.from(e.response.content.text, 'base64');
      return { label: `asset ${decodeURIComponent(e.request.url.split('/').pop())}`, media: sniff(data) || e.response.content.mimeType.split(';')[0], data };
    })
    .filter((x) => /^image\/(png|jpeg|webp|gif)$/.test(x.media));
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
  sensitive, summary, confidence, tags_json, images_sent, input_tokens, output_tokens, cost_usd, stop_reason,
  vertical, subcategory, features, occasions, audience, cta_type, video, search_text)
  VALUES (@id, @model, @at, @brand, @product_category, @iab_category, @market_tier, @sensitive, @summary, @confidence, @json, @images, @in, @out, @cost, @stop,
  @vertical, @subcategory, @features, @occasions, @audience, @cta_type, @video, @search_text)`);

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
      output_config: { effort: EFFORT, format: zodOutputFormat(Tags) },
    });
    const inT = r.usage.input_tokens, outT = r.usage.output_tokens;
    totalIn += inT; totalOut += outT;
    const cost = (inT * PRICE.input + outT * PRICE.output) / 1e6;
    if (r.stop_reason === 'refusal' || !r.parsed_output) {
      console.log(`${k.id}  no tags (${r.stop_reason})  ${k.name}`);
      continue;
    }
    const t = r.parsed_output;
    t.on_screen_text = t.on_screen_text.filter((x) => !HOST_TEXT.test(x.trim()));
    t.effort = EFFORT;
    save.run({
      id: k.id, model: MODEL, at: new Date().toISOString(), brand: t.brand, product_category: t.product_category, iab_category: t.iab_category,
      market_tier: t.market_tier, sensitive: JSON.stringify(Object.keys(t.sensitive).filter((s) => t.sensitive[s])), summary: t.summary,
      confidence: t.confidence, json: JSON.stringify(t), images, in: inT, out: outT, cost, stop: r.stop_reason,
      vertical: t.vertical, subcategory: t.subcategory, features: JSON.stringify(t.features), occasions: JSON.stringify(t.occasions),
      audience: t.audience, cta_type: t.cta_type, video: t.video,
      // One lower-case field for text search: brand, categories, products, copy, keywords, summary.
      search_text: [t.brand, t.vertical, t.subcategory, t.product_category, ...t.products, ...t.features, ...t.occasions, ...t.talent,
        ...t.on_screen_text, ...t.search_keywords, ...t.visual_style, ...t.colours, t.summary].join(' | ').toLowerCase(),
    });
    const flags = Object.keys(t.sensitive).filter((s) => t.sensitive[s]);
    console.log(`${k.id}  ${t.brand} · ${t.vertical} · ${t.subcategory} · ${t.market_tier}${flags.length ? ` · SENSITIVE: ${flags.join(', ')}` : ''} · ${t.confidence}  (${inT}+${outT} tokens, $${cost.toFixed(5)})`);
    console.log(`          features: ${t.features.join(', ')} · occasions: ${t.occasions.join(', ') || 'none'} · ${t.audience} · CTA ${t.cta_type} · video ${t.video}`);
    console.log(`          keywords: ${t.search_keywords.join(', ')}`);
    console.log(`          ${t.summary}`);
  } catch (e) {
    console.log(`${k.id}  FAILED ${e.status || ''} ${e.message.slice(0, 160)}`);
  }
}
const cost = (totalIn * PRICE.input + totalOut * PRICE.output) / 1e6;
console.log(`\n${synced.length} creatives · ${totalIn} input + ${totalOut} output tokens${COUNT_ONLY ? ' (count only, nothing sent for tagging)' : ` · $${cost.toFixed(4)} at list price`}`
  + ` · about $${((COUNT_ONLY ? totalIn * PRICE.input / 1e6 : cost) / synced.length * 50000).toFixed(0)} per 50,000 creatives at this rate${COUNT_ONLY ? ', input only' : ''}`);
