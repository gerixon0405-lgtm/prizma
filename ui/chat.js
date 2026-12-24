'use strict';
// Messages: friends and groups of Prizma, end-to-end encrypted, and in the same list the chats of the websites where everybody else is.

// ---------------------------------------------------------------- what is kept
/** One message: { id, chat: key of the friend or id of the group, at, from: '' for ours, who, k: say | grp | left | miss, text, url, title, pic, names, to: who has not got it yet, wait: 1 while there is any } */
const dbDone = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); let book;
const msgs = async (mode = 'readonly') => (await (book ||= dbDone(Object.assign(indexedDB.open('chat', 1), { onupgradeneeded() { const s = this.result.createObjectStore('msgs', { keyPath: 'id' }); s.createIndex('chat', ['chat', 'at']); s.createIndex('wait', 'wait'); } })))).transaction('msgs', mode).objectStore('msgs');
const inChat = chat => IDBKeyRange.bound([chat], [chat, []]), latest = async (chat, count) => dbDone((await msgs()).index('chat').getAll({ query: inChat(chat), count, direction: 'prev' }));
const C = { at: '', n: 60, last: new Map(), urls: [], find: '', only: '' }, groupOf = id => F?.groups.find(g => g.id === id), HEX = /^[0-9a-f]{16}$/;

// ---------------------------------------------------------------- the post: a message waits at the relays until the other side has it
const boxes = new Map(), PIECE = 48e3, PIECES = 12; // relays take small packets only
function box(pub) {
  if (!boxes.has(pub)) boxes.set(pub, (async () => { const s = await secretWith(unb64(pub)), B = { pub, tx: await derive(s, 'mail ' + me.pub), rx: await derive(s, 'mail ' + pub), parts: new Map(), had: new Set(), tidy: new Set() }; listen(B.rx.topic + '/+', b => arrived(B, b)); return B; })());
  return boxes.get(pub);
}
/** Listens to everybody who may write: friends, and the members of our groups. */
async function chatBoxes() {
  const want = new Set([...F.list.filter(f => f.ok).map(f => f.pub), ...F.groups.flatMap(g => g.members.map(p => p.pub))]); want.delete(me.pub);
  for (const [pub, B] of boxes) if (!want.has(pub)) { boxes.delete(pub); unlisten((await B).rx.topic + '/+'); }
  for (const pub of want) await box(pub);
}
async function chatStart() {
  F.groups ||= []; F.gone ||= []; F.fresh ||= {}; await chatBoxes();
  for (const { id } of chats()) { const [m] = await latest(id, 1); if (m) C.last.set(id, m); } chatDraw();
}
const chatStop = () => { callEnd(''); boxes.clear(); C.last.clear(); C.at = ''; };
async function mail(m, to = relays) {
  const o = { ...card(), k: m.k, at: m.at, text: m.text, url: m.url, title: m.title, add: m.add, grp: m.grp, pic: m.pic && new Uint8Array(await m.pic.arrayBuffer()).toBase64() }, s = JSON.stringify(o), n = Math.ceil(s.length / PIECE);
  for (const pub of m.to) { const B = await box(pub); for (let i = 0; i < n; i++) publish(`${B.tx.topic}/${m.id}-${i}`, await seal(B.tx.key, { id: m.id, i, n, s: s.slice(i * PIECE, (i + 1) * PIECE) }), true, to); }
}
/** A relay is back: it may have missed what is still on its way. */
async function mailAgain(r) { if (F?.groups) for (const m of await dbDone((await msgs()).index('wait').getAll())) if (m.at > Date.now() - 30 * 864e5) await mail(m, [r]); }
async function arrived(B, b) {
  const p = b.length && await unseal(B.rx.key, b); if (!p || !HEX.test(p.id) || !F) return; const { id, i, n, s } = p; if (p.got) return mailGot(B.pub, id);
  if (![i, n].every(Number.isInteger) || i < 0 || i >= n || n > PIECES || typeof s !== 'string') return;
  if (!B.had.has(id)) {
    const l = B.parts.get(id) || Array(n).fill(null); l[i] = s; B.parts.set(id, l); if (B.parts.size > 30) B.parts.delete(B.parts.keys().next().value); if (l.includes(null)) return;
    B.parts.delete(id); B.had.add(id); let o; try { o = JSON.parse(l.join('')); } catch { /* not ours */ }
    try { if (o && typeof o === 'object') await take(B.pub, id, o); } catch (e) { B.had.delete(id); return console.error(e); } // it could not be kept, so it stays at the relays
  }
  if (B.tidy.has(id)) return; B.tidy.add(id); // the same one comes from every relay
  setTimeout(async () => { B.tidy.delete(id); for (let i = 0; i < n; i++) publish(`${B.rx.topic}/${id}-${i}`, new Uint8Array(), true); publish(`${B.tx.topic}/got`, await seal(B.tx.key, { id, got: 1 })); }, 700);
}
async function mailGot(pub, id) {
  const s = await msgs('readwrite'), m = await dbDone(s.get(id)); if (!m?.to?.includes(pub)) return; m.to = m.to.filter(p => p !== pub); if (!m.to.length) { delete m.wait; delete m.grp; }
  await dbDone(s.put(m)); $(`.talk-log [data-id="${id}"] .tick`)?.replaceChildren(m.wait ? '✓' : '✓✓');
}
const people = l => (Array.isArray(l) ? l : []).slice(0, 13).filter(p => { try { return unb64(p.pub).length === 32; } catch { return false; } }).map(p => ({ pub: p.pub, ...who(p) }));
/** Something a friend or a member of a group has sent. */
async function take(pub, id, o) {
  const friend = links.get(pub)?.f.ok, G = o.grp, names = []; let chat = pub, g;
  if (G) {
    if (!HEX.test(G.id)) return; chat = G.id; g = groupOf(chat); const list = people(G.members), add = Array.isArray(o.add) ? o.add : [];
    if (!g) { // written to us before we have heard of the group, or the news of it
      if (!friend || !list.some(p => p.pub === me.pub) || F.gone.includes(chat) && !add.includes(me.pub)) return;
      F.groups.push(g = { id: chat, name: text(G.name, 60).trim() || tr('Group'), members: list }); F.gone = F.gone.filter(x => x !== chat); names.push(...list.filter(p => add.includes(p.pub)).map(p => p.name));
    }
    const p = g.members.find(p => p.pub === pub); if (!p) return; Object.assign(p, who(o));
    if (o.k === 'grp') { g.name = text(G.name, 60).trim() || g.name; for (const p of list) if (add.includes(p.pub) && g.members.length < 13 && !g.members.some(m => m.pub === p.pub)) { g.members.push(p); names.push(p.name); } }
    if (o.k === 'left') g.members = g.members.filter(m => m !== p); await chatBoxes();
  } else if (!friend) return;
  const m = { id, chat, at: Math.min(Date.now(), +o.at || Date.now()), from: pub, who: who(o), k: ['grp', 'left', 'miss'].includes(o.k) ? o.k : 'say', text: text(o.text, 4000), url: webUrl(o.url), title: text(o.title, 200), names };
  if (typeof o.pic === 'string' && o.pic) try { m.pic = new Blob([Uint8Array.fromBase64(o.pic)], { type: 'image/webp' }); } catch { return; }
  try { await dbDone((await msgs('readwrite')).add(m)); } catch (e) { if (e.name === 'ConstraintError') return; throw e; } // we have it already
  if (!(C.last.get(chat)?.at > m.at)) C.last.set(chat, m); const open = C.at === chat && chatSeen();
  if (!open) { F.fresh[chat] = (F.fresh[chat] || 0) + 1; news(m.who.name + (g ? ` (${g.name})` : ''), gist(m), chat); } saveFriends(); chatDraw(); if (C.at === chat) chatLog();
}
/** Something has come: here, and from the system for somebody who is in another program. */
function news(title, body, chat) { toast(`${title}: ${body}`.slice(0, 120), { on: () => chatOpen(chat) }); send('news', { title, body: body.slice(0, 200) }); }
async function say(chat, o) {
  const g = groupOf(chat), m = { id: random(8).toHex(), chat, at: Math.max(Date.now(), (C.last.get(chat)?.at || 0) + 1), from: '', k: 'say', ...o, to: g ? g.members.map(p => p.pub).filter(p => p !== me.pub) : [chat] }; if (g) m.grp = structuredClone(g); if (m.to.length) m.wait = 1;
  await dbDone((await msgs('readwrite')).add(m)); C.last.set(chat, m); chatDraw(); if (C.at === chat) chatLog(true); await mail(m);
}

