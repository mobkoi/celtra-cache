// Celtra catalog app: find campaigns by name, sync them from the Celtra API,
// and open each creative's card (offline copy where one is saved, otherwise
// Celtra's live preview).
//
//   node app.mjs [port]     then open http://127.0.0.1:<port>/
//
// Pages are served on 127.0.0.1 and offline replays on localhost, so Celtra's
// runtime stops at the phone frame (see serve.mjs).
import http from 'node:http';
import { openDb } from './db.mjs';
import { Celtra } from './celtra.mjs';
import { renderCard } from './card.mjs';
import { cardData } from './card-data.mjs';
import { loadReplay, readShim, SHIM_PATH, hasCapture } from './replay-handler.mjs';
import { existsSync, readFileSync } from 'node:fs';

// Thumbnail for a synced creative: the recording's screenshot with the ad in view.
const shotPath = (id) => new URL(`./captures/${id}/record/02-ad-in-view.png`, import.meta.url).pathname;
const hasShot = (id) => existsSync(shotPath(id));

const port = Number(process.argv[2] || process.env.PORT || 4320);
const db = openDb();
const shim = await readShim();
let celtra = null;
try { celtra = new Celtra({ rate: 1 }); } catch (e) { console.warn(`Sync disabled: ${e.message}`); }

