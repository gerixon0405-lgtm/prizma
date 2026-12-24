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
        ping = setInterval(() => Date.now() - heardAt > 1e5 ? ws.close() : ws.send(packet(0xc0, [])), 45e3); greet();
      } else if (kind === 3) { const l = b[0] << 8 | b[1], t = dec.decode(b.slice(2, 2 + l)); (topics.get(t) || topics.get(t.replace(/[^/]+$/, '+')))?.(b.slice(2 + l)); }
    }
  };
  ws.onclose = () => { clearInterval(ping); r.up = false; r.ws = null; if (online) { r.timer = setTimeout(dial, r.wait, r); r.wait = Math.min(r.wait * 2, 3e5); } };
}
const subscribe = (r, t) => r.up && r.ws.send(packet(0x82, cat([0, 1], str(t), [0])));
const listen = (t, f) => { topics.set(t, f); relays.forEach(r => subscribe(r, t)); };
const unlisten = t => { topics.delete(t); relays.forEach(r => r.up && r.ws.send(packet(0xa2, cat([0, 2], str(t))))); };
const publish = (t, b, keep) => relays.forEach(r => r.up && r.ws.send(packet(keep ? 0x31 : 0x30, cat(str(t), b))));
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
const LEVELS = { off: ['Semmit', 'Offline-nak látszol neki'], on: ['Csak azt, hogy online vagy', 'Az oldalakról semmit nem tud meg'], site: ['A webhely nevét is', 'Például: youtube.com'], full: ['Az oldal címét és linkjét is', 'Egy kattintással megnyithatja, amit nézel'] };
function mine(level) {
  const t = cur(), u = t?.kind === 'web' && shareable(t.url), o = { t: 'st', ...card() }; if (!u || level === 'on') return o;
  o.site = site(u); if (level === 'full') { o.url = tidy(u); o.title = (t.title || '').slice(0, 120); } return o;
}

// ---------------------------------------------------------------- friends
/** Saved: key pair, name, list of friends with what each may see. Nothing exists or connects until the user switches it on. */
let F = null, me = null, yielded = false; const links = new Map(), asks = new Map(), invites = new Map();
const saveFriends = debounce(() => store('friends', F), 400), stamp = () => F.n = Math.max(Date.now(), (F.n || 0) + 1);
const text = (s, n) => typeof s === 'string' ? s.slice(0, n) : '', color = c => /^#[0-9a-f]{6}$/i.test(c) ? c : '#7c9cff';
const who = m => ({ name: text(m.name, 40).trim() || 'Névtelen', emoji: text(m.emoji, 8) || '💎', color: color(m.color) });
const card = () => { const p = S.profiles.find(p => p.id === S.profile) || {}; return { name: F.name, emoji: p.emoji, color: p.color }; };
const isOn = L => Date.now() - L.at < 15e4, status = L => !L.f.ok ? 'Még nem fogadta el a jelölést' : !isOn(L) ? 'Nincs itt' : L.st.title || L.st.site || 'Online';

