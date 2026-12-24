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
/** T`Hello ${name}`: looked up as "Hello {0}", so a translation can put its parts in another order. */
const T = (parts, ...v) => tr(parts.reduce((a, p, i) => `${a}{${i - 1}}${p}`)).replace(/\{(\d)\}/g, (_, i) => v[i]);
const debounce = (f, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(f, ms, ...a); }; };
const ICONS = {
  back: 'M15 5l-7 7 7 7', fwd: 'M9 5l7 7-7 7', reload: 'M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7', stop: 'M6 6l12 12M18 6L6 18', home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z', edit: 'M4 20l10.5-10.5M13 8l3 3M17 3v4M15 5h4M20 12v3M18.5 13.5h3M7 4v3M5.5 5.5h3',
  split: 'M4 5h16v14H4zM13 5v14', ext: 'M10 5a2 2 0 1 1 4 0v1h4v4h1a2 2 0 1 1 0 4h-1v5h-5v-1a2 2 0 1 0-4 0v1H5v-5h1a2 2 0 1 0 0-4H5V6h5z', dl: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  menu: 'M5 12h.01M12 12h.01M19 12h.01', plus: 'M12 5v14M5 12h14', lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3', warn: 'M12 4l9 16H3zM12 10v4M12 17h.01', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M16 16l5 5',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4M9 14.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4', mask: 'M3 10c3-2 15-2 18 0-1 7-6 7-9 4-3 3-8 3-9-4zM7.5 11h2M14.5 11h2',
  win: 'M4 6h16v13H4zM4 10h16', min: 'M5 12h14', max: 'M6 6h12v12H6z', rest: 'M5 9h10v10H5zM9 9V5h10v10h-4', pin: 'M9 4h6l-1 6 3 3H7l3-3zM12 13v7', mute: 'M4 10v4h4l5 4V6L8 10zM17 10l4 4M21 10l-4 4', copy: 'M8 8h11v11H8zM5 15V5h10',
  hist: 'M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4M12 8v4l3 2', eye: 'M3 12c4-7 14-7 18 0-4 7-14 7-18 0zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6', find: 'M4 6h9M4 11h6M4 16h5M15 11a4 4 0 1 0 0 8 4 4 0 0 0 0-8M18 18l3 3', print: 'M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z',
  friends: 'M9 5a3.3 3.3 0 1 0 0 6.600A3.3 3.3 0 0 0 9 5M3 19c.8-5.500 11.200-5.500 12 0M15.500 5.300a3 3 0 0 1 .5 5.900M17.500 14c2 .600 3.200 2.300 3.500 5',
  code: 'M9 7l-5 5 5 5M15 7l5 5-5 5', full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', brush: 'M4 20c4 0 6-1 6-4M10 16L20 4l-3-1L8 13z', key: 'M4 7h16v10H4zM8 11h.01M12 11h.01M16 11h.01M8 14h8', user: 'M12 5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7M5 20c1-5 13-5 14 0', anim: 'M3 12c3-9 5-9 7 0s4 9 7 0M17 12h4',
};
function icon(n) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS(s.namespaceURI, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'i'); p.setAttribute('d', ICONS[n] || ''); if (n === 'menu') p.setAttribute('stroke-width', 3); s.append(p); return s;
}
const hue = t => [...t].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
const site = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const isYT = u => /(^|\.)youtube\.com$/.test(site(u));
const REPO = 'gerixon0405-lgtm/prizma';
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
const S = { tabs: [], active: 0, side: 0, set: {}, favs: [], hist: [], profiles: [], profile: '', closed: [], dls: new Map(), exts: null, incognito: false, windows: false, version: '' };
const tabOf = id => S.tabs.find(t => t.id === id), cur = () => tabOf(S.active);
let seq = 0; const newId = () => Date.now() * 100 + (seq++ % 100);
const store = (key, value) => send('save', { key, value });
const saveSession = debounce(() => { if (S.first) store('session', { tabs: S.tabs.filter(t => t.kind === 'web').map(({ id, url, title, icon, pin }) => ({ url, title, icon, pin, on: id === S.active })) }); }, 800);
const saveHist = debounce(() => store('history', S.hist), 3000);
const saveFavs = () => { store('favs', S.favs); rail(); refreshStart(); };

const ENGINES = { google: ['Google', 'https://www.google.com/search?q=%s'], ddg: ['DuckDuckGo', 'https://duckduckgo.com/?q=%s'], bing: ['Bing', 'https://www.bing.com/search?q=%s'], brave: ['Brave', 'https://search.brave.com/search?q=%s'], startpage: ['Startpage', 'https://www.startpage.com/do/search?q=%s'], own: ['Saját', ''] };
const THEMES = { aurora: 'Aurora', ejfel: 'Éjfél', naplemente: 'Naplemente', menta: 'Menta', cseresznye: 'Cseresznye', grafit: 'Grafit' };
const ACT = {
  newtab: ['Új lap', 'ctrl+t', () => newTab()], close: ['Lap bezárása', 'ctrl+w', () => closeTab(S.active)], reopen: ['Bezárt lap visszanyitása', 'ctrl+shift+t', () => reopen()],
  next: ['Következő lap', 'ctrl+tab', () => step(1)], prev: ['Előző lap', 'ctrl+shift+tab', () => step(-1)], omni: ['Címsor', 'ctrl+l', () => focusOmni()],
  reload: ['Újratöltés', 'ctrl+r', () => nav('reload')], hard: ['Újratöltés gyorsítótár nélkül', 'ctrl+shift+r', () => nav('hard')], back: ['Vissza', 'alt+left', () => nav('back')], fwd: ['Előre', 'alt+right', () => nav('forward')],
  edit: ['Edit mód', 'ctrl+e', () => edit()], split: ['Oldal melléhelyezése', 'ctrl+shift+e', () => toggleSide()], win: ['Új ablak', 'ctrl+n', () => send('win', { a: 'new' })], incog: ['Privát ablak', 'ctrl+shift+n', () => send('win', { a: 'incognito' })],
  star: ['Kedvencekhez', 'ctrl+d', () => star()], settings: ['Beállítások', 'ctrl+,', () => openKind('settings')], hist: ['Előzmények', 'ctrl+h', () => newTab('chrome://history/')], dls: ['Letöltések', 'ctrl+j', () => newTab('chrome://downloads/')], full: ['Teljes képernyő', 'f11', () => send('win', { a: 'full' })],
};
const BUTTONS = {
  back: ['Vissza', () => nav('back')], fwd: ['Előre', () => nav('forward')], reload: ['Újratöltés', () => cur()?.loading ? nav('stop') : nav('reload')], home: ['Kezdőlap', () => home()], omni: ['Címsor'],
  star: ['Kedvenc', () => star()], edit: ['Edit mód: szabd át ezt az oldalt', () => edit()], split: ['Oldalra tesz', b => sideMenu(b)], ext: ['Bővítmények', b => extMenu(b)], dl: ['Letöltések', b => dlMenu(b)], friends: ['Barátok és közös böngészés', b => friendsMenu(b)], profile: ['Profilok', b => profileMenu(b)], menu: ['Menü', b => mainMenu(b)],
};
/** Every setting: k key, n name, d default, plus v (CSS variable) or a (data attribute). The settings page is generated from this. */
const SCHEMA = [
  ['Megjelenés', 'brush', [
    { k: 'theme', n: 'Téma', d: 'aurora', a: 'theme', type: 'theme' }, { k: 'mode', n: 'Világosság', d: 'dark', a: 'mode', opts: { dark: 'Sötét', light: 'Világos' } }, { k: 'accent', n: 'Kiemelőszín', d: '#7c9cff', v: '--accent', type: 'color' },
    { k: 'yt', get hide() { return S.set.theme === 'goryon'; }, n: 'YouTube a böngésző stílusában', d: false, s: 'A YouTube is megkapja a böngésző hátterét, üvegét, színeit és animációit.' },
    { k: 'wall', n: 'Háttér', d: '', type: 'wall', tall: 1 }, { k: 'font', n: 'Betűtípus', d: '', type: 'text', s: 'Bármely telepített betűtípus neve', ph: 'Rendszer alapértelmezett' }, { k: 'zoom', n: 'Felület mérete', d: 1, late: 1, min: .8, max: 1.5, step: .05, u: '×' }]],
  ['Üveghatás', 'eye', [
    { k: 'lens', n: 'Fénytörés', d: 26, min: 0, max: 80, u: '', s: 'Mennyire hajlítja meg az üveg széle a mögötte lévő képet' }, { k: 'blur', n: 'Elmosás', d: 8, v: '--blur', min: 0, max: 50, u: 'px' }, { k: 'tint', n: 'Üveg sűrűsége', d: 14, v: '--tint', min: 0, max: 80, u: '%' }, { k: 'sat', n: 'Színtelítettség', d: 170, v: '--sat', min: 50, max: 300, u: '%' },
    { k: 'rim', n: 'Peremfény', d: .6, v: '--rim', min: 0, max: 1, step: .05, u: '' }, { k: 'glow', n: 'A fény kövesse az egeret', d: true }, { k: 'round', n: 'Üveg lekerekítése', d: 18, v: '--round', min: 0, max: 40, u: 'px' }, { k: 'page', n: 'Weboldal lekerekítése', d: 14, v: '--page', min: 0, max: 40, u: 'px' }, { k: 'gap', n: 'Térközök', d: 8, v: '--gap', late: 1, min: 0, max: 28, u: 'px' }]],
  ['Elrendezés', 'win', [
    { k: 'tabs', n: 'Lapfülek helye', d: 'top', a: 'tabs', opts: { top: 'Fent', bottom: 'Lent', left: 'Balra', right: 'Jobbra' } }, { k: 'shape', n: 'Lapfülek alakja', d: 'round', a: 'shape', opts: { round: 'Lekerekített', pill: 'Kapszula', square: 'Szögletes' } }, { k: 'tabw', n: 'Lapfülek szélessége', d: 210, v: '--tabw', late: 1, min: 90, max: 340, u: 'px' },
    { k: 'rail', n: 'Oldalsáv', d: 'left', a: 'rail', opts: { left: 'Balra', right: 'Jobbra', off: 'Kikapcsolva' } }, { k: 'dock', n: 'Oldalra tett lap', d: 'right', a: 'dock', opts: { left: 'Balra', right: 'Jobbra' } }, { k: 'compact', n: 'Kompakt mód', d: false, a: 'compact' },
    { k: 'bar', n: 'Eszköztár gombjai', d: Object.keys(BUTTONS), type: 'bar', tall: 1, s: 'Húzással rendezd át, kattintással kapcsold ki vagy be' }, { k: 'off', d: ['home'], hide: 1 }]],
  ['Animációk', 'anim', [
    { k: 'anim', n: 'Stílus', d: 'spring', a: 'anim', opts: { spring: 'Folyékony', slide: 'Csúszó', fade: 'Áttűnő', none: 'Nincs' } }, { k: 'speed', n: 'Sebesség', d: 1, v: '--speed', min: .3, max: 3, step: .1, u: '×' }, { k: 'motion', n: 'Mozgó háttér', d: true, a: 'motion' }]],
  ['Kezdőlap', 'home', [
    { k: 'clock', n: 'Óra', d: true }, { k: 'hello', n: 'Köszöntés', d: true }, { k: 'name', n: 'Hogyan szólítsalak?', d: '', type: 'text', ph: 'Név vagy becenév' }, { k: 'finder', n: 'Kereső', d: true }, { k: 'tiles', n: 'Kedvencek csempéi', d: true }, { k: 'tile', n: 'Csempék mérete', d: 92, v: '--tile', min: 64, max: 150, u: 'px' }, { k: 'startup', n: 'Indításkor', d: 'start', opts: { start: 'Üres oldal', tabs: 'Előző lapok', url: 'Megadott oldal' } }, { k: 'homeUrl', n: 'Megadott oldal', d: '', type: 'text', ph: 'https://…' }]],
  ['Keresés', 'search', [{ k: 'engine', n: 'Keresőmotor', d: 'google', opts: Object.fromEntries(Object.entries(ENGINES).map(([k, v]) => [k, v[0]])) }, { k: 'engineUrl', n: 'Saját kereső címe', d: '', type: 'text', s: 'A %s helyére kerül a keresett szöveg', ph: 'https://pelda.hu/?q=%s' }, { k: 'remember', n: 'Előzmények a címsor javaslataihoz', d: true }]],
  ['Billentyűk', 'key', [{ k: 'keys', n: '', d: {}, type: 'keys', tall: 1 }]],
  ['Barátok', 'friends', [{ type: 'friends', tall: 1 }]],
  ['Profilok', 'user', [{ type: 'profiles', tall: 1 }]],
  ['Haladó', 'code', [{ k: 'css', n: 'Saját CSS a felülethez', d: '', type: 'css', tall: 1, s: 'Bármit átírhatsz vele a böngésző kinézetében' }, { k: 'hwvideo', get hide() { return S.windows; }, n: 'Hardveres videódekódolás Linuxon', d: false, s: 'Kíméli a processzort, de két videókártyás gépen összeomolhat tőle a lejátszás. Újraindítás után érvényes.' }, { type: 'io', n: 'Beállítások mentése és betöltése', tall: 1 }, { type: 'engine', n: 'A motor saját beállításai', s: 'Jelszavak, sütik, engedélyek, nyelvek, tárhely' }]],
  ['Kód', 'star', [{ type: 'secret', n: 'Kódbeíró', s: 'Ha tudsz egy titkos kódot, ide írd be', tall: 1 }]],
];
const ITEMS = SCHEMA.flatMap(s => s[2]).filter(i => i.k), DEF = Object.fromEntries(ITEMS.map(i => [i.k, i.d]));

