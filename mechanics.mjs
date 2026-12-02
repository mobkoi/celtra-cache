// What a creative does for the viewer, read from its Celtra object tree
// (the same tree clickpoints.mjs reads): swipeable galleries, custom-code
// widgets, video, and every trigger described by its effect inside the
// creative ("Tap: shows Panel 1, plays scene Instructions"). Tracking labels
// are kept only as secondary context; leaving the ad is a click-through.

// Celtra containers that hold swipeable or rotating items.
const GALLERIES = new Set(['Stack', 'Carousel', 'Gallery', 'GalleryGroup', 'Slider', 'Cube', 'Flipbook', 'Coverflow', 'Wheel', 'Scroller', 'Swiper', 'Rotator']);
const WRAPPERS = new Set(['runInSequence', 'runInParallel', 'runNTimes']);
const TRACKING = new Set(['trackCustomEvent', 'trackEvent', 'firePixel', 'fireTrackingPixel']);

const TRIGGERS = {
  tap: 'Tap', doubleTap: 'Double tap', longPress: 'Press and hold', swipe: 'Swipe', swipeLeft: 'Swipe left', swipeRight: 'Swipe right',
  swipeUp: 'Swipe up', swipeDown: 'Swipe down', drag: 'Drag', dragEnd: 'Drop', shake: 'Shake', tilt: 'Tilt', itemFocus: 'Card comes into view',
  appear: 'Screen appears', beforeAppear: 'Before the screen appears', enterView: 'Ad scrolls into view', exitView: 'Ad scrolls out of view',
  videoComplete: 'Video ends', videoPause: 'Video paused', videoPlay: 'Video starts', videoCuepoint: 'Video reaches a cue point',
  sceneComplete: 'Animation ends', timer: 'After a delay', countdownComplete: 'Countdown ends',
};
// Triggers a viewer sets off. The rest happen on their own.
const USER = new Set(['tap', 'doubleTap', 'longPress', 'swipe', 'swipeLeft', 'swipeRight', 'swipeUp', 'swipeDown', 'drag', 'dragEnd', 'shake', 'tilt', 'itemFocus']);

export const triggerLabel = (t) => TRIGGERS[t] || String(t || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());

function index(units) {
  const names = new Map();
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(walk);
    if (n.localId != null && (n.name || n.title)) names.set(String(n.localId), n.name || n.title);
    for (const v of Object.values(n)) if (v && typeof v === 'object') walk(v);
  };
  walk(units);
  return names;
}

// The actions a trigger runs, flattened, each described in plain words.
function effects(inv, names, acc = []) {
  if (!inv || typeof inv !== 'object') return acc;
  if (inv.clazz === 'ActionInvocation' && !inv.disabled) {
    const a = inv.args || {};
    const target = a.target != null ? names.get(String(a.target)) || `object ${a.target}` : null;
    const m = inv.method;
    if (!WRAPPERS.has(m) && !TRACKING.has(m)) {
      const text = {
        show: target && `shows ${target}`, hide: target && `hides ${target}`, toggle: target && `shows or hides ${target}`,
        playScene: target ? `plays animation “${target}”` : 'plays an animation', stopScene: target && `stops animation “${target}”`,
        play: target && `plays ${target}${a.startMuted === false ? ' with sound' : ''}`, pause: target && `pauses ${target}`,
        mute: target && `mutes ${target}`, unmute: target && `turns on sound for ${target}`, seek: target && `jumps ${target}`,
        goToScreen: `goes to screen ${target || ''}`.trim(), showScreen: `goes to screen ${target || ''}`.trim(),
        nextItem: target ? `next card in ${target}` : 'next card', previousItem: target ? `previous card in ${target}` : 'previous card',
        goToItem: target ? `goes to a card in ${target}` : 'goes to a card',
        executeJavascript: `runs script “${String(a.name || 'custom').replace(/ copy( \d+)?$/, '')}”`,
        goToURL: 'opens a web page', sleep: null, close: 'closes the ad', expand: 'expands the ad', collapse: 'collapses the ad',
      }[m];
      const t = text === undefined ? m.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase() : text;
      if (t) acc.push(t);
    }
  }
  for (const v of Object.values(inv.args || {})) {
    if (Array.isArray(v)) v.forEach((x) => effects(x, names, acc));
    else if (v && typeof v === 'object' && v.clazz === 'ActionInvocation') effects(v, names, acc);
  }
  return acc;
}