/** Takes the friend list into this window; only one window may hold it, or everything would happen twice. */
function friendsStart(saved, steal) {
  if (S.incognito || !saved?.key || F) return;
  navigator.locks.request('friends', steal ? { steal: true } : { ifAvailable: true }, async lock => {
    if (!lock) return friendsWait();
    F = { list: [], deny: [], skip: SKIP, ...saved }; me = { pub: F.key.x, priv: await subtle.importKey('jwk', F.key, X, false, ['deriveBits']) };
    yielded = false; online = true; for (const f of F.list) await link(f); listen(await inbox(me.pub) + '/+', gotAsk); relays.forEach(dial); friendsDraw(); return new Promise(() => {});
  }).catch(() => { leave(); online = false; relays.forEach(r => { clearTimeout(r.timer); r.ws?.close(); }); links.clear(); topics.clear(); asks.clear(); F = me = null; friendsWait(); friendsDraw(); });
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
    if (F.deny.includes(o.pub) || asks.has(o.pub)) return; asks.set(o.pub, who(c)); toast(`${who(c).name} barátnak jelölt 👋`); friendsDraw();
  } catch { /* not a real request */ }
}
function agreed(L) { L.f.ok = true; saveFriends(); clearAsk(L); toast(`${L.f.name} mostantól a barátod 🎉`); share(L, true); }
async function heard(L, b) {
  const m = await unseal(L.rx.key, b); if (!m || links.get(L.f.pub) !== L || !fresh(L.win, m.n)) return; L.f.n = L.win.max;
  if (m.t === 'bye') { drop(L); return toast(`${L.f.name} törölt a barátai közül`); }
  if (m.name) Object.assign(L.f, who(m)); if (!L.f.ok) agreed(L);
  if (m.t === 'st') { if (!isOn(L)) share(L, true); L.at = Date.now(); const url = webUrl(m.url); L.st = { site: text(m.site, 80), title: url && text(m.title, 120), url }; }
  if (m.t === 'off') L.at = 0;
  if (m.t === 'inv' && /^PZR-[\w-]{22}$/.test(m.room) && R?.code !== m.room) { invites.set(L.f.pub, m.room); toast(`${L.f.name} közös böngészésre hív 🍿`); if (!popped()) askJoin(L); }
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
addEventListener('pagehide', () => { if (F) { for (const L of links.values()) if (L.sent) post(L, { t: 'off' }); leave(); } });
function drop(L) { links.delete(L.f.pub); unlisten(L.rx.topic); F.list = F.list.filter(f => f !== L.f); invites.delete(L.f.pub); saveFriends(); friendsDraw(); }
async function befriend(pub, info, ok) {
  F.deny = F.deny.filter(p => p !== pub); asks.delete(pub); const f = { pub, ...info, ok }; F.list.push(f); saveFriends(); const L = await link(f);
  if (ok) { post(L, { t: 'acc', ...card() }); share(L, true); } else { sendAsk(L); toast('Jelölés elküldve. Akkor is megkapja, ha most nincs gépnél.'); } friendsDraw();
}
async function addFriend(code) {
  if (!F) return toast('Előbb kapcsold be a barátokat az eszköztáron 👥'); const pub = await readCode(code);
  if (!pub) return toast('Hibás kód. Másold ki újra az egészet!'); if (pub === me.pub) return toast('Ez a saját kódod 😄'); if (links.has(pub)) return toast('Ő már a listádon van');
  const c = asks.get(pub); askShare(c?.name || 'az új barátod', 'on', share => befriend(pub, { name: 'Új barát', emoji: '💎', color: '#7c9cff', ...c, share }, !!c));
}

// ---------------------------------------------------------------- friends: what the user sees
function askShare(name, level, done) {
  const rows = Object.entries(LEVELS).map(([k, [a, b]]) => h('button.row.pickrow', { role: 'radio', 'aria-checked': k === level, onclick: e => { level = k; rows.forEach(r => r.setAttribute('aria-checked', r === e.currentTarget)); } }, h('i.dot'), h('div', null, a, h('small', null, b))));
  pop(null, [h('h3', null, `Mit láthat rólad ${name}?`), h('div', { role: 'radiogroup' }, rows), h('p.dim', null, 'Privát ablakból soha semmi nem látszik. Bármikor átállíthatod, és a Beállítások → Barátok alatt webhelyeket is kizárhatsz.'), h('div.btns', null, h('button.btn', { onclick: closePops }, 'Mégse'), h('button.btn.go', { onclick: () => { closePops(); done(level); } }, 'Rendben'))], { kind: 'share', center: true, width: 380 });
}
const copy = async (t, note) => { const a = h('textarea', { value: t, style: 'position:fixed;opacity:0' }); document.body.append(a); a.select(); document.execCommand('copy'); a.remove(); toast(note); };
const copyCode = async () => copy(await friendCode(me.pub), 'A barátkódod a vágólapon van, küldd el valakinek!');
const nameOf = () => S.set.name || S.profiles.find(p => p.id === S.profile)?.name || '';
const field = (ph, f, value = '') => { const i = h('input.field', { placeholder: ph, value, spellcheck: false, maxLength: 80, 'aria-label': ph, onkeydown: e => { if (e.key === 'Enter' && i.value.trim()) f(i.value.trim()); } }); return i; };
const friendRow = L => h('button.row.friend' + (isOn(L) ? '.here' : ''), { title: L.st.url || '', onclick: e => friendMenu(L, e) }, avatarOf(L.f), h('div', null, L.f.name, h('small', null, status(L))));
function friendMenu(L, e) {
  const u = isOn(L) && L.st.url, at = e.currentTarget.getBoundingClientRect(), spot = new MouseEvent('click', { clientX: at.x + at.width / 2, clientY: at.y });
  pop(spot, [h('h3', null, `${L.f.emoji} ${L.f.name}`), u ? item('Megnyitom, amit néz', 'eye', () => newTab(u)) : null, L.f.ok ? item('Meghívom közös böngészésre', 'friends', () => invite(L)) : null, item('Mit lát belőlem?', 'eye', () => askShare(L.f.name, L.f.share, v => { L.f.share = v; saveFriends(); L.sent = ''; share(L, true); }), LEVELS[L.f.share][0]),
    h('hr'), item(L.f.ok ? 'Barátság törlése' : 'Jelölés visszavonása', 'stop', () => { clearAsk(L); post(L, { t: 'bye' }); F.deny.push(L.f.pub); drop(L); })], { kind: 'friend', width: 300 });
}
function friendsMenu(b) {
  const o = { kind: 'friends', width: 340 }; if (S.incognito) return pop(b, [h('h3', null, 'Barátok'), h('p.dim', null, 'Privát ablakban nincsenek barátok: innen soha senki nem látja, mit csinálsz.')], o);
  if (yielded) return pop(b, [h('h3', null, 'Barátok'), h('p.dim', null, 'A barátlistád most egy másik Prizma-ablakban van.'), h('div.btns', null, h('button.btn.go', { onclick: () => { closePops(); send('friends'); } }, 'Áthozom ide'))], o);
  if (!F) {
    const i = field('Hogyan lássanak a barátaid?', go, nameOf()); function go() { if (!i.value.trim()) return i.focus(); closePops(); friendsCreate(i.value.trim().slice(0, 40)); toast('Kész, van barátkódod 🎉'); }
    pop(b, [h('h3', null, 'Barátok és közös böngészés'), h('p', null, 'Láthatjátok egymást, meghívhatjátok egymást, és együtt nézhettek bármilyen oldalt vagy videót.'), h('p.dim', null, 'Minden barátnál külön te döntöd el, mit lát. Minden üzenet végpontok között titkosított; a közvetítő szerverek csak az IP-címedet látják.'), i, h('div.btns', null, h('button.btn.go', { onclick: go }, 'Bekapcsolom'))], o); return i.focus();
  }
  const L = [...links.values()].sort((a, b) => isOn(b) - isOn(a) || a.f.name.localeCompare(b.f.name, 'hu')), add = field('Barátkód vagy szobakód beillesztése', v => { closePops(); byCode(v) || toast('Ez nem Prizma-kód'); });
  pop(b, [...[...asks].map(([pub, c]) => h('div.row', null, avatarOf(c), h('span', null, c.name + ' barátnak jelölt'), h('button.btn', { onclick: () => { F.deny.push(pub); asks.delete(pub); saveFriends(); closePops(); friendsDraw(); } }, 'Nem'), h('button.btn.go', { onclick: () => askShare(c.name, 'on', share => befriend(pub, { ...c, share }, true)) }, 'Elfogadom'))),
    ...[...invites].map(([pub]) => links.get(pub)).filter(Boolean).map(L => h('div.row', null, avatarOf(L.f), h('span', null, L.f.name + ' vár egy szobában'), h('button.btn.go', { onclick: () => askJoin(L) }, 'Megnézem'))), asks.size || invites.size ? h('hr') : null,
    h('h3', null, F.hidden ? 'Barátok (most láthatatlan vagy)' : 'Barátok'), ...L.map(friendRow), L.length ? null : h('p.dim', null, 'Még üres. Küldd el valakinek a kódodat, vagy illeszd be az övét.'), add, h('hr'), item('A barátkódom másolása', 'copy', copyCode),
    R ? item('A közös szoba megnyitása', 'friends', roomShow) : item('Közös böngészés indítása', 'friends', () => roomNew()), item(F.hidden ? 'Újra látható leszek' : 'Láthatatlan leszek', 'mask', () => { F.hidden = !F.hidden; saveFriends(); shareAll(true); }), item('Beállítások', 'gear', () => { S.page = 'Barátok'; openKind('settings'); redrawSettings(); })], o);
}
function friendsDraw() {
  $('[data-b=friends]')?.replaceChildren(icon('friends'), asks.size + invites.size ? h('span.badge') : F && [...links.values()].some(isOn) ? h('span.badge.on') : '');
  const p = POP.kind === 'friends' && popped(); if (p && !p.contains(document.activeElement)) { const b = $('[data-b=friends]') || $('#toolbar'); POP.kind = ''; friendsMenu(b); }
}
function friendsSettings() {
  if (!F) return h('p.dim', null, S.incognito ? 'Privát ablakban nincsenek barátok.' : 'Az eszköztár 👥 gombjával tudod bekapcsolni.');
  const skip = h('textarea.field', { value: F.skip, spellcheck: false, style: 'min-height:90px', oninput: debounce(e => { F.skip = e.target.value.toLowerCase(); saveFriends(); shareAll(); }, 500) });
  return h('div', null, h('div.opt', null, h('div.lab', null, 'A neved a barátaidnál'), h('input.field', { value: F.name, maxLength: 40, style: 'max-width:240px', onchange: e => { F.name = e.target.value.trim() || F.name; saveFriends(); shareAll(true); } })),
    ...F.list.map(f => h('div.opt', null, avatarOf(f), h('div.lab', null, f.name, h('small', null, 'Ezt látja: ' + LEVELS[f.share][0].toLowerCase())), h('button.btn', { onclick: () => askShare(f.name, f.share, v => { f.share = v; const L = links.get(f.pub); saveFriends(); L.sent = ''; share(L, true); redrawSettings(); }) }, 'Módosítás'))),
    h('div.opt.tall', null, h('div.lab', null, 'Ezeket a webhelyeket soha senki ne lássa', h('small', null, 'Vesszővel elválasztva. A közös szobába sem kerülnek át.')), skip));
}
/** A friend or room code typed or pasted anywhere. */
function byCode(q) { q = q.trim(); if (/^PZB-[\w-]+$/.test(q)) { addFriend(q); return true; } if (/^PZR-[\w-]{22}$/.test(q)) { roomEnter(q); return true; } return false; }

// ---------------------------------------------------------------- browsing together
/** The room: one tab that everybody in it sees and steers. v and by order the page changes, so all end up on the same one. */
let R = null;
const cast = async o => { const r = R; if (r) publish(r.topic, await seal(r.key, { ...o, from: r.id, n: stamp() })); };
function roomNew() {
  if (!F) return toast('Előbb kapcsold be a barátokat az eszköztáron 👥'); const t = cur().kind === 'settings' ? newTab() : cur();
  return roomOpen('PZR-' + b64(random(16)), t, t.kind === 'web' ? shareable(t.url) : '');
}
function roomEnter(code) { if (!F) return toast(S.incognito ? 'Privát ablakból nem lehet közösen böngészni' : 'Előbb kapcsold be a barátokat az eszköztáron 👥'); if (R?.code === code) return roomShow(); roomOpen(code, newTab(), null); }
async function roomOpen(code, tab, url) {
  leave(); const r = { code, ...await derive(unb64(code.slice(4)), 'room'), id: random(8).toHex(), tab: tab.id, v: url ? 1 : 0, by: '', url: url || '', lead: '', follow: url === null, scroll: true, mates: new Map(), log: h('div.log', { role: 'log' }), who: h('div.who') };
  r.lead = r.by = url ? r.id : ''; R = r; listen(r.topic, b => roomHeard(r, b)); if (tab.live) send('room', { id: tab.id, a: 'on' });
  r.view = roomView(); r.beat = setInterval(() => { cast({ t: 'here', ...card(), v: r.v, by: r.by, url: r.url }); for (const [id, m] of r.mates) if (Date.now() - m.at > 7e4) roomLeft(id); }, 2e4);
  cast({ t: 'hi', ...card() }); note(url === null ? 'Csatlakozom…' : 'Kész a szoba. Hívj meg valakit!'); roomShow(); return r;
}
function leave() {
  const r = R; if (!r) return; cast({ t: 'bye' }); R = null; clearInterval(r.beat); unlisten(r.topic); send('room', { id: r.tab, a: 'off' }); const p = S.tabs.find(t => t.kind === 'room'); if (p) closeTab(p.id); toast('Vége a közös böngészésnek'); drawOmni();
}
function roomShow() { const p = S.tabs.find(t => t.kind === 'room'); if (p && S.side === p.id) return; document.documentElement.style.setProperty('--sidew', '300px'); if (tabOf(R.tab)) activate(R.tab); newTab('', { kind: 'room', side: true }); if (p) closeTab(p.id); }
const note = t => { R.log.append(h('p.dim', null, t)); R.log.scrollTop = 1e6; };
const invite = async L => { const r = R || await roomNew(); if (!r) return; post(L, { t: 'inv', room: r.code }); note(`Meghívtam: ${L.f.name}`); };
function askJoin(L) {
  const code = invites.get(L.f.pub), end = () => { invites.delete(L.f.pub); closePops(); friendsDraw(); };
  pop(null, [h('h3', null, `${L.f.emoji} ${L.f.name} közös böngészésre hív`), h('p', null, 'Egy új lapon nyílik meg, amit néztek. A többi lapodat nem látják.'), h('div.btns', null, h('button.btn', { onclick: end }, 'Most nem'), h('button.btn.go', { onclick: () => { end(); roomEnter(code); } }, 'Csatlakozom'))], { kind: 'invite', center: true, width: 360 });
}
/** Loads the common page here. From now on this side follows, until its user does something. */
function drive(url) {
  const t = tabOf(R.tab); if (!t) return; R.url = url; R.follow = true;
  if (t.live) send('load', { id: t.id, url }); else { Object.assign(t, { kind: 'web', url, title: '' }); wake(t); drawTabs(); drawPanes(); drawOmni(); }
}
/** The user did something in the common tab: what follows is their doing and goes out to the others. */
function acted(id) { if (R?.tab === id) R.follow = false; }
/** The common tab arrived at an address. Redirects on the following side stay here, or two logged-in states could bounce forever. */
function roomMoved(t) {
  if (R?.tab !== t.id || t.url === R.url || R.follow || !/^https?:/.test(t.url)) return; const url = shareable(t.url); if (!url) return note('Ezt az oldalt a többiek nem látják.');
  R.url = url; R.v++; R.by = R.lead = R.id; cast({ t: 'nav', url, v: R.v });
}
/** Goes on with another tab as the common one. */
function roomUse(t) { if (t.kind !== 'web' || !shareable(t.url)) return toast('Ezt a lapot nem lehet közösen nézni'); send('room', { id: R.tab, a: 'off' }); R.tab = t.id; if (t.live) send('room', { id: t.id, a: 'on' }); R.follow = false; roomMoved(t); drawOmni(); }
function roomLeft(id) { const m = R.mates.get(id); if (!m) return; R.mates.delete(id); toPage({ k: 'gone', id }); note(`${m.name} kilépett`); roomDraw(); }
const toPage = d => send('room', { id: R.tab, d });
async function roomHeard(r, b) {
  const m = await unseal(r.key, b); if (!m || R !== r || m.from === r.id || typeof m.from !== 'string' || m.from.length !== 16) return;
  let p = r.mates.get(m.from); if (!p) { if (m.t === 'bye' || r.mates.size > 40) return; r.mates.set(m.from, p = { win: { max: 0, got: new Set() }, name: '' }); }
  if (!fresh(p.win, m.n)) return; p.at = Date.now();
  if (m.name) { const was = p.name; Object.assign(p, who(m)); if (!was) note(`${p.name} belépett`); if (was !== p.name) roomDraw(); }
  const say = () => cast({ t: 'here', ...card(), v: r.v, by: r.by, url: r.url }), tag = { id: m.from, name: p.name || '…', color: p.color || '#7c9cff' };
  if (m.t === 'hi') say(); else if (m.t === 'bye') roomLeft(m.from);
  else if (m.t === 'nav' || m.t === 'here') {
    const by = m.t === 'nav' ? m.from : text(m.by, 16), url = webUrl(m.url); if (!Number.isSafeInteger(m.v) || !url || m.v < r.v || m.v === r.v && by <= r.by) return;
    r.v = m.v; r.by = r.lead = by; if (url !== r.url) { drive(url); note(`${p.name || 'Valaki'} megnyitotta: ${site(url)}`); }
  } else if (m.t === 'say') { const x = text(m.text, 1000); if (x) { say_(p, x); if (tabOf(S.side)?.kind !== 'room') toast(`${p.name}: ${x.slice(0, 90)}`); } }
  else if (m.t === 'page' && m.d && typeof m.d === 'object') {
    if (m.d.k === 'vid') { if (m.d.tick && r.lead !== m.from) return; r.lead = m.from; } if (m.d.k === 'scr' && !r.scroll) return;
    if (['cur', 'clk', 'scr', 'vid'].includes(m.d.k)) toPage({ ...m.d, ...tag });
  }
}
/** From the script in the common page. */
function roomPage(id, d) {
  if (R?.tab !== id) return; if (d.k === 'act') return acted(id); if (d.k === 'up' || !shareable(tabOf(id).url) || !R.mates.size) return;
  if (d.k === 'vid') { if (d.tick && R.lead !== R.id) return; if (!d.tick) R.lead = R.id; } cast({ t: 'page', d });
}
const say_ = (p, x) => { R.log.append(h('p', null, h('b', { style: `color:${p.color}` }, `${p.emoji} ${p.name} `), x)); R.log.scrollTop = 1e6; };
const inviteText = () => `Böngésszünk együtt a Prizmában! 🍿\nSzobakód (a címsorba kell beilleszteni): ${R.code}\nPrizma letöltése: https://github.com/${REPO}/releases/latest`;
function roomDraw() { R.who.replaceChildren(...[{ ...who(card()), name: F.name + ' (te)' }, ...R.mates.values()].filter(m => m.name).map(m => h('span.mate', null, avatarOf(m), m.name))); drawOmni(); }
function roomView() {
  const i = field('Üzenet…', x => { say_(who(card()), x); cast({ t: 'say', text: x }); i.value = ''; }); i.maxLength = 1000; const near = () => [...links.values()].filter(L => L.f.ok && isOn(L));
  setTimeout(roomDraw);
  return h('div.room', null, h('h3', null, 'Közös böngészés'), R.who,
    h('div.btns', null, h('button.btn.go', { onclick: () => copy(inviteText(), 'Meghívó a vágólapon, küldd el bárkinek!') }, 'Meghívó másolása'), h('button.btn', { onclick: e => near().length ? pop(e.currentTarget, near().map(L => h('button.row', { onclick: () => { closePops(); invite(L); } }, avatarOf(L.f), h('span', null, L.f.name)))) : toast('Most egyik barátod sincs itt') }, 'Barát hívása'), h('button.btn', { title: 'A többiek is erre a lapra ugranak', onclick: () => roomUse(cur()) }, 'A mostani lapot nézzük')),
    h('label.row', null, h('span', null, 'Együtt görgetünk'), h('button.sw', { role: 'switch', 'aria-checked': true, 'aria-label': 'Együtt görgetünk', onclick: e => { R.scroll = !R.scroll; e.target.setAttribute('aria-checked', R.scroll); } })),
    h('p.dim', null, 'Csak ezt az egy lapot látják. Mindenki a saját fiókjával nézi, a jelszavaid és a beírt szövegeid nem mennek át.'), R.log, i, h('button.btn', { onclick: leave }, 'Kilépek'));
}
