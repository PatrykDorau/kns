// Gimbal wyłączony na dłużej wraca sam (próby w tle), a częste zrywanie daje podpowiedź. Atrapa Bluetooth, przyspieszony zegar.
// Uruchom: node tests/electron/test-gimbal-powrot.mjs
import { register } from 'node:module'
import assert from 'node:assert/strict'

const stores = 'data:text/javascript,' + encodeURIComponent(`import { reactive } from 'vue'; export const settings = reactive({}); export const api = { btSkip: async () => {} }`)
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if (spec === '@/stores') return { url: ${JSON.stringify(stores)}, shortCircuit: true }
  if (spec === '@/services/diagLog') return { url: 'data:text/javascript,export const diagLog = () => {}', shortCircuit: true }
  if (spec === './duml') return next('./duml.ts', ctx)
  if (spec === 'vue') return next('vue', { ...ctx, parentURL: ${JSON.stringify(import.meta.url)} })
  return next(spec, ctx)
}`), import.meta.url)
const STATUS = Uint8Array.from(Buffer.from('551204C704027DA0000427008000010171BF', 'hex'))
let heard = null, gone = null, powered = true, tries = 0
const notifier = { addEventListener(_, f) { heard = f }, removeEventListener() {}, async startNotifications() { setTimeout(() => heard?.({ target: { value: new DataView(STATUS.buffer) } }), 5) } }
const writer = { async writeValueWithoutResponse() {} }
const device = { name: 'DJI RS4-TEST', addEventListener(_, f) { gone = f }, gatt: { disconnect() {}, async connect() { tries++; if (!powered) throw new Error('GATT: brak'); return { async getPrimaryService() { return { async getCharacteristic(id) { return id === 0xfff5 ? writer : notifier } } } } } } }
Object.defineProperty(globalThis, 'navigator', { value: { bluetooth: { requestDevice: async () => device } }, configurable: true })
globalThis.window ??= globalThis
// minuty prób w sekundy: czekanie między próbami 50× krótsze
const real = globalThis.setTimeout
globalThis.setTimeout = (f, ms = 0, ...a) => real(f, ms >= 500 ? ms / 50 : ms, ...a)
const G = await import('../../src/renderer/services/gimbal/index.ts')
const until = async (f, ms = 6000) => { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) return false; await new Promise(r => real(r, 10)) } return true }

await G.addGimbal()
const g = G.gimbals[0]
assert.equal(g.state, 'on')
powered = false; gone()
assert.ok(await until(() => g.state === 'off'), 'po serii prób pokazuje „rozłączony”')
assert.equal(g.retrying, true, 'próbuje dalej w tle')
const before = tries
assert.ok(await until(() => tries >= before + 2), 'kolejne próby w tle')
powered = true
assert.ok(await until(() => g.state === 'on'), 'włączony z powrotem — łączy się sam')
assert.ok(!g.retrying && !g.error && !g.shaky, 'bez błędu i bez podpowiedzi po jednym zerwaniu')

for (let i = 0; i < 2; i++) { gone(); assert.ok(await until(() => g.state === 'on')) }
assert.equal(g.shaky, true, 'trzy zerwania w 10 minut — podpowiedź')

powered = false; gone()
assert.ok(await until(() => g.state === 'off'))
G.disconnectGimbal(g)
const stopped = tries
powered = true
await new Promise(r => real(r, 1000))
assert.equal(tries, stopped, 'po „Rozłącz” nie łączy się sam')
assert.ok(g.state === 'off' && !g.retrying && !g.shaky)
console.log('powrót gimbala: wszystkie testy OK')
process.exit(0)
