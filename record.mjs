// Record a Celtra creative's preview into a HAR file, with screenshots.
// Usage: node record.mjs <creativeId>
import { chromium, devices } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { script } from './session.mjs';

const id = process.argv[2] || '0382d1e9';
const dir = `captures/${id}`;
await mkdir(`${dir}/record`, { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({
  ...devices['iPhone 13'],
  recordHar: { path: `${dir}/session.har`, content: 'embed', mode: 'full' },
});
const page = await context.newPage();

const hosts = {};
page.on('request', (r) => {
  const h = new URL(r.url()).host;
  hosts[h] = (hosts[h] || 0) + 1;
});

await script(page, id, `${dir}/record`);
await context.close(); // flushes the HAR
await browser.close();

await writeFile(`${dir}/record/hosts.json`, JSON.stringify(hosts, null, 2));
console.log('Recorded', id, 'requests by host:', hosts);
