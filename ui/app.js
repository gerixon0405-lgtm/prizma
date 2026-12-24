'use strict';
// ---------------------------------------------------------------- helpers
const $ = (q, r = document) => r.querySelector(q), $$ = (q, r = document) => [...r.querySelectorAll(q)];
const send = (c, o) => window.native?.(JSON.stringify({ c, ...o }));
/** h('div.cls#id', {props, onclick}, ...children): text always goes in as text, never as HTML. */
function h(sel, props, ...kids) {
  const [, tag, rest] = sel.match(/^(\w+)(.*)$/), e = document.createElement(tag);
  for (const m of rest.match(/[.#][\w-]+/g) || []) m[0] === '#' ? e.id = m.slice(1) : e.classList.add(m.slice(1));
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null) continue;
    if (k === 'style') e.style.cssText = v; else if (/^(title|placeholder|aria-label)$/.test(k)) e.setAttribute(k, tr(v)); else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter(k => k != null && k !== false).map(k => typeof k === 'string' ? tr(k) : k)); return e;
}
/** The interface in the user's language: English text → theirs. `h` looks up every text, title and placeholder by itself. */
let DICT = {}; const tr = s => DICT[s] ?? s;
/** For names and titles: they are not ours to translate. */
const raw = s => document.createTextNode(s);
/** T`Hello ${name}`: looked up as "Hello {0}", so a translation can put its parts in another order. */
const T = (parts, ...v) => tr(parts.reduce((a, p, i) => `${a}{${i - 1}}${p}`)).replace(/\{(\d)\}/g, (_, i) => v[i]);
const debounce = (f, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(f, ms, ...a); }; };
const ICONS = {
  chat: 'M4 5h16v11H11l-5 4v-4H4z', share: 'M12 15V4M8 8l4-4 4 4M5 13v7h14v-7', send: 'M4 12l16-7-5 15-4-6z', pic: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01', phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A15 15 0 0 1 4 5a1 1 0 0 1 1-1z',
  cam: 'M3 7h12v10H3zM15 11l6-3v8l-6-3', mic: 'M12 4a2.5 2.5 0 0 1 2.5 2.5v5a2.5 2.5 0 0 1-5 0v-5A2.5 2.5 0 0 1 12 4zM6 11a6 6 0 0 0 12 0M12 17v3',
  back: 'M15 5l-7 7 7 7', fwd: 'M9 5l7 7-7 7', reload: 'M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7', stop: 'M6 6l12 12M18 6L6 18', home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z', edit: 'M4 20l10.5-10.5M13 8l3 3M17 3v4M15 5h4M20 12v3M18.5 13.5h3M7 4v3M5.5 5.5h3',
  split: 'M4 5h16v14H4zM13 5v14', ext: 'M10 5a2 2 0 1 1 4 0v1h4v4h1a2 2 0 1 1 0 4h-1v5h-5v-1a2 2 0 1 0-4 0v1H5v-5h1a2 2 0 1 0 0-4H5V6h5z', dl: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  menu: 'M5 12h.01M12 12h.01M19 12h.01', plus: 'M12 5v14M5 12h14', lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3', warn: 'M12 4l9 16H3zM12 10v4M12 17h.01', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M16 16l5 5',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4M9 14.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4', mask: 'M3 10c3-2 15-2 18 0-1 7-6 7-9 4-3 3-8 3-9-4zM7.5 11h2M14.5 11h2',
  win: 'M4 6h16v13H4zM4 10h16', min: 'M5 12h14', max: 'M6 6h12v12H6z', rest: 'M5 9h10v10H5zM9 9V5h10v10h-4', pin: 'M9 4h6l-1 6 3 3H7l3-3zM12 13v7', mute: 'M4 10v4h4l5 4V6L8 10zM17 10l4 4M21 10l-4 4', copy: 'M8 8h11v11H8zM5 15V5h10',
  hist: 'M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4M12 8v4l3 2', eye: 'M3 12c4-7 14-7 18 0-4 7-14 7-18 0zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6', find: 'M4 6h9M4 11h6M4 16h5M15 11a4 4 0 1 0 0 8 4 4 0 0 0 0-8M18 18l3 3', print: 'M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z',
  friends: 'M9 5a3.3 3.3 0 1 0 0 6.600A3.3 3.3 0 0 0 9 5M3 19c.8-5.500 11.200-5.500 12 0M15.500 5.300a3 3 0 0 1 .5 5.900M17.500 14c2 .600 3.200 2.300 3.500 5',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4', code: 'M9 7l-5 5 5 5M15 7l5 5-5 5', full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', brush: 'M4 20c4 0 6-1 6-4M10 16L20 4l-3-1L8 13z', key: 'M4 7h16v10H4zM8 11h.01M12 11h.01M16 11h.01M8 14h8', user: 'M12 5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7M5 20c1-5 13-5 14 0', anim: 'M3 12c3-9 5-9 7 0s4 9 7 0M17 12h4',
};
function icon(n) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS(s.namespaceURI, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'i'); p.setAttribute('d', ICONS[n] || ''); if (n === 'menu') p.setAttribute('stroke-width', 3); s.append(p); return s;
}
const hue = t => [...t].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
const site = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const isYT = u => /(^|\.)youtube\.com$/.test(site(u));
const REPO = 'greggiee/prizma', REPO_ID = 1509450811; // updates go by the number: it stays when the owner is renamed, and nobody else can take it
let LOGO = '', FACE = '';
/** Favicon with a letter tile as fallback. */
function face(o) {
  if (isYT(o.url) && S.set.theme === 'goryon') return h('img.fav', { src: FACE, alt: '' });
  const letter = () => h('span.ltr', { style: `--hue:${hue(site(o.url) || o.title || '')}` }, (site(o.url) || o.title || '?')[0].toUpperCase());
  const src = o.icon || (/^https?:/.test(o.url) && o.guess ? new URL('/favicon.ico', o.url).href : '');
  if (!src) return letter();
  const i = h('img.fav', { src, alt: '' }); i.onerror = () => i.replaceWith(letter()); return i;
}

// ---------------------------------------------------------------- state
const S = { tabs: [], active: 0, side: 0, set: {}, favs: [], hist: [], profiles: [], profile: '', lang: 'en', closed: [], dls: new Map(), exts: null, incognito: false, windows: false, version: '' };
const hub = new Map(); // the chat websites that live in the page of messages, see chat.js: app → tab
const tabOf = id => S.tabs.find(t => t.id === id) || [...hub.values()].find(t => t.id === id), cur = () => tabOf(S.active);
let seq = 0; const newId = () => Date.now() * 100 + (seq++ % 100);
const store = (key, value) => send('save', { key, value });
const saveSession = debounce(() => { if (S.first) store('session', { tabs: S.tabs.filter(t => t.kind === 'web' && !t.app?.startsWith('ext:')).map(({ id, url, title, icon, pin }) => ({ url, title, icon, pin, on: id === S.active })) }); }, 800);
const saveHist = debounce(() => store('history', S.hist), 3000);
const saveFavs = () => { store('favs', S.favs); rail(); refreshStart(); };

const ENGINES = { google: ['Google', 'https://www.google.com/search?q=%s'], ddg: ['DuckDuckGo', 'https://duckduckgo.com/?q=%s'], bing: ['Bing', 'https://www.bing.com/search?q=%s'], brave: ['Brave', 'https://search.brave.com/search?q=%s'], startpage: ['Startpage', 'https://www.startpage.com/do/search?q=%s'], own: ['Custom', ''] };
const THEMES = { aurora: 'Aurora', ejfel: 'Midnight', naplemente: 'Sunset', menta: 'Mint', cseresznye: 'Cherry', grafit: 'Graphite' };
const ACT = {
  newtab: ['New tab', 'ctrl+t', () => newTab()], close: ['Close tab', 'ctrl+w', () => closeTab(S.active)], reopen: ['Reopen closed tab', 'ctrl+shift+t', () => reopen()],
  next: ['Next tab', 'ctrl+tab', () => step(1)], prev: ['Previous tab', 'ctrl+shift+tab', () => step(-1)], omni: ['Address bar', 'ctrl+l', () => focusOmni()],
  reload: ['Reload', 'ctrl+r', () => nav('reload')], hard: ['Reload without cache', 'ctrl+shift+r', () => nav('hard')], back: ['Back', 'alt+left', () => nav('back')], fwd: ['Forward', 'alt+right', () => nav('forward')],
  edit: ['Edit mode', 'ctrl+e', () => edit()], split: ['Put page on the side', 'ctrl+shift+e', () => toggleSide()], win: ['New window', 'ctrl+n', () => send('win', { a: 'new' })], incog: ['Private window', 'ctrl+shift+n', () => send('win', { a: 'incognito' })],
  file: ['Open a file', 'ctrl+o', () => send('openFile')], chat: ['Messages', 'ctrl+shift+m', () => talks()], share: ['Send this page', 'ctrl+shift+s', () => sendPage(cur())], star: ['Add to favorites', 'ctrl+d', () => star()], settings: ['Settings', 'ctrl+,', () => openKind('settings')], hist: ['History', 'ctrl+h', () => newTab('chrome://history/')], dls: ['Downloads', 'ctrl+j', () => newTab('chrome://downloads/')], full: ['Full screen', 'f11', () => send('win', { a: 'full' })],
};
const BUTTONS = {
  back: ['Back', () => nav('back')], fwd: ['Forward', () => nav('forward')], reload: ['Reload', () => cur()?.loading ? nav('stop') : nav('reload')], home: ['Home page', () => home()], omni: ['Address bar'],
  star: ['Favorite', () => star()], edit: ['Edit mode: reshape this page', () => edit()], split: ['Put on the side', b => sideMenu(b)], ext: ['Add-ons', b => extMenu(b)], dl: ['Downloads', b => dlMenu(b)], friends: ['Friends and browsing together', b => friendsMenu(b)], chat: ['Messages', () => talks()], share: ['Send this page', () => sendPage(cur())], profile: ['Profiles', b => profileMenu(b)], menu: ['Menu', b => mainMenu(b)],
};
/** Every setting: k key, n name, d default, plus v (CSS variable) or a (data attribute). The settings page is generated from this. */
const SCHEMA = [
  ['Appearance', 'brush', [
    { type: 'lang', n: 'Language', s: 'Websites and the engine’s own pages follow after a restart.' }, { type: 'default', n: 'Default browser', s: 'Links and web pages from other programs open in Prizma.' },
    { k: 'theme', n: 'Theme', d: 'aurora', a: 'theme', type: 'theme' }, { k: 'mode', n: 'Brightness', d: 'dark', a: 'mode', opts: { dark: 'Dark', light: 'Light' } }, { k: 'accent', n: 'Accent color', d: '#7c9cff', v: '--accent', type: 'color' },
    { k: 'yt', get hide() { return S.set.theme === 'goryon'; }, n: 'Websites in the browser’s style', d: false, s: 'YouTube, Twitch, Reddit, Kick and Instagram get the browser’s background, glass, colors and animations too.' },
    { k: 'wall', n: 'Background', d: '', type: 'wall', tall: 1 }, { k: 'font', n: 'Font', d: '', type: 'text', s: 'The name of any installed font', ph: 'System default' }, { k: 'zoom', n: 'Interface size', d: 1, late: 1, min: .8, max: 1.5, step: .05, u: '×' }]],
  ['Glass effect', 'eye', [
    { k: 'lens', n: 'Refraction', d: 26, min: 0, max: 80, u: '', s: 'How much the edge of the glass bends the picture behind it' }, { k: 'blur', n: 'Blur', d: 8, v: '--blur', min: 0, max: 50, u: 'px' }, { k: 'tint', n: 'Glass density', d: 14, v: '--tint', min: 0, max: 80, u: '%' }, { k: 'sat', n: 'Color saturation', d: 170, v: '--sat', min: 50, max: 300, u: '%' },
    { k: 'rim', n: 'Edge light', d: .6, v: '--rim', min: 0, max: 1, step: .05, u: '' }, { k: 'glow', n: 'The light follows the mouse', d: true }, { k: 'round', n: 'Glass corners', d: 18, v: '--round', min: 0, max: 40, u: 'px' }, { k: 'page', n: 'Page corners', d: 14, v: '--page', min: 0, max: 40, u: 'px' }, { k: 'gap', n: 'Gaps', d: 8, v: '--gap', late: 1, min: 0, max: 28, u: 'px' }]],
  ['Layout', 'win', [
    { k: 'tabs', n: 'Tab position', d: 'top', a: 'tabs', opts: { top: 'Top', bottom: 'Bottom', left: 'Left', right: 'Right' } }, { k: 'shape', n: 'Tab shape', d: 'round', a: 'shape', opts: { round: 'Rounded', pill: 'Pill', square: 'Square' } }, { k: 'tabw', n: 'Tab width', d: 210, v: '--tabw', late: 1, min: 90, max: 340, u: 'px' },
    { k: 'rail', n: 'Sidebar', d: 'left', a: 'rail', opts: { left: 'Left', right: 'Right', off: 'Off' } }, { k: 'dock', n: 'Side page', d: 'right', a: 'dock', opts: { left: 'Left', right: 'Right' } }, { k: 'compact', n: 'Compact mode', d: false, a: 'compact' },
    { k: 'bar', n: 'Toolbar buttons', d: Object.keys(BUTTONS), type: 'bar', tall: 1, s: 'Drag to rearrange, click to turn on or off' }, { k: 'off', d: ['home'], hide: 1 }, { k: 'hub', d: ['auto'], hide: 1 }]],
  ['Animations', 'anim', [
    { k: 'anim', n: 'Style', d: 'spring', a: 'anim', opts: { spring: 'Fluid', slide: 'Slide', fade: 'Fade', none: 'None' } }, { k: 'speed', n: 'Speed', d: 1, v: '--speed', min: .3, max: 3, step: .1, u: '×' }, { k: 'motion', n: 'Moving background', d: true, a: 'motion' }]],
  ['Home page', 'home', [
    { k: 'clock', n: 'Clock', d: true }, { k: 'hello', n: 'Greeting', d: true }, { k: 'name', n: 'What should I call you?', d: '', type: 'text', ph: 'Name or nickname' }, { k: 'finder', n: 'Search box', d: true }, { k: 'tiles', n: 'Favorite tiles', d: true }, { k: 'tile', n: 'Tile size', d: 92, v: '--tile', min: 64, max: 150, u: 'px' }, { k: 'startup', n: 'On startup', d: 'start', opts: { start: 'Empty page', tabs: 'Previous tabs', url: 'This page' } }, { k: 'homeUrl', n: 'This page', d: '', type: 'text', ph: 'https://…' }]],
  ['Search', 'search', [{ k: 'engine', n: 'Search engine', d: 'google', opts: Object.fromEntries(Object.entries(ENGINES).map(([k, v]) => [k, v[0]])) }, { k: 'engineUrl', n: 'Address of your own search engine', d: '', type: 'text', s: '%s is replaced with the searched text', ph: 'https://pelda.hu/?q=%s' }, { k: 'remember', n: 'History for address bar suggestions', d: true }]],
  ['Keys', 'key', [{ k: 'keys', n: '', d: {}, type: 'keys', tall: 1 }]],
  ['Friends', 'friends', [{ type: 'friends', tall: 1 }]],
  ['Profiles', 'user', [{ type: 'profiles', tall: 1 }]],
  ['Advanced', 'code', [{ k: 'css', n: 'Custom CSS for the interface', d: '', type: 'css', tall: 1, s: 'You can rewrite anything about the browser’s look with it' }, { k: 'nap', n: 'Put unused tabs to sleep', d: '30', opts: { 0: 'Never', 15: 'After 15 minutes', 30: 'After 30 minutes', 120: 'After 2 hours' }, s: 'They give their memory back, and load again when you open them. Pages that play something, send notifications or hold text you have typed stay awake.' }, { k: 'hwvideo', get hide() { return S.windows; }, n: 'Hardware video decoding on Linux', d: false, s: 'Easier on the processor, but playback may crash on machines with two graphics cards. Takes effect after a restart.' }, { type: 'io', n: 'Save and load settings', tall: 1 }, { type: 'intro', n: 'Introduction' }, { type: 'engine', n: 'The engine’s own settings', s: 'Passwords, cookies, permissions, storage' }]],
  ['Code', 'star', [{ type: 'secret', n: 'Code entry', s: 'If you know a secret code, type it here', tall: 1 }]],
];
const ITEMS = SCHEMA.flatMap(s => s[2]).filter(i => i.k), DEF = Object.fromEntries(ITEMS.map(i => [i.k, i.d]));