function apply() {
  const b = document.body, r = document.documentElement;
  for (const i of ITEMS) {
    const x = S.set[i.k];
    if (i.v) r.style.setProperty(i.v, i.type === 'color' ? x : x + (i.u === '×' ? '' : i.u));
    if (i.a) b.dataset[i.k] = x === true ? 'on' : x === false ? 'off' : x;
  }
  r.dataset.theme = S.set.theme; r.dataset.mode = S.set.theme === 'goryon' ? 'light' : S.set.mode; // the page background lives on <html>
  r.style.setProperty('--font', S.set.font ? `"${S.set.font.replace(/["\\]/g, '')}", system-ui, sans-serif` : ''); if (!S.set.font) r.style.removeProperty('--font');
  $('#user').textContent = S.set.css;
  const pic = S.set.wall === 'img' ? S.wallpaper : '', w = $('#wall');
  w.classList.toggle('pic', !!S.set.wall); w.style.background = pic ? `center/cover url("${pic}")` : S.set.wall && S.set.wall !== 'img' ? S.set.wall : '';
  if (S.set.theme === 'goryon') { w.classList.add('pic'); w.style.background = ''; }
  send('zoom', { z: S.set.zoom }); look();
  toolbar(); rail(); goryonWall(); syncKeys(); relens(); layout();
}
/** How YouTube should look: the Goryon theme, the browser's own glass over the same wallpaper, or as it is. */
let blobs = [], soft = {};
function look() {
  const kind = S.set.theme === 'goryon' ? 'goryon' : S.set.yt ? 'glass' : ''; if (kind !== 'glass') return send('look', { look: kind ? { kind, dark: false } : null });
  const c = getComputedStyle(document.body), anim = S.set.anim, v = {}; for (const k of ['b0', 'b1', 'b2', 'b3', 'b4', 'fg', 'fg2', 'ink', 'accent', 'glass', 'shade', 'blur', 'sat', 'round', 'font', 'ease', 'glide']) v['--pz-' + k] = c.getPropertyValue('--' + k).trim();
  const ms = anim === 'none' ? 0 : { slide: 320, fade: 220 }[anim] ?? 550; Object.assign(v, { '--pz-lit': S.set.rim ?? .6, '--pz-ms': ms / S.set.speed, '--pz-t': ms / S.set.speed + 'ms', '--pz-far': anim === 'fade' ? '0px' : '26px', '--pz-from': anim === 'spring' ? 'scale(.72,.5)' : 'translateY(-10px)' });
  if (S.set.wall) blobs = []; else if (document.body.classList.contains('web') || !blobs.length) blobs = $$('#wall i').map(i => { const r = i.getBoundingClientRect(), m = new DOMMatrix(getComputedStyle(i).transform); return [r.x + r.width / 2, r.y + r.height / 2, i.offsetWidth / 2 * Math.hypot(m.a, m.b)].map(Math.round); }); // they stand still while a page covers them
  if (S.set.wall === 'img' && soft.of !== S.wallpaper) { soft = { of: S.wallpaper }; const i = new Image(); i.src = S.wallpaper; i.decode().then(() => { const k = 900 / i.width, d = h('canvas', { width: 900, height: Math.round(i.height * k) }), x = d.getContext('2d'); x.filter = 'blur(4px)'; x.drawImage(i, 0, 0, d.width, d.height); soft.url = d.toDataURL('image/webp', .8); look(); }, () => {}); }
  const at = e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y }; };
  send('look', { look: { kind, dark: S.set.mode !== 'light', vars: v, wall: { w: innerWidth, h: innerHeight, k: devicePixelRatio, ...at($('#main')), side: S.side ? { id: S.side, ...at($('#side')) } : null, bg: S.set.wall === 'img' ? soft.url ? `center/cover url("${soft.url}")` : '' : S.set.wall, blobs } } });
}
const lookSoon = debounce(look, 120);
const persist = debounce(() => store('settings', S.set), 300);
function setOpt(k, v) { S.set[k] = v; persist(); apply(); if (['clock', 'hello', 'name', 'finder', 'tiles', 'theme'].includes(k)) refreshStart(); }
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
const lensWatch = new ResizeObserver(es => es.forEach(e => lens(e.target)));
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
let queued = false, last = '';
const layout = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; sendLayout(); }); } };
function sendLayout() {
  const k = devicePixelRatio, px = (r, pad = 0) => ({ x: (r.x - pad) * k, y: (r.y - pad) * k, w: (r.width + 2 * pad) * k, h: (r.height + 2 * pad) * k });
  const main = cur(), side = tabOf(S.side), round = document.body.classList.contains('full') ? 0 : S.set.page * k, panes = [];
  const shown = t => t?.kind === 'web' && t.live;
  if (shown(main)) panes.push({ id: main.id, r: round, ...px($('#main').getBoundingClientRect()) });
  if (side && shown(side)) panes.push({ id: side.id, r: round, ...px($('#side').getBoundingClientRect()) });
  $('#main').classList.toggle('live', !!shown(main)); document.body.classList.toggle('web', !!shown(main));
  const slot = $('.pop:not(.hold) .slot.ready'); if (slot && POP.ext) panes.push({ id: POP.ext, r: 10 * k, ...px(slot.getBoundingClientRect()) });
  // offsets, not client rects: the opening animation scales them
  const box = e => new DOMRect(e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight);
  const holes = $$('.pop:not(.hold)').map(p => ({ r: 30 * k, ...px(box(p), 14) })).concat($$('.toast').map(t => ({ r: 22 * k, ...px(t.getBoundingClientRect()) })));
  const msg = { panes: placed = held?.panes || panes, holes: held && !held.bare ? [{ x: 0, y: 0, w: innerWidth * k, h: innerHeight * k, r: 0 }] : holes }, j = JSON.stringify(msg); if (j !== last) { last = j; send('layout', msg); if (S.set.yt) lookSoon(); }
}
// X11 tells the new size before the new state, and a window that opens maximized is ready before this page
let settle; const askBounds = () => { clearTimeout(settle); settle = setTimeout(() => send('win', { a: 'bounds' }), 200); }; addEventListener('resize', askBounds); askBounds();
new ResizeObserver(layout).observe($('#main')); new ResizeObserver(layout).observe($('#side')); addEventListener('resize', layout);
/** Takes stills of the pages. A menu needs them before it opens: they fill the place cut out for it, and its glass bends them. */
let still = null;
function freeze() {
  if (still && Date.now() - still.at < 400) return still.done;
  const left = new Set([cur(), tabOf(S.side)].filter(t => t?.live).map(t => t.id)), my = still = { at: Date.now(), left, size: {} };
  my.all = left.size ? new Promise(f => my.ok = f) : Promise.resolve(); my.done = Promise.race([my.all, new Promise(f => setTimeout(f, 300))]); for (const id of left) send('shot', { id });
  setTimeout(thaw, 800); return my.done;
}
const thaw = () => { if (!popped() && !held) for (const p of $$('.pane')) p.style.backgroundImage = ''; };

