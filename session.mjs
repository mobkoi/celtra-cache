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
}

// Installed Google Chrome, not Playwright's bundled Chromium, because only
// Chrome plays H.264 video. Autoplay is allowed so videos start as on a phone.
export const launchOptions = () => ({
  channel: 'chrome',
  args: ['--autoplay-policy=no-user-gesture-required'],
});
