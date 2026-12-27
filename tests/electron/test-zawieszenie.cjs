// Komputer stał ponad 10 s: wysyłka rusza od nowa (jedna oś czasu dla obrazu i dźwięku), a stary dźwięk nie czeka w kolejce.
// node tests/electron/test-zawieszenie.cjs
const assert = require('node:assert/strict')
const os = require('node:os')
const { Streamer } = require('../../dist-electron/main/streamer.js')
const s = new Streamer({ dir: () => os.tmpdir() })
let kills = 0, writes = 0, again = 0, st = null
s.on('state', x => { st = x })
s.resync() // nic nie nadaje — bez skutku
s.want = { studio: true, kbps: 6000 }
s.proc = { kill() { kills++ }, stdin: { writable: true, writableLength: 0, write() {} } }
s.resync(); s.resync()
assert.equal(kills, 1); assert.equal(s.proc.cut, true)
s.audio = { queue: [], socket: { writableLength: 0, write() { writes++ } }, sync: { audio() { writes++ } } }
s.writeAudio(new Uint8Array(8192)); assert.equal(writes, 1)
s.audio.socket.writableLength = 5e5
s.writeAudio(new Uint8Array(8192)); assert.equal(writes, 1, 'zaległy dźwięk pominięty')
s.proc = null
s.lostLink(() => again++, true)
assert.match(st.error, /Komputer stanął/)
setTimeout(() => { assert.equal(again, 1); console.log('zawieszenie: OK'); process.exit(0) }, 900)