// ---------------------------------------------------------------- pictures of pages
const shots = new Map();
/** The page of a tab as it looks now, or null. */
const shoot = t => new Promise(f => { if (!t?.live) return f(null); const n = newId(), end = d => { shots.delete(n); f(d ? new Blob([Uint8Array.fromBase64(d)]) : null); }; shots.set(n, end); send('shot', { id: t.id, for: n }); setTimeout(end, 4e3); });
/** Small enough for the relays. */
async function shrink(blob) {
  const b = await createImageBitmap(blob); let k = Math.min(1, 1600 / Math.max(b.width, b.height));
  for (let q = .82; ; q -= .1, k *= .85) { const c = new OffscreenCanvas(Math.max(1, Math.round(b.width * k)), Math.max(1, Math.round(b.height * k))), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(b, 0, 0, c.width, c.height); const r = await c.convertToBlob({ type: 'image/webp', quality: q }); if (r.size < 25e4 || q < .3) return r; }
}
const sendPic = async (chat, f) => { try { await say(chat, { pic: await shrink(f) }); } catch { toast('This is not a picture'); } };
/** Sends the page of a tab: its link, how it looks, or both. */
async function sendPage(t, chat) {
  if (S.incognito) return toast('There are no friends in private windows.'); if (!F) return friendsMenu($('[data-b=friends]') || $('#toolbar'));
  const url = webUrl(t?.url), was = JSON.parse(localStorage.sendAs || '{"link":true}'), on = { link: !!url && was.link !== false, pic: !!was.pic || !url }; let pic;
  if (t?.kind !== 'web') { const l = S.tabs.filter(t => t.kind === 'web'); return l.length ? pop($('[data-b=share]') || $('#toolbar'), [h('h3', null, 'Which page?'), ...l.map(t => h('button.row', { onclick: () => { closePops(); sendPage(t, chat); } }, face(t), h('span', null, raw(name(t)))))], { kind: 'pages', width: 340 }) : toast('Open a page first'); }
  const look = h('div.look'), take = shoot(t).then(async b => { if (!b) return look.append(h('p.dim', null, 'No picture could be made of this page')); pic = await shrink(b); look.append(h('img', { src: URL.createObjectURL(pic), alt: '' })); }).catch(() => {});
  const chip = (k, ic, n, ok) => h('button.chip2', { 'aria-pressed': on[k], disabled: !ok, onclick: e => { on[k] = !on[k]; e.currentTarget.setAttribute('aria-pressed', on[k]); look.classList.toggle('off', !on.pic); localStorage.sendAs = JSON.stringify(on); } }, icon(ic), n), note = field('Add a message…', () => {}); note.maxLength = 4000; look.classList.toggle('off', !on.pic);
  const go = async (x, row) => {
    if (on.pic) await take; if (!on.link && !(on.pic && pic)) return toast('Choose what to send: the link or the picture');
    if (row) { row.disabled = true; row.append(h('small', null, 'Sent ✓')); } else closePops(); await say(x.id, { text: note.value.trim(), ...(on.link ? { url, title: (t.title || '').slice(0, 200) } : {}), ...(on.pic && pic ? { pic } : {}) }); if (!row) toast(T`Sent to ${x.name}`);
  };
  const all = chats().sort((a, b) => (C.last.get(b.id)?.at || 0) - (C.last.get(a.id)?.at || 0)), one = all.find(x => x.id === chat);
  pop($('[data-b=share]') || $('#toolbar'), [h('h3', null, 'Send this page'), look, h('div.btns', { style: 'justify-content:flex-start;padding:2px 8px 6px' }, chip('link', 'copy', 'Link', url), chip('pic', 'pic', 'Picture of the page', true)), note,
    ...(one ? [h('div.btns', null, h('button.btn.go', { onclick: () => go(one) }, T`Send to ${one.name}`))] : all.length ? all.map(x => h('button.row', { onclick: e => go(x, e.currentTarget) }, x.face(), h('span', null, raw(x.name)))) : [h('p.dim', null, 'You have no friends here yet. Send your code to somebody!'), item('Copy my friend code', 'copy', copyCode)])], { kind: 'share', width: 340 });
}

