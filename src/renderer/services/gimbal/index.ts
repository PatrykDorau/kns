// Gimbale DJI RS (np. RS 4) przez Bluetooth z okna sterowania (Web Bluetooth w Electronie) — kilka naraz.
// Urządzenie wybiera proces główny (select-bluetooth-device): pierwsze „DJI RS…”, którego nazwy nie ma na liście już połączonych.
// Ramki i polecenia — ./duml.ts. Gimbal przyjmuje jedno połączenie naraz: aplikacja Ronin na telefonie musi być zamknięta.
import { reactive } from 'vue'
import { api, settings } from '@/stores'
import { CMD, FOCUS_MOTORS, build, centerData, modeData, createParser, focusData, gotoData, hex, readFocus, readPose, readStatus, speedData, type Frame } from './duml'

const SVC = 0xfff0, NOTIFY = 0xfff4, WRITE = 0xfff5
const GIMBAL = 0x04, TICK = 100 // ruch przytrzymaniem: ramka prędkości co 100 ms

export interface Pose { yaw: number, roll: number, pitch: number }
export interface Gimbal {
  key: number
  state: 'connecting' | 'on' | 'off'
  name: string // nazwa Bluetooth, np. „DJI RS4-XXXXXX”
  error: string
  asleep: boolean // silniki wyłączone (uśpiony, złożony albo niewyważony)
  locked: boolean
  pose: Pose | null // położenie z gimbala (ok. raz na sekundę)
  zoom: { addr: number, seen: boolean, calibrated: boolean, pos: number | null, mode?: number } // mode: 0 F, 1 I, 2 Z (diody na silniku)
  ping: number // ms ostatniej odpowiedzi na „Sprawdź”
  moving: string // kierunek ruchu przytrzymaniem ('' — stoi)
  reconnects?: number // ile razy połączenie wróciło samo
  lock?: boolean // tryb Lock (jak przycisk na gimbalu): kamera trzyma kierunek, gdy rusza się rączką
  log: string[]
}

interface Link { device: any, writer: any, focusBusy?: boolean, notifier?: any, onNote?: (ev: any) => void, seq: number, manual: boolean, chain: Promise<unknown>, waiting: Map<number, (f: Frame | null) => void>, timer: any, zoomTimer: any }

export const gimbals = reactive<Gimbal[]>([])
export const scan = reactive({ busy: false, error: '' })
const links = new Map<number, Link>()
let nextKey = 1

function note(g: Gimbal, line: string) {
  g.log.unshift(new Date().toLocaleTimeString('pl-PL') + '  ' + line)
  if (g.log.length > 40) g.log.length = 40
}

// Przyczyna rozłączeń co ~60 s (sprawdzone na RS 4): moduł 0x27 co sekundę pyta aplikację (0x00:0x00, z prośbą o odpowiedź),
// a bez odpowiedzi przez minutę gimbal zrywa połączenie. Odpowiadamy na każde pytanie skierowane do nas: ta sama ramka
// zwrotnie (attr 0x80, ten sam numer), dane 00 — „OK”.
function answer(link: Link, f: Frame) {
  if (!link.writer) return
  write(link, build(f.set, f.id, [0x00], f.seq, 0x80, 0x02, f.src)).catch(() => {})
}
function onFrame(g: Gimbal, link: Link, f: Frame) {
  if ((f.attr & 0x40) && !(f.attr & 0x80) && f.dst === 0x02) answer(link, f)
  if (f.attr & 0x80) { const done = link.waiting.get(f.seq); if (done) { link.waiting.delete(f.seq); done(f) } }
  if (f.set !== 0x04) return
  if (f.id === CMD.status && !(f.attr & 0x80)) { const s = readStatus(f.data); if (s) { g.asleep = s.asleep; g.locked = s.locked } }
  else if (f.id === CMD.pose) g.pose = readPose(f.data)
  // stan focus motora — tylko z ramek stanu (09 …); adres silnika bierzemy stąd (z 0xDF też przychodzą inne ramki — przez nie
  // aplikacja przełączała się na zły adres i silnik ruszał tylko raz)
  else if (f.id === CMD.focus && FOCUS_MOTORS.includes(f.src) && !(f.attr & 0x80)) { const z = readFocus(f.data); if (z) { g.zoom.addr = f.src; g.zoom.seen = true; g.zoom.calibrated = z.calibrated; g.zoom.mode = z.mode; if (z.pos !== null && !focusRun.has(g.key) && !focusHeld.has(g.key) && Date.now() > (focusQuiet.get(g.key) || 0)) g.zoom.pos = z.pos } }
}

