// A page without a background shows the window behind it, which on a dark desktop is black text on black. The engine's own settings for this do nothing here.
if (top === self) {
  const sheet = new CSSStyleSheet(); sheet.replaceSync(':where(:root) { background-color: Canvas }'); // white, or dark for pages that say they can be dark
  const bare = e => { if (!e) return true; const c = getComputedStyle(e); return c.backgroundImage === 'none' && /, 0\)$/.test(c.backgroundColor); };
  const check = () => { // only while neither has one: a background on the root would keep the body's from filling the window
    if (!document.documentElement) return; if (!document.adoptedStyleSheets.includes(sheet)) document.adoptedStyleSheets.push(sheet);
    sheet.disabled = true; sheet.disabled = !bare(document.documentElement) || !bare(document.body);
  };
  const ready = () => { check(); const o = new MutationObserver(check), at = { attributes: true, attributeFilter: ['class', 'style'] }; o.observe(document.documentElement, at); if (document.body) o.observe(document.body, at); if (document.head) o.observe(document.head, { childList: true }); };
  requestAnimationFrame(check); document.readyState === 'loading' ? addEventListener('DOMContentLoaded', ready, { once: true }) : ready(); addEventListener('load', check);
}
