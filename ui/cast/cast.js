'use strict';
// Runs hidden in the browser of whoever shares a tab with a room: films the tab, sends the picture and sound straight to
// the others, and does in the tab what they do in its picture, if they may. Everything on the way is encrypted by WebRTC.
const out = o => window.pzCast(JSON.stringify(o));
// shortcut: no relay (TURN) server, so two very strict networks cannot reach each other; add one here and in friends.js if that turns out to be common
const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] };
const peers = new Map(), mine = [], own = new Audio(); let film = null, tab = 0, turn = 0, hidden = false, moving = false, box = { w: 1, h: 1 }, ownAt = 0, ready, filmed;
const reset = () => filmed = new Promise(f => ready = f); reset();
const stop = s => s?.getTracks().forEach(t => t.stop());
/** Sharp text on a still page, smooth movement while a video plays ("balanced" gets stuck at a stamp-sized picture); nothing at all on a page the others must not see. */
function tune() {
  if (!film) return; const [v] = film.getVideoTracks(); v.contentHint = moving ? 'motion' : 'detail'; for (const t of film.getTracks()) t.enabled = !hidden;
  for (const { pc } of peers.values()) for (const s of pc.getSenders()) if (s.track?.kind === 'video') { const p = s.getParameters(); if (!p.encodings?.[0]) continue; p.encodings[0].maxBitrate = 14e6 / Math.max(1, peers.size); p.degradationPreference = moving ? 'maintain-framerate' : 'maintain-resolution'; s.setParameters(p).catch(() => {}); }
}
/** Waits for the ways to reach us; the one from outside is all that is needed. */
const whole = pc => new Promise(f => { const ok = () => pc.iceGatheringState === 'complete' && f(); pc.onicegatheringstatechange = ok; pc.onicecandidate = e => e.candidate?.type === 'srflx' && setTimeout(f, 200); setTimeout(f, 2500); ok(); });
const put = (m, p) => out({ t: 'in', id: tab, m, p });

function heard(id, p, d) {
  const placed = d.x >= 0 && d.x <= 1 && d.y >= 0 && d.y <= 1, mark = k => out({ t: 'mark', id: tab, d: { k, id, name: p.name, color: p.color, x: d.x, y: d.y } });
  if (d.k === 'out') return mark('gone'); if (['cur', 'down', 'up', 'wheel'].includes(d.k) && !placed) return;
  if (d.k === 'cur' || d.k === 'down') mark(d.k);
  if (!p.can || hidden) return void (d.k === 'down' && p.say({ k: 'no' }));
  const modifiers = d.m & 15, mouse = (type, o) => { mine.push([d.x, d.y]); mine.splice(0, mine.length - 12); put('Input.dispatchMouseEvent', { type, x: d.x * box.w, y: d.y * box.h, modifiers, ...o }); };
  if (d.k === 'cur') { if (p.held || Date.now() - ownAt > 700) mouse('mouseMoved', { button: p.held ? 'left' : 'none', buttons: +p.held }); } // two mice would fight over what is hovered
  else if (d.k === 'down') { mouse('mouseMoved', {}); p.held = true; mouse('mousePressed', { button: 'left', buttons: 1, clickCount: Math.min(3, d.n | 0) || 1 }); }
  else if (d.k === 'up' && p.held) { p.held = false; mouse('mouseReleased', { button: 'left', buttons: 0, clickCount: Math.min(3, d.n | 0) || 1 }); }
  else if (d.k === 'wheel') mouse('mouseWheel', { deltaX: +d.dx || 0, deltaY: +d.dy || 0 });
  else if (d.k === 'key') {
    const key = String(d.key).slice(0, 20), text = d.on && !(modifiers & 6 && !(modifiers & 1)) ? key === 'Enter' ? '\r' : [...key].length === 1 ? key : '' : ''; // AltGr counts as Ctrl and Alt
    put('Input.dispatchKeyEvent', { type: d.on ? text ? 'keyDown' : 'rawKeyDown' : 'keyUp', key, code: String(d.code).slice(0, 20), windowsVirtualKeyCode: d.kc | 0, modifiers: text ? modifiers & 8 : modifiers, ...(text ? { text } : {}) });
  } else if (d.k === 'text') put('Input.insertText', { text: String(d.text).slice(0, 5000) });
  else if (d.k === 'nav' || d.k === 'go') out({ t: 'ask', id, k: d.k, url: d.url, a: d.a });
}

