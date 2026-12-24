'use strict';
// Friends and browsing together, without a server of our own: free public MQTT relays pass the messages on.
// Anybody can listen there, so everything is encrypted here, end to end, and topic names are derived from the keys.
// shortcut: public relays promise no uptime, switch RELAYS (and the CSP in index.html) to an own one if they get unreliable
const RELAYS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];

// ---------------------------------------------------------------- bytes and keys
const enc = new TextEncoder(), dec = new TextDecoder(), subtle = crypto.subtle, X = { name: 'X25519' }, URL64 = { alphabet: 'base64url', omitPadding: true };
const b64 = b => new Uint8Array(b).toBase64(URL64), unb64 = s => Uint8Array.fromBase64(s, { alphabet: 'base64url' }), random = n => crypto.getRandomValues(new Uint8Array(n));
const cat = (...a) => { const r = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { r.set(x, i); i += x.length; } return r; };
async function derive(secret, info) {
  const k = await subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits', 'deriveKey']), p = part => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: enc.encode(`prizma1 ${part} ${info}`) });
  return { key: await subtle.deriveKey(p('key'), k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']), topic: 'prizma1/' + new Uint8Array(await subtle.deriveBits(p('topic'), k, 128)).toHex() };
}
const seal = async (key, o) => { const iv = random(12); return cat(iv, new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(o))))); };
const unseal = async (key, b) => { try { const o = JSON.parse(dec.decode(await subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, key, b.slice(12)))); return o && typeof o === 'object' ? o : null; } catch { return null; } };
const secretWith = async pub => subtle.deriveBits({ name: 'X25519', public: await subtle.importKey('raw', pub, X, false, []) }, me.priv, 256);
const sum = async pub => new Uint8Array(await subtle.digest('SHA-256', pub)).slice(0, 2);
const friendCode = async pub => { const b = unb64(pub); return 'PZB-' + b64(cat(b, await sum(b))); };
/** The key in a friend code, or '' when it was copied wrong. */
async function readCode(code) { try { const b = unb64(code.trim().slice(4)), k = b.slice(0, 32); return b.length === 34 && b64(await sum(k)) === b64(b.slice(32)) ? b64(k) : ''; } catch { return ''; } }
/** True once for each message: the same one comes from several relays, and strangers could send an old one again. */
function fresh(w, n) {
  if (!Number.isSafeInteger(n) || w.got.has(n) || n < w.max - 3e4) return false;
  w.got.add(n); if (n > w.max) w.max = n; if (w.got.size > 900) w.got = new Set([...w.got].filter(x => x >= w.max - 3e4)); return true;
}

// ---------------------------------------------------------------- relays
const topics = new Map(), relays = RELAYS.map(url => ({ url, wait: 2e3 })), str = s => { const b = enc.encode(s); return cat([b.length >> 8, b.length & 255], b); };
let online = false;
const packet = (head, body) => { const l = []; let n = body.length; do { l.push(n % 128 | (n > 127 ? 128 : 0)); n >>= 7; } while (n); return cat([head, ...l], body); };
function dial(r) {
  clearTimeout(r.timer); if (!online || r.ws) return; const ws = r.ws = new WebSocket(r.url, 'mqtt'); ws.binaryType = 'arraybuffer'; let buf = new Uint8Array(), ping, heardAt = Date.now();
  ws.onopen = () => ws.send(packet(0x10, cat(str('MQTT'), [4, 2, 0, 60], str('pz' + random(8).toHex()))));
  ws.onmessage = e => {
    heardAt = Date.now(); buf = cat(buf, new Uint8Array(e.data));
    for (;;) { // a frame may hold several packets, or a part of one
      let n = 0, i = 1, bits = 0; do { if (i >= buf.length) return; n |= (buf[i] & 127) << bits; bits += 7; } while (buf[i++] & 128 && bits < 28);
      if (n > 1e5) return ws.close(); if (buf.length < i + n) return;
      const kind = buf[0] >> 4, b = buf.slice(i, i + n); buf = buf.slice(i + n);
      if (kind === 2) {
        if (b[1]) return ws.close(); r.up = true; r.wait = 2e3; for (const t of topics.keys()) subscribe(r, t);
        ping = setInterval(() => Date.now() - heardAt > 1e5 ? ws.close() : ws.send(packet(0xc0, [])), 45e3); greet(); mailAgain(r);
      } else if (kind === 3) { const l = b[0] << 8 | b[1], t = dec.decode(b.slice(2, 2 + l)); (topics.get(t) || topics.get(t.replace(/[^/]+$/, '+')))?.(b.slice(2 + l)); }
    }
  };
  ws.onclose = () => { clearInterval(ping); r.up = false; r.ws = null; if (online) { r.timer = setTimeout(dial, r.wait, r); r.wait = Math.min(r.wait * 2, 3e5); } };
}
const subscribe = (r, t) => r.up && r.ws.send(packet(0x82, cat([0, 1], str(t), [0])));
const listen = (t, f) => { topics.set(t, f); relays.forEach(r => subscribe(r, t)); };
const unlisten = t => { topics.delete(t); relays.forEach(r => r.up && r.ws.send(packet(0xa2, cat([0, 2], str(t))))); };
const publish = (t, b, keep, to = relays) => to.forEach(r => r.up && r.ws.send(packet(keep ? 0x31 : 0x30, cat(str(t), b))));
addEventListener('online', () => relays.forEach(r => { r.wait = 2e3; dial(r); }));

