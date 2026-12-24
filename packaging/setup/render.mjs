// node render.mjs <http url of art.html> <debug port> <folder>: screenshots the three screens (2x) in every language into 0en.png, 0hu.png…
import { writeFileSync } from 'node:fs';
const [,, url, port, out] = process.argv, l = await (await fetch(`http://127.0.0.1:${port}/json`)).json(), ws = new WebSocket(l.find(t => t.url.includes('art.html')).webSocketDebuggerUrl);
let n = 0; const wait = {}; ws.onmessage = m => { const r = JSON.parse(m.data); wait[r.id]?.(r.result); }; await new Promise(r => ws.onopen = r);
const call = (method, params = {}) => new Promise(r => { wait[++n] = r; ws.send(JSON.stringify({ id: n, method, params })); });
await call('Emulation.setDeviceMetricsOverride', { width: 720, height: 440, deviceScaleFactor: 2, mobile: false });
for (const l of ["en", "hu", "de", "es", "fr"]) for (const i of [0, 1, 2]) { await call('Page.navigate', { url: `${url}?${i}${l}#${i}${l}` }); await new Promise(r => setTimeout(r, 600)); const { data } = await call('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${out}/${i}${l}.png`, Buffer.from(data, 'base64')); }
process.exit(0);
