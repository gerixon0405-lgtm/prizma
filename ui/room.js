// Runs in the tab a room watches together, in an isolated world: tells where the owner's mouse is, and shows where the others point.
// All places are fractions of the visible page, which is exactly the picture the others see.
globalThis.PZR ??= (() => {
  const off = new AbortController(), on = (t, f, o) => addEventListener(t, f, { capture: true, passive: true, signal: off.signal, ...o });
  const say = d => globalThis.pzSend?.(JSON.stringify({ t: 'room', d })), at = e => ({ x: +(e.clientX / innerWidth).toFixed(4), y: +(e.clientY / innerHeight).toFixed(4) });
  const every = (ms, f) => { let t = 0, next; return e => { clearTimeout(next); const w = t + ms - Date.now(), run = () => { t = Date.now(); f(e); }; w <= 0 ? run() : next = setTimeout(run, w); }; };

  const host = document.createElement('pz-room'), root = host.attachShadow({ mode: 'closed' }), css = new CSSStyleSheet(), marks = new Map(); host.popover = 'manual'; // the top layer: above dialogs and full screen videos too
  css.replaceSync(`:host{all:initial;position:fixed!important;inset:0!important;width:100%!important;height:100%!important;margin:0!important;padding:0!important;border:0!important;background:none!important;overflow:hidden!important;pointer-events:none!important}
    div{position:absolute;width:0;height:0;transition:left .06s linear,top .06s linear,opacity .4s} div::before{content:"";position:absolute;width:30px;height:30px;margin:-17px;border-radius:50%;border:2px solid var(--c);background:color-mix(in srgb,var(--c) 22%,transparent);box-shadow:0 0 14px var(--c)}
    b{position:absolute;left:16px;top:14px;padding:3px 9px;border-radius:99px;background:var(--c);font:600 12px system-ui,sans-serif;color:#fff;white-space:nowrap;text-shadow:0 1px 2px #0009;box-shadow:0 2px 6px #0005} i{position:absolute;width:60px;height:60px;margin:-30px;border-radius:50%;border:4px solid var(--c)}`);
  root.adoptedStyleSheets = [css];
  const top = () => { if (!document.documentElement) return; if (!host.isConnected) document.documentElement.append(host); try { host.hidePopover(); host.showPopover(); } catch {} };

  const size = () => say({ k: 'size', w: innerWidth, h: innerHeight }), vids = () => say({ k: 'vid', on: [...document.querySelectorAll('video')].some(v => !v.paused && v.offsetWidth > 260) });
  on('pointermove', every(30, e => say({ k: 'cur', ...at(e) }))); on('pointerdown', e => say({ k: 'down', ...at(e) })); on('resize', size); on('fullscreenchange', () => { if (marks.size) top(); });
  for (const t of ['play', 'pause', 'ended']) on(t, vids);
  const hello = () => { if (off.signal.aborted) return; if (!globalThis.pzSend) return setTimeout(hello, 60); say({ k: 'up' }); size(); vids(); }; hello();
  return {
    on(d) {
      let m = marks.get(d.id); if (d.k === 'gone') { m?.el.remove(); return marks.delete(d.id); }
      if (!m) { const el = document.createElement('div'), b = document.createElement('b'); el.append(b); root.append(el); marks.set(d.id, m = { el, b }); top(); } if (!host.isConnected) top();
      m.b.textContent = d.name; m.el.style.cssText = `--c:${d.color};left:${d.x * 100}%;top:${d.y * 100}%`; clearTimeout(m.t); m.t = setTimeout(() => m.el.style.opacity = 0, 8000);
      if (d.k === 'down') { const i = document.createElement('i'); m.el.append(i); i.animate([{ transform: 'scale(.2)', opacity: 1 }, { transform: 'scale(1.2)', opacity: 0 }], 600).onfinish = () => i.remove(); }
    },
    stop() { off.abort(); host.remove(); delete globalThis.PZR; },
  };
})();