// ---------------------------------------------------------------- what may leave this computer
const SKIP = 'accounts.google.com, mail.google.com, outlook.live.com, outlook.office.com, login.live.com, login.microsoftonline.com, messenger.com, web.whatsapp.com, paypal.com';
/** An address of the public web, or ''. Used on what we send and on everything others send. */
function webUrl(u) {
  try { const x = new URL(u), n = x.hostname; return /^https?:$/.test(x.protocol) && n.includes('.') && !/^\[|^[\d.]+$|\.(local|lan|internal|localhost|home|arpa|test)\.?$/.test(n) && x.href.length < 3e3 && !x.username && !x.password ? x.href : ''; } catch { return ''; }
}
const skipped = u => { const n = new URL(u).hostname; return F.skip.split(/[\s,;]+/).some(s => s && (n === s || n.endsWith('.' + s))); };
const shareable = u => webUrl(u) && !skipped(u) ? webUrl(u) : '';
/** Without the query, which can carry search words and tokens. */
const tidy = u => { const x = new URL(u), v = isYT(u) && x.searchParams.get('v'); return x.origin + x.pathname + (v ? '?v=' + encodeURIComponent(v) : ''); };
const LEVELS = { off: ['Nothing', 'You look offline to them'], on: ['Only that I am online', 'Nothing about the pages'], site: ['The name of the site too', 'For example: youtube.com'], full: ['The title and link of the page too', 'One click opens what you are looking at'] };
function mine(level) {
  const t = cur(), u = t?.kind === 'web' && shareable(t.url), o = { t: 'st', ...card() }; if (!u || level === 'on') return o;
  o.site = site(u); if (level === 'full') { o.url = tidy(u); o.title = (t.title || '').slice(0, 120); } return o;
}

// ---------------------------------------------------------------- friends
/** Saved: key pair, name, list of friends with what each may see. Nothing exists or connects until the user switches it on. */
let F = null, me = null, yielded = false; const links = new Map(), asks = new Map(), invites = new Map();
const saveFriends = debounce(() => store('friends', F), 400), stamp = () => F.n = Math.max(Date.now(), (F.n || 0) + 1);
const text = (s, n) => typeof s === 'string' ? s.slice(0, n) : '', color = c => /^#[0-9a-f]{6}$/i.test(c) ? c : '#7c9cff';
const who = m => ({ name: text(m.name, 40).trim() || tr('Nameless'), emoji: text(m.emoji, 8) || '💎', color: color(m.color) });
const card = () => { const p = S.profiles.find(p => p.id === S.profile) || {}; return { name: F.name, emoji: p.emoji, color: p.color }; };
const isOn = L => Date.now() - L.at < 15e4, status = L => !L.f.ok ? 'Has not accepted your request yet' : !isOn(L) ? 'Not here' : raw(L.st.title || L.st.site || 'Online');

/** Takes the friend list into this window; only one window may hold it, or everything would happen twice. */
function friendsStart(saved, steal) {
  if (S.incognito || !saved?.key || F) return;
  navigator.locks.request('friends', steal ? { steal: true } : { ifAvailable: true }, async lock => {
    if (!lock) return friendsWait();
    F = { list: [], deny: [], skip: SKIP, ...saved }; me = { pub: F.key.x, priv: await subtle.importKey('jwk', F.key, X, false, ['deriveBits']) };
    yielded = false; online = true; for (const f of F.list) await link(f); listen(await inbox(me.pub) + '/+', gotAsk); await chatStart(); relays.forEach(dial); friendsDraw(); return new Promise(() => {});
  }).catch(e => { if (e.name !== 'AbortError') console.error(e); leave(); chatStop(); online = false; relays.forEach(r => { clearTimeout(r.timer); r.ws?.close(); }); links.clear(); topics.clear(); asks.clear(); F = me = null; friendsWait(); friendsDraw(); });
}
/** Another window has the list: take it over when that one closes. */
function friendsWait() { yielded = true; navigator.locks.request('friends', () => send('friends')); }
async function friendsCreate(name) {
  const k = await subtle.exportKey('jwk', (await subtle.generateKey(X, true, ['deriveBits'])).privateKey), saved = { key: { kty: k.kty, crv: k.crv, x: k.x, d: k.d }, name };
  store('friends', saved); friendsStart(saved);
}
async function link(f) {
  const pub = unb64(f.pub), s = await secretWith(pub), L = { f, tx: await derive(s, me.pub), rx: await derive(s, f.pub), ask: (await derive(s, 'ask ' + me.pub)).topic.slice(8), win: { max: f.n || 0, got: new Set() }, at: 0, st: {}, sent: '' };
  links.set(f.pub, L); listen(L.rx.topic, b => heard(L, b)); return L;
}
const post = async (L, o) => publish(L.tx.topic, await seal(L.tx.key, { ...o, n: stamp() }));
const inbox = async pub => 'prizma1/in/' + new Uint8Array(await subtle.digest('SHA-256', enc.encode('in ' + pub))).slice(0, 16).toHex();
/** Friend request. The outer layer uses a one-time key, so nobody else learns who asks whom; the inner one proves who sent it. */
async function sendAsk(L) {
  const once = await subtle.generateKey(X, true, ['deriveBits']), s = await subtle.deriveBits({ name: 'X25519', public: await subtle.importKey('raw', unb64(L.f.pub), X, false, []) }, once.privateKey, 256);
  const box = await seal((await derive(s, 'ask')).key, { pub: me.pub, box: b64(await seal(L.tx.key, { ...card(), n: stamp() })) });
  publish(`${await inbox(L.f.pub)}/${L.ask}`, cat(new Uint8Array(await subtle.exportKey('raw', once.publicKey)), box), true); // kept by the relay for when they come online
}
const clearAsk = async L => publish(`${await inbox(L.f.pub)}/${L.ask}`, new Uint8Array(), true);
async function gotAsk(b) {
  try {
    if (b.length < 60 || asks.size > 30) return; const o = await unseal((await derive(await secretWith(b.slice(0, 32)), 'ask')).key, b.slice(32)); if (!o || o.pub === me.pub) return;
    const c = await unseal((await derive(await secretWith(unb64(o.pub)), o.pub)).key, unb64(o.box)); if (!c) return;
    const L = links.get(o.pub); if (L) { if (!L.f.ok) agreed(L); return post(L, { t: 'acc', ...card() }); }
    if (F.deny.includes(o.pub) || asks.has(o.pub)) return; asks.set(o.pub, who(c)); toast(T`${who(c).name} wants to be your friend 👋`); friendsDraw();
  } catch { /* not a real request */ }
}
function agreed(L) { L.f.ok = true; saveFriends(); chatBoxes(); clearAsk(L); toast(T`${L.f.name} is now your friend 🎉`); share(L, true); }
async function heard(L, b) {
  const m = await unseal(L.rx.key, b); if (!m || links.get(L.f.pub) !== L || !fresh(L.win, m.n)) return; L.f.n = L.win.max;
  if (m.t === 'bye') { drop(L); return toast(T`${L.f.name} removed you from their friends`); }
  if (m.name) Object.assign(L.f, who(m)); if (!L.f.ok) agreed(L);
  if (m.t === 'st') { if (!isOn(L)) share(L, true); L.at = Date.now(); const url = webUrl(m.url); L.st = { site: text(m.site, 80), title: url && text(m.title, 120), url }; }
  if (m.t === 'off') L.at = 0;
  if (m.t === 'call') callHeard(L, m);
  if (m.t === 'inv' && /^PZR-[\w-]{22}$/.test(m.room) && R?.code !== m.room) { invites.set(L.f.pub, m.room); toast(T`${L.f.name} invites you to browse together 🍿`); if (!popped()) askJoin(L); }
  saveFriends(); friendsDraw();
}
/** Tells one friend what they may see; without `force` only when it changed. */
function share(L, force) {
  const level = F.hidden ? 'off' : L.f.share; if (!L.f.ok) return; const o = level === 'off' ? { t: 'off' } : mine(level), j = JSON.stringify(o);
  if (j === L.sent && (!force || level === 'off')) return; L.sent = j; post(L, o);
}
const shareAll = force => { if (F) for (const L of links.values()) share(L, force); };
const activity = debounce(shareAll, 2500);
const greet = debounce(() => { if (!F) return; for (const L of links.values()) L.f.ok ? (L.sent = '', share(L, true)) : sendAsk(L); if (R) cast({ t: 'hi', ...card() }); }, 600);
setInterval(() => { shareAll(true); friendsDraw(); }, 45e3);
addEventListener('pagehide', () => { callEnd(''); if (F) { for (const L of links.values()) if (L.sent) post(L, { t: 'off' }); leave(); } });
function drop(L) { links.delete(L.f.pub); unlisten(L.rx.topic); F.list = F.list.filter(f => f !== L.f); invites.delete(L.f.pub); saveFriends(); chatBoxes(); if (C.at === L.f.pub) C.at = ''; friendsDraw(); }
async function befriend(pub, info, ok) {
  F.deny = F.deny.filter(p => p !== pub); asks.delete(pub); const f = { pub, ...info, ok }; F.list.push(f); saveFriends(); const L = await link(f);
  if (ok) { chatBoxes(); post(L, { t: 'acc', ...card() }); share(L, true); } else { sendAsk(L); toast('Request sent. It arrives even if they are not at their computer now.'); } friendsDraw();
}
async function addFriend(code) {
  if (!F) return toast('Turn on friends in the toolbar first 👥'); const pub = await readCode(code);
  if (!pub) return toast('Wrong code. Copy the whole of it again!'); if (pub === me.pub) return toast('This is your own code 😄'); if (links.has(pub)) return toast('Already on your list');
  const c = asks.get(pub); askShare(c?.name || tr('your new friend'), 'on', share => befriend(pub, { name: tr('New friend'), emoji: '💎', color: '#7c9cff', ...c, share }, !!c));
}

// ---------------------------------------------------------------- friends: what the user sees
function askShare(name, level, done) {
  const rows = Object.entries(LEVELS).map(([k, [a, b]]) => h('button.row.pickrow', { role: 'radio', 'aria-checked': k === level, onclick: e => { level = k; rows.forEach(r => r.setAttribute('aria-checked', r === e.currentTarget)); } }, h('i.dot'), h('div', null, a, h('small', null, b))));
  pop(null, [h('h3', null, T`What may ${name} see of you?`), h('div', { role: 'radiogroup' }, rows), h('p.dim', null, 'Nothing is ever shown from private windows. You can change this any time, and exclude websites under Settings → Friends.'), h('div.btns', null, h('button.btn', { onclick: closePops }, 'Cancel'), h('button.btn.go', { onclick: () => { closePops(); done(level); } }, 'OK'))], { kind: 'share', center: true, width: 380 });
}
const copy = async (t, note) => { const a = h('textarea', { value: t, style: 'position:fixed;opacity:0' }); document.body.append(a); a.select(); document.execCommand('copy'); a.remove(); toast(note); };
const copyCode = async () => copy(await friendCode(me.pub), 'Your friend code is on the clipboard, send it to somebody!');
const nameOf = () => S.set.name || S.profiles.find(p => p.id === S.profile)?.name || '';
const field = (ph, f, value = '') => { const i = h('input.field', { placeholder: ph, value, spellcheck: false, maxLength: 80, 'aria-label': ph, onkeydown: e => { if (e.key === 'Enter' && i.value.trim()) f(i.value.trim()); } }); return i; };
const friendRow = L => h('button.row.friend' + (isOn(L) ? '.here' : ''), { title: L.st.url || '', onclick: e => friendMenu(L, e) }, avatarOf(L.f), h('div', null, raw(L.f.name), h('small', null, status(L))));
function friendMenu(L, e) {
  const u = isOn(L) && L.st.url, at = e.currentTarget.getBoundingClientRect(), spot = new MouseEvent('click', { clientX: at.x + at.width / 2, clientY: at.y });
  pop(spot, [h('h3', null, `${L.f.emoji} ${L.f.name}`), u ? item('Open what they are looking at', 'eye', () => newTab(u)) : null, ...(L.f.ok ? [item('Write a message', 'chat', () => chatOpen(L.f.pub)), item('Voice call', 'phone', () => ring(L, false)), item('Video call', 'cam', () => ring(L, true)), item('Invite to browse together', 'friends', () => invite(L))] : []), item('What do they see of me?', 'eye', () => askShare(L.f.name, L.f.share, v => { L.f.share = v; saveFriends(); L.sent = ''; share(L, true); }), LEVELS[L.f.share][0]),
    h('hr'), item(L.f.ok ? 'Remove friend' : 'Withdraw request', 'stop', () => { clearAsk(L); post(L, { t: 'bye' }); F.deny.push(L.f.pub); drop(L); })], { kind: 'friend', width: 300 });
}
function friendsMenu(b) {
  const o = { kind: 'friends', width: 340 }; if (S.incognito) return pop(b, [h('h3', null, 'Friends'), h('p.dim', null, 'There are no friends in private windows: nobody can ever see what you do here.')], o);
  if (yielded) return pop(b, [h('h3', null, 'Friends'), h('p.dim', null, 'Your friend list is in another Prizma window right now.'), h('div.btns', null, h('button.btn.go', { onclick: () => { closePops(); send('friends'); } }, 'Bring it here'))], o);
  if (!F) {
    const i = field('What name should your friends see?', go, nameOf()); function go() { if (!i.value.trim()) return i.focus(); closePops(); friendsCreate(i.value.trim().slice(0, 40)); toast('Done, you have a friend code 🎉'); }
    pop(b, [h('h3', null, 'Friends and browsing together'), h('p', null, 'See each other, invite each other, and watch any page or video together.'), h('p.dim', null, 'You decide what each friend sees. Every message is end-to-end encrypted; the relay servers only see your IP address.'), i, h('div.btns', null, h('button.btn.go', { onclick: go }, 'Turn it on'))], o); return i.focus();
  }
  pop(b, friendsKids(), o);
}
function friendsKids() {
  const L = [...links.values()].sort((a, b) => isOn(b) - isOn(a) || a.f.name.localeCompare(b.f.name, S.lang)), add = field('Paste a friend code or room code', v => { closePops(); byCode(v) || toast('This is not a Prizma code'); });
  return [...[...asks].map(([pub, c]) => h('div.row', null, avatarOf(c), h('span', null, T`${c.name} wants to be your friend`), h('button.btn', { onclick: () => { F.deny.push(pub); asks.delete(pub); saveFriends(); closePops(); friendsDraw(); } }, 'No'), h('button.btn.go', { onclick: () => askShare(c.name, 'on', share => befriend(pub, { ...c, share }, true)) }, 'Accept'))),
    ...[...invites].map(([pub]) => links.get(pub)).filter(Boolean).map(L => h('div.row', null, avatarOf(L.f), h('span', null, T`${L.f.name} is waiting in a room`), h('button.btn.go', { onclick: () => askJoin(L) }, 'Have a look'))), asks.size || invites.size ? h('hr') : null,
    h('h3', null, F.hidden ? 'Friends (you are invisible now)' : 'Friends'), ...L.map(friendRow), L.length ? null : h('p.dim', null, 'Still empty. Send your code to somebody or paste theirs.'), add, h('hr'), item('Copy my friend code', 'copy', copyCode),
    R ? item('Open our room', 'friends', roomShow) : item('Start browsing together', 'friends', () => roomNew()), item(F.hidden ? 'Become visible again' : 'Become invisible', 'mask', () => { F.hidden = !F.hidden; saveFriends(); shareAll(true); }), item('Settings', 'gear', () => { S.page = 'Friends'; openKind('settings'); redrawSettings(); })];
}
function friendsDraw() {
  $('[data-b=friends]')?.replaceChildren(icon('friends'), asks.size + invites.size ? h('span.badge') : F && [...links.values()].some(isOn) ? h('span.badge.on') : '');
  if (F && !popped()?.contains(document.activeElement)) refill('friends', friendsKids); chatDraw();
}
function friendsSettings() {
  if (!F) return h('p.dim', null, S.incognito ? 'There are no friends in private windows.' : 'You can turn it on with the 👥 button of the toolbar.');
  const skip = h('textarea.field', { value: F.skip, spellcheck: false, style: 'min-height:90px', oninput: debounce(e => { F.skip = e.target.value.toLowerCase(); saveFriends(); shareAll(); }, 500) });
  return h('div', null, h('div.opt', null, h('div.lab', null, 'Your name for your friends'), h('input.field', { value: F.name, maxLength: 40, style: 'max-width:240px', onchange: e => { F.name = e.target.value.trim() || F.name; saveFriends(); shareAll(true); } })),
    ...F.list.map(f => h('div.opt', null, avatarOf(f), h('div.lab', null, raw(f.name), h('small', null, T`They see: ${tr(LEVELS[f.share][0])}`)), h('button.btn', { onclick: () => askShare(f.name, f.share, v => { f.share = v; const L = links.get(f.pub); saveFriends(); L.sent = ''; share(L, true); redrawSettings(); }) }, 'Change'))),
    h('div.opt.tall', null, h('div.lab', null, 'Websites nobody may ever see', h('small', null, 'Separated by commas. They are hidden when you share a tab as well.')), skip));
}
/** A friend or room code typed or pasted anywhere. */
function byCode(q) { q = q.trim(); if (/^PZB-[\w-]+$/.test(q)) { addFriend(q); return true; } if (/^PZR-[\w-]{22}$/.test(q)) { roomEnter(q); return true; } return false; }

// ---------------------------------------------------------------- browsing together
/** The room. One of them shares a tab (`by`): the others get its live picture and act in that very tab, see ui/cast. v counts the changes of who shares, so all end up with the same one. */
let R = null;
const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] }, COLORS = ['#ff6b6b', '#2fb380', '#4c8dff', '#e39a1c', '#b56bff', '#e0559f', '#17a6b8', '#7c8a2e'];
const paint = id => COLORS[[R.id, ...R.mates.keys()].sort().indexOf(id) % COLORS.length] || COLORS[0], sharing = () => !!R && R.by === R.id, film = (a, ...x) => send('cast', { a, x });
const cast = async o => { const r = R; if (r) publish(r.topic, await seal(r.key, { ...o, from: r.id, n: stamp() })); };
const roomSay = () => cast({ t: 'here', ...card(), v: R.v, by: R.by, ...(sharing() ? { info: R.info } : {}) }), note = t => { R.log.append(h('p.dim', null, t)); R.log.scrollTop = 1e6; };
const noFriends = () => toast(S.incognito ? 'Browsing together does not work in a private window' : 'Turn on friends in the toolbar first 👥');
async function roomNew() { if (!F) return noFriends(); const t = cur(), r = await roomOpen('PZR-' + b64(random(16))); if (t.kind === 'web' && shareable(t.url)) roomShare(t); else note('Open a page and press “Share this tab”.'); return r; }
async function roomEnter(code) { if (!F) return noFriends(); if (R?.code === code) return roomShow(); await roomOpen(code); roomWatch(); roomShow(); R.screen.say('Connecting…'); roomWait(1, 9e3); }
async function roomOpen(code) {
  leave(); const r = { code, ...await derive(unb64(code.slice(4)), 'room2'), id: random(8).toHex(), tab: 0, v: 0, by: '', info: {}, trail: [], mates: new Map(), log: h('div.log', { role: 'log' }), who: h('div.who') };
  R = r; r.screen = roomScreen(); r.sound = new Audio(); r.view = roomView(); listen(r.topic, b => roomHeard(r, b));
  r.beat = setInterval(() => { roomSay(); for (const [id, m] of r.mates) if (Date.now() - m.at > 7e4) roomLeft(id); }, 2e4); cast({ t: 'hi', ...card() }); roomShow(); return r;
}
function leave() {
  const r = R; if (!r) return; cast({ t: 'bye' }); if (sharing()) { film('end'); send('room', { id: r.tab, a: 'off' }); } hang(); R = null; clearInterval(r.beat); clearTimeout(r.again); unlisten(r.topic);
  for (const t of S.tabs.filter(t => /^(room|watch)$/.test(t.kind))) closeTab(t.id); toast('You left the room'); drawOmni();
}
/** Hangs up the picture coming in. */
function hang() { const r = R; r.pc?.close(); r.pc = r.ch = null; r.can = false; r.screen.video.srcObject = r.sound.srcObject = null; r.screen.mouse({ k: 'gone' }); }
function roomShow() { const p = S.tabs.find(t => t.kind === 'room'); if (p && S.side === p.id) return; document.documentElement.style.setProperty('--sidew', '300px'); if (tabOf(R.tab)) activate(R.tab); newTab('', { kind: 'room', side: true }); if (p) closeTab(p.id); }
const roomWatch = () => { if (tabOf(R.tab)?.kind !== 'watch') R.tab = newTab('', { kind: 'watch' }).id; };
const invite = async L => { const r = R || await roomNew(); if (!r) return; post(L, { t: 'inv', room: r.code }); note(T`Invited: ${L.f.name}`); };
function askJoin(L) {
  const code = invites.get(L.f.pub), end = () => { invites.delete(L.f.pub); closePops(); friendsDraw(); };
  pop(null, [h('h3', null, T`${L.f.emoji} ${L.f.name} invites you to browse together`), h('p', null, 'The shared tab opens here, live. They cannot see your other tabs.'), h('div.btns', null, h('button.btn', { onclick: end }, 'Not now'), h('button.btn.go', { onclick: () => { end(); roomEnter(code); } }, 'Join'))], { kind: 'invite', center: true, width: 360 });
}

