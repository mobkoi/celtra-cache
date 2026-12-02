// The same scripted session runs when recording and when replaying,
// so the replay asks for the same requests the recording saved.

export const previewUrl = (id) =>
  `https://preview-sandbox.celtra.com/preview/${id}/frame?rp.standalonePreview=1`;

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

  // Scroll down in steps so the interscroller reveals itself as it would on a phone.
  for (const y of [300, 600, 800, 990]) await scrollTo(y, 500);
  await page.waitForTimeout(1500);
  await shot('02-ad-in-view');

  // Press and hold the top hotspot, then a second one.
  await pressAndHold(page, 212, 153, 2500);
  await shot('03-hotspot-1-held');
  await page.waitForTimeout(1500);
  await pressAndHold(page, 293, 297, 2500);
  await shot('04-hotspot-2-held');
  await page.waitForTimeout(1500);

  // Scroll on past the ad.
  for (const y of [1150, 1320, 1600]) await scrollTo(y, 600);
  await shot('05-scrolled-past');
}
