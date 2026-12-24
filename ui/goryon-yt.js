(css, logo, icon) => {
  if (document.documentElement?.tagName === 'svg' || globalThis.PZ.gory) return; globalThis.PZ.gory = true;
  // the channel's yellow splat with black rays, drawn once as an SVG background
  const P = (a, r) => [800 + Math.cos(a) * r * 1.5, 450 + Math.sin(a) * r], n = 26; let blob = '', rays = '';
  for (let i = 0; i < n; i++) { const a = i / n * 6.2832, b = (i + 1) / n * 6.2832, m = (a + b) / 2, k = 400 + (i * 37 % 5) * 16; blob += `${i ? '' : 'M' + P(a, 372)}Q${P(m, k + 96)} ${P(b, 372)}`; rays += `M${P(a + .04, 300 + i * 53 % 40)}Q${P(a + .09, 350)} ${P(a + .03, 400 + i * 29 % 50)}`; }
  const splat = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice"><path fill="#41ff00" d="M0 0h1600v900H0z"/><path fill="#ff0" d="${blob}z"/><path fill="none" stroke="#111" stroke-width="6" stroke-linecap="round" d="${rays}"/></svg>`);
  const sheet = new CSSStyleSheet(); sheet.replaceSync(css.replaceAll('%LOGO%', logo).replaceAll('%ICON%', icon).replaceAll('%SPLAT%', splat));
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  if (top !== self) return;

  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, E = (t, css, ...k) => { const e = document.createElement(t); e.style.cssText = css; e.append(...k); return e; };
  function ready() {
    if (!document.querySelector('ytd-app')) return document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== sheet); // see yt.js
    const fav = () => { for (const l of document.querySelectorAll('link[rel~=icon]')) if (l.href !== icon) l.href = icon; }; fav(); new MutationObserver(fav).observe(document.head, { childList: true });
    const host = E('pz-goryon', 'all:initial;position:fixed;left:0;top:0;z-index:2147483000'), root = host.attachShadow({ mode: 'closed' }); document.documentElement.append(host);
    // the screaming O watches the pointer from the corner
    const pupil = () => E('i', 'position:absolute;left:50%;top:50%;width:9px;height:9px;margin:-4.5px;border-radius:50%;background:#111'), eye = x => E('span', `position:absolute;top:13px;left:${x}px;width:20px;height:20px;border-radius:50%;background:#fff;border:3px solid #111;box-sizing:border-box`, pupil());
    const eyes = [eye(16), eye(38)], say = E('b', 'position:absolute;left:62px;bottom:66px;padding:9px 15px;border:3px solid #111;border-radius:18px 14px 20px 3px;background:#fff;color:#111;font:800 17px "Comic Neue","Comic Sans MS",system-ui,sans-serif;white-space:nowrap;scale:0;transform-origin:0 100%;transition:scale .25s cubic-bezier(.3,1.8,.5,1)', 'LÁTLAK! 👀');
    const pet = E('button', `position:fixed;left:2px;bottom:-46px;width:76px;height:88px;border:0;padding:0;cursor:pointer;background:url("${icon}") center/100% 100% no-repeat;transition:translate .3s cubic-bezier(.3,1.8,.5,1)`, ...eyes, say); pet.setAttribute('aria-label', 'Goryon'); root.append(pet);
    pet.onfocus = pet.onmouseenter; pet.onclick = () => { say.style.scale = 1; setTimeout(() => say.style.scale = 0, 1700); if (!calm) pet.animate([{ rotate: '-9deg' }, { rotate: '9deg' }, { rotate: '-5deg' }, { rotate: '0deg' }], 420); }; pet.onmouseenter = () => pet.style.translate = '0 -40px'; pet.onmouseleave = () => pet.style.translate = '';
    let queued = false; addEventListener('pointermove', e => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; for (const x of eyes) { const r = x.getBoundingClientRect(), a = Math.atan2(e.clientY - r.y - 10, e.clientX - r.x - 10); x.firstChild.style.translate = `${Math.cos(a) * 4}px ${Math.sin(a) * 4}px`; } }); }, { passive: true });
    addEventListener('fullscreenchange', () => { host.style.display = document.fullscreenElement ? 'none' : ''; });
    // greeting once per tab
    if (calm || sessionStorage.pzGoryon) return; sessionStorage.pzGoryon = 1;
    const boom = E('div', 'position:fixed;inset:0;display:grid;place-content:center;justify-items:center;background:radial-gradient(circle,#ff0 28%,#41ff00 29%);pointer-events:none', Object.assign(E('img', 'width:min(70vw,900px)'), { src: logo }), E('b', 'font:900 clamp(28px,5vw,64px) "Comic Neue","Comic Sans MS",system-ui,sans-serif;color:#111', 'LÁTLAK! 👀'));
    root.append(boom); boom.firstChild.animate([{ scale: 0, rotate: '-20deg' }, { scale: 1.12, rotate: '4deg', offset: .7 }, { scale: 1, rotate: '0deg' }], { duration: 480, easing: 'ease-out' }); boom.animate([{ clipPath: 'circle(100%)' }, { clipPath: 'circle(0%)' }], { duration: 420, delay: 1150, easing: 'ease-in', fill: 'forwards' }).onfinish = () => boom.remove();
  }
  document.head && document.readyState !== 'loading' ? ready() : addEventListener('DOMContentLoaded', ready, { once: true });
}