// ---- the side that shares
/** Shares a tab of ours from now on, instead of whatever was shared before. */
function roomShare(t) {
  const r = R, had = sharing(), old = tabOf(r.tab); if (had && r.tab === t.id) return; if (t.kind !== 'web' || !shareable(t.url)) return toast('This tab cannot be shared');
  if (had) send('room', { id: r.tab, a: 'off' }); else hang(); r.tab = t.id; r.v++; r.by = r.id; r.info = {}; clearTimeout(r.again); if (old?.kind === 'watch') closeTab(old.id);
  roomInfo(t); if (t.live) roomFilm(); else wake(t); if (!had) { for (const id of r.mates.keys()) roomCall(id); roomAsk(); } roomDraw();
}
const roomFilm = () => { send('room', { id: R.tab, a: 'on' }); send('cast', { a: 'film', id: R.tab }); film('hide', !!R.info.priv); };
const roomCall = id => { const m = R.mates.get(id); if (!m?.name) return; m.link = 'new'; film('call', id, m.name, paint(id), !!m.can); };
function roomStop() { const r = R; film('end'); send('room', { id: r.tab, a: 'off' }); r.tab = 0; r.trail = []; r.v++; r.by = ''; r.info = {}; roomSay(); note('You no longer share a tab.'); roomDraw(); }
/** The shared tab went to another page. Pages of the list in the settings, like mail or sign-in, are not shown. */
function roomInfo(t) {
  if (!sharing() || R.tab !== t.id) return; const url = shareable(t.url), o = url ? { url, title: (t.title || '').slice(0, 120) } : { priv: true }, was = R.info; if (JSON.stringify(o) === JSON.stringify(was)) return;
  R.info = o; if (!!was.priv !== !url) { film('hide', !url); note(url ? 'The others see the tab again.' : 'The others cannot see this page.'); } roomSay();
}
/** A page opened from the shared tab takes its place; closing it brings the first one back. */
function roomFollow(t) { if (sharing() && t?.opener === R.tab && shareable(t.url)) { R.trail.push(R.tab); roomShare(t); } }
function roomGone() { if (!sharing()) return leave(); let b; do b = R.trail.pop(); while (b && !tabOf(b)); b ? roomShare(tabOf(b)) : roomStop(); }
/** Whether the others may click is asked once for everybody new. */
function roomAsk() {
  if (!R) return; const l = sharing() ? [...R.mates.values()].filter(m => m.name && m.can === undefined && !m.asked) : []; if (!l.length) return; if (popped()) return void setTimeout(roomAsk, 2e3);
  for (const m of l) m.asked = true; const set = on => { for (const m of l) roomCan(m, on); closePops(); };
  pop(null, [h('h3', null, T`${l.map(m => m.name).join(', ')} is here`), h('p', null, 'May they click, scroll and type in the shared tab too? Whatever they do there happens with your accounts. You can change this any time.'), h('div.btns', null, h('button.btn', { onclick: () => set(false) }, 'Only watch'), h('button.btn.go', { onclick: () => set(true) }, 'Yes, they may'))], { kind: 'can', center: true, width: 380 });
}
function roomCan(m, on) { m.can = on; for (const [id, x] of R.mates) if (x === m) film('can', id, on); roomDraw(); }
/** From the page that films, see ui/cast/cast.js. */
function roomCast(d) {
  if (!sharing()) return; const m = R.mates.get(d.id);
  if (d.t === 'peer') { if (m) m.link = d.s; } else if (d.t === 'sig') cast({ t: 'sig', to: d.id, sdp: d.sdp, v: R.v, by: R.by }); else if (d.t === 'fail') { toast(T`Sharing did not work: ${d.text}`); roomStop(); }
  else if (d.t === 'ask' && m?.can) { const u = d.k === 'nav' && webUrl(d.url); if (u) { send('load', { id: R.tab, url: u }); note(T`${m.name} opened: ${site(u)}`); } else if (d.k === 'go' && ['back', 'forward', 'reload', 'stop'].includes(d.a)) send('nav', { id: R.tab, a: d.a }); }
}

