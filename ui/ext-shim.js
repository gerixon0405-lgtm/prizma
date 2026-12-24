// Loaded first in every page and worker of an add-on. To Chromium every tab of Prizma is a window of its own, without a row of tabs or a
// toolbar, so what an add-on wants from those is asked from Prizma, see `from_ext` in lib.rs.
(() => {
  const g = globalThis, c = g.chrome;
  if (!c?.runtime?.id || !c.tabs || g.__prizma || g.location?.protocol !== 'chrome-extension:') return; // a hidden (offscreen) page has only messages
  // kept for later: MetaMask locks what is global once it has started
  const [fetch, btoa, setTimeout, clearTimeout] = ['fetch', 'btoa', 'setTimeout', 'clearTimeout'].map(k => g[k].bind(g)), { TextEncoder, BroadcastChannel, URL, document, console } = g;
  const all = [...new Set([c, g.browser].filter(Boolean))], m = c.runtime.getManifest(), wait = ms => new Promise(f => setTimeout(f, ms));
  const own = p => new URL(p, c.runtime.getURL('/')).href, back = !document || g.location.hash === '#prizma-bg' || g.sessionStorage?.prizmaBg === '1';
  const put = (o, k, v) => { try { o[k] = v; } catch {} if (o[k] !== v) try { Object.defineProperty(o, k, { value: v, configurable: true, writable: true }); } catch {} };
  /** Puts `f` in the place of a call, with the original as its first argument. The older way, a callback at the end, works too. */
  const swap = (ns, k, f) => {
    const was = c[ns]?.[k]?.bind(c[ns]); if (!was) return;
    const mine = (...a) => { const done = typeof a.at(-1) === 'function' ? a.pop() : null, r = f(was, ...a); return done ? void r.then(done, e => { console.error(e); done(); }) : r; };
    for (const o of all) if (o[ns]) put(o[ns], k, mine);
  };
  const event = (ns, k, list) => { for (const o of all) if (o[ns]) put(o[ns], k, { addListener: f => void list.add(f), removeListener: f => void list.delete(f), hasListener: f => list.has(f), hasListeners: () => list.size > 0 }); };
  /** Keeps from the add-on what an event says about Prizma's own doings. */
  const sift = (ns, k, pass) => { for (const o of all) { const e = o[ns]?.[k]; if (!e) continue; const add = e.addListener.bind(e), del = e.removeListener.bind(e), mine = new Map();
    put(e, 'addListener', (f, ...x) => { mine.set(f, (...a) => pass(...a) ? f(...a) : undefined); add(mine.get(f), ...x); }); put(e, 'removeListener', f => { if (mine.has(f)) del(mine.get(f)); mine.delete(f); }); put(e, 'hasListener', f => mine.has(f)); } };
  const make = c.tabs.create.bind(c.tabs), list = c.tabs.query.bind(c.tabs);
  // without the hidden pages Prizma works with
  const q = async o => (await list(o)).filter(t => !(t.width === 800 && t.height === 600 && /^chrome(-extension:\/\/kgmkckdmoemhkehjgejdhaafpdefggip\/cast\.html|:\/\/extensions\/)$/.test(t.url)));
  // Prizma catches this address before anything loads
  const ask = o => make({ url: own('prizma.html#' + btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o))))) }).catch(() => {});
  const go = async id => { const i = (await list({})).map(t => t.id).sort((a, b) => a - b).indexOf(id); if (i >= 0) { await ask({ go: i }); await wait(150); } };
  const now = async () => {
    const l = (await list({})).sort((a, b) => a.id - b.id), n = await fetch('prizma-ext://tab/front?' + c.runtime.id).then(r => r.json()).catch(() => -1);
    return l[n] ?? (await q({ active: true, lastFocusedWindow: true }))[0]; // nothing but Prizma's own page is in front
  };
  const open = async o => {
    const had = new Set((await q({})).map(t => t.id)); had.add((await ask(o))?.id);
    for (let i = 0; i < 100; i++) { const t = (await q({})).find(t => !had.has(t.id)); if (t) return t; await wait(50); }
    throw new Error('The tab did not open.');
  };
  // where the answer of a sign-in arrives, see `launchWebAuthFlow`
  if (g.location.pathname === '/prizma.html') { new BroadcastChannel('prizma').postMessage(decodeURIComponent(location.hash.slice(1))); c.tabs.getCurrent().then(t => c.tabs.remove(t.id)); return; }
  Object.defineProperty(g, '__prizma', { value: { ask, own, now, back } });

  // ---- tabs and windows: all tabs are in one window, and the one in front is the active one
  const seen = (t, front, i) => ({ ...t, active: t.id === front?.id, highlighted: t.id === front?.id, ...(i == null ? {} : { index: i }) });
  swap('tabs', 'query', async (was, { active, highlighted, currentWindow, lastFocusedWindow, windowId, windowType, index, ...rest } = {}) => {
    const front = await now(), l = (await q(rest)).map((t, i) => seen(t, front, i)), want = active ?? highlighted;
    return l.filter(t => (want === undefined || t.active === want) && (index === undefined || t.index === index));
  });
  swap('tabs', 'getCurrent', async was => { const t = await was(); return t?.windowId < 0 ? undefined : t; }); // a button's window and a panel are no tabs
  swap('tabs', 'get', async (was, id) => seen(await was(id), await now()));
  swap('tabs', 'create', async (was, o = {}) => open({ open: o.url && own(o.url), bg: o.active === false }));
  swap('tabs', 'duplicate', async (was, id) => open({ open: (await c.tabs.get(id)).url }));
  swap('tabs', 'update', async (was, ...a) => {
    const [id, o] = typeof a[0] === 'object' && a[0] ? [null, a[0]] : a, { active, highlighted, selected, ...rest } = o, t = id ?? (await now())?.id;
    if (active || highlighted || selected) await go(t); return Object.keys(rest).length ? was(t, rest) : c.tabs.get(t);
  });
  for (const k of ['reload', 'getZoom', 'setZoom', 'goBack', 'goForward', 'detectLanguage', 'discard']) swap('tabs', k, async (was, ...a) => was(...(typeof a[0] === 'number' ? a : [(await now())?.id, ...a.slice(a[0] == null)])));
  swap('tabs', 'captureVisibleTab', async (was, ...a) => was(...(typeof a[0] === 'number' ? a : [(await now())?.windowId, ...a.slice(a[0] == null)])));
  const fill = async (w, o) => w && { ...w, type: 'normal', ...(o?.populate ? { tabs: await c.tabs.query({}) } : {}) };
  const frontWindow = async (was, o) => { const t = await now(); return fill(t && await c.windows.get(t.windowId), o); };
  swap('windows', 'getAll', async (was, o) => [await frontWindow(was, o)].filter(Boolean)); swap('windows', 'getCurrent', frontWindow); swap('windows', 'getLastFocused', frontWindow);
  swap('windows', 'create', async (was, o = {}) => {
    let t; if (o.tabId) t = await c.tabs.get(o.tabId); else for (const u of [].concat(o.url?.length ? o.url : [undefined])) t = await open({ open: u && own(u), bg: o.focused === false });
    return { ...await c.windows.get(t.windowId), tabs: [t] };
  });
  swap('windows', 'update', async (was, id, o) => { if (o.focused) { const [t] = await q({ windowId: id < 0 ? undefined : id }); if (t) await go(t.id); } return c.windows.get(id); });
  const real = t => !/\/prizma\.html#/.test(t.pendingUrl || t.url || ''); sift('tabs', 'onCreated', real); sift('tabs', 'onUpdated', (id, o, t) => real(t));
  // pages outside the tabs, like the background of another add-on, make events too, with numbers of tabs that nobody knows
  if (c.webNavigation || c.webRequest) {
    let known; const add = t => known?.add(t.id); c.tabs.onCreated.addListener(add); c.tabs.onRemoved.addListener(id => setTimeout(() => known?.delete(id), 1e3)); list({}).then(l => { known = new Set(l.map(t => t.id)); });
    for (const ns of ['webNavigation', 'webRequest']) for (const k of Object.keys(c[ns] || {})) if (/^on[A-Z]/.test(k) && c[ns][k]?.addListener) sift(ns, k, d => !known || !(d.tabId >= 0) || known.has(d.tabId));
  }
  const turned = new Set(); let last; event('tabs', 'onActivated', turned);
  c.windows?.onFocusChanged.addListener(async w => { await wait(150); /* a window of ours may be gone at once */ const [t] = w < 0 ? [] : await q({ windowId: w, active: true }); if (t && real(t) && t.id !== last) { last = t.id; for (const f of turned) f({ tabId: t.id, windowId: w }); } });

  // ---- the button and the panel on the side
  const side = async id => { const o = await c.sidePanel?.getOptions(id ? { tabId: id } : {}).catch(() => null), p = o?.path ?? m.side_panel?.default_path; if (p) return ask({ side: own(p) }); };
  swap('sidePanel', 'open', async (was, o) => side(o?.tabId)); swap('sidePanel', 'close', async () => ask({ side: '' }));
  swap('action', 'openPopup', async () => ask({ popup: await c.action.getPopup({ tabId: (await now())?.id }) }));
  const clicks = new Set(); event('action', 'onClicked', clicks);
  if (back) c.commands?.onCommand.addListener(async (name, tab) => {
    if (name !== 'prizma-click' && name !== 'prizma-action') return;
    const p = await c.action?.getPopup({ tabId: tab?.id }), known = m.action?.default_popup && own(m.action.default_popup);
    if (p) { if (p !== known || name === 'prizma-action') ask({ popup: p }); return; } // Prizma opens the known one by itself
    if (known) ask({ popup: '' });
    if ((await c.sidePanel?.getPanelBehavior?.())?.openPanelOnActionClick) return side(tab?.id);
    if (clicks.size) for (const f of clicks) f(tab); else g.browser?.sidebarAction?.open?.();
  });
  sift('commands', 'onCommand', n => !n.startsWith('prizma-'));
  swap('commands', 'getAll', async was => (await was()).filter(x => x.name !== 'prizma-click').map(x => x.name === 'prizma-action' ? { ...x, name: '_execute_action' } : x.name === '_execute_action' ? null : x).filter(Boolean));

  // ---- what Chromium refuses when no tab stands behind it
  // shortcut: a worker's file longer than an address may be (2 MB) is refused, hand it over through a cache if an add-on needs that
  swap('downloads', 'download', (was, o) => new Promise((ok, no) => {
    const url = own(o.url), name = o.filename || '', end = f => { clearTimeout(late); c.downloads.onCreated.removeListener(found); f(); }, found = d => (d.url === url || d.finalUrl === url) && end(() => ok(d.id));
    const late = setTimeout(() => end(() => no(new Error('Download canceled by the user'))), 15e3); c.downloads.onCreated.addListener(found);
    if (document && url.startsWith('blob:')) { const a = document.createElement('a'); a.href = url; a.download = name.split('/').pop(); a.click(); } else ask({ save: url, name, as: !!o.saveAs });
  }));
  swap('identity', 'launchWebAuthFlow', async (was, o) => {
    if (!o.interactive) throw new Error('User interaction required.');
    const ch = new BroadcastChannel('prizma'), t = await open({ open: o.url, auth: true });
    return new Promise((ok, no) => { ch.onmessage = e => { ch.close(); ok(e.data); }; c.tabs.onRemoved.addListener(id => id === t.id && setTimeout(() => no(new Error('The user did not approve access.')), 500)); });
  });
  swap('search', 'query', async (was, o) => o.tabId ? was(o) : ask({ open: o.text }));
  swap('management', 'getSelf', async was => ({ ...await was(), installType: 'normal' }));
})();
