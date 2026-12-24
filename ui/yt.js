(css, look, id) => {
  // How YouTube looks under the Goryon theme and in the browser's own glass: { kind, dark, vars, wall }. The browser calls it again when something changes.
  if (globalThis.PZ.look) return globalThis.PZ.look(look);
  if (!look || document.documentElement?.tagName === 'svg') return;
  const inner = top !== self, vars = new CSSStyleSheet(), glass = new CSSStyleSheet(), bar = new CSSStyleSheet(), wall = document.createElement('pz-wall'); glass.replaceSync(css);
  let own; // YouTube's own choice between dark and light, for when the look is turned off

  // text colours hang on these attributes under names that change with every release, so the attributes are what has to be right
  const MODES = ['dark', 'light'], mode = on => MODES.forEach((a, i) => document.documentElement.toggleAttribute(a, on[i]));
  const dark = () => {
    if (!look) return; document.querySelector('ytd-masthead, yt-live-chat-app')?.toggleAttribute('dark', look.dark); // these switch by themselves too
    const is = MODES.map(a => document.documentElement.hasAttribute(a)); if (is[0] !== look.dark || is[1] === look.dark) { own = is; mode([look.dark, !look.dark]); }
  };
  function place() { // the page's piece of the browser's wallpaper, in the same place and size as if the page were transparent
    const w = look?.wall; if (!w || inner) return wall.remove();
    const at = w.side?.id === id ? w.side : w, k = w.k / devicePixelRatio, px = n => n.toFixed(1) + 'px';
    const from = dx => w.bg ? `background:${w.bg};background-size:${px(w.w * k)} ${px(w.h * k)};background-position:${px(-at.x * k - dx)} ${px(-at.y * k)}`
      : `background:${w.blobs.map(([x, y, r], i) => `radial-gradient(circle ${px(r * k)} at ${px((x - at.x) * k - dx)} ${px((y - at.y) * k)},color-mix(in srgb,var(--pz-b${i + 1}) 80%,transparent),transparent)`).reverse()},var(--pz-b0)`;
    wall.style.cssText = 'all:initial;position:fixed;inset:0;z-index:-1;pointer-events:none;contain:strict;' + (w.bg ? `background:${w.bg};background-origin:border-box;inset:auto;left:${px(-at.x * k)};top:${px(-at.y * k)};width:${px(w.w * k)};height:${px(w.h * k)}` : from(0));
    bar.replaceSync(`body::-webkit-scrollbar-track:vertical{${from(document.documentElement.clientWidth).replace(/;|$/g, '!important;')}}`); // the scrollbar stands beside the wall, not over it
    if (!wall.isConnected) document.documentElement.append(wall);
  }
  globalThis.PZ.look = l => {
    look = l; if (!l && own) mode(own); const on = l?.kind === 'glass';
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => ![vars, glass, bar].includes(s)).concat(on ? [vars, glass, bar] : []);
    if (on) vars.replaceSync(`:root{color-scheme:${l.dark ? 'dark' : 'light'};${Object.entries(l.vars).map(([k, v]) => `${k}:${v}`).join(';')}}`);
    if (document.documentElement) { dark(); place(); }
  };
  // only for the app itself: on YouTube's bare pages, like the one before leaving for a link, the look would hide the text
  const app = () => { if (!document.querySelector('ytd-app, yt-live-chat-app')) { globalThis.PZ.look(null); globalThis.PZ.look = () => {}; } };
  const start = () => { document.readyState === 'loading' ? addEventListener('DOMContentLoaded', app, { once: true }) : queueMicrotask(app); new MutationObserver(dark).observe(document.documentElement, { attributes: true, attributeFilter: MODES, subtree: true }); globalThis.PZ.look(look); };
  if (document.documentElement) start(); else new MutationObserver((_, o) => { if (document.documentElement) { o.disconnect(); start(); } }).observe(document, { childList: true });
  addEventListener('resize', place); document.addEventListener('yt-navigate-finish', place); // the scrollbar comes and goes

  // cards that YouTube keeps for the next page would just change their picture: let them arrive like new ones
  document.addEventListener('yt-navigate-finish', () => {
    if (look?.kind !== 'glass' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--pz-ms')); if (!t) return; let n = 0;
    for (const c of document.querySelectorAll('ytd-search ytd-video-renderer, #related yt-lockup-view-model, ytd-watch-metadata, ytd-rich-item-renderer > :is(#content, yt-lockup-view-model)')) {
      const r = c.getBoundingClientRect(); if (!r.height || r.top > innerHeight || r.bottom < 0 || c.getAnimations().some(a => a.animationName)) continue;
      c.animate([{ opacity: 0, translate: '0 26px' }, { opacity: 1, translate: '0 0' }], { duration: t, delay: 40 * n++, easing: getComputedStyle(document.documentElement).getPropertyValue('--pz-glide').trim(), fill: 'backwards' });
    }
  });
}