// ---------- helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
const mb = (n) => (n == null ? '' : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
const day = (s) => (s ? String(s).slice(0, 10) : '');
const ago = (iso) => {
  if (!iso) return '';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  return s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 129600 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`;
};
const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v != null)).toString();
const send = (res, status, body, type = 'text/html; charset=utf-8') => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
const json = (res, status, obj) => send(res, status, JSON.stringify(obj), 'application/json');

// ---------- sync jobs ----------
const jobs = new Map(); // campaignId -> { state, step, result, error, at }
function startSync(id) {
  const cur = jobs.get(id);
  if (cur && (cur.state === 'queued' || cur.state === 'running')) return cur;
  const job = { state: 'queued', step: '', at: Date.now() };
  jobs.set(id, job);
  (async () => {
    try {
      job.state = 'running';
      job.result = await celtra.syncCampaign(db, id, (step) => { job.step = step; });
      job.state = 'done';
    } catch (e) {
      job.state = 'error';
      job.error = e.message;
    }
  })();
  return job;
}

// ---------- layout ----------
const CSS = `
:root{--bg:#f6f6f4;--card:#fff;--ink:#1b1b1f;--muted:#6b6b73;--line:#e6e5e1;--accent:#1f4fd1;--accentbg:#e8eefc;--ok:#1d7a46;--okbg:#e6f4ec;--warn:#8a5a00;--warnbg:#fbf0d9;--no:#a33a2a;--nobg:#fbe9e5}
@media (prefers-color-scheme:dark){:root{--bg:#121214;--card:#1b1b1f;--ink:#ececef;--muted:#9a9aa3;--line:#2c2c31;--accent:#8fb0ff;--accentbg:#1d2740;--ok:#6fd39a;--okbg:#173022;--warn:#f0c46a;--warnbg:#3a2e14;--no:#ff9b8a;--nobg:#3a1d18}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif}
a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}
header{background:var(--card);border-bottom:1px solid var(--line)}
.hwrap{max-width:1180px;margin:0 auto;padding:12px 16px;display:flex;gap:16px;align-items:center;flex-wrap:wrap}
.brand{font-weight:650;color:var(--ink)}
.hwrap form{flex:1;min-width:220px;display:flex;gap:8px}
input[type=search],select{font:inherit;padding:7px 10px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink)}
input[type=search]{flex:1;min-width:0}
main{max-width:1180px;margin:0 auto;padding:20px 16px 48px}
h1{font-size:22px;line-height:1.25;margin:0 0 4px;font-weight:650;letter-spacing:-.01em}
.sub{color:var(--muted);margin:0 0 16px}
.crumb{color:var(--muted);font-size:13px;margin-bottom:6px}
.panel{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;margin-bottom:16px}
.panel h2{font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin:0 0 12px;font-weight:600}
.row{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
.spacer{flex:1}
.stats{display:flex;gap:24px;flex-wrap:wrap}
.stat b{display:block;font-size:18px;font-variant-numeric:tabular-nums}.stat span{color:var(--muted);font-size:12px}
table{width:100%;border-collapse:collapse;font-size:13px}
th{text-align:left;color:var(--muted);font-weight:600;font-size:12px;padding:8px;border-bottom:1px solid var(--line);white-space:nowrap}
td{padding:8px;border-bottom:1px solid var(--line);vertical-align:middle}
tr:last-child td{border-bottom:0}
.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.tablewrap{overflow-x:auto}
.pill{display:inline-block;font-size:11px;padding:2px 8px;border-radius:99px;white-space:nowrap;background:var(--bg);color:var(--muted);border:1px solid var(--line)}
.pill.ok{background:var(--okbg);color:var(--ok);border-color:transparent}
.pill.warn{background:var(--warnbg);color:var(--warn);border-color:transparent}
.pill.no{background:var(--nobg);color:var(--no);border-color:transparent}
.pill.acc{background:var(--accentbg);color:var(--accent);border-color:transparent}
button,.btn{font:inherit;font-size:13px;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:8px;padding:6px 12px;cursor:pointer;white-space:nowrap;display:inline-block}
button.primary{background:var(--accent);color:#fff;border-color:var(--accent)}
@media (prefers-color-scheme:dark){button.primary{color:#0d1220}}
button:disabled{opacity:.6;cursor:default}
dl{display:grid;grid-template-columns:max-content 1fr;gap:6px 16px;margin:0}dt{color:var(--muted)}dd{margin:0}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}
.cr{background:var(--card);border:1px solid var(--line);border-radius:12px;overflow:hidden;display:flex;flex-direction:column;color:inherit}
.cr:hover{border-color:var(--accent);text-decoration:none}
.cr .th{aspect-ratio:16/9;background:var(--bg);display:flex;align-items:center;justify-content:center;overflow:hidden;border-bottom:1px solid var(--line)}
.cr .th img{width:100%;height:100%;object-fit:cover}
.cr .th span{color:var(--muted);font-size:12px}
.cr .bd{padding:10px 12px;display:flex;flex-direction:column;gap:6px}
.cr .nm{font-weight:600;font-size:13px;line-height:1.3;word-break:break-word}
.cr .mt{color:var(--muted);font-size:12px}
.pager{display:flex;gap:8px;align-items:center;justify-content:flex-end;margin-top:12px;color:var(--muted);font-size:13px}
.empty{color:var(--muted);padding:24px;text-align:center}
.note{font-size:12px;color:var(--muted)}
code{font:12px ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--bg);border:1px solid var(--line);border-radius:5px;padding:1px 5px;white-space:nowrap}
`;

const layout = (title, body, q = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style></head>
<body><header><div class="hwrap"><a class="brand" href="/">Celtra catalog</a>
<form action="/" method="get"><input type="search" name="q" value="${esc(q)}" placeholder="Find a campaign by name, e.g. Cartier" aria-label="Campaign name"><button>Search</button></form>
</div></header><main>${body}</main>${SYNC_JS}</body></html>`;

// Sync buttons: POST to start, then poll until done, then reload.
const SYNC_JS = `<script>
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-sync]'); if (!b) return;
  e.preventDefault();
  const id = b.dataset.sync, label = b.textContent;
  b.disabled = true; b.textContent = 'Queued…';
  const r = await fetch('/api/campaigns/' + id + '/sync', { method: 'POST' });
  if (!r.ok) { b.textContent = 'Sync unavailable'; return; }
  const steps = { campaign: 'Campaign…', creatives: 'Creatives…', placements: 'Placements…' };
  for (;;) {
    await new Promise((r) => setTimeout(r, 800));
    const j = await (await fetch('/api/sync/' + id)).json();
    if (j.state === 'running') b.textContent = steps[j.step] || 'Syncing…';
    if (j.state === 'done') { b.textContent = 'Synced'; setTimeout(() => location.reload(), 400); return; }
    if (j.state === 'error') { b.textContent = 'Failed'; b.title = j.error; b.disabled = false; return; }
  }
});
</script>`;

// ---------- pages ----------
const TYPE_LABEL = { Campaign: 'Campaign', Template: 'Template', DemoFolder: 'Demo folder' };

function campaignsPage(u) {
  const q = (u.searchParams.get('q') || '').trim();
  const sector = u.searchParams.get('sector') || '';
  const state = u.searchParams.get('state') || '';
  const type = u.searchParams.get('type') ?? 'Campaign';
  const page = Math.max(1, Number(u.searchParams.get('page') || 1));
  const per = 50;

  const where = ['1=1'];
  const p = {};
  if (q) { where.push('name LIKE @q'); p.q = `%${q}%`; }
  if (sector) { where.push('sector = @sector'); p.sector = sector; }
  if (type) { where.push('folder_clazz = @type'); p.type = type; }
  if (state === 'synced') where.push('synced_at IS NOT NULL');
  if (state === 'not') where.push('synced_at IS NULL');
  const w = where.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) n FROM campaigns WHERE ${w}`).get(p).n;
  const rows = db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM creatives k WHERE k.campaign_id = c.id) creatives_here,
      (SELECT COUNT(*) FROM placements pl WHERE pl.campaign_id = c.id) placements_here
    FROM campaigns c WHERE ${w} ORDER BY (synced_at IS NULL), modified_at DESC LIMIT ${per} OFFSET ${(page - 1) * per}`).all(p);
  const sectors = db.prepare(`SELECT sector, COUNT(*) n FROM campaigns WHERE sector IS NOT NULL GROUP BY sector ORDER BY sector`).all();
  const t = db.prepare(`SELECT (SELECT COUNT(*) FROM campaigns WHERE folder_clazz='Campaign') campaigns,
      (SELECT COUNT(*) FROM campaigns WHERE synced_at IS NOT NULL) synced, (SELECT COUNT(*) FROM creatives) creatives,
      (SELECT COUNT(*) FROM placements) placements, (SELECT COUNT(DISTINCT blob_hash) FROM files) files,
      (SELECT COUNT(DISTINCT creative_id) FROM captures WHERE status='replay_ok') saved`).get();

  const opt = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`;
  const body = `
  <h1>Campaigns</h1>
  <p class="sub">Every Celtra campaign is listed by name. Sync a campaign's details to list its creatives, files and placements. A creative is synced once its preview is saved; until then it is awaiting a preview.</p>
  <div class="panel"><div class="stats">
    <div class="stat"><b>${t.campaigns.toLocaleString()}</b><span>campaigns in Celtra</span></div>
    <div class="stat"><b>${t.synced}</b><span>with details</span></div>
    <div class="stat"><b>${t.creatives}</b><span>creatives</span></div>
    <div class="stat"><b>${t.placements}</b><span>placements</span></div>
    <div class="stat"><b>${t.files.toLocaleString()}</b><span>distinct files</span></div>
    <div class="stat"><b>${t.saved}</b><span>creatives synced</span></div>
  </div></div>
  <div class="panel">
    <form class="row" method="get" action="/" style="margin-bottom:12px">
      <input type="search" name="q" value="${esc(q)}" placeholder="Campaign name" aria-label="Campaign name" style="flex:1;min-width:180px">
      <select name="sector" aria-label="Sector">${opt('', 'All sectors', sector)}${sectors.map((s) => opt(s.sector, `${s.sector} (${s.n})`, sector)).join('')}</select>
      <select name="type" aria-label="Folder type">${opt('Campaign', 'Campaigns', type)}${opt('Template', 'Templates', type)}${opt('DemoFolder', 'Demo folders', type)}${opt('', 'All folders', type)}</select>
      <select name="state" aria-label="Sync state">${opt('', 'Details or not', state)}${opt('synced', 'Details synced', state)}${opt('not', 'No details yet', state)}</select>
      <button>Filter</button>
    </form>
    <div class="tablewrap"><table>
      <thead><tr><th>Campaign</th><th>Sector</th><th>Modified</th><th class="num">Creatives</th><th class="num">Placements</th><th>Details</th><th></th></tr></thead>
      <tbody>${rows.map((c) => `<tr>
        <td><a href="/campaigns/${esc(c.id)}">${esc(c.name)}</a>${c.is_archived ? ' <span class="pill">Archived</span>' : ''}${c.folder_clazz && c.folder_clazz !== 'Campaign' ? ` <span class="pill">${esc(TYPE_LABEL[c.folder_clazz] || c.folder_clazz)}</span>` : ''}</td>
        <td>${esc(c.sector || '')}</td>
        <td class="num">${day(c.modified_at)}</td>
        <td class="num">${c.synced_at ? c.creatives_here : c.creatives_here || '<span class="note">—</span>'}</td>
        <td class="num">${c.synced_at ? c.placements_here : '<span class="note">—</span>'}</td>
        <td>${c.synced_at ? `<span class="pill ok">Updated ${esc(ago(c.synced_at))}</span>` : '<span class="pill">Not yet</span>'}</td>
        <td class="num">${celtra ? `<button data-sync="${esc(c.id)}">${c.synced_at ? 'Refresh details' : 'Sync details'}</button>` : ''}</td>
      </tr>`).join('') || `<tr><td colspan="7" class="empty">No campaigns match.</td></tr>`}</tbody>
    </table></div>
    <div class="pager">${total.toLocaleString()} match
      ${page > 1 ? `<a class="btn" href="/?${qs({ q, sector, type, state, page: page - 1 })}">Previous</a>` : ''}
      ${page * per < total ? `<a class="btn" href="/?${qs({ q, sector, type, state, page: page + 1 })}">Next</a>` : ''}
    </div>
  </div>`;
  return layout(q ? `${q} · Celtra catalog` : 'Celtra catalog', body, q);
}

function campaignPage(id) {
  const c = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id);
  if (!c) return null;
  const creatives = db.prepare(`SELECT k.*, (SELECT COUNT(*) FROM files f WHERE f.creative_id = k.id) file_count,
      (SELECT SUM(f.size) FROM files f WHERE f.creative_id = k.id) file_bytes,
      (SELECT status FROM captures x WHERE x.creative_id = k.id ORDER BY x.id DESC LIMIT 1) capture_status
    FROM creatives k WHERE campaign_id = ? ORDER BY is_archived, modified_at DESC`).all(id);
  const placements = db.prepare('SELECT * FROM placements WHERE campaign_id = ? ORDER BY is_archived, name').all(id);
  const names = new Map(creatives.map((k) => [k.id, k.name]));
  const countries = parse(c.countries) || [];
  const formats = parse(c.creative_formats) || [];
  const goals = parse(c.goals);
  const fileStats = db.prepare(`SELECT COUNT(*) n, COUNT(DISTINCT f.blob_hash) u, SUM(f.size) b FROM files f JOIN creatives k ON k.id = f.creative_id WHERE k.campaign_id = ?`).get(id);
  const types = db.prepare(`SELECT COALESCE(creative_type, 'Untagged') t, COUNT(*) n FROM creatives WHERE campaign_id = ? GROUP BY 1 ORDER BY n DESC`).all(id);

  const facts = [
    ['Sector', c.sector], ['Holding company', c.holding_company], ['Secondary brand', c.secondary_brand],
    ['Countries', countries.join(', ')], ['Creative formats', formats.join(', ')],
    ['Goals', Array.isArray(goals) ? goals.map((g) => String(g).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (x) => x.toUpperCase())).join(', ')
      : goals && Object.keys(goals).length ? JSON.stringify(goals) : ''],
    ['Brand id', c.brand_id], ['Created', c.created_at], ['Modified', c.modified_at],
    ['Celtra', `<a href="${esc(c.celtra_url)}" target="_blank" rel="noopener">Open campaign in Celtra</a>`],
  ].filter(([, v]) => v);

  const body = `
  <div class="crumb"><a href="/">Campaigns</a></div>
  <div class="row"><h1>${esc(c.name)}</h1><span class="spacer"></span>
    ${celtra ? `<button class="${c.synced_at ? '' : 'primary'}" data-sync="${esc(id)}">${c.synced_at ? 'Refresh details from Celtra' : 'Sync details from Celtra'}</button>` : ''}</div>
  <p class="sub">${c.synced_at ? `Details updated ${esc(ago(c.synced_at))} · ${esc(day(c.synced_at))}` : 'No details yet. Only the name and dates are known. Sync details to list creatives, files and placements (3 requests).'}</p>
  <div class="panel">
    <dl>${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${k === 'Celtra' ? v : esc(v)}</dd>`).join('')}</dl>
    ${c.synced_at ? `<div class="stats" style="margin-top:14px;padding-top:14px;border-top:1px solid var(--line)">
      <div class="stat"><b>${creatives.length}</b><span>creatives (${creatives.filter((k) => k.is_archived).length} archived)</span></div>
      <div class="stat"><b>${placements.length}</b><span>placements</span></div>
      <div class="stat"><b>${fileStats.u}</b><span>distinct files (${fileStats.n} uses)</span></div>
      <div class="stat"><b>${mb(fileStats.b)}</b><span>files, counting reuse</span></div>
      <div class="stat"><b>${creatives.filter((k) => k.capture_status === 'replay_ok').length}</b><span>creatives synced</span></div>
    </div>
    <div class="row" style="margin-top:12px">${types.map((x) => `<span class="pill acc">${esc(x.t)} · ${x.n}</span>`).join('')}</div>` : ''}
  </div>
  ${creatives.length ? `<div class="panel"><h2>Creatives</h2><div class="grid">${creatives.map((k) => `
    <a class="cr" href="/creatives/${esc(k.id)}">
      <div class="th">${k.capture_status === 'replay_ok' && hasShot(k.id) ? `<img loading="lazy" src="/shots/${esc(k.id)}.png" alt="">` : '<span>Awaiting preview</span>'}</div>
      <div class="bd">
        <div class="nm">${esc(k.name)}</div>
        <div class="mt">${esc([k.format, [k.creative_type, k.secondary_creative_type].filter(Boolean).join(' · ')].filter(Boolean).join(' · '))}</div>
        <div class="mt">${esc([k.kpi && `KPI ${k.kpi}`, k.size, `${k.file_count} files`, mb(k.file_bytes)].filter(Boolean).join(' · '))}</div>
        <div class="row" style="gap:6px">${k.capture_status === 'replay_ok' ? '<span class="pill ok">Synced</span>' : '<span class="pill">Not synced</span><span class="pill warn">Awaiting preview</span>'}${k.is_archived ? '<span class="pill">Archived</span>' : ''}${k.creative_type ? '' : '<span class="pill warn">Untagged</span>'}</div>
      </div>
    </a>`).join('')}</div></div>` : ''}
  ${placements.length ? `<div class="panel"><h2>Placements</h2><div class="tablewrap"><table>
    <thead><tr><th>Placement ID</th><th>Placement</th><th>Creative</th><th>Selection</th><th></th></tr></thead>
    <tbody>${placements.map((pl) => {
      const ids = pl.creative_id ? [pl.creative_id] : parse(pl.creative_ids) || [];
      return `<tr><td><code>${esc(pl.id)}</code></td><td>${esc(pl.name)}</td>
        <td>${ids.map((cid) => (names.has(cid) ? `<a href="/creatives/${esc(cid)}">${esc(names.get(cid))}</a>` : `<span class="note">${esc(cid)}</span>`)).join('<br>') || '<span class="note">None</span>'}</td>
        <td>${esc(pl.selection || '')}</td>
        <td>${pl.is_archived ? '<span class="pill">Archived</span>' : ''}</td></tr>`;
    }).join('')}</tbody></table></div></div>` : ''}`;
  return layout(c.name, body);
}

function creativePage(id) {
  const data = cardData(db, id);
  if (!data.meta) return null;
  const saved = hasCapture(id);
  return { saved, data };
}

// ---------- server ----------
const replays = new Map();
const getReplay = async (id) => {
  if (!replays.has(id)) replays.set(id, loadReplay(id, `//localhost:${port}/c/${id}/r/`));
  return replays.get(id);
};

http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://localhost:${port}`);
    const onPageHost = /^127\.0\.0\.1(:|$)/.test(req.headers.host || '');

    // Offline replays and the shim, served on localhost.
    if (u.pathname === SHIM_PATH) return send(res, 200, shim, 'text/javascript');
    const rm = u.pathname.match(/^\/c\/([0-9a-z]+)\/r\/(.+)$/);
    if (rm) {
      if (!hasCapture(rm[1])) return send(res, 404, 'No capture');
      return (await getReplay(rm[1])).handle(req, res, rm[2], u.search);
    }

    const shm = u.pathname.match(/^\/shots\/([0-9a-z]+)\.png$/);
    if (shm && hasShot(shm[1])) { res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'max-age=300' }); return res.end(readFileSync(shotPath(shm[1]))); }

    // API
    const sm = u.pathname.match(/^\/api\/campaigns\/([0-9a-z]+)\/sync$/);
    if (sm && req.method === 'POST') {
      if (!celtra) return json(res, 503, { error: 'Sync needs Celtra API credentials in .env' });
      return json(res, 202, startSync(sm[1]));
    }
    const jm = u.pathname.match(/^\/api\/sync\/([0-9a-z]+)$/);
    if (jm) return json(res, 200, jobs.get(jm[1]) || { state: 'none' });

    // Pages live on 127.0.0.1.
    if (!onPageHost) { res.writeHead(302, { location: `http://127.0.0.1:${port}${u.pathname}${u.search}` }); return res.end(); }
    if (u.pathname === '/') return send(res, 200, campaignsPage(u));
    const cm = u.pathname.match(/^\/campaigns\/([0-9a-z]+)$/);
    if (cm) { const html = campaignPage(cm[1]); return html ? send(res, 200, html) : send(res, 404, layout('Not found', '<p class="empty">Campaign not found.</p>')); }
    const km = u.pathname.match(/^\/creatives\/([0-9a-z]+)$/);
    if (km) {
      const r = creativePage(km[1]);
      if (!r) return send(res, 404, layout('Not found', '<p class="empty">Creative not found. Sync its campaign first.</p>'));
      const replay = r.saved ? await getReplay(km[1]) : null;
      const html = renderCard({
        id: km[1], ...r.data,
        assets: replay ? replay.assets : [],
        recording: replay ? replay.recording : null,
        previewSrc: replay ? replay.previewUrl : null,
        pending: !replay,
        back: r.data.meta.campaign ? { href: `/campaigns/${r.data.meta.campaign.id}`, label: r.data.meta.campaign.name } : { href: '/', label: 'Campaigns' },
      });
      return send(res, 200, html);
    }
    send(res, 404, layout('Not found', '<p class="empty">Page not found.</p>'));
  } catch (e) {
    console.error(e);
    send(res, 500, `Error: ${esc(e.message)}`);
  }
}).listen(port, () => console.log(`Celtra catalog at http://127.0.0.1:${port}/${celtra ? '' : ' (sync disabled)'}`));