// ---------------------------------------------------------------- groups
function groupForm(g) {
  const pick = new Set(), can = [...links.values()].filter(L => L.f.ok && !g?.members.some(p => p.pub === L.f.pub)), n = field('Name of the group', () => ok(), g?.name || ''); n.maxLength = 60;
  if (!can.length && !g) return toast('You need a friend here for a group first');
  const ok = async () => {
    if (!n.value.trim()) return n.focus(); const add = can.filter(L => pick.has(L.f.pub)).map(L => L.f), name = n.value.trim(), first = !g; if (first && !add.length) return toast('Choose who should be in it'); if ((g?.members.length || 1) + add.length > 13) return toast('A group can have 13 members');
    closePops(); if (first) F.groups.push(g = { id: random(8).toHex(), name, members: [{ pub: me.pub, ...card() }] }); const same = g.name === name; g.name = name; g.members.push(...add.map(f => ({ pub: f.pub, ...who(f) }))); saveFriends(); await chatBoxes();
    if (add.length || !same) await say(g.id, { k: 'grp', add: add.map(f => f.pub), names: add.map(f => f.name) }); chatOpen(g.id);
  };
  pop(null, [h('h3', null, g ? 'The group' : 'New group'), n, ...(g ? g.members.map(p => h('div.row', null, avatarOf(p), h('span', null, p.pub === me.pub ? T`${F.name} (you)` : raw(p.name)))) : []), can.length ? h('p.dim', null, g ? 'Add somebody' : 'Who should be in it?') : null,
    ...can.map(L => h('button.row.pickrow', { role: 'checkbox', 'aria-checked': false, onclick: e => { const p = L.f.pub, on = !pick.has(p); on ? pick.add(p) : pick.delete(p); e.currentTarget.setAttribute('aria-checked', on); } }, h('i.dot'), avatarOf(L.f), h('span', null, raw(L.f.name)))), h('div.btns', null, h('button.btn', { onclick: closePops }, 'Cancel'), h('button.btn.go', { onclick: ok }, g ? 'Save' : 'Create'))], { kind: 'group', center: true, width: 360 }); if (!g) n.focus();
}
async function chatErase(chat) { const s = await msgs('readwrite'); for (const m of await dbDone(s.index('chat').getAll(inChat(chat)))) if (m.k !== 'left' || !m.wait) s.delete(m.id); C.last.delete(chat); delete F.fresh[chat]; saveFriends(); chatDraw(); chatLog(); }
async function groupLeave(g) { await say(g.id, { k: 'left' }); F.groups = F.groups.filter(x => x !== g); F.gone.push(g.id); if (C.at === g.id) C.at = ''; await chatErase(g.id); chatDraw(true); }
/** Asks before something that cannot be undone. */
const sure = (q, t, f) => pop(null, [h('h3', null, q), h('p', null, t), h('div.btns', null, h('button.btn', { onclick: closePops }, 'Cancel'), h('button.btn.go', { onclick: () => { closePops(); f(); } }, 'Yes'))], { kind: 'sure', center: true, width: 360 });

