// Runs in the tab of a common room, in an isolated world: reports what the user does and shows what the others do.
// It never clicks or types for anybody; keys, texts and page contents are not sent.
globalThis.PZR ??= (() => {
  const off = new AbortController(), on = (t, f) => addEventListener(t, f, { capture: true, passive: true, signal: off.signal }), num = (v, a, b) => typeof v === 'number' && v >= a && v <= b;
  const say = d => globalThis.pzSend?.(JSON.stringify({ t: 'room', d })), where = () => location.host + location.pathname + (new URLSearchParams(location.search).get('v') || '');
  const every = (ms, f) => { let t = 0, next; return e => { clearTimeout(next); const w = t + ms - Date.now(), run = () => { t = Date.now(); f(e); }; w <= 0 ? run() : next = setTimeout(run, w); }; };
  let input = 0, want = null;

  // a place on the page that survives another window size: the element, and where inside it
  const spot = e => {
    const el = e.target instanceof Element ? e.target : document.documentElement, r = el.getBoundingClientRect(), a = []; let n = el;
    for (; n.parentElement && !n.id && a.length < 50; n = n.parentElement) a.unshift([...n.parentElement.children].indexOf(n));
    return { p: where(), a: [n.id || '', ...a], x: (e.clientX - r.x) / (r.width || 1), y: (e.clientY - r.y) / (r.height || 1) };
  };
  const place = d => {
    if (!Array.isArray(d.a) || d.a.length > 60 || !num(d.x, -1, 2) || !num(d.y, -1, 2)) return; let el = d.a[0] ? document.getElementById(String(d.a[0])) : document.documentElement;
    for (const i of d.a.slice(1)) el = el?.children[i]; if (!el) return; const r = el.getBoundingClientRect(); return [r.x + d.x * r.width + scrollX, r.y + d.y * r.height + scrollY];
  };

  // ---- what the others do
  const host = document.createElement('pz-room'), root = host.attachShadow({ mode: 'closed' }), css = new CSSStyleSheet(), mice = new Map();
  css.replaceSync(`:host{all:initial;position:absolute;top:0;left:0;width:0;height:0;z-index:2147483600;pointer-events:none}
    div{position:absolute;top:0;left:0;transition:transform .14s linear,opacity .4s;filter:drop-shadow(0 2px 5px #0006);pointer-events:none} svg{display:block;width:22px;height:22px}
    b{position:absolute;left:16px;top:18px;padding:3px 9px;border-radius:99px;font:600 12px system-ui,sans-serif;color:#fff;white-space:nowrap;text-shadow:0 1px 2px #0009} i{position:absolute;width:44px;height:44px;margin:-22px;border-radius:50%;border:3px solid}`);
  root.adoptedStyleSheets = [css];
  const paint = f => { if (!host.isConnected) document.documentElement?.append(host); f(); };
  function mouse(d) {
    const at = place(d); if (!at) return; let m = mice.get(d.id);
    if (!m) { // built without innerHTML, which some pages forbid
      const NS = 'http://www.w3.org/2000/svg', el = document.createElement('div'), s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path'), b = document.createElement('b');
      s.setAttribute('viewBox', '0 0 22 22'); p.setAttribute('d', 'M2 2l6.5 17 2.7-7.3L18.500 9z'); p.setAttribute('stroke', '#fff'); p.setAttribute('stroke-width', '1.6'); p.setAttribute('stroke-linejoin', 'round'); s.append(p); el.append(s, b); mice.set(d.id, m = { el, p, b }); root.append(el);
    }
    m.p.setAttribute('fill', d.color); m.b.style.background = d.color; m.b.textContent = d.name; m.el.style.transform = `translate(${at[0]}px,${at[1]}px)`; m.el.style.opacity = 1; clearTimeout(m.t); m.t = setTimeout(() => m.el.style.opacity = 0, 9000);
    if (d.k === 'clk') { const i = document.createElement('i'); i.style.cssText = `left:${at[0]}px;top:${at[1]}px;border-color:${d.color}`; root.append(i); i.animate([{ transform: 'scale(.2)', opacity: 1 }, { transform: 'scale(1.3)', opacity: 0 }], 650).onfinish = () => i.remove(); }
  }

  // ---- the video everybody watches
  const video = () => [...document.querySelectorAll('video')].filter(v => v.readyState && v.offsetWidth > 200).sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight)[0], ad = () => !!document.querySelector('.ad-showing');
  const now = v => ({ k: 'vid', p: where(), stop: v.paused, at: v.currentTime, rate: v.playbackRate });
  function watch(d) {
    const v = video(); if (!v || ad() || !num(d.at, 0, 1e6) || !num(d.rate, .1, 16)) return; want = { ...d, when: Date.now() };
    if (v.playbackRate !== d.rate) v.playbackRate = d.rate; if (Number.isFinite(v.duration) && Math.abs(v.currentTime - d.at) > (d.tick ? 2.5 : 1)) v.currentTime = Math.min(d.at, v.duration);
    if (d.stop && !v.paused) v.pause(); else if (!d.stop && v.paused && !v.ended) v.play().catch(() => {});
  }
  const changed = e => {
    const v = e.target; if (Date.now() - input > 1500 || v !== video() || ad()) return; // only what a person did here, never the page itself
    if (want && Date.now() - want.when < 2000 && v.paused === want.stop && v.playbackRate === want.rate && Math.abs(v.currentTime - want.at) < 2.5) return; say(now(v));
  };
  for (const t of ['play', 'pause', 'seeked', 'ratechange']) on(t, changed);
  const beat = setInterval(() => { const v = video(); if (v && !ad() && !v.ended) say({ ...now(v), tick: 1 }); }, 5000);

  // ---- what this user does
  const act = every(400, () => say({ k: 'act' })), touched = e => { if (e.isTrusted) { input = Date.now(); act(); } };
  for (const t of ['pointerdown', 'keydown']) on(t, touched); for (const t of ['wheel', 'touchmove']) on(t, e => { if (e.isTrusted) input = Date.now(); });
  const move = every(130, e => say({ k: 'cur', ...spot(e) })); on('pointermove', e => { if (e.isTrusted) { if (e.buttons) input = Date.now(); move(e); } }); on('pointerdown', e => { if (e.isTrusted) say({ k: 'clk', ...spot(e) }); });
  on('scroll', every(160, e => { if (e.target === document && Date.now() - input < 900) say({ k: 'scr', p: where(), y: scrollY / document.documentElement.scrollHeight }); }));

  const hello = () => { if (off.signal.aborted) return; globalThis.pzSend ? say({ k: 'up' }) : setTimeout(hello, 60); }; hello();
  return {
    on(d) {
      if (d.k === 'gone') { mice.get(d.id)?.el.remove(); return mice.delete(d.id); } if (d.p !== where()) return;
      if (d.k === 'cur' || d.k === 'clk') paint(() => mouse(d)); else if (d.k === 'vid') watch(d); else if (d.k === 'scr' && num(d.y, 0, 1)) scrollTo({ top: d.y * document.documentElement.scrollHeight, behavior: 'smooth' });
    },
    stop() { off.abort(); clearInterval(beat); host.remove(); delete globalThis.PZR; },
  };
})();
