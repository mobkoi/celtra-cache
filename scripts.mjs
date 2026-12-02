// Custom code inside a creative, read from its saved recording (the compiled
// web.js), with no Celtra request. Each script is tagged with the Mobkoi
// template it comes from, recognised from the code itself, so interactions
// built in custom code can be described and replayed the same way for every
// creative built on that template.
//
//   node scripts.mjs --backfill     save scripts for every creative with a recording
//   node scripts.mjs <creativeId>   save (and print a summary of) one creative's scripts
import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { openDb } from './db.mjs';

// The creative's JSON sits in web.js as a string literal, so its own strings
// are escaped twice. Each script looks like
//   \"localId\":N,\"language\":\"javascript\",\"lockedInBuilder\":false,\"code\":\"...\"}
const SCRIPT_RE = /\\"localId\\":(\d+),\\"language\\":\\"(\w+)\\",\\"lockedInBuilder\\":\w+,\\"code\\":\\"((?:[^"\\]|\\.)*?)\\"\}/g;

export function scriptsFromBundle(bundle) {
  const out = [];
  for (const m of bundle.matchAll(SCRIPT_RE)) {
    let code;
    try { code = JSON.parse(`"${JSON.parse(`"${m[3]}"`)}"`); } catch { continue; }
    if (!code.trim()) continue;
    out.push({ localId: Number(m[1]), language: m[2], code, template: templateOf(code) });
  }
  return out;
}

// Known Mobkoi templates, recognised from their code. Add new ones here.
export const TEMPLATES = [
  { key: 'hotspot-reactive-touch', name: 'Hotspot Reactive Touch', test: (c) => /hotspot-reactive-touch/i.test(c) || (/options\s*=\s*\{[\s\S]*hotspots\s*:/.test(c) && /followFinger/.test(c)) },
  { key: 'custom-swipe', name: 'Custom swipe between sections', test: (c) => /class\s+TouchSwipeDetector/.test(c) },
  { key: 'custom-video-controls', name: 'Custom video controls', test: (c) => /custom-video-controls/i.test(c) || /mbkVidController|VideoController/.test(c) },
  { key: 'scroll-controller', name: 'Scroll controller', test: (c) => /\[MOBKOI\]\[ScrollController\]/.test(c) },
];
export function templateOf(code) {
  return TEMPLATES.find((t) => t.test(code))?.key || null;
}
export const templateName = (key) => TEMPLATES.find((t) => t.key === key)?.name || key;

// Settings read from a template's own options, so the description and the
// replay follow what the script really does.
export function templateSettings(s) {
  if (s.template === 'hotspot-reactive-touch') {
    const block = (s.code.match(/hotspots\s*:\s*\{([\s\S]*?)\}/) || [])[1] || '';
    const hotspots = [...block.matchAll(/(\w+)\s*:\s*\[\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*\]/g)].map((m) => ({ hotspot: m[1], image: m[2], cta: m[3] }));
    const bool = (k) => (s.code.match(new RegExp(`${k}\\s*:\\s*(true|false)`)) || [])[1] === 'true';
    return { hotspots, stickyImage: bool('stickyImage'), video: bool('video') };
  }
  if (s.template === 'custom-swipe') {
    const str = (k) => (s.code.match(new RegExp(`${k}\\s*=\\s*["']([^"']+)["']`)) || [])[1] || null;
    const num = (k) => Number((s.code.match(new RegExp(`${k}\\s*=\\s*(\\d+)`)) || [])[1]) || null;
    return { container: str('CONTAINER_NAME'), content: str('CONTENT_NAME'), sections: num('NUMBER_OF_SECTIONS') };
  }
  return {};
}

export function saveScripts(db, id, scripts) {
  db.exec(`CREATE TABLE IF NOT EXISTS creative_scripts (
    creative_id TEXT NOT NULL REFERENCES creatives(id), local_id INTEGER NOT NULL, language TEXT, template TEXT, code TEXT,
    PRIMARY KEY (creative_id, local_id))`);
  const ins = db.prepare('INSERT INTO creative_scripts (creative_id, local_id, language, template, code) VALUES (?, ?, ?, ?, ?)');
  db.transaction(() => {
    db.prepare('DELETE FROM creative_scripts WHERE creative_id = ?').run(id);
    for (const s of scripts) ins.run(id, s.localId, s.language, s.template, s.code);
  })();
}

export function loadScripts(db, id) {
  try { return db.prepare('SELECT local_id localId, language, template, code FROM creative_scripts WHERE creative_id = ?').all(id); }
  catch { return []; }
}

export async function scriptsFromRecording(id) {
  const har = `captures/${id}/session.har`;
  if (!existsSync(har)) return null;
  const entries = JSON.parse(await readFile(har, 'utf8')).log.entries;
  const e = entries.find((x) => /\/compiled\/web\.js/.test(x.request.url));
  if (!e) return [];
  const t = e.response.content.text || '';
  return scriptsFromBundle(e.response.content.encoding === 'base64' ? Buffer.from(t, 'base64').toString() : t);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = openDb();
  const ids = process.argv.includes('--backfill') ? (await readdir('captures')).filter((d) => existsSync(`captures/${d}/session.har`)) : process.argv.slice(2);
  for (const id of ids) {
    const scripts = await scriptsFromRecording(id);
    if (!scripts) { console.log(`${id}  no recording`); continue; }
    if (db.prepare('SELECT 1 FROM creatives WHERE id = ?').get(id)) saveScripts(db, id, scripts);
    const tpl = [...new Set(scripts.map((s) => s.template).filter(Boolean))].map(templateName);
    console.log(`${id}  ${scripts.length} scripts${tpl.length ? `  templates: ${tpl.join(', ')}` : ''}`);
  }
}