async function attach(g: Gimbal, link: Link) {
  const server = await link.device.gatt.connect()
  const svc = await server.getPrimaryService(SVC)
  const notifier = await svc.getCharacteristic(NOTIFY)
  link.writer = await svc.getCharacteristic(WRITE)
  const parse = createParser(f => onFrame(g, link, f))
  // po ponownym połączeniu ten sam obiekt — stary odbiornik zdjęty, żeby ramki nie liczyły się dwa razy
  if (link.notifier && link.onNote) link.notifier.removeEventListener('characteristicvaluechanged', link.onNote)
  link.notifier = notifier
  link.onNote = (ev: any) => { const v: DataView = ev.target.value; parse(new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice()) }
  notifier.addEventListener('characteristicvaluechanged', link.onNote)
  await notifier.startNotifications()
  g.state = 'on'; g.error = ''
  note(g, 'połączono')
  await check(g)
  const p = pendingGo.get(g.key) // ujęcie kliknięte w czasie łączenia
  if (p) { pendingGo.delete(g.key); if (Date.now() - p.at < 10000) goTo(g, p.shot) }
}

// błąd połączenia po polsku (Bluetooth podaje go po angielsku)
const why = (e: any) => /GATT|disconnected|NetworkError|connect/i.test(String(e?.message || e)) ? 'gimbal nie odpowiada — sprawdź, czy jest włączony i czy nie łączy się z nim telefon' : String(e?.message || e)
// łączenie z jedną ponowną próbą (gimbal chwilę po rozłączeniu bywa jeszcze zajęty)
async function attachRetry(g: Gimbal, link: Link) {
  try { await attach(g, link) } catch { await new Promise(r => setTimeout(r, 1500)); await attach(g, link) }
}

const fresh = (name: string): Gimbal => reactive({ key: nextKey++, state: 'connecting', name, error: '', asleep: false, locked: false, pose: null, zoom: { addr: FOCUS_MOTORS[0], seen: false, calibrated: false, pos: null }, ping: 0, moving: '', log: [] }) as Gimbal

// Dodaje gimbal: szuka (do 15 s) włączonego „DJI RS…”, którego jeszcze nie ma na liście, i łączy się z nim.
export async function addGimbal() {
  const bt = (navigator as any).bluetooth
  if (!bt) { scan.error = 'Ten komputer nie udostępnia Bluetooth.'; return }
  scan.busy = true; scan.error = ''
  try {
    await api.btSkip(gimbals.filter(g => g.state !== 'off').map(g => g.name))
    const device = await bt.requestDevice({ filters: [{ namePrefix: 'DJI RS' }], optionalServices: [SVC] })
    const old = gimbals.find(g => g.name === device.name) // ten sam gimbal po rozłączeniu — wraca na swoje miejsce
    const g = old || fresh(device.name || 'DJI RS')
    if (!old) gimbals.push(g)
    const link: Link = { device, writer: null, seq: 1, manual: false, chain: Promise.resolve(), waiting: new Map(), timer: null, zoomTimer: null }
    links.set(g.key, link)
    device.addEventListener('gattserverdisconnected', () => drop(g, link))
    g.state = 'connecting'
    try { await attachRetry(g, link) } catch (e: any) { g.state = 'off'; g.error = 'Nie udało się połączyć: ' + why(e) + '.'; note(g, 'błąd połączenia: ' + (e?.message || e)) }
  } catch (e: any) {
    scan.error = e?.name === 'NotFoundError'
      ? (gimbals.some(g => g.state === 'on') ? 'Nie widzę kolejnego gimbala. Włącz go i zamknij aplikację Ronin na telefonie.' : 'Nie widzę gimbala. Włącz go, zamknij aplikację Ronin na telefonie i spróbuj ponownie.')
      : 'Nie udało się połączyć: ' + why(e) + '.'
  } finally { scan.busy = false }
}

