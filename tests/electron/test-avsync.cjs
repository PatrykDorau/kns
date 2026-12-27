// Oś czasu obrazu i dźwięku (src/main/avsync.ts) bez FFmpeg: próbki niosą swój prawdziwy czas, więc widać, gdzie trafiły.
// Po npm run build:main: node tests/electron/test-avsync.cjs
const assert = require('node:assert/strict')
const { AvSync, PATH_MS, stretch } = require('../../dist-electron/main/avsync.js')
const N = 2048, D = N / 48 // ms paczki

// scenariusz: klatki co 1/30 s (pierwsza spóźniona — rozgrzewka kodera), dźwięk zaczyna 300 ms przed obrazem
function run({ secs = 60, drift = 0, warm = 250, ahead = 0, stall = 0, lost = 0, change = null }) {
  const out = [] // [ms na osi, ms prawdziwego czasu pierwszej próbki]
  let axis = 0
  const s = new AvSync(30, b => { out.push([axis, b.t ?? null]); axis += b.length / 192 }, ahead)
  const T0 = 1000, ev = []
  for (let k = 0; k * 1000 / 30 < secs * 1000; k++) ev.push([T0 + k * 1000 / 30 + (k < 8 ? warm * (1 - k / 8) : 0) + 5, 'v'])
  for (let i = 0; i * D < secs * 1000 + 300; i++) {
    const cap = T0 - 300 + i * D * (1 + drift)
    let at = cap + D + (i % 7) * 2
    if (stall && at > 20000 && at < 20000 + stall) at = 20000 + stall + i * 0.01
    if (lost && at > 30000 && at < 30000 + lost) continue
    ev.push([at, 'a', cap])
  }
  ev.sort((a, b) => a[0] - b[0])
  for (const [at, k, cap] of ev) {
    if (change && at > change[0]) { s.setAhead(change[1]); change = null }
    if (k === 'v') s.video(at)
    else { const b = Buffer.alloc(N * 4); b.t = cap; const sub = b.subarray.bind(b); b.subarray = c => { const r = sub(c); r.t = cap + c / 192; return r }; s.audio(b, at) }
  }
  // błąd: gdzie próbka trafiła − gdzie powinna (prawdziwy czas − początek obrazu)
  return out.filter(x => x[1] != null).map(([p, t]) => [p, p - (t - T0) - PATH_MS])
}
const worst = (r, from = 0, to = 1e9) => r.filter(([p]) => p >= from && p < to).reduce((a, [, e]) => (Math.abs(e) > Math.abs(a) ? e : a), 0)

assert.ok(Math.abs(worst(run({}))) < 20, 'początek dźwięku razem z obrazem, mimo rozgrzewki kodera')
const early = run({ ahead: 200 })
assert.ok(Math.abs(worst(early) + 200) < 20, 'przyspieszenie o 200 ms: ' + worst(early))
assert.ok(Math.abs(worst(run({ secs: 600, drift: 0.0001 }), 30000)) < 30, 'zegar karty wolniejszy o 100 ppm — bez narastania')
assert.ok(Math.abs(worst(run({ secs: 600, drift: -0.0001 }), 30000)) < 30, 'zegar karty szybszy o 100 ppm — bez narastania')
assert.ok(Math.abs(worst(run({ stall: 5000 }))) < 20, 'zajęty komputer (paczki naraz po 5 s) niczego nie przesuwa')
assert.ok(Math.abs(worst(run({ lost: 1500 }), 38000)) < 40, 'zgubione 1,5 s dźwięku — reszta wraca na miejsce')
const ch = run({ change: [20000, 300] })
assert.ok(Math.abs(worst(ch, 0, 17000)) < 20 && Math.abs(worst(ch, 22000) + 300) < 20, 'zmiana przesunięcia w trakcie')
const tone = Buffer.alloc(N * 4); for (let i = 0; i < N; i++) for (const c of [0, 1]) tone.writeInt16LE(Math.round(8000 * Math.sin(i / 10)), (i * 2 + c) * 2)
for (const by of [4, -4]) { const o = stretch(tone, by); assert.equal(o.length, (N + by) * 4); assert.equal(o.readInt16LE(0), tone.readInt16LE(0)); assert.equal(o.readInt16LE(o.length - 2), tone.readInt16LE(tone.length - 2)) }
console.log('avsync: wszystkie testy OK')
