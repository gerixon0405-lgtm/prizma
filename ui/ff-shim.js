// Fills the gaps between Firefox's WebExtension API and Chromium's. Loaded first in every page, worker and
// content script of a Firefox add-on. Requests are stopped by the browser itself, see `judge` in lib.rs.
(() => {
  const g = globalThis;
  if (!g.chrome?.runtime || g.__prizmaShim) return;
  Object.defineProperty(g, '__prizmaShim', { value: true });
  const WAS = /*WAS*/ {}; // what the conversion in ext.rs changed in the manifest
  g.browser ??= g.chrome;
  g.window ??= g; // background scripts written for a page
  const c = g.chrome, isBg = g.location?.hash === '#prizma-bg' || g.location?.protocol === 'chrome-extension:' && g.sessionStorage?.prizmaBg === '1'; // kept over a reload
  if (isBg) { sessionStorage.prizmaBg = '1'; history.replaceState(null, '', location.pathname); }
  // Chromium has its own `browser` object next to `chrome`; some of their members are read-only
  const both = [...new Set([g.chrome, g.browser])];
  const put = (o, k, v) => { try { o[k] = v; } catch {} if (o[k] !== v) try { Object.defineProperty(o, k, { value: v, configurable: true, writable: true }); } catch {} };
  const set = (path, v) => { for (let o of both) { const p = path.split('.'), k = p.pop(); for (const n of p) o = o?.[n]; if (o && o[k] === undefined) put(o, k, v); } };
  const swap = (path, make) => { for (let o of both) { const p = path.split('.'), k = p.pop(); for (const n of p) o = o?.[n]; if (o?.[k]) put(o, k, make(o[k].bind?.(o) ?? o[k])); } };
  /** Firefox's older calls also take a callback as their last argument. */
  const cb = f => (...a) => { const done = typeof a.at(-1) === 'function' ? a.pop() : null, r = f(...a); if (done) r.then(done, () => done()); return r; };

  // the add-on finds its manifest as its author wrote it, with the names translated by Chromium
  swap('runtime.getManifest', get => () => { const m = get(), w = { ...WAS }; delete m.content_security_policy; for (const k of ['browser_action', 'page_action']) if (w[k]) { w[k] = { ...w[k], ...m.action }; delete m.action; } return { ...m, ...w }; });
  set('browserAction', c.action);
  set('pageAction', c.action && { ...c.action, show: async () => {}, hide: async () => {} });
  set('sidebarAction', { open: async () => {}, close: async () => {}, toggle: async () => {}, setPanel: async () => {}, setTitle: async () => {}, setIcon: async () => {}, isOpen: async () => false });
  set('menus', c.contextMenus);
  set('extension', {});
  set('extension.getURL', p => c.runtime.getURL(p));
  const bgPage = () => c.extension?.getViews?.().find(v => { try { return v.prizmaJudge; } catch { return false; } }) ?? null;
  for (const o of both) if (o.extension) { put(o.extension, 'getBackgroundPage', bgPage); put(o.runtime, 'getBackgroundPage', cb(async () => bgPage())); }
  set('runtime.getBrowserInfo', async () => ({ name: 'Firefox', vendor: 'Mozilla', version: '146.0', buildID: '' }));
  // Firefox knows menu places Chromium does not, and would refuse the whole item for
  swap('contextMenus.create', make => ({ icons, viewTypes, command, ...o }, f) => { if (o.contexts) o.contexts = o.contexts.filter(x => ['all', 'page', 'frame', 'selection', 'link', 'editable', 'image', 'video', 'audio', 'launcher', 'browser_action', 'page_action', 'action'].includes(x)).map(x => x.replace(/^(browser|page)_action$/, 'action')); return o.contexts?.length === 0 ? o.id : make(o, f); });

  const target = async (tabId, d) => ({ tabId: tabId ?? (await c.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.id, ...(d.frameId != null ? { frameIds: [d.frameId] } : { allFrames: !!d.allFrames }) });
  const args = a => typeof a[0] === 'object' && a[0] !== null ? [undefined, a[0]] : a;
  const file = f => new URL(f, g.location.href).pathname; // Firefox resolves it from the calling page
  if (c.tabs && c.scripting) {
    // code from an isolated world cannot see the page's own variables; add-ons use this only to check that their script ran
    const PRE = 'self.wrappedJSObject ??= new Proxy({}, { get: () => true, deleteProperty: () => true });\n';
    set('tabs.executeScript', cb(async (...a) => {
      const [id, d] = args(a), t = await target(id, d), injectImmediately = d.runAt === 'document_start';
      const r = d.file ? await c.scripting.executeScript({ target: t, files: [file(d.file)], injectImmediately, world: 'ISOLATED' })
        : await c.userScripts.execute({ target: t, js: [{ code: PRE + d.code }], injectImmediately });
      return r.map(x => x.result);
    }));
    for (const f of ['insertCSS', 'removeCSS']) set('tabs.' + f, cb(async (...a) => {
      const [id, d] = args(a); await c.scripting[f]({ target: await target(id, d), origin: d.cssOrigin === 'user' ? 'USER' : 'AUTHOR', ...(d.file ? { files: [file(d.file)] } : { css: d.code }) });
    }));
  }
  if (c.userScripts) {
    let n = 0;
    c.userScripts.configureWorld({ csp: "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:", messaging: true }).catch(() => {});
    if (isBg) c.userScripts.unregister().catch(() => {}); // they live only as long as the background page in Firefox
    set('contentScripts', { register: async o => {
      const id = `prizma-${Date.now()}-${n++}`, code = o.js?.every(x => x.code != null), world = o.world === 'MAIN' ? 'MAIN' : code ? 'USER_SCRIPT' : 'ISOLATED';
      const base = { id, matches: o.matches, excludeMatches: o.excludeMatches, allFrames: !!o.allFrames, runAt: o.runAt || 'document_idle' };
      if (code && o.js) { await c.userScripts.register([{ ...base, world, js: o.js }]); return { unregister: () => c.userScripts.unregister({ ids: [id] }) }; }
      await c.scripting.registerContentScripts([{ ...base, world, persistAcrossSessions: false, js: o.js?.map(x => file(x.file)), css: o.css?.filter(x => x.file).map(x => file(x.file)) }]);
      return { unregister: () => c.scripting.unregisterContentScripts({ ids: [id] }) };
    } });
  }
  if (!isBg) return;

  // ---- background page only
  // the page is a view of the window that hosts it, so "current" would mean itself
  swap('tabs.query', q => (o, f) => q(o?.currentWindow ? { ...o, currentWindow: undefined, lastFocusedWindow: true } : o, ...(f ? [f] : [])));
  c.contextMenus?.removeAll(); // Firefox forgets them on exit, Chromium does not
  // it opens after Chromium has sent these events
  const ver = c.runtime.getManifest().version, old = localStorage.prizmaVersion; localStorage.prizmaVersion = ver;
  for (const o of both) {
    put(o.runtime, 'onStartup', { addListener: f => old && queueMicrotask(f), removeListener() {}, hasListener: () => false });
    put(o.runtime, 'onInstalled', { addListener: f => old !== ver && setTimeout(f, 0, old ? { reason: 'update', previousVersion: old, temporary: false } : { reason: 'install', temporary: false }), removeListener() {}, hasListener: () => false });
  }
  const esc = t => t.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  const matcher = p => {
    if (p === '<all_urls>') return /^(https?|wss?):/;
    const [, sch, host, path] = p.match(/^([\w*-]+):\/\/([^/]*)(\/.*)$/) || []; if (!sch) return /$^/;
    return new RegExp(`^${sch === '*' ? '(https?|wss?)' : sch}://${host === '*' ? '[^/]+' : host.startsWith('*.') ? '([^/]+\\.)?' + esc(host.slice(2)) : esc(host)}(:\\d+)?${esc(path).replace(/\*/g, '.*')}$`);
  };
  const hooks = { onBeforeRequest: [], onBeforeSendHeaders: [] };
  // the browser adds this function a moment after the page starts
  const say = o => g.prizmaAnswer ? g.prizmaAnswer(JSON.stringify(o)) : setTimeout(say, 5, o);
  for (const [name, list] of Object.entries(hooks)) for (const o of both) {
    const e = o.webRequest?.[name]; if (!e) continue;
    const add = e.addListener.bind(e), del = e.removeListener.bind(e);
    put(e, 'addListener', (f, filter = {}, extra = []) => {
      if (!extra.includes('blocking')) return add(f, filter, extra);
      const urls = (filter.urls || ['<all_urls>']).map(matcher), types = filter.types && new Set(filter.types);
      list.push({ f, test: d => (!types || types.has(d.type)) && urls.some(u => u.test(d.url)) }); say({ listen: true });
    });
    put(e, 'removeListener', f => { const i = list.findIndex(x => x.f === f); i < 0 ? del(f) : list.splice(i, 1); });
  }
  // the rest can only watch: Chromium lets nobody hold a response back
  for (const o of both) for (const name of ['onSendHeaders', 'onHeadersReceived', 'onAuthRequired', 'onResponseStarted', 'onBeforeRedirect', 'onCompleted', 'onErrorOccurred']) {
    const e = o.webRequest?.[name]; if (!e) continue; const add = e.addListener.bind(e); put(e, 'addListener', (f, filter, extra) => add(f, filter, extra?.filter(x => x !== 'blocking')));
  }
  // Chromium reports a request to add-ons just before the browser asks for a verdict on it: that report has the exact tab and frame
  const seen = new Map(), key = d => d.type + ' ' + d.url;
  c.webRequest?.onBeforeRequest?.addListener(d => { const k = key(d); seen.has(k) ? seen.get(k).push(d) : seen.set(k, [d]); if (seen.size > 2000) seen.delete(seen.keys().next().value); }, { urls: ['<all_urls>'] });
  const alive = setInterval(() => { if (!c.runtime?.id) { clearInterval(alive); say({ gone: true }); } }, 1000);
  const run = async (list, d) => { for (const h of [...list]) if (h.test(d)) { let r; try { r = await h.f(d); } catch (e) { console.error(e); } if (r?.cancel || r?.redirectUrl || r?.requestHeaders) return r; } };
  Object.defineProperty(g, 'prizmaJudge', { value: async (n, q) => {
    const l = seen.get(key(q)), top = q.type === 'main_frame', doc = top ? undefined : q.type === 'sub_frame' || !/^https?:/.test(q.doc) ? q.from || undefined : q.doc;
    const d = { requestId: 'p' + n, tabId: -1, frameId: +q.frame, parentFrameId: q.frame ? 0 : -1, timeStamp: Date.now(), ...l?.shift(), url: q.url, type: q.type, method: q.method, documentUrl: doc, originUrl: doc, incognito: false, cookieStoreId: 'firefox-default' };
    if (l && !l.length) seen.delete(key(q));
    const r = await run(hooks.onBeforeRequest, d); if (r) return say({ n, cancel: !!r.cancel, url: r.redirectUrl });
    if (!hooks.onBeforeSendHeaders.length) return say({ n });
    const head = Object.entries(q.headers).map(([name, value]) => ({ name, value })), was = JSON.stringify(head), x = await run(hooks.onBeforeSendHeaders, { ...d, requestHeaders: head });
    say({ n, cancel: !!x?.cancel, headers: x?.requestHeaders && JSON.stringify(x.requestHeaders) !== was ? Object.fromEntries(x.requestHeaders.map(h => [h.name, h.value])) : undefined });
  } });
})();
