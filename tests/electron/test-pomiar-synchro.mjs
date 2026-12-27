// Liczenie rozjazdu obrazu z dźwiękiem (avSyncMath.ts) na udawanym kadrze: telefon w kawałku obrazu, reszta kadru się rusza.
// Uruchom: node tests/electron/test-pomiar-synchro.mjs
import assert from 'node:assert/strict'
import { BeepFinder, measure } from '../../src/renderer/services/studio/avSyncMath.ts'

const GAPS = [900, 1300, 1050, 1550, 1150, 1400, 950, 1650]
let seed = 7
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
function scene({ late, fps = 30, secs = 16, noise = 0, blink = null, phone = true }) {
  const at = []; for (let t = 500, k = 0; t < secs * 1000; t += GAPS[k++ % 8]) at.push(t)
  const video = []
  for (let t = 0; t < secs * 1000; t += 1000 / fps) {
    const px = new Uint8Array(60).map((_, i) => 60 + rnd() * 12 + (i > 30 ? 60 * Math.sin(t / 700 + i) + 60 : 0))
    if (phone && at.some(a => t >= a && t < a + 160)) px[5] = px[6] = 240
    if (blink && t % blink < 150) px[9] = 240
    video.push({ t, px })
  }
  const beeps = at.filter(() => rnd() >= noise).map(t => t + late + rnd() * 10)
  if (noise) for (let i = 0; i < 2; i++) beeps.push(rnd() * secs * 1000)
  return measure(video, beeps.sort((a, b) => a - b))
}
for (const late of [-600, -180, 0, 90, 250, 700]) for (const fps of [25, 30, 60]) {
  const r = scene({ late, fps })
  assert.ok(r && Math.abs(r.ms - late) <= 30, `rozjazd ${late} ms przy ${fps} kl./s: ${JSON.stringify(r)}`)
}
const n = scene({ late: 180, noise: 0.15 })
assert.ok(n && Math.abs(n.ms - 180) <= 30, 'zgubione i fałszywe piki nie psują wyniku')
assert.equal(scene({ late: 100, phone: false }), null, 'bez telefonu w kadrze nie ma wyniku')
assert.equal(scene({ late: 100, phone: false, blink: 1000 }), null, 'równo migająca lampka to nie telefon')

const f = new BeepFinder()
for (let i = 0; i < 1000; i++) { const on = i % 120 >= 60 && i % 120 < 76; f.push(i * 10, on ? 1e-3 : 1e-8, on ? 1.1e-3 : 1e-4) }
assert.equal(f.beeps.length, 8, 'jeden pik na sygnał: ' + f.beeps.length)
assert.equal(f.beeps[0], 600)
const speech = new BeepFinder()
for (let i = 0; i < 1000; i++) speech.push(i * 10, rnd() * 1e-3, 5e-3)
assert.equal(speech.beeps.length, 0, 'mowa to nie pik')
console.log('pomiar synchronizacji: wszystkie testy OK')