function drop(g: Gimbal, link: Link) {
  clearInterval(link.timer); clearInterval(link.zoomTimer); link.timer = link.zoomTimer = null
  link.writer = null; g.moving = ''
  for (const done of link.waiting.values()) done(null)
  link.waiting.clear()
  if (link.manual || links.get(g.key) !== link) return
  note(g, 'rozłączono — łączę ponownie')
  autoReconnect(g, link)
}

// RS 4 zrywa połączenie Bluetooth z komputerem mniej więcej co minutę — aplikacja łączy się od razu sama,
// do skutku przez ok. 30 s; dopiero potem pokazuje „rozłączony” z przyciskiem „Połącz”.
async function autoReconnect(g: Gimbal, link: Link) {
  g.state = 'connecting'
  for (let i = 0; i < 12; i++) {
    if (link.manual || links.get(g.key) !== link) return
    try { await attach(g, link); g.reconnects = (g.reconnects || 0) + 1; return } catch {}
    await new Promise(r => setTimeout(r, i < 3 ? 500 : 2500))
  }
  if (link.manual || links.get(g.key) !== link) return
  g.state = 'off'; g.pose = null
  g.error = 'Gimbal się rozłączył (wyłączony, za daleko albo połączył się z telefonem).'
  note(g, 'nie udało się połączyć ponownie')
}

// Ponowne połączenie z tym samym gimbalem (bez szukania).
export async function reconnect(g: Gimbal) {
  const link = links.get(g.key)
  if (!link) return addGimbal()
  link.manual = false; g.state = 'connecting'; g.error = ''
  try { await attachRetry(g, link) } catch (e: any) { g.state = 'off'; g.error = 'Nie udało się połączyć: ' + why(e) + '.'; note(g, 'błąd połączenia: ' + (e?.message || e)) }
}

// Ręczne rozłączenie (np. żeby połączyć gimbal z telefonem) — bez samoczynnego łączenia; „Połącz” łączy znów.
export function disconnectGimbal(g: Gimbal) {
  const link = links.get(g.key)
  if (!link) return
  link.manual = true; halt(g); pendingGo.delete(g.key)
  try { link.device.gatt.disconnect() } catch {}
  drop(g, link)
  g.state = 'off'; g.pose = null; g.error = ''
  note(g, 'rozłączono ręcznie')
}
export function removeGimbal(g: Gimbal) {
  const link = links.get(g.key)
  if (link) { link.manual = true; clearInterval(link.timer); clearInterval(link.zoomTimer); try { link.device.gatt.disconnect() } catch {} links.delete(g.key) }
  const i = gimbals.indexOf(g)
  if (i >= 0) gimbals.splice(i, 1)
}

// Zapis do gimbala — po kolei (Bluetooth nie przyjmie dwóch zapisów naraz).
function write(link: Link, frame: Uint8Array) {
  const run = link.chain.then(() => link.writer?.writeValueWithoutResponse(frame))
  link.chain = run.catch(() => {})
  return run
}

// Polecenie z potwierdzeniem (null — brak odpowiedzi).
export async function send(g: Gimbal, set: number, id: number, data: number[] = [], dst = GIMBAL, ms = 1500): Promise<Frame | null> {
  const link = links.get(g.key)
  if (!link?.writer) throw new Error('Gimbal nie jest połączony.')
  const n = link.seq = (link.seq % 0xfffe) + 1
  const reply = new Promise<Frame | null>(res => { link.waiting.set(n, res); setTimeout(() => { if (link.waiting.delete(n)) res(null) }, ms) })
  await write(link, build(set, id, data, n, 0x40, 0x02, dst))
  const f = await reply
  note(g, `→ ${dst.toString(16)} ${set.toString(16)}:${id.toString(16).padStart(2, '0')} [${hex(Uint8Array.from(data))}]  ← ${f ? '[' + hex(f.data) + ']' : 'brak odpowiedzi'}`)
  return f
}

// Polecenie bez potwierdzenia (ruch z prędkością).
function fire(g: Gimbal, id: number, data: number[]) {
  const link = links.get(g.key)
  if (!link?.writer) return
  const n = link.seq = (link.seq % 0xfffe) + 1
  write(link, build(0x04, id, data, n, 0x00)).catch(() => {})
}