// ---------------------------------------------------------------- the websites
/** Their own pages, signed in as always. Prizma only reads the list of chats from them (ui/hub.js) and shows the chosen one beside its own list, so writing and calling work as the site does it. */
const APPS = { instagram: ['Instagram', 'https://www.instagram.com/direct/inbox/'], facebook: ['Facebook', 'https://www.facebook.com/messages/'], discord: ['Discord', 'https://discord.com/channels/@me'], whatsapp: ['WhatsApp', 'https://web.whatsapp.com/'], telegram: ['Telegram', 'https://web.telegram.org/k/'] };
const appFace = a => face({ url: APPS[a][1], icon: hub.get(a)?.icon, guess: 1 }), chatTab = () => S.tabs.find(t => t.kind === 'chat');
/** Opens the sites this person has chosen. The first time those they have been to already. They live as long as the page of messages. */
function hubStart() {
  if (S.incognito) return; if (S.set.hub.includes('auto')) { S.set.hub = Object.keys(APPS).filter(a => S.hist.some(e => site(e.url).endsWith(site(APPS[a][1])))); persist(); }
  for (const a of S.set.hub) if (APPS[a] && !hub.has(a)) { const t = { id: newId(), kind: 'web', app: a, url: APPS[a][1], title: APPS[a][0], hub: true, waking: true, list: [], out: false, full: true }; hub.set(a, t); send('open', { id: t.id, url: t.url, rect: { w: 1100 * devicePixelRatio, h: 760 * devicePixelRatio } }); }
}
/** The page of messages. */
const talks = () => S.incognito ? toast('There are no friends in private windows.') : openKind('chat');
const hubStop = () => { for (const t of hub.values()) send('close', { id: t.id }); hub.clear(); if (APPS[C.at.split(' ')[0]]) C.at = ''; };
function hubGone(id) { for (const [a, t] of hub) if (t.id === id) { hub.delete(a); if (C.at.startsWith(a)) C.at = ''; chatDraw(true); } }
const hubAsk = (t, a, arg) => t.live && send('hub', { id: t.id, app: t.app, a, arg });
setInterval(() => { if (chatTab()) for (const t of hub.values()) hubAsk(t, 'read', !t.full); }, 2e3);
/** "5 min", "3h", "14:20" → when that was, or nothing. */
function ago(s, now = Date.now()) {
  const c = /^(\d{1,2})[:.](\d\d)(\s*[ap]\.?m)?/i.exec(s); if (c) { const d = new Date(now); d.setHours(c[1] % 12 + (/p/i.test(c[3]) || !c[3] && c[1] > 11 ? 12 : 0), +c[2], 0, 0); return +d; }
  const m = /^(\d+)\s*(\p{L})/u.exec(s), k = m && { s: 1, m: 60, p: 60, h: 3600, ó: 3600, d: 86400, n: 86400, t: 86400, j: 86400, w: 604800 }[m[2].toLowerCase()]; return k && now - m[1] * k * 1e3;
}
function hubHeard({ id, v }) {
  const t = tabOf(id), j = JSON.stringify(v); if (!t?.hub || !v || t.was === j || t.list.length && !v.list?.length && !v.out) return; // a narrow page, or another part of it, has no list: the last one stays
  const first = !t.was; t.was = j; t.out = !!v.out; let at = Date.now(); const old = new Map(t.list.map(x => [x.key, x]));
  t.list = (Array.isArray(v.list) ? v.list : []).slice(0, 60).map(x => {
    const o = old.get(x.key), y = { key: text(x.key, 200), name: text(x.name, 80), text: text(x.text, 160), when: text(x.when, 20), pic: /^https:/.test(x.pic) ? x.pic : '', n: Math.min(99, +x.n || 0) }, fresh = !first && y.n && (!o || o.n < y.n || o.text !== y.text);
    y.at = at = fresh || o && o.text !== y.text ? Date.now() : o ? o.at : Math.min(ago(y.when) || at - 36e5, at - 1); if (fresh && !(C.at === `${t.app} ${y.key}` && chatSeen())) news(`${y.name} (${APPS[t.app][0]})`, y.text, `${t.app} ${y.key}`); return y;
  });
  chatDraw();
}
function hubSet(a, on) { S.set.hub = S.set.hub.filter(x => x !== a && x !== 'auto').concat(on ? a : []); persist(); if (on) { hubStart(); chatOpen(a + ' '); } else { const t = hub.get(a); if (t) { send('close', { id: t.id }); hubGone(t.id); } } chatDraw(true); }

