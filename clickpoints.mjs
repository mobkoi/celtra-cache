// Click points and interactions of a creative, from its Celtra object tree
// (GET /api/creatives/{id}?fields=units, what the Celtra editor works from).
// Every object with a trigger becomes one row: what fires it (tap, swipe,
// item in view...), what it does (opens a URL, logs an event...), its report
// label, and where it sits on its screen as percentages of the screen.

const WRAPPERS = new Set(['runInSequence', 'runInParallel']);

// The actions a trigger runs, flattened out of sequence/parallel wrappers.
function actionsOf(inv, acc = []) {
  if (!inv || typeof inv !== 'object') return acc;
  if (inv.clazz === 'ActionInvocation' && inv.method && !WRAPPERS.has(inv.method) && !inv.disabled) acc.push({ method: inv.method, args: inv.args || {} });
  for (const v of Object.values(inv.args || {})) {
    if (Array.isArray(v)) v.forEach((x) => actionsOf(x, acc));
    else if (v && typeof v === 'object' && v.clazz === 'ActionInvocation') actionsOf(v, acc);
  }
  return acc;
}

// An object's box within its parent, from the first layout.
function boxOf(node) {
  const l = (node.layoutSpecificValues || [])[0];
  if (!l?.size || !l?.position) return null;
  const pct = (s) => (typeof s === 'string' && s.endsWith('%') ? parseFloat(s) : null);
  const b = { left: pct(l.position.left), top: pct(l.position.top), width: pct(l.size.width), height: pct(l.size.height), hidden: !!l.hidden };
  return Object.values(b).slice(0, 4).every((v) => v != null) ? b : null;
}

// Positions are kept as the Celtra editor shows them: the object's box within
// its parent container. Combining them into screen positions would mislead,
// because containers can be wider than the screen and move as the ad is
// swiped or its tabs open.
export function extractClickPoints(units) {
  const rows = [];
  const screens = [];
  const walk = (node, ctx) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach((n) => walk(n, ctx)); return; }
    let here = ctx;
    const box = node.clazz && node.clazz !== 'Screen' ? boxOf(node) : null;
    if (node.clazz === 'Screen') {
      if (!screens.includes(node.localId)) screens.push(node.localId);
      here = { screen: node.name || `Screen ${screens.indexOf(node.localId) + 1}`, parent: null, hidden: false };
    }
    for (const trg of node.triggers || []) {
      const acts = actionsOf(trg.onFire);
      if (!acts.length) continue;
      const url = acts.find((a) => a.method === 'goToURL');
      const event = acts.find((a) => a.method === 'trackCustomEvent');
      rows.push({
        object_local_id: node.localId ?? null,
        object_name: node.name ?? null,
        object_clazz: node.clazz ?? null,
        trigger: trg.type ?? null,
        kind: url ? 'click-through' : event ? 'interaction' : 'behaviour',
        label: url ? url.args.reportLabel ?? null : event ? event.args.name ?? null : null,
        url: url ? url.args.url ?? null : null,
        actions: acts.map((a) => a.method).join(', '),
        screen: here.screen ?? null,
        parent: node.clazz === 'Screen' ? null : here.parent ?? null,
        left: box ? round(box.left) : null,
        top: box ? round(box.top) : null,
        width: box ? round(box.width) : null,
        height: box ? round(box.height) : null,
        hidden_initially: here.hidden || box?.hidden ? 1 : 0,
      });
    }
    // Children of this object see it as their parent container.
    const childCtx = node.clazz && node.clazz !== 'Screen' && node.name
      ? { ...here, parent: `${node.name}`, hidden: here.hidden || !!box?.hidden }
      : here;
    for (const [k, v] of Object.entries(node)) if (k !== 'triggers' && k !== 'layoutSpecificValues' && v && typeof v === 'object') walk(v, childCtx);
  };
  walk(units, { screen: null, parent: null, hidden: false });
  return rows;
}

const round = (n) => Math.round(n * 10) / 10;

// Normalise a label so Celtra's report label ("clickSiteImg9-Panel2") and the
// reporting name in Cube ("Image 9 - Panel 2") can be matched.
export function labelKey(s) {
  return String(s || '').toLowerCase()
    .replace(/^click\s*site|^click/, '')
    .replace(/\bimage\b|image/g, 'img')
    .replace(/[^a-z0-9]/g, '');
}
