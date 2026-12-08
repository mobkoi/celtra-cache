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

  // Lines for the live log on the catalog page (when the replay sits in it).
  const tell = (kind, title, sub) => {
    try { if (window.parent !== window) window.parent.postMessage({ type: 'rp-log', kind, title, sub: sub || '' }, '*'); } catch {}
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
  const original = (url) => url.replace(/^(https?:)?\/\/[^/]+\/c\/[0-9a-z]+\/r\//, 'https://');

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
    tell('link', `Would open ${target}`, parts.join(' · '));
  };

  // ---- Tracking beacons ----
  const onBeacon = (url, data) => {
    const read = (text) => {
      const events = parseEvents(text);
      const labels = events.map(eventLabel);
      show(`Tracker fired: ${labels.join(', ') || 'beacon'}`, original(String(url)).split('?')[0], 'event');
      tell('tracker', `Reported ${labels.join(', ') || 'a tracking event'}`, `${original(String(url)).split('?')[0]} · not sent`);
    };
    if (data instanceof Blob) data.text().then(read);
    else read(typeof data === 'string' ? data : '');
  };

  // Patch a window (the top page or a same-origin ad frame).
  const patch = (w) => {
    try {
      if (!w) return;
      // Celtra's runtime opens every click-through through its adapter's
      // openBrowser. Inside another page (the catalog) it would set
      // window.top.location, which this page cannot catch, so catch it here.
      if (w.SDKAdapter && w.SDKAdapter.prototype && !w.SDKAdapter.prototype.__rpPatched) {
        w.SDKAdapter.prototype.__rpPatched = true;
        w.SDKAdapter.prototype.openBrowser = function (url, newWindow) { onClickThrough(String(url || ''), newWindow ? 'new window' : 'same window'); };
      }
      // Custom events ("Reports intExpandSection2", video quartiles): the
      // preview never sends them, so note each one as the creative reports it.
      if (w.Creative && typeof w.Creative.trackCustomEventAction === 'function' && !w.Creative.__rpPatched) {
        const orig = w.Creative.trackCustomEventAction;
        w.Creative.__rpPatched = true;
        w.Creative.trackCustomEventAction = function (ctx, args, ...rest) {
          try { const name = args && args.name; if (name) { tell('tracker', `Reports ${name}`, 'Custom event · not sent'); if (window.parent === window) console.log('[replay] reports', name); } } catch {}
          return orig.call(this, ctx, args, ...rest);
        };
      }
      if (w.__replayPatched) return;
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
  // What the viewer did, and what the ad did by itself: Celtra objects fire
  // their triggers (tap, swipe, card comes into view...) through one shared
  // method, so wrapping it once per frame catches real taps and simulated ones.
  const TRIGGER = {
    tap: 'Tap', doubleTap: 'Double tap', longPress: 'Long press', swipeLeft: 'Swipe left', swipeRight: 'Swipe right',
    swipeUp: 'Swipe up', swipeDown: 'Swipe down', drag: 'Drag', dragEnd: 'Drag ends', shake: 'Shake', tilt: 'Tilt',
    itemFocus: 'Card comes into view', enterView: 'Ad scrolls into view', exitView: 'Ad scrolls out of view',
    videoComplete: 'Video ends', videoStart: 'Video starts', videoPlay: 'Video plays', videoPause: 'Video pauses',
    appear: 'Appears', show: 'Screen appears', timer: 'Timer',
  };
  const USER = new Set(['tap', 'doubleTap', 'longPress', 'swipeLeft', 'swipeRight', 'swipeUp', 'swipeDown', 'drag', 'dragEnd', 'shake', 'tilt']);
  const recent = new Map();
  const noteTrigger = (obj, type) => {
    // Only triggers the creative set something up for are worth a line.
    if (!obj || !(obj.triggers || []).some((t) => t.type === type)) return;
    const name = obj.name || obj.title || `object ${obj.localId ?? ''}`.trim();
    const key = `${type}|${name}`, now = Date.now();
    if (now - (recent.get(key) || 0) < 300) return; // one gesture can fire twice
    recent.set(key, now);
    tell(USER.has(type) ? 'action' : 'event', `${TRIGGER[type] || type} · ${name}`, '');
    if (window.parent === window) console.log('[replay]', TRIGGER[type] || type, '·', name);
  };
  const hookTriggers = (w) => {
    try {
      if (w.__rpTriggers) return;
      const el = [...w.document.querySelectorAll('[id^="celtra-object-"]')].find((e) => e.behavior && typeof e.behavior.fireTriggers === 'function');
      let p = el && el.behavior;
      while (p && !Object.prototype.hasOwnProperty.call(p, 'fireTriggers')) p = Object.getPrototypeOf(p);
      if (!p || typeof p.fireTriggers !== 'function') return;
      w.__rpTriggers = true;
      const orig = p.fireTriggers;
      p.fireTriggers = function (type, ...rest) { try { noteTrigger(this, type); } catch {} return orig.call(this, type, ...rest); };
      console.log('[replay] watching triggers in', w === window ? 'page' : 'ad frame');
    } catch {}
  };
  const walk = (w) => {
    patch(w);
    hookTriggers(w);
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

  // ---- Click point overlay ----
  // The catalog page sends the creative's click points ({ id, kind, label }).
  // Celtra renders each object as an element with id "celtra-object-<localId>",
  // so each one is outlined where it sits right now, following scroll and animation.
  let lastVis = null, points = [], showAll = false, focus = null, layer = null, raf = 0, lastCount = -1;
  const found = new Map();
  const findEl = (id) => {
    const hit = found.get(id);
    if (hit && hit.isConnected) return hit;
    const look = (w) => {
      try {
        const el = w.document.getElementById(`celtra-object-${id}`);
        if (el) return el;
        for (let i = 0; i < w.frames.length; i++) { const r = look(w.frames[i]); if (r) return r; }
      } catch {}
      return null;
    };
    const el = look(window);
    if (el) found.set(id, el);
    return el;
  };
  // Rectangle in this page's viewport, clipped by every frame it sits in.
  const place = (el) => {
    const r = el.getBoundingClientRect();
    let x1 = r.left, y1 = r.top, x2 = r.right, y2 = r.bottom;
    let w = el.ownerDocument.defaultView;
    while (w && w !== window) {
      const fe = w.frameElement;
      if (!fe) return null;
      const fr = fe.getBoundingClientRect();
      const ox = fr.left + fe.clientLeft, oy = fr.top + fe.clientTop;
      x1 = Math.max(x1 + ox, fr.left); y1 = Math.max(y1 + oy, fr.top);
      x2 = Math.min(x2 + ox, fr.right); y2 = Math.min(y2 + oy, fr.bottom);
      // Ads like interscrollers sit in a frame taller than the window they show
      // through; the window is an ancestor that clips (overflow or clip:rect).
      for (let a = fe.parentElement; a && a !== fe.ownerDocument.body; a = a.parentElement) {
        const cs = getComputedStyle(a);
        if (cs.overflow === 'visible' && cs.clip === 'auto') continue;
        const ar = a.getBoundingClientRect();
        x1 = Math.max(x1, ar.left); y1 = Math.max(y1, ar.top); x2 = Math.min(x2, ar.right); y2 = Math.min(y2, ar.bottom);
      }
      w = w.parent;
    }
    x1 = Math.max(x1, 0); y1 = Math.max(y1, 0); x2 = Math.min(x2, innerWidth); y2 = Math.min(y2, innerHeight);
    return x2 - x1 > 3 && y2 - y1 > 3 ? { x: x1, y: y1, w: x2 - x1, h: y2 - y1 } : null;
  };
  const shown = (el) => (el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true);
  const draw = () => {
    raf = 0;
    if (!points.length) { layer?.remove(); layer = null; lastVis = null; return; }
    if (!layer) {
      layer = document.createElement('div');
      layer.id = 'rp-hotspots';
      layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483646';
      const st = document.createElement('style');
      st.textContent = `#rp-hotspots .hs{position:fixed;box-sizing:border-box;border:2px solid;border-radius:6px;transition:opacity .15s}
        #rp-hotspots .hs.ct{border-color:#FF8686;background:rgba(255,134,134,.18)}
        #rp-hotspots .hs.ia{border-color:#A7A9FF;background:rgba(167,169,255,.2);border-style:dashed}
        #rp-hotspots .hs span{position:absolute;left:2px;top:2px;max-width:calc(100% - 4px);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:600 10px/1.3 Inter,-apple-system,system-ui,sans-serif;color:#1D1D1D;padding:2px 6px;border-radius:999px}
        #rp-hotspots .hs.ct span{background:#FF8686}#rp-hotspots .hs.ia span{background:#A7A9FF}
        #rp-hotspots.focus .hs{opacity:.15}#rp-hotspots.focus .hs.on{opacity:1;border-width:3px}`;
      layer.appendChild(st);
    }
    document.body.appendChild(layer); // keep it last, above the ad
    layer.classList.toggle('focus', showAll && focus != null);
    let count = 0;
    const vis = [];
    for (const p of points) {
      // With the overlay off, only the point being hovered or run is drawn.
      let box = layer.querySelector(`[data-id="${p.id}"]`);
      const el = findEl(p.id);
      const r = el && shown(el) && place(el);
      if (r) vis.push(p.id);
      if (!r || (!showAll && String(focus) !== String(p.id))) { box?.remove(); continue; }
      count++;
      if (!box) {
        box = document.createElement('div');
        box.dataset.id = p.id;
        box.className = `hs ${p.kind === 'click-through' ? 'ct' : 'ia'}`;
        box.innerHTML = '<span></span>';
        box.firstChild.textContent = p.label || p.kind;
        layer.appendChild(box);
      }
      box.classList.toggle('on', String(focus) === String(p.id));
      Object.assign(box.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
    }
    const v = vis.join('|');
    if (v !== lastVis) { lastVis = v; try { parent.postMessage({ type: 'rp-visible', ids: vis.map(String) }, '*'); } catch {} }
    if (showAll && count !== lastCount) { lastCount = count; try { parent.postMessage({ type: 'rp-hotspots-count', count }, '*'); } catch {} }
    raf = requestAnimationFrame(draw);
  };
  // Ask the catalog page for its click points once this listener is ready.
  try { if (window.parent !== window) window.parent.postMessage({ type: 'rp-ready' }, '*'); } catch {}
  window.addEventListener('message', (e) => {
    if (e.source !== window.parent || !e.data || typeof e.data !== 'object') return;
    if (e.data.type === 'rp-hotspots') {
      points = e.data.points || [];
      showAll = !!e.data.on;
      lastVis = null;
      lastCount = -1;
      layer?.querySelectorAll('.hs').forEach((b) => b.remove());
      if (!raf) raf = requestAnimationFrame(draw);
    } else if (e.data.type === 'rp-hotspots-focus') focus = e.data.id ?? null;
    else if (e.data.type === 'rp-show-ad') {
      // After a reset: scroll the ad into view as soon as it is on the page.
      (async () => { for (let i = 0; i < 50; i++) { const a = document.querySelector('.ad-placeholder'); if (a && adFrame()) { showInFrame(a); await sleep(600); showInFrame(a); return; } await sleep(200); } })();
    }
    else if (e.data.type === 'rp-hotspots-run') {
      const { id } = e.data;
      run(id, e.data.trigger || 'tap', e.data.gallery, e.data.index, e.data.content).catch((err) => {
        try { parent.postMessage({ type: 'rp-run-result', id, ok: false, note: String(err && err.message || err).slice(0, 140) }, '*'); } catch {}
      });
    }
  });

  // Run a click point the way a viewer would set it off: Celtra's own object
  // fires its trigger (tap, gallery item focus, ...) and runs its actions.
  // Click-throughs and trackers are caught by the patches above, as usual.
  // A real-looking drag inside the ad: mouse down, moves, up, in the ad's own
  // frame. Celtra turns mouse into touch, and custom swipe code (e.g. Grand
  // Seiko's swipeDetector) listens for mouse drags, so this swipes like a viewer.
  const adFrame = () => {
    const look = (w) => {
      try {
        if (w.document.querySelector('.celtra-screen')) return w;
        for (let i = 0; i < w.frames.length; i++) { const r = look(w.frames[i]); if (r) return r; }
      } catch {}
      return null;
    };
    return look(window);
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // The screen showing now (others are in the page at zero size).
  const visibleScreen = (w) => [...w.document.querySelectorAll('.celtra-screen')]
    .map((e) => [e, e.getBoundingClientRect()]).sort((a, b) => b[1].width * b[1].height - a[1].width * a[1].height)[0]?.[0];
  // Drag by exactly `dx` pixels (negative = to the left), slowly, then hold
  // still before letting go, so swipe code with momentum adds nothing.
  const dragBy = async (dx) => {
    const w = adFrame();
    const screenEl = w && visibleScreen(w);
    if (!screenEl) return false;
    const r = screenEl.getBoundingClientRect();
    const y = r.top + r.height * 0.4;
    const x0 = dx < 0 ? r.left + r.width * 0.9 : r.left + r.width * 0.1;
    const x1 = x0 + dx;
    const target = w.document.elementFromPoint(x0, y) || screenEl;
    const fire = (type, x) => target.dispatchEvent(new w.MouseEvent(type, { bubbles: true, cancelable: true, view: w, button: 0, clientX: x, clientY: y, screenX: x, screenY: y, buttons: type === 'mouseup' ? 0 : 1 }));
    fire('mousedown', x0);
    const steps = 30;
    for (let i = 1; i <= steps; i++) { await sleep(16); fire('mousemove', x0 + (dx * i) / steps); }
    // Still for a moment: the velocity the swipe code measures drops to zero.
    for (let i = 0; i < 6; i++) { await sleep(30); fire('mousemove', x1); }
    fire('mouseup', x1);
    return true;
  };
  // Custom swipe content (e.g. Grand Seiko's "SwipeContent" with Section 1-3):
  // where each section starts, and how far the content has moved now.
  const sections = (contentName) => {
    const w = adFrame();
    if (!w) return null;
    const objs = [...w.document.querySelectorAll('[id^="celtra-object-"]')];
    // The swipe content's name comes from the template's settings (CONTENT_NAME).
    const content = objs.find((e) => (contentName ? e.behavior?.name === contentName : /swipe ?content/i.test(e.behavior?.name || '')));
    const screenEl = visibleScreen(w);
    if (!content || !screenEl) return null;
    const cr = content.getBoundingClientRect(), sr = screenEl.getBoundingClientRect();
    const stops = objs.filter((e) => content.contains(e) && e !== content && /^section\s*\d+$/i.test(e.behavior?.name || ''))
      .map((e) => Math.round(e.getBoundingClientRect().left - cr.left));
    const maxScroll = Math.max(0, cr.width - sr.width);
    const sorted = [...new Set([0, ...stops.map((x) => Math.min(x, maxScroll)), maxScroll])].sort((a, b) => a - b);
    // Stops closer than a quarter screen apart are one place (Seiko reports a
    // "Section 3" 47 px after Section 2); the end of the content always stays.
    const uniq = [];
    for (const x of sorted) {
      if (!uniq.length || x - uniq[uniq.length - 1] >= sr.width / 4) uniq.push(x);
      else if (x === maxScroll) uniq[uniq.length - 1] = x;
    }
    return { stops: uniq, at: Math.round(sr.left - cr.left), width: sr.width };
  };
  // Swipe one section left or right. Without named sections, drag most of a screen width.
  const swipe = async (dir, contentName) => {
    const sec = sections(contentName);
    if (!sec) return dragBy(dir === 'left' ? -0.8 * (visibleScreen(adFrame())?.getBoundingClientRect().width || 300) : 0.8 * (visibleScreen(adFrame())?.getBoundingClientRect().width || 300));
    const next = dir === 'left' ? sec.stops.find((x) => x > sec.at + 4) : [...sec.stops].reverse().find((x) => x < sec.at - 4);
    if (next == null) return true; // already at the end
    // A drag longer than the screen goes in parts.
    let left = sec.at - next;
    while (Math.abs(left) > 1) {
      const part = Math.sign(left) * Math.min(Math.abs(left), sec.width * 0.8);
      await dragBy(part);
      left -= part;
    }
    return true;
  };
  // Is this element horizontally inside the ad's visible area?
  const inView = (el) => {
    const r = el.getBoundingClientRect(), vw = el.ownerDocument.defaultView.innerWidth;
    return r.width > 0 && r.left > -r.width / 2 && r.right < vw + r.width / 2;
  };

  // Scroll only the replay page itself. scrollIntoView would also scroll the
  // catalog page around the preview, so the panel jumps on every run.
  const showInFrame = (node) => { if (node) window.scrollTo({ top: node.getBoundingClientRect().top + window.scrollY, behavior: 'instant' }); };

  // A gallery row swipes the gallery itself (next card, or straight to a card),
  // so its own item-in-view triggers fire as they would for a viewer.
  const run = async (id, trigger, galleryId, itemIndex, contentName) => {
    if (trigger === 'swipe-left' || trigger === 'swipe-right') {
      const reply = (ok, note) => { try { parent.postMessage({ type: 'rp-run-result', id, ok, note }, '*'); } catch {} };
      const adEl = document.querySelector('.ad-placeholder');
      if (adEl) { showInFrame(adEl); await sleep(300); }
      const ok = await swipe(trigger === 'swipe-right' ? 'right' : 'left', contentName);
      return reply(ok, ok ? '' : 'The ad has not loaded yet.');
    }
    // Script-driven hotspots (Mobkoi's Hotspot Reactive Touch): press over the
    // hotspot and hold, the way a viewer would. The script listens for touch on
    // phones and for mouse hover elsewhere, so both are sent.
    if (trigger === 'reveal') {
      const reply = (ok, note) => { try { parent.postMessage({ type: 'rp-run-result', id, ok, note }, '*'); } catch {} };
      showInFrame(document.querySelector('.ad-placeholder'));
      await sleep(300);
      // The hotspots often become active only after the ad's intro animation:
      // wait (up to 6 s) until this one has a size on screen.
      let el = null, r = null;
      for (let i = 0; i < 45; i++) {
        found.delete(id);
        el = findEl(id);
        r = el && el.getBoundingClientRect();
        if (r && r.width > 2 && r.height > 2) break;
        await sleep(200);
      }
      if (!el || !(r.width > 2)) return reply(false, 'This hotspot did not appear within 9 seconds. Let the ad finish its intro, then try again.');
      const w = el.ownerDocument.defaultView;
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      focus = id;
      const touch = (type, x, y) => {
        try {
          const t = new w.Touch({ identifier: 1, target: el, clientX: x, clientY: y, pageX: x, pageY: y });
          (type === 'touchmove' ? w.document : el).dispatchEvent(new w.TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [t], targetTouches: type === 'touchend' ? [] : [t], changedTouches: [t] }));
        } catch {}
      };
      const mouse = (x, y) => el.dispatchEvent(new w.MouseEvent('mousemove', { bubbles: true, cancelable: true, view: w, clientX: x, clientY: y }));
      touch('touchstart', cx, cy);
      for (let i = 0; i < 40; i++) { const dx = Math.sin(i / 6) * r.width * 0.15; touch('touchmove', cx + dx, cy); mouse(cx + dx, cy); await sleep(40); }
      touch('touchend', cx, cy);
      setTimeout(() => { if (String(focus) === String(id)) focus = null; }, 800);
      return reply(true, '');
    }
    // A gallery sitting in a section that is off to the side: swipe the ad
    // across (as a viewer would) until the gallery is in view, then move it on.
    if (galleryId != null) {
      const g = findEl(galleryId);
      if (g && !inView(g)) {
        showInFrame(document.querySelector('.ad-placeholder'));
        await sleep(300);
        for (let i = 0; i < 4 && !inView(g); i++) { await swipe(g.getBoundingClientRect().left < 0 ? 'right' : 'left'); await sleep(900); }
      }
    }
    const reply = (ok, note) => { try { parent.postMessage({ type: 'rp-run-result', id, ok, note }, '*'); } catch {} };
    const gEl = galleryId != null ? findEl(galleryId) : null;
    const el = gEl || findEl(id);
    const obj = el && el.behavior;
    const isGallery = gEl && obj && typeof obj.goToItem === 'function';
    if (!obj || (!isGallery && typeof obj.fireTriggers !== 'function')) return reply(false, 'The ad has not loaded this part yet. Scroll the ad into view, or open the section it sits in, and try again.');
    // Bring the ad into view first, so the result can be seen.
    if (!place(el)) {
      let w = el.ownerDocument.defaultView, fe = null;
      while (w && w !== window) { fe = w.frameElement; w = w.parent; }
      showInFrame(document.querySelector('.ad-placeholder') || fe);
    }
    focus = id;
    setTimeout(() => {
      try {
        if (isGallery) {
          if (itemIndex === 'next' || itemIndex == null) obj.nextItem();
          else obj.goToItem(Number(itemIndex));
        } else obj.fireTriggers(trigger);
        reply(true, !place(el) ? 'It ran, but this part is not on screen. It may sit in a section or screen that is closed.' : '');
      }
      catch (err) { reply(false, String(err && err.message || err).slice(0, 140)); }
      setTimeout(() => { if (String(focus) === String(id)) focus = null; }, 1500);
    }, place(el) ? 0 : 400);
  };

  // "Ad scrolls into view" (Celtra's enterView): offline, Celtra's viewability
  // signal does not reach the ad, so intros that wait for it never play (Bulgari's
  // hotspots stay hidden). When a screen is at least half on screen, fire its
  // enterView triggers once, as Celtra would. The creative's own "run once"
  // rules stop it running twice if Celtra fires it as well.
  const viewed = new WeakSet();
  setInterval(() => {
    const w = adFrame();
    if (!w) return;
    const screens = new Set();
    for (const el of w.document.querySelectorAll('[id^="celtra-object-"]')) { const sc = el.behavior?.parentScreen; if (sc) screens.add(sc); }
    for (const sc of screens) {
      if (viewed.has(sc) || !(sc.triggers || []).some((t) => t.type === 'enterView') || typeof sc.fireTriggers !== 'function') continue;
      const node = sc.node;
      if (!node) continue;
      const full = node.getBoundingClientRect();
      const seen = place(node);
      if (!seen || full.width * full.height === 0 || (seen.w * seen.h) / (full.width * full.height) < 0.5) continue;
      viewed.add(sc);
      try { sc.fireTriggers('enterView'); tell('event', `Ad scrolls into view · ${sc.name || sc.title || 'screen'}`, 'Fired by the replay, as Celtra would on a live page'); console.log('[replay] fired "Ad scrolls into view" for screen', sc.name || sc.title || ''); } catch {}
    }
  }, 400);

  window.addEventListener('DOMContentLoaded', () => show('Offline replay', 'Click-throughs and trackers are shown here, not sent.', 'event', 4000));
})();
