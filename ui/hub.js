// Runs beside a chat website, in a world of its own: reads the list of chats (read), opens one of them (open), and hides the site's own list next to ours.
// shortcut: the sites have no API for this, so it goes by the looks of their pages; when one of them changes, its line in SITES has to follow
(app, call, arg) => {
  const all = (q, e = document) => [...e.querySelectorAll(q)], one = (q, e) => all(q, e)[0], P = globalThis.pzHub ||= {};
  const TIME = /^(\d{1,2}[:.]\d\d(\s*[ap]\.?m\.?)?|\d+\s*\p{L}{1,5}\.?|\d{1,4}[./-]\s?\d{1,2}([./-]\s?\d{1,4})?\.?)$/iu;
  /** What can be read in a row: [text, element], small pictures with a text (emojis) too. */
  const texts = e => {
    const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT), l = [];
    for (let n; (n = w.nextNode());) {
      const s = n.nodeType === 3 ? n.data.replace(/\s+/g, ' ').trim() : n.tagName === 'IMG' && n.width < 26 ? n.alt : '', p = n.nodeType === 3 ? n.parentElement : n;
      if (!s || /^[·•:]$/.test(s) || !p.checkVisibility() || p.getBoundingClientRect().width < 3) continue; // 1 px wide: for screen readers only
      if (l.length && n.nodeType === 1 || l.at(-1)?.[2]) { l.at(-1)[0] += ' ' + s; l.at(-1)[2] = n.nodeType === 1; } else l.push([s, p, false]);
    }
    return l;
  };
  /** The face of somebody: the widest picture. */
  const face = e => all('img, image', e).map(i => [i.getBoundingClientRect().width, i.currentSrc || i.src || i.href?.baseVal || '']).filter(([w, u]) => w > 25 && /^https:/.test(u)).sort((a, b) => b[0] - a[0])[0]?.[1] || '';
  const row = (e, key) => {
    const l = texts(e); if (!l.length) return; const [name, ...rest] = l, i = rest.findLastIndex(([s]) => TIME.test(s.replace(/^[·•]\s*/, ''))), when = i < 0 ? '' : rest.splice(i, 1)[0][0].replace(/^[·•]\s*/, '');
    const count = rest.length && /^\d{1,3}\+?$/.test(rest.at(-1)[0]) ? parseInt(rest.pop()[0]) : 0;
    return { e: name[1], row: e, key: key || name[0], name: name[0], text: rest.map(x => x[0]).join(' ').slice(0, 160), when, n: count || +rest.some(x => +getComputedStyle(x[1]).fontWeight >= 600), pic: face(e) };
  };
  const path = a => new URL(a.href, location).pathname.replace(/\/$/, '');
  const SITES = {
    facebook: () => all('a[href*="/messages/t/"], a[href*="/messages/e2ee/t/"]').filter(a => a.offsetWidth > 120).map(a => row(a, path(a))),
    instagram: () => { // no address in its rows: they are the ones with a face and two lines
      const l = all('[role=button], [role=listitem], a').filter(e => { const r = e.getBoundingClientRect(); return r.height > 54 && r.height < 96 && r.width > 200 && r.width < 520 && face(e); });
      return location.pathname.startsWith('/direct') ? l.filter(e => !l.some(x => x !== e && x.contains(e))).map(e => row(e)).filter(x => x?.text) : [];
    },
    discord: () => all('a[href^="/channels/@me/"]').map(a => {
      const x = row(a, path(a)), dot = document.querySelector(`[data-list-item-id="guildsnav___${CSS.escape(path(a).split('/').pop())}"]`), b = dot && one('[class*="numberBadge"]', dot.closest('[class*="listItem"]') || dot); return x && { ...x, when: '', n: b ? parseInt(b.textContent) || 1 : 0 };
    }),
    whatsapp: () => { const l = all('#pane-side [role=listitem]'); return (l.length ? l : all('#pane-side [role=row]')).sort((a, b) => a.getBoundingClientRect().y - b.getBoundingClientRect().y).map(e => { const x = row(e), t = one('span[title]', e); return x && t ? { ...x, e: t, key: t.title, name: t.title } : x; }); },
    telegram: () => {
      const word = (q, e) => (one(q, e)?.textContent || '').replace(/\s+/g, ' ').trim();
      return all('.chatlist-chat[data-peer-id]').map(e => ({ e: one('.peer-title', e) || e, row: e, key: e.dataset.peerId, name: word('.peer-title', e), text: word('.row-subtitle', e) || word('.dialog-subtitle', e), when: word('.message-time', e), n: parseInt(word('.dialog-subtitle-badge.unread', e)) || 0, pic: '' }))
        .concat(all('.chat-list .ListItem.Chat').map(e => ({ e: one('a, .ListItem-button', e) || e, row: e, key: one('a', e)?.hash || word('h3', e), name: word('h3', e), text: word('.last-message', e), when: word('.LastMessageMeta .time, .time', e), n: parseInt(word('.ChatBadge.unread', e)) || 0, pic: '' })));
    },
  };
  const seen = new Set(), rows = SITES[app]().filter(x => x?.name && !seen.has(x.key) && seen.add(x.key));
  const show = () => { if (P.el) for (const k of Object.keys(P.was)) P.el.style.setProperty(k, P.was[k]); P.el = null; };
  /** The column of the site's own list goes out of sight but keeps its size: a hidden one would not be brought up to date. */
  const hide = () => {
    if (P.el?.isConnected && P.el.style.position === 'fixed') return; P.el = null; let e = SITES[app]()[0]?.row; if (!e) return;
    while (e.parentElement && e.parentElement !== document.body && e.parentElement.offsetWidth < innerWidth * .62) e = e.parentElement;
    const r = e.getBoundingClientRect(); if (r.height < innerHeight * .5 || r.width > innerWidth * .62) return;
    const style = { position: 'fixed', left: '0', top: r.y + 'px', width: r.width + 'px', height: r.height + 'px', opacity: '0', 'pointer-events': 'none', 'z-index': '-1' };
    P.el = e; P.was = Object.fromEntries(Object.keys(style).map(k => [k, e.style.getPropertyValue(k)])); for (const k in style) e.style.setProperty(k, style[k], 'important');
  };
  if (call === 'read') {
    arg ? hide() : show();
    const out = !rows.length && (/\/(login|register|accounts\/login)/.test(location.pathname) || !!one('input[type=password], #auth-pages, .auth-form, [data-ref] canvas, canvas[role=img]'));
    return { out, list: rows.map(({ e, row, ...x }) => x) };
  }
  const x = rows.find(x => x.key === arg); if (!x) return false; const r = x.row.getBoundingClientRect(), o = { bubbles: true, cancelable: true, composed: true, view: window, button: 0, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 };
  x.e.dispatchEvent(new PointerEvent('pointerdown', { ...o, isPrimary: true, buttons: 1 })); x.e.dispatchEvent(new MouseEvent('mousedown', { ...o, buttons: 1 }));
  x.e.dispatchEvent(new PointerEvent('pointerup', { ...o, isPrimary: true })); x.e.dispatchEvent(new MouseEvent('mouseup', o)); x.e.dispatchEvent(new MouseEvent('click', o)); setTimeout(hide, 80); return true; // the page may draw its rows anew
}
