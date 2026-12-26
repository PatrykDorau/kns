// Wznowienie transmisji po zamknięciu aplikacji (src/main/liveSession.ts): node tests/electron/test-wznowienie.cjs
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const { createSession, SESSION_MAX_MS } = require('../../dist-electron/main/liveSession.js')
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sesja-')), 'transmisja.json')
let t = 1e12
const open = () => createSession(() => file, () => t)
let a = open()
assert.equal(a.pending(), null)
a.start('b1', 'Nabożeństwo')
assert.equal(a.pending(), null) // trwa — nie ma czego wznawiać
t += 6000; a.beat('00:01:40.2')
t += 6000; a.beat('00:00:05') // łącze zerwane, FFmpeg liczy od nowa
a.leave()
let b = open()
assert.equal(b.pending().broadcast, 'b1'); assert.equal(Math.round(b.pending().sent + b.pending().run), 105)
b.start('b1'); assert.equal(b.active().title, 'Nabożeństwo'); assert.equal(Math.round(b.active().sent), 105)
b.leave(true); assert.equal(open().pending().crash, true)
b = open(); b.start('b1'); b.clear(); assert.equal(open().pending(), null) // „Zakończ” — nie ma do czego wracać
b.start('b2'); b.leave(); t += SESSION_MAX_MS + 1; assert.equal(open().pending(), null)
// awaria komputera: bez leave() — zapis z ostatnich sekund
b = open(); b.start('b3'); t += 6000; b.beat('00:00:30'); assert.equal(open().pending().broadcast, 'b3')
fs.writeFileSync(file, '{zepsute'); assert.equal(open().pending(), null)
console.log('wznowienie: wszystkie testy OK')
