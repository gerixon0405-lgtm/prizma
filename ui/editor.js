// The page editor. Lives in an isolated world and a closed shadow root in the top layer, so the page can neither see nor style it.
PZ.edit ??= site => {
  if (PZ.close) return PZ.close();
  const clone = o => JSON.parse(JSON.stringify(o)), fresh = () => ({ css: {}, page: {}, text: {}, src: {}, add: [], clear: [] });
  if (site) PZ.site = site; const before = clone(PZ.site); let scope = PZ.site[location.pathname] && !PZ.site['*'] ? location.pathname : '*';
  const doc = () => { const d = PZ.site[scope] ||= fresh(); for (const [k, v] of Object.entries(fresh())) d[k] ??= v; return d; };
  const N = 'http://www.w3.org/2000/svg';
  const tr = s => PZ.dict?.[s] ?? s, T = (parts, ...v) => tr(parts.reduce((a, p, i) => `${a}{${i - 1}}${p}`)).replace(/\{(\d)\}/g, (_, i) => v[i]); // as in app.js
  const h = (sel, p, ...kids) => { const [, tag, rest] = sel.match(/^(\w+)(.*)$/), e = document.createElement(tag); for (const m of rest.match(/[.#][\w-]+/g) || []) m[0] === '#' ? e.id = m.slice(1) : e.classList.add(m.slice(1)); for (const k in p || {}) { if (p[k] == null) continue; if (k === 'style') e.style.cssText = p[k]; else if (/^(title|placeholder|aria-label)$/.test(k)) e.setAttribute(k, tr(p[k])); else if (k in e && k !== 'list') e[k] = p[k]; else e.setAttribute(k, p[k]); } e.append(...kids.flat().filter(k => k != null && k !== false).map(k => typeof k === 'string' ? tr(k) : k)); return e; };
  const svg = d => { const s = document.createElementNS(N, 'svg'), q = document.createElementNS(N, 'path'); s.setAttribute('viewBox', '0 0 24 24'); q.setAttribute('d', d); s.append(q); return s; };

  // ---- state
  let tool = 'move', sel = null, el = null, similar = false, ink = '#7c5cff', size = 8, compare = false, busy = false, past = [JSON.stringify(PZ.site)], at = 0, tab = 'el';
  const send = m => globalThis.pzSend?.(JSON.stringify(m));
  const isEmpty = d => !d.look && !d.custom && !d.replace && ['css', 'page', 'text', 'src', 'add'].every(k => !Object.keys(d[k] || {}).length);
  const tidy = () => { const s = clone(PZ.site); for (const k in s) { for (const q in s[k].css) if (!Object.keys(s[k].css[q]).length) delete s[k].css[q]; if (isEmpty(s[k])) delete s[k]; } return s; };
  const save = x => send({ t: 'save', site: tidy(), ...x });
  function commit() { const j = JSON.stringify(PZ.site); if (j === past[at]) return; past = past.slice(0, at + 1).slice(-120); past.push(j); at = past.length - 1; save(); draw(); }
  function travel(d) { if (!past[at + d]) return; at += d; const undoText = clone(PZ.site); PZ.site = JSON.parse(past[at]); restore(undoText); PZ.apply(); save(); reselect(); draw(); }
  // originals of texts and images, so undo can bring them back
  const orig = new Map(), keep = (s, e) => { if (!orig.has(s)) orig.set(s, { words: PZ.words(e).map(n => n.data), src: e.src, srcset: e.srcset }); };
  function restore(old) { for (const k in old) for (const kind of ['text', 'src']) for (const s in old[k][kind] || {}) { if (PZ.site[k]?.[kind]?.[s]) continue; const o = orig.get(s), e = o && q1(s); if (!e) continue; if (kind === 'text') { const w = PZ.words(e); w.length === o.words.length ? w.forEach((n, i) => n.data = o.words[i]) : e.textContent = o.words.join(''); } else { e.src = o.src; if (o.srcset) e.srcset = o.srcset; } } }
  const q1 = s => { try { return document.querySelector(s); } catch { return null; } }, qn = s => { try { return document.querySelectorAll(s).length; } catch { return 0; } };

  // ---- selectors
  const odd = /\d{3,}|[^\w-]|active|hover|focus|select|open|current|visible/i, uid = e => e.id && !/\d{4,}/.test(e.id) && qn('#' + CSS.escape(e.id)) === 1 && '#' + CSS.escape(e.id);
  const simple = e => e.localName + [...e.classList].filter(c => !odd.test(c)).slice(0, 3).map(c => '.' + CSS.escape(c)).join('');
  function path(e) { const parts = []; for (let x = e; x && x !== document.documentElement; x = x.parentElement) { const id = uid(x); if (id) { parts.unshift(id); break; } let s = x === document.body ? 'body' : simple(x); const sib = [...(x.parentElement?.children || [])]; if (sib.filter(y => y.matches(s)).length > 1) s += `:nth-child(${sib.indexOf(x) + 1})`; parts.unshift(s); if (qn(parts.join(' > ')) === 1) break; } return parts.join(' > '); }
  function alike(e) { const s = simple(e); if (s.includes('.')) return s; const p = e.parentElement; return p && p !== document.body ? `${simple(p)} > ${s}` : s; }
  const st = () => doc().css[sel] ||= {}, get = k => PZ.site[scope]?.css?.[sel]?.[k];
  function set(k, v) { const o = st(); v === '' || v == null ? delete o[k] : o[k] = v; PZ.apply(); }
  function select(e) { el = e && e !== document.documentElement && e !== document.body ? e : null; similar = false; sel = el && path(el); if (el) tab = 'el'; draw(); }
  function reselect() { el = sel && q1(sel); if (!el) sel = null; }
  const own = () => el?.closest?.('pz-layer') && el.id, addOf = id => PZ.docs().flatMap(d => d.add || []).find(a => a.id === id);

  // ---- shell
  const host = document.createElement('pz-editor'), root = host.attachShadow({ mode: 'closed' }), sheet = new CSSStyleSheet();
  host.setAttribute('popover', 'manual'); host.style.cssText = 'all:initial;color-scheme:dark;position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;border:0;background:none;overflow:visible;display:block';
  sheet.replaceSync(`
:host{color-scheme:dark}[hidden]{display:none!important}*{box-sizing:border-box;font:12px/1.35 "Segoe UI Variable Text","Adwaita Sans",Inter,"Noto Sans",system-ui,sans-serif;color:#f2f4ff;letter-spacing:normal}
#stage{position:absolute;inset:0;cursor:var(--cur,default);touch-action:none}#stage.off{pointer-events:none}
.g{position:absolute;border-radius:18px;background:linear-gradient(160deg,#141733e8,#0c0e20d9);backdrop-filter:blur(18px) saturate(170%);box-shadow:inset 0 1px 1px #ffffff66,inset 0 0 0 1px #ffffff1f,0 14px 44px #000a}
#tools{left:12px;top:50%;translate:0 -50%;padding:6px;display:grid;gap:2px}#top{top:10px;left:50%;translate:-50% 0;padding:6px;display:flex;gap:4px;align-items:center;max-width:calc(100vw - 24px)}#panel{right:12px;top:64px;bottom:14px;width:276px;display:flex;flex-direction:column;overflow:hidden}
button{border:0;background:none;padding:7px 11px;border-radius:10px;cursor:pointer;white-space:nowrap}button:hover{background:#ffffff24}button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:2px solid #8aa2ff;outline-offset:1px}button.on{background:#8aa2ff;color:#0b0d1a}button.on svg{stroke:#0b0d1a}button:disabled{opacity:.35}button.go{background:#8aa2ff;color:#0b0d1a;font-weight:700}
.ic{width:36px;height:36px;padding:0;display:grid;place-items:center}svg{width:18px;height:18px;fill:none;stroke:#f2f4ff;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}hr{border:0;border-left:1px solid #ffffff26;height:22px;margin:0 3px}
#tabs{display:flex;padding:7px 7px 0;gap:3px}#tabs button{flex:1;padding:7px 4px}#body{overflow:hidden auto;padding:8px 12px 16px;scrollbar-width:thin;flex:1}
details{border-bottom:1px solid #ffffff17;padding:2px 0}summary{padding:8px 0;font-weight:650;cursor:pointer;list-style:none;display:flex;justify-content:space-between}summary::after{content:"+";color:#9aa3cf}details[open] summary::after{content:"–"}
.f{display:grid;grid-template-columns:88px 1fr 42px;gap:8px;align-items:center;min-height:30px;padding-bottom:3px}.f>span{color:#c0c6e8;overflow:hidden;text-overflow:ellipsis}.f output{text-align:right;color:#9aa3cf}.w{grid-column:2/4}
input,select,textarea{width:100%;background:#0006;border:1px solid #ffffff24;border-radius:8px;padding:5px 7px;min-width:0}input[type=range]{padding:0;border:0;background:none;accent-color:#8aa2ff}input[type=color]{padding:2px;height:27px}option{background:#14172f}textarea{min-height:110px;font-family:ui-monospace,monospace;resize:vertical}
.row{display:flex;gap:6px;flex-wrap:wrap;padding:6px 0}.row button{background:#ffffff17}.row button:hover{background:#ffffff30}.row button.on{background:#8aa2ff}.name{padding:6px 0 2px;font-weight:650;word-break:break-word}.dim{color:#9aa3cf}
.lay{display:flex;align-items:center;gap:4px;border-radius:9px;padding:2px 4px}.lay:hover,.lay.on{background:#ffffff1c}.lay>span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:5px;cursor:pointer}.lay button{padding:5px}.lay svg{width:15px;height:15px}
.cards{display:grid;grid-template-columns:1fr 1fr;gap:7px;padding:6px 0}.cards button{height:58px;background:var(--b,#ffffff17);font-weight:700;text-shadow:0 1px 5px #000;box-shadow:inset 0 0 0 1px #ffffff30;white-space:normal}
#hover,#box,#mk{position:absolute;pointer-events:none;display:none}#hover{outline:2px dashed #8aa2ffcc;outline-offset:1px;border-radius:3px}#box{outline:2px solid #8aa2ff}#mk{outline:2px solid #ff7ad9;background:#ff7ad922}#box i{position:absolute;width:11px;height:11px;margin:-6px;border-radius:3px;background:#fff;box-shadow:0 0 0 2px #5b74ff;pointer-events:auto}#box i[data-h=rot]{left:50%;top:-24px;border-radius:50%;background:#ffd35c;cursor:grab}#box b{position:absolute;left:0;top:calc(100% + 8px);padding:2px 7px;border-radius:7px;background:#5b74ff;white-space:nowrap;font-size:11px}
canvas{position:absolute;inset:0;pointer-events:none}`);
  root.adoptedStyleSheets = [sheet];
  const TOOLS = { move: ['Select and move (V)', 'M5 3l13 9-6 1.2L15 20l-3 1-3-7-4 4z', 'v'], text: ['Rewrite text or add new (T)', 'M5 6V4h14v2M12 4v16M9 20h6', 't'], brush: ['Brush (B)', 'M4 20c4 0 6-1 6-4M10 16L20 4l-3-1L8 13z', 'b'], erase: ['Eraser: removes what you click (E)', 'M8 20h12M5 15l9-10 6 5-8 10H9z', 'e'], fill: ['Paint bucket, Alt: text color (G)', 'M4 12l8-8 8 8-8 8zM12 4V2M20 15c2 3 2 5 0 5s-2-2 0-5', 'g'], pick: ['Eyedropper (I)', 'M4 20l1-4 9-9 3 3-9 9zM13 6l2-2 5 5-2 2', 'i'], rect: ['Rectangle (R)', 'M4 6h16v12H4z', 'r'], oval: ['Ellipse (O)', 'M12 5c5 0 8 3 8 7s-3 7-8 7-8-3-8-7 3-7 8-7z', 'o'], link: ['Button or link (L)', 'M4 8h16v8H4zM9 12h6', 'l'], image: ['Insert picture (K)', 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01', 'k'], emoji: ['Sticker (S)', 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M9 10h.01M15 10h.01M8 14c2 3 6 3 8 0', 's'] };
  const stage = h('div#stage'), ink2d = h('canvas'), hover = h('div#hover'), box = h('div#box', null, ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map(p => h('i', { 'data-h': p, style: `left:${p.includes('w') ? 0 : p.includes('e') ? 100 : 50}%;top:${p.includes('n') ? 0 : p.includes('s') ? 100 : 50}%;cursor:${p}-resize` })), h('i', { 'data-h': 'rot' }), h('b')), mk = h('div#mk');
  const tools = h('div.g#tools'), top = h('div.g#top'), panel = h('div.g#panel'); root.append(stage, ink2d, hover, box, mk, tools, top, panel);

  // ---- controls
  const rgb = c => { const x = document.createElement('canvas').getContext('2d'); x.fillStyle = '#000'; x.fillStyle = c; x.fillRect(0, 0, 1, 1); const d = x.getImageData(0, 0, 1, 1).data; return '#' + [d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, '0')).join(''); };
  const comp = k => { try { return getComputedStyle(el)[k]; } catch { return ''; } };
  const live = f => e => { f(e); PZ.apply(); };
  function range(n, k, min, max, unit, def, get_, set_) { const v = parseFloat(get_(k) ?? def) || 0, o = h('output', null, Math.round(v * 100) / 100 + unit.replace('px', '')); return h('label.f', null, h('span', null, n), h('input', { type: 'range', min, max, step: max - min <= 5 ? .05 : 1, value: v, oninput: e => { o.textContent = e.target.value + unit.replace('px', ''); set_(k, k[0] === '~' ? +e.target.value : e.target.value + unit); }, onchange: commit, ondblclick: () => { set_(k, ''); commit(); } }), o); }
  const color = (n, k, def, get_, set_) => h('label.f', null, h('span', null, n), h('input.w', { type: 'color', value: rgb(get_(k) || def || '#000'), oninput: e => set_(k, e.target.value), onchange: commit }));
  const pickOne = (n, k, opts, cur, set_) => h('label.f', null, h('span', null, n), h('select.w', { onchange: e => { set_(k, e.target.value); commit(); } }, Object.entries(opts).map(([v, t]) => h('option', { value: v, selected: String(cur ?? '') === v }, t))));
  const open = new Set(['Position', 'Fill', 'Text', 'Background', 'One-click style', 'Replace it all with your own']);
  const group = (n, ...k) => h('details', { open: open.has(n), ontoggle: e => e.target.open ? open.add(n) : open.delete(n) }, h('summary', null, n), k);
  const btn = (t, f, o) => h('button', { onclick: f, ...o }, t);
  async function image(cb) { const f = h('input', { type: 'file', accept: 'image/*' }); f.onchange = async () => { if (!f.files[0]) return; const b = await createImageBitmap(f.files[0]), k = Math.min(1, 1600 / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = b.width * k; c.height = b.height * k; c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); cb(c.toDataURL('image/webp', .85), c.width, c.height); }; f.click(); }
  /** Fill editor shared by elements and the page background. */
  function fill(get_, set_) {
    const bg = get_('background') || '', grad = bg.match(/^linear-gradient\((\d+)deg, ?(#\w+), ?(#\w+)\)/), mode = grad ? 'grad' : /url\(/.test(bg) ? 'img' : bg ? 'solid' : '', g = grad ? [+grad[1], grad[2], grad[3]] : [135, ink, '#ff7a59'];
    const put = () => set_('background', `linear-gradient(${g[0]}deg, ${g[1]}, ${g[2]})`);
    return [pickOne('Type', 'm', { '': 'Original', solid: 'Solid color', grad: 'Gradient', img: 'Picture', none: 'Transparent' }, bg === 'transparent' ? 'none' : mode, (_, v) => { if (v === 'img') return image(u => { set_('background', `url("${u}") center/cover`); commit(); }); v === 'grad' ? put() : set_('background', v === 'solid' ? ink : v === 'none' ? 'transparent' : ''); }),
      mode === 'solid' && bg !== 'transparent' ? color('Color', 'background', ink, get_, set_) : null,
      mode === 'grad' ? [h('label.f', null, h('span', null, 'Colors'), h('div.w', { style: 'display:flex;gap:6px' }, [1, 2].map(i => h('input', { type: 'color', value: g[i], oninput: e => { g[i] = e.target.value; put(); }, onchange: commit })))), range('Direction', 'a', 0, 360, '°', g[0], () => g[0], (_, v) => { g[0] = parseInt(v); put(); })] : null];
  }
  const FONTS = { '': 'Original', 'system-ui, sans-serif': 'System', 'Georgia, serif': 'Georgia', '"Comic Neue", "Comic Sans MS", cursive': 'Comic', 'Impact, "Anton", sans-serif': 'Impact', '"Courier New", monospace': 'Typewriter', '"Brush Script MT", "Segoe Script", cursive': 'Handwriting', 'Garamond, "EB Garamond", serif': 'Garamond', 'Verdana, sans-serif': 'Verdana' };
  const FXS = [['Blur', '~blur', 0, 40, 'px', 0], ['Lightness', '~bright', 0, 250, '%', 100], ['Contrast', '~contrast', 0, 250, '%', 100], ['Saturation', '~sat', 0, 300, '%', 100], ['Hue', '~hue', 0, 360, '°', 0], ['Black and white', '~gray', 0, 100, '%', 0], ['Sepia', '~sepia', 0, 100, '%', 0], ['Negative', '~inv', 0, 100, '%', 0]];

  function elementPanel() {
    if (!el) return [h('p.name', null, 'Nothing is selected'), h('p.dim', null, 'Click anything on the page: text, button, picture. Drag to move it, resize it at the corners, turn it with the yellow dot. Double-click to rewrite text. The Tab key hides the panels.')];
    const r = el.getBoundingClientRect(), a = own() && addOf(own()), n = similar ? qn(sel) : 1, R = (...x) => range(...x, get, set), C = (t, k, d) => color(t, k, d, get, set);
    return [h('p.name', null, label(sel, el)),
      h('div.row', null, btn('↑ Parent', () => select(el.parentElement)), !a && btn(similar ? T`All ${n} like it` : 'Apply to all like it', () => { similar = !similar; const old = sel; sel = similar ? alike(el) : path(el); if (similar && doc().css[old]) { doc().css[sel] = { ...doc().css[sel], ...doc().css[old] }; delete doc().css[old]; PZ.apply(); commit(); } draw(); }, { className: similar ? 'on' : '' }), btn('Duplicate it', dup), btn('Hide', remove), btn('Original', reset)),
      el.localName === 'img' ? h('div.row', null, btn('🖼️ Replace picture', () => image(u => { if (a) a.src = u; else { keep(sel, el); doc().src[sel] = u; } PZ.apply(); PZ.watch(); commit(); }))) : null,
      a?.type === 'link' ? h('label.f', null, h('span', null, 'Where does it lead?'), h('input.w', { value: a.href || '', placeholder: 'https://…', onchange: e => { a.href = e.target.value; PZ.apply(); commit(); } })) : null,
      group('Position', R('Horizontal', '~x', -800, 800, 'px', 0), R('Vertical', '~y', -800, 800, 'px', 0), R('Width', 'width', 8, 1800, 'px', r.width), R('Height', 'height', 8, 1200, 'px', r.height), R('Rotation', '~rot', -180, 180, '°', 0), R('Scale', '~scale', 10, 400, '%', 100), h('div.row', null, btn('Bring forward', () => order(1)), btn('Send backward', () => order(-1)))),
      group('Fill', ...fill(get, set), R('Opacity', 'opacity', 0, 1, '', comp('opacity') || 1), pickOne('Blending', 'mix-blend-mode', { '': 'Normal', multiply: 'Multiply', screen: 'Screen', overlay: 'Overlay', darken: 'Darken', lighten: 'Lighten', 'color-dodge': 'Color dodge', 'color-burn': 'Color burn', 'hard-light': 'Hard light', 'soft-light': 'Soft light', difference: 'Difference', exclusion: 'Exclusion', hue: 'Hue', saturation: 'Saturation', color: 'Color', luminosity: 'Luminosity' }, get('mix-blend-mode'), set), h('div.row', null, btn('💧 Glass', () => { set('~glass', get('~glass') ? '' : 1); commit(); }, { className: get('~glass') ? 'on' : '' }))),
      group('Text', h('div.row', null, btn('Rewrite text', () => write(el))), C('Color', 'color', comp('color')), pickOne('Font', 'font-family', FONTS, get('font-family'), set), R('Size', 'font-size', 6, 160, 'px', comp('fontSize')), R('Weight', 'font-weight', 100, 900, '', comp('fontWeight')), R('Letter spacing', 'letter-spacing', -5, 30, 'px', 0), R('Line height', 'line-height', .6, 4, '', 1.4), pickOne('Alignment', 'text-align', { '': 'Original', left: 'Left', center: 'Center', right: 'Right', justify: 'Justified' }, get('text-align'), set), pickOne('Letter case', 'text-transform', { '': 'Original', uppercase: 'UPPERCASE', lowercase: 'lowercase', capitalize: 'Capitalized' }, get('text-transform'), set), R('Shadow', '~tsb', 0, 40, 'px', 0), C('Shadow color', '~tsc', '#000')),
      group('Border and corners', R('Rounding', 'border-radius', 0, 200, 'px', comp('borderTopLeftRadius')), R('Weight', 'border-width', 0, 30, 'px', comp('borderTopWidth')), pickOne('Line', 'border-style', { '': 'Original', solid: 'Solid', dashed: 'Dashed', dotted: 'Dotted', double: 'Double', none: 'None' }, get('border-style'), set), C('Color', 'border-color', comp('borderTopColor')), R('Padding', 'padding', 0, 120, 'px', comp('paddingTop'))),
      group('Drop shadow', R('Blur', '~shb', 0, 120, 'px', 0), R('Horizontal', '~shx', -80, 80, 'px', 0), R('Vertical', '~shy', -80, 80, 'px', 0), R('Spread', '~shs', -30, 60, 'px', 0), C('Color', '~shc', '#000')),
      group('Effects', FXS.map(x => R(...x))),
      group('Animation', pickOne('Movement', '~anim', { '': 'None', float: 'Float', pulse: 'Pulse', bounce: 'Bounce', spin: 'Spin', shake: 'Shake', glow: 'Glow', rainbow: 'Rainbow' }, get('~anim'), set), R('Duration', '~dur', .2, 5, 's', 3))];
  }
  const fullPage = (b, s) => `<!doctype html><html><head><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;font:18px/1.6 system-ui,sans-serif;${s}</style></head><body>${b}</body></html>`;
  const OWN = {
    'Blank canvas': fullPage('', 'background:#fff}'),
    'About me': fullPage(`<main><h1>${tr('Hi, this is my page!')}</h1><p>${tr('Rewrite this text, move the boxes around, draw anything on it.')}</p><p><a href="https://www.youtube.com/">${tr('My videos')}</a> <a href="https://github.com/">${tr('My projects')}</a></p></main>`, 'background:radial-gradient(circle at 20% 10%,#5a6bff,transparent 50%),radial-gradient(circle at 90% 80%,#ff7a59,transparent 50%),#12132b;color:#fff;display:grid;place-items:center;text-align:center}h1{font-size:clamp(38px,7vw,88px);line-height:1.05;margin:0 0 20px}main{max-width:900px;padding:30px}a{display:inline-block;margin:8px;padding:13px 26px;border-radius:99px;background:#fff;color:#12132b;text-decoration:none;font-weight:700}'),
    'Link collection': fullPage(`<h1>${tr('My favorite places')}</h1><ul>${[['YouTube', 'https://www.youtube.com/'], ['Wikipedia', 'https://www.wikipedia.org/'], ['Discord', 'https://discord.com/app'], ['GitHub', 'https://github.com/']].map(([n, u]) => `<li><a href="${u}">${n}</a></li>`).join('')}</ul>`, 'background:#0f1f1c;color:#eafff6;padding:8vh 6vw}h1{font-size:54px}ul{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:16px}a{display:block;padding:38px 24px;border-radius:22px;background:#1d3a34;color:inherit;text-decoration:none;font-size:22px;font-weight:700}a:hover{background:#2f6a5c}'),
  };
  function pagePanel() {
    const d = doc(), g = k => d.page[k], s = (k, v) => { v === '' || v == null ? delete d.page[k] : d.page[k] = v; if (k === 'background') d.clear = v ? walls() : []; PZ.apply(); };
    const swap = html => { d.replace = html; Object.assign(d, { css: {}, text: {}, src: {}, add: [], page: {}, clear: [], look: '', custom: '' }); past.push(JSON.stringify(PZ.site)); save({ reopen: true }); };
    return [group('Background', ...fill(g, s)),
      group('One-click style', h('div.cards', null, Object.entries({ '': ['Original', '#ffffff17'], glass: ['Glass', 'linear-gradient(135deg,#4a5cff,#d13aa1)'], neon: ['Neon', 'linear-gradient(135deg,#07060f,#3b0f5c)'], retro: ['Retro', '#008080'], paper: ['Paper', '#a58a5a'], comic: ['Comic book', '#e59a00'] }).map(([k, [n, b]]) => btn(n, () => { d.look = k; PZ.apply(); commit(); }, { style: `--b:${b}` + ((d.look || '') === k ? ';outline:3px solid #8aa2ff' : '') })))),
      group('Replace it all with your own', h('p.dim', null, 'The original page does not even load, yours appears instead. You can then edit every part of it the same way.'), h('div.cards', null, Object.entries(OWN).map(([n, x]) => btn(n, () => swap(x))), btn('Your own HTML…', () => { const t = h('textarea', { placeholder: 'Paste the HTML (scripts do not run in it)' }); panel.querySelector('#body').replaceChildren(h('p.name', null, 'Your own HTML'), t, h('div.row', null, btn('Replace with this', () => t.value.trim() && swap(t.value), { className: 'go' }), btn('Cancel', draw))); t.focus(); })), d.replace ? h('div.row', null, btn('↩ Back to the original page', () => { delete d.replace; Object.assign(d, { css: {}, text: {}, src: {}, add: [] }); save({ reopen: true }); }, { className: 'go' })) : null),
      group('Colors and fonts', color('Text color', 'color', '#222', g, s), pickOne('Font', 'font-family', FONTS, d.pageFont, (k, v) => { d.pageFont = v; const o = d.css['body *'] ||= {}; v ? o['font-family'] = v : delete o['font-family']; PZ.apply(); })),
      group('Effects on the whole page', FXS.map(x => range(...x, g, s))),
      group('Your own CSS', h('textarea', { value: d.custom || '', placeholder: 'h1 { color: red }', spellcheck: false, oninput: live(e => d.custom = e.target.value), onchange: commit })),
      group('Sharing', h('div.row', null, btn('Export to file', () => { const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify({ prizma: 1, host: location.host, site: tidy() })], { type: 'application/json' })), download: `prizma-${location.host}.json` }); a.click(); }), btn('Import', () => { const f = h('input', { type: 'file', accept: '.json' }); f.onchange = async () => { try { const j = JSON.parse(await f.files[0].text()); if (j.prizma !== 1 || !j.site || typeof j.site !== 'object') throw 0; PZ.site = j.site; doc(); PZ.apply(); PZ.watch(); commit(); if (PZ.docs().some(d => d.replace)) save({ reopen: true }); } catch { note('This is not a Prizma theme file'); } }; f.click(); })))];
  }
  /** Big opaque wrappers that would hide the new page background. */
  const walls = () => [...document.body.querySelectorAll('*')].filter(e => { if (e.closest('pz-layer,pz-editor')) return false; const r = e.getBoundingClientRect(); return r.width >= innerWidth * .8 && r.height >= innerHeight * .6 && getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)'; }).slice(0, 12).map(path).concat(doc().clear).filter((s, i, l) => l.indexOf(s) === i);
  const NAMES = { img: 'Picture', a: 'Link', button: 'Button', input: 'Field', video: 'Video', h1: 'Main heading', h2: 'Heading', h3: 'Subheading', p: 'Paragraph', li: 'List item', nav: 'Menu', header: 'Header', footer: 'Footer', svg: 'Icon', span: 'Text' }, KIND = { rect: 'Rectangle', oval: 'Ellipse', text: 'Text', link: 'Button', image: 'Picture', draw: 'Drawing', emoji: 'Sticker' };
  const label = (s, e) => { const t = (e?.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 26), k = e?.getAttribute?.('data-pz'); return tr(KIND[k] || NAMES[e?.localName] || 'Box') + (t ? `: ${t}` : ''); };
  function layersPanel() {
    const d = doc(), keys = [...new Set([...Object.keys(d.css), ...Object.keys(d.text), ...Object.keys(d.src), ...d.add.map(a => '#' + a.id)])].filter(k => k !== 'body *').reverse();
    return keys.length ? keys.map(k => { const e = q1(k), hid = d.css[k]?.['~hide']; return h('div.lay' + (k === sel ? '.on' : ''), null, h('span', { title: k, onclick: () => { if (e) { select(e); sel = k; tab = 'layers'; e.scrollIntoView({ block: 'center', behavior: 'smooth' }); draw(); } } }, e ? label(k, e) : k), btn(svg(hid ? 'M4 4l16 16M3 12c4-7 14-7 18 0' : 'M3 12c4-7 14-7 18 0-4 7-14 7-18 0zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5'), () => { const o = d.css[k] ||= {}; hid ? delete o['~hide'] : o['~hide'] = 1; PZ.apply(); commit(); }, { title: 'Visible' }), btn(svg('M6 6l12 12M18 6L6 18'), () => { sel = k; el = e; reset(); }, { title: 'Remove change' })); }) : [h('p.dim', { style: 'padding:10px 0' }, 'Everything you changed or drew on the page appears here.')];
  }

  // ---- actions
  function reset() { const d = doc(), old = clone(PZ.site); d.add = d.add.filter(a => '#' + a.id !== sel); delete d.css[sel]; delete d.text[sel]; delete d.src[sel]; restore(old); PZ.apply(); reselect(); commit(); draw(); }
  function remove() { if (!el) return; if (own()) { const id = own(); for (const d of PZ.docs()) d.add = (d.add || []).filter(a => a.id !== id); delete doc().css['#' + id]; el = sel = null; } else set('~hide', 1); PZ.apply(); commit(); el = sel = null; draw(); }
  function order(n) { const z = parseInt(get('z-index') ?? comp('zIndex')) || 0; if (comp('position') === 'static') set('position', 'relative'); set('z-index', String(z + n)); commit(); }
  const newId = () => 'pz-' + Math.random().toString(36).slice(2, 9);
  function put(a, css) { a.id = newId(); doc().add.push(a); doc().css['#' + a.id] = { position: 'absolute', margin: '0', 'box-sizing': 'border-box', ...css }; PZ.apply(); PZ.watch(); commit(); select(q1('#' + a.id)); }
  const px = v => Math.round(v) + 'px';
  function dup() {
    const r = el.getBoundingClientRect(), a = own() && addOf(own()), place = { left: px(r.x + scrollX + 24), top: px(r.y + scrollY + 24) };
    if (a) return put(clone(a), { ...clone(st()), left: px(parseFloat(get('left')) + 24), top: px(parseFloat(get('top')) + 24) });
    const c = getComputedStyle(el), look = Object.fromEntries(['background', 'color', 'font', 'border', 'border-radius', 'padding', 'box-shadow', 'text-align'].map(k => [k, c.getPropertyValue(k)]).filter(x => x[1]));
    if (el.localName === 'img') return put({ type: 'image', src: el.currentSrc || el.src }, { ...place, width: px(r.width), height: px(r.height) });
    put(el.closest('a') ? { type: 'link', text: el.innerText, href: el.closest('a').href } : { type: 'text', text: el.innerText }, { ...look, ...place, width: px(r.width), height: px(r.height), 'white-space': 'pre-wrap' });
  }
  /** Inline text editing right on the page. */
  const wordy = x => x && x !== document.body && [...x.childNodes].some(n => n.nodeType === 3 && n.data.trim());
  function write(e) {
    if (!wordy(e) && !own()) { const w = e && PZ.words(e); if (w?.length !== 1) return note('There is no text to rewrite here. Click right on the text.'); e = w[0].parentElement; } select(e); busy = true; stage.classList.add('off'); const a = own() && addOf(own()), s = sel; if (!a) keep(s, e); const was = PZ.words(e).map(n => n.data); e.contentEditable = 'plaintext-only'; e.focus({ preventScroll: true }); getSelection().selectAllChildren(e);
    const done = () => { e.removeEventListener('blur', done); e.contentEditable = 'inherit'; e.removeAttribute('contenteditable'); busy = false; stage.classList.remove('off');
      if (a) a.text = e.innerText.replace(/\n$/, ''); else { const w = PZ.words(e).map(n => n.data), t = {}; if (w.length === was.length) w.forEach((x, i) => { if (x !== was[i]) t[i] = x; }); else t.all = e.textContent; if (Object.keys(t).length) doc().text[s] = { ...(t.all == null && doc().text[s]?.all == null ? doc().text[s] : {}), ...t }; }
      PZ.apply(); PZ.watch(); commit(); draw(); }; e.addEventListener('blur', done);
  }
  function note(t) { const n = h('div.g', { style: 'left:50%;bottom:26px;translate:-50% 0;padding:10px 18px' }, t); root.append(n); setTimeout(() => n.remove(), 2600); }
  async function pipette(e) { if (globalThis.EyeDropper) try { ink = (await new EyeDropper().open()).sRGBHex; } catch { return; } else { const c = getComputedStyle(hit(e)); ink = rgb(/, 0\)$/.test(c.backgroundColor) ? c.color : c.backgroundColor); } setTool('move'); }

  // ---- pointer
  const hit = e => document.elementsFromPoint(e.clientX, e.clientY).find(x => x !== host && x !== document.documentElement && x.localName !== 'pz-layer') || document.body;
  const solid = e => { let x = hit(e); while (x.namespaceURI === N && x.localName !== 'svg') x = x.parentElement; return x; };
  const drag = (e, move, up) => { stage.setPointerCapture?.(e.pointerId); const x0 = e.clientX, y0 = e.clientY; const m = v => move(v.clientX - x0, v.clientY - y0, v), u = v => { removeEventListener('pointermove', m, true); removeEventListener('pointerup', u, true); up?.(v); }; addEventListener('pointermove', m, true); addEventListener('pointerup', u, true); };
  function begin(e) {
    if (e.button) return; e.preventDefault(); root.activeElement?.blur();
    if (tool === 'pick') return pipette(e);
    if (tool === 'fill') { const x = solid(e); if (x === document.body) { doc().page[e.altKey ? 'color' : 'background'] = ink; doc().clear = walls(); PZ.apply(); return commit(); } select(x); set(e.altKey ? 'color' : 'background', ink); return commit(); }
    if (tool === 'erase') { const wipe = v => { const x = solid(v); if (x !== document.body) { select(x); own() ? remove() : (set('~hide', 1), el = sel = null); } }; wipe(e); return drag(e, (a, b, v) => { if (solid(v).closest('pz-layer')) wipe(v); }, commit); }
    if (tool === 'brush') return paint(e);
    if (tool === 'text') { const x = solid(e); if (wordy(x)) return write(x); put({ type: 'text', text: 'Write something here' }, { left: px(e.pageX), top: px(e.pageY), color: ink, 'font-size': '32px', 'font-weight': '700', 'white-space': 'pre-wrap', 'font-family': 'system-ui, sans-serif' }); setTool('move'); return write(el); }
    if (tool === 'emoji') { const l = ['⭐', '🔥', '💖', '👀', '🚀', '🎉', '👑', '🌈', '😎', '🐸', '⚡', '🍕'], m = h('div.g', { style: `left:${Math.min(e.clientX, innerWidth - 250)}px;top:${Math.min(e.clientY, innerHeight - 110)}px;padding:8px;display:grid;grid-template-columns:repeat(6,1fr)` }, l.map(x => h('button', { style: 'font-size:22px;padding:4px 6px', onclick: () => { m.remove(); put({ type: 'emoji', text: x }, { left: px(e.pageX - 32), top: px(e.pageY - 40), 'font-size': '64px', 'line-height': '1.2' }); setTool('move'); } }, x))); return root.append(m); }
    if (['rect', 'oval', 'link', 'image'].includes(tool)) {
      const t = tool; let w = 0, hh = 0; mk.style.display = 'block'; const show = () => Object.assign(mk.style, { left: Math.min(e.clientX, e.clientX + w) + 'px', top: Math.min(e.clientY, e.clientY + hh) + 'px', width: Math.abs(w) + 'px', height: Math.abs(hh) + 'px', borderRadius: t === 'oval' ? '50%' : '0' }); show();
      return drag(e, (x, y, v) => { w = x; hh = v.shiftKey ? Math.sign(y || 1) * Math.abs(x) : y; show(); }, () => {
        mk.style.display = 'none'; const tiny = Math.abs(w) < 8 && Math.abs(hh) < 8, W = tiny ? (t === 'link' ? 170 : 220) : Math.abs(w), H = tiny ? (t === 'link' ? 52 : 160) : Math.abs(hh), pos = { left: px(e.pageX + Math.min(0, w)), top: px(e.pageY + Math.min(0, hh)), width: px(W), height: px(H) }; setTool('move');
        if (t === 'image') return image((u, iw, ih) => put({ type: 'image', src: u }, { ...pos, height: px(tiny ? W * ih / iw : H), 'object-fit': 'cover' }));
        put(t === 'link' ? { type: 'link', text: 'Click here', href: '' } : { type: t }, { ...pos, background: ink, ...(t === 'oval' ? { 'border-radius': '50%' } : t === 'link' ? { 'border-radius': '99px', color: '#ffffff', display: 'grid', 'place-items': 'center', 'text-decoration': 'none', font: '700 17px system-ui, sans-serif' } : {}) });
      });
    }
    // move
    const x = solid(e); if (x === document.body) return select(null); if (!el || !(similar && x.matches(sel))) { if (x !== el) select(x); }
    const X = get('~x') || 0, Y = get('~y') || 0; let moved = false;
    drag(e, (dx, dy, v) => { if (!moved && Math.hypot(dx, dy) < 4) return; if (!moved) { moved = true; if (comp('display') === 'inline') set('display', 'inline-block'); } if (v.shiftKey) Math.abs(dx) > Math.abs(dy) ? dy = 0 : dx = 0; const o = st(); o['~x'] = Math.round(X + dx); o['~y'] = Math.round(Y + dy); PZ.apply(); }, () => { if (moved) commit(); });
  }
  function handle(e, k) {
    e.preventDefault(); e.stopPropagation(); const r0 = el.getBoundingClientRect(), W = el.offsetWidth || r0.width, H = el.offsetHeight || r0.height, X = get('~x') || 0, Y = get('~y') || 0, rot = get('~rot') || 0, cx = r0.x + r0.width / 2, cy = r0.y + r0.height / 2, a0 = Math.atan2(e.clientY - cy, e.clientX - cx);
    if (k === 'rot') return drag(e, (x, y, v) => { let a = rot + (Math.atan2(v.clientY - cy, v.clientX - cx) - a0) * 57.2958; if (v.shiftKey) a = Math.round(a / 15) * 15; set('~rot', Math.round(((a + 540) % 360) - 180)); }, commit);
    const c = Math.cos(-rot / 57.2958), s = Math.sin(-rot / 57.2958);
    drag(e, (dx, dy, v) => { const lx = dx * c - dy * s, ly = dx * s + dy * c; let w = W + (k.includes('e') ? lx : k.includes('w') ? -lx : 0), hh = H + (k.includes('s') ? ly : k.includes('n') ? -ly : 0); if (v.shiftKey && k.length === 2) hh = w * H / W; w = Math.max(8, w); hh = Math.max(8, hh); const o = st(); if (comp('display') === 'inline') o.display = 'inline-block'; if (/[ew]/.test(k)) { o.width = px(w); o['max-width'] = 'none'; o['min-width'] = '0'; } if (/[ns]/.test(k)) { o.height = px(hh); o['max-height'] = 'none'; o['min-height'] = '0'; } o['box-sizing'] = 'border-box'; if (k.includes('w')) o['~x'] = Math.round(X + W - w); if (k.includes('n')) o['~y'] = Math.round(Y + H - hh); PZ.apply(); }, commit);
  }
  function paint(e) {
    ink2d.width = innerWidth; ink2d.height = innerHeight; const x = ink2d.getContext('2d'); Object.assign(x, { strokeStyle: ink, lineWidth: size, lineCap: 'round', lineJoin: 'round' }); const p = [[e.pageX, e.pageY]], sx = scrollX, sy = scrollY; x.beginPath(); x.moveTo(e.clientX, e.clientY); x.lineTo(e.clientX + .1, e.clientY); x.stroke();
    const add = v => { const [a, b] = p.at(-1); if (Math.hypot(v.pageX - a, v.pageY - b) < 2) return; p.push([v.pageX, v.pageY]); x.beginPath(); x.moveTo(a - sx, b - sy); x.lineTo(v.pageX - sx, v.pageY - sy); x.stroke(); };
    drag(e, (a, b, v) => (v.getCoalescedEvents?.() || [v]).forEach(add), () => {
      const m = size / 2 + 1, l = Math.min(...p.map(q => q[0])) - m, t = Math.min(...p.map(q => q[1])) - m, w = Math.max(...p.map(q => q[0])) + m - l, hh = Math.max(...p.map(q => q[1])) + m - t, f = p.map(([a, b]) => [Math.round((a - l) * 10) / 10, Math.round((b - t) * 10) / 10]);
      let d = `M${f[0]}`; for (let i = 1; i < f.length - 1; i++) d += `Q${f[i]} ${(f[i][0] + f[i + 1][0]) / 2},${(f[i][1] + f[i + 1][1]) / 2}`; d += `L${f.at(-1)}`; if (f.length === 1) d += 'l.1 0';
      ink2d.width = 0; const id = newId(); doc().add.push({ id, type: 'draw', d, color: ink, size, box: `0 0 ${Math.ceil(w)} ${Math.ceil(hh)}` }); doc().css['#' + id] = { position: 'absolute', left: px(l), top: px(t), width: Math.ceil(w) + 'px', height: Math.ceil(hh) + 'px', overflow: 'visible' }; PZ.apply(); PZ.watch(); commit();
    });
  }
  stage.addEventListener('pointerdown', begin); stage.addEventListener('dblclick', e => { const x = solid(e); if (tool === 'move' && x !== document.body && !/^(rect|oval|draw|image)$/.test(x.getAttribute('data-pz'))) write(x); });
  box.addEventListener('pointerdown', e => { const k = e.target.dataset?.h; if (k) handle(e, k); });
  let mouse = null; stage.addEventListener('pointermove', e => { mouse = e; }); stage.addEventListener('pointerleave', () => { mouse = null; });
  const show = (n, r) => Object.assign(n.style, { display: 'block', left: r.x + 'px', top: r.y + 'px', width: r.width + 'px', height: r.height + 'px' });
  function frame() {
    if (!PZ.close) return; requestAnimationFrame(frame); if (el && !el.isConnected) reselect();
    if (el && !busy) { const r = el.getBoundingClientRect(), rot = get('~rot') || 0, w = el.offsetWidth || r.width, hh = el.offsetHeight || r.height, k = (get('~scale') ?? 100) / 100; show(box, rot ? { x: r.x + r.width / 2 - w * k / 2, y: r.y + r.height / 2 - hh * k / 2, width: w * k, height: hh * k } : r); box.style.rotate = rot + 'deg'; box.querySelector('b').textContent = `${Math.round(r.width)} × ${Math.round(r.height)}`; } else box.style.display = 'none';
    const x = mouse && !mouse.buttons && !['brush', 'rect', 'oval', 'link', 'image', 'pick'].includes(tool) ? solid(mouse) : null; x && x !== el && x !== document.body && !busy ? show(hover, x.getBoundingClientRect()) : hover.style.display = 'none';
  }

  // ---- drawing the shell
  function setTool(t) { tool = t; draw(); }
  const ICON = { undo: 'M9 7L4 12l5 5M4 12h10a6 6 0 0 1 0 12', redo: 'M15 7l5 5-5 5M20 12H10a6 6 0 0 0 0 12', eye: 'M3 12c4-7 14-7 18 0-4 7-14 7-18 0zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5' };
  function draw() {
    stage.style.setProperty('--cur', { move: 'default', text: 'text', brush: 'crosshair', erase: 'not-allowed', fill: 'cell' }[tool] || 'crosshair');
    tools.replaceChildren(...Object.entries(TOOLS).map(([k, [n, d]]) => h('button.ic' + (k === tool ? '.on' : ''), { title: n, 'aria-label': n, onclick: () => setTool(k) }, svg(d))), h('input', { type: 'color', value: ink, title: 'Paint color', style: 'width:36px;height:32px', oninput: e => ink = e.target.value }));
    top.replaceChildren(h('button.ic', { title: 'Undo (Ctrl+Z)', disabled: !past[at - 1], onclick: () => travel(-1) }, svg(ICON.undo)), h('button.ic', { title: 'Redo (Ctrl+Shift+Z)', disabled: !past[at + 1], onclick: () => travel(1) }, svg(ICON.redo)), h('button.ic' + (compare ? '.on' : ''), { title: 'Show the original', onclick: () => { compare = !compare; PZ.sheet.disabled = compare; const l = q1('pz-layer'); if (l) l.style.visibility = compare ? 'hidden' : ''; draw(); } }, svg(ICON.eye)), h('hr'),
      tool === 'brush' ? h('label', { style: 'display:flex;gap:8px;align-items:center;padding:0 8px' }, 'Brush', h('input', { type: 'range', min: 1, max: 80, value: size, style: 'width:110px', oninput: e => size = +e.target.value })) : '',
      h('select', { title: 'Where does it apply?', style: 'width:auto', onchange: e => { scope = e.target.value; reselect(); draw(); } }, h('option', { value: '*', selected: scope === '*' }, T`Whole site (${location.host})`), h('option', { value: location.pathname, selected: scope !== '*' }, 'Only this page')), h('hr'),
      btn('Undo everything', () => { if (!confirm(tr('Delete every change on this website?'))) return; const own = PZ.docs().some(d => d.replace), old = clone(PZ.site); PZ.site = {}; restore(old); el = sel = null; PZ.apply(); commit(); if (own) save({ reopen: true }); draw(); }), btn('Done', () => PZ.close(), { className: 'go' }));
    const y = panel.querySelector('#body')?.scrollTop || 0;
    panel.replaceChildren(h('div#tabs', null, Object.entries({ el: 'Element', page: 'Page', layers: 'Layers' }).map(([k, n]) => btn(n, () => { tab = k; draw(); }, { className: k === tab ? 'on' : '' }))), h('div#body', null, tab === 'el' ? elementPanel() : tab === 'page' ? pagePanel() : layersPanel())); panel.querySelector('#body').scrollTop = y;
  }
  const typing = () => busy || /^(INPUT|TEXTAREA|SELECT)$/.test(root.activeElement?.tagName) && !/range|color/.test(root.activeElement.type);
  const keys = e => {
    if (e.type !== 'keydown' || typing()) { e.stopImmediatePropagation(); if (busy && e.type === 'keydown' && (e.key === 'Escape' || e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); document.activeElement.blur(); } return; }
    e.stopImmediatePropagation(); const k = e.key.toLowerCase(), c = e.ctrlKey || e.metaKey; let ok = true;
    if (k === 'tab') { const v = tools.hidden = !tools.hidden; panel.hidden = v; } else if (c && k === 'z') travel(e.shiftKey ? 1 : -1); else if (c && k === 'y') travel(1); else if (c && k === 'd' && el) dup(); else if (c) return; else if (k === 'escape') el ? select(null) : tool !== 'move' ? setTool('move') : PZ.close(); else if ((k === 'delete' || k === 'backspace') && el) remove(); else if (k.startsWith('arrow') && el) { const n = e.shiftKey ? 10 : 1, x = k === 'arrowleft' ? -n : k === 'arrowright' ? n : 0, y = k === 'arrowup' ? -n : k === 'arrowdown' ? n : 0; set('~x', (get('~x') || 0) + x); set('~y', (get('~y') || 0) + y); nudged(); } else { const t = Object.keys(TOOLS).find(t => TOOLS[t][2] === k); t ? setTool(t) : ok = false; }
    if (ok) e.preventDefault();
  };
  let nt; const nudged = () => { clearTimeout(nt); nt = setTimeout(commit, 400); };
  for (const t of ['keydown', 'keypress', 'keyup']) addEventListener(t, keys, true);
  document.documentElement.append(host); host.showPopover?.(); PZ.close = () => { if (busy) document.activeElement?.blur(); PZ.sheet.disabled = false; PZ.close = null; for (const t of ['keydown', 'keypress', 'keyup']) removeEventListener(t, keys, true); host.remove(); const l = q1('pz-layer'); if (l) l.style.visibility = ''; PZ.site = tidy(); send({ t: 'closed' }); };
  doc(); PZ.apply(); draw(); frame(); send({ t: 'opened' });
};
