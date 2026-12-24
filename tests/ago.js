// node tests/ago.js: how the page of messages reads the times that chat websites write next to a chat
const assert = require('assert'), src = require('fs').readFileSync(__dirname + '/../ui/chat.js', 'utf8'), i = src.indexOf('function ago('), ago = new Function(`return ${src.slice(i, src.indexOf('\n}', i) + 2)}`)();
const now = +new Date(2026, 11, 24, 22, 40), at = (h, m) => +new Date(2026, 11, 24, h, m);
for (const [s, want] of [['21:05', at(21, 5)], ['9:05 AM', at(9, 5)], ['12:30 PM', at(12, 30)], ['12:30 am', at(0, 30)], ['12:30', at(12, 30)], ['0:15', at(0, 15)], ['5m', now - 3e5], ['5 perc', now - 3e5], ['2h', now - 72e5], ['2 óra', now - 72e5], ['3d', now - 3 * 864e5], ['1w', now - 7 * 864e5]]) assert.equal(ago(s, now), want, s);
for (const s of ['', 'Yesterday', '2026. 12. 20.']) assert(!ago(s, now), s);
console.log('ok');