// „Sprawdź” — pyta o wersję oprogramowania (polecenie ogólne 0x00:0x01) i mierzy czas odpowiedzi.
export async function check(g: Gimbal) {
  const t = performance.now()
  const f = await send(g, 0x00, 0x01).catch(() => null)
  if (f) { g.ping = Math.round(performance.now() - t); g.error = '' } else g.error = 'Gimbal nie odpowiada.'
  return !!f
}

const refused = (g: Gimbal, f: Frame | null | undefined, what: string) => {
  if (f === null) g.error = `Gimbal nie potwierdził: ${what}.`
  else if (f && f.data[0] !== 0) g.error = `Gimbal odrzucił: ${what} (kod ${f.data[0].toString(16)}).`
}

// Ruch joystickiem/strzałką: x — obrót (pan, −1 w lewo … 1 w prawo), y — pochylenie (tilt, −1 w dół … 1 w górę),
// r — przechył (roll, −1 w lewo … 1 w prawo). Ramka prędkości idzie co 100 ms, póki ruch trwa; drive(g, 0, 0) zatrzymuje.
// Szybkość i płynność — osobno dla każdej kamery (suwaki przy joysticku). Płynność: prędkość dochodzi do zadanej stopniowo
// (łagodny rozpęd i hamowanie, jak „smoothness” w aplikacji Ronin); 0 — od razu.
// Pilot na telefonie: bez nowego polecenia przez STALE ms ruch wygasa sam (zerwane połączenie nie zostawi kręcącej się kamery).
export const MAX_SPEED = 450
const STALE = 600
// axis — ruch w jednej osi: oś wybiera pierwsze wyraźne wychylenie (w bok — sam obrót, w górę/dół — samo pochylenie), aż do puszczenia.
// time — domyślny czas przejazdu do ujęcia w sekundach (ujęcie może mieć własny).
// speedX / speedY — szybkość obrotu (pan) i pochylenia (tilt) osobno, % pełnej.
export interface Tune { speedX: number, speedY: number, smooth: number, axis: boolean, time: number }
export const TIME_MIN = 0.5, TIME_MAX = 10
export function tune(g: Gimbal): Tune {
  const t = settings.gimbalTune?.[g.name]
  const sp = (v: number | undefined) => Math.max(5, Math.min(100, v ?? t?.speed ?? settings.gimbalSpeed ?? 50))
  return {
    speedX: sp(t?.speedX), speedY: sp(t?.speedY), smooth: Math.max(0, Math.min(100, t?.smooth ?? 30)),
    axis: t?.axis ?? true, time: Math.max(TIME_MIN, Math.min(TIME_MAX, t?.time ?? 2)),
  }
}
export function setTune(g: Gimbal, patch: Partial<Tune> & { speed?: number }) {
  const { speed, ...p } = patch
  const both = speed === undefined ? {} : { speedX: speed, speedY: speed } // „speed” — obie osie naraz
  settings.gimbalTune = { ...(settings.gimbalTune || {}), [g.name]: { ...tune(g), ...both, ...p } }
}
export const fine = { on: false } // Shift w joysticku — ruch precyzyjny (×0,3)
const target = new Map<number, { x: number, y: number, r: number, maxX: number, maxY: number, at: number, remote: boolean }>()
const vel = new Map<number, { yaw: number, pitch: number, roll: number }>() // prędkość wysłana ostatnio
const curve = (n: number) => Math.sign(n) * n * n // małe wychylenie — precyzyjnie, pełne — szybko
const axisLock = new Map<number, 'x' | 'y'>()
// zwraca wychylenie, które naprawdę poszło do gimbala (po blokadzie osi) — joystick rysuje gałkę tam
export function drive(g: Gimbal, x: number, y: number, max?: number, remote = false, r = 0): [number, number] {
  const tn = tune(g), f = fine.on && !remote ? 0.3 : 1
  const maxX = max ?? MAX_SPEED * tn.speedX / 100 * f, maxY = max ?? MAX_SPEED * tn.speedY / 100 * f
  const c = (n: number) => Math.max(-1, Math.min(1, n || 0))
  x = c(x); y = c(y); r = c(r)
  if (tn.axis && !r) {
    let a = axisLock.get(g.key)
    if (!a && Math.max(Math.abs(x), Math.abs(y)) > 0.15) axisLock.set(g.key, a = Math.abs(x) >= Math.abs(y) ? 'x' : 'y')
    if ((a ?? (Math.abs(x) >= Math.abs(y) ? 'x' : 'y')) === 'x') y = 0; else x = 0
  }
  const link = links.get(g.key)
  if (!link?.writer) return [x, y]
  if (Math.abs(x) < 0.04 && Math.abs(y) < 0.04 && Math.abs(r) < 0.04) { stopMove(g); return [0, 0] }
  target.set(g.key, { x, y, r, maxX, maxY, at: Date.now(), remote })
  g.moving = (x > 0.3 ? 'r' : x < -0.3 ? 'l' : '') + (y > 0.3 ? 'u' : y < -0.3 ? 'd' : '')
  if (link.timer) return [x, y]
  g.error = ''
  vel.set(g.key, { yaw: 0, pitch: 0, roll: 0 })
  const tick = () => {
    let t = target.get(g.key)
    if (t?.remote && Date.now() - t.at > STALE) { target.delete(g.key); axisLock.delete(g.key); t = undefined }
    const want = t ? { yaw: curve(t.x) * t.maxX, pitch: curve(t.y) * t.maxY, roll: curve(t.r) * Math.max(t.maxX, t.maxY) * 0.5 } : { yaw: 0, pitch: 0, roll: 0 }
    const v = vel.get(g.key)!, k = 1 - 0.85 * tune(g).smooth / 100
    v.yaw += (want.yaw - v.yaw) * k; v.pitch += (want.pitch - v.pitch) * k; v.roll += (want.roll - v.roll) * k
    if (!t && Math.abs(v.yaw) < 4 && Math.abs(v.pitch) < 4 && Math.abs(v.roll) < 4) { halt(g); return }
    fire(g, CMD.speed, speedData(v.yaw, v.roll, v.pitch, true))
  }
  tick(); link.timer = setInterval(tick, TICK)
  return [x, y]
}
export function startMove(g: Gimbal, x: number, y: number, speed: number) { drive(g, x, y, speed) }
// koniec ruchu: z płynnością kamera wyhamowuje stopniowo, bez — staje od razu
export function stopMove(g: Gimbal) {
  target.delete(g.key); axisLock.delete(g.key); g.moving = ''
  if (!tune(g).smooth) halt(g)
}
// natychmiastowe zatrzymanie: zera kilka razy, potem oddanie sterowania
export function halt(g: Gimbal) {
  target.delete(g.key); vel.delete(g.key); axisLock.delete(g.key)
  const link = links.get(g.key)
  if (!link || !link.timer) return
  clearInterval(link.timer); link.timer = null; g.moving = ''
  fire(g, CMD.speed, speedData(0, 0, 0, true))
  setTimeout(() => fire(g, CMD.speed, speedData(0, 0, 0, true)), 40)
  setTimeout(() => fire(g, CMD.speed, speedData(0, 0, 0, false)), 80)
}