// ---- the side that watches
/** Asks for the picture again until it is there. */
function roomWait(n, ms) {
  const r = R; clearTimeout(r.again); r.again = setTimeout(() => {
    if (R !== r || sharing() || !r.by || r.pc?.connectionState === 'connected') return; if (n > 4) return r.screen.say('Your networks do not let the two browsers reach each other directly. Try another network, for example a phone’s hotspot.', ['Try again', () => { r.screen.say('Connecting…'); roomWait(1, 0); }]);
    cast({ t: 'want', to: r.by }); roomWait(n + 1, 12e3);
  }, ms);
}
/** Waits until a connection knows its own addresses, so that one message can carry them all. */
const gathered = pc => new Promise(f => { const ok = () => pc.iceGatheringState === 'complete' && f(); pc.onicegatheringstatechange = ok; pc.onicecandidate = e => e.candidate?.type === 'srflx' && setTimeout(f, 200); setTimeout(f, 2500); ok(); });
async function roomPicture(sdp) {
  const r = R; hang(); const pc = r.pc = new RTCPeerConnection(ICE), v = r.screen.video;
  pc.ontrack = e => { e.receiver.jitterBufferTarget = 0; const el = e.track.kind === 'audio' ? r.sound : v; el.srcObject = new MediaStream([e.track]); el.play().catch(() => {}); };
  pc.ondatachannel = e => { r.ch = e.channel; e.channel.onmessage = m => roomSeen(r, JSON.parse(m.data)); };
  pc.onconnectionstatechange = () => { if (R !== r || r.pc !== pc) return; const s = pc.connectionState; if (s === 'connected') { clearTimeout(r.again); r.screen.say(''); } else if (/failed|disconnected/.test(s)) { r.screen.say('Reconnecting…'); roomWait(1, s === 'failed' ? 0 : 6e3); } };
  await pc.setRemoteDescription({ type: 'offer', sdp }); await pc.setLocalDescription(); await gathered(pc);
  if (r.pc === pc) { cast({ t: 'sig', to: r.by, sdp: pc.localDescription.sdp, v: r.v, by: r.by }); roomWait(2, 12e3); }
}
function roomSeen(r, d) {
  if (d.k === 'can') { r.can = d.on; toast(d.on ? 'You can click and type in the shared tab too 🖱️' : 'You are watching: clicking is not allowed'); drawOmni(); }
  else if (d.k === 'hide') r.screen.say(d.on ? 'This page is private, so it is not shown.' : ''); else if (d.k === 'no') roomNo(); else r.screen.mouse(d);
}
const roomNo = () => { if (Date.now() - (R.no || 0) > 4e3) { R.no = Date.now(); toast(T`${R.mates.get(R.by)?.name || ''} has not allowed clicking yet`); } };
/** Something this user does in the shared tab. */
const roomDo = d => { if (R?.ch?.readyState !== 'open') return; if (!R.can && /^(nav|go)$/.test(d.k)) return roomNo(); R.ch.send(JSON.stringify(d)); };
/** The picture of the shared tab, which takes the mouse and the keyboard like the tab itself. */
function roomScreen() {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), a = document.createElementNS(NS, 'path'); s.setAttribute('viewBox', '0 0 22 22'); a.setAttribute('d', 'M2 2l6.5 17 2.7-7.3L18.5 9z'); s.append(a);
  const video = h('video', { muted: true, playsInline: true }), tag = h('b'), arrow = h('div.mouse', { hidden: true }), msg = h('div.msg', { hidden: true }); arrow.append(s, tag); let last = 0, wait, down = false;
  const at = e => { const b = box.getBoundingClientRect(), f = v => +Math.min(1, Math.max(0, v)).toFixed(4); return { x: f((e.clientX - b.x) / b.width), y: f((e.clientY - b.y) / b.height), m: e.altKey | e.ctrlKey << 1 | e.metaKey << 2 | e.shiftKey << 3 }; };
  const move = e => { clearTimeout(wait); const go = () => { last = Date.now(); roomDo({ k: 'cur', ...at(e) }); }, w = last + 25 - Date.now(); w <= 0 ? go() : wait = setTimeout(go, w); };
  const key = on => e => { const alt = e.getModifierState('AltGraph') || e.ctrlKey && e.altKey; if ((e.ctrlKey || e.metaKey) && !alt && !/^[azy]$|^Arrow|^Backspace$|^Delete$|^Home$|^End$/i.test(e.key) || /^(Dead|F\d+)$/.test(e.key)) return; e.preventDefault(); roomDo({ k: 'key', on, key: e.key, code: e.code, kc: e.keyCode, m: at(e).m & (alt ? 9 : 15) | (alt ? 1 : 0) }); };
  const box = h('div.film', { tabIndex: 0, 'aria-label': 'Shared tab', onmousemove: move, onmouseleave: () => { clearTimeout(wait); if (!down) roomDo({ k: 'out' }); }, onwheel: e => { e.preventDefault(); const k = e.deltaMode ? 40 : 1; roomDo({ k: 'wheel', ...at(e), dx: e.deltaX * k, dy: e.deltaY * k }); },
    onmousedown: e => { e.preventDefault(); box.focus(); send('focus', {}); if (e.button) return; down = true; roomDo({ k: 'down', ...at(e), n: e.detail }); addEventListener('mousemove', move); addEventListener('mouseup', u => { down = false; removeEventListener('mousemove', move); roomDo({ k: 'up', ...at(u), n: u.detail }); }, { once: true }); },
    oncontextmenu: e => e.preventDefault(), onkeydown: key(1), onkeyup: key(0), onpaste: e => roomDo({ k: 'text', text: e.clipboardData.getData('text/plain').slice(0, 5000) }) }, video, arrow);
  video.onresize = () => { if (video.videoWidth) box.style.setProperty('--r', video.videoWidth / video.videoHeight); }; box.addEventListener('wheel', () => {}, { passive: false });
  return {
    video, el: h('div.watch', null, box, msg),
    say(t, again) { msg.hidden = !t; msg.replaceChildren(...(t ? [again ? '' : h('span.spin'), h('p', null, t), again ? h('button.btn.go', { onclick: again[1] }, again[0]) : ''] : [])); },
    mouse(d) {
      arrow.hidden = d.k === 'gone'; if (d.k === 'gone') return; const c = paint(R.by); arrow.style.cssText = `--c:${c};left:${d.x * 100}%;top:${d.y * 100}%`; tag.textContent = R.mates.get(R.by)?.name || '';
      if (d.k === 'down') { const i = h('i'); arrow.append(i); i.animate([{ transform: 'scale(.2)', opacity: 1 }, { transform: 'scale(1.2)', opacity: 0 }], 600).onfinish = () => i.remove(); }
    },
  };
}

