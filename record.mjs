// Record a Celtra creative's preview into a HAR file, with screenshots.
// The new recording goes to captures/<id>/next/ (see captures.mjs). It only
// replaces the current copy once replay.mjs has checked it offline.
// Usage: node record.mjs <creativeId>, then node replay.mjs <creativeId>
import { chromium, devices } from 'playwright';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { script, launchOptions } from './session.mjs';
import { stagingDir } from './captures.mjs';

const id = process.argv[2] || '0382d1e9';
const dir = stagingDir(id);
await rm(dir, { recursive: true, force: true }); // a recording left by an interrupted run
await mkdir(`${dir}/record`, { recursive: true });

const browser = await chromium.launch(launchOptions());
const context = await browser.newContext({
  ...devices['iPhone 13'],
  recordHar: { path: `${dir}/session.har`, content: 'embed', mode: 'full' },
});
const page = await context.newPage();

// Never send tracking events, and never follow a click-through:
// requests to tracking hosts and from any popup are aborted, and popups are closed.
const TRACKING = /(^|\.)(track\.celtra\.com|google-analytics\.com|analytics\.google\.com|doubleclick\.net|googletagmanager\.com)$/;
const blocked = [];
await context.route('**/*', (route) => {
  const req = route.request();
  const host = new URL(req.url()).host;
  let fromPopup = false;
  try { fromPopup = req.frame().page() !== page; } catch { fromPopup = true; }
  if (fromPopup || TRACKING.test(host)) {
    blocked.push(`${fromPopup ? 'popup' : 'tracking'} ${host}`);
    return route.abort();
  }
  return route.continue();
});
context.on('page', (p) => { if (p !== page) p.close().catch(() => {}); });

const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

const hosts = {};
page.on('request', (r) => {
  const h = new URL(r.url()).host;
  hosts[h] = (hosts[h] || 0) + 1;
});

const result = await script(page, id, `${dir}/record`);
await context.close(); // flushes the HAR
await browser.close();

await writeFile(`${dir}/record/hosts.json`, JSON.stringify(hosts, null, 2));
await writeFile(`${dir}/record/result.json`, JSON.stringify({ ...result, hosts, blocked, pageErrors }, null, 2));
console.log('Recorded', id, 'requests by host:', hosts, 'blocked:', blocked, 'pageErrors:', pageErrors);
console.log(`Saved to ${dir}. Run replay.mjs ${id} to check it and keep it.`);
