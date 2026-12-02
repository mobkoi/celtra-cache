// Pages of the catalog app, built on Tabler (served locally from node_modules,
// so the app works offline). Nothing here loads anything from Celtra.
import { existsSync, statSync } from 'node:fs';
import { cardData } from './card-data.mjs';
import { labelKey } from './clickpoints.mjs';
import { extractMechanics, EVENT_CAUSE, eventRank } from './mechanics.mjs';
import { loadScripts } from './scripts.mjs';

// ---------- helpers ----------
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
const mb = (n) => (n == null ? '' : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
const day = (s) => (s ? String(s).slice(0, 10) : '');
const num = (n) => (n == null ? '' : Number(n).toLocaleString('en-GB'));
const ago = (iso) => {
  if (!iso) return '';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  return s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 129600 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`;
};
const qs = (o) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== '' && v != null) p.set(k, v); const s = p.toString(); return s ? `?${s}` : ''; };
const shotPath = (id) => new URL(`./captures/${id}/record/02-ad-in-view.png`, import.meta.url).pathname;
export const hasShot = (id) => existsSync(shotPath(id));
export const shotFile = shotPath;
const FOLDER_TYPES = { Campaign: 'Campaigns', Template: 'Templates', DemoFolder: 'Demo folders' };

const thumb = (k, cls = '') => (k.preview_ok && hasShot(k.id)
  ? `<img class="${cls}" loading="lazy" src="/shots/${esc(k.id)}.png" alt="">`
  : `<div class="awaiting"><i class="ti ti-hourglass"></i><span>Awaiting preview</span></div>`);
const previewBadge = (ok) => (ok
  ? '<span class="badge bg-green-lt"><i class="ti ti-circle-check me-1"></i>Synced</span>'
  : '<span class="badge bg-secondary-lt">Not synced</span> <span class="badge bg-yellow-lt">Awaiting preview</span>');

// The brand stylesheet is cached for a day; its change time in the URL makes edits show at once.
const BRAND_V = Math.round(statSync(new URL('./brand/mobkoi.css', import.meta.url)).mtimeMs);

// ---------- layout ----------
export function layout({ title, active = '', q = '', body, extraHead = '', fit = false }) {
  const nav = (href, key, icon, label) => `<li class="nav-item${active === key ? ' active' : ''}"><a class="nav-link" href="${href}"><span class="nav-link-icon"><i class="ti ti-${icon}"></i></span><span class="nav-link-title">${label}</span></a></li>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<script>(() => { let t = null; try { t = localStorage.getItem('theme'); } catch {} document.documentElement.setAttribute('data-bs-theme', t || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')); })();</script>
<link rel="stylesheet" href="/vendor/tabler/css/tabler.min.css">
<link rel="stylesheet" href="/vendor/icons/tabler-icons.min.css">
<link rel="stylesheet" href="/vendor/inter/index.css">
<link rel="stylesheet" href="/vendor/brand/mobkoi.css?v=${BRAND_V}">
<style>
.awaiting{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;color:var(--tblr-secondary);background:var(--tblr-bg-surface-secondary);width:100%;height:100%;font-size:.75rem}
.awaiting .ti{font-size:1.4rem;opacity:.7}
.thumb{object-fit:cover;object-position:50% 72%;width:100%;height:100%;display:block}
.thumb-row{width:44px;height:56px;border-radius:6px;overflow:hidden;flex:none;border:1px solid var(--tblr-border-color)}
.thumb-row img{width:100%;height:100%;object-fit:cover;object-position:50% 72%}
.thumb-row .awaiting span{display:none}
.facet a{display:flex;justify-content:space-between;gap:8px;padding:4px 8px;border-radius:6px;color:inherit;text-decoration:none;font-size:.875rem}
.facet a:hover{background:var(--tblr-bg-surface-secondary)}
.facet a.on{background:var(--tblr-primary-lt);color:var(--tblr-primary);font-weight:600}
.facet .cnt{color:var(--tblr-secondary);font-variant-numeric:tabular-nums}
.facet-scroll{max-height:260px;overflow:auto}
.phone{width:340px;max-width:100%;margin:0 auto;background:#111;border-radius:44px;padding:13px;box-shadow:0 10px 30px rgba(0,0,0,.18)}
.screen{position:relative;border-radius:32px;overflow:hidden;background:#fff;aspect-ratio:375/760}
.screen iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
.screen .awaiting{position:absolute;inset:0;font-size:.875rem;padding:24px;text-align:center}
.screen .awaiting b{color:var(--tblr-body-color);font-size:1rem}
.sticky-preview{position:sticky;top:1rem}
.table-assets{max-height:520px;overflow:auto}
.table-assets thead th{position:sticky;top:0;background:var(--tblr-bg-surface);z-index:1}
.asset-thumb{width:36px;min-width:36px;height:36px;object-fit:cover;border-radius:4px;border:1px solid var(--tblr-border-color)}
.asset-ph{width:36px;min-width:36px;height:36px;border-radius:4px;border:1px solid var(--tblr-border-color);display:flex;align-items:center;justify-content:center;color:var(--tblr-secondary)}
.card-link-cover{color:inherit;text-decoration:none}
.card-link-cover:hover{color:inherit}
.card-creative:hover{border-color:var(--tblr-primary)}
.mono{font-family:var(--tblr-font-monospace);font-size:.8rem}
.text-truncate-2{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
#results.loading{opacity:.55;transition:opacity .1s}
.cp-key{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:4px;vertical-align:-1px;border:2px solid}
.cp-key.ct{border-color:#FF8686;background:rgba(255,134,134,.35)}.cp-key.ia{border-color:#A7A9FF;background:rgba(167,169,255,.35);border-style:dashed}
#cp-toggle[aria-pressed=true]{background:var(--tblr-primary);color:var(--tblr-primary-fg);border-color:var(--tblr-primary)}
tr[data-cp]{cursor:pointer}.cp-run{opacity:.35;font-size:.8em}tr[data-cp]:hover .cp-run{opacity:1}tr[data-cp].cp-on td{background:var(--tblr-bg-surface-secondary)}
</style>${extraHead}
</head><body${fit ? ' class="mk-fit"' : ''}>
<div class="page">
  <header class="navbar navbar-expand-md d-print-none">
    <div class="container-xl">
      <a href="/" class="navbar-brand mk-brand pe-4" aria-label="Mobkoi Celtra archive"><img class="mk-logo-light" src="/vendor/brand/mobkoi-wordmark.svg" alt="Mobkoi"><img class="mk-logo-dark" src="/vendor/brand/mobkoi-wordmark-white.svg" alt=""><span class="mk-app">Celtra archive</span></a>
      <ul class="navbar-nav">${nav('/', 'campaigns', 'building-store', 'Campaigns')}${nav('/creatives', 'creatives', 'layout-grid', 'Creatives')}${nav('/discovery', 'discovery', 'refresh', 'Discovery')}</ul>
      <button type="button" class="btn btn-sm mk-theme ms-auto order-md-last ms-md-2" id="theme-toggle" title="Switch light or dark" aria-label="Switch light or dark theme"><i class="ti ti-sun mk-if-dark"></i><i class="ti ti-moon mk-if-light"></i></button>
      <form class="ms-md-auto d-none d-md-flex" action="/creatives" method="get" role="search" style="min-width:320px">
        <div class="input-icon w-100"><span class="input-icon-addon"><i class="ti ti-search"></i></span>
          <input type="search" name="q" value="${esc(active === 'creatives' ? q : '')}" class="form-control" placeholder="Search all creatives…" aria-label="Search all creatives"></div>
      </form>
    </div>
  </header>
  <div class="page-wrapper">${body}
    <footer class="footer footer-transparent d-print-none"><div class="container-xl text-secondary small">Offline archive of Celtra work. Previews play from saved recordings; nothing is loaded from Celtra.</div></footer>
  </div>
</div>
<script src="/vendor/tabler/js/tabler.min.js"></script>
${SCRIPTS}
</body></html>`;
}

// Live search (debounced, swaps #results) and the Sync details buttons.
const SCRIPTS = `<script>
// Creative page tabs: open the one named in the address (#tab-assets), and keep it there when switching.
(() => {
  const open = (hash) => { const a = document.querySelector('.mk-tabs-card a[href="' + hash + '"]'); if (a) a.click(); };
  if (location.hash.startsWith('#tab-')) open(location.hash);
  document.querySelectorAll('.mk-tabs-card a[data-bs-toggle="tab"]').forEach((a) => a.addEventListener('shown.bs.tab', () => history.replaceState(null, '', a.getAttribute('href'))));
})();
// Light or dark theme: remembered in this browser, otherwise follows the system.
document.getElementById('theme-toggle')?.addEventListener('click', () => {
  const next = document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-bs-theme', next);
  try { localStorage.setItem('theme', next); } catch {}
});
// The preview renders the ad at a real phone width (375 px) and scales it to fit the phone frame.
(() => {
  const scr = document.querySelector('.screen'), pv = document.getElementById('pv');
  if (!scr || !pv || !window.ResizeObserver) return;
  const fit = () => { const w = scr.clientWidth; if (!w) return; scr.style.setProperty('--mk-pv-scale', String(w / 375)); scr.classList.add('mk-scaled'); };
  new ResizeObserver(fit).observe(scr);
  fit();
  // On a desktop window the phone takes the height it has; size the preview column to match.
  const wrap = document.querySelector('.mk-phone-wrap'), work = document.querySelector('.mk-work'), card = document.querySelector('.mk-pv-card');
  if (wrap && work && card) {
    const size = () => {
      if (!document.body.classList.contains('mk-fit') || getComputedStyle(work).display !== 'grid') { work.style.removeProperty('--mk-pv-w'); return; }
      const body = card.querySelector('.card-body'), cs = getComputedStyle(body);
      const w = Math.round(wrap.clientHeight * 401 / 786 + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + 2);
      work.style.setProperty('--mk-pv-w', Math.max(w, 260) + 'px');
    };
    new ResizeObserver(size).observe(wrap);
    addEventListener('resize', size);
    size();
  }
})();
// Live log under the preview: what the viewer did, what the ad did, what it would report or open.
(() => {
  const list = document.getElementById('rp-log-list'), pv = document.getElementById('pv');
  if (!list || !pv) return;
  const empty = document.getElementById('rp-log-empty'), trackers = document.getElementById('rp-log-trackers');
  const ICON = { run: 'player-play', action: 'hand-finger', event: 'bolt', link: 'external-link', tracker: 'antenna-bars-5', note: 'alert-circle', load: 'refresh' };
  const time = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  window.mkLog = (kind, title, sub) => {
    const li = document.createElement('li');
    li.className = 'mk-log-' + kind;
    li.innerHTML = '<span class="mk-log-icon"><i class="ti ti-' + (ICON[kind] || 'point') + '"></i></span><div><div class="mk-log-title"></div><div class="mk-log-sub"></div></div><time></time>';
    li.querySelector('.mk-log-title').textContent = title;
    li.querySelector('.mk-log-sub').textContent = sub || '';
    li.querySelector('time').textContent = time();
    li.hidden = kind === 'tracker' && !trackers.checked;
    list.prepend(li);
    while (list.children.length > 80) list.lastChild.remove();
    empty.hidden = true;
  };
  addEventListener('message', (e) => {
    if (e.source === pv.contentWindow && e.data && e.data.type === 'rp-log') window.mkLog(e.data.kind, e.data.title, e.data.sub);
  });
  trackers.addEventListener('change', () => list.querySelectorAll('.mk-log-tracker').forEach((li) => { li.hidden = !trackers.checked; }));
  document.getElementById('rp-log-clear').addEventListener('click', () => { list.textContent = ''; empty.hidden = false; });
  // Reset: restart the ad from the saved recording, then scroll it into view once it is ready.
  let resetting = false;
  document.getElementById('pv-reset')?.addEventListener('click', () => {
    resetting = true;
    window.mkLog('load', 'Reset', 'The ad starts again from the beginning.');
    pv.src = pv.src;
  });
  pv.addEventListener('load', () => {
    if (!resetting) return window.mkLog('load', 'Preview loaded', 'The ad starts from the beginning.');
    resetting = false;
    // After the page has loaded (it may jump back to the top as it does), scroll the ad into view.
    setTimeout(() => pv.contentWindow.postMessage({ type: 'rp-show-ad' }, '*'), 500);
  });
})();
// Click point overlay on the creative preview (drawn by the replay shim).
(() => {
  const data = document.getElementById('cp-data'), btn = document.getElementById('cp-toggle'), pv = document.getElementById('pv');
  if (!data || !btn || !pv) return;
  const points = JSON.parse(data.textContent);
  let on = false;
  const send = (msg) => { try { pv.contentWindow.postMessage(msg, '*'); } catch {} };
  const sync = () => send({ type: 'rp-hotspots', on, points });
  btn.addEventListener('click', () => {
    on = !on;
    btn.setAttribute('aria-pressed', String(on));
    document.getElementById('cp-legend').hidden = !on;
    sync();
  });
  pv.addEventListener('load', () => setTimeout(sync, 300));
  addEventListener('message', (e) => {
    if (e.source === pv.contentWindow && e.data && e.data.type === 'rp-ready') sync();
    if (e.source === pv.contentWindow && e.data && e.data.type === 'rp-hotspots-count') document.getElementById('cp-count').textContent = e.data.count;
  });
  // Hovering a row outlines that one point on the preview; the full overlay stays off until the button is pressed.
  document.querySelectorAll('[data-cp]').forEach((tr) => {
    tr.addEventListener('mouseenter', () => { tr.classList.add('cp-on'); send({ type: 'rp-hotspots-focus', id: tr.dataset.cp }); });
    tr.addEventListener('mouseleave', () => { tr.classList.remove('cp-on'); send({ type: 'rp-hotspots-focus', id: null }); });
    // Clicking a row runs that click point in the preview.
    tr.addEventListener('click', (e) => {
      if (e.target.closest('a')) return;
      const sub = tr.querySelector('.small');
      const label = tr.querySelector('.fw-medium').textContent.trim() + (tr.closest('#interactions') && sub ? ' (' + sub.textContent.split(' · ')[0].trim() + ')' : '');
      status.className = 'small text-center mt-2 text-secondary';
      status.textContent = 'Running ' + label + '…';
      pending = label;
      window.mkLog?.('run', 'You ran ' + label, tr.querySelector('.mk-item-does')?.textContent.trim().replace(/\\s+/g, ' ') || '');
      send({ type: 'rp-hotspots-run', id: tr.dataset.cp, trigger: tr.dataset.trigger, gallery: tr.dataset.gallery || null, index: tr.dataset.index ?? null, content: tr.dataset.content || null });
      if (innerWidth < 768) pv.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  });
  const status = document.getElementById('cp-status');
  let pending = '';
  addEventListener('message', (e) => {
    if (e.source !== pv.contentWindow || !e.data || e.data.type !== 'rp-run-result') return;
    status.className = 'small text-center mt-2 ' + (e.data.ok ? 'text-secondary' : 'text-danger');
    status.title = e.data.note || '';
    status.textContent = e.data.ok ? 'Ran ' + pending + ' in the preview.' + (e.data.note ? ' ' + e.data.note : '') : e.data.note;
    if (!e.data.ok || e.data.note) window.mkLog?.('note', e.data.ok ? 'Ran, but…' : 'Did not run', e.data.note || '');
  });
  // Rows whose point is not on screen in the preview right now look dimmed.
  // Gallery and section swipe rows move the ad themselves, so they always run.
  addEventListener('message', (e) => {
    if (e.source !== pv.contentWindow || !e.data || e.data.type !== 'rp-visible') return;
    const vis = new Set(e.data.ids);
    document.querySelectorAll('[data-cp]').forEach((tr) => {
      const always = tr.dataset.gallery || /^swipe-/.test(tr.dataset.trigger || '');
      const off = !always && !vis.has(String(tr.dataset.cp));
      tr.classList.toggle('mk-off', off);
      tr.title = off ? 'Not on screen in the preview right now. Scroll the ad into view, or open the section or screen it sits in.' : 'Click to run it in the preview';
    });
  });
})();
(() => {
  const form = document.querySelector('form[data-live]');
  if (form) {
    let t, ctrl;
    const go = async () => {
      const url = location.pathname + '?' + new URLSearchParams(new FormData(form)).toString();
      ctrl?.abort(); ctrl = new AbortController();
      const box = document.getElementById('results'); box.classList.add('loading');
      try {
        const html = await (await fetch(url + (url.includes('?') ? '&' : '?') + 'partial=1', { signal: ctrl.signal })).text();
        const tpl = document.createElement('template'); tpl.innerHTML = html;
        for (const id of ['results', 'facets']) { const fresh = tpl.content.getElementById(id); const cur = document.getElementById(id); if (fresh && cur) cur.replaceWith(fresh); }
        history.replaceState(null, '', url);
      } catch {}
    };
    form.addEventListener('input', (e) => { if (e.target.type === 'search') { clearTimeout(t); t = setTimeout(go, 250); } });
    form.addEventListener('change', (e) => { if (e.target.type !== 'search') go(); });
    form.addEventListener('submit', (e) => { e.preventDefault(); go(); });
  }
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-sync]'); if (!b) return;
    e.preventDefault();
    const id = b.dataset.sync;
    b.disabled = true; b.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Queued';
    const r = await fetch('/api/campaigns/' + id + '/sync', { method: 'POST' });
    if (!r.ok) { b.textContent = 'Sync unavailable'; return; }
    const steps = { campaign: 'Campaign', creatives: 'Creatives', placements: 'Placements' };
    for (;;) {
      await new Promise((r) => setTimeout(r, 800));
      const j = await (await fetch('/api/sync/' + id)).json();
      if (j.state === 'running') b.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>' + (steps[j.step] || 'Syncing');
      if (j.state === 'done') { b.textContent = 'Done'; setTimeout(() => location.reload(), 400); return; }
      if (j.state === 'error') { b.textContent = 'Failed'; b.title = j.error; b.disabled = false; return; }
    }
  });
})();
</script>`;

const pageHeader = ({ pretitle, title, actions = '', sub = '' }) => `
<div class="page-header d-print-none"><div class="container-xl"><div class="row g-2 align-items-center">
  <div class="col">${pretitle ? `<div class="page-pretitle">${pretitle}</div>` : ''}<h2 class="page-title">${title}</h2>${sub ? `<div class="text-secondary mt-1">${sub}</div>` : ''}</div>
  ${actions ? `<div class="col-auto ms-auto d-print-none">${actions}</div>` : ''}
</div></div></div>`;

// A facet: links that set one filter, with a count each. Clicking the active one clears it.
function facet(title, key, items, cur, base, { scroll = false } = {}) {
  if (!items.length) return '';
  return `<div class="mb-3"><div class="subheader mb-2">${title}</div><div class="facet${scroll ? ' facet-scroll' : ''}">
    ${items.map((i) => `<a class="${String(i.v) === String(cur) ? 'on' : ''}" href="${esc(qs({ ...base, [key]: String(i.v) === String(cur) ? '' : i.v, page: '' }))}"><span class="text-truncate">${esc(i.label ?? (i.v === '(none)' ? 'Not set' : i.v))}</span><span class="cnt">${num(i.n)}</span></a>`).join('')}
  </div></div>`;
}

const pager = (page, per, total, base) => {
  const pages = Math.max(1, Math.ceil(total / per));
  if (pages <= 1) return '';
  const link = (p, label, dis) => `<li class="page-item${dis ? ' disabled' : ''}${p === page && !label ? ' active' : ''}"><a class="page-link" href="${esc(qs({ ...base, page: p }))}">${label || p}</a></li>`;
  const nums = [...new Set([1, page - 1, page, page + 1, pages])].filter((p) => p >= 1 && p <= pages).sort((a, b) => a - b);
  return `<ul class="pagination m-0 ms-auto">${link(page - 1, '<i class="ti ti-chevron-left"></i>', page <= 1)}${nums.map((p) => link(p)).join('')}${link(page + 1, '<i class="ti ti-chevron-right"></i>', page >= pages)}</ul>`;
};

// ---------- campaigns ----------
const CAMPAIGN_SORTS = { modified: 'c.modified_at DESC', created: 'c.created_at DESC', name: 'c.name COLLATE NOCASE ASC', previews: 'synced_n DESC, c.modified_at DESC' };

export function campaignsView(db, u, { canSync, lastRun }) {
  const f = {
    q: (u.searchParams.get('q') || '').trim(), sector: u.searchParams.get('sector') || '', year: u.searchParams.get('year') || '',
    type: u.searchParams.get('type') || 'Campaign', details: u.searchParams.get('details') || '', previews: u.searchParams.get('previews') || '',
    archived: u.searchParams.get('archived') || '', sort: CAMPAIGN_SORTS[u.searchParams.get('sort')] ? u.searchParams.get('sort') : 'modified',
  };
  const page = Math.max(1, Number(u.searchParams.get('page') || 1));
  const per = 25;

  const SYNCED_N = `(SELECT COUNT(*) FROM creatives k JOIN (SELECT creative_id, MAX(id) mid FROM captures GROUP BY creative_id) l ON l.creative_id = k.id JOIN captures x ON x.id = l.mid AND x.status = 'replay_ok' WHERE k.campaign_id = c.id)`;
  const conds = (skip) => {
    const w = [], p = {};
    if (f.q && skip !== 'q') { w.push('c.name LIKE @q'); p.q = `%${f.q}%`; }
    if (f.sector && skip !== 'sector') { w.push(f.sector === '(none)' ? 'c.sector IS NULL' : 'c.sector = @sector'); if (f.sector !== '(none)') p.sector = f.sector; }
    if (f.year && skip !== 'year') { w.push("substr(c.created_at, 1, 4) = @year"); p.year = f.year; }
    if (f.type !== 'all' && skip !== 'type') { w.push('c.folder_clazz = @type'); p.type = f.type; }
    if (f.details && skip !== 'details') w.push(f.details === 'yes' ? 'c.synced_at IS NOT NULL' : 'c.synced_at IS NULL');
    if (f.previews && skip !== 'previews') w.push(f.previews === 'yes' ? `${SYNCED_N} > 0` : `${SYNCED_N} = 0`);
    if (skip !== 'archived') w.push(f.archived === 'yes' ? 'c.is_archived = 1' : f.archived === 'all' ? '1=1' : 'c.is_archived = 0');
    return { where: w.length ? `WHERE ${w.join(' AND ')}` : '', p };
  };
  const count = (sql, skip) => { const { where, p } = conds(skip); return db.prepare(sql.replace('{W}', where)).all(p); };

  const { where, p } = conds();
  const total = db.prepare(`SELECT COUNT(*) n FROM campaigns c ${where}`).get(p).n;
  const rows = db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM creatives k WHERE k.campaign_id = c.id) creatives_n, ${SYNCED_N} synced_n,
      (SELECT COUNT(*) FROM placements pl WHERE pl.campaign_id = c.id) placements_n
    FROM campaigns c ${where} ORDER BY ${CAMPAIGN_SORTS[f.sort]} LIMIT ${per} OFFSET ${(page - 1) * per}`).all(p);

  const base = { ...f, type: f.type === 'Campaign' ? '' : f.type, sort: f.sort === 'modified' ? '' : f.sort };
  const sectors = count(`SELECT COALESCE(sector, '(none)') v, COUNT(*) n FROM campaigns c {W} GROUP BY 1 ORDER BY n DESC`, 'sector');
  const years = count(`SELECT substr(created_at, 1, 4) v, COUNT(*) n FROM campaigns c {W} GROUP BY 1 HAVING v IS NOT NULL ORDER BY v DESC`, 'year');
  const typeRows = count(`SELECT folder_clazz v, COUNT(*) n FROM campaigns c {W} GROUP BY 1 ORDER BY n DESC`, 'type');
  const types = [...typeRows.map((x) => ({ ...x, label: FOLDER_TYPES[x.v] || x.v })), { v: 'all', n: typeRows.reduce((a, x) => a + x.n, 0), label: 'All folders' }];
  const details = count(`SELECT CASE WHEN synced_at IS NULL THEN 'no' ELSE 'yes' END v, COUNT(*) n FROM campaigns c {W} GROUP BY 1`, 'details').map((x) => ({ ...x, label: x.v === 'yes' ? 'Details synced' : 'No details yet' }));
  const previews = count(`SELECT CASE WHEN ${SYNCED_N} > 0 THEN 'yes' ELSE 'no' END v, COUNT(*) n FROM campaigns c {W} GROUP BY 1`, 'previews').map((x) => ({ ...x, label: x.v === 'yes' ? 'Has synced creatives' : 'No synced creatives' }));
  const archived = count(`SELECT CASE WHEN is_archived = 1 THEN 'yes' ELSE 'no' END v, COUNT(*) n FROM campaigns c {W} GROUP BY 1`, 'archived').map((x) => ({ v: x.v === 'yes' ? 'yes' : '', n: x.n, label: x.v === 'yes' ? 'Archived' : 'Live' }));

  const results = `<div id="results">
    <div class="card">
      <div class="card-header"><div><h3 class="card-title">${num(total)} ${total === 1 ? 'campaign' : 'campaigns'}</h3>
        <div class="card-subtitle">${f.q ? `matching “${esc(f.q)}”` : 'Most recently modified first'}</div></div>
        ${pager(page, per, total, base)}</div>
      <div class="table-responsive"><table class="table table-vcenter card-table">
        <thead><tr><th>Campaign</th><th class="d-none d-xl-table-cell">Sector</th><th class="d-none d-lg-table-cell">Modified</th><th class="text-end">Creatives</th><th>Previews</th><th>Details</th><th class="w-1"></th></tr></thead>
        <tbody>${rows.map((c) => {
          const pct = c.creatives_n ? Math.round((100 * c.synced_n) / c.creatives_n) : 0;
          return `<tr>
          <td><a href="/campaigns/${esc(c.id)}" class="fw-medium">${esc(c.name)}</a>
            <div class="small text-secondary"><span class="mono">${esc(c.id)}</span>${c.folder_clazz && c.folder_clazz !== 'Campaign' ? ` · ${esc(FOLDER_TYPES[c.folder_clazz] || c.folder_clazz)}` : ''}${c.is_archived ? ' · Archived' : ''}<span class="d-lg-none"> · ${day(c.modified_at)}</span></div>
            ${c.sector ? `<span class="badge bg-azure-lt mt-1 d-xl-none">${esc(c.sector)}</span>` : ''}</td>
          <td class="d-none d-xl-table-cell">${c.sector ? `<span class="badge bg-azure-lt">${esc(c.sector)}</span>` : '<span class="text-secondary">—</span>'}</td>
          <td class="text-secondary text-nowrap d-none d-lg-table-cell">${day(c.modified_at)}</td>
          <td class="text-end">${c.synced_at || c.creatives_n ? num(c.creatives_n) : '<span class="text-secondary">—</span>'}</td>
          <td style="min-width:140px">${c.creatives_n ? `<div class="d-flex align-items-center gap-2"><div class="progress progress-sm flex-fill"><div class="progress-bar bg-green" style="width:${pct}%"></div></div><span class="small text-secondary text-nowrap">${c.synced_n}/${c.creatives_n}</span></div>` : '<span class="text-secondary small">—</span>'}</td>
          <td>${c.synced_at ? `<span class="badge bg-green-lt" title="${esc(c.synced_at)}">${esc(ago(c.synced_at))}</span>` : '<span class="badge bg-secondary-lt">Not yet</span>'}</td>
          <td>${canSync ? `<button class="btn btn-sm" data-sync="${esc(c.id)}"><i class="ti ti-refresh me-1"></i>${c.synced_at ? 'Refresh' : 'Sync details'}</button>` : ''}</td>
        </tr>`;
        }).join('') || `<tr><td colspan="7"><div class="empty"><div class="empty-icon"><i class="ti ti-search"></i></div><p class="empty-title">No campaigns match</p><p class="empty-subtitle text-secondary">Try fewer filters or a shorter name.</p></div></td></tr>`}</tbody>
      </table></div>
      <div class="card-footer d-flex align-items-center"><span class="text-secondary small">Page ${page} of ${Math.max(1, Math.ceil(total / per))}</span>${pager(page, per, total, base)}</div>
    </div></div>`;
  const facets = `<div id="facets">
          ${facet('Sector', 'sector', sectors, f.sector, base, { scroll: true })}
          ${facet('Year created', 'year', years, f.year, base, { scroll: true })}
          ${facet('Folder type', 'type', types, f.type, base)}
          ${facet('Details', 'details', details, f.details, base)}
          ${facet('Previews', 'previews', previews, f.previews, base)}
          ${facet('Status', 'archived', archived, f.archived, base)}
          ${Object.values({ ...base, sort: '' }).some(Boolean) ? '<a href="/" class="btn btn-link px-0">Clear filters</a>' : ''}
        </div>`;
  if (u.searchParams.get('partial')) return results + facets;

  const stats = db.prepare(`SELECT (SELECT COUNT(*) FROM campaigns WHERE folder_clazz='Campaign') campaigns,
      (SELECT COUNT(*) FROM campaigns WHERE synced_at IS NOT NULL) details, (SELECT COUNT(*) FROM creatives) creatives,
      (SELECT COUNT(DISTINCT creative_id) FROM captures WHERE status='replay_ok') previews, (SELECT COUNT(*) FROM placements) placements`).get();
  const stat = (n, label, icon, color) => `<div class="col-6 col-md"><div class="card card-sm"><div class="card-body"><div class="row align-items-center">
    <div class="col-auto"><span class="avatar mk-stat-icon"><i class="ti ti-${icon}"></i></span></div>
    <div class="col"><div class="mk-stat">${num(n)}</div><div class="text-secondary small">${label}</div></div></div></div></div></div>`;

  const body = `${pageHeader({ pretitle: 'Archive', title: 'Campaigns', sub: lastRun ? `Daily discovery last ran ${esc(ago(lastRun.started_at))}: ${lastRun.summary}. <a href="/discovery">Details</a>` : 'Daily discovery has not run yet.' })}
  <div class="page-body"><div class="container-xl">
    <div class="row row-deck row-cards mb-3">
      ${stat(stats.campaigns, 'campaigns in Celtra', 'building-store', 'primary')}${stat(stats.details, 'with details', 'list-details', 'azure')}
      ${stat(stats.creatives, 'creatives listed', 'layout-grid', 'indigo')}${stat(stats.previews, 'creatives synced', 'circle-check', 'green')}${stat(stats.placements, 'placements', 'map-pin', 'orange')}
    </div>
    <div class="row g-4">
      <div class="col-md-4 col-lg-3">
        <form data-live method="get" action="/" class="sticky-top" style="top:1rem">
          <div class="mb-3"><div class="input-icon"><span class="input-icon-addon"><i class="ti ti-search"></i></span>
            <input type="search" name="q" value="${esc(f.q)}" class="form-control" placeholder="Campaign name" aria-label="Campaign name" autofocus></div></div>
          <div class="mb-3"><div class="subheader mb-2">Sort</div><select name="sort" class="form-select">
            ${[['modified', 'Recently modified'], ['created', 'Recently created'], ['name', 'Name A–Z'], ['previews', 'Most synced creatives']].map(([v, l]) => `<option value="${v}"${f.sort === v ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
          ${['sector', 'year', 'details', 'previews', 'archived'].map((k) => f[k] ? `<input type="hidden" name="${k}" value="${esc(f[k])}">` : '').join('')}
          <input type="hidden" name="type" value="${esc(base.type || '')}">
          ${facets}
        </form>
      </div>
      <div class="col-md-8 col-lg-9">${results}</div>
    </div>
  </div></div>`;
  return layout({ title: f.q ? `${f.q} · Campaigns` : 'Campaigns · Celtra archive', active: 'campaigns', body });
}

// ---------- creatives search ----------
export function creativesView(db, u) {
  const f = {
    q: (u.searchParams.get('q') || '').trim(), type: u.searchParams.get('type') || '', format: u.searchParams.get('format') || '',
    kpi: u.searchParams.get('kpi') || '', sector: u.searchParams.get('sector') || '', state: u.searchParams.get('state') || '',
    archived: u.searchParams.get('archived') || '', vertical: u.searchParams.get('vertical') || '', vtype: u.searchParams.get('vtype') || '', feature: u.searchParams.get('feature') || '',
    occasion: u.searchParams.get('occasion') || '', tier: u.searchParams.get('tier') || '', audience: u.searchParams.get('audience') || '',
    sensitive: u.searchParams.get('sensitive') || '', video: u.searchParams.get('video') || '', hasvideo: u.searchParams.get('hasvideo') || '',
  };
  // From Celtra's file list, so it works for every creative, tagged or not.
  // Leftover videos no element uses (is_used = 0) don't count.
  const HAS_VIDEO = `EXISTS (SELECT 1 FROM files fv WHERE fv.creative_id = k.id AND fv.type = 'video' AND COALESCE(fv.is_used, 1) = 1)`;
  const page = Math.max(1, Number(u.searchParams.get('page') || 1));
  const per = 24;
  const OK = `EXISTS (SELECT 1 FROM captures x WHERE x.creative_id = k.id AND x.id = (SELECT MAX(id) FROM captures WHERE creative_id = k.id) AND x.status = 'replay_ok')`;
  const conds = (skip) => {
    const w = [], p = {};
    // Every word must match the creative or campaign name or the AI tags (brand, categories, copy, keywords).
    if (f.q && skip !== 'q') f.q.toLowerCase().split(/\s+/).filter(Boolean).forEach((word, i) => {
      w.push(`(lower(k.name) LIKE @q${i} OR lower(c.name) LIKE @q${i} OR t.search_text LIKE @q${i})`); p[`q${i}`] = `%${word}%`;
    });
    for (const [key, list] of [['feature', 't.features'], ['occasion', 't.occasions'], ['sensitive', 't.sensitive']]) {
      if (f[key] && skip !== key) { w.push(`EXISTS (SELECT 1 FROM json_each(COALESCE(${list}, '[]')) WHERE value = @${key})`); p[key] = f[key]; }
    }
    for (const [key, col] of [['type', 'k.creative_type'], ['format', 'k.format'], ['kpi', 'k.kpi'], ['sector', 'c.sector'],
      ['vertical', VGROUP], ['vtype', VTYPE], ['tier', 't.market_tier'], ['audience', 't.audience'], ['video', 't.video']]) {
      if (f[key] && skip !== key) { if (f[key] === '(none)') w.push(`${col} IS NULL`); else { w.push(`${col} = @${key}`); p[key] = f[key]; } }
    }
    if (f.state && skip !== 'state') w.push(f.state === 'synced' ? OK : `NOT ${OK}`);
    if (f.hasvideo && skip !== 'hasvideo') w.push(f.hasvideo === 'yes' ? HAS_VIDEO : `NOT ${HAS_VIDEO}`);
    if (skip !== 'archived') w.push(f.archived === 'yes' ? 'k.is_archived = 1' : f.archived === 'all' ? '1=1' : 'COALESCE(k.is_archived, 0) = 0');
    return { where: w.length ? `WHERE ${w.join(' AND ')}` : '', p };
  };
  const FROM = 'FROM creatives k LEFT JOIN campaigns c ON c.id = k.campaign_id LEFT JOIN content_tags t ON t.creative_id = k.id';
  const count = (expr, skip) => { const { where, p } = conds(skip); return db.prepare(`SELECT COALESCE(${expr}, '(none)') v, COUNT(*) n ${FROM} ${where} GROUP BY 1 ORDER BY n DESC`).all(p); };
  // Counts for a list-valued tag (JSON array), e.g. features: one count per value.
  const countList = (col, skip) => { const { where, p } = conds(skip); return db.prepare(`SELECT j.value v, COUNT(*) n ${FROM}, json_each(COALESCE(${col}, '[]')) j ${where} GROUP BY 1 ORDER BY n DESC`).all(p); };
  const tagged = (rows) => rows.filter((x) => x.v !== '(none)');
  const { where, p } = conds();
  const total = db.prepare(`SELECT COUNT(*) n ${FROM} ${where}`).get(p).n;
  const rows = db.prepare(`SELECT k.*, c.name campaign_name, c.sector, ${OK} preview_ok, ${HAS_VIDEO} has_video, t.subcategory ai_subcategory, t.market_tier ai_tier,
      (SELECT COUNT(*) FROM files fl WHERE fl.creative_id = k.id) file_n ${FROM} ${where}
    ORDER BY preview_ok DESC, k.modified_at DESC LIMIT ${per} OFFSET ${(page - 1) * per}`).all(p);
  const base = { ...f };

  const results = `<div id="results">
    <div class="d-flex align-items-center mb-3"><div><h3 class="m-0">${num(total)} ${total === 1 ? 'creative' : 'creatives'}</h3>
      <div class="text-secondary small">${f.q ? `matching “${esc(f.q)}” in names and content tags · ` : ''}synced first, then most recently modified</div></div>
      ${pager(page, per, total, base)}</div>
    <div class="row row-cards">${rows.map((k) => `
      <div class="col-sm-6 col-xl-4 col-xxl-3"><a class="card card-creative card-link-cover h-100" href="/creatives/${esc(k.id)}">
        <div class="card-img-top overflow-hidden" style="aspect-ratio:9/10">${thumb(k, 'thumb')}</div>
        <div class="card-body p-3 d-flex flex-column gap-1">
          <div class="fw-medium text-truncate-2" title="${esc(k.name)}">${esc(k.name)}</div>
          <div class="small text-secondary text-truncate" title="${esc(k.campaign_name)}">${esc(k.campaign_name || '')}</div>
          ${k.ai_subcategory ? `<div class="small"><i class="ti ti-sparkles text-purple me-1" title="AI tag"></i>${esc(k.ai_subcategory)}${k.ai_tier && k.ai_tier !== 'Unknown' ? ` · ${esc(k.ai_tier)}` : ''}</div>` : ''}
          <div class="d-flex flex-wrap gap-1 mt-1">${k.creative_type ? `<span class="badge bg-indigo-lt">${esc(k.creative_type)}</span>` : '<span class="badge bg-yellow-lt">Untagged</span>'}${k.format ? `<span class="badge bg-secondary-lt">${esc(k.format)}</span>` : ''}${k.kpi ? `<span class="badge bg-teal-lt">${esc(k.kpi)}</span>` : ''}${k.has_video ? '<span class="badge bg-pink-lt"><i class="ti ti-player-play me-1"></i>Video</span>' : ''}${k.is_archived ? '<span class="badge bg-secondary-lt">Archived</span>' : ''}</div>
          <div class="mt-auto pt-2">${previewBadge(k.preview_ok)}</div>
        </div></a></div>`).join('') || `<div class="col-12"><div class="empty"><div class="empty-icon"><i class="ti ti-search"></i></div><p class="empty-title">No creatives match</p><p class="empty-subtitle text-secondary">Creatives appear here once their campaign's details are synced.</p></div></div>`}
    </div>
    <div class="d-flex mt-3">${pager(page, per, total, base)}</div>
  </div>`;
  const SENSITIVE_LABEL = { gambling: 'Gambling', alcohol: 'Alcohol', tobacco_or_vaping: 'Tobacco or vaping', pharma_or_health_claims: 'Pharma or health claims', financial_trading_or_crypto: 'Trading or crypto', adult: 'Adult', political: 'Political' };
  const aiFacetList = [
    facet('Vertical', 'vertical', tagged(count(VGROUP, 'vertical')).filter((x) => x.v !== 'Unknown').map((x) => ({ ...x, label: human(x.v) })), f.vertical, { ...base, vtype: '' }, { scroll: true }),
    // The part after the dash (e.g. Men in Watches-Men) once a vertical is chosen.
    f.vertical ? facet(`Within ${human(f.vertical)}`, 'vtype', tagged(count(VTYPE, 'vtype')).map((x) => ({ ...x, label: human(x.v) })), f.vtype, base) : '',
    facet('Feature', 'feature', countList('t.features', 'feature'), f.feature, base, { scroll: true }),
    facet('Occasion', 'occasion', countList('t.occasions', 'occasion'), f.occasion, base),
    facet('Market tier', 'tier', tagged(count('t.market_tier', 'tier')), f.tier, base),
    facet('Audience', 'audience', tagged(count('t.audience', 'audience')), f.audience, base),
    facet('Video', 'video', tagged(count('t.video', 'video')), f.video, base),
    facet('Sensitive content', 'sensitive', countList('t.sensitive', 'sensitive').map((x) => ({ ...x, label: SENSITIVE_LABEL[x.v] || x.v })), f.sensitive, base),
  ].join('');
  const aiFacets = aiFacetList.trim() ? `<div class="hr-text text-purple my-3"><i class="ti ti-sparkles me-1"></i>AI content tags</div>${aiFacetList}` : '';
  const states = count(`CASE WHEN ${OK} THEN 'synced' ELSE 'awaiting' END`, 'state').map((x) => ({ ...x, label: x.v === 'synced' ? 'Synced' : 'Awaiting preview' }));
  const archived = count(`CASE WHEN COALESCE(k.is_archived, 0) = 1 THEN 'yes' ELSE 'no' END`, 'archived').map((x) => ({ v: x.v === 'yes' ? 'yes' : '', n: x.n, label: x.v === 'yes' ? 'Archived' : 'Live' }));
  const facets = `<div id="facets">
      ${facet('Preview', 'state', states, f.state, base)}
      ${facet('Video', 'hasvideo', count(`CASE WHEN ${HAS_VIDEO} THEN 'yes' ELSE 'no' END`, 'hasvideo').map((x) => ({ ...x, label: x.v === 'yes' ? 'Has video' : 'No video' })), f.hasvideo, base)}
      ${facet('Creative type', 'type', count('k.creative_type', 'type'), f.type, base, { scroll: true })}
      ${facet('Format', 'format', count('k.format', 'format'), f.format, base)}
      ${facet('KPI', 'kpi', count('k.kpi', 'kpi'), f.kpi, base)}
      ${facet('Sector', 'sector', count('c.sector', 'sector'), f.sector, base, { scroll: true })}
      ${facet('Status', 'archived', archived, f.archived, base)}
      ${aiFacets}
      ${Object.values(f).some(Boolean) ? '<a href="/creatives" class="btn btn-link px-0">Clear filters</a>' : ''}
    </div>`;
  if (u.searchParams.get('partial')) return results + facets;
  const body = `${pageHeader({ pretitle: 'Archive', title: 'Creatives', sub: 'Every creative from campaigns with details synced. Search by name or by what a creative shows; synced creatives carry AI content tags.' })}
  <div class="page-body"><div class="container-xl"><div class="row g-4">
    <div class="col-md-4 col-lg-3"><form data-live method="get" action="/creatives" class="sticky-top" style="top:1rem">
      <div class="mb-3"><div class="input-icon"><span class="input-icon-addon"><i class="ti ti-search"></i></span>
        <input type="search" name="q" value="${esc(f.q)}" class="form-control" placeholder="e.g. gold bracelet, sneakers, quiz" aria-label="Search creatives" autofocus></div></div>
      ${['type', 'format', 'kpi', 'sector', 'state', 'archived', 'vertical', 'vtype', 'feature', 'occasion', 'tier', 'audience', 'sensitive', 'video', 'hasvideo'].map((k) => f[k] ? `<input type="hidden" name="${k}" value="${esc(f[k])}">` : '').join('')}
      ${facets}
    </form></div>
    <div class="col-md-8 col-lg-9">${results}</div>
  </div></div></div>`;
  return layout({ title: f.q ? `${f.q} · Creatives` : 'Creatives · Celtra archive', active: 'creatives', q: f.q, body });
}

// ---------- campaign ----------
export function campaignView(db, id, { canSync }) {
  const c = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id);
  if (!c) return null;
  const creatives = db.prepare(`SELECT k.*, (SELECT COUNT(*) FROM files f WHERE f.creative_id = k.id) file_n,
      (SELECT SUM(f.size) FROM files f WHERE f.creative_id = k.id) file_bytes,
      EXISTS (SELECT 1 FROM captures x WHERE x.creative_id = k.id AND x.id = (SELECT MAX(id) FROM captures WHERE creative_id = k.id) AND x.status = 'replay_ok') preview_ok
    FROM creatives k WHERE campaign_id = ? ORDER BY is_archived, preview_ok DESC, modified_at DESC`).all(id);
  const placements = db.prepare('SELECT * FROM placements WHERE campaign_id = ? ORDER BY is_archived, name').all(id);
  const names = new Map(creatives.map((k) => [k.id, k.name]));
  const files = db.prepare(`SELECT COUNT(*) n, COUNT(DISTINCT f.blob_hash) u, SUM(f.size) b FROM files f JOIN creatives k ON k.id = f.creative_id WHERE k.campaign_id = ?`).get(id);
  const types = db.prepare(`SELECT COALESCE(creative_type, 'Untagged') t, COUNT(*) n FROM creatives WHERE campaign_id = ? GROUP BY 1 ORDER BY n DESC`).all(id);
  const goals = parse(c.goals);
  const synced = creatives.filter((k) => k.preview_ok).length;

  const facts = [
    ['Sector', c.sector], ['Holding company', c.holding_company], ['Secondary brand', c.secondary_brand],
    ['Countries', (parse(c.countries) || []).join(', ')], ['Creative formats', (parse(c.creative_formats) || []).join(', ')],
    ['Goals', Array.isArray(goals) ? goals.map((g) => String(g).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (x) => x.toUpperCase())).join(', ') : ''],
    ['Created', c.created_at], ['Modified', c.modified_at], ['Brand ID', c.brand_id], ['Celtra campaign ID', c.id],
  ].filter(([, v]) => v);

  const stat = (n, label) => `<div class="col-6 col-md"><div class="card card-sm"><div class="card-body"><div class="h3 m-0">${n}</div><div class="text-secondary small">${label}</div></div></div></div>`;
  const body = `${pageHeader({
    pretitle: `<a href="/">Campaigns</a>`, title: esc(c.name),
    sub: c.synced_at ? `Details updated ${esc(ago(c.synced_at))}` : 'No details yet. Only the name and dates are known.',
    actions: canSync ? `<button class="btn ${c.synced_at ? '' : 'btn-primary'}" data-sync="${esc(id)}"><i class="ti ti-refresh me-1"></i>${c.synced_at ? 'Refresh details' : 'Sync details'}</button>` : '',
  })}
  <div class="page-body"><div class="container-xl">
    ${c.synced_at ? `<div class="row row-cards mb-3">${stat(creatives.length, `creatives (${creatives.filter((k) => k.is_archived).length} archived)`)}${stat(`${synced}/${creatives.length}`, 'synced')}${stat(placements.length, 'placements')}${stat(num(files.u), `distinct files (${num(files.n)} uses)`)}${stat(mb(files.b), 'files, counting reuse')}</div>` : ''}
    <div class="row row-cards">
      <div class="col-lg-4"><div class="card"><div class="card-header"><h3 class="card-title">Details</h3></div><div class="card-body">
        <div class="datagrid">${facts.map(([k, v]) => `<div class="datagrid-item"><div class="datagrid-title">${esc(k)}</div><div class="datagrid-content${/ID$/.test(k) ? ' mono' : ''}">${esc(v)}</div></div>`).join('')}</div>
        ${types.length ? `<div class="subheader mt-4 mb-2">Creative types</div><div class="d-flex flex-wrap gap-1">${types.map((x) => `<a class="badge bg-indigo-lt" href="/creatives${esc(qs({ q: c.name, type: x.t === 'Untagged' ? '(none)' : x.t }))}">${esc(x.t)} · ${x.n}</a>`).join('')}</div>` : ''}
      </div></div></div>
      <div class="col-lg-8">
        ${creatives.length ? `<div class="card mb-3"><div class="card-header"><h3 class="card-title">Creatives</h3></div><div class="list-group list-group-flush">${creatives.map((k) => `
          <a href="/creatives/${esc(k.id)}" class="list-group-item list-group-item-action"><div class="d-flex gap-3 align-items-center">
            <div class="thumb-row">${thumb(k)}</div>
            <div class="flex-fill min-w-0"><div class="fw-medium text-truncate">${esc(k.name)}</div>
              <div class="small text-secondary">${esc([k.format, [k.creative_type, k.secondary_creative_type].filter(Boolean).join(' · '), k.kpi && `KPI ${k.kpi}`, k.size, `${k.file_n} files`, mb(k.file_bytes)].filter(Boolean).join(' · '))}</div></div>
            <div class="text-end text-nowrap">${previewBadge(k.preview_ok)}${k.is_archived ? ' <span class="badge bg-secondary-lt">Archived</span>' : ''}</div>
          </div></a>`).join('')}</div></div>` : `<div class="card mb-3"><div class="empty"><div class="empty-icon"><i class="ti ti-layout-grid"></i></div><p class="empty-title">No creatives listed yet</p><p class="empty-subtitle text-secondary">Sync this campaign's details to list its creatives, files and placements.</p></div></div>`}
        ${placements.length ? `<div class="card"><div class="card-header"><h3 class="card-title">Placements</h3></div><div class="table-responsive"><table class="table table-vcenter card-table">
          <thead><tr><th>Placement ID</th><th>Placement</th><th>Creative</th><th>Selection</th></tr></thead>
          <tbody>${placements.map((pl) => {
            const ids = pl.creative_id ? [pl.creative_id] : parse(pl.creative_ids) || [];
            return `<tr><td class="mono">${esc(pl.id)}</td><td>${esc(pl.name)}${pl.is_archived ? ' <span class="badge bg-secondary-lt">Archived</span>' : ''}</td>
              <td>${ids.map((cid) => (names.has(cid) ? `<a href="/creatives/${esc(cid)}">${esc(names.get(cid))}</a>` : `<span class="mono text-secondary">${esc(cid)}</span>`)).join('<br>') || '<span class="text-secondary">None</span>'}</td>
              <td class="text-secondary">${esc(pl.selection || '')}</td></tr>`;
          }).join('')}</tbody></table></div></div>` : ''}
      </div>
    </div>
  </div></div>`;
  return layout({ title: c.name, active: 'campaigns', body });
}

// ---------- creative ----------
export function creativeView(db, id, replay) {
  const { meta: m, capture } = cardData(db, id);
  if (!m) return null;
  const ca = m.creativeAttributes || {};
  const camp = m.campaign || {};
  const assets = replay ? replay.assets : [];
  const byName = new Map(assets.map((a) => [a.name, a]));
  const files = m.files || [];
  const saved = files.filter((f) => byName.has(f.name)).length;
  const ok = capture?.status === 'replay_ok';
  const list = (s) => { try { return JSON.parse(s) || []; } catch { return []; } };

  const facts = [
    ['Campaign', camp.id ? `<a href="/campaigns/${esc(camp.id)}">${esc(camp.name)}</a>` : esc(camp.name)],
    ['Sector', esc(camp.attributes?.Sector)], ['Format', esc(m.format)], ['Creative format', esc(ca['Creative Format'])],
    ['Creative type', esc([ca['Creative Type'], ca['Secondary Creative Type']].filter(Boolean).join(' · '))], ['KPI', esc(ca.KPIs)],
    ['Product', esc(m.product)], ['Delivery', esc([...(m.sdks || []), ...(m.platforms || [])].join(' · '))],
    ['Device', esc([m.device, m.size].filter(Boolean).join(' · '))], ['Template', esc(m.templateName)],
    ['Created', esc(m.created)], ['Modified', esc(m.modified)], ['Trafficking', esc(m.traffickingStatus)],
    ['Celtra creative ID', `<span class="mono">${esc(m.id || id)}</span>`],
  ].filter(([, v]) => v);
  const check = capture?.replayed_at
    ? `${ok ? '<span class="badge bg-green-lt">Passed</span>' : '<span class="badge bg-red-lt">Failed</span>'} <span class="text-secondary small">${esc(day(capture.replayed_at))} · ${capture.replay_served} requests served, ${list(capture.replay_missing).length} missing${list(capture.replay_page_errors).length ? ` · ${list(capture.replay_page_errors).length} page errors` : ''}</span>`
    : '';

  // Files the creative's elements use come first; leftovers (is_used = 0) after, dimmed.
  const usage = (f) => (f.used === 1 ? '<span class="badge bg-green-lt">Used</span>' : f.used === 0 ? '<span class="badge bg-yellow-lt" title="No element of the creative uses this file. Usually left over from the template it was copied from.">Unused</span>' : '');
  const ordered = [...files].sort((x, y) => (y.used ?? 0.5) - (x.used ?? 0.5));
  const usedN = files.filter((f) => f.used === 1).length, unusedN = files.filter((f) => f.used === 0).length;
  const rows = ordered.map((f) => {
    const a = byName.get(f.name);
    const img = a && /image/.test(a.mime) ? `<img class="asset-thumb" loading="lazy" src="${esc(a.url)}" alt="">` : `<span class="asset-ph"><i class="ti ti-${f.type === 'video' ? 'player-play' : f.type === 'image' ? 'photo' : 'file'}"></i></span>`;
    return `<tr${f.used === 0 ? ' class="opacity-50"' : ''}><td style="width:52px">${a ? `<a href="${esc(a.url)}" target="_blank">${img}</a>` : img}</td>
      <td class="text-break">${a ? `<a href="${esc(a.url)}" target="_blank">${esc(f.name)}</a>` : esc(f.name)}</td>
      <td class="text-secondary">${esc(f.type || '')}</td><td class="text-secondary text-nowrap">${f.width ? `${f.width}×${f.height}` : ''}</td>
      <td class="text-secondary text-nowrap">${f.duration ? `${Number(f.duration).toFixed(1)} s` : ''}</td><td class="text-end text-nowrap">${mb(f.size)}</td>
      <td>${usage(f)}</td>
      <td>${a ? '<span class="badge bg-green-lt">Saved</span>' : '<span class="badge bg-secondary-lt">Not synced</span>'}</td></tr>`;
  }).join('');

  // Interactions come from the saved object tree; without one, the click
  // points table still lists interactions by their tracking labels.
  const unitsRow = db.prepare('SELECT units FROM creative_units WHERE creative_id = ?').get(id);
  let mech = null;
  try { mech = unitsRow ? extractMechanics(JSON.parse(unitsRow.units), loadScripts(db, id)) : null; } catch { mech = null; }
  const interactions = mech ? interactionsCard(mech) : '';
  const clicks = clickPointsCard(db, id, m.name, { throughsOnly: true });
  // Without a saved tree, interactions are listed by their tracking labels.
  const legacyInteractions = mech ? '' : (clickPointsCard(db, id, m.name, { interactionsOnly: true }) || '<div class="mk-section text-secondary">No interactions found.</div>');
  const interactionCount = mech ? mech.actions.filter((a) => !a.leaves).length + mech.components.filter((c) => c.kind === 'gallery' && c.clazz !== 'Transitions').length : null;
  const throughCount = db.prepare(`SELECT COUNT(*) n FROM click_points WHERE creative_id = ? AND kind = 'click-through'`).get(id).n;
  const tab = (key, label, n, active = false) => `<li class="nav-item" role="presentation"><a href="#tab-${key}" class="nav-link${active ? ' active' : ''}" data-bs-toggle="tab" role="tab" aria-selected="${active}">${label}${n != null ? ` <span class="mk-count">${n}</span>` : ''}</a></li>`;
  // Click points to outline on the playing preview, one per Celtra object.
  const hotspots = mech ? [...new Map([
    ...mech.components.filter((c) => c.kind === 'gallery').map((c) => [c.id, { id: c.id, kind: 'interaction', label: `${c.name} (swipe)` }]),
    ...mech.actions.filter((a) => a.user && !a.leaves && !a.gallery).map((a) => [a.id, { id: a.id, kind: 'interaction', label: a.name }]),
    ...db.prepare(`SELECT object_local_id id, kind, COALESCE(label, object_name) label FROM click_points WHERE creative_id = ? AND kind = 'click-through' ORDER BY rowid`).all(id).map((p) => [p.id, p]),
  ]).values()] : [...new Map(db.prepare(`SELECT object_local_id id, kind, COALESCE(label, object_name) label FROM click_points
    WHERE creative_id = ? AND kind IN ('click-through', 'interaction') ORDER BY kind, rowid`).all(id).map((p) => [p.id, p])).values()];
  const tagRow = db.prepare('SELECT * FROM content_tags WHERE creative_id = ?').get(id);
  const content = tagRow ? contentCard(tagRow) : '';

  // The creative's video files, playable from the saved copy. Videos no element
  // uses (template leftovers) go in a collapsed section below the ones it shows.
  const videoFiles = files.filter((f) => f.type === 'video' || /\.(mp4|mov|webm|m4v)$/i.test(f.name));
  const videoTile = (f) => {
    const a = byName.get(f.name);
    const meta = [f.width ? `${f.width}×${f.height}` : '', f.duration ? `${Number(f.duration).toFixed(1)} s` : '', mb(f.size)].filter(Boolean).join(' · ');
    return `<div class="col-sm-6"><div class="border rounded overflow-hidden h-100 d-flex flex-column">
      ${a ? `<video controls playsinline preload="metadata" src="${esc(a.url)}" style="width:100%;max-height:420px;background:#000;display:block"></video>`
        : '<div class="awaiting" style="aspect-ratio:16/9"><i class="ti ti-hourglass"></i><span>Not saved yet</span></div>'}
      <div class="p-2 small"><div class="text-break fw-medium">${esc(f.name)} ${usage(f)}</div><div class="text-secondary">${esc(meta)}${a ? ` · <a href="${esc(a.url)}" target="_blank" download>Download</a>` : ''}</div></div>
    </div></div>`;
  };
  const shownVideos = videoFiles.filter((f) => f.used !== 0), leftoverVideos = videoFiles.filter((f) => f.used === 0);
  const videos = videoFiles.length ? `<div class="card mb-3" id="videos"><div class="card-header"><div><h3 class="card-title"><i class="ti ti-player-play me-1"></i>Videos</h3>
      <div class="card-subtitle">${shownVideos.length ? `${shownVideos.length} in the creative` : 'None used by the creative'}${leftoverVideos.length ? ` · ${leftoverVideos.length} unused` : ''}</div></div></div>
    <div class="card-body">
      ${shownVideos.length ? `<div class="row g-3">${shownVideos.map(videoTile).join('')}</div>` : '<div class="text-secondary small">No element of this creative plays a video.</div>'}
      ${leftoverVideos.length ? `<details class="mt-3"><summary class="text-secondary small">${leftoverVideos.length} unused video file${leftoverVideos.length > 1 ? 's' : ''}: in the creative's file list but not shown in the ad, usually left over from the template it was copied from</summary>
        <div class="row g-3 mt-1">${leftoverVideos.map(videoTile).join('')}</div></details>` : ''}
    </div></div>` : '';

  const body = `${pageHeader({
    pretitle: `<a href="/">Campaigns</a>${camp.id ? ` / <a href="/campaigns/${esc(camp.id)}">${esc(camp.name)}</a>` : ''}`,
    title: esc(m.name), sub: `${previewBadge(ok)}${m.isArchived ? ' <span class="badge bg-secondary-lt">Archived</span>' : ''}`,
  })}
  <div class="page-body"><div class="container-xl"><div class="row row-cards mk-work">
    <div class="col-12 col-lg-7">
      <div class="card mk-tabs-card">
        <div class="card-header"><ul class="nav nav-tabs card-header-tabs" role="tablist">
          ${tab('overview', 'Overview', null, true)}
          ${tab('interactions', 'Interactions', mech ? interactionCount : null)}
          ${clicks ? tab('clicks', 'Click-throughs', throughCount) : ''}
          ${content ? tab('content', 'Content', null) : ''}
          ${tab('assets', 'Assets', files.length)}
        </ul></div>
        <div class="tab-content">
          <div class="tab-pane active show" id="tab-overview" role="tabpanel">
            <div class="mk-section"><div class="datagrid">${facts.map(([k, v]) => `<div class="datagrid-item"><div class="datagrid-title">${esc(k)}</div><div class="datagrid-content">${v}</div></div>`).join('')}</div>
              ${(m.destinations || []).length ? `<div class="subheader mt-4 mb-1">Click-through</div>${m.destinations.map((d) => `<div class="small text-break">${esc(d)}</div>`).join('')}` : ''}</div>
            ${videos ? `<div class="mk-embed">${videos}</div>` : ''}
          </div>
          <div class="tab-pane" id="tab-interactions" role="tabpanel">${interactions || `<div class="mk-embed">${legacyInteractions}</div>`}</div>
          ${clicks ? `<div class="tab-pane" id="tab-clicks" role="tabpanel"><div class="mk-embed">${clicks}</div></div>` : ''}
          ${content ? `<div class="tab-pane" id="tab-content" role="tabpanel"><div class="mk-embed">${content}</div></div>` : ''}
          <div class="tab-pane" id="tab-assets" role="tabpanel">
            <div class="mk-section pb-2 small text-secondary">${saved} of ${files.length} saved · ${mb(files.reduce((s, f) => s + (f.size || 0), 0))}${usedN || unusedN ? ` · ${usedN} used in the creative, ${unusedN} unused` : ''}</div>
            <div class="table-assets"><table class="table table-vcenter card-table table-sm">
              <thead><tr><th></th><th>File</th><th>Type</th><th>Size</th><th>Length</th><th class="text-end">File size</th><th>In ad</th><th>Copy</th></tr></thead>
              <tbody>${rows || '<tr><td colspan="8" class="text-secondary">No files listed.</td></tr>'}</tbody></table></div>
          </div>
        </div>
      </div>
    </div>
    <div class="col-12 col-lg-5"><div class="card sticky-preview mk-pv-card"><div class="card-header"><h3 class="card-title">Preview</h3>
        ${replay ? `<div class="card-actions d-flex gap-2">${hotspots.length ? `<button class="btn btn-sm" id="cp-toggle" aria-pressed="false" title="Outline every click point on the preview"><i class="ti ti-pointer me-1"></i>Click points</button>` : ''}<button class="btn btn-sm" id="pv-reset" type="button" title="Start the ad again from the beginning, already scrolled into view"><i class="ti ti-rotate me-1"></i>Reset</button></div>` : ''}</div>
      <div class="card-body">
        <div class="mk-phone-wrap"><div class="phone"><div class="screen">${replay ? `<iframe id="pv" src="${esc(replay.previewUrl)}" title="Creative preview" allow="autoplay" sandbox="allow-scripts allow-same-origin allow-popups allow-forms"></iframe>` : '<div class="awaiting"><i class="ti ti-hourglass"></i><b>Awaiting preview</b><span>Not synced yet. The daily discovery saves a preview, then it plays here.</span></div>'}</div></div></div>
        ${replay ? `<div class="text-secondary small text-center mt-2">Scroll inside the phone to reveal the ad.</div>` : ''}
        ${replay && hotspots.length ? `<div id="cp-legend" class="small text-secondary text-center mt-2" hidden><span class="cp-key ct"></span>Click-through <span class="cp-key ia ms-2"></span>Interaction · <span id="cp-count">0</span> of ${hotspots.length} on screen now. Others appear as the ad scrolls, animates or changes screen.</div>
        <div id="cp-status" class="small text-center mt-2" role="status"></div>
        <script type="application/json" id="cp-data">${JSON.stringify(hotspots).replace(/</g, '\\u003c')}</script>` : ''}
      </div></div></div>
    ${replay || check ? `<div class="col-12 mk-side-col"><div class="card mk-side-card"><div class="card-body">
        ${replay ? `<div class="mk-log">
          <div class="d-flex align-items-center gap-2 mb-1"><div class="subheader">Live log</div>
            <label class="form-check form-check-inline small mb-0 ms-auto"><input class="form-check-input" type="checkbox" id="rp-log-trackers" checked><span class="form-check-label">Trackers</span></label>
            <button class="btn btn-sm btn-ghost-secondary" id="rp-log-clear" type="button">Clear</button></div>
          <div class="small text-secondary" id="rp-log-empty">What you do in the preview, what the ad does in response, and what it would report or open show here. Nothing is sent.</div>
          <ol class="mk-log-list" id="rp-log-list" aria-live="polite"></ol>
        </div>` : ''}
        ${check ? `<div class="mt-3 pt-3 border-top"><div class="subheader mb-1">Offline check</div>${check}</div>` : ''}
        ${replay ? `<div class="mt-2 small text-secondary">Recorded ${esc(replay.recording.recorded)} · ${replay.recording.requests} requests · ${mb(replay.recording.bytes)}</div>` : ''}
      </div></div></div>` : ''}
  </div></div></div>`;
  return layout({ title: m.name, active: 'creatives', body, fit: true });
}

// Click points and interactions from the creative's Celtra object tree, with
// clicks and views from Cube where a click point's label matches a reported one.
// What the creative does for the viewer: its swipeable galleries, widgets and
// video, the actions a viewer can take (each runnable in the preview), and what
// happens on its own. Leaving the ad is in the Click-throughs card instead.
function interactionsCard(mech) {
  const icon = { gallery: 'cards', 'custom-code': 'code', video: 'player-play', widget: 'puzzle' };
  // Repeats of the same thing (e.g. nine rotating images) collapse into one tile.
  const groups = new Map();
  for (const c of mech.components) {
    const key = `${c.kind}|${c.detail}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }
  const tiles = [...groups.values()].map((cs) => {
    const c = cs[0];
    const title = cs.length > 1 ? `${cs.length} × ${c.detail.split(',')[0]}` : c.name;
    const detail = cs.length > 1 ? c.detail.split(',').slice(1).join(',').trim() || cs.map((x) => x.name).join(', ') : c.detail;
    const names = cs.length > 1 ? cs.map((x) => x.name).join(', ') : '';
    return `<div class="mk-tile" title="${esc(names || c.name)}"><i class="ti ti-${icon[c.kind] || 'point'}"></i><div>
      <div class="fw-medium">${esc(title)}${c.where && cs.length === 1 ? ` <span class="text-secondary fw-normal">· ${esc(c.where)}</span>` : ''}</div>
      <div class="small text-secondary">${esc(detail)}</div></div></div>`;
  }).join('');
  const user = mech.actions.filter((a) => a.user && !a.leaves);
  const events = mech.actions.filter((a) => !a.user && !a.leaves).sort((a, b) => eventRank(a.trigger) - eventRank(b.trigger));
  const galleries = mech.components.filter((c) => c.kind === 'gallery' && c.clazz !== 'Transitions');
  const where = (name, w) => `${esc(name)}${w && w !== name ? ` · ${esc(w)}` : ''}`;
  // One line per action or event: what sets it off, then what it does. Rows
  // with data-cp run in the preview when clicked.
  const item = ({ run, title, sub, cause, does, labels = [], kind }) => `<div class="mk-item${run ? ' mk-runnable' : ''}"${run || ''}>
      <div class="mk-item-when"><span class="mk-kind mk-kind-${kind}"><i class="ti ti-${kind === 'event' ? 'bolt' : 'hand-finger'}"></i></span>
        <div><div class="fw-medium">${esc(title)}</div><div class="small text-secondary">${sub}</div>${cause ? `<div class="small text-secondary">${esc(cause)}</div>` : ''}</div></div>
      <div class="mk-item-does">${esc(does)}${labels.length ? `<div class="small text-secondary">Reports ${esc(labels.join(', '))}</div>` : ''}</div>
      ${run ? '<span class="mk-run" aria-hidden="true"><i class="ti ti-player-play"></i></span>' : '<span></span>'}
    </div>`;
  const runAttrs = (a) => ` data-cp="${esc(a.id)}" data-trigger="${esc(a.trigger)}"${a.gallery ? ` data-gallery="${esc(a.gallery.id)}" data-index="${a.gallery.index}"` : ''}${a.content ? ` data-content="${esc(a.content)}"` : ''} title="Click to run it in the preview"`;
  const swipes = galleries.map((g) => item({
    kind: 'action', title: 'Swipe', sub: where(g.name, g.where), does: `next card of ${g.items.length}`,
    run: ` data-cp="${esc(g.id)}" data-trigger="swipe" data-gallery="${esc(g.id)}" data-index="next" title="Click to swipe it in the preview"`,
  })).join('');
  const actions = user.map((a) => item({ kind: 'action', title: a.when, sub: where(a.name, a.where) + (a.via ? ` · ${esc(a.via)}` : ''), does: a.does.join('; '), labels: a.labels, run: runAttrs(a) })).join('');
  const evts = events.map((a) => item({
    kind: 'event', title: a.when, sub: where(a.name, a.where), cause: EVENT_CAUSE[a.trigger], does: a.does.join('; '), labels: a.labels,
    run: a.gallery ? runAttrs(a).replace('Click to run it in the preview', 'Click to bring this card into view in the preview') : '',
  })).join('');
  return `<div id="interactions">
    ${tiles ? `<div class="mk-section"><div class="subheader mb-2">Built from</div><div class="mk-tiles">${tiles}</div></div>` : ''}
    ${swipes || actions ? `<div class="mk-section pb-0"><div class="subheader">Viewer actions <span class="mk-hint">· click one to run it in the preview</span></div></div>
      <div class="mk-list">${swipes}${actions}</div>` : ''}
    ${evts ? `<div class="mk-section pb-0"><div class="subheader">Events <span class="mk-hint">· what the creative does in response, not something the viewer does</span></div></div>
      <div class="mk-list">${evts}</div>` : ''}
    ${!tiles && !swipes && !actions && !evts ? '<div class="mk-section text-secondary">No interactions. This creative only shows content and links out.</div>' : ''}
  </div>`;
}

function clickPointsCard(db, id, creativeName, { throughsOnly = false, interactionsOnly = false } = {}) {
  const pts = db.prepare('SELECT * FROM click_points WHERE creative_id = ? ORDER BY rowid').all(id);
  if (!pts.length) return '';
  // Cube reports by creative name. The copy that served is often a "PG" twin of
  // the archived creative (e.g. " - PGMISCRL - " for " - MISCRL - "), so try both.
  const twins = [creativeName, String(creativeName).replace(/ - (MISCRL|FS|MINT|DMPU|UNIBANNER|Display) - /, ' - PG$1 - ')];
  const statsRows = db.prepare(`SELECT * FROM click_stats WHERE creative_name IN (?, ?) ORDER BY clicks DESC`).all(...twins);
  const statsName = statsRows[0]?.creative_name;
  const stats = statsRows.filter((s) => s.creative_name === statsName);
  const statByKey = new Map(stats.map((s) => [labelKey(s.pretty_name), s]));
  const used = new Set();
  const statFor = (label) => { const s = label && statByKey.get(labelKey(label)); if (s) used.add(s.pretty_name); return s; };
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
  const throughs = pts.filter((p) => p.kind === 'click-through');
  const hostCount = {};
  for (const p of throughs) hostCount[host(p.url)] = (hostCount[host(p.url)] || 0) + 1;
  const mainHost = Object.entries(hostCount).sort((a, b) => b[1] - a[1])[0]?.[0];
  const where = (p) => (p.width_pct != null ? `${p.width_pct}% × ${p.height_pct}% at ${p.left_pct}%, ${p.top_pct}%` : '');
  const numCell = (s) => (s ? `<td class="text-end text-nowrap">${num(s.clicks)}</td><td class="text-end text-secondary text-nowrap">${s.views ? `${((100 * s.clicks) / s.views).toFixed(2)}%` : ''}</td>` : '<td class="text-end text-secondary">—</td><td></td>');
  const showStats = stats.length > 0;
  // One line per click point, in the same style as the Interactions tab:
  // what it is and where it opens, with clicks and rate from Cube on the right.
  const row = (p) => {
    const s = statFor(p.label);
    const odd = p.kind === 'click-through' && mainHost && host(p.url) !== mainHost;
    const detail = [p.object_name && p.object_name !== p.label ? p.object_name : '', p.trigger, where(p) && `${where(p)}${p.parent ? ` in ${p.parent}` : ''}`, p.hidden_initially && 'hidden at start'].filter(Boolean).join(' · ');
    const stat = showStats ? (s ? `<div class="mk-stat-cell"><div class="fw-medium">${num(s.clicks)}</div><div class="small text-secondary">${s.views ? `${((100 * s.clicks) / s.views).toFixed(2)}%` : ''}</div></div>` : '<div class="mk-stat-cell text-secondary">—</div>') : '';
    return `<div class="mk-item mk-runnable${showStats ? ' mk-item-stats' : ''}${odd ? ' mk-odd' : ''}" data-cp="${esc(p.object_local_id)}" data-trigger="${esc(p.trigger || 'tap')}" title="Click to run it in the preview">
      <div class="mk-item-when"><span class="mk-kind mk-kind-${p.kind === 'click-through' ? 'link' : 'action'}"><i class="ti ti-${p.kind === 'click-through' ? 'external-link' : 'hand-finger'}"></i></span>
        <div><div class="fw-medium text-break">${esc(p.label || p.object_name || '')}</div><div class="small text-secondary">${esc(detail)}</div></div></div>
      <div class="mk-item-does">${p.kind === 'click-through' ? `Opens ${esc(host(p.url))}${odd ? ' <span class="badge bg-yellow-lt">Different site, possibly a leftover</span>' : ''}` : esc(p.actions || '')}</div>
      ${stat}<span class="mk-run" aria-hidden="true"><i class="ti ti-player-play"></i></span>
    </div>`;
  };
  const list = (rows) => `<div class="mk-list">${rows.map(row).join('')}</div>`;
  const inter = throughsOnly ? [] : pts.filter((p) => p.kind === 'interaction');
  const other = pts.filter((p) => p.kind === 'behaviour');
  const views = stats.reduce((m, s) => Math.max(m, s.views || 0), 0);
  // Render the lists first: matching fills `used`, which the unmatched list needs.
  const throughList = throughs.length && !interactionsOnly ? list(throughs) : '';
  const interList = inter.length ? list(inter) : '';
  const unmatched = stats.filter((s) => !used.has(s.pretty_name));
  return `<div>
    <div class="mk-section pb-0 small text-secondary">${interactionsOnly ? `${inter.length} interactions, listed by their tracking labels. Fetch the creative's object tree to see what each one does.` : `${throughs.length} ways to leave the ad.`}
      ${showStats ? `Clicks from Cube for ${statsName === creativeName ? 'this creative' : `its served copy “${esc(statsName)}”`}, ${num(views)} views (snapshot).` : interactionsOnly ? '' : 'No click counts found in Cube for this creative or a PG copy of it.'}</div>
    ${throughList}${interList}
    ${unmatched.length && !interactionsOnly ? `<div class="mk-section pt-2"><details><summary class="small text-secondary">${unmatched.length} reported events not matched to a click point</summary>
      <div class="small mt-2">${unmatched.map((s) => `<div>${esc(s.pretty_name)}: ${num(s.clicks)}</div>`).join('')}</div></details></div>` : ''}
  </div>`;
}

// Verticals are stored as the CRM writes them, "Group-Type" (e.g. Watches-Men),
// so they still match the CRM and the Looker dashboard. The app splits them into
// a vertical (Watches) and a type within it (Men) for filtering.
const VGROUP = "CASE WHEN instr(t.vertical, '-') > 0 THEN substr(t.vertical, 1, instr(t.vertical, '-') - 1) ELSE t.vertical END";
const VTYPE = "CASE WHEN instr(t.vertical, '-') > 0 THEN substr(t.vertical, instr(t.vertical, '-') + 1) END";
const human = (s) => String(s).replace(/&/g, ' & ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ')
  .replace('Film TV', 'Film & TV').replace('Computers Laptops', 'Computers & Laptops').replace(/^FMCG$/, 'FMCG').trim();
function verticalChips(v) {
  const [group, type] = v.split(/-(.*)/s);
  const groupChip = `<a class="badge bg-purple-lt" href="/creatives${esc(qs({ vertical: group }))}">${esc(human(group))}</a>`;
  if (!type || /^(Other|Mixed)$/.test(type)) return groupChip;
  return `${groupChip}<a class="badge bg-purple-lt" href="/creatives${esc(qs({ vertical: group, vtype: type }))}">${esc(human(type))}</a>`;
}

// AI content tags for one creative. Each filterable tag links to the Creatives
// search with that filter, so a tag doubles as "find more like this".
const SENSITIVE_LABELS = { gambling: 'Gambling', alcohol: 'Alcohol', tobacco_or_vaping: 'Tobacco or vaping', pharma_or_health_claims: 'Pharma or health claims', financial_trading_or_crypto: 'Trading or crypto', adult: 'Adult', political: 'Political' };
function contentCard(r) {
  const t = JSON.parse(r.tags_json);
  const link = (key, v, cls = 'bg-purple-lt') => `<a class="badge ${cls}" href="/creatives${esc(qs({ [key]: v }))}">${esc(v)}</a>`;
  const flags = Object.keys(t.sensitive || {}).filter((k) => t.sensitive[k]);
  const row = (label, html) => (html ? `<div class="datagrid-item"><div class="datagrid-title">${label}</div><div class="datagrid-content">${html}</div></div>` : '');
  const list = (a) => (a || []).map(esc).join(', ');
  const category = [t.subcategory, t.product_category].filter((x, i, a) => x && a.indexOf(x) === i).join(' · ');
  return `<div class="card mb-3"><div class="card-header"><div><h3 class="card-title"><i class="ti ti-sparkles text-purple me-1"></i>Content</h3>
      <div class="card-subtitle">AI tags from the saved preview. Check before sharing.</div></div></div>
    <div class="card-body">
      <p class="mb-3">${esc(t.summary)}</p>
      <div class="d-flex flex-wrap gap-1 mb-3">
        ${t.vertical && t.vertical !== 'Unknown' ? verticalChips(t.vertical) : ''}
        ${(t.features || []).map((x) => link('feature', x, 'bg-indigo-lt')).join('')}
        ${(t.occasions || []).map((x) => link('occasion', x, 'bg-orange-lt')).join('')}
        ${t.market_tier && t.market_tier !== 'Unknown' ? link('tier', t.market_tier, 'bg-azure-lt') : ''}
        ${t.audience && t.audience !== 'Unknown' && t.audience !== String(t.vertical || '').split('-')[1] ? link('audience', t.audience, 'bg-teal-lt') : ''}
        ${t.video && t.video !== 'None' ? link('video', t.video, 'bg-pink-lt') : ''}
      </div>
      <div class="datagrid">
        ${row('Brand', esc(t.brand))}
        ${row('Category', esc(category))}
        ${row('Products', list(t.products))}
        ${row('Call to action', t.call_to_action ? `${esc(t.call_to_action)} <span class="text-secondary">(${esc(t.cta_type)})</span>` : esc(t.cta_type))}
        ${row('Mechanic', esc(t.mechanic))}
        ${row('Talent named', list(t.talent))}
        ${row('Colours', list(t.colours))}
        ${row('Language', esc(t.language))}
        ${row('Sensitive content', flags.length ? flags.map((x) => `<a class="badge bg-red-lt" href="/creatives${esc(qs({ sensitive: x }))}">${esc(SENSITIVE_LABELS[x] || x)}</a>`).join(' ') : '<span class="text-secondary">None found</span>')}
      </div>
      ${(t.on_screen_text || []).length ? `<div class="subheader mt-4 mb-1">On-screen copy</div><div class="small">${t.on_screen_text.map((x) => `<div>“${esc(x)}”</div>`).join('')}</div>` : ''}
      ${(t.search_keywords || []).length ? `<div class="subheader mt-4 mb-1">Keywords</div><div class="d-flex flex-wrap gap-1">${t.search_keywords.map((x) => `<a class="badge bg-secondary-lt" href="/creatives${esc(qs({ q: x }))}">${esc(x)}</a>`).join('')}</div>` : ''}
      <div class="small text-secondary mt-3">Tagged by ${esc(r.model)} on ${esc(day(r.tagged_at))} · confidence ${esc(t.confidence)} · ${r.input_tokens + r.output_tokens} tokens, $${Number(r.cost_usd).toFixed(4)}</div>
    </div></div>`;
}

// ---------- discovery ----------
export function discoveryView(db, { schedule }) {
  const runs = db.prepare('SELECT * FROM runs ORDER BY id DESC LIMIT 60').all();
  const list = (s) => { try { return JSON.parse(s) || []; } catch { return []; } };
  const body = `${pageHeader({ pretitle: 'Archive', title: 'Discovery', sub: `${esc(schedule)} Finds campaigns that are new or changed, syncs their details, then saves a preview of each creative. Anything over the per-run limits waits for the next run.` })}
  <div class="page-body"><div class="container-xl"><div class="card"><div class="table-responsive"><table class="table table-vcenter card-table">
    <thead><tr><th>Run</th><th>Started</th><th>Window from</th><th class="text-end">Campaigns</th><th class="text-end">Creatives</th><th class="text-end">Tagged</th><th class="text-end">API requests</th><th>Status</th></tr></thead>
    <tbody>${runs.map((r) => {
      const rec = list(r.creatives_recorded);
      const okN = rec.filter((x) => x.status === 'replay_ok').length;
      const errs = list(r.errors);
      return `<tr><td class="text-secondary">#${r.id}${r.dry_run ? ' <span class="badge bg-secondary-lt">Dry run</span>' : ''}</td>
        <td class="text-nowrap">${esc(day(r.started_at))} <span class="text-secondary small">${esc(String(r.started_at).slice(11, 16))} UTC</span></td>
        <td class="text-secondary text-nowrap">${esc(day(r.since))}</td>
        <td class="text-end">${list(r.campaigns_synced).length} synced${r.campaigns_found != null ? ` <span class="text-secondary small">of ${r.campaigns_found} found${r.campaigns_left ? `, ${r.campaigns_left} left` : ''}</span>` : ''}</td>
        <td class="text-end">${okN} synced${rec.length - okN ? ` <span class="text-danger small">${rec.length - okN} failed</span>` : ''}${r.creatives_left ? ` <span class="text-secondary small">${r.creatives_left} waiting</span>` : ''}</td>
        <td class="text-end">${r.creatives_tagged != null ? `${r.creatives_tagged} <span class="text-secondary small">$${Number(r.tag_cost_usd || 0).toFixed(3)}</span>` : '<span class="text-secondary">—</span>'}</td>
        <td class="text-end text-secondary">${r.api_requests ?? ''}</td>
        <td>${r.status === 'done' ? (errs.length ? `<span class="badge bg-yellow-lt" title="${esc(errs.join('\n'))}">Done, ${errs.length} errors</span>` : '<span class="badge bg-green-lt">Done</span>') : r.status === 'running' ? '<span class="badge bg-blue-lt">Running</span>' : `<span class="badge bg-red-lt" title="${esc(errs.join('\n'))}">Failed</span>`}</td></tr>`;
    }).join('') || '<tr><td colspan="8"><div class="empty"><p class="empty-title">No runs yet</p></div></td></tr>'}</tbody>
  </table></div></div></div></div>`;
  return layout({ title: 'Discovery · Celtra archive', active: 'discovery', body });
}

export function lastRunSummary(db) {
  const r = db.prepare(`SELECT * FROM runs WHERE dry_run = 0 ORDER BY id DESC LIMIT 1`).get();
  if (!r) return null;
  const list = (s) => { try { return JSON.parse(s) || []; } catch { return []; } };
  const ok = list(r.creatives_recorded).filter((x) => x.status === 'replay_ok').length;
  return { started_at: r.started_at, summary: `${list(r.campaigns_synced).length} campaigns synced, ${ok} creatives synced` };
}

export const notFound = (what) => layout({ title: 'Not found', body: `<div class="page-body"><div class="container-xl"><div class="empty"><div class="empty-icon"><i class="ti ti-mood-empty"></i></div><p class="empty-title">${esc(what)} not found</p><div class="empty-action"><a href="/" class="btn btn-primary">Back to campaigns</a></div></div></div></div>` });