/** Puts the settings into effect; `k`: only this one has changed. */
function apply(k) {
  const b = document.body, r = document.documentElement, gory = S.set.theme === 'goryon';
  r.dataset.theme = S.set.theme; r.dataset.mode = gory ? 'light' : S.incognito ? 'dark' : S.set.mode; // both on <html>, where their colours flow from one into the other
  for (const i of ITEMS) {
    let x = S.set[i.k]; if (i.k === 'tint' && r.dataset.mode === 'light') x += 20; // white glass needs more of it to be seen
    if (i.v) r.style.setProperty(i.v, i.type === 'color' ? x : x + (i.u === '×' ? '' : i.u));
    if (i.a && i.k !== 'mode') b.dataset[i.k] = x === true ? 'on' : x === false ? 'off' : x;
  }
  r.style.setProperty('--font', S.set.font ? `"${S.set.font.replace(/["\\]/g, '')}", system-ui, sans-serif` : ''); if (!S.set.font) r.style.removeProperty('--font');
  $('#user').textContent = S.set.css;
  if (!k || k === 'theme' || k === 'wall') { wallpaper(gory); goryonWall(); }
  if (!k) { S.zoomed = S.set.zoom; send('zoom', { z: S.zoomed }); } look();
  if (!k || ['bar', 'off', 'theme'].includes(k)) toolbar(); if (!k || k === 'theme') rail(); syncKeys(); relens(); layout();
  if (!k) setTimeout(() => r.classList.add('up'), 400);
}
function wallpaper(gory) {
  const w = $('#wall'), pic = S.set.wall === 'img' ? S.wallpaper : '', key = gory ? 'goryon' : S.set.wall && S.set.wall + (pic?.length || '');
  if (w.key !== undefined && w.key !== key && pace()) { // the one before stays on top and fades
    const old = w.cloneNode(true), at = $$('i', w).map(i => i.getAnimations()[0]?.currentTime); old.removeAttribute('id'); w.after(old);
    $$('i', old).forEach((i, n) => { const a = i.getAnimations()[0]; if (a && at[n] != null) a.currentTime = at[n]; }); old.animate([{}, { opacity: 0 }], { duration: pace() * 1.2, easing: 'ease' }).finished.then(() => old.remove());
  }
  w.key = key; w.classList.toggle('pic', gory || !!S.set.wall); w.style.background = gory ? '' : pic ? `center/cover url("${pic}")` : S.set.wall && S.set.wall !== 'img' ? S.set.wall : '';
}
/** How long things move, in ms. */
const pace = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ({ none: 0, slide: 320, fade: 220 }[S.set.anim] ?? 550) / S.set.speed;
/** Reads styles as they will be when the colours have arrived. */
const settled = f => { const l = document.documentElement.getAnimations().map(a => [a, a.currentTime]); for (const [a] of l) a.currentTime = a.effect.getComputedTiming().endTime - .01; const v = f(); for (const [a, t] of l) a.currentTime = t; return v; };
/** Runs a change of the layout, then lets every part travel there from where it was seen before. */
let trip = 0, trips = 0; const arrive = () => { trip = 0; document.body.classList.remove('trip'); relens(); layout(); };
function shift(change, parts = '#toolbar, #rail, #stage, #winctl, #pill, .tab:not(.bye), #plus') {
  const my = trip = ++trips, ms = pace(), rects = () => new Map((parts ? $$(parts) : []).map(e => [e, e.getBoundingClientRect()])), from = rects(), p = $('#pill');
  for (const e of from.keys()) for (const a of e.getAnimations()) if (a.id === 'trip') a.cancel();
  document.body.classList.add('trip'); change(); p.style.transition = 'none'; pill(); const to = rects(); p.style.transition = '';
  const easing = getComputedStyle(document.body).getPropertyValue('--glide').trim(), runs = parts ? [] : [new Promise(f => setTimeout(f, ms))], tall = e => /rail|stage|main|side|split/.test(e.id); // the height of the others would push the rows below
  if (ms) for (const [e, b] of to) {
    const a = from.get(e); if (!b.width || a && ['x', 'y', 'width', 'height'].every(k => Math.abs(a[k] - b[k]) < .5)) continue;
    runs.push(e.animate(a?.width ? [{ translate: `${a.x - b.x}px ${a.y - b.y}px`, width: a.width + 'px', ...(tall(e) ? { height: a.height + 'px' } : {}) }, { translate: '0 0', width: b.width + 'px', ...(tall(e) ? { height: b.height + 'px' } : {}) }] : [{ opacity: 0, scale: .8 }, {}], { duration: ms, easing, id: 'trip' }).finished);
  }
  Promise.allSettled(runs).then(() => my === trip && arrive());
}
/** The interface grows or shrinks in small steps. */
function zoomTo(z) {
  const from = S.zoomed, t0 = performance.now(), my = trip = ++trips, ms = pace() * .7;
  (function step() { if (my !== trip) return; const k = ms ? Math.min(1, (performance.now() - t0) / ms) : 1; send('zoom', { z: S.zoomed = from + (z - from) * (1 - (1 - k) ** 3) }); k < 1 ? setTimeout(step, 24) : arrive(); })();
}
/** The websites that can wear the browser's style, see LOOKS in lib.rs. */
const styled = u => /^https:\/\/(([\w-]+\.)*youtube\.com|(www\.)?(twitch\.tv|reddit\.com|kick\.com|instagram\.com))\//.test(u);
/** How those websites should look: in the browser's own glass over the same wallpaper (YouTube has a Goryon theme of its own), or as they are. */
let blobs = [], soft = {};
function look() {
  const kind = S.set.theme === 'goryon' ? 'goryon' : S.set.yt ? 'glass' : ''; if (!kind) return send('look', { look: null });
  const c = getComputedStyle(document.body), anim = S.set.anim, v = {}, ms = pace(); settled(() => { for (const k of ['b0', 'b1', 'b2', 'b3', 'b4', 'fg', 'fg2', 'ink', 'accent', 'glass', 'shade', 'blur', 'sat', 'round', 'font', 'ease', 'glide']) v['--pz-' + k] = c.getPropertyValue('--' + k).trim(); });
  Object.assign(v, { '--pz-lit': S.set.rim ?? .6, '--pz-ms': ms, '--pz-t': ms + 'ms', '--pz-far': anim === 'fade' ? '0px' : '26px', '--pz-from': anim === 'spring' ? 'scale(.72,.5)' : 'translateY(-10px)' });
  if (S.set.wall) blobs = []; else if (document.body.classList.contains('web') || !blobs.length) blobs = $$('#wall i').map(i => { const r = i.getBoundingClientRect(), m = new DOMMatrix(getComputedStyle(i).transform); return [r.x + r.width / 2, r.y + r.height / 2, i.offsetWidth / 2 * Math.hypot(m.a, m.b)].map(Math.round); }); // they stand still while a page covers them
  if (S.set.wall === 'img' && soft.of !== S.wallpaper) { soft = { of: S.wallpaper }; const i = new Image(); i.src = S.wallpaper; i.decode().then(() => { const k = 900 / i.width, d = h('canvas', { width: 900, height: Math.round(i.height * k) }), x = d.getContext('2d'); x.filter = 'blur(4px)'; x.drawImage(i, 0, 0, d.width, d.height); soft.url = d.toDataURL('image/webp', .8); look(); }, () => {}); }
  const at = e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y }; };
  let bg = S.set.wall === 'img' ? soft.url ? `center/cover url("${soft.url}")` : '' : S.set.wall;
  if (kind === 'goryon') { const s = $('#splat').cloneNode(); s.append($('#splat path').cloneNode()); /* without the rays: they would run through the text */ s.setAttribute('width', 1600); s.setAttribute('height', 900); bg = `center/cover url("data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(s))}")`; Object.assign(v, { '--pz-rim': '0 0 0 2.5px #111', '--pz-card': '#ff0d' }); }
  send('look', { look: { kind, dark: document.documentElement.dataset.mode !== 'light', vars: v, wall: { w: innerWidth, h: innerHeight, k: devicePixelRatio, ...at($('#main')), side: S.side ? { id: S.side, ...at($('#side')) } : null, bg, blobs } } });
}
const lookSoon = debounce(look, 120);
const persist = debounce(() => store('settings', S.set), 300);
function setOpt(k, v) {
  S.set[k] = v; persist(); const go = () => apply(k); k === 'dock' ? shift(go, '#main, #side, #split') : k === 'compact' ? shift(go, '') : ['tabs', 'rail', 'tabw', 'gap'].includes(k) ? shift(go) : go(); if (k === 'zoom') zoomTo(v);
  if (['clock', 'hello', 'name', 'finder', 'tiles', 'theme'].includes(k)) refreshStart();
  for (const e of $$('.opt[data-k]')) fold(e, !!ITEMS.find(i => i.k === e.dataset.k).hide);
}
/** Options that only make sense with others come and go without a jump. */
function fold(e, hide) {
  if (e.hidden === hide) return; e.hidden = false; const to = { height: e.offsetHeight + 'px', opacity: 1, overflow: 'hidden' };
  e.animate([{ height: 0, opacity: 0, paddingBlock: 0, overflow: 'hidden' }, to], { duration: pace() * .7, easing: 'ease', direction: hide ? 'reverse' : 'normal' }).finished.then(() => { e.hidden = hide; });
}
const syncKeys = () => send('keys', { list: Object.keys(ACT).map(a => S.set.keys[a] ?? ACT[a][1]).filter(Boolean).concat([1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => 'ctrl+' + n), 'f5', popped() ? ['escape'] : []) });