// ---------------------------------------------------------------- tabs
function drawTab(t) {
  const el = t.el ||= h('div.tab.new', { role: 'tab', onpointerdown: e => { if (e.button === 1) { e.preventDefault(); closeTab(t.id); } else if (e.button === 0 && !e.target.closest('.x')) activate(t.id); }, oncontextmenu: e => { e.preventDefault(); tabMenu(t, e); }, onanimationend: () => t.el.classList.remove('new') });
  el.title = t.title || t.url || ''; el.setAttribute('aria-selected', t.id === S.active);
  const shared = sharing() && R.tab === t.id, key = [t.loading, t.kind, t.icon, t.url, name(t), t.muted, S.set.theme, shared].join('\n'), same = el.key === key; el.key = key;
  if (!same) el.replaceChildren( // a new icon element is empty for a frame
    t.loading ? h('span.spin') : t.kind === 'web' ? face(t) : icon({ settings: 'gear', room: 'friends', watch: 'friends' }[t.kind] || 'home'), h('b', null, name(t)), shared ? icon('friends') : '', t.muted ? icon('mute') : '', h('button.x', { title: 'Bezárás', onclick: () => closeTab(t.id) }, icon('stop')));
  el.classList.toggle('on', t.id === S.active); el.classList.toggle('side', t.id === S.side); el.classList.toggle('pin', !!t.pin); el.classList.toggle('asleep', t.kind === 'web' && !t.live);
  return el;
}
const name = t => t.kind === 'settings' ? 'Beállítások' : t.kind === 'start' ? 'Új lap' : t.kind === 'room' ? tr('Room') : t.kind === 'watch' ? R?.info.title || tr('Shared tab') : t.title || site(t.url) || t.url;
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

function newTab(url, { bg, opener, at, side, pin, title, icon: ic, lazy, kind } = {}) {
  const t = { id: newId(), url: url || '', title: title || '', icon: ic, kind: kind || (url ? 'web' : 'start'), pin, opener };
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
  send('open', { id: t.id, url: t.url, rect: { w: r.width * k, h: r.height * k } });
}
function activate(id) {
  const t = tabOf(id); if (!t) return; closePops();
  if (id === S.side) { send('focus', { id }); return drawTabs(); }
  if (/^chrome:\/\/extensions/.test(cur()?.url)) send('exts'); // an add-on switched on there needs its background page
  S.active = id; t.seen = Date.now(); wake(t); drawTabs(); drawPanes(); drawOmni(); send('title', { text: name(t) + ' – Prizma' });
  if (t.kind === 'start') { focusOmni(); } else if (t.live) send('focus', { id });
}
function drawPanes() {
  for (const [q, id] of [['#main', S.active], ['#side', S.side]]) {
    const p = $(q), t = tabOf(id); p.hidden = !t; if (!t) { p.replaceChildren(); continue; }
    const key = t.kind + t.id + !!t.live; if (p.dataset.key === key) continue; p.dataset.key = key; p.style.backgroundImage = '';
    p.replaceChildren(t.kind === 'start' ? startPage() : t.kind === 'settings' ? settingsPage() : t.kind === 'room' ? R?.view || '' : t.kind === 'watch' ? R?.screen.el || '' : t.live ? '' : h('div.wait', null, h('span.spin')));
  }
  $('#split').hidden = !tabOf(S.side); relens(); layout(); if (R?.screen.video.srcObject) R.screen.video.play().catch(() => {}); // it stops when its place in the page changes
}
const refreshStart = () => { for (const p of $$('.pane')) if ($('.start', p)) p.dataset.key = ''; drawPanes(); };
function closeTab(id) { const t = tabOf(id); if (!t) return; if (t.live) send('close', { id }); else if (!t.waking) gone(id); }
function gone(id) {
  const i = S.tabs.findIndex(t => t.id === id); if (i < 0) return; const [t] = S.tabs.splice(i, 1);
  if (t.kind === 'web') { S.closed.push({ url: t.url, title: t.title, icon: t.icon, at: i }); S.closed.splice(0, S.closed.length - 25); }
  if (S.side === id) S.side = 0; if (R?.tab === id) roomGone();
  if (S.active === id) { const free = S.tabs.filter(x => x.id !== S.side), n = tabOf(t.opener) || S.tabs[i] || S.tabs[i - 1]; const pick = n && n.id !== S.side ? n : free[0]; if (pick) activate(pick.id); else newTab(); }
  drawTabs(); drawPanes();
}
const reopen = () => { const c = S.closed.pop(); if (c) newTab(c.url, c); };
const step = d => { const l = S.tabs.filter(t => t.id !== S.side), i = l.findIndex(t => t.id === S.active); activate(l[(i + d + l.length) % l.length].id); };
const nav = a => { const t = cur(); if (t?.kind === 'watch') return roomDo({ k: 'go', a }); if (t?.live) send('nav', { id: t.id, a }); };
const home = () => { const t = cur(); if (t.kind === 'start') return; t.live ? newTab() : (t.kind = 'start', activate(t.id)); };
function edit() { const t = cur(); if (!t?.live || !/^(https?|file):/.test(t.url)) return toast('Nyiss meg egy weboldalt, és azt át tudod szabni ✨'); send('edit', { id: t.id }); send('focus', { id: t.id }); }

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