function tracked(inv, acc = []) {
  if (!inv || typeof inv !== 'object') return acc;
  if (inv.clazz === 'ActionInvocation' && inv.method === 'trackCustomEvent' && inv.args?.name) acc.push(inv.args.name);
  if (inv.clazz === 'ActionInvocation' && inv.method === 'goToURL' && inv.args?.reportLabel) acc.push(inv.args.reportLabel);
  for (const v of Object.values(inv.args || {})) {
    if (Array.isArray(v)) v.forEach((x) => tracked(x, acc));
    else if (v && typeof v === 'object' && v.clazz === 'ActionInvocation') tracked(v, acc);
  }
  return acc;
}

// Where an object sits, as the nearest meaningful container names
// ("Section 2 › Cards"), skipping Celtra's generic "Container" wrappers.
const where = (path) => path.filter((p) => p && !/^(Container|Group|Nested ?Container|SwipeContent|SwipeContainer)$/i.test(p)).slice(-1).join('');
// Measurement plumbing (billing points, CPX measure), not something the viewer sees.
const MEASURE = /\b(cpx|billing|measure|tracking|pixel)\b|^mbkBilling/i;
// "shows A; hides B; hides C" reads better as "shows A (hides 2 others)".
const tidy = (fx) => {
  const shows = fx.filter((x) => x.startsWith('shows ')), hides = fx.filter((x) => x.startsWith('hides '));
  if (shows.length !== 1 || hides.length < 2) return fx;
  return [`${shows[0]} (hides ${hides.length} others)`, ...fx.filter((x) => !x.startsWith('shows ') && !x.startsWith('hides '))];
};

export function extractMechanics(units) {
  const names = index(units);
  const components = [], actions = [];
  const walk = (n, path, screen, gallery) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach((x) => walk(x, path, screen, gallery));
    let here = path, scr = screen, gal = gallery;
    if (n.clazz === 'Screen') { scr = n.title || n.name || 'Screen'; here = []; }
    else if (n.clazz && n.name) here = [...path, n.name];

    if (n.clazz && GALLERIES.has(n.clazz)) {
      const items = (n.content || n.items || []).filter((x) => x && typeof x === 'object').map((x, i) => ({ id: x.localId, name: x.name || `Item ${i + 1}`, index: i }));
      const auto = n.autoAnimate ? `moves on by itself every ${Math.round((n.autoAnimatePause || 0) / 100) / 10} s${n.autoAnimateUserInteraction === false ? '' : ', stops when touched'}` : '';
      components.push({
        kind: 'gallery', id: n.localId, clazz: n.clazz, name: n.name, where: where(path), screen: scr, items,
        detail: [`${n.clazz === 'Stack' ? 'Card stack' : n.clazz} of ${items.length}`, 'swipeable', auto, n.loop ? 'loops' : ''].filter(Boolean).join(', '),
      });
      gal = { id: n.localId, name: n.name, items };
    } else if (n.clazz === 'CustomCode' && !MEASURE.test(`${n.name} ${path.join(' ')}`)) {
      components.push({ kind: 'custom-code', id: n.localId, clazz: n.clazz, name: n.name, where: where(path), screen: scr, detail: 'Custom code widget' });
    } else if (n.clazz === 'Video') {
      components.push({
        kind: 'video', id: n.localId, clazz: n.clazz, name: n.name, where: where(path), screen: scr,
        detail: [n.autoplay ? 'plays by itself' : 'plays on tap', n.muted ? 'muted at start' : 'with sound', n.loop ? 'loops' : '', n.controlsMode === 'never' ? 'no controls' : ''].filter(Boolean).join(', '),
      });
    }

    for (const trg of n.triggers || []) {
      const fx = tidy([...new Set(effects(trg.onFire, names))]);
      const labels = [...new Set(tracked(trg.onFire))];
      const leaves = fx.includes('opens a web page');
      if (!fx.length || MEASURE.test(`${n.name} ${path.join(' ')}`)) continue;
      // A card in a gallery: its position, so the viewer can swipe straight to it.
      const item = gal && gal.items.find((it) => String(it.id) === String(n.localId));
      actions.push({
        id: n.localId, name: n.name || n.clazz, clazz: n.clazz, trigger: trg.type, when: triggerLabel(trg.type),
        user: USER.has(trg.type), leaves, does: fx.filter((x) => x !== 'opens a web page'), labels,
        where: where(path), screen: scr, gallery: item ? { id: gal.id, index: item.index, of: gal.items.length } : null,
      });
    }
    for (const [k, v] of Object.entries(n)) if (k !== 'triggers' && v && typeof v === 'object') walk(v, here, scr, gal);
  };
  walk(units, [], null, null);
  return { components, actions };
}
