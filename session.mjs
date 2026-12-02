// The same scripted session runs when recording and when replaying,
// so the replay asks for the same requests the recording saved.

export const previewUrl = (id) =>
  `https://preview-sandbox.celtra.com/preview/${id}/frame?rp.standalonePreview=1`;

// Taps per creative, in viewport coordinates once the ad is in view.
// hold is how long the finger stays down, in milliseconds.
// A creative with no entry is only scrolled through.
export const TAPS = {
  // Bulgari - Holiday Q426 - MISCRL - Hotspots - Reactive Touch
  '0382d1e9': [
    { name: 'hotspot-top', x: 212, y: 153, hold: 2500 },
    { name: 'hotspot-right', x: 293, y: 297, hold: 2500 },
  ],
  // Grand Seiko - Winter Dials - MISCRL - Tabs
  'c57f6d45': [
    { name: 'play-video', x: 147, y: 271 },
    { name: 'video-playing', wait: 5000 },
    { name: 'swipe-1', swipe: [[250, 330], [20, 330]] },
    { name: 'swipe-2', swipe: [[250, 330], [20, 330]] },
    { name: 'swipe-3', swipe: [[250, 330], [20, 330]] },
  ],
};

// Horizontal swipe with touch events, in a few steps so carousels register it.
export async function swipe(page, [x1, y1], [x2, y2]) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x1, y: y1, id: 1 }] });
  for (let i = 1; i <= 8; i++) {
    const x = x1 + ((x2 - x1) * i) / 8;
    const y = y1 + ((y2 - y1) * i) / 8;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y, id: 1 }] });
    await page.waitForTimeout(25);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