// Lock / Follow — to samo, co przełącza przycisk trybu na gimbalu
export async function setLock(g: Gimbal, on: boolean) {
  g.error = ''
  const f = await send(g, 0x04, CMD.center, modeData(on)).catch(e => { g.error = e.message; return undefined })
  refused(g, f, on ? 'tryb Lock' : 'tryb Follow')
  if (f && f.data[0] === 0) g.lock = on
}
export async function center(g: Gimbal) {
  g.error = ''
  refused(g, await send(g, 0x04, CMD.center, centerData()).catch(e => { g.error = e.message; return undefined }), 'środek')
}

// Ujęcie: obrót i pochylenie w stopniach (bezwzględnie) w podanym czasie (własny czas ujęcia albo domyślny gimbala);
// focus motor jedzie w tym samym czasie, więc ostrość/zoom dochodzi razem z kadrem.
export const shotTime = (g: Gimbal, shot: { time?: number | null }) => Math.max(TIME_MIN, Math.min(TIME_MAX, shot.time ?? tune(g).time))
// Kliknięcie ujęcia czasem „nie działało”: (1) w trakcie samoczynnego ponownego łączenia (gimbal na chwilę bez połączenia) —
// teraz ujęcie czeka i rusza zaraz po połączeniu (do 10 s); (2) joystick jeszcze wyhamowywał (płynność) i ramki prędkości
// zagłuszały polecenie — teraz najpierw zatrzymanie; (3) zgubione potwierdzenie — do 3 prób.
type Target = { yaw: number, pitch: number, zoom?: number | null, time?: number | null }
const pendingGo = new Map<number, { shot: Target, at: number }>()
const afSeq = new Map<number, number>()
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
export async function goTo(g: Gimbal, shot: Target) {
  g.error = ''
  const link = links.get(g.key)
  if (!link?.writer) { pendingGo.set(g.key, { shot, at: Date.now() }); note(g, 'ujęcie czeka na połączenie'); return }
  pendingGo.delete(g.key)
  if (link.timer) { halt(g); await sleep(150) }
  const seconds = shotTime(g, shot)
  let f: Frame | null = null
  for (let i = 0; i < 3 && !f; i++) { f = await send(g, 0x04, CMD.goto, gotoData(shot.yaw, 0, shot.pitch, seconds)).catch(() => null); if (!f) await sleep(200) }
  refused(g, f, 'ujęcie')
  if (!f || f.data[0] !== 0) return
  if (shot.zoom != null) { const from = g.zoom.pos ?? shot.zoom; setZoom(g, shot.zoom, Math.max(150, Math.abs(shot.zoom - from) / seconds)) }
  // autofocus przez ATEM, gdy kamera dojedzie (kolejne kliknięcie ujęcia odwołuje poprzedni)
  const n = (afSeq.get(g.key) || 0) + 1; afSeq.set(g.key, n)
  if (autoFocusOn(g)) setTimeout(() => { if (afSeq.get(g.key) === n) autofocus(g) }, seconds * 1000 + 400)
}

