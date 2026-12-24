(css, look, id, site) => {
  // How a site looks in the browser's own glass, and YouTube under the Goryon theme too: { kind, dark, vars, wall }. The browser calls it again when something changes.
  if (globalThis.PZ.look) return globalThis.PZ.look(look);
  if (!look || document.documentElement?.tagName === 'svg') return;
  const inner = top !== self, vars = new CSSStyleSheet(), glass = new CSSStyleSheet(), bar = new CSSStyleSheet(), wall = document.createElement('pz-wall'); glass.replaceSync(css);
  // app: only a page that has this is the app itself. dark, light: the marks on <html> the site's own colours hang on
  const YT = site === 'youtube', { app: APP, modes: MODES } = {
    youtube: { app: 'ytd-app, yt-live-chat-app', modes: ['dark', 'light'] }, twitch: { app: '#root', modes: ['tw-root--theme-dark', 'tw-root--theme-light'] },
    reddit: { app: 'shreddit-app', modes: ['theme-dark', 'theme-light'] }, kick: { app: '[data-theme] body', modes: [] }, instagram: { app: '[id^=mount_]', modes: ['__fb-dark-mode', '__fb-light-mode'] },
  }[site];
  const on = () => !!look && (look.kind === 'glass' || !YT); // Goryon has a page of its own for YouTube
  let own, ours; // the site's own choice between dark and light, for when the look is turned off, and the one put in its place

  // text colours hang on these marks under names that change with every release, so the marks are what has to be right
  const root = () => document.documentElement, has = a => YT ? root().hasAttribute(a) : root().classList.contains(a), mode = on => MODES.forEach((a, i) => { if (has(a) !== on[i]) YT ? root().toggleAttribute(a, on[i]) : root().classList.toggle(a, on[i]); });
  const dark = () => {
    if (!look || !MODES[0]) return; if (YT) document.querySelector('ytd-masthead, yt-live-chat-app')?.toggleAttribute('dark', look.dark); // these switch by themselves too
    const is = MODES.map(has); if (is[0] !== look.dark || is[1] === look.dark) { if (String(is) !== String(ours)) own = is; mode(ours = [look.dark, !look.dark]); }
  };
  function place() { // the page's piece of the browser's wallpaper, in the same place and size as if the page were transparent
    const w = on() && look.wall; if (!w || inner) return wall.remove();
    const at = w.side?.id === id ? w.side : w, k = w.k / devicePixelRatio, px = n => n.toFixed(1) + 'px';
    const from = dx => w.bg ? `background:${w.bg};background-size:${px(w.w * k)} ${px(w.h * k)};background-position:${px(-at.x * k - dx)} ${px(-at.y * k)}`
      : `background:${w.blobs.map(([x, y, r], i) => `radial-gradient(circle ${px(r * k)} at ${px((x - at.x) * k - dx)} ${px((y - at.y) * k)},color-mix(in srgb,var(--pz-b${i + 1}) 80%,transparent),transparent)`).reverse()},var(--pz-b0)`;
    wall.style.cssText = 'all:initial;position:fixed;inset:0;z-index:-1;pointer-events:none;contain:strict;' + (w.bg ? `background:${w.bg};background-origin:border-box;inset:auto;left:${px(-at.x * k)};top:${px(-at.y * k)};width:${px(w.w * k)};height:${px(w.h * k)}` : from(0));
    bar.replaceSync(`body::-webkit-scrollbar-track:vertical{${from(document.documentElement.clientWidth).replace(/;|$/g, '!important;')}}`); // the scrollbar stands beside the wall, not over it
    if (!wall.isConnected) document.documentElement.append(wall);
  }
  globalThis.PZ.look = l => {
    look = l; if (!l && own) { mode(own); own = ours = null; }
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => ![vars, glass, bar].includes(s)).concat(on() ? [vars, glass, bar] : []);
    if (on()) vars.replaceSync(`:root{color-scheme:${l.dark ? 'dark' : 'light'};--pz-name:${l.dark ? 'none' : 'brightness(.55) saturate(1.6)'};${Object.entries(l.vars).map(([k, v]) => `${k}:${v}`).join(';')}}`);
    if (document.documentElement) { dark(); place(); }
  };
  // on a site's bare pages, like YouTube's before leaving for a link, the look would hide the text
  const app = () => { if (!document.querySelector(APP)) { globalThis.PZ.look(null); globalThis.PZ.look = () => {}; } };
  const start = () => { document.readyState === 'loading' ? addEventListener('DOMContentLoaded', app, { once: true }) : queueMicrotask(app); new MutationObserver(dark).observe(document.documentElement, { attributes: true, attributeFilter: YT ? MODES : ['class'], subtree: YT }); globalThis.PZ.look(look); };
  if (document.documentElement) start(); else new MutationObserver((_, o) => { if (document.documentElement) { o.disconnect(); start(); } }).observe(document, { childList: true });
  addEventListener('resize', place); document.addEventListener('yt-navigate-finish', place); // the scrollbar comes and goes

  if (!YT) return;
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
