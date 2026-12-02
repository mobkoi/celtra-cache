// Replay a recorded Celtra creative with no network access.
// Every request is answered from the HAR file. DNS is disabled in the browser,
// so anything missing from the HAR fails instead of reaching Celtra.
// Usage: node replay.mjs <creativeId>
import { chromium, devices } from 'playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { script, pressAndHold, launchOptions } from './session.mjs';
import { openDb, addReplay } from './db.mjs';

const id = process.argv[2] || '0382d1e9';
const dir = `captures/${id}`;
await mkdir(`${dir}/replay`, { recursive: true });

// Index the recording by exact URL, and by URL without its query string.
// Some URLs carry a timestamp or time zone, so they never repeat exactly.
const har = JSON.parse(await readFile(`${dir}/session.har`, 'utf8'));
const exact = new Map();
const byPath = new Map();
const noQuery = (u) => u.split('?')[0];
for (const e of har.log.entries) {
  if (e.response.status === 0) continue;
  exact.set(e.request.url, e);
  if (!byPath.has(noQuery(e.request.url))) byPath.set(noQuery(e.request.url), e);
}

const opts = launchOptions();
const browser = await chromium.launch({
  ...opts,
  args: [...opts.args, '--host-resolver-rules=MAP * ~NOTFOUND'],
});
const context = await browser.newContext({ ...devices['iPhone 13'] });

const log = { exact: 0, pathMatch: [], missing: [] };
const short = (u) => u.replace(/[0-9a-f]{32,}/g, '<hash>').slice(0, 140);

await context.route('**/*', async (route) => {
  const url = route.request().url();
  let entry = exact.get(url);
  if (entry) log.exact++;
  else if ((entry = byPath.get(noQuery(url)))) log.pathMatch.push(short(url));
  if (!entry) {
    log.missing.push(short(url));
    return route.abort();
  }
  const { content, status, headers } = entry.response;
  const body = content.text
    ? Buffer.from(content.text, content.encoding === 'base64' ? 'base64' : 'utf8')
    : Buffer.alloc(0);
  const keep = headers.filter((h) => !/^(content-encoding|content-length|transfer-encoding)$/i.test(h.name));
  await route.fulfill({
    status,
    headers: Object.fromEntries(keep.map((h) => [h.name, h.value])),
    body,
  });
});

const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

await script(page, id, `${dir}/replay`);

// --explore: press the two left hotspots, which the recording never touched,
// to check that interactions outside the recorded session also work offline.
if (process.argv.includes('--explore')) {
  await page.evaluate(() => window.scrollTo(0, 990));
  await page.waitForTimeout(1500);
  await pressAndHold(page, 88, 225, 2500);
  await page.screenshot({ path: `${dir}/replay/06-explore-left-top.png`, scale: 'css' });
  await page.waitForTimeout(1500);
  await pressAndHold(page, 85, 420, 2500);
  await page.screenshot({ path: `${dir}/replay/07-explore-left-bottom.png`, scale: 'css' });
}
await browser.close();

const report = { servedExact: log.exact, servedByPath: log.pathMatch, missing: log.missing, pageErrors: errors };
await writeFile(`${dir}/replay/report.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));

addReplay(openDb(), id, { served: log.exact + log.pathMatch.length, missing: log.missing, pageErrors: errors });