/* ---------- autofocus kamery Blackmagic przez ATEM (sterowanie kamerą po HDMI) ---------- */
export const atemInput = (g: Gimbal) => settings.gimbalAtem?.[g.name] || 0
export function setAtemInput(g: Gimbal, input: number) { settings.gimbalAtem = { ...(settings.gimbalAtem || {}), [g.name]: input } }
export const autoFocusOn = (g: Gimbal) => !!settings.gimbalAutoFocus?.[g.name] && !!atemInput(g)
export function setAutoFocus(g: Gimbal, on: boolean) { settings.gimbalAutoFocus = { ...(settings.gimbalAutoFocus || {}), [g.name]: on } }
export const afState = reactive<Record<number, number>>({}) // kiedy ostatnio wysłano autofocus (do mignięcia przycisku)
export async function autofocus(g: Gimbal) {
  const input = atemInput(g)
  if (!input) { g.error = 'Wybierz, na którym wejściu ATEM jest ta kamera (przy „Autofocus”).'; return false }
  // ATEM po sieci — od razu; bez sieci — po USB przez SDK Blackmagic (pomocnik atem-usb.exe, ok. 1–2 s)
  const net = await api.atemState?.().catch(() => null)
  const usb = !net?.connected
  const res = usb
    ? await api.atemUsb?.('af', input).catch((e: any) => ({ ok: false, error: e?.message || String(e) }))
    : await api.atemRun?.('autofocus', input).catch((e: any) => ({ error: e?.message || String(e) }))
  if (res?.error || (usb && !res?.ok)) { g.error = 'Autofocus' + (usb ? ' (ATEM po USB)' : '') + ': ' + (res?.error || 'brak odpowiedzi'); return false }
  afState[g.key] = Date.now(); note(g, 'autofocus (ATEM ' + (usb ? 'USB' : 'sieć') + ', wejście ' + input + ')')
  return true
}