const C = {
  /** Films another tab, or the first one. Those already connected just get the new picture. */
  async film(target, id) {
    const my = ++turn; stop(film); film = null; tab = id; let s, n = 0;
    while (!s) try {
      const t = (await chrome.debugger.getTargets()).find(t => t.id === target), from = { chromeMediaSource: 'tab', chromeMediaSourceId: await chrome.tabCapture.getMediaStreamId({ targetTabId: t.tabId }) };
      // the smallest size only says that any shape will do: without it the picture gets black bars
      s = await navigator.mediaDevices.getUserMedia({ audio: { mandatory: from }, video: { mandatory: { ...from, minWidth: 16, minHeight: 16, maxWidth: 1920, maxHeight: 1200, maxFrameRate: 60 } } });
    } catch (e) { // a tab that is just changing its process says no
      if (my !== turn) return; if (++n > 12) return out({ t: 'fail', text: String(e.message || e) }); await new Promise(f => setTimeout(f, 300));
    }
    if (my !== turn) return stop(s); film = s;
    stop(own.srcObject); own.srcObject = new MediaStream([s.getAudioTracks()[0].clone()]); own.play().catch(() => {}); // filming takes the sound away from the tab itself
    for (const { pc } of peers.values()) for (const x of pc.getSenders()) x.replaceTrack(s.getTracks().find(t => t.kind === x.kind) || null);
    tune(); ready();
  },
  async call(id, name, color, can) {
    C.drop(id); const pc = new RTCPeerConnection(ICE), ch = pc.createDataChannel('prizma'), p = { pc, name, color, can, held: false, say: o => ch.readyState === 'open' && ch.send(JSON.stringify(o)) }; peers.set(id, p);
    await filmed; if (peers.get(id) !== p) return;
    for (const t of film.getTracks()) { const s = pc.addTrack(t, film); s.kind = t.kind; }
    const v = pc.getTransceivers().find(t => t.sender.kind === 'video'), codecs = RTCRtpReceiver.getCapabilities('video').codecs; v.setCodecPreferences(codecs.toSorted((a, b) => /VP9/.test(b.mimeType) - /VP9/.test(a.mimeType)));
    ch.onopen = () => p.say({ k: 'can', on: p.can }); ch.onmessage = e => { try { heard(id, p, JSON.parse(e.data)); } catch {} };
    pc.onconnectionstatechange = () => { if (peers.get(id) !== p) return; if (pc.connectionState === 'connected') tune(); if (pc.connectionState === 'failed') C.drop(id); out({ t: 'peer', id, s: pc.connectionState }); };
    await pc.setLocalDescription(); await whole(pc); if (peers.get(id) === p) out({ t: 'sig', id, sdp: pc.localDescription.sdp });
  },
  // Chromium begins at 0.3 Mb/s, which is a blurred page for the first seconds
  answer(id, sdp) { peers.get(id)?.pc.setRemoteDescription({ type: 'answer', sdp: sdp.replace(/^(a=rtpmap:(\d+) VP9.*)$/gm, '$1\r\na=fmtp:$2 x-google-start-bitrate=4000') }).catch(() => {}); },
  can(id, on) { const p = peers.get(id); if (!p) return; p.can = on; if (!on) p.held = false; p.say({ k: 'can', on }); },
  drop(id) { const p = peers.get(id); if (!p) return; peers.delete(id); if (p.held) put('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 0, y: 0, button: 'left' }); out({ t: 'mark', id: tab, d: { k: 'gone', id } }); p.pc.close(); tune(); },
  hide(on) { hidden = on; tune(); for (const p of peers.values()) p.say({ k: 'hide', on }); },
  end() { turn++; for (const id of [...peers.keys()]) C.drop(id); stop(film); stop(own.srcObject); film = own.srcObject = null; reset(); },
  /** From the common page: its size, whether a video plays, and the mouse of its owner. */
  seen(d) {
    if (d.k === 'size') box = d; else if (d.k === 'vid') { moving = d.on; tune(); }
    else if (!mine.some(([x, y]) => Math.abs(x - d.x) < .002 && Math.abs(y - d.y) < .002)) { ownAt = Date.now(); if (!hidden) for (const p of peers.values()) p.say(d); } // else it is only what a friend did
  },
};