// Touch press and hold, sent through the Chrome DevTools Protocol so the
// creative receives real touch events.
export async function pressAndHold(page, x, y, ms) {
  const cdp = await page.context().newCDPSession(page);
  const point = [{ x, y, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point });
  await page.waitForTimeout(ms);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

export async function script(page, id, shotsDir) {
  const shot = (name) => page.screenshot({ path: `${shotsDir}/${name}.png`, scale: 'css' });
  const scrollTo = async (y, wait = 900) => {
    await page.evaluate((y) => window.scrollTo(0, y), y);
    await page.waitForTimeout(wait);
  };

  // Keep the compiled creative's source, to read its file list at the end.
  let bundle = '';
  const onResponse = async (r) => {
    if (/\/api\/creatives\/[^/]+\/compiled\/web\.js/.test(r.url())) bundle = await r.text().catch(() => '');
  };
  page.on('response', onResponse);

  await page.goto(previewUrl(id), { waitUntil: 'load' });
  await page.waitForTimeout(4000);
  await shot('01-page-top');

  // Find the ad on the mock publisher page, just below the advertisement label.
  const adTop = await page.evaluate(() => {
    const el = document.querySelector('.celtra-ad-v3, .celtra-ad-inline-host');
    return el ? Math.round(el.getBoundingClientRect().top + window.scrollY) : 1095;
  });
  const inView = Math.max(0, adTop - 105);

  // Scroll down in steps so the interscroller reveals itself as it would on a phone.
  for (const f of [0.3, 0.55, 0.75, 1]) await scrollTo(Math.round(inView * f), 500);
  await page.waitForTimeout(2500);
  await shot('02-ad-in-view');

  let n = 3;
  for (const t of TAPS[id] || []) {
    if (t.swipe) await swipe(page, ...t.swipe);
    else if (t.x !== undefined) await pressAndHold(page, t.x, t.y, t.hold ?? 100);
    await page.waitForTimeout(t.wait ?? (t.hold ? 0 : 1500));
    await shot(`${String(n++).padStart(2, '0')}-${t.name}`);
    await page.waitForTimeout(1500);
  }

  // Let any video play for a while, then scroll on past the ad.
  await page.waitForTimeout(4000);
  await shot(`${String(n++).padStart(2, '0')}-after-wait`);
  for (const d of [160, 330, 610]) await scrollTo(inView + d, 600);
  await shot(`${String(n++).padStart(2, '0')}-scrolled-past`);

  // Fetch every file the creative references that the session did not reach,
  // at full size, so a replay never misses an asset behind an interaction.
  page.off('response', onResponse);
  const files = referencedFiles(bundle);
  const result = await page.evaluate(async (files) => {
    // Requests made inside the ad's frames count too.
    const walk = (w) => {
      let names = [];
      try {
        names = w.performance.getEntriesByType('resource').map((e) => e.name);
        for (let i = 0; i < w.frames.length; i++) names = names.concat(walk(w.frames[i]));
      } catch {}
      return names;
    };
    // Only an untransformed download of the original counts as loaded. Resized
    // images (?transform=...) and video streams (/videoStream/) are not the original.
    const originals = new Set(walk(window)
      .map((u) => (u.match(/\/api\/blobs\/([0-9a-f]{64})\/[^?]*$/) || [])[1])
      .filter(Boolean));
    const out = { alreadyLoaded: 0, fetched: 0, failed: [] };
    for (const f of files) {
      if (originals.has(f.hash)) { out.alreadyLoaded++; continue; }
      const url = `https://cache-ssl.celtra.com/api/blobs/${f.hash}/${encodeURIComponent(f.name)}`;
      try { const r = await fetch(url); await r.arrayBuffer(); r.ok ? out.fetched++ : out.failed.push(f.name); }
      catch { out.failed.push(f.name); }
    }
    return out;
  }, files);
  console.log(`Referenced files: ${files.length}. Loaded by the session: ${result.alreadyLoaded}. Fetched: ${result.fetched}. Failed: ${result.failed.length ? result.failed.join(', ') : 0}`);
  return { referencedFiles: files.length, ...result };
}

// Full file records from the compiled creative: its first "files" array of
// {"clazz":"File", name, blobHash, isAsset, meta:{size, contentType, width, height}}.
// The creative is stored as escaped JSON inside a JavaScript string.
export function filesFromBundle(bundle) {
  const start = bundle.indexOf('\\"files\\":[{\\"clazz\\":\\"File\\"');
  if (start < 0) return [];
  let i = bundle.indexOf('[', start), depth = 0, end = -1;
  for (let k = i; k < bundle.length; k++) {
    const ch = bundle[k];
    if (ch === '[' || ch === '{') depth++;
    else if (ch === ']' || ch === '}') { depth--; if (depth === 0) { end = k; break; } }
  }
  if (end < 0) return [];
  const escaped = bundle.slice(i, end + 1);
  let list;
  try { list = JSON.parse(JSON.parse(`"${escaped}"`)); } catch { return []; }
  const refs = referencedIds(bundle);
  return list.filter((f) => f.clazz === 'File').map((f) => ({
    name: f.name, blobHash: f.blobHash, isAsset: f.isAsset,
    type: (f.meta?.contentType || '').split('/')[0] || null,
    size: f.meta?.size ?? null, width: f.meta?.width ?? null, height: f.meta?.height ?? null,
    duration: f.meta?.duration ?? null, hasAudio: f.meta?.hasAudio ?? null,
    // Used when any element of the creative points to this file's localId
    // (fileLocalId, videoLocalId, pictureLocalId, playIconLocalId and so on).
    // Files nothing points to are leftovers, often from the template it was copied from.
    used: refs.has(String(f.localId)),
  }));
}

// Every localId some element points to, e.g. "fileLocalId":10157.
// ("localId" itself, on the file records, does not match: it needs a prefix.)
function referencedIds(bundle) {
  const ids = new Set();
  for (const m of bundle.matchAll(/\\"[A-Za-z]+LocalId\\":(\d+)/g)) ids.add(m[1]);
  return ids;
}

// The compiled creative lists its files as {"name": ..., "blobHash": ...}
// inside an escaped JSON string.
export function referencedFiles(bundle) {
  const files = new Map();
  const re = /\\"name\\":\\"([^"\\]+)\\",[^{}]{0,400}?\\"blobHash\\":\\"([0-9a-f]{64})\\"/g;
  for (const m of bundle.matchAll(re)) files.set(m[2], { name: m[1], hash: m[2] });
  return [...files.values()];
}

// Installed Google Chrome, not Playwright's bundled Chromium, because only
// Chrome plays H.264 video. Autoplay is allowed so videos start as on a phone.
export const launchOptions = () => ({
  channel: 'chrome',
  args: ['--autoplay-policy=no-user-gesture-required'],
});