/* ---------- podgląd ujęcia: klatka z obrazu ATEM (USB) ---------- */
// Klatkę daje pulpit (camHooks.snapshot). Obraz z USB to wizja ATEM — gdy znamy wejście tej kamery, a na wizji jest inna, podglądu nie robimy.
export const camHooks = { snapshot: null as null | (() => string | null) }
async function thumbNow(g: Gimbal) {
  if (!camHooks.snapshot) return null
  const input = atemInput(g)
  if (input) { const st = await api.atemState?.().catch(() => null); if (st?.connected && st.program !== input) return null }
  return camHooks.snapshot()
}
export async function refreshThumb(g: Gimbal, i: number) {
  const t = await thumbNow(g)
  const list = shotsOf(g).slice()
  if (t && list[i]) { list[i] = { ...list[i], thumb: t }; putShots(g, list) }
}
// Prawy klik na mapie: kamera jedzie w to miejsce, a po dojechaniu zapisuje się ujęcie z domyślną nazwą (z podglądem).
export async function addShotAt(g: Gimbal, yaw: number, pitch: number) {
  const list = shotsOf(g)
  const shot: Shot = { name: 'Ujęcie ' + (list.length + 1), yaw, pitch, zoom: g.zoom.seen ? g.zoom.pos : null }
  putShots(g, [...list, shot])
  const i = list.length
  await goTo(g, shot)
  await sleep(shotTime(g, shot) * 1000 + 500)
  if (shotsOf(g)[i]?.name === shot.name) refreshThumb(g, i)
  return i
}

// Focus motor (silnik DJI na pierścieniu zoomu/ostrości), pozycja 0–4095. Silnik słucha tylko ciągłego strumienia pozycji
// (sprawdzone na RS 4: pojedyncza ramka jest przyjmowana, ale silnik stoi). Jak w DJI-RONIN-ESP32C6: ramka co 10 ms, ruch od
// pozycji podanej przez silnik, krokami do celu (bez skoku), na końcu jeszcze 300 ms z pozycją końcową. Silnik musi być w trybie F. Pozycję silnik podaje sam (stan 0x2F: 09 00 03 + pozycja), więc suwak pokazuje, gdzie naprawdę jest.
const FOCUS_TICK = 10, FOCUS_HOLD = 300, FOCUS_QUIET = 800
const focusQuiet = new Map<number, number>() // do kiedy odczyt z silnika nie nadpisuje suwaka (opóźniony stan „cofał” suwak)
export const focusHeld = new Set<number>() // suwak trzymany myszą
const focusRun = new Map<number, { goal: number, pos: number, rate: number, until: number }>()
function focusPump(g: Gimbal) {
  const link = links.get(g.key)
  if (!link?.writer) return
  if (link.zoomTimer) return
  const tick = () => {
    const r = focusRun.get(g.key)
    if (!r || !link.writer) { clearInterval(link.zoomTimer); link.zoomTimer = null; return }
    const step = r.rate * FOCUS_TICK / 1000
    r.pos = Math.abs(r.goal - r.pos) <= step ? r.goal : r.pos + Math.sign(r.goal - r.pos) * step
    if (r.pos === r.goal && Date.now() > r.until) { focusRun.delete(g.key); focusQuiet.set(g.key, Date.now() + FOCUS_QUIET); clearInterval(link.zoomTimer); link.zoomTimer = null; return }
    if (r.pos !== r.goal) r.until = Date.now() + FOCUS_HOLD
    g.zoom.pos = Math.round(r.pos)
    // Bluetooth nie zawsze nadąży co 10 ms — gdy poprzednia ramka jeszcze idzie, ta jest pomijana (bez kolejki i opóźnień)
    if (link.focusBusy) return
    link.focusBusy = true
    write(link, build(0x04, CMD.focus, focusData(r.pos), link.seq = (link.seq % 0xfffe) + 1, 0x00, 0x02, g.zoom.addr)).catch(() => {}).finally(() => { link.focusBusy = false })
  }
  tick(); link.zoomTimer = setInterval(tick, FOCUS_TICK)
}
// jazda silnika do pozycji (ujęcia, suwak); rate — jednostki na sekundę (domyślnie cały zakres w ok. 1,5 s)
export function setZoom(g: Gimbal, pos: number, rate = 3000) {
  const p = Math.max(0, Math.min(4095, Math.round(pos)))
  const from = focusRun.get(g.key)?.pos ?? g.zoom.pos ?? p
  focusRun.set(g.key, { goal: p, pos: from, rate, until: Date.now() + FOCUS_HOLD })
  focusPump(g)
}
const zoomDir = new Map<number, number>()
// przytrzymanie −/+: silnik jedzie w jedną stronę, póki przycisk wciśnięty; rate — jednostki na sekundę
export function startZoom(g: Gimbal, dir: number, rate = 1200) {
  if (zoomDir.get(g.key) === dir) return
  zoomDir.set(g.key, dir)
  const from = focusRun.get(g.key)?.pos ?? g.zoom.pos ?? 2048
  focusRun.set(g.key, { goal: dir > 0 ? 4095 : 0, pos: from, rate, until: Date.now() + FOCUS_HOLD })
  focusPump(g)
}
export function stopZoom(g: Gimbal) {
  zoomDir.delete(g.key)
  const r = focusRun.get(g.key)
  if (r) { r.goal = Math.round(r.pos); r.until = Date.now() + FOCUS_HOLD }
}

