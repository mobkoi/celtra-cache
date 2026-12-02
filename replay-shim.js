// Injected by serve.mjs into the replay page.
// Stops click-throughs and tracking from leaving the page, and shows what
// would have happened instead: a toast for each click-through, and a log of
// tracking events. Nothing is sent anywhere.
(() => {
  if (window.__replayShim) return;
  window.__replayShim = true;

  // Hide Celtra's "open on your phone" QR code at the bottom of the mock
  // publisher page. It points back to Celtra's preview, not this copy.
  const hide = document.createElement('style');
  hide.textContent = '.qr-code{display:none!important}';
  (document.head || document.documentElement).appendChild(hide);

  // ---- UI: a toast for click-throughs and a small event log ----
  const css = `
    #rp-log{position:fixed;left:8px;right:8px;top:8px;z-index:2147483647;font:12px/1.35 -apple-system,system-ui,sans-serif;pointer-events:none}
    #rp-log .rp-item{pointer-events:auto;margin-top:6px;padding:8px 10px;border-radius:8px;background:rgba(20,20,24,.92);color:#fff;box-shadow:0 2px 10px rgba(0,0,0,.3);word-break:break-all}
    #rp-log .rp-click{background:#0b57d0}
    #rp-log .rp-title{font-weight:600;word-break:normal}
    #rp-log .rp-sub{opacity:.85;margin-top:2px}
    #rp-log .rp-item a{color:#fff}`;
  let box;
  const ui = () => {
    if (box) return box;
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    box = document.createElement('div');
    box.id = 'rp-log';
    document.body.appendChild(box);
    return box;
  };
  const show = (title, sub, kind, ms = 5000) => {
    const el = document.createElement('div');
    el.className = `rp-item ${kind === 'click' ? 'rp-click' : ''}`;
    el.innerHTML = '<div class="rp-title"></div><div class="rp-sub"></div>';
    el.firstChild.textContent = title;
    el.lastChild.textContent = sub || '';
    const b = ui();
    document.body.appendChild(b); // keep it last in the page, so it sits above the ad
    b.appendChild(el);
    while (b.children.length > 4) b.firstChild.remove();
    setTimeout(() => el.remove(), ms);
    console.log('[replay]', title, sub || '');
  };

  // ---- Decoding Celtra tracking URLs and beacon bodies ----
  const eventLabel = (e) => {
    if (!e || typeof e !== 'object') return String(e);
    const name = e.name || e.type || e.event || e.eventName || e.n || Object.keys(e)[0];
    const extra = e.label || e.customEventName || e.urlLabel || e.screenName || e.objectName || '';
    return extra ? `${name} (${extra})` : String(name);
  };
  const parseEvents = (v) => {
    try { const j = typeof v === 'string' ? JSON.parse(v) : v; return Array.isArray(j) ? j : j?.events || []; }
    catch { return []; }
  };
  const decodeTracker = (url) => {
    let u;
    try { u = new URL(url, location.href); } catch { return { dest: url, events: [] }; }
    const isTracker = /track\.celtra\.com/.test(u.pathname + u.host);
    // Celtra click trackers carry their payload as base64url JSON in the path:
    // track.celtra.com/json/<base64 of {"events":[...],"pixels":[...],"dest":"..."}>
    const b64 = (u.pathname.match(/\/json\/([A-Za-z0-9_-]+=*)/) || [])[1];
    if (b64) {
      try {
        const j = JSON.parse(atob(b64.replace(/-/g, '+').replace(/_/g, '/')));
        return { dest: j.dest || '', events: j.events || [], pixels: j.pixels || [], isTracker };
      } catch {}
    }
    const dest = u.searchParams.get('dest') || u.searchParams.get('url') || '';
    const events = parseEvents(u.searchParams.get('events'));
    return { dest, events, pixels: [], isTracker };
  };
  const original = (url) => url.replace(/^(https?:)?\/\/localhost:\d+\/r\//, 'https://');

  // ---- Click-throughs ----
  const onClickThrough = (url, how) => {
    const { dest, events, pixels, isTracker } = decodeTracker(url);
    const target = dest || original(url);
    const tracked = events.map(eventLabel).filter(Boolean);
    const parts = [isTracker ? 'Celtra click tracker fired' : 'Direct link'];
    if (tracked.length) parts.push(`events: ${tracked.join(', ')}`);
    if (pixels.length) parts.push(`${pixels.length} third-party pixel${pixels.length > 1 ? 's' : ''}: ${pixels.map((p) => original(String(p.url || p)).split('?')[0]).join(', ')}`);
    parts.push(`opens in ${how}`);
    show(`Click-through to ${target}`, parts.join(' · '), 'click', 7000);
  };

  // ---- Tracking beacons ----
  const onBeacon = (url, data) => {
    const read = (text) => {
      const events = parseEvents(text);
      const labels = events.map(eventLabel);
      show(`Tracker fired: ${labels.join(', ') || 'beacon'}`, original(String(url)).split('?')[0], 'event');
    };
    if (data instanceof Blob) data.text().then(read);
    else read(typeof data === 'string' ? data : '');
  };

  // Patch a window (the top page or a same-origin ad frame).
  const patch = (w) => {
    try {
      if (!w || w.__replayPatched) return;
      w.__replayPatched = true;
      w.open = (url) => {
        onClickThrough(String(url || ''), 'new window');
        return { closed: false, close() {}, focus() {}, blur() {}, postMessage() {}, location: {} };
      };
      const proto = w.Navigator && w.Navigator.prototype;
      if (proto && proto.sendBeacon) {
        proto.sendBeacon = function (url, data) { onBeacon(url, data); return true; };
      }
    } catch { /* cross-origin frame, skip */ }
  };
  const walk = (w) => {
    patch(w);
    try { for (let i = 0; i < w.frames.length; i++) walk(w.frames[i]); } catch {}
  };
  walk(window);
  setInterval(() => walk(window), 150);

  // Same-window click-throughs (window.top.location = ...): cancel and report.
  if (window.navigation) {
    navigation.addEventListener('navigate', (e) => {
      if (!e.cancelable || e.hashChange) return;
      const to = e.destination.url;
      if (to.split('#')[0] === location.href.split('#')[0]) return;
      e.preventDefault();
      onClickThrough(to, 'same window');
    });
  }

  // Links with a target, as a last resort.
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (a && !a.href.startsWith('javascript:') && a.href.split('#')[0] !== location.href.split('#')[0]) {
      e.preventDefault();
      onClickThrough(a.href, 'link');
    }
  }, true);

  window.addEventListener('DOMContentLoaded', () => show('Offline replay', 'Click-throughs and trackers are shown here, not sent.', 'event', 4000));
})();
