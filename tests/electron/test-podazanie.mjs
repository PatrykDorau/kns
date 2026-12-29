// Podążanie gimbala za osobą bez urządzeń: atrapa Bluetooth nagrywa ramki prędkości, a osoba, kamera i opóźnienie obrazu są policzone.
// Sprawdza też, że każda sytuacja awaryjna zatrzymuje kamerę. Uruchom: node tests/electron/test-podazanie.mjs
import { register } from 'node:module'
import assert from 'node:assert/strict'

const stores = 'data:text/javascript,' + encodeURIComponent(`import { reactive } from 'vue'; export const settings = reactive({}); export const api = { btSkip: async () => {} }`)
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if (spec === '@/stores') return { url: ${JSON.stringify(stores)}, shortCircuit: true }
  if (spec === '@/services/diagLog') return { url: 'data:text/javascript,export const diagLog = () => {}', shortCircuit: true }
  if (['./duml', './index', './followCore'].includes(spec)) return next(spec + '.ts', ctx)
  if (spec === 'vue') return next('vue', { ...ctx, parentURL: ${JSON.stringify(import.meta.url)} })
  return next(spec, ctx)
}`), import.meta.url)
const { Load, Pilot, Target, personAt, LOST_MS } = await import('../../src/renderer/services/gimbal/followCore.ts')
const { around, covers, decode, look, people, same, SIDE, SIDE2, TALL, TALL2, sketch, sketchDiff } = await import('../../src/renderer/services/vision/yolox.ts')
const shirt = n => { const a = new Float32Array(64); a[n] = 0.7; a[n + 1] = 0.3; return a }
const person = (x, y = 0.2, c = 5, w = 0.1, h = 0.6) => ({ x: x - w / 2, y, w, h, score: 0.9, look: shirt(c) })
const out = []

/* ---------- model: odczyt wyniku ---------- */
{
  const o = new Float32Array(2184 * 85), put = (i, dx, dy, w, h, obj, cls, st) => { o.set([dx, dy, Math.log(w / st), Math.log(h / st), obj], i * 85); o[i * 85 + 5 + cls] = 1 }
  put(52 * 10 + 20, 0.5, 0.5, 40, 120, 0.9, 0, 8) // osoba: środek (20,5; 10,5) × 8
  put(52 * 10 + 21, -0.4, 0.5, 40, 120, 0.8, 0, 8) // ta sama osoba drugi raz
  put(52 * 30 + 40, 0, 0, 50, 50, 0.9, 56, 8) // krzesło
  put(52 * 32 + 26 * 5 + 5, 0, 0, 60, 90, 0.2, 0, 16) // niepewna
  const r = decode(o)
  assert.equal(r.length, 1, 'jedna osoba: bez powtórzeń, przedmiotów i niepewnych')
  assert.ok(Math.abs(r[0].x - 144) < 0.01 && Math.abs(r[0].y - 24) < 0.01 && Math.abs(r[0].w - 40) < 0.01 && Math.abs(r[0].h - 120) < 0.01)
  assert.equal(2184, [8, 16, 32].reduce((n, s) => n + (SIDE / s) * (TALL / s), 0))
  const px = new Uint8ClampedArray(100 * 50 * 4).fill(200)
  assert.ok(Math.abs(look(px, 100, 50, { x: 10, y: 10, w: 20, h: 30 }).reduce((a, b) => a + b) - 1) < 1e-5)
  // wycinek wokół osoby: ramka wraca na miejsce w całym kadrze
  const win = around({ x: 0.7, y: 0.2, w: 0.08, h: 0.55 }, 416, 234), o2 = new Float32Array(840 * 85), i2 = (32 * 10 + 16) * 85
  assert.ok(win.x + win.w <= 416 && win.y + win.h <= 234 && win.w / win.h > 1.7 && win.w > 256); assert.deepEqual(around({ x: 0.3, y: 0, w: 0.3, h: 0.95 }, 416, 234), { x: 0, y: 0, w: 416, h: 234 })
  assert.equal(840, [8, 16, 32].reduce((n, s) => n + (SIDE2 / s) * (TALL2 / s), 0))
  o2.set([0, 0, Math.log(40 / 8), Math.log(100 / 8), 0.9, 1], i2); const [b2] = people(o2, new Uint8ClampedArray(416 * 234 * 4), 416, 234, win), k = win.w / 256
  assert.ok(Math.abs((b2.x + b2.w / 2) * 416 - (win.x + 128 * k)) < 0.01 && Math.abs(b2.h * 234 - 100 * k) < 0.01)
  // obraz stoi albo ktoś się ruszył
  const pic = (at, noise) => { const p = new Uint8ClampedArray(416 * 234 * 4); for (let y = 0; y < 234; y++) for (let x = 0; x < 416; x++) p.fill((x >= at && x < at + 30 && y > 60 ? 150 : 60) + (noise ? (x * 7 + y * 13) % 11 - 5 : 0), (y * 416 + x) * 4, (y * 416 + x) * 4 + 4); return sketch(p, 416, 234) }
  assert.ok(same(pic(200), pic(200, true)), 'szum to nie ruch'); assert.ok(!same(pic(200), pic(204)), 'krok o 1% kadru to ruch')
  { const white = { x: 0.1, y: 0.2, w: 0.15, h: 0.7 }; assert.ok(covers([white], white)); assert.ok(!covers([white], { x: 0.6, y: 0.2, w: 0.2, h: 0.6 }), 'wynik z inną osobą nie zastępuje szukania w tym miejscu'); assert.ok(!covers([], white)) }
  assert.ok(sketchDiff(sketch(px, 100, 50), sketch(new Uint8ClampedArray(100 * 50 * 4), 100, 50)) > 150)
}

/* ---------- kto jest naszą osobą ---------- */
{
  const a = person(0.4), b = person(0.7, 0.2, 40)
  assert.equal(personAt([a, b], 0.41, 0.5), a); assert.equal(personAt([a, b], 0.55, 0.5), null, 'klik w puste miejsce')
  let t = new Target(a, 0)
  assert.equal(t.find([b], 100), null, 'inna osoba w innym ubraniu — nie')
  assert.equal(t.find([person(0.75)], 200), null, 'podobna, ale daleko — nie')
  assert.ok(t.find([person(0.43), b], 300), 'nasza osoba po kroku')
  assert.equal(t.find([person(0.42), person(0.44)], 400), null, 'dwie takie same obok siebie — nie zgaduje')
  t = new Target(a, 0)
  assert.equal(t.find([person(0.4, 0.2, 5, 0.3, 1.4)], 100), null, 'nagle dużo większa — ktoś inny')
}

/* ---------- płynność: osoba, kamera i spóźniony obraz ---------- */
// real — prawdziwy kąt widzenia, fov — ustawiony; lag — całe opóźnienie obrazu, gimbal dochodzi do prędkości w ok. 150 ms
function ride({ every = 130, real = 30, fov = 30, lag = 250, walk, ms = 15000, vis = () => true }) {
  const p = new Pilot(fov, 0.2), dt = 10, cam = [], rows = []
  let yaw = 0, v = 0, cmd = 0
  for (let t = 0; t <= ms; t += dt) {
    v += (cmd - v) * dt / 150; yaw += v * dt / 1000; cam.push(yaw)
    if (t % every === 0 && t >= lag && vis(t)) { const i = (t - lag) / dt, x = 0.5 + (walk(t - lag) - cam[i]) / real; if (x > 0 && x < 1) p.measure(t, { x: x - 0.05, y: 0.2, w: 0.1, h: 0.6 }) }
    if (t % 100 === 0) { const s = p.step(t); cmd = s.yaw; rows.push({ t, v: s.yaw, pitch: s.pitch, off: (walk(t) - yaw) / real }) }
  }
  return { rows, p }
}
const jump = r => Math.max(...r.map((x, i) => i ? Math.abs(x.v - r[i - 1].v) : 0))
{
  const still = ride({ walk: () => 2 }).rows
  assert.ok(still.every(r => r.v === 0 && r.pitch === 0), 'osoba w martwej strefie — kamera stoi')
  const step = ride({ walk: () => 9 }).rows, end = step.slice(-30)
  assert.ok(end.every(r => r.v === 0 && Math.abs(r.off) < 0.06), 'osoba z boku — kamera dojeżdża i staje')
  assert.ok(Math.min(...step.map(r => r.off)) > -0.09, 'bez przejechania celu')
  assert.ok(Math.max(...step.map(r => r.v)) <= 18.001 && jump(step) <= 2.41, 'prędkość i przyspieszenie ograniczone')
  const go = ride({ walk: t => t < 1000 ? 0 : (t - 1000) / 1000 * 6 }).rows
  assert.ok(Math.max(...go.slice(30).map(r => Math.abs(r.off))) < 0.25, 'idąca osoba zostaje w kadrze')
  const pace = ride({ walk: t => 8 * Math.sin(t / 1000 * 0.8), ms: 25000 }).rows
  assert.ok(Math.max(...pace.map(r => Math.abs(r.off))) < 0.3, 'chodzenie tam i z powrotem')
  out.push(`płynność: skok o 9° → zostaje ${(end.at(-1).off * 100).toFixed(1)}% kadru; marsz 6°/s → najwyżej ${(Math.max(...go.slice(30).map(r => Math.abs(r.off))) * 100).toFixed(0)}% od środka; największa zmiana prędkości ${jump(step).toFixed(1)}°/s na 0,1 s`)
  // źle ustawiony kadr: kamera nie może kołysać się bez końca; różne opóźnienia
  for (const [real, fov, lag] of [[30, 30, 100], [30, 30, 450], [14, 30, 250], [55, 30, 250], [14, 55, 250], [30, 14, 250]]) {
    const { rows, p } = ride({ real, fov, lag, walk: () => real * 0.25, ms: 40000 }), tail = rows.slice(-80)
    const swing = Math.max(...tail.map(r => r.off)) - Math.min(...tail.map(r => r.off))
    assert.ok(swing < 0.12, `kadr ${real}° ustawiony jako ${fov}°, opóźnienie ${lag} ms: kołysanie ${swing.toFixed(2)}`)
    out.push(`kadr ${real}° ustawiony jako ${fov}°, opóźnienie ${lag} ms: na końcu kołysanie ${(swing * 100).toFixed(1)}% kadru, łagodność ${p.calm.toFixed(2)}`)
  }
  // zajęty procesor: rozpoznawanie dużo rzadsze
  for (const every of [250, 500, 700]) {
    const s = ride({ every, walk: () => 9, ms: 30000 }).rows.slice(-50), go = ride({ every, walk: t => t < 1000 ? 0 : (t - 1000) / 1000 * 4 }).rows.slice(40)
    const swing = Math.max(...s.map(r => r.off)) - Math.min(...s.map(r => r.off)), far = Math.max(...go.map(r => Math.abs(r.off)))
    out.push(`klatka co ${every} ms: kołysanie ${(swing * 100).toFixed(1)}%, marsz 4°/s do ${(far * 100).toFixed(0)}% od środka`)
    assert.ok(swing < 0.12 && far < 0.35, out.at(-1))
  }
  const gone = ride({ walk: t => t / 1000 * 6, vis: t => t < 5000, ms: 8000 }).rows
  assert.ok(gone.filter(r => r.t > 6500).every(r => r.v === 0), 'bez pomiarów kamera hamuje do zera')
}

/* ---------- zajęty procesor ---------- */
{
  const l = new Load(); let t = 0; const feed = (v, n) => { for (let i = 0; i < n; i++) l.add(t += 2000, v); return [l.slow, l.over] }
  assert.deepEqual(feed(70, 5), [false, false]); assert.deepEqual(feed(100, 1), [false, false], 'jeden skok niczego nie zmienia')
  feed(70, 5); assert.deepEqual(feed(87, 20), [true, false], '87% — wolniej, ale podąża'); assert.deepEqual(feed(82, 10), [true, false], 'bez migania przy progu')
  assert.deepEqual(feed(97, 10), [true, true]); assert.deepEqual(feed(90, 10), [true, true]); assert.deepEqual(feed(86, 10), [true, false]); assert.deepEqual(feed(60, 6), [false, false])
  const n = new Load(); for (let i = 1; i <= 4; i++) n.add(i * 2000, 99); assert.ok(n.slow && !n.over, 'najpierw zwalnia'); for (let i = 0; i < 9; i++) n.add(8000, 99); assert.ok(!n.over, 'ten sam odczyt się nie powtarza')
  for (let i = 5; i <= 8; i++) n.add(i * 2000, 99); assert.ok(n.over); n.add(60000, 99); assert.ok(!n.over && !n.slow, 'stare odczyty się nie liczą')
}

/* ---------- całość na atrapie gimbala ---------- */
let frames = [], other = [], heard = null, gone = null
const t0 = performance.now()
const writer = { async writeValueWithoutResponse(b) {
  const d = new DataView(b.buffer, b.byteOffset + 11)
  if (b[9] === 0x04 && b[10] === 0x0c) frames.push({ t: performance.now() - t0, yaw: d.getInt16(0, true), pitch: d.getInt16(4, true), flag: b[17] }); else other.push(b[10])
} }
const STATUS = Uint8Array.from(Buffer.from('551204C704027DA0000427008000010171BF', 'hex'))
const tell = () => heard?.({ target: { value: new DataView(STATUS.buffer) } })
const notifier = { addEventListener(_, f) { heard = f }, removeEventListener() {}, async startNotifications() { setTimeout(tell, 10) } }
let names = ['DJI RS4-A', 'DJI RS4-B'], powered = true
const device = () => ({ name: names.shift(), addEventListener(_, f) { gone ??= f }, gatt: { disconnect() {}, async connect() { if (!powered) throw new Error('GATT: brak'); return { async getPrimaryService() { return { async getCharacteristic(id) { return id === 0xfff5 ? writer : notifier } } } } } } })
Object.defineProperty(globalThis, 'navigator', { value: { bluetooth: { requestDevice: async () => device() } }, configurable: true })
globalThis.window ??= globalThis
const G = await import('../../src/renderer/services/gimbal/index.ts'), F = await import('../../src/renderer/services/gimbal/follow.ts')
const wait = ms => new Promise(r => setTimeout(r, ms))
await Promise.all([G.addGimbal()]); await G.addGimbal()
const [g, g2] = G.gimbals
assert.ok(g?.state === 'on' && g2?.state === 'on', 'dwie atrapy połączone')
g.asleep = g2.asleep = false // nagrana ramka stanu pochodzi z uśpionego gimbala

let scene, asked = []
const reset = () => { scene = { key: 'wizja', people: [person(0.8), person(0.2, 0.2, 40)], cut: false, frozen: 0, none: '', slow: 0, fail: false }; frames = []; other = [] }
F.followIO.view = () => scene.none || { key: scene.key, at: scene.frozen || performance.now() }
let nears = 0, wides = 0
F.followIO.find = async (_, v, near) => { near ? nears++ : wides++; const s = scene; if (s.slow) await wait(s.slow); if (s.fail) throw new Error('model'); return { people: s.people.map(p => ({ ...p })), cut: s.cut, at: v.at } }
F.followIO.need = (x, on) => asked.push([x.name, on])
const moving = () => frames.some(f => f.yaw || f.pitch)
const f = F.followOf(g)
async function start(who = g) {
  reset(); F.openFollow(who, true); await wait(450)
  assert.equal(F.followOf(who).people.length, 2, 'ramki osób do kliknięcia'); assert.ok(!frames.length, 'samo wybieranie nie rusza kamerą')
  assert.equal(F.pickFollow(who, 0.5, 0.5), false, 'klik w puste miejsce niczego nie zaczyna')
  assert.equal(F.pickFollow(who, 0.8, 0.5), true); await wait(700)
  assert.ok(F.following(who) && moving() && frames.at(-1).yaw > 0, 'osoba po prawej — kamera jedzie w prawo')
}
// po zatrzymaniu: krótko potem trzy ramki zerowe, na końcu oddanie sterowania i cisza
async function stopped(what, text, resume) {
  await wait(250)
  assert.equal(F.following(g), false, what + ': podążanie wyłączone')
  const z = frames.at(-1); assert.ok(!z.yaw && !z.pitch && z.flag === 0, what + ': kamera stoi, sterowanie oddane')
  const n = frames.length; await wait(400); assert.equal(frames.length, n, what + ': żadnej ramki więcej')
  assert.match(f.text, text, what); assert.equal(f.resume, resume, what + ': wznowienie')
  out.push('stop — ' + what + ': „' + f.text + '”')
}

await start()
nears = wides = 0; await wait(2100); assert.ok(nears >= 5 && wides <= 3, `śledzona osoba: ${nears} × wycinek, ${wides} × cały kadr`); out.push(`w 2,1 s: ${nears} × wycinek, ${wides} × cały kadr`)
const v = frames.map(x => x.yaw), gaps = frames.slice(1).map((x, i) => x.t - frames[i].t)
assert.ok(v[0] < 60 && v.every((x, i) => !i || x - v[i - 1] <= 75), 'łagodny rozpęd: ' + v.join(' '))
assert.ok(gaps.every(x => x < 160), 'ramki co ok. 100 ms')
F.stopFollow(g); await stopped('przycisk', /^$/, false)

await start(); scene.people = [person(0.2, 0.2, 40)]; await wait(700)
assert.equal(f.phase, 'search'); assert.ok(F.following(g), 'chwilę czeka')
await wait(LOST_MS - 300); await stopped('zgubiona osoba (inna wciąż jest w kadrze)', /nie widzę już tej osoby/, false)

await start(); scene.people = [person(0.2, 0.2, 40)]; await wait(800); scene.people = [person(0.79), person(0.2, 0.2, 40)]; await wait(500)
assert.ok(F.following(g) && f.phase === 'track', 'osoba zasłonięta na chwilę — podąża dalej'); F.stopFollow(g); await wait(200)

await start(); scene.key = 'multiview'; await wait(120); await stopped('zmiana wizji', /zmieniła się wizja/, true)
frames = []; assert.equal(await F.resumeFollow(g), true, '„Wznów” znajduje tę samą osobę na nowym obrazie'); await wait(400); assert.ok(moving()); F.stopFollow(g); await wait(200)
await start(); scene.key = 'multiview'; await wait(400); scene.people = [person(0.8, 0.2, 40)]; frames = []
assert.equal(await F.resumeFollow(g), false, '„Wznów” nie bierze kogoś innego w tym samym miejscu'); await wait(300); assert.ok(!moving() && !F.following(g))

await start(); scene.none = 'Kamera nie jest na wizji'; await wait(120); await stopped('kamera zeszła z wizji', /nie jest na wizji/, true)
await start(); scene.cut = true; await wait(250); await stopped('nagła zmiana obrazu', /nagle się zmienił/, true)
await start(); scene.frozen = performance.now(); await wait(850); await stopped('obraz stanął', /przestał płynąć/, true)
await start(); scene.slow = 4000; await wait(1650); await stopped('wykrywanie nie nadąża', /nie nadąża/, true); scene.slow = 0; await wait(2600)
await start(); scene.fail = true; await wait(300); await stopped('błąd wykrywania', /nie działa/, false); scene.fail = false; await wait(1100)
let clock = 1e6, finds = 0; const load = (v, n = 1) => { for (let i = 0; i < n; i++) { const c = { at: clock += 2000, v }; F.followIO.cpu = () => c } }
const feed = async (v, n) => { for (let i = 0; i < n; i++) { load(v); await wait(110) } }
const find0 = F.followIO.find; F.followIO.find = (...a) => { finds++; return find0(...a) }
await start(); finds = 0; await wait(1500); const quick = finds; await feed(88, 6); assert.ok(F.following(g) && f.cpu >= 85, 'zajęty procesor: podąża dalej'); finds = 0; await wait(1500)
assert.ok(finds <= quick * 0.65, `rozpoznaje rzadziej: ${quick} → ${finds} na 1,5 s`); out.push(`procesor 88%: ${quick} → ${finds} rozpoznań na 1,5 s`)
await feed(98, 9); await stopped('przeciążony procesor', /procesor jest zajęty w 9\d%/, true); finds = 0; await wait(800); assert.ok(!finds && !f.people.length, 'przeciążony: nie szuka osób')
assert.equal(F.pickFollow(g, 0.8, 0.5), false); assert.equal(await F.resumeFollow(g), false); assert.match(f.text, /Podążanie zaczeka/); assert.ok(!F.following(g))
await feed(40, 8); assert.ok(!f.cpu && !f.none, 'procesor wolny'); await wait(300); assert.ok(!F.following(g) && f.people.length === 2, 'samo nie rusza, ale można wskazać'); F.followIO.find = find0
await start(); g.asleep = true; await wait(120); await stopped('gimbal zasnął', /śpi/, true); g.asleep = false
await start(); g.pose = { yaw: 85, pitch: 0, roll: 0 }; F.stopFollow(g); await wait(200)
g.pose = { yaw: 0, pitch: 0, roll: 0 }; await start(); g.pose = { yaw: 85, pitch: 0, roll: 0 }; await wait(120); await stopped('za daleko od startu', /za daleko/, false); g.pose = null

/* ---------- klik w osobę bez ramki ---------- */
{
  reset(); const all = scene.people, find = F.followIO.find; scene.people = [all[1]]; F.openFollow(g, true); await wait(700); assert.equal(f.people.length, 1)
  F.followIO.find = async (x, v, near) => near ? { people: [{ ...all[0] }], cut: false, at: v.at } : find(x, v, near)
  assert.equal(await F.clickFollow(g, 0.5, 0.5), false, 'nikogo w tym miejscu'); assert.match(f.text, /Nie widzę tu osoby/); assert.ok(!F.following(g) && !frames.length)
  assert.equal(await F.clickFollow(g, 0.8, 0.5), true, 'klik w osobę, której model nie zauważył w całym kadrze'); assert.ok(F.following(g)); F.stopFollow(g); F.followIO.find = find; await wait(300)
}

/* ---------- przejęcie ręczne ---------- */
G.setTune(g, { speed: 100, smooth: 0 })
await start(); frames = []; G.drive(g, -1, 0); assert.equal(F.following(g), false, 'joystick kończy podążanie od razu')
await wait(250); assert.ok(frames.length >= 2 && frames.every(x => x.yaw === -450), 'jedzie tylko ręka: ' + frames.map(x => x.yaw)); G.stopMove(g); await stopped('joystick', /sterujesz ręcznie/, true)
await start(); G.drive(g, 0.5, 0, undefined, true); assert.equal(F.following(g), false); await wait(900); await stopped('telefon', /ręcznie/, true)
await start(); G.stopMove(g); await wait(250); assert.ok(F.following(g) && frames.at(-1).yaw > 0, 'puszczenie nietrzymanego przycisku nie zatrzymuje w połowie'); F.stopFollow(g); await wait(200)
for (const [what, go, id] of [['ujęcie', () => G.goTo(g, { yaw: 10, pitch: 0, focusMode: 'keep' }), 0x14], ['środek', () => G.center(g), 0x4c], ['Lock', () => G.setLock(g, true), 0x4c]]) {
  await start(); go().catch(() => {}); assert.equal(F.following(g), false, what)
  await wait(400); assert.ok(other.includes(id), what + ': polecenie poszło'); assert.ok(!frames.at(-1).yaw && frames.at(-1).flag === 0, what + ': prędkość wyzerowana przed poleceniem')
}
await wait(4500) // ponowienia polecenia bez potwierdzenia

/* ---------- drugi gimbal i rozłączenie ---------- */
await start(g2); assert.equal(F.following(g), false, 'podąża tylko wybrany'); G.drive(g, 0, 0); assert.ok(F.following(g2), 'ruszenie jednym nie zatrzymuje drugiego')
F.stopFollow(g2); F.openFollow(g2, false); await wait(200); assert.deepEqual(asked.filter(a => a[0] === g2.name), [[g2.name, true], [g2.name, false]], 'obraz otwarty tylko na czas użycia')
await start(); powered = false; frames = []; gone(); await wait(250)
assert.equal(F.following(g), false); assert.match(f.text, /rozłączył/); const n = frames.length
powered = true; for (let i = 0; i < 40 && g.state !== 'on'; i++) await wait(100)
assert.equal(g.state, 'on', 'gimbal wrócił sam'); await wait(400); assert.ok(!F.following(g) && !frames.slice(n).some(x => x.yaw), 'po powrocie połączenia kamera nie rusza sama')
out.push('stop — rozłączenie Bluetooth: „' + f.text + '”, po powrocie stoi')

console.log(out.join('\n')); console.log('podążanie za osobą: wszystkie testy OK'); process.exit(0)