/** Pointer-drag reordering; calls done(from, to). */
function sortable(box, sel, done) {
  box.addEventListener('pointerdown', e => {
    const el = e.target.closest(sel); if (!el || e.button || e.target.closest('.x')) return;
    const all = $$(sel, box), rs = all.map(x => x.getBoundingClientRect()), from = all.indexOf(el), flip = getComputedStyle(box).flexDirection === 'column'; let on = false, to = from;
    const mid = r => [r.x + r.width / 2, r.y + r.height / 2], wrap = getComputedStyle(box).flexWrap === 'wrap';
    const move = m => {
      const dx = m.clientX - e.clientX, dy = m.clientY - e.clientY; if (!on && Math.hypot(dx, dy) < 6) return; on = true; el.classList.add('held'); el.style.translate = wrap ? `${dx}px ${dy}px` : flip ? `0 ${dy}px` : `${dx}px 0`;
      const [cx, cy] = mid(rs[from]).map((v, i) => v + (i ? dy : dx)); let best = 1e9; rs.forEach((r, i) => { const [x, y] = mid(r), d = Math.hypot(x - cx, y - cy); if (d < best) { best = d; to = i; } });
      if (!wrap) all.forEach((x, i) => { if (x === el) return; const s = i > from && i <= to ? -1 : i < from && i >= to ? 1 : 0; x.style.translate = flip ? `0 ${s * rs[from].height}px` : `${s * rs[from].width}px 0`; });
    };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); all.forEach(x => { x.style.translate = ''; x.classList.remove('held'); }); if (on) { addEventListener('click', c => c.stopPropagation(), { capture: true, once: true }); if (to !== from) done(from, to); } };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  }, true); // before the tab's own handler redraws what was grabbed
}
sortable($('#tabs'), '.tab', (a, b) => { S.tabs.splice(b, 0, ...S.tabs.splice(a, 1)); drawTabs(); });
// tabs on the side: their strip can be made wider or narrower by its edge
edge($('#grip'), e => {
  const w0 = S.set.tabw, sign = S.set.tabs === 'right' ? -1 : 1; let w = w0;
  return [m => { w = Math.round(Math.min(340, Math.max(90, w0 + sign * (m.clientX - e.clientX)))); document.documentElement.style.setProperty('--tabw', w + 'px'); }, () => { if (w !== w0) setOpt('tabw', w); }];
});