// ---- the room itself
function roomLeft(id) {
  const r = R, m = r.mates.get(id); if (!m) return; r.mates.delete(id); if (sharing()) film('drop', id); if (m.name) note(T`${m.name} left`);
  if (r.by === id) { r.v++; r.by = ''; r.info = {}; hang(); r.screen.say(T`${m.name} no longer shares. Now you can share a tab.`, ['Share my tab', roomPick]); } roomDraw();
}
/** Somebody else shares now, or nobody. */
function roomTurn(v, by) {
  const r = R; if (sharing()) { film('end'); send('room', { id: r.tab, a: 'off' }); r.tab = 0; r.trail = []; } hang(); r.v = v; r.by = by; r.info = {}; clearTimeout(r.again);
  if (by) { const n = r.mates.get(by)?.name; if (n) note(T`${n} shares a tab`); roomWatch(); r.screen.say('Connecting…'); roomWait(1, 9e3); } else r.screen.say('Nobody shares a tab right now.', ['Share my tab', roomPick]); roomDraw();
}
async function roomHeard(r, b) {
  const m = await unseal(r.key, b); if (!m || R !== r || m.from === r.id || typeof m.from !== 'string' || !/^[0-9a-f]{16}$/.test(m.from)) return;
  let p = r.mates.get(m.from); if (!p) { if (m.t === 'bye' || r.mates.size > 12) return; r.mates.set(m.from, p = { win: { max: 0, got: new Set() }, name: '' }); }
  if (!fresh(p.win, m.n)) return; p.at = Date.now(); if (m.t === 'bye') return roomLeft(m.from);
  if (m.name) { const was = p.name; Object.assign(p, who(m)); if (!was) { note(T`${p.name} joined`); roomAsk(); } if (was !== p.name) roomDraw(); }
  const by = text(m.by, 16); if (Number.isSafeInteger(m.v) && (m.v > r.v || m.v === r.v && by > r.by)) by === r.by ? r.v = m.v : roomTurn(m.v, by); // only another tab of the same person: the picture goes on
  if (m.t === 'here' && m.from === r.by && m.info) { r.info = { url: webUrl(m.info.url), title: text(m.info.title, 120), priv: !!m.info.priv }; const t = tabOf(r.tab); if (t) drawTab(t); drawOmni(); }
  if (m.t === 'hi') { roomSay(); if (sharing() && !/^(new|connecting|connected)$/.test(p.link)) roomCall(m.from); } // it is said again whenever a relay comes back
  else if (m.t === 'want' && m.to === r.id && sharing()) roomCall(m.from);
  else if (m.t === 'sig' && m.to === r.id && typeof m.sdp === 'string') { if (sharing()) film('answer', m.from, m.sdp); else if (m.from === r.by) roomPicture(m.sdp); }
  else if (m.t === 'say') { const x = text(m.text, 1000); if (x) { say_(p, x); if (tabOf(S.side)?.kind !== 'room') toast(`${p.name}: ${x.slice(0, 90)}`); } }
}
const say_ = (p, x) => { R.log.append(h('p', null, h('b', { style: `color:${p.color}` }, `${p.emoji} ${p.name} `), h('span', { textContent: x }))); R.log.scrollTop = 1e6; };
const inviteText = () => T`Let’s browse together in Prizma! 🍿\nRoom code (paste it into the address bar): ${R.code}\nGet Prizma: ${`https://github.com/${REPO}/releases/latest`}`;
/** Shares the tab in front, or offers the ones that can be shared. */
function roomPick(e) {
  const t = cur(); if (t.kind === 'web') return roomShare(t); const l = S.tabs.filter(t => t.kind === 'web' && shareable(t.url)); if (!l.length) return toast('Open a page first, then share it');
  pop(e?.currentTarget, [h('h3', null, 'Which tab should they see?'), ...l.map(t => h('button.row', { onclick: () => { closePops(); activate(t.id); roomShare(t); } }, face(t), h('span', null, raw(name(t)))))]);
}
function roomDraw() {
  const r = R, one = (m, id) => h('div.mate', null, h('i', { style: `background:${paint(id)}` }), avatarOf(m), h('span', null, id === r.id ? T`${F.name} (you)` : raw(m.name), r.by === id ? h('small', null, 'shares the tab') : null), sharing() && id !== r.id ? h('label', null, 'May click', h('button.sw', { role: 'switch', 'aria-checked': !!m.can, 'aria-label': 'May click', onclick: () => roomCan(m, !m.can) })) : null);
  r.who.replaceChildren(one(who(card()), r.id), ...[...r.mates].filter(([, m]) => m.name).map(([id, m]) => one(m, id))); roomButton(); S.tabs.forEach(drawTab); drawOmni();
}
const roomButton = () => R?.pick.replaceChildren(tr(sharing() && S.active === R.tab ? 'Stop sharing' : 'Share this tab'));
function roomView() {
  const i = field('Message…', x => { say_(who(card()), x); cast({ t: 'say', text: x }); i.value = ''; }); i.maxLength = 1000; const near = () => [...links.values()].filter(L => L.f.ok && isOn(L));
  setTimeout(roomDraw);
  return h('div.room', null, h('h3', null, 'Browsing together'), R.who,
    h('div.btns', null, h('button.btn.go', { onclick: () => copy(inviteText(), 'The invitation is on the clipboard, send it to anyone!') }, 'Copy invitation'), h('button.btn', { onclick: e => near().length ? pop(e.currentTarget, near().map(L => h('button.row', { onclick: () => { closePops(); invite(L); } }, avatarOf(L.f), h('span', null, raw(L.f.name))))) : toast('None of your friends is here right now') }, 'Call a friend'), R.pick = h('button.btn', { title: 'From now on everybody sees the tab you have in front', onclick: e => sharing() && S.active === R.tab ? roomStop() : roomPick(e) })),
    h('p.dim', null, 'Everybody sees the shared tab live, exactly as it is on the screen of whoever shares it. Other tabs stay private.'), R.log, i, h('button.btn', { onclick: leave }, 'Leave'));
}
