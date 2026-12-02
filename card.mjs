// Product card for a recorded creative: metadata, raw assets, and the live
// offline replay in a phone frame. Rendered by serve.mjs at /.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const kb = (n) => (n == null ? '' : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

const parseList = (s) => { try { return JSON.parse(s) || []; } catch { return []; } };
function replayText(c) {
  const missing = parseList(c.replay_missing).length;
  const errors = parseList(c.replay_page_errors).length;
  const ok = c.status === 'replay_ok';
  return `<span class="${ok ? 'ok' : 'no'}">${ok ? 'Passed' : 'Failed'}</span> ${esc(c.replayed_at.slice(0, 10))} · ${c.replay_served} requests served, ${missing} missing${errors ? ` · ${errors} page error${errors > 1 ? 's' : ''}` : ''}`;
}

// live: no offline copy yet, so the preview is Celtra's own and thumbnails
// load from Celtra. back: { href, label } for a link back to the campaign.
export function renderCard({ id, meta, capture, assets = [], recording = null, previewSrc, live = false, back = null }) {
  const m = meta || { id, name: `Creative ${id}`, files: [] };
  const ca = m.creativeAttributes || {};
  const camp = m.campaign || {};
  const files = (m.files || []).length ? m.files : assets.map((a) => ({ name: a.name, type: a.type }));
  const celtraFile = (f, small) => f.hash
    ? `https://cache-ssl.celtra.com/api/blobs/${f.hash}/${encodeURIComponent(f.name)}${small ? '?transform=crush&resize=80x80' : ''}`
    : null;

  const facts = [
    ['Campaign', camp.name && camp.url ? `<a href="${esc(camp.url)}" target="_blank" rel="noopener">${esc(camp.name)}</a>` : esc(camp.name)],
    ['Sector', esc(camp.attributes?.Sector)],
    ['Holding company', esc(camp.attributes?.['Holding Company'])],
    ['Format', esc(m.format)],
    ['Creative format', esc(ca['Creative Format'])],
    ['Creative type', esc([ca['Creative Type'], ca['Secondary Creative Type']].filter(Boolean).join(' · '))],
    ['KPI', esc(ca.KPIs)],
    ['Product', esc(m.product)],
    ['Delivery', esc([...(m.sdks || []), ...(m.platforms || [])].join(' · '))],
    ['Device', esc([m.device, m.size].filter(Boolean).join(' · '))],
    ['Created', esc(m.created)],
    ['Modified', esc(m.modified)],
    ['Trafficking', esc(m.traffickingStatus)],
    ['Template', esc(m.templateName)],
    ['Click-through', (m.destinations || []).map((u) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(u)}</a>`).join('<br>')],
    ['Status', m.isArchived ? 'Archived' : ''],
    ['Offline replay', capture?.replayed_at ? replayText(capture) : capture ? 'Recorded, not yet checked offline' : 'Not saved yet'],
  ].filter(([, v]) => v);

  const byName = new Map(assets.map((a) => [a.name, a]));
  const rows = files.map((f) => {
    const a = byName.get(f.name);
    const href = a ? a.url : celtraFile(f, false);
    const thumbSrc = a && /image/.test(a.mime) ? a.url : f.type === 'image' ? celtraFile(f, true) : null;
    const thumb = thumbSrc
      ? `<img loading="lazy" src="${esc(thumbSrc)}" alt="">`
      : `<span class="ph">${esc((f.type || '?').slice(0, 3))}</span>`;
    const dims = f.width ? `${f.width}×${f.height}` : '';
    const dur = f.duration ? `${Number(f.duration).toFixed(1)} s` : '';
    const badge = a ? '<span class="ok">Saved</span>' : live ? '<span class="lv">In Celtra</span>' : '<span class="no">Missing</span>';
    return `<tr>
      <td class="t">${href ? `<a href="${esc(href)}" target="_blank" rel="noopener">${thumb}</a>` : thumb}</td>
      <td class="n">${href ? `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(f.name)}</a>` : esc(f.name)}</td>
      <td>${esc(f.type)}</td><td class="num">${esc(dims)}</td><td class="num">${esc(dur)}</td>
      <td class="num">${kb(f.size)}</td>
      <td class="c">${badge}</td>
    </tr>`;
  }).join('');
  const saved = files.filter((f) => byName.has(f.name)).length;

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(m.name)}</title>
<style>
:root{--bg:#f6f6f4;--card:#fff;--ink:#1b1b1f;--muted:#6b6b73;--line:#e6e5e1;--accent:#1f4fd1;--ok:#1d7a46;--okbg:#e6f4ec;--no:#a33a2a;--nobg:#fbe9e5;--phone:#111}
@media (prefers-color-scheme:dark){:root{--bg:#121214;--card:#1b1b1f;--ink:#ececef;--muted:#9a9aa3;--line:#2c2c31;--accent:#8fb0ff;--ok:#6fd39a;--okbg:#173022;--no:#ff9b8a;--nobg:#3a1d18;--phone:#000}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif}
main{max-width:880px;margin:0 auto;padding:24px 16px 48px}
.top{display:flex;gap:12px;align-items:baseline;flex-wrap:wrap;margin-bottom:4px}
h1{font-size:22px;line-height:1.25;margin:0;font-weight:650;letter-spacing:-.01em}
.id{font:12px ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--muted);background:var(--card);border:1px solid var(--line);padding:2px 6px;border-radius:6px}
.sub{color:var(--muted);margin:2px 0 20px}
.sub a{color:var(--accent)}
.grid{display:flex;flex-direction:column;gap:20px}
.assets{margin-top:0}
.panel{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px}
.panel h2{font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin:0 0 12px;font-weight:600}
dl{display:grid;grid-template-columns:max-content 1fr;gap:6px 16px;margin:0}
dt{color:var(--muted)}dd{margin:0}dd a{color:var(--accent)}
.stats{display:flex;gap:20px;flex-wrap:wrap;margin-top:14px;padding-top:14px;border-top:1px solid var(--line)}
.stat b{display:block;font-size:18px;font-variant-numeric:tabular-nums}.stat span{color:var(--muted);font-size:12px}
.assets{margin-top:20px}
.tablewrap{overflow:auto;max-height:420px;border:1px solid var(--line);border-radius:8px}
.tablewrap thead th{position:sticky;top:0;background:var(--card);z-index:1}
table{width:100%;border-collapse:collapse;font-size:13px}
th{text-align:left;color:var(--muted);font-weight:600;font-size:12px;padding:6px 8px;border-bottom:1px solid var(--line);white-space:nowrap}
td{padding:6px 8px;border-bottom:1px solid var(--line);vertical-align:middle}
td.num,th.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
td.n{word-break:break-all}td.n a{color:inherit;text-decoration:none}td.n a:hover{color:var(--accent);text-decoration:underline}
td.t img,.ph{width:40px;height:40px;object-fit:cover;border-radius:6px;border:1px solid var(--line);display:block;background:var(--bg)}
.ph{display:flex;align-items:center;justify-content:center;font-size:10px;color:var(--muted);text-transform:uppercase}
.ok,.no,.lv{font-size:11px;padding:2px 7px;border-radius:99px;white-space:nowrap}.ok{color:var(--ok);background:var(--okbg)}.no{color:var(--no);background:var(--nobg)}.lv{color:var(--muted);background:var(--bg);border:1px solid var(--line)}
.crumb{color:var(--muted);font-size:13px;margin-bottom:6px}.crumb a{color:var(--accent);text-decoration:none}
.livebar{background:#fbf0d9;color:#8a5a00;border-radius:8px;padding:8px 10px;font-size:12px;max-width:375px;margin:0 auto 10px}
@media (prefers-color-scheme:dark){.livebar{background:#3a2e14;color:#f0c46a}}
.phonewrap .phone{margin-top:4px}
.phone{width:375px;max-width:100%;margin:0 auto;background:var(--phone);border-radius:46px;padding:14px;box-shadow:0 10px 30px rgba(0,0,0,.18)}
.screen{position:relative;border-radius:34px;overflow:hidden;background:#fff;aspect-ratio:375/760}
.screen iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
.bar{display:flex;justify-content:space-between;align-items:center;margin:10px 4px 0;color:var(--muted);font-size:12px}
button{font:inherit;font-size:12px;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:8px;padding:5px 10px;cursor:pointer}
button:hover{border-color:var(--accent)}
</style></head>
<body><main>
  ${back ? `<div class="crumb"><a href="/">Campaigns</a> / <a href="${esc(back.href)}">${esc(back.label)}</a></div>` : ''}
  <div class="top"><h1>${esc(m.name)}</h1><span class="id">${esc(m.id || id)}</span></div>
  <p class="sub">${live ? 'Not saved offline yet. The preview and thumbnails below load live from Celtra.' : 'Offline copy, served from a recording. Nothing loads from Celtra.'}${m.previewUrl ? ` Original: <a href="${esc(m.previewUrl)}" target="_blank" rel="noopener">Celtra preview</a>.` : ''}</p>
  <div class="grid">
      <section class="panel">
        <h2>Creative</h2>
        ${facts.length ? `<dl>${facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>` : '<p class="sub">No metadata saved for this creative yet.</p>'}
        <div class="stats">
          <div class="stat"><b>${saved} / ${files.length}</b><span>assets saved</span></div>
          <div class="stat"><b>${kb(files.reduce((s, f) => s + (f.size || 0), 0))}</b><span>asset size</span></div>
          ${recording ? `<div class="stat"><b>${recording.requests}</b><span>requests recorded</span></div>
          <div class="stat"><b>${kb(recording.bytes)}</b><span>recording size</span></div>
          <div class="stat"><b>${esc(recording.recorded)}</b><span>recorded</span></div>` : ''}
        </div>
      </section>
      <section class="panel assets">
        <h2>Assets</h2>
        <div class="tablewrap"><table>
          <thead><tr><th></th><th>File</th><th>Type</th><th class="num">Size (px)</th><th class="num">Length</th><th class="num">File size</th><th>Copy</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="7">No assets listed.</td></tr>'}</tbody>
        </table></div>
      </section>
    <section class="panel phonewrap">
      <h2>Preview</h2>
      ${live ? '<div class="livebar">Live from Celtra. Clicks here are real and may be tracked by Celtra.</div>' : ''}
      <div class="phone"><div class="screen"><iframe id="pv" src="${esc(previewSrc)}" title="Creative preview" allow="autoplay"></iframe></div></div>
      <div class="bar" style="max-width:375px;margin:10px auto 0"><span>Scroll inside the phone to reveal the ad</span><button onclick="document.getElementById('pv').src=document.getElementById('pv').src">Reload</button></div>
    </section>
  </div>
</main></body></html>`;
}