// ---------------------------------------------------------------- toolbar, omnibox, rail
const omni = h('input', { placeholder: 'Keresés vagy webcím', spellcheck: false, 'aria-label': 'Címsor', autocomplete: 'off' });
const omniBox = h('div#omni', { onpointerdown: e => { if (e.target !== omni) { e.preventDefault(); omni.focus(); } } }, h('span.sec'), omni, h('span#site'));
function toolbar() {
  const kept = document.activeElement === omni;
  $('#toolbar').replaceChildren(...S.set.bar.filter(b => BUTTONS[b] && (b === 'omni' || b === 'menu' || !S.set.off.includes(b))).map(b => b === 'omni' ? omniBox : h('button.ib', { title: BUTTONS[b][0], 'data-b': b, onclick: e => BUTTONS[b][1](e.currentTarget) }, b === 'profile' ? avatar(S.profiles.find(p => p.id === S.profile)) : icon(b), b === 'menu' && UP ? h('span.badge') : null)));
  if (kept) omni.focus(); drawOmni(); friendsDraw();
}
const avatar = p => h('span.ava', { style: `--c:${S.incognito ? '#443a66' : p?.color || 'var(--accent)'}` }, S.incognito ? '🕶️' : p?.emoji || '💎');
function drawOmni() {
  let t = cur(); if (!t) return; if (t.kind === 'watch') t = { ...t, url: R?.info.url || '', back: R?.can, fwd: R?.can }; const web = t.kind === 'web' || !!t.url;
  if (document.activeElement !== omni || !omni.dataset.typed) omni.value = web ? pretty(t.url) : '';
  $('.sec', omniBox).replaceChildren(icon(!web ? 'search' : t.url.startsWith('http:') && !/^(localhost|127\.)/.test(site(t.url)) ? 'warn' : 'lock')); $('.sec', omniBox).classList.toggle('bad', web && t.url.startsWith('http:'));
  $('.sec', omniBox).title = web && t.url.startsWith('http:') ? 'Nem titkosított kapcsolat' : ''; omniBox.classList.toggle('busy', !!t.loading);
  const B = q => $(`[data-b=${q}]`); if (B('back')) B('back').disabled = !t.back; if (B('fwd')) B('fwd').disabled = !t.fwd; B('reload')?.replaceChildren(icon(t.loading ? 'stop' : 'reload')); B('edit')?.classList.toggle('lit', !!t.editing); B('star')?.classList.toggle('lit', web && S.favs.some(f => f.url === t.url)); B('split')?.classList.toggle('lit', !!S.side);
  const amo = web && t.url.match(/^https:\/\/addons\.mozilla\.org\/(?:[\w-]+\/)?(?:firefox|android)\/addon\/([^/?#]+)/);
  $('#site').replaceChildren(...(amo ? [h('button.chip', { onclick: () => { toast('Letöltöm és átalakítom a kiegészítőt…'); send('extGet', { id: t.id, url: `https://addons.mozilla.org/firefox/downloads/latest/${amo[1]}/latest.xpi` }); } }, '+ Telepítés a Prizmába')] : S.incognito ? [h('span.chip', null, 'Privát')] : R?.tab === t.id ? [h('button.chip', { title: 'Room', onclick: roomShow }, T`${R.mates.size + 1} here`)] : []));
  activity(); roomButton();
}
const pretty = u => { try { return decodeURI(u).replace(/^https:\/\/(www\.)?/, '').replace(/^([^/]+)\/$/, '$1'); } catch { return u; } };
function focusOmni() { send('focus', {}); setTimeout(() => { omni.focus(); omni.select(); }, 0); }
function toUrl(q) {
  q = q.trim(); if (/^(https?|file|chrome|chrome-extension|view-source|about|data):/i.test(q)) return q;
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
  return [{ q, title: q, note: isSearch ? (ENGINES[S.set.engine]?.[0] || '') + ' keresés' : 'Megnyitás', ic: isSearch ? 'search' : 'fwd' }, ...list];
}
let sel = 0;
function showSuggest(input, anchor) {
  const q = input.value; if (!q.trim()) return closePops(); const list = suggest(q); sel = 0;
  const rows = list.map((o, i) => h('button.row' + (i ? '' : '.sel'), { tabIndex: -1, onpointerdown: e => { e.preventDefault(); pick(o, e.ctrlKey || e.button === 1); } }, o.ic ? icon(o.ic) : face(o), h('span', null, o.title || pretty(o.url)), h('small', null, o.note || (o.tab ? 'Váltás a lapra' : pretty(o.url)))));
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

function star() { const t = cur(); if (t.kind !== 'web') return; const i = S.favs.findIndex(f => f.url === t.url); if (i >= 0) { S.favs.splice(i, 1); toast('Törölve a kedvencek közül'); } else { S.favs.push({ url: t.url, title: t.title, icon: t.icon }); toast('Hozzáadva a kedvencekhez ★'); } saveFavs(); drawOmni(); }
function rail() {
  const items = S.favs.filter(f => f.rail);
  $('#rail').replaceChildren(...items.map(f => h('button.ib' + (tabOf(S.side)?.app === f.url ? '.on' : ''), { title: f.title + '\nKattintás: oldalra, középső gomb: új lap', onclick: () => railOpen(f), onauxclick: e => e.button === 1 && newTab(f.url), oncontextmenu: e => { e.preventDefault(); pop(e, [item('Megnyitás új lapon', 'plus', () => newTab(f.url)), item('Levétel az oldalsávról', 'stop', () => { f.rail = false; saveFavs(); })]); } }, face({ guess: 1, ...f }))), items.length ? h('hr') : '', h('button.ib', { title: 'Az aktuális oldal az oldalsávra', onclick: railAdd }, icon('plus')), h('span', { style: 'flex:1' }), h('button.ib', { title: 'Beállítások', onclick: () => openKind('settings') }, icon('gear')));
}
function railOpen(f) { const t = S.tabs.find(t => t.app === f.url); if (t && S.side === t.id) { S.side = 0; drawTabs(); drawPanes(); } else if (t) dock(t.id); else { const n = newTab(f.url, { side: true, title: f.title, icon: f.icon }); n.app = f.url; } rail(); }
function railAdd() { const t = cur(); if (t.kind !== 'web') return toast('Nyiss meg egy oldalt, és kitűzöm ide'); const f = S.favs.find(f => f.url === t.url); if (f) f.rail = true; else S.favs.push({ url: t.url, title: t.title, icon: t.icon, rail: true }); saveFavs(); }

// ---------------------------------------------------------------- popovers
const POP = {}, popped = () => $('.pop');
function pop(at, kids, { kind = '', width, keep, center, cls = '' } = {}) {
  const again = popped() && kind && POP.kind === kind; closePops(); if (again && !keep) return;
  const p = h('div.pop.glass.hold' + cls, null, kids); if (width) p.style.width = width + 'px'; $('#pops').append(p); Object.assign(POP, { kind, keep });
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
const keyName = k => k.split('+').map(x => ({ left: '←', right: '→' })[x] || x[0].toUpperCase() + x.slice(1)).join(' + ');
function toast(text) { const t = h('div.toast.glass', null, text); $('#toasts').append(t); relens(); layout(); setTimeout(layout, 700); setTimeout(() => { t.remove(); relens(); layout(); }, 3200); }

function mainMenu(b) {
  const z = a => () => nav(a);
  pop(b, [act('newtab', 'plus'), act('win', 'win'), act('incog', 'mask'), h('hr'), act('hist', 'hist'), act('dls', 'dl'), item('Bővítmények kezelése', 'ext', () => newTab('chrome://extensions/')), h('hr'),
    h('div.row', null, icon('search'), h('span', null, 'Nagyítás'), h('button.btn', { onclick: z('out') }, '−'), h('button.btn', { onclick: z('reset') }, '100%'), h('button.btn', { onclick: z('in') }, '+')),
    item('Keresés az oldalon', 'find', z('find'), 'Ctrl + F'), item('Nyomtatás', 'print', z('print'), 'Ctrl + P'), item('Oldal mentése', 'dl', z('savepage')), item('Oldal forrása', 'code', z('source')), item('Fejlesztői eszközök', 'code', z('devtools'), 'F12'), h('hr'), /^https:\/\/([\w-]+\.)*youtube\.com\//.test(cur()?.url) && S.set.theme !== 'goryon' ? item(S.set.yt ? 'A YouTube eredeti kinézete' : 'YouTube a böngésző stílusában', 'brush', () => setOpt('yt', !S.set.yt)) : null, act('full', 'full'), act('settings', 'gear'),
    item(UP ? `Frissítés: ${UP.version}` : 'Frissítés keresése', 'dl', () => UP ? updateAsk() : updateCheck(true), 'Prizma ' + S.version)], { kind: 'menu' });
}
function tabMenu(t, e) {
  pop(e, [item('Oldalra tesz', 'split', () => dock(t.id)), item(t.pin ? 'Rögzítés feloldása' : 'Rögzítés', 'pin', () => { t.pin = !t.pin; drawTabs(); }), item('Duplikálás', 'copy', () => newTab(t.url, { opener: t.id })), t.live && item(t.muted ? 'Hang visszakapcsolása' : 'Némítás', 'mute', () => { t.muted = !t.muted; send('nav', { id: t.id, a: 'mute' }); drawTabs(); }), h('hr'), item('Bezárás', 'stop', () => closeTab(t.id)), item('Többi bezárása', 'stop', () => S.tabs.filter(x => x !== t && !x.pin).forEach(x => closeTab(x.id))), S.closed.length ? act('reopen', 'hist') : null]);
}
function sideMenu(b) {
  if (S.side) return toggleSide(); const others = S.tabs.filter(t => t.kind === 'web' && t.id !== S.active), c = cur();
  pop(b, [h('h3', null, 'Mi kerüljön oldalra?'), c.kind === 'web' ? item('Ez az oldal', 'split', () => { const id = c.id; newTab(); dock(id); }) : null, ...others.map(t => h('button.row', { onclick: () => { closePops(); dock(t.id); } }, face(t), h('span', null, name(t)))), others.length || c.kind === 'web' ? h('hr') : null, ...S.favs.slice(0, 8).map(f => h('button.row', { onclick: () => { closePops(); newTab(f.url, { side: true, title: f.title, icon: f.icon }); } }, face({ guess: 1, ...f }), h('span', null, f.title)))], { kind: 'side' });
}
function dlKids() {
  const size = n => n > 1e9 ? (n / 1e9).toFixed(2) + ' GB' : n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.ceil(n / 1e3) + ' kB', l = [...S.dls.values()].reverse();
  const ctl = (d, a, n) => h('button.btn', { onclick: () => send('dl', { id: d.id, a, path: d.path }) }, n);
  const rows = () => l.length ? l.map(d => h('div.row', null, h('div', { style: 'flex:1;min-width:0;display:grid;gap:5px' }, h('div', { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, d.name), d.done || d.dead ? null : h('div.bar', null, h('i', { style: `width:${Math.max(0, d.pct)}%` })), h('div.dim', null, d.done ? `Kész · ${size(d.total)}` : d.dead ? 'Megszakadt' : `${size(d.got)} / ${d.total > 0 ? size(d.total) : '?'} · ${size(d.speed)}/s`)), ...(d.done ? [ctl(d, 'reveal', 'Mappa')] : d.dead ? [] : [ctl(d, d.paused ? 'resume' : 'pause', d.paused ? 'Folytat' : 'Szünet'), ctl(d, 'cancel', '✕')]))) : [h('p.dim', null, 'Ebben a munkamenetben még nem töltöttél le semmit.')];
  return [h('h3', null, 'Letöltések'), ...rows(), h('hr'), act('dls', 'dl')];
}
const dlMenu = b => pop(b, dlKids(), { kind: 'dl', width: 400 });
function profileMenu(b) {
  pop(b, [h('h3', null, S.incognito ? 'Privát ablak' : 'Profilok'), S.incognito ? h('p.dim', null, 'Bezáráskor az előzmények, sütik és űrlapadatok törlődnek. A letöltött fájlok megmaradnak.') : null,
    ...S.profiles.map(p => h('button.row', { onclick: () => { closePops(); if (p.id !== S.profile || S.incognito) send('profile', { a: 'open', pid: p.id }); } }, avatarOf(p), h('span', null, p.name), p.id === S.profile && !S.incognito ? h('small', null, 'Ez az') : null)), h('hr'), item('Új profil', 'plus', () => profileForm()), act('incog', 'mask'), item('Profilok kezelése', 'gear', () => { S.page = 'Profilok'; openKind('settings'); redrawSettings(); })], { kind: 'profile', width: 280 });
}
const avatarOf = p => h('span.ava', { style: `--c:${p.color}` }, p.emoji);
function profileForm(p = {}) {
  const EM = ['💎', '🦊', '🐉', '🎮', '🎨', '🚀', '🌸', '⚡', '🐸', '👾', '📚', '🎧'], CO = ['#7c9cff', '#ff7eb6', '#ffb020', '#3ddc97', '#b58cff', '#ff6b5e', '#38c6f4', '#a3a9bd']; let emoji = p.emoji || EM[S.profiles.length % 12], color = p.color || CO[S.profiles.length % 8];
  const n = h('input.field', { value: p.name || '', placeholder: 'Profil neve', maxLength: 40 }), av = h('span.ava', { style: 'width:64px;height:64px;font-size:34px;margin:4px auto 12px' }), show = () => { av.textContent = emoji; av.style.setProperty('--c', color); };
  const ok = () => { if (!n.value.trim()) return n.focus(); send('profile', { a: 'save', pid: p.id || '', name: n.value.trim(), emoji, color }); closePops(); }; n.onkeydown = e => { if (e.key === 'Enter') ok(); };
  pop(null, [h('h3', null, p.id ? 'Profil szerkesztése' : 'Új profil'), av, n, h('div.btns', { style: 'justify-content:center' }, EM.map(x => h('button.btn', { style: 'padding:6px 9px', onclick: () => { emoji = x; show(); } }, x))), h('div.btns', { style: 'justify-content:center' }, CO.map(x => h('button.ava', { style: `--c:${x}`, 'aria-label': 'Szín ' + x, onclick: () => { color = x; show(); } }))), h('div.btns', null, h('button.btn', { onclick: closePops }, 'Mégse'), h('button.btn.go', { onclick: ok }, p.id ? 'Mentés' : 'Létrehozás'))], { kind: 'pform', center: true, width: 340 }); show(); n.focus();
}
function extMenu(b) {
  if (S.incognito) return pop(b, [h('h3', null, 'Bővítmények'), h('p.dim', null, 'Privát ablakban a bővítmények ki vannak kapcsolva.')], { kind: 'ext', width: 300 });
  send('exts'); pop(b, extKids(), { kind: 'ext', width: 340 });
}
function extKids() {
  const l = S.exts, b = $('[data-b=ext]') || $('#toolbar');
  return [h('h3', null, 'Bővítmények'), !l ? h('div.row', null, h('span.spin'), h('span', null, 'Betöltés…')) : l.length ? h('div.grid', null, l.filter(e => e.enabled).map(e => h('button.cell', { title: e.name, onclick: () => extOpen(b, e), oncontextmenu: v => { v.preventDefault(); if (e.options) { closePops(); newTab(e.options); } } }, e.icon ? h('img.fav', { src: e.icon, alt: '' }) : face({ title: e.name, url: '' }), h('span', null, e.name)))) : h('p.dim', null, 'Még nincs bővítményed. Chrome- és Firefox-kiegészítőt is telepíthetsz.'), h('hr'),
    item('Chrome Web Store', 'plus', () => newTab('https://chromewebstore.google.com/')), item('Firefox-kiegészítők', 'plus', () => newTab('https://addons.mozilla.org/hu/firefox/')), item('Telepítés fájlból (.xpi, .crx, .zip)', 'dl', () => send('extFile')), item('Kezelés', 'gear', () => newTab('chrome://extensions/'))];
}
const SIZE = {}; // the last size of every add-on's window: next time it opens at that
function extOpen(b, e) {
  closePops(); if (!e.popup) return e.options ? newTab(e.options) : toast(`${e.name}: nincs saját ablaka, a háttérben dolgozik`);
  const z = S.set.zoom, [w, hh] = SIZE[e.id] || [320, 240], show = () => { slot.classList.add('ready'); layout(); }; // the add-on's window is not enlarged with the interface
  const slot = h('div.slot', { style: `width:${w / z}px;height:${hh / z}px;display:grid;place-items:center;border-radius:10px;background:#fff2` }, h('span.spin')); pop(b, [slot], { kind: 'extpop' }); Object.assign(POP, { ext: -(S.win * 10) - 2, addon: e.id, show });
  const k = devicePixelRatio / z; send('popup', { url: e.popup, rect: { w: w * k, h: hh * k } }); setTimeout(show, 1200);
}
function xpiAsk(x) {
  pop(null, [h('h3', null, `Telepíted? ${x.name}`), h('p.dim', null, `Verzió: ${x.version}. Ezeket kéri:`), h('p', null, x.perms.length ? x.perms.join(', ').replace('<all_urls>', 'minden webhely adatai') : 'Semmilyen külön engedélyt.'), ...x.notes.map(n => h('p', null, '⚠️ ' + n)), h('div.btns', null, h('button.btn', { onclick: closePops }, 'Mégse'), h('button.btn.go', { onclick: () => { closePops(); send('extLoad', { dir: x.dir }); } }, 'Telepítés'))], { kind: 'xpi', center: true, width: 420 });
}

// ---------------------------------------------------------------- updates
let UP = null; // the release newer than this one, if there is any
const newer = (a, b) => { const [x, y] = [a, b].map(v => v.replace(/^v/, '').split('.').map(Number)), i = [0, 1, 2].find(i => (x[i] || 0) !== (y[i] || 0)); return i !== undefined && x[i] > (y[i] || 0); };
async function updateCheck(asked) {
  try {
    const r = await (await fetch(`https://api.github.com/repos/${REPO}/releases/latest`)).json(), a = r.assets?.find(a => a.name === (S.windows ? 'PrizmaSetup.exe' : 'prizma-linux-x64.tar.xz')), sha = /^sha256:([0-9a-f]{64})$/.exec(a?.digest)?.[1];
    if (!sha || !newer(r.tag_name, S.version)) return asked && toast('A legfrissebb Prizmát használod ✓');
    UP = { version: r.tag_name.replace(/^v/, ''), url: a.browser_download_url, sha, mb: Math.round(a.size / 1e6), text: (r.body || '').replace(/[*#`]/g, '').slice(0, 700) }; toolbar();
    if (asked || localStorage.seen !== UP.version && !popped()) updateAsk(); localStorage.seen = UP.version;
  } catch { if (asked) toast('Most nem érem el a frissítéseket'); }
}
function updateAsk() {
  const go = () => { closePops(); if (!S.updatable) return newTab(`https://github.com/${REPO}/releases/latest`); send('update', { a: 'get', url: UP.url, sha: UP.sha }); UP.pct = 0; updateShow(); };
  if (UP.ready || UP.pct >= 0) return updateShow();
  pop(null, [h('h3', null, `Itt az új Prizma: ${UP.version}`), h('p', { style: 'white-space:pre-line' }, UP.text), h('div.btns', null, h('button.btn', { onclick: closePops }, 'Később'), h('button.btn.go', { onclick: go }, S.updatable ? `Frissítés (${UP.mb} MB)` : 'Letöltés'))], { kind: 'update', center: true, width: 400 });
}
function updateShow() {
  if (UP.ready) return pop(null, [h('h3', null, 'Az új verzió készen áll'), h('p', null, 'Újraindítás után már azt használod. Ha most nem jó, a következő bezáráskor magától települ.'), h('div.btns', null, h('button.btn', { onclick: closePops }, 'Majd bezáráskor'), h('button.btn.go', { onclick: () => send('update', { a: 'restart' }) }, 'Újraindítás most'))], { kind: 'updated', center: true, width: 380 });
  pop(null, [h('h3', null, 'Az új verzió letöltése…'), h('div.row', null, h('div.bar', { style: 'flex:1' }, h('i', { style: `width:${UP.pct}%` }))), h('p.dim', null, 'Közben nyugodtan böngéssz tovább, szólok, ha kész.')], { kind: 'updating', center: true, width: 380 });
}
/** Add-ons that version 0.1 converted badly: the original has to be fetched again. The folder name is the add-on's id with _ for every sign. */
function oldExts(list) {
  if (!list?.length) return; const id = f => f.replace(/^_(.{8})_(.{4})_(.{4})_(.{4})_(.{12})_$/, '{$1-$2-$3-$4-$5}').replace(/^([^_{]+)_/, '$1@').replace(/_/g, '.');
  pop(null, [h('h3', null, 'Egy bővítményt újra kell telepíteni'), h('p', null, 'Az előző Prizma hibásan alakította át, ezért nem működött. Az új már jól kezeli, csak friss példány kell belőle.'), ...list.map(f => h('div.row', null, icon('ext'), h('span', null, id(f)), h('button.btn.go', { onclick: () => { closePops(); toast('Letöltöm és átalakítom…'); send('extGet', { url: `https://addons.mozilla.org/firefox/downloads/latest/${encodeURIComponent(id(f))}/latest.xpi` }); } }, 'Újratelepítés')))], { kind: 'oldext', center: true, width: 420 });
}

// ---------------------------------------------------------------- start page
let tick;
function startPage() {
  const s = S.set, g = s.theme === 'goryon', kids = [];
  if (g) kids.push(goryonHero());
  if (s.clock && !g) { const c = h('div.clock'); const f = () => c.textContent = new Date().toLocaleTimeString('hu', { hour: '2-digit', minute: '2-digit' }); f(); clearInterval(tick); tick = setInterval(f, 5000); kids.push(c); }
  if (s.hello) { const H = new Date().getHours(), w = H < 5 ? 'Késő van' : H < 10 ? 'Jó reggelt' : H < 18 ? 'Szép napot' : 'Jó estét'; kids.push(h('div.hello', null, S.incognito ? 'Privát ablak: bezáráskor minden nyom eltűnik' : g ? 'LÁTLAK! 👀' : w + (s.name ? `, ${s.name}` : '') + '!')); }
  if (s.finder) { const i = h('input', { placeholder: 'Mit keresel?', spellcheck: false, 'aria-label': 'Keresés' }), f = h('div.find.glass', null, icon('search'), i); wire(i, () => f); kids.push(f); }
  if (s.tiles) kids.push(h('div.tiles', null, S.favs.map(f => h('button.tile', { title: f.url, onclick: e => e.ctrlKey ? newTab(f.url, { bg: true }) : go(f.url), oncontextmenu: e => { e.preventDefault(); pop(e, [item('Megnyitás oldalt', 'split', () => newTab(f.url, { side: true })), item(f.rail ? 'Levétel az oldalsávról' : 'Kitűzés az oldalsávra', 'pin', () => { f.rail = !f.rail; saveFavs(); }), item('Szerkesztés', 'edit', () => favForm(f)), item('Törlés', 'stop', () => { S.favs.splice(S.favs.indexOf(f), 1); saveFavs(); })]); } }, h('div.face.glass', null, face({ guess: 1, ...f })), h('span', null, f.title))), h('button.tile', { onclick: () => favForm() }, h('div.face.glass', null, icon('plus')), h('span', null, 'Új'))));
  return h('div.start', null, kids);
}
function favForm(f) {
  const n = h('input.field', { value: f?.title || '', placeholder: 'Név' }), u = h('input.field', { value: f?.url || '', placeholder: 'https://…', style: 'margin-top:8px' });
  const ok = () => { if (!u.value.trim()) return u.focus(); const url = toUrl(u.value), o = { url, title: n.value.trim() || site(url), icon: f?.url === url ? f.icon : '' }; f ? Object.assign(f, o) : S.favs.push(o); closePops(); saveFavs(); };
  pop(null, [h('h3', null, f ? 'Csempe szerkesztése' : 'Új csempe'), n, u, h('div.btns', null, h('button.btn', { onclick: closePops }, 'Mégse'), h('button.btn.go', { onclick: ok }, 'Mentés'))], { kind: 'fav', center: true, width: 340 }); u.onkeydown = n.onkeydown = e => { if (e.key === 'Enter') ok(); }; n.focus();
}

// ---------------------------------------------------------------- settings page
const redrawSettings = () => { for (const p of $$('.pane')) if ($('.set', p)) { const y = $('.set > div', p).scrollTop; p.dataset.key = ''; drawPanes(); $('.set > div', p).scrollTop = y; } };
function settingsPage() {
  const sec = SCHEMA.find(s => s[0] === S.page) || SCHEMA[0];
  return h('div.set', null, h('nav.glass', null, h('h2', null, 'Beállítások'), SCHEMA.map(s => h('button.row' + (s === sec ? '.sel' : ''), { onclick: () => { S.page = s[0]; redrawSettings(); } }, icon(s[1]), h('span', null, s[0])))),
    h('div.glass', null, h('h2', null, sec[0]), sec[2].filter(i => !i.hide).map(i => h('div.opt' + (i.tall || i.type === 'theme' ? '.tall' : ''), null, i.n ? h('div.lab', null, i.n, i.s ? h('small', null, i.s) : null) : '', control(i))), sec[2].some(i => i.k) ? h('div.btns', { style: 'justify-content:flex-start;padding:18px 0 0' }, h('button.btn', { onclick: () => { for (const i of sec[2]) if (i.k) S.set[i.k] = structuredClone(i.d); persist(); apply(); redrawSettings(); } }, 'Alaphelyzet')) : ''));
}
function control(i) {
  const v = S.set[i.k];
  if (i.opts) return h('div.seg', null, Object.entries(i.opts).map(([k, n]) => h('button' + (k === v ? '.on' : ''), { onclick: () => { setOpt(i.k, k); redrawSettings(); } }, n)));
  if (typeof i.d === 'boolean') return h('button.sw', { role: 'switch', 'aria-checked': v, 'aria-label': i.n, onclick: e => { setOpt(i.k, !S.set[i.k]); e.target.setAttribute('aria-checked', S.set[i.k]); } });
  if (i.min != null) { const o = h('output', null, v + i.u); return h('div', { style: 'display:flex;align-items:center;gap:8px' }, h('input', { type: 'range', min: i.min, max: i.max, step: i.step || 1, value: v, 'aria-label': i.n, oninput: e => { o.textContent = e.target.value + i.u; if (!i.late) setOpt(i.k, +e.target.value); }, onchange: i.late && (e => setOpt(i.k, +e.target.value)) }), o); } // late: it moves the slider itself, which would run away from the pointer
  if (i.type === 'color') return h('input', { type: 'color', value: v, 'aria-label': i.n, oninput: e => setOpt(i.k, e.target.value) });
  if (i.type === 'text') return h('input.field', { value: v, placeholder: i.ph || '', style: 'max-width:280px', onchange: e => setOpt(i.k, e.target.value.trim()) });
  if (i.type === 'css') return h('textarea.field', { value: v, spellcheck: false, placeholder: '.tab { border-radius: 0 }', oninput: debounce(e => setOpt('css', e.target.value), 400) });
  if (i.type === 'theme') return h('div.themes', null, Object.entries({ ...THEMES, ...(S.set.unlocked ? { goryon: 'GORYON' } : {}) }).map(([k, n]) => h('button.theme' + (k === v ? '.on' : ''), { 'data-theme': k, onclick: () => { setOpt('theme', k); redrawSettings(); } }, n)), S.set.unlocked ? null : h('button.theme.lock', { onclick: () => { S.page = 'Kód'; redrawSettings(); } }, '??? 🔒'));
  if (i.type === 'wall') {
    const set = w => { setOpt('wall', w); redrawSettings(); }, G = ['linear-gradient(135deg,#0f2027,#2c5364)', 'linear-gradient(135deg,#1d1135,#e94057 60%,#f27121)', 'linear-gradient(160deg,#a1c4fd,#c2e9fb)', 'linear-gradient(135deg,#0b0b0f,#0b0b0f)', 'conic-gradient(from 200deg at 50% 60%,#12c2e9,#c471ed,#f64f59,#12c2e9)'];
    const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async e => { const f = e.target.files[0]; if (!f) return; const b = await createImageBitmap(f), k = Math.min(1, 2560 / b.width), c = new OffscreenCanvas(b.width * k, b.height * k); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); const fr = new FileReader(); fr.onload = () => { S.wallpaper = fr.result; store('wallpaper', S.wallpaper); set('img'); }; fr.readAsDataURL(await c.convertToBlob({ type: 'image/webp', quality: .86 })); } });
    return h('div', null, h('div.themes', null, h('button.theme' + (v ? '' : '.on'), { 'data-theme': S.set.theme, onclick: () => set('') }, 'A téma mozgó háttere'), G.map(g => h('button.theme' + (v === g ? '.on' : ''), { style: `background:${g}`, 'aria-label': 'Színátmenet', onclick: () => set(g) })), S.wallpaper ? h('button.theme' + (v === 'img' ? '.on' : ''), { style: `background:center/cover url("${S.wallpaper}")`, onclick: () => set('img') }, 'Saját kép') : null), h('div.btns', { style: 'justify-content:flex-start;padding:10px 0 0' }, file, h('button.btn', { onclick: () => file.click() }, 'Kép kiválasztása…'), h('input.field', { style: 'width:300px', placeholder: 'vagy bármilyen CSS háttér: linear-gradient(…)', onchange: e => CSS.supports('background', e.target.value) ? set(e.target.value) : toast('Ezt a hátteret nem értem') })));
  }
  if (i.type === 'bar') { const c = h('div.chips', null, S.set.bar.map(b => h('button' + (S.set.off.includes(b) ? '.off' : ''), { onclick: () => { if (b === 'omni' || b === 'menu') return toast('Ez mindig látszik, hogy ne zárd ki magad'); setOpt('off', S.set.off.includes(b) ? S.set.off.filter(x => x !== b) : [...S.set.off, b]); redrawSettings(); } }, b === 'omni' ? icon('search') : b === 'profile' ? icon('user') : icon(b), BUTTONS[b][0].split(':')[0]))); sortable(c, 'button', (a, b) => { const l = [...S.set.bar]; l.splice(b, 0, ...l.splice(a, 1)); setOpt('bar', l); redrawSettings(); }); return c; }
  if (i.type === 'keys') return h('div', null, Object.entries(ACT).map(([a, [n, d]]) => h('div.opt', null, h('div.lab', null, n), h('button', { title: 'Kattints, majd nyomd le az új billentyűket', onclick: e => record(e.currentTarget, a) }, h('kbd', null, keyName(S.set.keys[a] ?? d) || 'nincs')))));
  if (i.type === 'profiles') return h('div', null, S.profiles.map(p => h('div.opt', null, avatarOf(p), h('div.lab', null, p.name, p.id === S.profile ? h('small', null, 'Most ezt használod') : null), h('button.btn', { onclick: () => profileForm(p) }, 'Szerkesztés'), p.id === S.profile ? '' : [h('button.btn', { onclick: () => send('profile', { a: 'open', pid: p.id }) }, 'Megnyitás'), h('button.btn', { onclick: () => pop(null, [h('h3', null, `Törlöd ezt a profilt: ${p.name}?`), h('p', null, 'Az összes jelszava, sütije, előzménye, bővítménye és átszabott oldala végleg törlődik. Ezt nem lehet visszavonni.'), h('div.btns', null, h('button.btn', { onclick: closePops }, 'Mégse'), h('button.btn.go', { onclick: () => { closePops(); send('profile', { a: 'delete', pid: p.id }); } }, 'Végleges törlés'))], { center: true, width: 380 }) }, 'Törlés')])), h('div.btns', { style: 'justify-content:flex-start;padding:14px 0' }, h('button.btn.go', { onclick: () => profileForm() }, '+ Új profil')));
  if (i.type === 'friends') return friendsSettings();
  if (i.type === 'io') { const t = h('textarea.field', { spellcheck: false, value: JSON.stringify(S.set, null, 1) }); return h('div', null, t, h('div.btns', { style: 'padding:8px 0' }, h('button.btn', { onclick: () => { t.select(); document.execCommand('copy'); toast('Vágólapra másolva'); } }, 'Másolás'), h('button.btn.go', { onclick: () => { try { S.set = clean(JSON.parse(t.value)); persist(); apply(); redrawSettings(); toast('Beállítások betöltve'); } catch { toast('Ez nem érvényes beállításfájl'); } } }, 'Betöltés'))); }
  if (i.type === 'engine') return h('button.btn', { onclick: () => newTab('chrome://settings/') }, 'Megnyitás');
  if (i.type === 'secret') { const f = h('input.field', { placeholder: 'Kód…', style: 'font-size:22px;text-align:center;letter-spacing:.12em;padding:16px', spellcheck: false, 'aria-label': 'Kód' }); const go = () => { if (f.value.trim().toLowerCase() === 'goryon') unlock(); else { f.animate([{ translate: '-9px' }, { translate: '9px' }, { translate: '-5px' }, { translate: '0' }], 260); toast('Ez a kód nem nyit semmit 🤔'); } }; f.onkeydown = e => { if (e.key === 'Enter') go(); }; return h('div', null, f, h('div.btns', { style: 'padding:12px 0' }, h('button.btn.go', { onclick: go }, 'Beváltás'))); }
  return '';
}
/** Keeps only known settings of the right type, so a bad import cannot break the interface. */
const clean = o => { const r = { ...structuredClone(DEF), unlocked: !!o?.unlocked }; for (const k in DEF) if (o && typeof o[k] === typeof DEF[k] && Array.isArray(o[k]) === Array.isArray(DEF[k]) && o[k] !== null) r[k] = o[k]; if (r.startup === 'restore') r.startup = 'start'; /* the default until 1.2 */ for (const b in BUTTONS) if (!r.bar.includes(b)) r.bar.splice(r.bar.indexOf('profile'), 0, b); if (r.theme === 'goryon' && !r.unlocked) r.theme = 'aurora'; return r; };
function record(btn, a) {
  const k = $('kbd', btn); k.classList.add('rec'); k.textContent = 'Nyomd le…'; send('keys', { list: [] });
  const f = e => { e.preventDefault(); e.stopPropagation(); if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return; removeEventListener('keydown', f, true); const base = e.code.replace(/^(Key|Digit)/, '').replace(/^Arrow/, '').replace('Comma', ',').toLowerCase(), mods = (e.ctrlKey ? 'ctrl+' : '') + (e.altKey ? 'alt+' : '') + (e.shiftKey ? 'shift+' : ''); if (base !== 'escape') { if (e.ctrlKey && e.altKey) toast('A Ctrl + Alt az AltGr-rel ütközne'); else if (!/^([a-z0-9,]|f\d+|tab|left|right)$/.test(base) || (!mods && !/^f\d/.test(base))) toast('Kell hozzá Ctrl vagy Alt, vagy egy F-billentyű'); else { const c = mods + base; for (const o in ACT) if (o !== a && (S.set.keys[o] ?? ACT[o][1]) === c) S.set.keys[o] = ''; S.set.keys[a] = c; persist(); } } syncKeys(); redrawSettings(); };
  addEventListener('keydown', f, true);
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
    Object.assign(S, { win: m.win, first: m.first && !m.incognito, incognito: m.incognito, profile: m.profile, profiles: m.profiles, version: m.version, windows: m.windows, updatable: m.updatable, wallpaper: m.wallpaper || '', hist: m.history || [] }); LOGO = m.logo; FACE = m.face; S.set = clean(m.settings);
    S.favs = m.favs || [['https://www.youtube.com/', 'YouTube', 1], ['https://www.google.com/', 'Google'], ['https://mail.google.com/', 'Gmail'], ['https://discord.com/app', 'Discord', 1], ['https://hu.wikipedia.org/', 'Wikipédia', 1], ['https://github.com/', 'GitHub']].map(([url, title, r]) => ({ url, title, rail: !!r }));
    document.body.classList.toggle('incognito', S.incognito); document.documentElement.classList.toggle('incognito', S.incognito);
    $('#plus').append(icon('plus')); $('#plus').onclick = () => newTab(); const wc = (a, i, t) => h('button', { title: t, onclick: () => send('win', { a }) }, icon(i)); $('#winctl').append(wc('min', 'min', 'Kis méret'), wc('max', 'max', 'Teljes méret'), wc('close', 'stop', 'Bezárás'));
    $('#tabbar').ondblclick = e => e.target.closest('.tab,button') || send('win', { a: 'max' });
    apply(); const old = m.session?.tabs || []; let on;
    if (S.set.startup === 'tabs' && !m.incognito) for (const t of old) { const n = newTab(t.url, { ...t, lazy: true }); if (t.on) on = n.id; } else if (!m.incognito) S.closed = old.map((t, at) => ({ ...t, at })); // the last ones come back like any closed tab
    if (m.url) newTab(toUrl(m.url)); else if (S.tabs.length) activate(on || S.tabs[0].id); else if (S.set.startup === 'url' && S.set.homeUrl && !m.incognito) newTab(toUrl(S.set.homeUrl)); else newTab();
    friendsStart(m.friends); if (S.first) { setTimeout(updateCheck, 8e3); setInterval(updateCheck, 6 * 36e5); setTimeout(oldExts, 1500, m.oldExts); } setTimeout(send, 2500, 'exts');
  },
  tab(m) {
    const t = tabOf(m.id); if (!t) return; const { t: _, id, ...o } = m;
    if (S.set.theme === 'goryon' && isYT(o.url ?? t.url)) delete o.icon; // the theme's own icon: it would stay in the favourites and the history
    if (o.url !== undefined && o.url !== t.url) { t.icon = ''; } Object.assign(t, o); if (o.icon === null) t.icon = '';
    if ((o.title || o.icon) && S.set.remember && !S.incognito && /^https?:/.test(t.url)) { let e = S.hist.find(x => x.url === t.url); if (!e) { S.hist.unshift(e = { url: t.url, n: 0 }); S.hist.length = Math.min(S.hist.length, 3000); } if (o.title) { e.n++; e.title = o.title; } if (t.icon) e.icon = t.icon; saveHist(); }
    if (o.icon) { const f = S.favs.find(f => site(f.url) === site(t.url)); if (f && f.icon !== o.icon) { f.icon = o.icon; saveFavs(); } }
    drawTab(t); if (id === S.active) { drawOmni(); if (o.title) send('title', { text: name(t) + ' – Prizma' }); } roomInfo(t); saveSession();
  },
  created(m) { const t = tabOf(m.id); if (!t) return send('close', m); t.live = true; t.waking = false; if (sharing() && R.tab === m.id) roomFilm(); drawTab(t); drawPanes(); if (m.id === S.active && document.activeElement !== omni) send('focus', { id: m.id }); },
  closed(m) { gone(m.id); },
  popup(m) { const i = S.tabs.findIndex(t => t.id === m.opener); S.tabs.splice(i + 1, 0, { id: m.id, url: m.url, title: '', kind: 'web', live: true, loading: true, opener: m.opener }); if (m.bg) return drawTabs(); activate(m.id); roomFollow(tabOf(m.id)); },
  open(m) { const t = newTab(toUrl(m.url), m); if (!m.bg && !m.side) roomFollow(t); },
  focus() { if (POP.kind !== 'xpi') closePops(); omni.blur(); document.activeElement?.blur?.(); },
  async shot(m) {
    const my = still, i = new Image(); if (!my?.left.has(m.id)) return;
    if (m.data) { i.src = 'data:image/webp;base64,' + m.data; await i.decode().catch(() => {}); my.size[m.id] = i.width; if (m.id === S.active || m.id === S.side) $(m.id === S.side ? '#side' : '#main').style.backgroundImage = `url(${i.src}), linear-gradient(#fff, #fff)`; } // white: pages without a background are transparent here
    my.left.delete(m.id); if (!my.left.size) requestAnimationFrame(() => requestAnimationFrame(my.ok)); // painted by then
  },
  key(m) { if (m.k === 'escape') return closePops(); if (m.k === 'f5') return nav('reload'); if (/^ctrl\+\d$/.test(m.k)) { const n = +m.k[5], l = S.tabs; const t = n === 9 ? l.at(-1) : l[n - 1]; return t && activate(t.id); } const a = Object.keys(ACT).find(a => (S.set.keys[a] ?? ACT[a][1]) === m.k); if (a) ACT[a][2](); },
  do(m) { ({ tab: ACT.newtab, window: ACT.win, incognito: ACT.incog })[m.a][2](); },
  fullscreen(m) { document.body.classList.toggle('full', m.on); layout(); },
  bounds(m) { document.body.classList.toggle('full', m.full && (document.body.classList.contains('full') || /^(web|watch)$/.test(cur()?.kind))); $('#winctl button:nth-child(2)')?.replaceChildren(icon(m.max ? 'rest' : 'max')); layout(); },
  profiles(m) { S.profiles = m.list; toolbar(); redrawSettings(); },
  exts(m) { S.exts = Array.isArray(m.list) ? m.list : []; refill('ext', extKids); },
  xpi(m) { xpiAsk(m.ext); },
  popsize(m) {
    const s = $('.pop .slot'), p = popped(), z = S.set.zoom; if (!s || m.w < 40) return; // the blank page left by the previous one
    SIZE[POP.addon] = [m.w, m.h]; s.style.width = m.w / z + 'px'; s.style.height = Math.min(m.h / z, innerHeight - 140) + 'px'; p.style.left = Math.max(12, Math.min(innerWidth - p.offsetWidth - 12, p.offsetLeft)) + 'px';
    clearTimeout(POP.t); POP.t = setTimeout(POP.show, 60); layout(); // it grows in steps while it loads
  },
  dl(m) { const fresh = !S.dls.has(m.id), was = S.dls.get(m.id); S.dls.set(m.id, m); if (fresh && !m.done && m.name) toast('Letöltés: ' + m.name); if (m.done && !was?.done) toast('Kész: ' + m.name); const b = $('[data-b=dl]'); if (b) { const busy = [...S.dls.values()].some(d => !d.done && !d.dead); b.replaceChildren(icon('dl'), busy ? h('span.badge') : ''); } refill('dl', dlKids); },
  toast(m) { toast(m.text); },
  update(m) {
    if (m.error) { delete UP.pct; if (/^updat/.test(POP.kind)) closePops(); return toast('A frissítés nem sikerült: ' + m.error); }
    if (m.ready) { UP.ready = true; return updateShow(); } UP.pct = Math.max(0, m.pct); const i = POP.kind === 'updating' && $('.pop .bar i'); if (i) i.style.width = UP.pct + '%';
  },
  friends(m) { friendsStart(m.data, true); },
  cast(m) { roomCast(m.d); },
  page(m) { const t = tabOf(m.id); if (!t || m.msg === 'save') return; t.editing = m.msg === 'opened'; drawOmni(); },
};
window.P = { on(m) { ON[m.t]?.(m); } };
addEventListener('DOMContentLoaded', () => { const boot = setInterval(() => { if (window.native) { clearInterval(boot); send('ready'); } }, 4); }); // friends.js has to be there