/* ---------- ujęcia i nazwy (zapamiętane według nazwy Bluetooth gimbala) ---------- */
// szkic w edytorze ujęcia (i = −1 — nowe ujęcie; pose — nowe położenie, jeszcze niezapisane)
export interface ShotDraft { key: number, i: number, name: string, time: number | null, pose: { yaw: number, pitch: number, zoom: number | null } | null }
export interface Shot { name: string, yaw: number, pitch: number, zoom: number | null, time?: number | null, thumb?: string } // time — własny czas przejścia (s), brak — domyślny; thumb — klatka z kamery (JPEG)
export const label = (g: Gimbal) => settings.gimbalNames?.[g.name] || g.name
export function rename(g: Gimbal, v: string) { settings.gimbalNames = { ...(settings.gimbalNames || {}), [g.name]: v.trim().slice(0, 24) } }
export const shotsOf = (g: Gimbal): Shot[] => settings.gimbalShots?.[g.name] || []
const putShots = (g: Gimbal, list: Shot[]) => { settings.gimbalShots = { ...(settings.gimbalShots || {}), [g.name]: list } }
// zapisuje obecne położenie (i zoom, jeśli silnik odpowiada) jako ujęcie; false — gimbal nie podał jeszcze położenia
export function saveShot(g: Gimbal, name = '') {
  if (!g.pose) return false
  const list = shotsOf(g)
  putShots(g, [...list, { name: name.trim().slice(0, 20) || 'Ujęcie ' + (list.length + 1), yaw: g.pose.yaw, pitch: g.pose.pitch, zoom: g.zoom.seen ? g.zoom.pos : null }])
  refreshThumb(g, list.length)
  return true
}
export function updateShot(g: Gimbal, i: number) {
  if (!g.pose) return false
  const list = shotsOf(g).slice(); if (!list[i]) return false
  list[i] = { ...list[i], yaw: g.pose.yaw, pitch: g.pose.pitch, zoom: g.zoom.seen ? g.zoom.pos : list[i].zoom }
  putShots(g, list); return true
}
// zmiany z edytora ujęcia naraz (nazwa, czas przejścia, nowe położenie)
export function editShot(g: Gimbal, i: number, patch: Partial<Shot>) {
  const list = shotsOf(g).slice(); if (!list[i]) return false
  const next = { ...list[i], ...patch }
  next.name = (next.name || '').trim().slice(0, 20) || list[i].name
  if (next.time == null) delete next.time
  list[i] = next; putShots(g, list); return true
}
export function renameShot(g: Gimbal, i: number, name: string) { const list = shotsOf(g).slice(); if (list[i] && name.trim()) { list[i] = { ...list[i], name: name.trim().slice(0, 20) }; putShots(g, list) } }
export function moveShot(g: Gimbal, i: number, d: number) { const list = shotsOf(g).slice(), j = i + d; if (!list[i] || !list[j]) return; [list[i], list[j]] = [list[j], list[i]]; putShots(g, list); if (lastShot[g.key] === i) lastShot[g.key] = j; else if (lastShot[g.key] === j) lastShot[g.key] = i }
export function dropShot(g: Gimbal, i: number) { const list = shotsOf(g).slice(); list.splice(i, 1); putShots(g, list) }
export const lastShot = reactive<Record<number, number>>({}) // ostatnio wybrane ujęcie (podświetlenie przycisku)
export function goShot(g: Gimbal, i: number) { const s = shotsOf(g)[i]; if (!s) return; lastShot[g.key] = i; return goTo(g, s) }
