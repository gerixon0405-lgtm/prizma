// Applies saved edits to a page. Runs in an isolated world before the page's own code.
// site = { "*": doc, "/path": doc }, doc = { css: {selector: {prop: value, "~x": helper}}, page, text, src, add, clear, look, custom, replace }
globalThis.PZ ??= (() => {
  const sheet = new CSSStyleSheet(), PZ = { site: {}, sheet };
  const FX = { blur: v => `blur(${v}px)`, bright: v => `brightness(${v}%)`, contrast: v => `contrast(${v}%)`, sat: v => `saturate(${v}%)`, hue: v => `hue-rotate(${v}deg)`, gray: v => `grayscale(${v}%)`, sepia: v => `sepia(${v}%)`, inv: v => `invert(${v}%)` };
  const KEYS = `@keyframes pz-float{50%{transform:translateY(-14px)}}@keyframes pz-pulse{50%{transform:scale(1.08)}}@keyframes pz-spin{to{transform:rotate(1turn)}}@keyframes pz-shake{20%{transform:rotate(-4deg)}40%{transform:rotate(4deg)}60%{transform:rotate(-2deg)}80%{transform:rotate(2deg)}}@keyframes pz-rainbow{to{filter:hue-rotate(1turn)}}@keyframes pz-glow{50%{box-shadow:0 0 34px 6px var(--pzc,#8ab4ff)}}@keyframes pz-bounce{30%{transform:translateY(-22px) scale(.97,1.04)}55%{transform:none}70%{transform:translateY(-8px)}}`;
  const LOOKS = {
    neon: `*{border-color:#2f2b5c!important}html,body{background:#07060f!important}body *{color:#cfe9ff!important}body :is(div,section,main,article,header,nav,aside,footer,ul,li,table,tr,td,form){background-color:transparent!important}h1,h2,h3,h4{color:#ff4fd8!important;text-shadow:0 0 12px #ff4fd8aa!important}a,a *{color:#3df5ff!important;text-shadow:0 0 8px #3df5ff66!important}button,input,select,textarea{background:#120f24!important;border:1px solid #3df5ff!important;border-radius:9px!important;box-shadow:0 0 12px #3df5ff44!important}`,
    glass: `html,body{background:radial-gradient(circle at 12% 8%,#4a5cff,transparent 50%),radial-gradient(circle at 92% 18%,#d13aa1,transparent 48%),radial-gradient(circle at 40% 100%,#0fa3b1,transparent 55%),#0b0d1a fixed!important}body *{color:#f2f4ff!important;border-color:#ffffff2e!important}body :is(div,section,main,ul,li,table,tr,td,form){background-color:transparent!important}body :is(header,nav,aside,article,footer,button,input,select,textarea){background:#ffffff1c!important;backdrop-filter:blur(16px) saturate(170%)!important;border-radius:16px!important;box-shadow:inset 0 1px 1px #ffffff70,0 8px 30px #0004!important}a,a *{color:#b9ccff!important}`,
    retro: `html,body{background:#008080!important}body *{font-family:"MS Sans Serif",Tahoma,sans-serif!important;border-radius:0!important;box-shadow:none!important;text-shadow:none!important}body :is(header,nav,aside,article,footer,section){background:#c0c0c0!important;color:#000!important;border:2px outset #fff!important}button,input,select{background:#c0c0c0!important;border:2px outset #fff!important;color:#000!important}h1,h2{background:linear-gradient(90deg,navy,#1084d0)!important;color:#fff!important;padding:4px 8px!important}`,
    paper: `html,body{background:#f6f0e1!important}body *{font-family:Georgia,"Noto Serif",serif!important;color:#3a2f20!important;border-color:#cbb994!important}body :is(div,section,main,article,header,nav,aside,footer,ul,li,table,tr,td){background-color:transparent!important}a,a *{color:#8a3b12!important}img{filter:sepia(.35)!important;border-radius:3px!important}`,
    comic: `body *{font-family:"Comic Neue","Comic Sans MS",cursive!important}html,body{background:#fff36b radial-gradient(#ff9d00 22%,transparent 24%) 0 0/16px 16px!important}body :is(article,header,nav,aside,footer,button,input){background:#fff!important;border:3px solid #111!important;border-radius:18px 14px 20px 13px!important;box-shadow:5px 5px 0 #111!important}h1,h2,h3{color:#e3192c!important;-webkit-text-stroke:.6px #111!important;transform:rotate(-1deg)}`,
  };
  const bang = v => `${v}!important;`;
  function rule(sel, o) {
    const g = k => o['~' + k]; let c = '';
    for (const k in o) if (k[0] !== '~') c += `${k}:${bang(o[k])}`;
    if (g('x') || g('y')) c += `translate:${bang(`${g('x') || 0}px ${g('y') || 0}px`)}`;
    if (g('rot')) c += `rotate:${bang(g('rot') + 'deg')}`; if (g('scale') != null && g('scale') !== 100) c += `scale:${bang(g('scale') / 100)}`;
    const fx = Object.keys(FX).filter(k => g(k) != null).map(k => FX[k](g(k))).join(' '); if (fx) c += `filter:${bang(fx)}`;
    if (g('shb') != null || g('shy') != null) c += `box-shadow:${bang(`${g('shx') || 0}px ${g('shy') || 0}px ${g('shb') || 0}px ${g('shs') || 0}px ${g('shc') || '#0008'}`)}`;
    if (g('tsb') != null) c += `text-shadow:${bang(`${g('tsx') || 0}px ${g('tsy') || 0}px ${g('tsb')}px ${g('tsc') || '#000a'}`)}`;
    if (g('glass')) c += `background:${bang('linear-gradient(160deg,#ffffff40,#ffffff12 60%,#ffffff2b)')}backdrop-filter:${bang('blur(14px) saturate(170%)')}border:${bang('1px solid #ffffff59')}box-shadow:${bang('inset 0 1px 1px #ffffff99,0 10px 34px #0004')}`;
    if (g('anim')) c += `animation:${bang(`pz-${g('anim')} ${g('dur') || 3}s ${/spin|rainbow/.test(g('anim')) ? 'linear' : 'ease-in-out'} infinite`)}`;
    if (g('hide')) c += 'display:none!important;';
    return c ? `${sel}{${c}}` : '';
  }
  const css = d => [d.look && LOOKS[d.look], d.page && rule('html', d.page) + (d.page.background ? 'body{background:transparent!important}' : ''), ...(d.clear || []).map(s => `${s}{background:transparent!important}`), ...Object.entries(d.css || {}).map(([s, o]) => rule(s, o)), d.custom].filter(Boolean).join('\n');
  PZ.docs = () => [PZ.site['*'], PZ.site[location.pathname]].filter(Boolean);
  PZ.words = el => { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), r = []; while (w.nextNode()) if (w.currentNode.data.trim()) r.push(w.currentNode); return r; };
  const all = s => { try { return document.querySelectorAll(s); } catch { return []; } };
  const safeUrl = u => /^(https?:|data:image\/|\/)/i.test(u || '') ? u : '';

  function build(a) { // an element the user drew
    const e = a.type === 'draw' ? document.createElementNS('http://www.w3.org/2000/svg', 'svg') : document.createElement(a.type === 'image' ? 'img' : a.type === 'link' ? 'a' : 'div');
    e.id = a.id; e.setAttribute('data-pz', a.type);
    if (a.type === 'draw') { const p = document.createElementNS(e.namespaceURI, 'path'); e.setAttribute('viewBox', a.box); e.setAttribute('preserveAspectRatio', 'none'); for (const [k, v] of Object.entries({ d: a.d, fill: 'none', stroke: a.color, 'stroke-width': a.size, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) p.setAttribute(k, v); e.append(p); }
    if (a.type === 'image') e.src = safeUrl(a.src); if (a.type === 'link') { e.href = safeUrl(a.href) || '#'; } if (a.text != null) e.textContent = a.text;
    return e;
  }
  let seen = '';
  PZ.apply = () => {
    const docs = PZ.docs(), text = KEYS + docs.map(css).join('\n');
    if (text !== seen) { seen = text; sheet.replaceSync(text); }
    if (!document.adoptedStyleSheets.includes(sheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    if (!document.body) return;
    const add = docs.flatMap(d => d.add || []); let layer = document.querySelector('pz-layer');
    if (add.length || layer) {
      if (!layer) { layer = document.createElement('pz-layer'); layer.style.cssText = 'position:absolute;top:0;left:0;width:0;height:0;z-index:2147483000;display:block'; document.documentElement.append(layer); }
      const ids = new Set(add.map(a => a.id)); for (const e of [...layer.children]) if (!ids.has(e.id)) e.remove();
      for (const a of add) { const k = JSON.stringify(a), old = layer.querySelector('#' + a.id); if (old?.pzKey === k) continue; const e = build(a); e.pzKey = k; old ? old.replaceWith(e) : layer.append(e); }
    }
    for (const d of docs) {
      for (const [s, t] of Object.entries(d.text || {})) for (const el of all(s)) {
        if (el.isContentEditable) continue;
        if (t.all != null) { if (el.textContent !== t.all) el.textContent = t.all; } else { const w = PZ.words(el); for (const i in t) if (w[i] && w[i].data !== t[i]) w[i].data = t[i]; }
      }
      for (const [s, u] of Object.entries(d.src || {})) for (const el of all(s)) if (el.src !== u && safeUrl(u)) { el.removeAttribute('srcset'); el.closest('picture')?.querySelectorAll('source').forEach(x => x.remove()); el.src = u; }
    }
  };
  /** The user's own page instead of the site's. Scripts and inline handlers are dropped. */
  function takeOver(html) {
    document.open(); document.close(); // drops the site's page before it loads, and unlike stop() still lets ours paint
    const d = new DOMParser().parseFromString(html, 'text/html'), own = new CSSStyleSheet();
    own.replaceSync([...d.querySelectorAll('style')].map(e => e.textContent).join('\n')); // a site's CSP may forbid <style>, never this
    d.querySelectorAll('script,style,iframe,object,embed,base,meta[http-equiv],animate,set').forEach(e => e.remove());
    for (const e of d.querySelectorAll('*')) for (const a of [...e.attributes]) if (/^on/i.test(a.name) || /^javascript:/i.test(a.value.replace(/[\0-\x20]/g, ''))) e.removeAttribute(a.name);
    document.documentElement.replaceChildren(document.importNode(d.head, true), document.importNode(d.body, true));
    for (const e of document.querySelectorAll('[style]')) e.style.cssText = e.getAttribute('style');
    document.adoptedStyleSheets = [own];
  }
  let timer = 0;
  PZ.watch = () => { if (PZ.obs) return; PZ.obs = new MutationObserver(() => { timer ||= setTimeout(() => { timer = 0; PZ.apply(); }, 60); }); PZ.obs.observe(document, { childList: true, subtree: true, characterData: true }); };
  PZ.start = site => {
    if (!site) return; PZ.site = site; const own = PZ.docs().find(d => d.replace); if (own) takeOver(own.replace); PZ.apply();
    // pure CSS edits need no watching; text, images and drawings do, because pages rebuild themselves
    if (PZ.docs().length && (location.pathname in site || Object.values(site).some(d => ['text', 'src', 'add'].some(k => d[k] && Object.keys(d[k]).length)))) PZ.watch(); else addEventListener('DOMContentLoaded', PZ.apply);
    globalThis.navigation?.addEventListener('navigatesuccess', PZ.apply);
  };
  return PZ;
})();