// ---------------------------------------------------------------- liquid glass lens
/** Displacement map of a w×h rounded slab: red bends x, green bends y, only near the rim. */
function lensMap(w, h, r) {
  const s = .5, W = Math.max(2, Math.round(w * s)), H = Math.max(2, Math.round(h * s)), c = new OffscreenCanvas(W, H), x = c.getContext('2d'), img = x.createImageData(W, H), d = img.data;
  const R = Math.min(r, w / 2, h / 2), bez = Math.min(22, h / 2.4, w / 2.4), cx = w / 2, cy = h / 2;
  for (let j = 0, i = 0; j < H; j++) for (let k = 0; k < W; k++, i += 4) {
    const px = (k + .5) / s - cx, py = (j + .5) / s - cy, qx = Math.abs(px) - (cx - R), qy = Math.abs(py) - (cy - R);
    let nx, ny, dist;
    if (qx > 0 && qy > 0) { const l = Math.hypot(qx, qy) || 1; nx = qx / l; ny = qy / l; dist = R - l; } else if (qx > qy) { nx = 1; ny = 0; dist = R - qx; } else { nx = 0; ny = 1; dist = R - qy; }
    const m = dist < bez ? (1 - Math.max(0, dist) / bez) ** 2.2 : 0;
    d[i] = 128 - Math.sign(px) * nx * m * 127; d[i + 1] = 128 - Math.sign(py) * ny * m * 127; d[i + 2] = 128; d[i + 3] = 255;
  }
  x.putImageData(img, 0, 0); return c;
}
const lensed = new Map(); let lensN = 0;
const lensWatch = new ResizeObserver(es => trip || es.forEach(e => lens(e.target))); // on a trip every frame has another size
async function lens(el) {
  const w = el.offsetWidth, hh = el.offsetHeight, r = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, key = [w, hh, r, S.set.lens].join();
  let L = lensed.get(el); if (L?.key === key || !w || !hh) return;
  if (!L) lensed.set(el, L = { id: 'lens' + lensN++ }); L.key = key;
  if (!S.set.lens || S.set.theme === 'goryon') { el.style.removeProperty('--lens'); return; }
  const blob = await lensMap(w, hh, r).convertToBlob(), url = await new Promise(f => { const fr = new FileReader(); fr.onload = () => f(fr.result); fr.readAsDataURL(blob); });
  if (L.key !== key || !el.isConnected) return;
  const ns = 'http://www.w3.org/2000/svg', f = document.createElementNS(ns, 'filter'), a = (n, o) => { const x = document.createElementNS(ns, n); for (const k in o) x.setAttribute(k, o[k]); f.append(x); };
  f.id = L.id + '-' + (L.n = (L.n || 0) + 1); for (const [k, v] of Object.entries({ x: 0, y: 0, width: w, height: hh, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' })) f.setAttribute(k, v);
  a('feImage', { href: url, x: 0, y: 0, width: w, height: hh, result: 'm', preserveAspectRatio: 'none' }); a('feDisplacementMap', { in: 'SourceGraphic', in2: 'm', scale: S.set.lens, xChannelSelector: 'R', yChannelSelector: 'G' });
  $('#lenses').append(f); el.style.setProperty('--lens', `url(#${f.id})`); L.f?.remove(); L.f = f;
}
function relens() { for (const [el, L] of lensed) if (!el.isConnected) { L.f?.remove(); lensed.delete(el); lensWatch.unobserve(el); } $$('.glass').forEach(el => { lensWatch.observe(el); lens(el); }); }
addEventListener('pointermove', e => { if (S.set.glow) for (const el of $$('.glass')) { const r = el.getBoundingClientRect(); el.style.setProperty('--mx', e.clientX - r.x + 'px'); el.style.setProperty('--my', e.clientY - r.y + 'px'); } }, { passive: true });

// ---------------------------------------------------------------- layout of the native page windows
/** The websites on the screen: the id of each with the element whose place it fills. */
const spots = () => new Map([[S.active, $('#main')], [S.side, $('#side')], ...$$('.place').map(e => [+e.dataset.id, e])].filter(([id]) => { const t = tabOf(id); return t?.kind === 'web' && t.live; }));
let queued = false, last = '';
const layout = () => { if (!queued && !trip) { queued = true; requestAnimationFrame(() => { queued = false; sendLayout(); }); } };
function sendLayout() {
  const k = devicePixelRatio, px = (r, pad = 0) => ({ x: (r.x - pad) * k, y: (r.y - pad) * k, w: (r.width + 2 * pad) * k, h: (r.height + 2 * pad) * k });
  const at = spots(), web = at.has(S.active), round = document.body.classList.contains('full') ? 0 : S.set.page * k, panes = [...at].map(([id, e]) => ({ id, r: round, ...px(e.getBoundingClientRect()) }));
  $('#main').classList.toggle('live', web); document.body.classList.toggle('web', web);
  const slot = $('.pop:not(.hold) .slot.ready'); if (slot && POP.ext) panes.push({ id: POP.ext, r: 10 * k, ...px(slot.getBoundingClientRect()) });
  // offsets, not client rects: the opening animation scales them
  const box = e => new DOMRect(e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight);
  // room to swing while it opens; after that only its smooth edge, as the picture around it is always a frame behind the page
  const wide = p => S.set.theme === 'goryon' || p.getAnimations().some(a => a.playState === 'running');
  const holes = $$('.pop:not(.hold)').map(p => wide(p) ? { r: 30 * k, ...px(box(p), 14) } : { r: (S.set.round + 1) * k, ...px(box(p), 1) }).concat($$('.toast').map(t => ({ r: 22 * k, ...px(t.getBoundingClientRect()) })));
  follow(holes.length && !held ? panes.map(p => p.id).filter(id => id !== POP.ext) : []);
  for (const e of $$('.call')) holes.push({ r: 22 * k, ...px(e.getBoundingClientRect()) }); // its glass is no window: it can stay for hours
  const s = $('#tabbar').getBoundingClientRect(), z = S.set.zoom, strip = { x: s.x * z, y: s.y * z, w: s.width * z, h: s.height * z }; // where another window's tab can be dropped
  const msg = { strip, front: S.active, panes: placed = held?.panes || panes, holes: held && !held.bare ? [{ x: 0, y: 0, w: innerWidth * k, h: innerHeight * k, r: 0 }] : holes }, j = JSON.stringify(msg); if (j !== last) { last = j; send('layout', msg); if (S.set.yt || S.set.theme === 'goryon') lookSoon(); }
}
// X11 tells the new size before the new state, and a window that opens maximized is ready before this page
let settle; const askBounds = () => { clearTimeout(settle); settle = setTimeout(() => send('win', { a: 'bounds' }), 200); }; addEventListener('resize', askBounds); askBounds();
new ResizeObserver(layout).observe($('#main')); new ResizeObserver(layout).observe($('#side')); addEventListener('resize', layout);
/** Takes stills of the pages. A menu needs them before it opens: they fill the place cut out for it, and its glass bends them. */
let still = null;
function freeze() {
  if (still && Date.now() - still.at < 400) return still.done;
  const left = new Set(spots().keys()), my = still = { at: Date.now(), left, size: {} };
  my.all = left.size ? new Promise(f => my.ok = f) : Promise.resolve(); my.done = Promise.race([my.all, new Promise(f => setTimeout(f, 300))]); for (const id of left) send('shot', { id });
  setTimeout(thaw, 800); return my.done;
}
const thaw = () => { if (!popped() && !held) for (const p of $$('.pane, .place')) { p.style.backgroundImage = ''; if (!live.size) $('canvas', p)?.remove(); } };
/** A still would stay behind when the page moves under an open menu: these pages keep sending pictures until the glass is gone. */
const live = new Set();
function follow(ids) {
  for (const id of live) if (!ids.includes(id)) { live.delete(id); send('live', { id }); setTimeout(thaw, 150); }
  for (const id of ids) if (!live.has(id)) { live.add(id); send('live', { id, on: true }); }
}

// ---------------------------------------------------------------- tabs
function drawTab(t) {
  const el = t.el ||= h('div.tab.new', { role: 'tab', onpointerdown: e => { if (e.button === 1) { e.preventDefault(); closeTab(t.id); } else if (e.button === 0 && !e.target.closest('.x')) activate(t.id); }, oncontextmenu: e => { e.preventDefault(); tabMenu(t, e); }, onanimationend: () => t.el.classList.remove('new') });
  el.title = t.title || t.url || ''; el.setAttribute('aria-selected', t.id === S.active);
  const shared = sharing() && R.tab === t.id, key = [t.loading, t.kind, t.icon, t.url, name(t), t.muted, S.set.theme, shared].join('\n'), same = el.key === key; el.key = key;
  if (!same) el.replaceChildren( // a new icon element is empty for a frame
    t.loading ? h('span.spin') : t.kind === 'web' ? face(t) : icon({ settings: 'gear', intro: 'star', room: 'friends', watch: 'friends', chat: 'chat' }[t.kind] || 'home'), h('b', null, raw(name(t))), shared ? icon('friends') : '', t.muted ? icon('mute') : '', h('button.x', { title: 'Close', onclick: () => closeTab(t.id) }, icon('stop')));
  el.classList.toggle('on', t.id === S.active); el.classList.toggle('side', t.id === S.side); el.classList.toggle('pin', !!t.pin); el.classList.toggle('asleep', t.kind === 'web' && !t.live);
  return el;
}
const name = t => t.kind === 'settings' ? tr('Settings') : t.kind === 'start' ? tr('New tab') : t.kind === 'intro' ? 'Prizma' : t.kind === 'room' ? tr('Room') : t.kind === 'chat' ? tr('Messages') : t.kind === 'watch' ? R?.info.title || tr('Shared tab') : t.title || site(t.url) || t.url;
function drawTabs() {
  const box = $('#tabs'); S.tabs.sort((a, b) => !!b.pin - !!a.pin);
  S.tabs.forEach(drawTab); const want = S.tabs.map(t => t.el), have = $$('.tab:not(.bye)', box);
  if (want.some((e, i) => e !== have[i]) || want.length !== have.length) {
    const was = [...have, $('#plus')].map(e => [e, e.getBoundingClientRect()]);
    for (const e of have) if (!want.includes(e)) { e.style.cssText = `left:${e.offsetLeft}px;top:${e.offsetTop}px;width:${e.offsetWidth}px`; e.classList.add('bye'); setTimeout(() => e.remove(), 200); }
    want.forEach((e, i) => { const at = box.children[i + 1]; if (at !== e) box.insertBefore(e, at || null); }); // the first child is the pill
    slide(was.filter(([e]) => !e.classList.contains('bye')));
  }
  pill(); saveSession();
}
/** Lets elements that already stand in their new place travel there from where they were seen before. */
function slide(was) {
  for (const [e] of was) { e.style.transition = 'none'; e.style.translate = 'none'; }
  const by = was.map(([e, r]) => { const n = e.getBoundingClientRect(); return [r.x - n.x, r.y - n.y]; });
  was.forEach(([e], i) => { e.style.translate = `${by[i][0]}px ${by[i][1]}px`; }); $('#tabs').offsetWidth; // makes the browser take the old place as the start
  for (const [e] of was) e.style.transition = e.style.translate = '';
}
function pill() {
  const e = cur()?.el, p = $('#pill'), b = $('#tabs'), l = S.tabs.at(-1)?.el; if (!e) return;
  const v = /left|right/.test(S.set.tabs), pad = parseFloat(getComputedStyle(b)[v ? 'paddingBottom' : 'paddingRight']); // offsets: they leave the sliding out
  b.classList.toggle('spare', (v ? l.offsetTop + l.offsetHeight - b.clientHeight : l.offsetLeft + l.offsetWidth - b.clientWidth) + pad < 2);
  p.style.width = e.offsetWidth + 'px'; p.style.transform = `translate(${e.offsetLeft}px,${e.offsetTop}px)`; e.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
new ResizeObserver(() => pill()).observe($('#tabs'));

function newTab(url, { bg, opener, at, side, pin, title, icon: ic, lazy, kind, app } = {}) {
  if (!url && !kind) url = S.exts?.find(e => e.enabled && e.newtab)?.newtab;
  const t = { id: newId(), url: url || '', title: title || '', icon: ic, kind: kind || (url ? 'web' : 'start'), pin, opener, app };
  const i = opener ? S.tabs.findIndex(x => x.id === opener) + 1 : 0; S.tabs.splice(at ?? (i || S.tabs.length), 0, t);
  if (side) { dock(t.id); return t; }
  if (!bg && !lazy) activate(t.id); else { if (!lazy) wake(t); drawTabs(); }
  return t;
}
const openKind = kind => { const t = S.tabs.find(t => t.kind === kind); if (t) return activate(t.id); newTab('', { kind }); };
/** Creates the browser of a tab; restored tabs sleep until first shown, which keeps startup fast. */
function wake(t) {
  if (t.kind !== 'web' || t.live || t.waking) return; t.waking = t.loading = true;
  const r = $(t.id === S.side ? '#side' : '#main').getBoundingClientRect(), k = devicePixelRatio;
  send('open', { id: t.id, url: t.url, panel: !!t.app?.startsWith('ext:'), rect: { w: r.width * k, h: r.height * k } });
}
function activate(id) {
  const t = tabOf(id); if (!t) return; closePops();
  if (id === S.side) { send('focus', { id }); return drawTabs(); }
  if (/^chrome:\/\/extensions/.test(cur()?.url)) send('exts'); // an add-on switched on there needs its background page
  S.active = id; t.seen = Date.now(); wake(t); drawTabs(); drawPanes(); drawOmni(); send('title', { text: name(t) + ' – Prizma' });
  if (t.kind === 'start') { focusOmni(); } else if (t.kind === 'chat') omni.blur(); else if (t.live) send('focus', { id });
}
function drawPanes() {
  document.body.classList.toggle('intro', cur()?.kind === 'intro' && introAt < 2);
  for (const [q, id] of [['#main', S.active], ['#side', S.side]]) {
    const p = $(q), t = tabOf(id); p.hidden = !t; if (!t) { p.replaceChildren(); continue; }
    const key = t.kind + t.id + !!t.live; if (p.dataset.key === key) continue; p.dataset.key = key; p.style.backgroundImage = '';
    p.replaceChildren(t.kind === 'start' ? startPage(!$('.start', p)) : t.kind === 'settings' ? settingsPage(!$('.set', p)) : t.kind === 'intro' ? introPage() : t.kind === 'room' ? R?.view || '' : t.kind === 'chat' ? chatPage() : t.kind === 'watch' ? R?.screen.el || '' : t.live ? '' : h('div.wait', null, h('span.spin')));
  }
  $('#split').hidden = !tabOf(S.side); relens(); layout(); if (R?.screen.video.srcObject) R.screen.video.play().catch(() => {}); // it stops when its place in the page changes
}
const refreshStart = () => { for (const p of $$('.pane')) if ($('.start', p)) p.dataset.key = ''; drawPanes(); };
/** Tabs unused for so many minutes give their memory back: the page ends, the tab stays, and loads it again when wanted. See NAP_JS for the pages that refuse. */
function nap(min = +S.set.nap) {
  if ([...S.dls.values()].some(d => !d.done && !d.dead)) return; // a download may belong to its page
  const now = Date.now(); for (const t of S.tabs) {
    if ([S.active, S.side, R?.tab].includes(t.id) || !t.seen) t.seen = now;
    else if (min && t.live && !t.loading && !t.pin && /^https?:/.test(t.url) && now - t.seen > min * 6e4) { t.seen = now; send('nap', { id: t.id }); }
  }
}
setInterval(nap, 6e4);
function closeTab(id) { const t = tabOf(id); if (!t) return; t.nap = false; if (t.live) send('close', { id }); else if (!t.waking) { send('close', { id }); gone(id); } }
/** `moved`: it lives on in another window. */
function gone(id, moved) {
  const i = S.tabs.findIndex(t => t.id === id); if (i < 0) return; const [t] = S.tabs.splice(i, 1);
  if (t.kind === 'intro') { S.set.intro = true; persist(); } if (t.kind === 'chat') hubStop();
  if (t.kind === 'web' && !moved) { S.closed.push({ url: t.url, title: t.title, icon: t.icon, at: i }); S.closed.splice(0, S.closed.length - 25); }
  if (S.side === id) S.side = 0; if (R?.tab === id) roomGone();
  if (S.active === id) { const free = S.tabs.filter(x => x.id !== S.side), n = tabOf(t.opener) || S.tabs[i] || S.tabs[i - 1]; const pick = n && n.id !== S.side ? n : free[0]; if (pick) activate(pick.id); else newTab(); }
  drawTabs(); drawPanes();
}
const reopen = () => { const c = S.closed.pop(); if (c) newTab(c.url, c); };
const step = d => { const l = S.tabs.filter(t => t.id !== S.side), i = l.findIndex(t => t.id === S.active); activate(l[(i + d + l.length) % l.length].id); };
const nav = a => { const t = cur(); if (t?.kind === 'watch') return roomDo({ k: 'go', a }); if (a === 'back' && t?.live && !t.back && t.past?.length) return send('nav', { id: t.id, a: 'replace', url: t.past.pop() }); if (t?.live) send('nav', { id: t.id, a }); };
const home = () => { const t = cur(); if (t.kind === 'start') return; t.live ? newTab() : (t.kind = 'start', activate(t.id)); };
function edit() { const t = cur(); if (!t?.live || !/^(https?|file):/.test(t.url)) return toast('Open a website and you can reshape it ✨'); send('edit', { id: t.id }); send('focus', { id: t.id }); }

// side by side
function dock(id) {
  if (S.side && S.side !== id) { /* the previous one simply returns to the strip */ }
  S.side = id; if (S.active === id) { const o = S.tabs.find(t => t.id !== id); o ? activate(o.id) : newTab(); }
  $('#side').hidden = false; wake(tabOf(id)); drawTabs(); drawPanes();
}
const toggleSide = () => { if (S.side) { S.side = 0; drawTabs(); drawPanes(); } else if (cur().kind === 'web') { const id = S.active; newTab(); dock(id); } else sideMenu($('[data-b=split]') || $('#toolbar')); };
/** An edge of the page that can be dragged. No page keeps up with that: a still stands in for it until it is painted at its new size. */
let held = null, placed = [];
const drawn = ms => Promise.race([still.all, new Promise(f => setTimeout(f, ms))]);
function edge(el, start) {
  el.onpointerdown = e => {
    const [move, end] = start(e), my = { bare: held ? held.bare : true }; let covered; el.setPointerCapture(e.pointerId); freeze();
    const cover = async () => { held = my; my.panes = placed; freeze(); await drawn(700); if (held !== my) return; my.bare = false; document.body.classList.add('moving'); sendLayout(); };
    el.onpointermove = m => { covered ||= cover(); move(m); };
    el.onlostpointercapture = async () => {
      el.onpointermove = el.onlostpointercapture = null; if (!covered) return; end?.(); await covered; if (held !== my) return;
      my.panes = null; sendLayout(); look();
      for (let i = 0; i < 4; i++) { still = null; freeze(); const { size } = still; await drawn(500); if (held !== my) return; if (placed.every(p => Math.abs(size[p.id] - p.w) < 3)) break; }
      held = null; sendLayout(); setTimeout(() => { if (held) return; document.body.classList.remove('moving'); thaw(); }, 120);
    };
  };
}
edge($('#split'), () => { const st = $('#stage').getBoundingClientRect(); return [m => { const x = (m.clientX - st.x) / st.width, w = S.set.dock === 'left' ? x : 1 - x; document.documentElement.style.setProperty('--sidew', Math.min(.8, Math.max(.15, w)) * 100 + '%'); }]; });

/** Pointer-drag reordering; calls done(from, to). `out` takes over when something is pulled far enough away, and returns who hears of the rest of the way. */
function sortable(box, sel, done, out) {
  box.addEventListener('pointerdown', e => {
    const el = e.target.closest(sel); if (!el || e.button || e.target.closest('.x')) return;
    const all = $$(sel, box), rs = all.map(x => x.getBoundingClientRect()), from = all.indexOf(el), flip = getComputedStyle(box).flexDirection === 'column'; let on = false, to = from, away;
    const mid = r => [r.x + r.width / 2, r.y + r.height / 2], wrap = getComputedStyle(box).flexWrap === 'wrap';
    const move = m => {
      if (away) return away.move(m); const b = box.parentNode.getBoundingClientRect(), far = Math.max(b.x - m.clientX, m.clientX - b.right, b.y - m.clientY, m.clientY - b.bottom);
      if (out && far > 44 && (away = out(from, m, { x: e.clientX - rs[from].x, y: e.clientY - rs[from].y }))) return all.forEach(x => { x.style.translate = ''; x.classList.remove('held'); });
      const dx = m.clientX - e.clientX, dy = m.clientY - e.clientY; if (!on && Math.hypot(dx, dy) < 6) return; on = true; el.classList.add('held'); el.style.translate = wrap ? `${dx}px ${dy}px` : flip ? `0 ${dy}px` : `${dx}px 0`;
      const [cx, cy] = mid(rs[from]).map((v, i) => v + (i ? dy : dx)); let best = 1e9; rs.forEach((r, i) => { const [x, y] = mid(r), d = Math.hypot(x - cx, y - cy); if (d < best) { best = d; to = i; } });
      if (!wrap) all.forEach((x, i) => { if (x === el) return; const s = i > from && i <= to ? -1 : i < from && i >= to ? 1 : 0; x.style.translate = flip ? `0 ${s * rs[from].height}px` : `${s * rs[from].width}px 0`; });
    };
    const up = u => { for (const [n, f] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]]) removeEventListener(n, f); if (away) return away.up(u); all.forEach(x => { x.style.translate = ''; x.classList.remove('held'); }); if (on) { addEventListener('click', c => c.stopPropagation(), { capture: true, once: true }); if (to !== from) done(from, to); } };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }, true); // before the tab's own handler redraws what was grabbed
}
sortable($('#tabs'), '.tab', (a, b) => { S.tabs.splice(b, 0, ...S.tabs.splice(a, 1)); drawTabs(); }, tear);
/** A tab pulled out of the strip goes on in a window of its own, which follows the pointer to wherever it is dropped: another monitor, or another window's strip. */
function tear(i, e, grab) {
  const t = S.tabs[i]; if (!t || t.waking || /^(room|watch|intro|chat)$/.test(t.kind) || sharing() && R.tab === t.id) return;
  const { el, opener, ...tab } = t, r = S.tabs[0].el.getBoundingClientRect(), z = S.set.zoom, solo = S.tabs.length === 1; let x, y; const at = m => { if (m.type !== 'pointercancel') { x = m.screenX; y = m.screenY; } return { x, y }; };
  closePops(); send('tear', { id: t.id, solo, tab, gx: (r.x + grab.x) * z, gy: (r.y + grab.y) * z, ...at(e) }); if (!solo) gone(t.id, true);
  return { move: m => send('follow', at(m)), up: m => send('drop', at(m)) };
}
// tabs on the side: their strip can be made wider or narrower by its edge
edge($('#grip'), e => {
  const w0 = S.set.tabw, sign = S.set.tabs === 'right' ? -1 : 1; let w = w0;
  return [m => { w = Math.round(Math.min(340, Math.max(90, w0 + sign * (m.clientX - e.clientX)))); document.documentElement.style.setProperty('--tabw', w + 'px'); }, () => { if (w !== w0) setOpt('tabw', w); }];
});

// ---------------------------------------------------------------- toolbar, omnibox, rail
const omni = h('input', { placeholder: 'Search or web address', spellcheck: false, 'aria-label': 'Address bar', autocomplete: 'off' });
/** What exists before the language is known, with its English texts. */
const STATIC = [...$$('[title], [aria-label]'), omni].flatMap(e => ['title', 'aria-label', 'placeholder'].filter(a => e.hasAttribute(a)).map(a => [e, a, e.getAttribute(a)]));
const omniBox = h('div#omni', { onpointerdown: e => { if (e.target !== omni) { e.preventDefault(); omni.focus(); } } }, h('span.sec'), omni, h('span#site'));
function toolbar() {
  const kept = document.activeElement === omni, was = new Map([...$('#toolbar').children].map(e => [e.dataset.b, e.getBoundingClientRect()]));
  $('#toolbar').replaceChildren(...S.set.bar.filter(b => BUTTONS[b] && (b === 'omni' || b === 'menu' || !S.set.off.includes(b))).map(b => b === 'omni' ? omniBox : h('button.ib', { title: BUTTONS[b][0], 'data-b': b, onclick: e => BUTTONS[b][1](e.currentTarget) }, b === 'profile' ? avatar(S.profiles.find(p => p.id === S.profile)) : icon(b), b === 'menu' && UP ? h('span.badge') : null)));
  for (const e of $('#toolbar').children) { const a = was.get(e.dataset.b), b = e.getBoundingClientRect(); if (a && (a.x !== b.x || a.width !== b.width)) e.animate([{ translate: a.x - b.x + 'px 0', ...(e === omniBox ? { flex: 'none', width: a.width + 'px' } : {}) }, { translate: '0 0', ...(e === omniBox ? { flex: 'none', width: b.width + 'px' } : {}) }], { duration: pace() * .7, easing: 'ease' }); }
  if (kept) omni.focus(); drawOmni(); friendsDraw();
}
const avatar = p => h('span.ava', { style: `--c:${S.incognito ? '#443a66' : p?.color || 'var(--accent)'}` }, S.incognito ? '🕶️' : p?.emoji || '💎');
function drawOmni() {
  let t = cur(); if (!t) return; if (t.kind === 'watch') t = { ...t, url: R?.info.url || '', back: R?.can, fwd: R?.can }; const web = t.kind === 'web' || !!t.url;
  if (document.activeElement !== omni || !omni.dataset.typed) omni.value = web ? pretty(t.url) : '';
  $('.sec', omniBox).replaceChildren(icon(!web ? 'search' : t.url.startsWith('http:') && !/^(localhost|127\.)/.test(site(t.url)) ? 'warn' : 'lock')); $('.sec', omniBox).classList.toggle('bad', web && t.url.startsWith('http:'));
  $('.sec', omniBox).title = web && t.url.startsWith('http:') ? tr('The connection is not encrypted') : ''; omniBox.classList.toggle('busy', !!t.loading);
  const B = q => $(`[data-b=${q}]`); if (B('back')) B('back').disabled = !t.back && !t.past?.length; if (B('fwd')) B('fwd').disabled = !t.fwd; B('reload')?.replaceChildren(icon(t.loading ? 'stop' : 'reload')); B('edit')?.classList.toggle('lit', !!t.editing); B('star')?.classList.toggle('lit', web && S.favs.some(f => f.url === t.url)); B('split')?.classList.toggle('lit', !!S.side);
  const amo = web && t.url.match(/^https:\/\/addons\.mozilla\.org\/(?:[\w-]+\/)?(?:firefox|android)\/addon\/([^/?#]+)/), cws = web && t.url.match(/^https:\/\/chromewebstore\.google\.com\/detail\/(?:[^/?#]+\/)?([a-p]{32})/);
  const from = !S.incognito && (amo ? `https://addons.mozilla.org/firefox/downloads/latest/${amo[1]}/latest.xpi` : cws && crx(cws[1]));
  $('#site').replaceChildren(...(from ? [h('button.chip', { onclick: () => { toast('Downloading and converting the add-on…', { key: 'ext' }); send('extGet', { id: t.id, url: from }); } }, '+ Install in Prizma')] : S.incognito ? [h('span.chip', null, 'Private')] : R?.tab === t.id ? [h('button.chip', { title: 'Room', onclick: roomShow }, T`${R.mates.size + 1} here`)] : []));
  activity(); roomButton();
}
const pretty = u => { try { return decodeURI(u).replace(/^https:\/\/(www\.)?/, '').replace(/^([^/]+)\/$/, '$1'); } catch { return u; } };
function focusOmni() { send('focus', {}); setTimeout(() => { omni.focus(); omni.select(); }, 0); }
function toUrl(q) {
  q = q.trim(); if (/^(https?|file|chrome|chrome-extension|view-source|about|data):/i.test(q)) return q;
  if (/^\/[^/]|^[a-z]:[\\/]/i.test(q)) return 'file://' + encodeURI((q[0] === '/' ? '' : '/') + (S.windows ? q.replace(/\\/g, '/') : q)).replace(/[?#]/g, encodeURIComponent);
  if (/^(localhost|\d{1,3}(\.\d{1,3}){3}|\[[\da-f:]+\])(:\d+)?([/?#].*)?$/i.test(q)) return 'http://' + q;
  if (/^[^\s/?#@]+\.[a-z\u00a1-\uffff]{2,}(:\d+)?([/?#]\S*)?$/i.test(q)) return 'https://' + q;
  const e = S.set.engine === 'own' && S.set.engineUrl.includes('%s') ? S.set.engineUrl : (ENGINES[S.set.engine]?.[1] || ENGINES.google[1]); return e.replace('%s', encodeURIComponent(q));
}
function go(q, newOne) { const url = toUrl(q), t = cur(); closePops(); if (byCode(q)) return drawOmni(); delete omni.dataset.typed; if (newOne) return newTab(url); if (t.kind === 'watch') { omni.blur(); return roomDo({ k: 'nav', url }); } if (t.live) { send('load', { id: t.id, url }); send('focus', { id: t.id }); } else { Object.assign(t, { kind: 'web', url, title: '' }); omni.blur(); activate(t.id); } }
function suggest(q) {
  const w = q.toLowerCase().split(/\s+/).filter(Boolean), seen = new Set(), hit = o => w.every(x => (o.url + ' ' + (o.title || '')).toLowerCase().includes(x));
  const score = o => (site(o.url).startsWith(w[0]) ? 50 : 0) + Math.min(30, (o.n || 1) * 2) + (o.fav ? 25 : 0) + (o.tab ? 12 : 0);
  const list = [...S.tabs.filter(t => t.kind === 'web' && t.id !== S.active).map(t => ({ ...t, tab: t.id })), ...S.favs.map(f => ({ ...f, fav: 1 })), ...S.hist].filter(o => hit(o) && !seen.has(o.url) && seen.add(o.url)).sort((a, b) => score(b) - score(a)).slice(0, 7);
  const direct = toUrl(q), isSearch = !direct.toLowerCase().includes(q.trim().toLowerCase()) || /[?&]q=/.test(direct) && !/^https?:/.test(q);
  return [{ q, title: q, note: isSearch ? T`${tr(ENGINES[S.set.engine]?.[0] || '')} search` : 'Open', ic: isSearch ? 'search' : 'fwd' }, ...list];
}
let sel = 0;
function showSuggest(input, anchor) {
  const q = input.value; if (!q.trim()) return closePops(); const list = suggest(q); sel = 0;
  const rows = list.map((o, i) => h('button.row' + (i ? '' : '.sel'), { tabIndex: -1, onpointerdown: e => { e.preventDefault(); pick(o, e.ctrlKey || e.button === 1); } }, o.ic ? icon(o.ic) : face(o), h('span', null, raw(o.title || pretty(o.url))), h('small', null, o.note || (o.tab ? 'Switch to tab' : pretty(o.url)))));
  POP.rows = rows; POP.pick = i => pick(list[i]);
  if (POP.kind === 'omni' && popped()) { popped().replaceChildren(...rows); return layout(); }
  pop(anchor, rows, { kind: 'omni', width: anchor.offsetWidth, keep: input });
}
const pick = (o, n) => o.tab ? activate(o.tab) : go(o.q || o.url, n);
function wire(input, anchor) {
  input.addEventListener('input', () => { input.dataset.typed = 1; showSuggest(input, anchor()); });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && input.value.trim()) { POP.kind === 'omni' && popped() ? POP.pick(sel) : go(input.value, e.altKey); if (input !== omni) input.value = ''; }
    else if (/^Arrow(Up|Down)$/.test(e.key) && popped() && POP.rows) { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + POP.rows.length) % POP.rows.length; POP.rows.forEach((r, i) => r.classList.toggle('sel', i === sel)); }
    else if (e.key === 'Escape') { delete input.dataset.typed; closePops(); drawOmni(); input.select(); }
  });
}
addEventListener('focusin', e => { if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) send('focus', {}); });
wire(omni, () => omniBox); omni.addEventListener('focus', () => setTimeout(() => omni.select(), 0)); omni.addEventListener('blur', () => { delete omni.dataset.typed; if (POP.kind === 'omni') closePops(); drawOmni(); });

function star() { const t = cur(); if (t.kind !== 'web') return; const i = S.favs.findIndex(f => f.url === t.url); if (i >= 0) { S.favs.splice(i, 1); toast('Removed from favorites'); } else { S.favs.push({ url: t.url, title: t.title, icon: t.icon }); toast('Added to favorites ★'); } saveFavs(); drawOmni(); }
function rail() {
  const items = S.favs.filter(f => f.rail);
  $('#rail').replaceChildren(...items.map(f => h('button.ib' + (tabOf(S.side)?.app === f.url ? '.on' : ''), { title: f.title + '\n' + tr('Click: on the side, middle button: new tab'), onclick: () => railOpen(f), onauxclick: e => e.button === 1 && newTab(f.url), oncontextmenu: e => { e.preventDefault(); pop(e, [item('Open in new tab', 'plus', () => newTab(f.url)), item('Remove from the sidebar', 'stop', () => { f.rail = false; saveFavs(); })]); } }, face({ guess: 1, ...f }))), items.length ? h('hr') : '', h('button.ib', { title: 'Add the current page to the sidebar', onclick: railAdd }, icon('plus')), h('span', { style: 'flex:1' }), h('button.ib', { title: 'Settings', onclick: () => openKind('settings') }, icon('gear')));
}
function railOpen(f) { const t = S.tabs.find(t => t.app === f.url); if (t && S.side === t.id) { S.side = 0; drawTabs(); drawPanes(); } else if (t) dock(t.id); else { const n = newTab(f.url, { side: true, title: f.title, icon: f.icon }); n.app = f.url; } rail(); }
function railAdd() { const t = cur(); if (t.kind !== 'web') return toast('Open a page and I will pin it here'); const f = S.favs.find(f => f.url === t.url); if (f) f.rail = true; else S.favs.push({ url: t.url, title: t.title, icon: t.icon, rail: true }); saveFavs(); }

// ---------------------------------------------------------------- popovers
const POP = {}, popped = () => $('.pop');
function pop(at, kids, { kind = '', width, keep, center, cls = '' } = {}) {
  const again = popped() && kind && POP.kind === kind; closePops(); if (again && !keep) return;
  const p = h('div.pop.glass.hold' + cls, { onanimationend: layout }, kids); if (width) p.style.width = width + 'px'; $('#pops').append(p); Object.assign(POP, { kind, keep });
  const r = at instanceof Event ? new DOMRect(at.clientX, at.clientY, 0, 0) : at?.getBoundingClientRect(), W = innerWidth, H = innerHeight, w = p.offsetWidth, hh = p.offsetHeight, G = 12;
  const x = center ? (W - w) / 2 : Math.max(G, Math.min(W - w - G, keep ? r.x : r.x + r.width / 2 - w / 2)), y = center ? (H - hh) / 2.4 : r.bottom + 8 + hh > H - G && r.y > H / 2 ? r.y - hh - 8 : r.bottom + 8;
  p.style.left = x + 'px'; p.style.top = Math.max(G, y) + 'px'; p.style.setProperty('--ox', center ? '50%' : r.x + r.width / 2 - x + 'px');
  new ResizeObserver(layout).observe(p); relens(); syncKeys(); freeze().then(() => { p.classList.remove('hold'); sendLayout(); }); return p;
}
/** New contents for a menu that is open, without playing its opening again. */
function refill(kind, kids) { const p = popped(); if (POP.kind === kind && !p.matches(':active')) p.replaceChildren(...h('div', null, kids()).childNodes); }
function closePops() { const p = popped(); if (!p) return; if (POP.ext) send('popup', { url: 'about:blank' }); p.remove(); for (const k in POP) delete POP[k]; sendLayout(); syncKeys(); setTimeout(thaw, 150); }
addEventListener('pointerdown', e => { if (!popped() && e.target.closest('#toolbar .ib')) freeze(); }, true); // the still is ready by the time the click opens a menu
addEventListener('pointerdown', e => { if (popped() && !e.target.closest('.pop') && !POP.keep?.parentNode.contains(e.target)) { closePops(); e.target.closest('button')?.addEventListener('click', c => c.stopImmediatePropagation(), { capture: true, once: true }); } }, true);
const item = (t, ic, f, hint) => h('button.row', { onclick: () => { closePops(); f(); } }, icon(ic), h('span', null, t), hint ? h('small', null, hint) : null);
const act = (a, ic) => item(ACT[a][0], ic, ACT[a][2], keyName(S.set.keys[a] ?? ACT[a][1]));
const keyName = k => k.split('+').map(x => ({ left: '←', right: '→' })[x] || tr(x[0].toUpperCase() + x.slice(1))).join(' + ');
/** One with a `key` changes instead of coming again; `on` is what a click on it does. */
function toast(text, { key, on } = {}) {
  let t = key && $(`#toasts [data-key="${key}"]`); const n = h('div.toast.glass', { ...(key && { 'data-key': key }), ...(on && { onclick: () => { n.remove(); layout(); on(); }, style: 'cursor:pointer' }) }, text);
  if (t) { t.replaceChildren(...n.childNodes); clearTimeout(t.end); } else { $('#toasts').append(t = n); relens(); layout(); setTimeout(layout, 700); }
  t.end = setTimeout(() => { t.remove(); relens(); layout(); }, on ? 6000 : 3200);
}

function mainMenu(b) {
  const z = a => () => nav(a);
  pop(b, [act('newtab', 'plus'), act('win', 'win'), act('incog', 'mask'), h('hr'), act('file', 'file'), act('hist', 'hist'), act('dls', 'dl'), item('Manage add-ons', 'ext', () => newTab('chrome://extensions/')), h('hr'),
    h('div.row', null, icon('search'), h('span', null, 'Zoom'), h('button.btn', { onclick: z('out') }, '−'), h('button.btn', { onclick: z('reset') }, '100%'), h('button.btn', { onclick: z('in') }, '+')),
    item('Find on page', 'find', z('find'), keyName('ctrl+f')), item('Print', 'print', z('print'), keyName('ctrl+p')), item('Save page', 'dl', z('savepage')), item('Page source', 'code', z('source')), item('Developer tools', 'code', z('devtools'), 'F12'), h('hr'), styled(cur()?.url) && S.set.theme !== 'goryon' ? item(S.set.yt ? 'Websites as they are' : 'Websites in the browser’s style', 'brush', () => setOpt('yt', !S.set.yt)) : null, act('full', 'full'), act('settings', 'gear'),
    item(UP ? T`Update: ${UP.version}` : 'Check for updates', 'dl', () => UP ? updateAsk() : updateCheck(true), 'Prizma ' + S.version)], { kind: 'menu' });
}
function tabMenu(t, e) {
  pop(e, [item('Put on the side', 'split', () => dock(t.id)), item(t.pin ? 'Unpin' : 'Pin', 'pin', () => { t.pin = !t.pin; drawTabs(); }), item('Duplicate', 'copy', () => newTab(t.url, { opener: t.id })), t.live && item(t.muted ? 'Unmute' : 'Mute', 'mute', () => { t.muted = !t.muted; send('nav', { id: t.id, a: 'mute' }); drawTabs(); }), h('hr'), item('Close', 'stop', () => closeTab(t.id)), item('Close other tabs', 'stop', () => S.tabs.filter(x => x !== t && !x.pin).forEach(x => closeTab(x.id))), S.closed.length ? act('reopen', 'hist') : null]);
}
function sideMenu(b) {
  if (S.side) return toggleSide(); const others = S.tabs.filter(t => t.kind === 'web' && t.id !== S.active), c = cur();
  const chat = S.tabs.find(t => t.kind === 'chat');
  pop(b, [h('h3', null, 'What should go on the side?'), S.incognito ? null : item('Messages', 'chat', () => chat ? dock(chat.id) : newTab('', { kind: 'chat', side: true })), c.kind === 'web' ? item('The page in front', 'split', () => { const id = c.id; newTab(); dock(id); }) : null, ...others.map(t => h('button.row', { onclick: () => { closePops(); dock(t.id); } }, face(t), h('span', null, raw(name(t))))), others.length || c.kind === 'web' ? h('hr') : null, ...S.favs.slice(0, 8).map(f => h('button.row', { onclick: () => { closePops(); newTab(f.url, { side: true, title: f.title, icon: f.icon }); } }, face({ guess: 1, ...f }), h('span', null, raw(f.title))))], { kind: 'side' });
}
function dlKids() {
  const size = n => n > 1e9 ? (n / 1e9).toFixed(2) + ' GB' : n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.ceil(n / 1e3) + ' kB', l = [...S.dls.values()].reverse();
  const ctl = (d, a, n) => h('button.btn', { onclick: () => send('dl', { id: d.id, a, path: d.path }) }, n);
  const rows = () => l.length ? l.map(d => h('div.row', null, h('div', { style: 'flex:1;min-width:0;display:grid;gap:5px' }, h('div', { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, d.name), d.done || d.dead ? null : h('div.bar', null, h('i', { style: `width:${Math.max(0, d.pct)}%` })), h('div.dim', null, d.done ? T`Done · ${size(d.total)}` : d.dead ? 'Interrupted' : `${size(d.got)} / ${d.total > 0 ? size(d.total) : '?'} · ${size(d.speed)}/s`)), ...(d.done ? [ctl(d, 'reveal', 'Folder')] : d.dead ? [] : [ctl(d, d.paused ? 'resume' : 'pause', d.paused ? 'Resume' : 'Pause'), ctl(d, 'cancel', '✕')]))) : [h('p.dim', null, 'You have not downloaded anything in this session yet.')];
  return [h('h3', null, 'Downloads'), ...rows(), h('hr'), act('dls', 'dl')];
}
const dlMenu = b => pop(b, dlKids(), { kind: 'dl', width: 400 });
function profileMenu(b) {
  pop(b, [h('h3', null, S.incognito ? 'Private window' : 'Profiles'), S.incognito ? h('p.dim', null, 'History, cookies and form data are erased when you close it. Downloaded files stay.') : null,
    ...S.profiles.map(p => h('button.row', { onclick: () => { closePops(); if (p.id !== S.profile || S.incognito) send('profile', { a: 'open', pid: p.id }); } }, avatarOf(p), h('span', null, raw(p.name)), p.id === S.profile && !S.incognito ? h('small', null, 'This one') : null)), h('hr'), item('New profile', 'plus', () => profileForm()), act('incog', 'mask'), item('Manage profiles', 'gear', () => { S.page = 'Profiles'; openKind('settings'); redrawSettings(); })], { kind: 'profile', width: 280 });
}
const avatarOf = p => h('span.ava', { style: `--c:${p.color}` }, p.emoji);
function profileForm(p = {}) {
  const EM = ['💎', '🦊', '🐉', '🎮', '🎨', '🚀', '🌸', '⚡', '🐸', '👾', '📚', '🎧'], CO = ['#7c9cff', '#ff7eb6', '#ffb020', '#3ddc97', '#b58cff', '#ff6b5e', '#38c6f4', '#a3a9bd']; let emoji = p.emoji || EM[S.profiles.length % 12], color = p.color || CO[S.profiles.length % 8];
  const n = h('input.field', { value: p.name || '', placeholder: 'Profile name', maxLength: 40 }), av = h('span.ava', { style: 'width:64px;height:64px;font-size:34px;margin:4px auto 12px' }), show = () => { av.textContent = emoji; av.style.setProperty('--c', color); };
  const ok = () => { if (!n.value.trim()) return n.focus(); send('profile', { a: 'save', pid: p.id || '', name: n.value.trim(), emoji, color }); closePops(); }; n.onkeydown = e => { if (e.key === 'Enter') ok(); };
  pop(null, [h('h3', null, p.id ? 'Edit profile' : 'New profile'), av, n, h('div.btns', { style: 'justify-content:center' }, EM.map(x => h('button.btn', { style: 'padding:6px 9px', onclick: () => { emoji = x; show(); } }, x))), h('div.btns', { style: 'justify-content:center' }, CO.map(x => h('button.ava', { style: `--c:${x}`, 'aria-label': T`Color ${x}`, onclick: () => { color = x; show(); } }))), h('div.btns', null, h('button.btn', { onclick: closePops }, 'Cancel'), h('button.btn.go', { onclick: ok }, p.id ? 'Save' : 'Create'))], { kind: 'pform', center: true, width: 340 }); show(); n.focus();
}
function extMenu(b) {
  if (S.incognito) return pop(b, [h('h3', null, 'Add-ons'), h('p.dim', null, 'Add-ons are turned off in private windows.')], { kind: 'ext', width: 300 });
  send('exts'); pop(b, extKids(), { kind: 'ext', width: 340 });
}
function extKids() {
  const l = S.exts, b = $('[data-b=ext]') || $('#toolbar');
  return [h('h3', null, 'Add-ons'), !l ? h('div.row', null, h('span.spin'), h('span', null, 'Loading…')) : l.length ? h('div.grid', null, l.filter(e => e.enabled).map(e => h('button.cell', { title: e.name, onclick: () => extOpen(b, e), oncontextmenu: v => { v.preventDefault(); if (e.options) { closePops(); newTab(e.options); } } }, e.icon ? h('img.fav', { src: e.icon, alt: '' }) : face({ title: e.name, url: '' }), h('span', null, raw(e.name))))) : h('p.dim', null, 'No add-ons yet. You can install them from both Chrome and Firefox.'), h('hr'),
    item('Chrome Web Store', 'plus', () => newTab('https://chromewebstore.google.com/')), item('Firefox add-ons', 'plus', () => newTab('https://addons.mozilla.org/firefox/')), item('Install from file (.xpi, .crx, .zip)', 'dl', () => send('extFile')), item('Manage', 'gear', () => newTab('chrome://extensions/'))];
}
const SIZE = {}; // the last size of every add-on's window: next time it opens at that
function extOpen(b, e) {
  closePops(); const t = cur().live ? cur() : S.tabs.find(t => t.live); // the press is a key that some page has to get
  if (!e.popup) return e.button && t ? send('extClick', { id: t.id, ext: e.id }) : e.options ? newTab(e.options) : toast(T`${e.name} has no window of its own, it works in the background`);
  const z = S.set.zoom, [w, hh] = SIZE[e.id] || [320, 240], show = () => { slot.classList.add('ready'); layout(); }; // the add-on's window is not enlarged with the interface
  const slot = h('div.slot', { style: `width:${w / z}px;height:${hh / z}px;display:grid;place-items:center;border-radius:10px;background:#fff2` }, h('span.spin')); pop(b, [slot], { kind: 'extpop' }); Object.assign(POP, { ext: -(S.win * 10) - 2, addon: e.id, show });
  const k = devicePixelRatio / z; send('popup', { url: e.popup, rect: { w: w * k, h: 600 * k }, ...(e.press && t ? { id: t.id, ext: e.id } : {}) }); setTimeout(show, 1200);
}
const chromium = navigator.userAgent.match(/Chrome\/([\d.]+)/)?.[1] || '158.0.0.0';
const crx = id => `https://clients2.google.com/service/update2/crx?response=redirect&prodversion=${chromium}&acceptformat=crx2,crx3&x=id%3D${id}%26uc`;
/** The stores' newer versions go in by themselves, and so does what an older Prizma has converted worse. */
async function extUpdates() {
  const l = (S.exts || []).filter(e => e.enabled && e.origin?.from), q = l.filter(e => e.origin.from === 'chrome').map(e => `&x=id%3D${e.id}%26uc`).join('');
  if (q) send('extNew', { q: `&prodversion=${chromium}${q}` });
  for (const { name, origin: o } of l.filter(e => e.origin.from === 'firefox')) try {
    const api = p => fetch('https://addons.mozilla.org/api/v5/addons/' + p).then(r => r.json());
    const a = o.ref ? await api(`addon/${encodeURIComponent(o.ref)}/`) : (await api(`search/?type=extension&q=${encodeURIComponent(name.slice(0, 90))}`)).results.find(a => a.guid.replace(/[^a-z0-9]/gi, '_') === o.folder), v = a?.current_version;
    if (v?.file?.url && (o.stale || v.version !== o.version)) send('extGet', { url: v.file.url, quiet: true });
  } catch {} // next time
}
function xpiAsk(x) {
  pop(null, [h('h3', null, T`Install ${x.name}?`), h('p.dim', null, T`Version ${x.version}. It asks for:`), h('p', null, x.perms.length ? x.perms.join(', ').replace('<all_urls>', tr('the data of every website')) : 'No special permission.'), ...x.notes.map(n => h('p', null, '⚠️ ' + tr(n))), h('div.btns', null, h('button.btn', { onclick: closePops }, 'Cancel'), h('button.btn.go', { onclick: () => { closePops(); send('extLoad', { dir: x.dir }); } }, 'Install'))], { kind: 'xpi', center: true, width: 420 });
}

// ---------------------------------------------------------------- default browser
const makeDefault = pdf => send('default', { a: 'set', pdf });
/** Once in the life of a profile, and not over the introduction, which has the same button. */
function defaultAsk() {
  if (S.default !== false || S.set.asked || !S.updatable || popped() || cur()?.kind === 'intro') return; S.set.asked = true; persist();
  pop(null, [h('h3', null, 'Should links open in Prizma?'), h('p', null, 'Links in other programs and web pages saved on your computer would open here. You can change it in the settings at any time.'), h('div.btns', null, h('button.btn', { onclick: closePops }, 'Not now'), h('button.btn.go', { onclick: () => { closePops(); makeDefault(); } }, 'Make it the default'))], { kind: 'default', center: true, width: 380 });
}

// ---------------------------------------------------------------- updates
let UP = null; // the release newer than this one, if there is any
const newer = (a, b) => { const [x, y] = [a, b].map(v => v.replace(/^v/, '').split('.').map(Number)), i = [0, 1, 2].find(i => (x[i] || 0) !== (y[i] || 0)); return i !== undefined && x[i] > (y[i] || 0); };
async function updateCheck(asked) {
  try {
    const r = await (await fetch(`https://api.github.com/repositories/${REPO_ID}/releases/latest`)).json(), a = r.assets?.find(a => a.name === (S.windows ? 'PrizmaSetup.exe' : 'prizma-linux-x64.tar.xz')), sha = /^sha256:([0-9a-f]{64})$/.exec(a?.digest)?.[1];
    if (!sha || !newer(r.tag_name, S.version)) return asked && toast('You have the latest Prizma ✓');
    UP = { version: r.tag_name.replace(/^v/, ''), url: a.browser_download_url, sha, mb: Math.round(a.size / 1e6), text: (r.body || '').replace(/[*#`]/g, '').slice(0, 700) }; toolbar();
    if (asked || localStorage.seen !== UP.version && !popped()) updateAsk(); localStorage.seen = UP.version;
  } catch { if (asked) toast('Updates cannot be reached right now'); }
}
function updateAsk() {
  const go = () => { closePops(); if (!S.updatable) return newTab(`https://github.com/${REPO}/releases/latest`); send('update', { a: 'get', url: UP.url, sha: UP.sha }); UP.pct = 0; updateShow(); };
  if (UP.ready || UP.pct >= 0) return updateShow();
  pop(null, [h('h3', null, T`The new Prizma is here: ${UP.version}`), h('p', { style: 'white-space:pre-line' }, UP.text), h('div.btns', null, h('button.btn', { onclick: closePops }, 'Later'), h('button.btn.go', { onclick: go }, S.updatable ? T`Update (${UP.mb} MB)` : 'Download'))], { kind: 'update', center: true, width: 400 });
}
function updateShow() {
  if (UP.ready) return pop(null, [h('h3', null, 'The new version is ready'), h('p', null, 'You will be using it after a restart. If now is not a good time, it installs itself when you next close the browser.'), h('div.btns', null, h('button.btn', { onclick: closePops }, 'When I close it'), h('button.btn.go', { onclick: () => send('update', { a: 'restart' }) }, 'Restart now'))], { kind: 'updated', center: true, width: 380 });
  pop(null, [h('h3', null, 'Downloading the new version…'), h('div.row', null, h('div.bar', { style: 'flex:1' }, h('i', { style: `width:${UP.pct}%` }))), h('p.dim', null, 'Go on browsing, I will tell you when it is done.')], { kind: 'updating', center: true, width: 380 });
}
/** Add-ons that version 0.1 converted badly: the original has to be fetched again. The folder name is the add-on's id with _ for every sign. */
function oldExts(list) {
  if (!list?.length) return; const id = f => f.replace(/^_(.{8})_(.{4})_(.{4})_(.{4})_(.{12})_$/, '{$1-$2-$3-$4-$5}').replace(/^([^_{]+)_/, '$1@').replace(/_/g, '.');
  pop(null, [h('h3', null, 'An add-on has to be installed again'), h('p', null, 'The previous Prizma converted it badly, so it did not work. The new one handles it well, it only needs a fresh copy.'), ...list.map(f => h('div.row', null, icon('ext'), h('span', null, id(f)), h('button.btn.go', { onclick: () => { closePops(); toast('Downloading and converting…', { key: 'ext' }); send('extGet', { url: `https://addons.mozilla.org/firefox/downloads/latest/${encodeURIComponent(id(f))}/latest.xpi` }); } }, 'Reinstall')))], { kind: 'oldext', center: true, width: 420 });
}

// ---------------------------------------------------------------- start page
let tick;
function startPage(fresh) {
  const s = S.set, g = s.theme === 'goryon', kids = [];
  if (g) kids.push(goryonHero());
  if (s.clock && !g) { const c = h('div.clock'); const f = () => c.textContent = new Date().toLocaleTimeString(S.lang, { hour: S.lang === 'en' ? 'numeric' : '2-digit', minute: '2-digit' }); f(); clearInterval(tick); tick = setInterval(f, 5000); kids.push(c); }
  if (s.hello) { const H = new Date().getHours(), w = H < 5 ? 'It is late' : H < 10 ? 'Good morning' : H < 18 ? 'Have a nice day' : 'Good evening'; kids.push(h('div.hello', null, S.incognito ? 'Private window: every trace disappears when you close it' : g ? 'LÁTLAK! 👀' : tr(w) + (s.name ? `, ${s.name}` : '') + '!')); }
  if (s.finder) { const i = h('input', { placeholder: 'What are you looking for?', spellcheck: false, 'aria-label': 'Search' }), f = h('div.find.glass', null, icon('search'), i); wire(i, () => f); kids.push(f); }
  if (s.tiles) kids.push(h('div.tiles', null, S.favs.map(f => h('button.tile', { title: f.url, onclick: e => e.ctrlKey ? newTab(f.url, { bg: true }) : go(f.url), oncontextmenu: e => { e.preventDefault(); pop(e, [item('Open on the side', 'split', () => newTab(f.url, { side: true })), item(f.rail ? 'Remove from the sidebar' : 'Pin to the sidebar', 'pin', () => { f.rail = !f.rail; saveFavs(); }), item('Edit', 'edit', () => favForm(f)), item('Delete', 'stop', () => { S.favs.splice(S.favs.indexOf(f), 1); saveFavs(); })]); } }, h('div.face.glass', null, face({ guess: 1, ...f })), h('span', null, raw(f.title)))), h('button.tile', { onclick: () => favForm() }, h('div.face.glass', null, icon('plus')), h('span', null, 'New'))));
  return h('div.start' + (fresh ? '.new' : ''), null, kids);
}
function favForm(f) {
  const n = h('input.field', { value: f?.title || '', placeholder: 'Name' }), u = h('input.field', { value: f?.url || '', placeholder: 'https://…', style: 'margin-top:8px' });
  const ok = () => { if (!u.value.trim()) return u.focus(); const url = toUrl(u.value), o = { url, title: n.value.trim() || site(url), icon: f?.url === url ? f.icon : '' }; f ? Object.assign(f, o) : S.favs.push(o); closePops(); saveFavs(); };
  pop(null, [h('h3', null, f ? 'Edit tile' : 'New tile'), n, u, h('div.btns', null, h('button.btn', { onclick: closePops }, 'Cancel'), h('button.btn.go', { onclick: ok }, 'Save'))], { kind: 'fav', center: true, width: 340 }); u.onkeydown = n.onkeydown = e => { if (e.key === 'Enter') ok(); }; n.focus();
}

// ---------------------------------------------------------------- settings page
/** The panels stay where they are, so nothing blinks; only what is in them changes, and another section slides in. */
const redrawSettings = () => {
  for (const p of $$('.pane')) {
    const old = $('.set', p); if (!old) { if ($('.hi', p)) { p.dataset.key = ''; drawPanes(); } continue; }
    const now = settingsPage(), other = old.dataset.page !== now.dataset.page, [nav, box] = old.children; old.dataset.page = now.dataset.page;
    [...now.children[0].children].forEach((e, i) => { nav.children[i].className = e.className; }); if (other) now.children[1].firstChild.classList.add('new'); box.replaceChildren(now.children[1].firstChild); if (other) box.scrollTop = 0;
  }
};
const optRow = i => h('div.opt' + (i.tall || i.type === 'theme' ? '.tall' : ''), { hidden: !!i.hide, 'data-k': 'hide' in i ? i.k : null }, i.n ? h('div.lab', null, i.n, i.s ? h('small', null, i.s) : null) : '', control(i));
function settingsPage(fresh) {
  const sec = SCHEMA.find(s => s[0] === S.page) || SCHEMA[0];
  return h('div.set' + (fresh ? '.new' : ''), { 'data-page': sec[0] }, h('nav.glass', null, h('h2', null, 'Settings'), SCHEMA.map(s => h('button.row' + (s === sec ? '.sel' : ''), { onclick: () => { S.page = s[0]; redrawSettings(); } }, icon(s[1]), h('span', null, s[0])))),
    h('div.glass', null, h('div', null, h('h2', null, sec[0]), sec[2].filter(i => i.n || i.type).map(optRow), sec[2].some(i => i.k) ? h('div.btns', { style: 'justify-content:flex-start;padding:18px 0 0' }, h('button.btn', { onclick: () => { for (const i of sec[2]) if (i.k) S.set[i.k] = structuredClone(i.d); persist(); shift(() => apply()); redrawSettings(); } }, 'Reset')) : '')));
}
/** Moves the mark to this one of a row of choices. */
const mark = b => { for (const x of b.parentNode.children) x.classList.toggle('on', x === b); };
function control(i) {
  const v = S.set[i.k];
  if (i.opts) return h('div.seg', null, Object.entries(i.opts).map(([k, n]) => h('button' + (k === v ? '.on' : ''), { onclick: e => { mark(e.currentTarget); setOpt(i.k, k); } }, n)));
  if (typeof i.d === 'boolean') return h('button.sw', { role: 'switch', 'aria-checked': v, 'aria-label': i.n, onclick: e => { setOpt(i.k, !S.set[i.k]); e.target.setAttribute('aria-checked', S.set[i.k]); } });
  if (i.min != null) { const o = h('output', null, v + i.u); return h('div', { style: 'display:flex;align-items:center;gap:8px' }, h('input', { type: 'range', min: i.min, max: i.max, step: i.step || 1, value: v, 'aria-label': i.n, oninput: e => { o.textContent = e.target.value + i.u; if (!i.late) setOpt(i.k, +e.target.value); }, onchange: i.late && (e => setOpt(i.k, +e.target.value)) }), o); } // late: it moves the slider itself, which would run away from the pointer
  if (i.type === 'color') return h('input', { type: 'color', value: v, 'aria-label': i.n, oninput: e => setOpt(i.k, e.target.value) });
  if (i.type === 'text') return h('input.field', { value: v, placeholder: i.ph || '', style: 'max-width:280px', onchange: e => setOpt(i.k, e.target.value.trim()) });
  if (i.type === 'css') return h('textarea.field', { value: v, spellcheck: false, placeholder: '.tab { border-radius: 0 }', oninput: debounce(e => setOpt('css', e.target.value), 400) });
  if (i.type === 'theme') return h('div.themes', null, Object.entries({ ...THEMES, ...(S.set.unlocked ? { goryon: 'GORYON' } : {}) }).map(([k, n]) => h('button.theme' + (k === v ? '.on' : ''), { 'data-theme': k, onclick: e => { mark(e.currentTarget); setOpt('theme', k); for (const o of $$('.theme.own')) o.dataset.theme = k; } }, n)), S.set.unlocked ? null : h('button.theme.lock', { onclick: () => { S.page = 'Code'; redrawSettings(); } }, '??? 🔒'));
  if (i.type === 'wall') {
    const set = (w, e) => { setOpt('wall', w); e ? mark(e.currentTarget) : redrawSettings(); }, G = ['linear-gradient(135deg,#0f2027,#2c5364)', 'linear-gradient(135deg,#1d1135,#e94057 60%,#f27121)', 'linear-gradient(160deg,#a1c4fd,#c2e9fb)', 'linear-gradient(135deg,#0b0b0f,#0b0b0f)', 'conic-gradient(from 200deg at 50% 60%,#12c2e9,#c471ed,#f64f59,#12c2e9)'];
    const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async e => { const f = e.target.files[0]; if (!f) return; const b = await createImageBitmap(f), k = Math.min(1, 2560 / b.width), c = new OffscreenCanvas(b.width * k, b.height * k); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); const fr = new FileReader(); fr.onload = () => { S.wallpaper = fr.result; store('wallpaper', S.wallpaper); set('img'); }; fr.readAsDataURL(await c.convertToBlob({ type: 'image/webp', quality: .86 })); } });
    return h('div', null, h('div.themes', null, h('button.theme.own' + (v ? '' : '.on'), { 'data-theme': S.set.theme, onclick: e => set('', e) }, 'The theme’s moving background'), G.map(g => h('button.theme' + (v === g ? '.on' : ''), { style: `background:${g}`, 'aria-label': 'Gradient', onclick: e => set(g, e) })), S.wallpaper ? h('button.theme' + (v === 'img' ? '.on' : ''), { style: `background:center/cover url("${S.wallpaper}")`, onclick: e => set('img', e) }, 'My picture') : null), h('div.btns', { style: 'justify-content:flex-start;padding:10px 0 0' }, file, h('button.btn', { onclick: () => file.click() }, 'Choose a picture…'), h('input.field', { style: 'width:300px', placeholder: 'or any CSS background: linear-gradient(…)', onchange: e => CSS.supports('background', e.target.value) ? set(e.target.value) : toast('I do not understand this background') })));
  }
  if (i.type === 'bar') { const c = h('div.chips', null, S.set.bar.map(b => h('button' + (S.set.off.includes(b) ? '.off' : ''), { onclick: e => { if (b === 'omni' || b === 'menu') return toast('This one is always visible, so you cannot lock yourself out'); setOpt('off', S.set.off.includes(b) ? S.set.off.filter(x => x !== b) : [...S.set.off, b]); e.currentTarget.classList.toggle('off'); } }, b === 'omni' ? icon('search') : b === 'profile' ? icon('user') : icon(b), tr(BUTTONS[b][0]).split(':')[0]))); sortable(c, 'button', (a, b) => { const l = [...S.set.bar]; l.splice(b, 0, ...l.splice(a, 1)); setOpt('bar', l); redrawSettings(); }); return c; }
  if (i.type === 'keys') return h('div', null, Object.entries(ACT).map(([a, [n, d]]) => h('div.opt', null, h('div.lab', null, n), h('button', { title: 'Click, then press the new keys', onclick: e => record(e.currentTarget, a) }, h('kbd', null, keyName(S.set.keys[a] ?? d) || 'none')))));
  if (i.type === 'profiles') return h('div', null, S.profiles.map(p => h('div.opt', null, avatarOf(p), h('div.lab', null, raw(p.name), p.id === S.profile ? h('small', null, 'You are using this one now') : null), h('button.btn', { onclick: () => profileForm(p) }, 'Edit'), p.id === S.profile ? '' : [h('button.btn', { onclick: () => send('profile', { a: 'open', pid: p.id }) }, 'Open'), h('button.btn', { onclick: () => pop(null, [h('h3', null, T`Delete this profile: ${p.name}?`), h('p', null, 'All of its passwords, cookies, history, add-ons and reshaped pages are erased for good. This cannot be undone.'), h('div.btns', null, h('button.btn', { onclick: closePops }, 'Cancel'), h('button.btn.go', { onclick: () => { closePops(); send('profile', { a: 'delete', pid: p.id }); } }, 'Delete for good'))], { center: true, width: 380 }) }, 'Delete')])), h('div.btns', { style: 'justify-content:flex-start;padding:14px 0' }, h('button.btn.go', { onclick: () => profileForm() }, '+ New profile')));
  if (i.type === 'friends') return friendsSettings();
  if (i.type === 'io') { const t = h('textarea.field', { spellcheck: false, value: JSON.stringify(S.set, null, 1) }); return h('div', null, t, h('div.btns', { style: 'padding:8px 0' }, h('button.btn', { onclick: () => { t.select(); document.execCommand('copy'); toast('Copied to the clipboard'); } }, 'Copy'), h('button.btn.go', { onclick: () => { try { S.set = clean(JSON.parse(t.value)); persist(); apply(); redrawSettings(); toast('Settings loaded'); } catch { toast('This is not a valid settings file'); } } }, 'Load'))); }
  if (i.type === 'lang') return langs();
  if (i.type === 'default') { if (S.default === undefined) send('default'); return S.default ? h('span.dim', null, 'Prizma is the default ✓') : h('div.btns', { style: 'padding:0' }, h('button.btn.go', { onclick: () => makeDefault() }, 'Make it the default'), S.windows ? null : h('button.btn', { onclick: () => makeDefault(true) }, 'Open PDF files with it')); }
  if (i.type === 'intro') return h('button.btn', { onclick: () => { introAt = 0; openKind('intro'); redrawSettings(); } }, 'Open');
  if (i.type === 'engine') return h('button.btn', { onclick: () => newTab('chrome://settings/') }, 'Open');
  if (i.type === 'secret') { const f = h('input.field', { placeholder: 'Code…', style: 'font-size:22px;text-align:center;letter-spacing:.12em;padding:16px', spellcheck: false, 'aria-label': 'Code' }); const go = () => { if (f.value.trim().toLowerCase() === 'goryon') unlock(); else { f.animate([{ translate: '-9px' }, { translate: '9px' }, { translate: '-5px' }, { translate: '0' }], 260); toast('This code does not open anything 🤔'); } }; f.onkeydown = e => { if (e.key === 'Enter') go(); }; return h('div', null, f, h('div.btns', { style: 'padding:12px 0' }, h('button.btn.go', { onclick: go }, 'Redeem'))); }
  return '';
}
/** Keeps only known settings of the right type, so a bad import cannot break the interface. */
const clean = o => { const r = { ...structuredClone(DEF), unlocked: !!o?.unlocked, intro: !!o?.intro, asked: !!o?.asked }; for (const k in DEF) if (o && typeof o[k] === typeof DEF[k] && Array.isArray(o[k]) === Array.isArray(DEF[k]) && o[k] !== null) r[k] = o[k]; if (r.startup === 'restore') r.startup = 'start'; /* the default until 1.2 */ for (const b in BUTTONS) if (!r.bar.includes(b)) r.bar.splice(r.bar.indexOf('profile'), 0, b); if (r.theme === 'goryon' && !r.unlocked) r.theme = 'aurora'; return r; };
function record(btn, a) {
  const k = $('kbd', btn); k.classList.add('rec'); k.textContent = tr('Press it…'); send('keys', { list: [] });
  const f = e => { e.preventDefault(); e.stopPropagation(); if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return; removeEventListener('keydown', f, true); const base = e.code.replace(/^(Key|Digit)/, '').replace(/^Arrow/, '').replace('Comma', ',').toLowerCase(), mods = (e.ctrlKey ? 'ctrl+' : '') + (e.altKey ? 'alt+' : '') + (e.shiftKey ? 'shift+' : ''); if (base !== 'escape') { if (e.ctrlKey && e.altKey) toast('Ctrl + Alt would clash with AltGr'); else if (!/^([a-z0-9,]|f\d+|tab|left|right)$/.test(base) || (!mods && !/^f\d/.test(base))) toast('It needs Ctrl or Alt, or a function key'); else { const c = mods + base; for (const o in ACT) if (o !== a && (S.set.keys[o] ?? ACT[o][1]) === c) S.set.keys[o] = ''; S.set.keys[a] = c; persist(); } } syncKeys(); redrawSettings(); };
  addEventListener('keydown', f, true);
}

// ---------------------------------------------------------------- languages and the introduction
const LANGS = { en: 'English', hu: 'Magyar', de: 'Deutsch', es: 'Español', fr: 'Français' };
const langs = () => h('div.seg', null, Object.entries(LANGS).map(([k, n]) => h('button' + (k === S.lang ? '.on' : ''), { lang: k, onclick: () => send('lang', { code: k }) }, n)));
function speak(m) {
  S.lang = document.documentElement.lang = m.lang; DICT = m.dict; for (const [e, a, s] of STATIC) e.setAttribute(a, tr(s));
  const wc = (a, i, t) => h('button', { title: t, onclick: () => send('win', { a }) }, icon(i)); $('#winctl').replaceChildren(wc('min', 'min', 'Minimize'), wc('max', 'max', 'Maximize'), wc('close', 'stop', 'Close')); askBounds();
}
/** Shown once in every profile. The first two steps fill the window; from the third on the browser itself is around it, so what is chosen there shows at once. */
let introAt = 0, introWas = -1;
function introPage() {
  const opt = k => optRow(ITEMS.find(i => i.k === k));
  const card = (ic, n, t) => h('div.glass', null, icon(ic), h('h3', null, n), h('p', null, t)), go = n => { introAt = n; redrawSettings(); };
  const steps = [
    () => [h('img.prism', { src: 'logo.svg', alt: '' }), h('h1', null, 'Welcome to Prizma'), h('p', null, 'A browser made of glass, shaped by you.'), langs()],
    () => [h('h1', null, 'Make it yours'), h('p', null, 'Click on what you like, it changes right away.'), h('div.glass', null, ['theme', 'mode', 'yt'].map(opt))],
    () => [h('h1', null, 'Your place, your order'), h('p', null, 'Where should the tabs be, and what should I call you?'), h('div.glass', null, ['tabs', 'rail', 'name'].map(opt), optRow(SCHEMA[0][2].find(i => i.type === 'default')))],
    () => [h('h1', null, 'Four things worth trying'), h('div.cards', null, card('edit', 'Reshape any page', T`Press ${keyName(S.set.keys.edit ?? ACT.edit[1])}, then move, recolor, paint over or replace anything on a website. It stays that way.`), card('ext', 'Chrome and Firefox add-ons', 'Both stores work: open an add-on’s page and install it with one click.'),
      card('split', 'Two pages at once', 'Pin sites to the sidebar and they open next to the page you are on.'), card('friends', 'Browse together', 'Invite a friend: they see your tab live, and can click in it too if you let them.'))],
  ], end = introAt === steps.length - 1, done = () => closeTab(S.tabs.find(t => t.kind === 'intro').id), fresh = introAt !== introWas; introWas = introAt;
  const next = h('button.btn.go', { onclick: () => end ? done() : go(introAt + 1) }, end ? 'Start browsing' : 'Next'); if (fresh) setTimeout(() => { send('focus', {}); next.focus(); }, 60);
  return h('div.hi' + (fresh ? '.new' : ''), null, h('div.drag'), steps[introAt](), h('div.foot', null, h('button.btn', { onclick: () => introAt ? go(introAt - 1) : done() }, introAt ? 'Back' : 'Skip'), h('span', { 'aria-hidden': true }, steps.map((_, i) => h('i' + (i === introAt ? '.on' : '')))), next));
}

// ---------------------------------------------------------------- GORYON
function goryonHero() {
  const eye = (x, y) => h('i.eye', { style: `left:${x}%;top:${y}%` }, h('i'));
  return h('div.gory', null, h('img', { src: LOGO, alt: 'GORYON' }), eye(-6, 30), eye(97, 22));
}
addEventListener('pointermove', e => { for (const p of $$('.eye > i')) { const r = p.parentNode.getBoundingClientRect(), a = Math.atan2(e.clientY - r.y - r.height / 2, e.clientX - r.x - r.width / 2); p.style.transform = `translate(${Math.cos(a) * r.width * .22}px,${Math.sin(a) * r.height * .22}px)`; } }, { passive: true });
function goryonWall() {
  $('#splat')?.remove(); if (S.set.theme !== 'goryon') return; const ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'), add = (n, o) => { const x = document.createElementNS(ns, n); for (const k in o) x.setAttribute(k, o[k]); s.append(x); }; s.id = 'splat'; s.setAttribute('viewBox', '-100 -100 200 200'); s.setAttribute('preserveAspectRatio', 'xMidYMid slice');
  const rnd = i => Math.abs(Math.sin(i * 91.7) * 4375.5) % 1; let d = ''; const N = 26; for (let i = 0; i < N; i++) { const a = i / N * 6.283, b = (i + .5) / N * 6.283, r = 62 + rnd(i) * 9, R = 74 + rnd(i + 50) * 12; d += `${i ? 'Q' : 'M'}${i ? `${Math.cos(a - .12) * R * 1.35} ${Math.sin(a - .12) * R * .62} ` : ''}${Math.cos(a) * r * 1.35} ${Math.sin(a) * r * .62}`; } add('path', { d: d + 'Z', fill: '#ff0' });
  for (let i = 0; i < 40; i++) { const a = i / 40 * 6.283 + rnd(i) * .06, r = 50 + rnd(i + 9) * 5, l = r + 9 + rnd(i + 3) * 7, w = rnd(i + 7) * .05; add('path', { d: `M${Math.cos(a) * r * 1.35} ${Math.sin(a) * r * .62}Q${Math.cos(a + w) * (r + 5) * 1.35} ${Math.sin(a + w) * (r + 5) * .62} ${Math.cos(a) * l * 1.35} ${Math.sin(a) * l * .62}`, class: 'ray', style: `animation-delay:${-rnd(i) * 3}s` }); } $('#wall').append(s);
}
function unlock() {
  S.set.unlocked = true; S.set.theme = 'goryon'; persist(); apply(); redrawSettings();
  const o = h('div#boom', null, h('img', { src: LOGO, alt: '' }), h('b', null, 'LÁTLAK! 👀'), Array.from({ length: 26 }, () => h('i.eye', { style: `left:${Math.random() * 96}%;top:${Math.random() * 94}%;animation-delay:${Math.random() * .9}s;scale:${.6 + Math.random() * 1.4}` }, h('i')))); document.body.append(o); setTimeout(() => o.classList.add('bye'), 3300); setTimeout(() => { o.remove(); openKind('start'); }, 3900);
}

// ---------------------------------------------------------------- events from the Rust side
const ON = {
  init(m) {
    speak(m);
    Object.assign(S, { win: m.win, first: m.first && !m.incognito, incognito: m.incognito, profile: m.profile, profiles: m.profiles, version: m.version, windows: m.windows, updatable: m.updatable, wallpaper: m.wallpaper || '', hist: m.history || [] }); LOGO = m.logo; FACE = m.face; S.set = clean(m.settings);
    S.favs = m.favs || [['https://www.youtube.com/', 'YouTube', 1], ['https://www.google.com/', 'Google'], ['https://mail.google.com/', 'Gmail'], ['https://discord.com/app', 'Discord', 1], [`https://${S.lang}.wikipedia.org/`, 'Wikipedia', 1], ['https://github.com/', 'GitHub']].map(([url, title, r]) => ({ url, title, rail: !!r }));
    document.body.classList.toggle('incognito', S.incognito); document.documentElement.classList.toggle('incognito', S.incognito);
    $('#plus').append(icon('plus')); $('#plus').onclick = () => newTab();
    $('#tabbar').ondblclick = e => e.target.closest('.tab,button') || send('win', { a: 'max' });
    apply(); const old = m.session?.tabs || []; let on;
    if (m.alive.length && !m.adopt) { // the interface has crashed, its pages have not
      for (const o of old) { const i = m.alive.findIndex(a => a.url === o.url); if (i < 0) newTab(o.url, { ...o, lazy: true }); else S.tabs.push({ ...o, ...m.alive.splice(i, 1)[0], kind: 'web', live: true }); if (o.on) on = S.tabs.at(-1).id; }
      S.tabs.push(...m.alive.map(t => ({ ...t, kind: 'web', live: true, icon: '' }))); m.urls = [];
    } else if (S.set.startup === 'tabs' && !m.incognito) for (const t of old) { const n = newTab(t.url, { ...t, lazy: true }); if (t.on) on = n.id; } else if (!m.incognito) S.closed = old.map((t, at) => ({ ...t, at })); // the last ones come back like any closed tab
    if (m.adopt) ON.adopt({ tab: m.adopt }); else if (m.urls.length) m.urls.forEach(u => newTab(toUrl(u))); else if (S.tabs.length) activate(on || S.tabs[0].id); else if (S.set.startup === 'url' && S.set.homeUrl && !m.incognito) newTab(toUrl(S.set.homeUrl)); else newTab();
    if (S.first && !S.set.intro && !m.urls.length) openKind('intro');
    friendsStart(m.friends); if (S.first) { setTimeout(updateCheck, 8e3); setInterval(updateCheck, 6 * 36e5); setTimeout(extUpdates, 3e4); setInterval(extUpdates, 12 * 36e5); setTimeout(oldExts, 1500, m.oldExts); setTimeout(send, 3e3, 'default'); } setTimeout(send, 2500, 'exts');
  },
  lang(m) { speak(m); chatPage.el = null; if (R) R.view = roomView(); for (const t of S.tabs) if (t.el) t.el.key = ''; for (const p of $$('.pane')) p.dataset.key = ''; apply(); drawTabs(); drawPanes(); send('title', { text: name(cur()) + ' – Prizma' }); },
  tab(m) {
    const t = tabOf(m.id); if (!t) return; const { t: _, id, ...o } = m;
    if (S.set.theme === 'goryon' && isYT(o.url ?? t.url)) delete o.icon; // the theme's own icon: it would stay in the favourites and the history
    if (o.url !== undefined && o.url !== t.url) { t.icon = ''; } Object.assign(t, o); if (o.icon === null) t.icon = ''; if (t.hub) return;
    if ((o.title || o.icon) && S.set.remember && !S.incognito && /^https?:/.test(t.url)) { let e = S.hist.find(x => x.url === t.url); if (!e) { S.hist.unshift(e = { url: t.url, n: 0 }); S.hist.length = Math.min(S.hist.length, 3000); } if (o.title) { e.n++; e.title = o.title; } if (t.icon) e.icon = t.icon; saveHist(); }
    if (o.icon) { const f = S.favs.find(f => site(f.url) === site(t.url)); if (f && f.icon !== o.icon) { f.icon = o.icon; saveFavs(); } }
    drawTab(t); if (id === S.active) { drawOmni(); if (o.title) send('title', { text: name(t) + ' – Prizma' }); } roomInfo(t); saveSession();
  },
  created(m) { const t = tabOf(m.id); if (!t) return send('close', m); t.live = true; t.waking = false; if (t.hub) return chatDraw(true); if (sharing() && R.tab === m.id) roomFilm(); drawTab(t); drawPanes(); if (m.id === S.active && document.activeElement !== omni) send('focus', { id: m.id }); },
  closed(m) { const t = tabOf(m.id); if (t?.hub) return hubGone(m.id); if (!t?.nap) return gone(m.id); t.nap = t.live = t.back = t.fwd = false; if ([S.active, S.side].includes(t.id)) wake(t); drawTab(t); drawPanes(); },
  nap(m) { const t = tabOf(m.id); if (t) Object.assign(t, { nap: true, past: [...t.past || [], ...m.back] }); },
  over(m) { $('#tabbar').classList.toggle('over', !!m.on); },
  /** A tab comes from another window, onto this place of the strip. */
  adopt({ tab, x, y }) {
    ON.over({}); const v = /left|right/.test(S.set.tabs), z = S.set.zoom, i = x == null ? -1 : S.tabs.findIndex(t => { const r = t.el.getBoundingClientRect(); return v ? y / z < r.y + r.height / 2 : x / z < r.x + r.width / 2; });
    S.tabs.splice(i < 0 ? S.tabs.length : i, 0, tab); activate(tab.id);
  },
  first() { S.first = !S.incognito; saveSession(); },
  saved(m) { if (m.key === 'settings') { S.set = clean(m.value); apply(); redrawSettings(); } else if (m.key === 'favs') { S.favs = m.value; rail(); refreshStart(); } else S.hist = m.value; },
  popup(m) { const i = S.tabs.findIndex(t => t.id === m.opener || t.kind === 'chat' && tabOf(m.opener)?.hub); S.tabs.splice(i + 1, 0, { id: m.id, url: m.url, title: '', kind: 'web', live: true, loading: true, opener: m.opener }); if (m.bg) return drawTabs(); activate(m.id); roomFollow(tabOf(m.id)); },
  open(m) { const t = newTab(toUrl(m.url), m); if (!m.bg && !m.side) roomFollow(t); },
  focus() { if (POP.kind !== 'xpi') closePops(); omni.blur(); document.activeElement?.blur?.(); },
  async shot(m) {
    if (m.for) return shots.get(m.for)?.(m.data); const my = still, i = new Image(); if (!my?.left.has(m.id)) return;
    if (m.data) { i.src = 'data:image/webp;base64,' + m.data; await i.decode().catch(() => {}); my.size[m.id] = i.width; const p = spots().get(m.id); if (p) p.style.backgroundImage = `url(${i.src}), linear-gradient(#fff, #fff)`; } // white: pages without a background are transparent here
    my.left.delete(m.id); if (!my.left.size) requestAnimationFrame(() => requestAnimationFrame(my.ok)); // painted by then
  },
  async frame(m) {
    const p = spots().get(m.id), pic = p && live.has(m.id) && await createImageBitmap(new Blob([Uint8Array.fromBase64(m.data)])).catch(() => 0);
    if (pic && live.has(m.id)) { let c = $('canvas', p); if (!c) p.append(c = h('canvas')); c.width = pic.width; c.height = pic.height; c.getContext('bitmaprenderer').transferFromImageBitmap(pic); }
    send('shown', { id: m.id, n: m.n });
  },
  key(m) { if (m.k === 'escape') return closePops(); if (m.k === 'f5') return nav('reload'); if (/^ctrl\+\d$/.test(m.k)) { const n = +m.k[5], l = S.tabs; const t = n === 9 ? l.at(-1) : l[n - 1]; return t && activate(t.id); } const a = Object.keys(ACT).find(a => (S.set.keys[a] ?? ACT[a][1]) === m.k); if (a) ACT[a][2](); },
  do(m) { ({ tab: ACT.newtab, window: ACT.win, incognito: ACT.incog })[m.a][2](); },
  fullscreen(m) { document.body.classList.toggle('full', m.on); layout(); },
  bounds(m) { document.body.classList.toggle('full', m.full && (document.body.classList.contains('full') || /^(web|watch)$/.test(cur()?.kind))); $('#winctl button:nth-child(2)')?.replaceChildren(icon(m.max ? 'rest' : 'max')); layout(); },
  profiles(m) { S.profiles = m.list; toolbar(); redrawSettings(); },
  exts(m) { S.exts = Array.isArray(m.list) ? m.list : []; refill('ext', extKids); },
  xpi(m) { xpiAsk(m.ext); },
  extNew(m) { for (const a of new DOMParser().parseFromString(m.xml || '', 'text/xml').querySelectorAll('app')) { const o = S.exts?.find(e => e.id === a.getAttribute('appid'))?.origin, v = a.querySelector('updatecheck')?.getAttribute('version'); if (v && o && (o.stale || v !== o.version)) send('extGet', { url: crx(a.getAttribute('appid')), quiet: true }); } },
  extDl(m) { toast(T`Downloading the add-on: ${m.pct}%`, { key: 'ext' }); },
  go(m) { activate(m.id); },
  fromExt({ ext, ask: a }) {
    const e = S.exts?.find(e => e.id === ext);
    if ('open' in a) newTab(a.open && toUrl(a.open), { bg: a.bg });
    else if ('side' in a) { const t = S.tabs.find(t => t.app === 'ext:' + ext); if (t) closeTab(t.id); if (a.side) newTab(a.side, { side: true, title: e?.name, icon: e?.icon, app: 'ext:' + ext }); }
    else if (a.popup) extOpen($('[data-b=ext]') || $('#toolbar'), { ...e, id: ext, popup: a.popup, press: false }); else if (POP?.addon === ext) closePops();
  },
  popsize(m) {
    const s = $('.pop .slot'), p = popped(), z = S.set.zoom; if (!s || m.w < 40) return; // the blank page left by the previous one
    SIZE[POP.addon] = [m.w, m.h]; s.style.width = m.w / z + 'px'; s.style.height = Math.min(m.h / z, innerHeight - 140) + 'px'; p.style.left = Math.max(12, Math.min(innerWidth - p.offsetWidth - 12, p.offsetLeft)) + 'px';
    clearTimeout(POP.t); POP.t = setTimeout(POP.show, 60); layout(); // it grows in steps while it loads
  },
  dl(m) { const fresh = !S.dls.has(m.id), was = S.dls.get(m.id); S.dls.set(m.id, m); if (fresh && !m.done && m.name) toast(T`Downloading: ${m.name}`); if (m.done && !was?.done) toast(T`Done: ${m.name}`); const b = $('[data-b=dl]'); if (b) { const busy = [...S.dls.values()].some(d => !d.done && !d.dead); b.replaceChildren(icon('dl'), busy ? h('span.badge') : ''); } refill('dl', dlKids); },
  toast(m) { toast(m.text); },
  default(m) {
    S.default = m.on; if (m.set) toast(m.error != null ? 'That did not work. You can choose Prizma in the settings of your system.' : S.windows ? 'Choose Prizma in the window that has opened' : 'Done ✓'); if (S.page === undefined || S.page === 'Appearance' || cur()?.kind === 'intro') redrawSettings(); defaultAsk();
  },
  update(m) {
    if (m.error) { delete UP.pct; if (/^updat/.test(POP.kind)) closePops(); return toast(T`The update did not work: ${tr(m.error)}`); }
    if (m.ready) { UP.ready = true; return updateShow(); } UP.pct = Math.max(0, m.pct); const i = POP.kind === 'updating' && $('.pop .bar i'); if (i) i.style.width = UP.pct + '%';
  },
  friends(m) { friendsStart(m.data, true); },
  cast(m) { roomCast(m.d); },
  hub(m) { hubHeard(m); },
  page(m) { const t = tabOf(m.id); if (!t || m.msg === 'save') return; t.editing = m.msg === 'opened'; drawOmni(); },
};
window.P = { on(m) { ON[m.t]?.(m); } };
addEventListener('DOMContentLoaded', () => { const boot = setInterval(() => { if (window.native) { clearInterval(boot); send('ready'); } }, 4); }); // the other scripts have to be there
