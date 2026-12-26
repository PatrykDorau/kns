// Joystick gimbala bez urządzenia: atrapa Bluetooth nagrywa ramki prędkości, a test sprawdza szybkość, częstotliwość i zatrzymanie.
// Uruchom: node tests/electron/test-gimbal-drive.mjs
import { register } from 'node:module'
import assert from 'node:assert/strict'

// '@/stores' → atrapa (ustawienia + api), './duml' → './duml.ts'
const stores = 'data:text/javascript,' + encodeURIComponent(`import { reactive } from 'vue'; export const settings = reactive({}); export const api = { btSkip: async () => {} }`)
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if (spec === '@/stores') return { url: ${JSON.stringify(stores)}, shortCircuit: true }
  if (spec === '@/services/diagLog') return { url: 'data:text/javascript,export const diagLog = () => {}', shortCircuit: true }
  if (spec === './duml') return next('./duml.ts', ctx)
  if (spec === 'vue') return next('vue', { ...ctx, parentURL: ${JSON.stringify(import.meta.url)} })
  return next(spec, ctx)
}`), import.meta.url)

const frames = [] // [ms, yaw, pitch, flaga, roll]
const t0 = performance.now()
const writer = { async writeValueWithoutResponse(b) {
  if (b[9] === 0x04 && b[10] === 0x0c) { const d = new DataView(b.buffer, b.byteOffset + 11); frames.push([performance.now() - t0, d.getInt16(0, true), d.getInt16(4, true), b[17], d.getInt16(2, true)]) }
} }
// od razu po podłączeniu gimbal wysyła swój stan (ramka nagrana z RS 4) — bez niej aplikacja uznaje, że „milczy”
const STATUS = Uint8Array.from(Buffer.from('551204C704027DA0000427008000010171BF', 'hex'))
let heard = null
const notifier = { addEventListener(_, f) { heard = f }, removeEventListener() {}, async startNotifications() { setTimeout(() => heard?.({ target: { value: new DataView(STATUS.buffer) } }), 20) } }
const device = { name: 'DJI RS4-TEST', addEventListener() {}, gatt: { async connect() { return { async getPrimaryService() { return { async getCharacteristic(id) { return id === 0xfff5 ? writer : notifier } } } } } } }
Object.defineProperty(globalThis, 'navigator', { value: { bluetooth: { requestDevice: async () => device } }, configurable: true })

globalThis.window ??= globalThis // w Node nie ma okna przeglądarki
const G = await import('../../src/renderer/services/gimbal/index.ts')
const { settings } = await import('@/stores')
const wait = ms => new Promise(r => setTimeout(r, ms))

await G.addGimbal()
const g = G.gimbals[0]
assert.equal(g.state, 'on', 'atrapa połączona')

async function hold(x, y, ms, opts = {}) {
  frames.length = 0
  const start = performance.now() - t0
  G.fine.on = !!opts.fine
  G.drive(g, x, y, undefined, !!opts.remote)
  if (!opts.remote) { await wait(ms); G.drive(g, 0, 0) } else await wait(ms)
  await wait(150)
  G.fine.on = false
  const move = frames.filter(f => f[3] === 0x80 && (f[1] || f[2]))
  const stop = frames.filter(f => !f[1] && !f[2] && !f[4])
  const gaps = move.slice(1).map((f, i) => f[0] - move[i][0])
  return { move, stop, first: move[0][0] - start, gap: gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 0, yaw: move[0][1], pitch: move[0][2] }
}

const results = []
G.setTune(g, { axis: false }) // najpierw ruch dowolny (po skosie); jedna oś — niżej
for (const pct of [100, 50, 20]) {
  G.setTune(g, { speed: pct, smooth: 0 })
  const full = await hold(1, 0, 500)
  const half = await hold(0, 0.5, 300)
  results.push(`szybkość ${pct}%: pełne wychylenie → obrót ${full.yaw}, pół wychylenia → pochylenie ${half.pitch}; pierwsza ramka po ${full.first.toFixed(1)} ms, potem co ${full.gap.toFixed(0)} ms`)
  assert.equal(full.yaw, Math.round(G.MAX_SPEED * pct / 100), `pełne wychylenie przy ${pct}%`)
  assert.equal(half.pitch, Math.round(G.MAX_SPEED * pct / 100 * 0.25), `pół wychylenia przy ${pct}% (krzywa kwadratowa)`)
  assert.ok(full.first < 20, 'pierwsza ramka od razu')
  assert.ok(Math.abs(full.gap - 100) < 25, 'ramki co ~100 ms')
  assert.equal(full.stop.length, 3, 'zatrzymanie: trzy ramki zerowe')
  assert.equal(full.stop.at(-1)[3], 0x00, 'na końcu oddanie sterowania')
}
G.setTune(g, { speed: 50, smooth: 0 })
const fine = await hold(1, 0, 300, { fine: true })
results.push(`Shift (precyzyjnie) przy 50%: pełne wychylenie → obrót ${fine.yaw}`)
assert.equal(fine.yaw, Math.round(G.MAX_SPEED * 0.5 * 0.3))
const left = await hold(-1, -1, 200)
assert.ok(left.yaw < 0 && left.pitch < 0, 'w lewo i w dół — wartości ujemne')

// telefon: bez nowego polecenia ruch staje sam po ~600 ms
const remote = await hold(1, 0, 1200, { remote: true })
const lastMove = remote.move.at(-1)[0] - remote.move[0][0]
results.push(`telefon bez nowych poleceń: ruch trwa ${lastMove.toFixed(0)} ms i staje sam`)
assert.ok(lastMove >= 400 && lastMove <= 1000, 'zerwany pilot zatrzymuje kamerę')
assert.equal(remote.stop.length, 3)
G.setTune(g, { speed: 5 })
const min = await hold(1, 0, 150)
G.setTune(g, { speed: 999 })
const max = await hold(1, 0, 150)
assert.equal(min.yaw, Math.round(G.MAX_SPEED * 0.05)); assert.equal(max.yaw, G.MAX_SPEED)

// roll przyciskiem: tylko przechył, połowa szybkości
G.setTune(g, { speed: 100, smooth: 0 })
frames.length = 0
G.drive(g, 0, 0, undefined, false, 1); await wait(250); G.stopMove(g); await wait(150)
const rollFrames = []
const rolls = frames.filter(f => f[4])
assert.ok(rolls.length >= 2 && rolls.every(f => f[4] === 225 && !f[1] && !f[2]), 'roll: sam przechył, połowa szybkości')
assert.equal(frames.filter(f => !f[1] && !f[2] && !f[4]).length, 3, 'roll: zatrzymanie po puszczeniu')
results.push('roll przy 100%: przechył ' + rolls[0][4] + ', pan i tilt stoją; po puszczeniu staje')

// płynność: rozpęd stopniowy, po puszczeniu wyhamowanie (bez skoku do zera)
G.setTune(g, { speed: 100, smooth: 60 })
frames.length = 0
G.drive(g, 1, 0); await wait(700); G.stopMove(g); await wait(1500)
const yaws = frames.map(f => f[1])
const peak = Math.max(...yaws), peakAt = yaws.indexOf(peak)
assert.ok(yaws[0] < 450 * 0.6, 'płynność: pierwsza ramka wolniej niż pełna szybkość')
assert.ok(yaws.slice(0, peakAt + 1).every((v, i, a) => !i || v >= a[i - 1]), 'płynność: rozpęd rośnie')
const after = yaws.slice(peakAt + 1).filter(v => v)
assert.ok(after.length >= 3 && after.every((v, i, a) => !i || v <= a[i - 1]), 'płynność: wyhamowanie stopniowe')
assert.equal(frames.at(-1)[3], 0x00, 'płynność: na końcu oddanie sterowania')
results.push(`płynność 60%: rozpęd ${yaws.slice(0, 4).join(' → ')} …, hamowanie ${after.slice(0, 5).join(' → ')} … → 0`)
assert.ok(G.tune(g).speedX === 100 && G.tune(g).smooth === 60, 'ustawienia osobno dla gimbala')

// szybkość pan i tilt osobno
G.setTune(g, { speedX: 100, speedY: 20, smooth: 0 })
const sx = await hold(1, 0, 150), sy = await hold(0, 1, 150)
assert.equal(sx.yaw, 450); assert.equal(sy.pitch, 90)
results.push(`osobne szybkości: pan 100% → ${sx.yaw}, tilt 20% → ${sy.pitch}`)

// jedna oś: pierwszy wyraźny ruch wybiera oś, do puszczenia druga stoi
G.setTune(g, { speedX: 100, speedY: 100, axis: true })
frames.length = 0
let k = G.drive(g, 0.6, 0.2); assert.deepEqual(k, [0.6, 0], 'w bok — sam obrót')
await wait(120); k = G.drive(g, 0.3, 0.9); assert.deepEqual(k, [0.3, 0], 'oś zostaje do puszczenia')
await wait(120); G.stopMove(g); await wait(150)
assert.ok(frames.every(f => !f[2]), 'tilt stoi w trybie jednej osi')
k = G.drive(g, 0.1, -0.7); assert.deepEqual(k, [0, -0.7], 'po puszczeniu nowa oś — w dół'); G.stopMove(g); await wait(150)
results.push('jedna oś: w bok → sam pan (także gdy potem ruch po skosie), po puszczeniu w dół → sam tilt')

console.log(results.join('\n'))
console.log('joystick gimbala: wszystkie testy OK')
process.exit(0)