// ---------------------------------------------------------------- the page
const chatSeen = () => { const t = chatTab(); return !!t && [S.active, S.side].includes(t.id) && (document.hasFocus() || !!chatPage.el?.matches(':hover')); };
addEventListener('focus', () => chatDraw());
const chats = () => !F?.groups ? [] : [...links.values()].filter(L => L.f.ok).map(L => ({ id: L.f.pub, name: L.f.name, here: isOn(L), L, face: () => avatarOf(L.f) })).concat(F.groups.map(g => ({ id: g.id, name: g.name, g, face: () => avatarOf({ emoji: '👥', color: COLORS[parseInt(g.id.slice(0, 4), 16) % COLORS.length] }) })));
const gist = m => m.k === 'miss' ? tr('Missed call') : m.k === 'left' ? tr('Left the group') : m.k === 'grp' ? tr('The group has changed') : m.text || (m.pic ? '🖼️ ' + (m.title || tr('Picture')) : m.title || pretty(m.url || ''));
const clock = at => { const d = new Date(at), old = Date.now() - at; return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString(S.lang, { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString(S.lang, old < 6 * 864e5 ? { weekday: 'short' } : { month: 'short', day: 'numeric' }); };
const unread = () => Object.values(F?.fresh || {}).reduce((a, n) => a + n, 0) + [...hub.values()].flatMap(t => t.list).filter(x => x.n).length;
function chatOpen(id) { C.at = id; C.n = 60; openKind('chat'); const [a, ...k] = id.split(' '), t = hub.get(a); if (t) { t.full = !k.join(' '); if (t.full) hubAsk(t, 'read'); else { hubAsk(t, 'open', k.join(' ')); setTimeout(() => chatSeen() && C.at === id && send('focus', { id: t.id }), 400); } } chatDraw(true); }
function chatPage() {
  if (!chatPage.el) {
    const find = field('Search', () => {}); find.oninput = () => { C.find = find.value.toLowerCase(); chatDraw(); };
    C.list = h('div.talks'); C.tabs = h('div.apps'); C.view = h('section.glass');
    chatPage.el = h('div.chat', { onpointerenter: () => chatDraw() }, h('div.duo', null, h('nav.glass', null, h('div.top', null, h('h2', null, 'Messages'), h('button.ib', { title: 'New group', onclick: () => F ? groupForm() : friendsMenu($('[data-b=friends]') || $('#toolbar')) }, icon('friends')), h('button.ib', { title: 'Add a platform', onclick: e => appsMenu(e.currentTarget) }, icon('plus'))), C.tabs, find, C.list), C.view));
  }
  hubStart(); chatDraw(true); return chatPage.el;
}
const appsMenu = b => pop(b, [h('h3', null, 'Where do you chat?'), h('p.dim', null, 'You sign in on the site itself, Prizma never sees your password. The sites stay open as long as this page does.'), ...Object.keys(APPS).map(a => h('div.row', null, appFace(a), h('span', null, raw(APPS[a][0])), h('button.sw', { role: 'switch', 'aria-checked': S.set.hub.includes(a), 'aria-label': APPS[a][0], onclick: () => { closePops(); hubSet(a, !S.set.hub.includes(a)); } })))], { kind: 'apps', width: 320 });
/** Brings the list up to date, and with `all` the chat beside it. */
function chatDraw(all) {
  const n = unread(), b = $('[data-b=chat]'); b?.replaceChildren(icon('chat'), n ? h('span.badge.num', null, raw(n > 99 ? '99+' : String(n))) : ''); if (!chatPage.el || !chatTab()) return;
  if (chatSeen() && F?.fresh?.[C.at]) { delete F.fresh[C.at]; saveFriends(); return chatDraw(all); }
  const seg = (k, el, title) => h('button' + (C.only === k ? '.on' : ''), { title, 'aria-label': title, onclick: () => { C.only = k; chatDraw(); } }, el); C.tabs.replaceChildren(seg('', h('span', null, 'All'), 'All'), seg('prizma', h('img.fav', { src: 'logo.svg', alt: '' }), 'Prizma'), ...[...hub.keys()].map(a => seg(a, appFace(a), APPS[a][0]))); C.tabs.hidden = !hub.size;
  const rows = [
    ...(C.only && C.only !== 'prizma' ? [] : chats().map(x => { const m = C.last.get(x.id); return { ...x, at: m?.at || 0, text: m ? (m.from ? x.g ? m.who.name + ': ' : '' : tr('You: ')) + gist(m) : x.g ? '' : status(x.L).data ?? tr(status(x.L)), when: m ? clock(m.at) : '', n: F.fresh[x.id] || 0 }; })),
    ...[...hub.values()].filter(t => !C.only || C.only === t.app).flatMap(t => t.list.map(x => ({ ...x, id: `${t.app} ${x.key}`, app: t.app, face: () => x.pic ? h('img.ava', { src: x.pic, alt: '' }) : avatarOf({ emoji: x.name[0] || '?', color: `hsl(${hue(x.name)} 45% 45%)` }) }))),
  ].filter(x => !C.find || (x.name + ' ' + x.text).toLowerCase().includes(C.find)).sort((a, b) => b.at - a.at);
  const wait = [...hub.values()].filter(t => !t.list.length && (!C.only || C.only === t.app)).map(t => h('button.row' + (C.at === t.app + ' ' ? '.sel' : ''), { onclick: () => chatOpen(t.app + ' ') }, appFace(t.app), h('div', null, raw(APPS[t.app][0]), h('small', null, t.out ? 'Sign in, and your chats appear here' : 'Opening…'))));
  C.list.replaceChildren(...wait, ...rows.map(x => h('button.row' + (C.at === x.id ? '.sel' : ''), { onclick: () => chatOpen(x.id) }, h('span.who1' + (x.here ? '.here' : ''), null, x.face(), x.app ? appFace(x.app) : null), h('div', null, raw(x.name), h('small', null, raw(x.text))), h('span.when', null, raw(x.when), x.n ? h('b', null, raw(String(x.n))) : null))),
    ...(rows.length || wait.length ? [] : [h('p.dim', null, F ? 'Nobody to write to yet. Add a friend, or a platform with the + button.' : 'Turn on friends to write to them, or add a platform with the + button.'), h('div.btns', { style: 'justify-content:flex-start' }, h('button.btn', { onclick: e => friendsMenu(e.currentTarget) }, 'Friends'), h('button.btn.go', { onclick: e => appsMenu(e.currentTarget) }, 'Add a platform'))]));
  if (all) chatView();
}
function chatView() {
  const [a, ...k] = C.at.split(' '), key = k.join(' '), t = hub.get(a), x = chats().find(x => x.id === C.at), back = h('button.ib.back', { title: 'Back', onclick: () => { C.at = ''; chatDraw(true); } }, icon('back')); $('.duo', chatPage.el).classList.toggle('in', !!(t || x)); C.log = null;
  if (t) {
    const p = t.list.find(x => x.key === key), tool = (ic, title, f, on) => h('button.ib' + (on ? '.lit' : ''), { title, onclick: f }, icon(ic));
    C.view.replaceChildren(h('header', null, back, appFace(a), h('div', null, raw(p?.name || APPS[a][0]), h('small', null, raw(p ? APPS[a][0] : ''))), tool('reload', 'Reload', () => send('nav', { id: t.id, a: 'reload' })), key ? tool('win', 'The whole page', () => { t.full = !t.full; hubAsk(t, 'read', !t.full); chatView(); }, t.full) : null), h('div.place', { 'data-id': t.id }, h('span.spin')));
  } else if (x) {
    const box = h('textarea.field', { placeholder: 'Message…', rows: 1, maxLength: 4000, 'aria-label': 'Message…', onkeydown: e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); go(); } }, onpaste: e => { const f = [...e.clipboardData.files].find(f => f.type.startsWith('image/')); if (f) { e.preventDefault(); sendPic(x.id, f); } } }), go = () => { const v = box.value.trim(); if (!v) return; box.value = ''; say(x.id, { text: v }); };
    const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: () => { const f = file.files[0]; file.value = ''; if (f) sendPic(x.id, f); } }), tool = (ic, title, f) => h('button.ib', { title, onclick: f }, icon(ic)); C.log = h('div.log.talk-log', { role: 'log' });
    C.view.replaceChildren(h('header', null, back, x.face(), h('div', null, raw(x.name), h('small', null, x.g ? raw(x.g.members.map(p => p.name).join(', ')) : status(x.L))), ...(x.L ? [tool('phone', 'Voice call', () => ring(x.L, false)), tool('cam', 'Video call', () => ring(x.L, true))] : []), tool('menu', 'More', e => chatMenu(x, e.currentTarget))), C.log,
      h('footer', null, tool('share', 'Send a page', () => { const s = tabOf(S.side), t = cur(); sendPage(t.kind === 'web' ? t : s?.kind === 'web' ? s : null, x.id); }), tool('pic', 'Send a picture', () => file.click()), file, box, tool('send', 'Send', go))); chatLog(true); if (S.active === chatTab()?.id) setTimeout(() => box.focus());
  } else C.view.replaceChildren(h('div.none', null, icon('chat'), h('h3', null, 'Everybody in one place'), h('p.dim', null, 'Your Prizma friends, your groups, and the people from your other platforms. Choose a chat on the left.')));
  relens(); layout();
}
const chatMenu = (x, b) => pop(b, [x.g ? item('Members and name', 'friends', () => groupForm(x.g)) : item('Invite to browse together', 'eye', () => invite(x.L)), h('hr'), item('Delete this conversation here', 'stop', () => sure('Delete the conversation?', 'It disappears from this computer for good. The others keep theirs.', () => chatErase(x.id))), x.g ? item('Leave the group', 'stop', () => sure(T`Leave ${x.name}?`, 'Your messages of the group are deleted from this computer.', () => groupLeave(x.g))) : null], { kind: 'talk', width: 300 });
/** Puts the messages of the open chat in their place; stays where the reader is unless they are at the end. */
let logRun = 0;
async function chatLog(end) {
  const log = C.log, chat = C.at, run = ++logRun; if (!log) return; const l = (await latest(chat, C.n + 1)).reverse(), more = l.length > C.n; if (run !== logRun || log !== C.log) return; if (more) l.shift();
  const low = end || log.scrollHeight - log.scrollTop - log.clientHeight < 80, from = log.scrollHeight - log.scrollTop, urls = C.urls; C.urls = []; const g = groupOf(chat), src = b => { const u = URL.createObjectURL(b); C.urls.push(u); return u; }; let day = '', prev;
  log.replaceChildren(...(more ? [h('button.btn', { onclick: () => { C.n += 60; chatLog(); } }, 'Earlier messages')] : []), ...(l.length ? [] : [h('p.dim.sys', null, 'Say hello! 👋 Only the two sides can read what is written here.')]), ...l.flatMap(m => { const d = new Date(m.at).toLocaleDateString(S.lang, { weekday: 'long', month: 'long', day: 'numeric' }), r = [...(d === day ? [] : [h('p.dim.sys', null, raw(day = d))]), bubble(m, g && m.from && (prev?.from !== m.from || prev.k !== 'say'), src)]; prev = m; return r; }));
  urls.forEach(u => URL.revokeObjectURL(u)); log.scrollTop = low ? 1e9 : log.scrollHeight - from; if (low) for (const i of $$('img.shot', log)) i.decode().then(() => { if (log === C.log) log.scrollTop = 1e9; }, () => {});
}
function bubble(m, named, src) {
  const by = m.from ? m.who.name : F.name; if (m.k !== 'say') return h('p.dim.sys', null, m.k === 'miss' ? m.from ? T`${by} tried to call you` : 'They did not answer your call' : m.k === 'left' ? T`${by} left the group` : m.names?.length ? T`${by} added: ${m.names.join(', ')}` : T`${by} changed the group`);
  const words = (m.text || '').split(/(https?:\/\/[^\s<>"]+)/).map((s, i) => i % 2 ? h('a', { href: '#', title: s, onclick: e => { e.preventDefault(); const u = webUrl(s); if (u) newTab(u); } }, raw(s)) : raw(s));
  return h('div.say' + (m.from ? '' : '.mine'), { 'data-id': m.id, title: new Date(m.at).toLocaleString(S.lang) }, named ? h('b', { style: `color:${m.who.color}` }, raw(`${m.who.emoji} ${m.who.name}`)) : null,
    m.pic ? (() => { const u = src(m.pic), i = h('img.shot', { src: u, alt: m.title || '' }); return h('button.zoom', { 'aria-label': 'Picture', onclick: () => picShow(m.pic) }, i); })() : null,
    m.url ? h('button.link', { onclick: () => newTab(m.url) }, h('span.ltr', { style: `--hue:${hue(site(m.url))}` }, raw(site(m.url)[0].toUpperCase())), h('div', null, raw(m.title || pretty(m.url)), h('small', null, raw(site(m.url))))) : null, m.text ? h('p', null, words) : null,
    h('small', null, raw(new Date(m.at).toLocaleTimeString(S.lang, { hour: '2-digit', minute: '2-digit' })), m.from ? null : h('span.tick', null, raw(m.wait ? '✓' : '✓✓'))));
}
function picShow(b) { const u = URL.createObjectURL(b); pop(null, [h('img.big', { src: u, alt: '' }), h('div.btns', null, h('button.btn', { onclick: () => h('a', { href: u, download: `prizma-${Date.now()}.webp` }).click() }, 'Save'), h('button.btn.go', { onclick: closePops }, 'Close'))], { kind: 'pic', center: true, width: Math.min(1100, innerWidth * .8) }); }

// ---------------------------------------------------------------- calls between two friends
let call = null;
/** The box of the call floats over every page, so one can go on browsing. */
function callBox(c) {
  const b = (ic, title, f, cls = '') => h('button.ib' + cls, { title, onclick: f }, icon(ic)), far = h('video', { autoplay: true, playsInline: true }), near = h('video.near', { autoplay: true, muted: true, playsInline: true, hidden: true }), line = h('small'), row = h('div.btns');
  c.far = far; c.near = near; c.say = t => { line.textContent = tr(t); };
  c.el = h('div.call', null, h('div.film2', null, avatarOf(c.L.f), far, near), h('div.name', null, h('b', null, raw(c.L.f.name)), line), row); far.onresize = () => { c.el.classList.toggle('seen', far.videoWidth > 2); layout(); };
  c.draw = () => row.replaceChildren(...(c.out || c.taken ? [b('mic', c.quiet ? 'Unmute' : 'Mute', () => { c.quiet = !c.quiet; for (const t of c.mic?.getTracks() || []) t.enabled = !c.quiet; c.draw(); }, c.quiet ? '.red' : ''), b('cam', 'Camera', () => callCam(c, !c.cam), c.cam ? '.lit' : ''), b('full', 'Bigger', () => { c.el.classList.toggle('large'); layout(); }), b('phone', 'Hang up', () => callEnd(''), '.red.hang')] : [b('phone', 'Hang up', () => callEnd('', 'no'), '.red.hang'), b('phone', 'Answer', () => callTake(c), '.green'), ...(c.video ? [b('cam', 'Answer with camera', () => callTake(c, true), '.green')] : [])]));
  c.el.onpointerdown = e => { if (e.target.closest('button')) return; const r = c.el.getBoundingClientRect(); c.el.setPointerCapture(e.pointerId); c.el.onpointermove = m => { c.el.style.cssText = `left:${Math.max(0, Math.min(innerWidth - r.width, r.x + m.clientX - e.clientX))}px;top:${Math.max(0, Math.min(innerHeight - r.height, r.y + m.clientY - e.clientY))}px;right:auto;bottom:auto`; layout(); }; c.el.onlostpointercapture = () => { c.el.onpointermove = null; }; };
  c.draw(); document.body.append(c.el); layout(); setTimeout(layout, 500);
}
async function callCam(c, on) {
  c.cam?.getTracks().forEach(t => t.stop()); c.cam = null; if (on) try { c.cam = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 } }); } catch { toast('The camera cannot be used'); } if (call !== c) return c.cam?.getTracks().forEach(t => t.stop());
  c.near.srcObject = c.cam; c.near.hidden = !c.cam; await c.pic?.sender.replaceTrack(c.cam?.getTracks()[0] || null); c.draw();
}
/** The line itself. Both kinds of track exist from the start, so the camera can be switched without asking the other side. */
async function callLine(c) {
  const pc = c.pc = new RTCPeerConnection(ICE), s = c.far.srcObject = new MediaStream(); pc.ontrack = e => s.addTrack(e.track); let voice;
  pc.onconnectionstatechange = () => { if (call !== c) return; const st = pc.connectionState; if (st === 'connected' && !c.beat) { clearInterval(c.again); clearTimeout(c.late); const t0 = Date.now(), f = () => { const x = Math.floor((Date.now() - t0) / 1e3); c.say(`${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`); }; c.beat = setInterval(f, 1e3); f(); } else if (st === 'failed') callEnd('The two networks could not reach each other. Another network, for example a phone’s hotspot, may help.'); };
  if (c.out) { voice = pc.addTransceiver('audio'); c.pic = pc.addTransceiver('video'); } else { await pc.setRemoteDescription({ type: 'offer', sdp: c.sdp }); [voice, c.pic] = pc.getTransceivers(); if (!c.pic) throw new Error('no picture line'); voice.direction = c.pic.direction = 'sendrecv'; }
  try { c.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); await voice.sender.replaceTrack(c.mic.getTracks()[0]); } catch { toast('The microphone cannot be used, they will not hear you'); }
  if (c.video) await callCam(c, true); if (call !== c) return callOff(c); await pc.setLocalDescription(); await gathered(pc); return call === c && pc.localDescription.sdp;
}
async function ring(L, video) {
  if (call) return toast('You are in a call already'); if (!isOn(L)) toast(T`${L.f.name} is not here right now, but I am trying`); const c = call = { L, video, out: true, id: random(8).toHex() }; callBox(c); c.say('Calling…');
  const sdp = await callLine(c).catch(e => { console.error(e); callEnd('The call did not work'); }); if (!sdp) return; const o = { t: 'call', a: 'ring', id: c.id, video, sdp }; post(L, o); c.again = setInterval(() => post(L, o), 4e3); // whoever comes online meanwhile hears it too
  c.late = setTimeout(() => { callEnd('No answer'); say(L.f.pub, { k: 'miss' }); }, 45e3);
}
async function callTake(c, cam) { c.taken = true; c.video = !!cam; quietTone(c); clearTimeout(c.late); c.draw(); c.say('Connecting…'); const sdp = await callLine(c).catch(e => { console.error(e); callEnd('The call did not work'); }); if (sdp) post(c.L, { t: 'call', a: 'take', id: c.id, sdp }); }
function callHeard(L, m) {
  if (!L.f.ok || !HEX.test(m.id)) return; const c = call?.L === L && call.id === m.id ? call : null;
  if (m.a === 'ring' && typeof m.sdp === 'string') { if (c || callHeard.done === m.id) return; if (call) return post(L, { t: 'call', a: 'busy', id: m.id }); const n = call = { L, id: m.id, video: !!m.video, sdp: m.sdp }; callBox(n); n.say(m.video ? 'Video call' : 'Voice call'); n.tone = tone(); send('news', { title: L.f.name, body: tr(m.video ? 'Video call' : 'Voice call') }); n.late = setTimeout(() => callEnd(''), 5e4); }
  else if (!c) return; else if (m.a === 'take' && c.out && !c.taken && typeof m.sdp === 'string') { c.taken = true; clearInterval(c.again); clearTimeout(c.late); c.say('Connecting…'); c.pc.setRemoteDescription({ type: 'answer', sdp: m.sdp }).catch(() => callEnd('The call did not work')); }
  else if (m.a === 'no' || m.a === 'end' || m.a === 'busy') callEnd(m.a === 'busy' ? 'They are in another call' : m.a === 'no' && c.out ? T`${L.f.name} cannot answer now` : c.taken ? 'The call is over' : '', 'told');
}
const quietTone = c => { c.tone?.close(); c.tone = null; };
function callOff(c) { for (const s of [c.mic, c.cam]) s?.getTracks().forEach(t => t.stop()); c.pc?.close(); }
function callEnd(note, how) {
  const c = call; if (!c) return; call = null; callHeard.done = c.id; if (how !== 'told') post(c.L, { t: 'call', a: how || 'end', id: c.id }); clearInterval(c.again); clearInterval(c.beat); clearTimeout(c.late); quietTone(c); callOff(c); c.el.remove(); layout(); if (note) toast(note);
}
/** Two soft notes every other second until somebody answers. */
function tone() { const a = new AudioContext(), g = a.createGain(); g.connect(a.destination); g.gain.value = 0; for (let i = 0; i < 25; i++) for (const [d, f] of [[0, 659], [.22, 880]]) { const o = a.createOscillator(), e = a.createGain(), t = a.currentTime + i * 2 + d; o.frequency.value = f; o.connect(e); e.connect(a.destination); e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(.12, t + .03); e.gain.exponentialRampToValueAtTime(.001, t + .5); o.start(t); o.stop(t + .55); } return a; }
