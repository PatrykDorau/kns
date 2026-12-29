// Gimbale DJI RS (np. RS 4) przez Bluetooth z okna sterowania (Web Bluetooth w Electronie) — kilka naraz.
// Urządzenie wybiera proces główny (select-bluetooth-device): pierwsze „DJI RS…”, którego nazwy nie ma na liście już połączonych.
// Ramki i polecenia — ./duml.ts. Gimbal przyjmuje jedno połączenie naraz: aplikacja Ronin na telefonie musi być zamknięta.
import { reactive } from 'vue'
import { diagLog } from '@/services/diagLog'
import { api, settings } from '@/stores'
import { CMD, FOCUS_MOTORS, build, centerData, modeData, createParser, focusData, gotoData, hex, readFocus, readPose, readStatus, speedData, type Frame } from './duml'

const SVC = 0xfff0, NOTIFY = 0xfff4, WRITE = 0xfff5
const GIMBAL = 0x04, TICK = 100 // ruch przytrzymaniem: ramka prędkości co 100 ms

export interface Pose { yaw: number, roll: number, pitch: number }
// Silniki na pierścieniach obiektywu (do dwóch naraz). Adres zależy od trybu ustawionego przyciskiem na silniku:
// F (ostrość) — 0xBF, Z (zoom) — 0xDF (sprawdzone na RS 4 z dwoma silnikami). Każdy ma swój stan i swój suwak.
export interface Motor { addr: number, seen: boolean, calibrated: boolean, pos: number | null, mode?: number } // mode: 0 F, 1 I, 2 Z
export const FOCUS = 0xbf, ZOOM = 0xdf
export const motorName = (m: Motor) => m.mode === 1 ? 'Iris' : m.addr === ZOOM ? 'Zoom' : 'Focus'
// silniki, które odpowiadają (Focus przed Zoom)
export const motorsOf = (g: Gimbal) => FOCUS_MOTORS.map(a => g.motors[a]).filter(m => m?.seen)
export interface Battery { pct: number, volt: number, temp: number, charging: boolean, at: number }
export interface Gimbal {
  key: number
  state: 'connecting' | 'on' | 'off'
  name: string // nazwa Bluetooth, np. „DJI RS4-XXXXXX”
  error: string
  asleep: boolean // silniki wyłączone (uśpiony, złożony albo niewyważony)
  locked: boolean
  pose: Pose | null // położenie z gimbala (ok. raz na sekundę)
  motors: Record<number, Motor> // silnik F (0xBF) i Z (0xDF)
  battery: Battery | null // bateria gimbala (gimbal podaje sama co kilka sekund)
  ping: number // ms ostatniej odpowiedzi na „Sprawdź”
  moving: string // kierunek ruchu przytrzymaniem ('' — stoi)
  reconnects?: number // ile razy połączenie wróciło samo
  retrying?: boolean // rozłączony, ale aplikacja próbuje dalej w tle
  shaky?: boolean // zrywa się co chwilę — podpowiedź o przyczynie
  lock?: boolean // tryb Lock (jak przycisk na gimbalu): kamera trzyma kierunek, gdy rusza się rączką
  log: string[]
}

interface Link { attaching?: boolean, heard?: boolean, stale?: boolean, device: any, writer: any, focusBusy?: Set<number>, notifier?: any, onNote?: (ev: any) => void, seq: number, manual: boolean, chain: Promise<unknown>, waiting: Map<number, (f: Frame | null) => void>, timer: any, zoomTimer: any }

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
  link.heard = true
  if ((f.attr & 0x40) && !(f.attr & 0x80) && f.dst === 0x02) answer(link, f)
  if (f.attr & 0x80) { const done = link.waiting.get(f.seq); if (done) { link.waiting.delete(f.seq); done(f) } }
  // bateria (zestaw 0x0D, 0x02 — od modułu zasilania): napięcie mV, prąd mA (+ ładowanie), pojemność, temperatura 0,1°C, procent
  if (f.set === 0x0d && f.id === 0x02 && f.data.length >= 21 && f.data[0] === 0) {
    const dv = new DataView(f.data.buffer, f.data.byteOffset, f.data.byteLength)
    g.battery = { pct: Math.min(100, f.data[20]), volt: dv.getUint32(1, true) / 1000, temp: dv.getInt16(17, true) / 10, charging: dv.getInt32(5, true) > 50, at: Date.now() }
  }
  if (f.set !== 0x04) return
  if (f.id === CMD.status && !(f.attr & 0x80)) { const s = readStatus(f.data); if (s) { g.asleep = s.asleep; g.locked = s.locked } }
  else if (f.id === CMD.pose) g.pose = readPose(f.data)
  // stan focus motora — tylko z ramek stanu (09 …); adres silnika bierzemy stąd (z 0xDF też przychodzą inne ramki — przez nie
  // aplikacja przełączała się na zły adres i silnik ruszał tylko raz)
  else if (f.id === CMD.focus && FOCUS_MOTORS.includes(f.src) && !(f.attr & 0x80)) {
    const z = readFocus(f.data), m = g.motors[f.src], k = mk(g, f.src)
    if (z && m) { m.seen = true; m.calibrated = z.calibrated; m.mode = z.mode; if (z.pos !== null && !focusRun.has(k) && !focusHeld.has(k) && Date.now() > (focusQuiet.get(k) || 0)) m.pos = z.pos }
  }
}

// Bluetooth potrafi nie odpowiedzieć wcale (ani błędu, ani połączenia) — bez limitu czasu „łączę…” i „Szukam…” trwały
// bez końca, a wszystkie przyciski były zablokowane; pomagał dopiero restart aplikacji.
const CONNECT_MS = 8000
const within = <T,>(p: Promise<T>, ms: number, what: string) => {
  let t = 0
  return Promise.race([p, new Promise<never>((_, no) => { t = window.setTimeout(() => no(new Error('timeout: ' + what)), ms) })]).finally(() => clearTimeout(t))
}
// Gimbal przyjmuje jedno połączenie: niezwolnione (przerwane w połowie łączenie) sprawia, że przestaje się zgłaszać
// i wyszukiwanie go nie widzi. Dlatego po każdej nieudanej próbie i przed szukaniem — wyraźne rozłączenie.
const release = (link?: Link) => { if (link) { link.writer = null; try { link.device.gatt.disconnect() } catch { /* już rozłączony */ } } }

// stara, spóźniona próba nie może zerwać nowego połączenia z tym samym gimbalem
const mine = (g: Gimbal, link: Link) => { const l = links.get(g.key); return !l || l === link }

async function attach(g: Gimbal, link: Link) {
  link.attaching = true; link.heard = false
  try {
    await within(open(g, link), CONNECT_MS, 'połączenie')
  } catch (e) { if (mine(g, link)) release(link); throw e } finally { link.attaching = false }
  if (link.manual || links.get(g.key) !== link) { if (mine(g, link)) release(link); return } // w międzyczasie rozłączony ręcznie albo usunięty
  // połączenie jest, ale gimbal milczy (ani odpowiedzi, ani położenia) — to nie jest połączony gimbal
  if (!(await check(g)) && !link.heard) { link.attaching = true; release(link); link.attaching = false; throw new Error('timeout: gimbal milczy') }
  g.state = 'on'; g.error = ''; g.retrying = false
  note(g, 'połączono')
  const p = pendingGo.get(g.key) // ujęcie kliknięte w czasie łączenia
  if (p) { pendingGo.delete(g.key); if (Date.now() - p.at < 10000) goTo(g, p.shot) }
}
async function open(g: Gimbal, link: Link) {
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
}

// błąd połączenia po polsku (Bluetooth podaje go po angielsku)
const why = (e: any) => /GATT|disconnected|NetworkError|connect|timeout/i.test(String(e?.message || e)) ? 'gimbal nie odpowiada — sprawdź, czy jest włączony i czy nie łączy się z nim telefon' : String(e?.message || e)
// łączenie z jedną ponowną próbą (gimbal chwilę po rozłączeniu bywa jeszcze zajęty)
async function attachRetry(g: Gimbal, link: Link) {
  try { await attach(g, link) } catch { await new Promise(r => setTimeout(r, 1500)); if (link.manual || links.get(g.key) !== link) return; await attach(g, link) }
}

const fresh = (name: string): Gimbal => reactive({ key: nextKey++, state: 'connecting', name, error: '', asleep: false, locked: false, pose: null, motors: Object.fromEntries(FOCUS_MOTORS.map(a => [a, { addr: a, seen: false, calibrated: false, pos: null }])), battery: null, ping: 0, moving: '', log: [] }) as Gimbal

// Dodaje gimbal: szuka (do 15 s) włączonego „DJI RS…”, którego jeszcze nie ma na liście, i łączy się z nim.
export async function addGimbal() {
  const bt = (navigator as any).bluetooth
  if (!bt) { scan.error = 'Ten komputer nie udostępnia Bluetooth.'; return }
  scan.busy = true; scan.error = ''
  try {
    // rozłączone na liście: zwolnione, żeby gimbal znów się zgłaszał i dał się znaleźć
    for (const g of gimbals) if (g.state === 'off') release(links.get(g.key))
    await api.btSkip(gimbals.filter(g => g.state !== 'off').map(g => g.name))
    const device: any = await within(bt.requestDevice({ filters: [{ namePrefix: 'DJI RS' }], optionalServices: [SVC] }), 20000, 'szukanie')
    const old = gimbals.find(g => g.name === device.name) // ten sam gimbal po rozłączeniu — wraca na swoje miejsce
    const g = old || fresh(device.name || 'DJI RS')
    if (!old) gimbals.push(g)
    const link: Link = { device, writer: null, seq: 1, manual: false, chain: Promise.resolve(), waiting: new Map(), timer: null, zoomTimer: null }
    links.set(g.key, link); g.retrying = false
    device.addEventListener('gattserverdisconnected', () => drop(g, link))
    g.state = 'connecting'
    scan.busy = false // znaleziony — dalej łączenie; w tym czasie można szukać kolejnego albo przerwać
    try { await attachRetry(g, link) } catch (e: any) { if (link.manual || links.get(g.key) !== link) return; link.stale = true; g.state = 'off'; g.error = 'Nie udało się połączyć: ' + why(e) + '.'; note(g, 'błąd połączenia: ' + (e?.message || e)) }
  } catch (e: any) {
    scan.error = e?.name === 'NotFoundError'
      ? (gimbals.some(g => g.state === 'on') ? 'Nie widzę kolejnego gimbala. Włącz go i zamknij aplikację Ronin na telefonie.' : 'Nie widzę gimbala. Włącz go, zamknij aplikację Ronin na telefonie i spróbuj ponownie. Był włączony, a nikt go nie widzi? Wyłącz go i włącz: po zawieszeniu komputera trzyma stare połączenie.')
      : 'Nie udało się połączyć: ' + why(e) + '.'
  } finally { scan.busy = false }
}

function drop(g: Gimbal, link: Link) {
  clearInterval(link.timer); clearInterval(link.zoomTimer); link.timer = link.zoomTimer = null
  link.writer = null; g.moving = ''; auto.delete(g.key)
  for (const done of link.waiting.values()) done(null)
  link.waiting.clear()
  if (link.manual || link.attaching || links.get(g.key) !== link) return // w trakcie łączenia próbę ponawia ten, kto łączy
  note(g, 'rozłączono — łączę ponownie')
  const now = Date.now(), list = [...(drops.get(g.key) || []), now].filter(t => now - t < 600000)
  drops.set(g.key, list); g.shaky = list.length >= 3
  if (g.shaky) setTimeout(() => { if (Date.now() - (drops.get(g.key) || []).slice(-1)[0] >= 600000) g.shaky = false }, 600000)
  autoReconnect(g, link)
}

// RS 4 zrywa połączenie Bluetooth z komputerem mniej więcej co minutę — aplikacja łączy się od razu sama,
// przez ok. 30 s; potem pokazuje „rozłączony” z przyciskiem „Połącz”, a w tle próbuje dalej.
async function autoReconnect(g: Gimbal, link: Link) {
  g.state = 'connecting'
  for (let i = 0; i < 12; i++) {
    if (link.manual || links.get(g.key) !== link) return
    try { await attach(g, link); g.reconnects = (g.reconnects || 0) + 1; return } catch {}
    await new Promise(r => setTimeout(r, i < 3 ? 500 : 2500))
  }
  if (link.manual || links.get(g.key) !== link) return
  link.stale = true
  g.state = 'off'; g.pose = null
  g.error = 'Gimbal się rozłączył (wyłączony, za daleko albo połączył się z telefonem).'
  note(g, 'nie udało się połączyć ponownie')
  keepTrying(g, link)
}
// Gimbal wyłączony na chwilę, padł akumulator, ktoś odszedł z komputerem: co 20 s jeszcze jedna próba, najwyżej przez 15 minut.
// Kończy się, gdy operator sam kliknie „Połącz”, „Rozłącz” albo usunie gimbal.
const drops = new Map<number, number[]>()
export const RETRY = { ms: 20000, times: 45 }
async function keepTrying(g: Gimbal, link: Link) {
  const ours = () => !link.manual && links.get(g.key) === link && g.state === 'off'
  g.retrying = true
  for (let i = 0; i < RETRY.times; i++) {
    await new Promise(r => setTimeout(r, RETRY.ms))
    if (!ours()) break
    if (scan.busy) continue // operator właśnie szuka — próba w tle zajęłaby gimbal
    try { await attach(g, link); if (g.state === 'on') { link.stale = false; g.reconnects = (g.reconnects || 0) + 1; return } } catch { /* następna za 20 s */ }
  }
  if (links.get(g.key) === link) g.retrying = false
}

// Ponowne połączenie z tym samym gimbalem (bez szukania).
export async function reconnect(g: Gimbal) {
  const link = links.get(g.key)
  if (!link || link.stale) return addGimbal() // zapamiętane urządzenie już raz zawiodło — szukamy go od nowa, jak po restarcie aplikacji
  link.manual = false; g.state = 'connecting'; g.error = ''
  try { await attachRetry(g, link) } catch (e: any) { if (link.manual || links.get(g.key) !== link) return; link.stale = true; g.state = 'off'; g.error = 'Nie udało się połączyć: ' + why(e) + '. Kliknij „Połącz” jeszcze raz — poszukam go od nowa.'; note(g, 'błąd połączenia: ' + (e?.message || e)) }
}

// Ręczne rozłączenie (np. żeby połączyć gimbal z telefonem) — bez samoczynnego łączenia; „Połącz” łączy znów.
export function disconnectGimbal(g: Gimbal) {
  const link = links.get(g.key)
  if (!link) return
  if (g.state === 'connecting') link.stale = true // przerwane łączenie — następne „Połącz” zaczyna od szukania
  link.manual = true; takeOver(g, 'rozłączono gimbal'); halt(g); pendingGo.delete(g.key)
  try { link.device.gatt.disconnect() } catch {}
  drop(g, link)
  g.state = 'off'; g.pose = null; g.error = ''; g.retrying = g.shaky = false; drops.delete(g.key)
  note(g, 'rozłączono ręcznie')
}
export function removeGimbal(g: Gimbal) {
  const link = links.get(g.key)
  takeOver(g, 'usunięto gimbal'); halt(g)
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
// rate — szybkość przejazdu do ujęcia w °/s: czas wynika z odległości (ujęcie może mieć własny, stały czas).
// speedX / speedY — szybkość obrotu (pan) i pochylenia (tilt) osobno, % pełnej.
// stepF / stepZ — o ile przesuwa silnik F / Z jedno kliknięcie −/+ (jednostki 0–4095); hold — szybkość przy przytrzymaniu −/+ (jednostki na sekundę).
// afMin / afMax — zakres, w którym autofocus silnikiem może ruszać pierścień ostrości (bez dojeżdżania do ograniczników obiektywu)
export interface Tune { speedX: number, speedY: number, smooth: number, axis: boolean, rate: number, stepF: number, stepZ: number, hold: number, afMin: number, afMax: number }
export const TIME_MIN = 0.5, TIME_MAX = 10 // s — tyle przyjmuje polecenie przejazdu
export const RATE_MIN = 5, RATE_MAX = 90 // °/s
export const STEP_MIN = 10, STEP_MAX = 600, HOLD_MIN = 200, HOLD_MAX = 3000
export function tune(g: Gimbal): Tune {
  const t = settings.gimbalTune?.[g.name]
  const sp = (v: number | undefined) => Math.max(5, Math.min(100, v ?? t?.speed ?? settings.gimbalSpeed ?? 50))
  const st = (v: number | undefined) => Math.max(STEP_MIN, Math.min(STEP_MAX, v ?? 80))
  return {
    speedX: sp(t?.speedX), speedY: sp(t?.speedY), smooth: Math.max(0, Math.min(100, t?.smooth ?? 30)),
    axis: t?.axis ?? true, rate: Math.max(RATE_MIN, Math.min(RATE_MAX, t?.rate ?? 30)),
    stepF: st(t?.stepF), stepZ: st(t?.stepZ), hold: Math.max(HOLD_MIN, Math.min(HOLD_MAX, t?.hold ?? 1200)),
    afMin: Math.max(0, Math.min(4000, t?.afMin ?? 150)), afMax: Math.max(95, Math.min(4095, t?.afMax ?? 3945)),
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
// Podążanie za osobą (follow.ts) jedzie tym samym zegarem co joystick: auto — prędkość w jednostkach gimbala. Bez odświeżenia przez
// AUTO_STALE ms kamera staje. Każde sterowanie ręką (joystick, strzałki, telefon, ujęcie, mapa, środek, Lock) najpierw woła
// takeOver: podążanie się kończy, a ręka przejmuje kamerę od prędkości, którą właśnie miała.
const auto = new Map<number, { yaw: number, pitch: number, at: number }>()
const AUTO_STALE = 400
export const autoHook = { taken: null as null | ((g: Gimbal, why: string) => void) }
export function takeOver(g: Gimbal, why = 'sterujesz ręcznie') {
  const was = auto.delete(g.key)
  autoHook.taken?.(g, why)
  return was
}
export function steer(g: Gimbal, yaw: number, pitch: number) {
  const link = links.get(g.key)
  if (!link?.writer || target.has(g.key)) return false // ręka ma pierwszeństwo
  if (!auto.has(g.key)) { fixSeq.set(g.key, (fixSeq.get(g.key) || 0) + 1); pendingGo.delete(g.key) }
  auto.set(g.key, { yaw, pitch, at: Date.now() })
  if (!link.timer) pump(g, link)
  return true
}
export function steerStop(g: Gimbal) { if (auto.delete(g.key)) halt(g) }
// zwraca wychylenie, które naprawdę poszło do gimbala (po blokadzie osi) — joystick rysuje gałkę tam
export function drive(g: Gimbal, x: number, y: number, max?: number, remote = false, r = 0): [number, number] {
  takeOver(g)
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
  fixSeq.set(g.key, (fixSeq.get(g.key) || 0) + 1) // ręczny ruch odwołuje poprawkę ujęcia
  if (link.timer) return [x, y]
  g.error = ''
  pump(g, link)
  return [x, y]
}
// jeden zegar ruchu na gimbal: ramka prędkości co 100 ms, póki trwa joystick, wyhamowanie albo podążanie
function pump(g: Gimbal, link: Link) {
  vel.set(g.key, { yaw: 0, pitch: 0, roll: 0 })
  const tick = () => {
    let t = target.get(g.key)
    const a = t ? undefined : auto.get(g.key)
    if (a) {
      if (Date.now() - a.at > AUTO_STALE) { auto.delete(g.key); halt(g); return }
      vel.set(g.key, { yaw: a.yaw, pitch: a.pitch, roll: 0 }) // rozpęd i hamowanie liczy podążanie
      fire(g, CMD.speed, speedData(a.yaw, 0, a.pitch, true)); return
    }
    if (t?.remote && Date.now() - t.at > STALE) { target.delete(g.key); axisLock.delete(g.key); t = undefined }
    const want = t ? { yaw: curve(t.x) * t.maxX, pitch: curve(t.y) * t.maxY, roll: curve(t.r) * Math.max(t.maxX, t.maxY) * 0.5 } : { yaw: 0, pitch: 0, roll: 0 }
    const v = vel.get(g.key)!, k = 1 - 0.85 * tune(g).smooth / 100
    v.yaw += (want.yaw - v.yaw) * k; v.pitch += (want.pitch - v.pitch) * k; v.roll += (want.roll - v.roll) * k
    if (!t && Math.abs(v.yaw) < 4 && Math.abs(v.pitch) < 4 && Math.abs(v.roll) < 4) { halt(g); return }
    fire(g, CMD.speed, speedData(v.yaw, v.roll, v.pitch, true))
  }
  link.timer = setInterval(tick, TICK); tick()
}
export function startMove(g: Gimbal, x: number, y: number, speed: number) { drive(g, x, y, speed) }
// koniec ruchu: z płynnością kamera wyhamowuje stopniowo, bez — staje od razu
export function stopMove(g: Gimbal) {
  if (auto.has(g.key)) return // nikt nie trzyma joysticka (np. mysz zjechała z przycisku przechyłu) — podążanie ma własny „Stop”
  target.delete(g.key); axisLock.delete(g.key); g.moving = ''
  if (!tune(g).smooth) halt(g)
}
// natychmiastowe zatrzymanie: zera kilka razy, potem oddanie sterowania
export function halt(g: Gimbal) {
  target.delete(g.key); vel.delete(g.key); axisLock.delete(g.key); auto.delete(g.key)
  const link = links.get(g.key)
  if (!link || !link.timer) return
  clearInterval(link.timer); link.timer = null; g.moving = ''
  fire(g, CMD.speed, speedData(0, 0, 0, true))
  setTimeout(() => fire(g, CMD.speed, speedData(0, 0, 0, true)), 40)
  setTimeout(() => fire(g, CMD.speed, speedData(0, 0, 0, false)), 80)
}

// Lock / Follow — to samo, co przełącza przycisk trybu na gimbalu
export async function setLock(g: Gimbal, on: boolean) {
  if (takeOver(g, on ? 'włączono Lock' : 'wyłączono Lock')) { halt(g); await sleep(150) }
  g.error = ''
  const f = await send(g, 0x04, CMD.center, modeData(on)).catch(e => { g.error = e.message; return undefined })
  refused(g, f, on ? 'tryb Lock' : 'tryb Follow')
  if (f && f.data[0] === 0) g.lock = on
}
export async function center(g: Gimbal) {
  if (takeOver(g, 'kamera wraca na środek')) { halt(g); await sleep(150) }
  fixSeq.set(g.key, (fixSeq.get(g.key) || 0) + 1)
  g.error = ''
  refused(g, await send(g, 0x04, CMD.center, centerData()).catch(e => { g.error = e.message; return undefined }), 'środek')
}

// Ujęcie: obrót i pochylenie w stopniach (bezwzględnie) w podanym czasie (własny czas ujęcia albo domyślny gimbala);
// focus motor jedzie w tym samym czasie, więc ostrość/zoom dochodzi razem z kadrem.
// własny czas ujęcia albo odległość ÷ szybkość (krótki ruch — krótko, długi — dłużej); daleki zoom nie jedzie szybciej niż silnik lubi
const ZOOM_RATE = 2000 // jednostek silnika na sekundę
export function shotTime(g: Gimbal, shot: { yaw?: number, pitch?: number, time?: number | null, zoom2?: number | null, zoomMode?: ZoomMode }) {
  const cap = (s: number) => Math.max(TIME_MIN, Math.min(TIME_MAX, s))
  if (shot.time != null) return cap(shot.time)
  const p = g.pose, z = g.motors[ZOOM]
  if (!p || shot.yaw == null || shot.pitch == null) return 2
  const angle = Math.max(Math.hypot(shot.yaw - p.yaw, shot.pitch - p.pitch), Math.abs(p.roll))
  const zoom = shot.zoom2 != null && shot.zoomMode !== 'keep' && z?.seen && z.pos != null ? Math.abs(shot.zoom2 - z.pos) / ZOOM_RATE : 0
  return cap(Math.max(angle / tune(g).rate, zoom))
}
// Położenie przychodzi ok. raz na sekundę, więc tuż po ruchu jest nieaktualne. Czeka, aż dwa kolejne odczyty będą takie same.
export async function settledPose(g: Gimbal, max = 3500): Promise<Pose | null> {
  const t0 = Date.now()
  let last = g.pose, seen = 0
  while (Date.now() - t0 < max && g.state === 'on') {
    await sleep(60)
    const p = g.pose
    if (!p || p === last) continue
    if (last && Math.abs(p.yaw - last.yaw) <= 0.2 && Math.abs(p.pitch - last.pitch) <= 0.2 && ++seen) return p
    last = p
  }
  return g.pose
}
// Kliknięcie ujęcia czasem „nie działało”: (1) w trakcie samoczynnego ponownego łączenia (gimbal na chwilę bez połączenia) —
// teraz ujęcie czeka i rusza zaraz po połączeniu (do 10 s); (2) joystick jeszcze wyhamowywał (płynność) i ramki prędkości
// zagłuszały polecenie — teraz najpierw zatrzymanie; (3) zgubione potwierdzenie — do 3 prób.
// focusMode: go — ostrość z ujęcia, af — autofocus po dojechaniu, keep — nie ruszaj (ręcznie); zoomMode: go / keep
export type FocusMode = 'go' | 'af' | 'keep'
export type ZoomMode = 'go' | 'keep'
type Target = { yaw: number, pitch: number, zoom?: number | null, zoom2?: number | null, time?: number | null, focusMode?: FocusMode, zoomMode?: ZoomMode, fu?: number | null, lens?: number | null }
const pendingGo = new Map<number, { shot: Target, at: number }>()
const afSeq = new Map<number, number>()
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
// Daleki, gwałtowny ruch (np. kliknięcie w drugi koniec mapy): obrót > 90°, pochylenie > 45° albo powrót przechyłu (roll)
// o > 15° — przejazd do ujęcia zawsze ustawia roll na 0, a od kamery idą kable. Zwraca opis ruchu albo null.
export const BIG = { yaw: 90, pitch: 45, roll: 15 }
export function bigMove(g: Gimbal, t: { yaw: number, pitch: number }): string | null {
  const p = g.pose
  if (!p) return null
  const dy = Math.abs(t.yaw - p.yaw), dp = Math.abs(t.pitch - p.pitch), dr = Math.abs(p.roll)
  if (dy <= BIG.yaw && dp <= BIG.pitch && dr <= BIG.roll) return null
  const r = (n: number) => Math.round(n) + '°'
  return [dy > BIG.yaw && 'obrót o ' + r(dy), dp > BIG.pitch && 'pochylenie o ' + r(dp), dr > BIG.roll && 'roll z ' + r(p.roll) + ' do 0°'].filter(Boolean).join(', ')
}
export async function goTo(g: Gimbal, shot: Target) {
  takeOver(g, 'kamera jedzie do wybranego miejsca')
  g.error = ''
  const link = links.get(g.key)
  if (!link?.writer) { pendingGo.set(g.key, { shot, at: Date.now() }); note(g, 'ujęcie czeka na połączenie'); return }
  pendingGo.delete(g.key)
  const run = (fixSeq.get(g.key) || 0) + 1; fixSeq.set(g.key, run)
  if (link.timer) { halt(g); await sleep(150) }
  const seconds = shotTime(g, shot)
  let f: Frame | null = null
  // bez potwierdzenia ponawiamy, ale tylko dopóki nie wybrano czegoś nowszego — inaczej kamera wróciłaby do starego ujęcia
  for (let i = 0; i < 3 && !f; i++) { f = await send(g, 0x04, CMD.goto, gotoData(shot.yaw, 0, shot.pitch, seconds)).catch(() => null); if (fixSeq.get(g.key) !== run) return; if (!f) await sleep(200); if (fixSeq.get(g.key) !== run) return }
  refused(g, f, 'ujęcie')
  if (!f || f.data[0] !== 0) return
  const fMode: FocusMode = shot.focusMode ?? (autoFocusOn(g) && !afBlock(g) ? 'af' : 'go'), zMode: ZoomMode = shot.zoomMode ?? 'go'
  const cal = focusCal(g), fGoal = cal && shot.fu != null ? cal.o + shot.fu * cal.L : null // silnik F — tylko po kalibracji
  if (fMode === 'go' && shot.lens != null && atemInput(g)) setLensFocus(g, shot.lens, true)
  for (const [addr, goal] of [[FOCUS, fGoal], [ZOOM, shot.zoom2]] as const) {
    if (goal == null || !g.motors[addr]?.seen) continue
    if (addr === FOCUS ? fMode === 'keep' : zMode === 'keep') continue
    const from = g.motors[addr].pos ?? goal
    setZoom(g, goal, Math.max(150, Math.abs(goal - from) / seconds), addr)
  }
  // autofocus, gdy kamera dojedzie (kolejne kliknięcie ujęcia odwołuje poprzedni); silnikiem — od ostrości z ujęcia
  const n = (afSeq.get(g.key) || 0) + 1; afSeq.set(g.key, n)
  if (fMode === 'af') setTimeout(() => { if (afSeq.get(g.key) === n && !afBlock(g)) autofocusAny(g, shot.zoom ?? undefined) }, seconds * 1000 + 400)
  fixAim(g, shot, run, seconds)
}
// Po ręcznym przestawieniu gimbala polecony kąt i podawane położenie potrafią się rozjechać. Gdy kamera stanie obok ujęcia,
// jeden raz dojeżdża o zmierzoną różnicę. Ruch joystickiem albo kolejne ujęcie odwołuje poprawkę.
const fixSeq = new Map<number, number>()
const FIX_MIN = 0.4, FIX_MAX = 15
async function fixAim(g: Gimbal, shot: Target, run: number, seconds: number) {
  const mine = () => fixSeq.get(g.key) === run && g.state === 'on' && !g.asleep && !links.get(g.key)?.timer
  const off = (p: Pose) => ({ yaw: shot.yaw - p.yaw, pitch: shot.pitch - p.pitch })
  await sleep(seconds * 1000 + 300)
  if (!mine()) return
  const p = await settledPose(g)
  if (!p || !mine()) return
  const d = off(p), miss = Math.max(Math.abs(d.yaw), Math.abs(d.pitch))
  if (miss < FIX_MIN) return
  diagLog('ujęcie', 'kamera stanęła obok ujęcia o ' + miss.toFixed(1) + '°', { cel: { yaw: shot.yaw, pitch: shot.pitch }, jest: p })
  if (miss <= FIX_MAX) {
    await send(g, 0x04, CMD.goto, gotoData(shot.yaw + d.yaw, 0, shot.pitch + d.pitch, 1)).catch(() => null)
    await sleep(1300)
    if (!mine()) return
    const q = await settledPose(g)
    if (!q || !mine()) return
    const r = off(q), left = Math.max(Math.abs(r.yaw), Math.abs(r.pitch))
    note(g, 'poprawka ujęcia: ' + miss.toFixed(1) + '° → ' + left.toFixed(1) + '°')
    if (left < 1) return
  }
  g.error = 'Kamera stoi obok ujęcia — popraw kadr albo wybierz ujęcie jeszcze raz.'
}

/* ---------- autofocus kamery Blackmagic przez ATEM (sterowanie kamerą po HDMI) ---------- */
export const atemInput = (g: Gimbal) => settings.gimbalAtem?.[g.name] || 0
export function setAtemInput(g: Gimbal, input: number) { settings.gimbalAtem = { ...(settings.gimbalAtem || {}), [g.name]: input } }
// autofocus po ujęciu — domyślnie włączony (działa tylko, gdy jest kamera; inaczej po cichu pomijany)
export const autoFocusOn = (g: Gimbal) => (settings.gimbalAutoFocus?.[g.name] ?? true) && afMethod(g) !== null

/* ---------- czy kamera jest podłączona (obraz z ATEM po USB) ---------- */
// Obraz z ATEM to wizja miksera. ATEM nie mówi, czy kamera na innym wejściu ma sygnał — więc kamerę „widzimy”, gdy była
// na wizji z prawdziwym obrazem; gdy na wizji jest czarny obraz albo obraz przestał płynąć — kamera znika.
// state i program ustawia pulpit (DeskCams) co ok. 1,5 s; program null — nie wiadomo, co jest na wizji (ATEM tylko po USB).
export const camSignal = reactive({ state: 'none' as 'none' | 'black' | 'ok', program: null as number | null, seen: {} as Record<number, boolean> })
export function noteCamSignal(state: 'none' | 'black' | 'ok', program: number | null) {
  if (state !== camSignal.state || program !== camSignal.program) diagLog('obraz', 'obraz z ATEM: ' + ({ none: 'nie płynie', black: 'czarny / jednolity', ok: 'jest' })[state] + ', na wizji wejście ' + (program ?? '?'))
  camSignal.state = state; camSignal.program = program
  if (state === 'none') { camSignal.seen = {}; return } // ATEM odłączony — nic nie wiadomo
  const key = program ?? 0 // 0 — „to, co jest na wizji”, gdy nie znamy wejścia
  camSignal.seen = { ...camSignal.seen, [key]: state === 'ok' }
}
const onAir = (g: Gimbal) => { const i = atemInput(g); return camSignal.program == null || !i || camSignal.program === i }
// obraz tej kamery jest teraz na wizji (autofocus silnikiem i kalibracja tego potrzebują)
export const camNow = (g: Gimbal) => camSignal.state === 'ok' && onAir(g)
// kamera podłączona (przez ATEM autofocus działa także, gdy kamera jest na podglądzie)
export const camThere = (g: Gimbal) => { const i = atemInput(g); return camNow(g) || !!(i && camSignal.seen[i]) || (!!i && camSignal.program == null && !!camSignal.seen[0]) }
// dlaczego autofocus teraz nie zadziała ('' — zadziała)
export function afBlock(g: Gimbal, m = afMethod(g)): string {
  if (!m) return 'Wybierz kamerę w ATEM albo skalibruj silnik F (zębatka obok)'
  if (camSignal.state === 'none') return 'Brak obrazu z ATEM — podłącz mikser po USB'
  if (m === 'atem') return camThere(g) ? '' : 'Nie widzę kamery — włącz ją i daj raz na wizję ATEM'
  if (!onAir(g)) return 'Kamera nie jest na wizji — silnik ustawia ostrość z obrazu wizji'
  return camNow(g) ? '' : 'Nie widzę obrazu kamery — włącz ją (na wizji jest czarny obraz)'
}
// czym robić autofocus: silnikiem F (obraz z ATEM po USB) albo kamerą przez ATEM; null — nie ma czym
export type AfMethod = 'motor' | 'atem'
const motorOk = (g: Gimbal) => !!g.motors[FOCUS]?.seen && !!g.motors[FOCUS]?.calibrated && !!focusCal(g)
export function afMethod(g: Gimbal): AfMethod | null {
  const want = settings.gimbalAfMethod?.[g.name]
  if (want === 'atem' && atemInput(g)) return 'atem'
  if (want === 'motor' && motorOk(g)) return 'motor'
  return atemInput(g) ? 'atem' : motorOk(g) ? 'motor' : null // domyślnie kamera przez ATEM
}
export function setAfMethod(g: Gimbal, m: AfMethod) { settings.gimbalAfMethod = { ...(settings.gimbalAfMethod || {}), [g.name]: m } }
export function autofocusAny(g: Gimbal, from?: number) {
  const m = afMethod(g), why = afBlock(g, m)
  if (why) { if (m) g.error = 'Autofocus: ' + why; return Promise.resolve(false) }
  if (m === 'motor') return motorAF(g, from)
  if (m === 'atem') return autofocus(g)
  g.error = 'Autofocus: podłącz i skalibruj silnik F albo wybierz kamerę w ATEM (zębatka przy „Autofocus”).'
  return Promise.resolve(false)
}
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
  diagLog('af', 'autofocus ATEM → wejście ' + input + ' przez ' + (usb ? 'USB' : 'sieć'), res)
  if (res?.error || (usb && !res?.ok)) { g.error = 'Autofocus' + (usb ? ' (ATEM po USB)' : '') + ': ' + (res?.error || 'brak odpowiedzi'); return false }
  afState[g.key] = Date.now(); note(g, 'autofocus (ATEM ' + (usb ? 'USB' : 'sieć') + ', wejście ' + input + ')')
  return true
}

/* ---------- podgląd ujęcia: klatka z obrazu ATEM (USB) ---------- */
// Klatkę daje pulpit (camHooks.snapshot). Obraz z USB to wizja ATEM — gdy znamy wejście tej kamery, a na wizji jest inna, podglądu nie robimy.
export const camHooks = { snapshot: null as null | (() => string | null), sharpness: null as null | (() => Promise<number | null>), change: null as null | ((reset?: boolean) => Promise<number | null>) }

/* ---------- autofocus silnikiem F: szukanie najostrzejszego obrazu (kontrast, jak AF w aparacie) ---------- */
// Obraz z ATEM po USB to wizja miksera — gdy znamy wejście tej kamery, a na wizji jest inna, autofocus nie ma czego mierzyć.
// Zawsze w zakresie afMin–afMax (ustawiany w „Ustawieniach gimbala”, domyślnie z marginesem od końców — na końcach pierścień
// obiektywu stoi na ograniczniku i silnik buczy) i spokojnie (2000 j./s). Szuka wokół obecnej ostrości (albo ostrości z ujęcia):
// najpierw ±600 co 200, potem dokładniej; cały zakres — tylko gdy obraz w okolicy jest równo nieostry.
// Ruch suwakiem albo −/+ w trakcie — przerywa.
export const mafState = reactive<Record<number, { busy: boolean, text: string, at: number }>>({})
const mafSeq = new Map<number, number>()
export function stopMotorAF(g: Gimbal) { mafSeq.set(g.key, (mafSeq.get(g.key) || 0) + 1); if (mafState[g.key]?.busy) mafState[g.key] = { busy: false, text: 'przerwano', at: Date.now() } }
export async function motorAF(g: Gimbal, from?: number): Promise<boolean> {
  const m = g.motors[FOCUS], k = mk(g, FOCUS)
  const fail = (t: string) => { diagLog('af', 'autofocus silnikiem: ' + t); mafState[g.key] = { busy: false, text: t, at: Date.now() }; g.error = 'Autofocus silnikiem: ' + t; return false }
  if (!m?.seen || !m.calibrated) return fail('silnik F nie odpowiada albo nie jest skalibrowany')
  if (!focusCal(g)) return fail('najpierw skalibruj silnik F (Ustawienia gimbala)')
  if (!camHooks.sharpness) return fail('brak obrazu z kamery (otwórz Stream)')
  const input = atemInput(g)
  if (input) { const st = await api.atemState?.().catch(() => null); if (st?.connected && st.program !== input) return fail('ta kamera nie jest na wizji ATEM — autofocus widzi tylko obraz z wizji') }
  const seq = (mafSeq.get(g.key) || 0) + 1; mafSeq.set(g.key, seq)
  const gone = () => mafSeq.get(g.key) !== seq || focusHeld.has(k) || zoomDir.has(k)
  mafState[g.key] = { busy: true, text: 'szukam ostrości…', at: Date.now() }
  const tn = tune(g), cw = focusCal(g)
  const lo = cw ? cw.o : Math.min(tn.afMin, tn.afMax), hi = cw ? cw.o + cw.L : Math.max(tn.afMin, tn.afMax)
  const clamp = (v: number) => Math.max(lo, Math.min(hi, Math.round(v)))
  const cache = new Map<number, number>()
  const score = async (pos: number) => {
    pos = clamp(pos)
    if (cache.has(pos)) return cache.get(pos)!
    setZoom(g, pos, 2000, FOCUS)
    const t0 = Date.now()
    while (Date.now() - t0 < 4000 && g.motors[FOCUS].pos !== pos && !gone()) await sleep(15)
    await sleep(120) // obraz z ATEM spóźnia się o kilka klatek
    let sum = 0, n = 0
    for (let i = 0; i < 2 && !gone(); i++) { const v = await camHooks.sharpness!(); if (v != null) { sum += v; n++ } }
    const v = n ? sum / n : -1
    cache.set(pos, v); return v
  }
  const start = clamp(from ?? m.pos ?? 2048)
  let best = start, bestV = -1
  // Bez obrazu (kamera wyłączona — ATEM daje czarny obraz albo planszę) ostrość się nie zmienia: wtedy nic nie ustawiamy
  // i silnik wraca tam, skąd zaczął. Obraz „martwy”: bardzo mało detali albo różnica między pozycjami < 6%.
  const dead = () => { const v = [...cache.values()].filter(x => x >= 0); return !v.length || Math.max(...v) < 4 || Math.max(...v) < Math.min(...v) * 1.06 }
  const noPicture = () => { setZoom(g, start, 2000, FOCUS); return fail('obraz z kamery się nie zmienia (kamera wyłączona, czarny obraz albo jednolita ściana) — ostrość bez zmian') }
  // 1) okolica: ±600 co 200 (7 punktów, od najbliższego)
  for (const d of [0, -200, 200, -400, 400, -600, 600]) {
    const v = await score(best + d); if (gone()) return fail('przerwano')
    if (v > bestV) { bestV = v; best = clamp(best + d) }
  }
  if (bestV < 0) return fail('brak obrazu z kamery')
  if (Math.max(...[...cache.values()]) < 4) return noPicture()
  // 2) gdy w okolicy wszystko podobnie nieostre (różnica < 8%) — przegląd całego zakresu (7 punktów)
  const near = [...cache.values()].filter(v => v >= 0)
  if (near.length && Math.max(...near) < Math.min(...near) * 1.08) {
    for (let i = 0; i < 7; i++) { const p = lo + (hi - lo) * i / 6, v = await score(p); if (gone()) return fail('przerwano'); if (v > bestV) { bestV = v; best = clamp(p) } }
  }
  // 3) dokładnie: krok 128 → 16
  for (let step = 128; step >= 16; ) {
    if (gone()) return fail('przerwano')
    let moved = false
    for (const p of [best + step, best - step]) {
      if (clamp(p) !== Math.round(p)) continue
      const v = await score(p)
      if (v > bestV * 1.01) { bestV = v; best = clamp(p); moved = true; break }
    }
    if (!moved) step = Math.round(step / 2)
  }
  if (gone()) return fail('przerwano')
  if (dead()) return noPicture()
  setZoom(g, best, 2000, FOCUS)
  mafState[g.key] = { busy: false, text: 'ostrość ustawiona', at: Date.now() }
  diagLog('af', 'autofocus silnikiem: ustawiono ' + best, { ostrosc: [...cache.entries()].map(([p, v]) => [p, Math.round(v * 10) / 10]) })
  afState[g.key] = Date.now(); note(g, 'autofocus silnikiem F: ' + best)
  return true
}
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
  const shot: Shot = { name: 'Ujęcie ' + (list.length + 1), yaw, pitch, color: nextColor(list), ...motorPos(g) }
  putShots(g, [...list, shot])
  const i = list.length
  const seconds = shotTime(g, shot) // przed ruchem — potem odległość jest już inna
  await goTo(g, shot)
  await sleep(seconds * 1000 + 500)
  if (shotsOf(g)[i]?.name === shot.name) refreshThumb(g, i)
  return i
}

// Focus motor (silnik DJI na pierścieniu zoomu/ostrości), pozycja 0–4095. Silnik słucha tylko ciągłego strumienia pozycji
// (sprawdzone na RS 4: pojedyncza ramka jest przyjmowana, ale silnik stoi). Jak w DJI-RONIN-ESP32C6: ramka co 10 ms, ruch od
// pozycji podanej przez silnik, krokami do celu (bez skoku), na końcu jeszcze 300 ms z pozycją końcową. Silnik musi być w trybie F. Pozycję silnik podaje sam (stan 0x2F: 09 00 03 + pozycja), więc suwak pokazuje, gdzie naprawdę jest.
const FOCUS_TICK = 10, FOCUS_HOLD = 300, FOCUS_QUIET = 800
const mk = (g: Gimbal, addr: number) => g.key * 256 + addr // klucz silnika (gimbal + adres)
const focusQuiet = new Map<number, number>() // do kiedy odczyt z silnika nie nadpisuje suwaka (opóźniony stan „cofał” suwak)
export const focusHeld = new Set<number>() // suwaki trzymane myszą (klucz: motorKey)
export const motorKey = mk
const focusRun = new Map<number, { goal: number, pos: number, rate: number, until: number }>()
// jeden zegar na gimbal; w każdym takcie ramka dla każdego jadącego silnika (F i Z mogą jechać razem, np. przy ujęciu)
function focusPump(g: Gimbal) {
  const link = links.get(g.key)
  if (!link?.writer) return
  if (link.zoomTimer) return
  link.focusBusy ??= new Set()
  const tick = () => {
    let any = false
    for (const addr of FOCUS_MOTORS) {
      const k = mk(g, addr), r = focusRun.get(k), m = g.motors[addr]
      if (!r || !m) continue
      if (!link.writer) { focusRun.delete(k); continue }
      const step = r.rate * FOCUS_TICK / 1000
      r.pos = Math.abs(r.goal - r.pos) <= step ? r.goal : r.pos + Math.sign(r.goal - r.pos) * step
      if (r.pos === r.goal && Date.now() > r.until) { focusRun.delete(k); focusQuiet.set(k, Date.now() + FOCUS_QUIET); continue }
      any = true
      if (r.pos !== r.goal) r.until = Date.now() + FOCUS_HOLD
      m.pos = Math.round(r.pos)
      // Bluetooth nie zawsze nadąży co 10 ms — gdy poprzednia ramka do tego silnika jeszcze idzie, ta jest pomijana
      if (link.focusBusy!.has(addr)) continue
      link.focusBusy!.add(addr)
      write(link, build(0x04, CMD.focus, focusData(r.pos), link.seq = (link.seq % 0xfffe) + 1, 0x00, 0x02, addr)).catch(() => {}).finally(() => { link.focusBusy!.delete(addr) })
    }
    if (!any) { clearInterval(link.zoomTimer); link.zoomTimer = null }
  }
  link.zoomTimer = setInterval(tick, FOCUS_TICK); tick()
}
// jazda silnika do pozycji (ujęcia, suwak); rate — jednostki na sekundę (domyślnie cały zakres w ok. 1,5 s); addr — FOCUS albo ZOOM
// Silnik F po kalibracji (obiektyw bez ograniczników): zawsze ta sama szybkość i tylko w oknie kalibracji — wtedy pozycja
// silnika = ta sama ostrość. raw — z pominięciem (sama kalibracja i wyrównanie).
export function setZoom(g: Gimbal, pos: number, rate = 3000, addr = FOCUS, raw = false) {
  const cal = addr === FOCUS && !raw ? focusCal(g) : null
  if (addr === FOCUS && !raw && !cal) return // silnik F działa dopiero po kalibracji (obiektyw bez ograniczników)
  if (cal) { rate = cal.rate; pos = Math.max(cal.o, Math.min(cal.o + cal.L, pos)) }
  const p = Math.max(0, Math.min(4095, Math.round(pos))), k = mk(g, addr)
  const from = focusRun.get(k)?.pos ?? g.motors[addr]?.pos ?? p
  focusRun.set(k, { goal: p, pos: from, rate, until: Date.now() + FOCUS_HOLD })
  focusPump(g)
}
const zoomDir = new Map<number, number>()
// przytrzymanie −/+: silnik jedzie w jedną stronę, póki przycisk wciśnięty; rate — jednostki na sekundę
export function startZoom(g: Gimbal, dir: number, addr = FOCUS, rate = 1200, raw = false) {
  const k = mk(g, addr)
  const cal = addr === FOCUS && !raw ? focusCal(g) : null
  if (addr === FOCUS && !raw && !cal) return
  if (zoomDir.get(k) === dir) return
  zoomDir.set(k, dir)
  const from = focusRun.get(k)?.pos ?? g.motors[addr]?.pos ?? 2048
  const goal = cal ? (dir > 0 ? cal.o + cal.L : cal.o) : dir > 0 ? 4095 : 0
  focusRun.set(k, { goal, pos: from, rate: cal ? cal.rate : rate, until: Date.now() + FOCUS_HOLD })
  focusPump(g)
}
// jedno kliknięcie −/+: skok o tune(g).stepF / stepZ; kolejne kliknięcia w trakcie jazdy dodają się do celu
export function nudgeZoom(g: Gimbal, dir: number, addr = FOCUS) {
  const k = mk(g, addr), t = tune(g)
  const base = focusRun.get(k)?.goal ?? g.motors[addr]?.pos ?? 2048
  setZoom(g, base + dir * (addr === ZOOM ? t.stepZ : t.stepF), 2400, addr)
}
export function stopZoom(g: Gimbal, addr = FOCUS) {
  const k = mk(g, addr)
  zoomDir.delete(k)
  const r = focusRun.get(k)
  if (r) { r.goal = Math.round(r.pos); r.until = Date.now() + FOCUS_HOLD }
}

/* ---------- ujęcia i nazwy (zapamiętane według nazwy Bluetooth gimbala) ---------- */
// szkic w edytorze ujęcia (i = −1 — nowe ujęcie; pose — nowe położenie, jeszcze niezapisane)
export interface ShotDraft { key: number, i: number, name: string, time: number | null, focusMode?: FocusMode, zoomMode?: ZoomMode, color?: string, pose: { yaw: number, pitch: number, zoom: number | null, zoom2?: number | null, fu?: number | null, lens?: number | null } | null }
// pozycje silników do ujęcia: zoom — silnik F (ostrość; nazwa z czasów jednego silnika), zoom2 — silnik Z
export const motorPos = (g: Gimbal) => {
  const f = g.motors[FOCUS]?.seen ? g.motors[FOCUS].pos : null, cal = focusCal(g)
  return { zoom: f, zoom2: g.motors[ZOOM]?.seen ? g.motors[ZOOM].pos : null, fu: cal && f != null ? Math.max(0, Math.min(1, (f - cal.o) / cal.L)) : null, lens: atemInput(g) ? lensFocus(g) : null }
}
export interface Shot { name: string, yaw: number, pitch: number, zoom: number | null, zoom2?: number | null, time?: number | null, thumb?: string, color?: string, focusMode?: FocusMode, zoomMode?: ZoomMode, fu?: number | null, lens?: number | null } // fu — ostrość silnikiem F po kalibracji (0–1 w oknie), lens — ostrość przez ATEM (0–1) // time — własny czas przejścia (s), brak — domyślny; thumb — klatka z kamery (JPEG)
export const label = (g: Gimbal) => settings.gimbalNames?.[g.name] || g.name
export function rename(g: Gimbal, v: string) { settings.gimbalNames = { ...(settings.gimbalNames || {}), [g.name]: v.trim().slice(0, 24) } }
// kolor ujęcia (kropka na mapie i na kafelku); bez czerwieni i zieleni — te znaczą wizję i podgląd. Bez wyboru — kolejny z listy
export const SHOT_COLORS = ['#5aa2ff', '#b794f6', '#f58ac0', '#2dd4bf', '#b5e04a', '#fb9a4b', '#f7d154', '#c3c8d0']
export const shotsOf = (g: Gimbal): Shot[] => (settings.gimbalShots?.[g.name] || []).map((s: Shot, i: number) => s.color ? s : { ...s, color: SHOT_COLORS[i % SHOT_COLORS.length] })
export const nextColor = (list: Shot[]) => SHOT_COLORS.find(c => !list.some(s => s.color === c)) || SHOT_COLORS[list.length % SHOT_COLORS.length]
// kamera stoi w tym ujęciu (ostatnio wybrane bywa już przestawione joystickiem)
export const atShot = (g: Gimbal, s: { yaw: number, pitch: number }) => !!g.pose && Math.abs(g.pose.yaw - s.yaw) < 1 && Math.abs(g.pose.pitch - s.pitch) < 1
const putShots = (g: Gimbal, list: Shot[]) => { settings.gimbalShots = { ...(settings.gimbalShots || {}), [g.name]: list } }
// zapisuje obecne położenie (i zoom, jeśli silnik odpowiada) jako ujęcie; false — gimbal nie podał jeszcze położenia
export function saveShot(g: Gimbal, name = '') {
  if (!g.pose) return false
  const list = shotsOf(g)
  putShots(g, [...list, { name: name.trim().slice(0, 20) || 'Ujęcie ' + (list.length + 1), yaw: g.pose.yaw, pitch: g.pose.pitch, color: nextColor(list), ...motorPos(g) }])
  refreshThumb(g, list.length)
  return true
}
export function updateShot(g: Gimbal, i: number) {
  if (!g.pose) return false
  const list = shotsOf(g).slice(); if (!list[i]) return false
  const mp = motorPos(g)
  list[i] = { ...list[i], yaw: g.pose.yaw, pitch: g.pose.pitch, zoom: mp.zoom ?? list[i].zoom, zoom2: mp.zoom2 ?? list[i].zoom2 ?? null, fu: mp.fu ?? list[i].fu ?? null, lens: mp.lens ?? list[i].lens ?? null }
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


/* ---------- ostrość przez ATEM (obiektyw elektroniczny w kamerze Blackmagic) ---------- */
// Wartość bezwzględna 0–1 (blisko ↔ nieskończoność), jak suwak „Focus” w ATEM Software Control. Kamera nie odsyła
// stanu, więc pamiętamy ostatnio wysłaną (lensNow; zapis do ustawień po chwili spokoju). Wysyłka nie częściej niż co 80 ms.
export const lensNow = reactive<Record<string, number>>({})
export const lensFocus = (g: Gimbal): number | null => lensNow[g.name] ?? settings.gimbalLens?.[g.name] ?? null
let lensT = 0, lensSave = 0, lensQ: { input: number, v: number } | null = null
export function setLensFocus(g: Gimbal, v: number, now = false) {
  const input = atemInput(g)
  if (!input) return
  v = Math.round(Math.max(0, Math.min(1, v)) * 1000) / 1000
  lensNow[g.name] = v
  clearTimeout(lensSave); lensSave = window.setTimeout(() => { settings.gimbalLens = { ...(settings.gimbalLens || {}), [g.name]: v } }, 1500)
  lensQ = { input, v }
  const fire = () => { lensT = 0; const q = lensQ; lensQ = null; if (q) api.atemRun?.('camera', { input: q.input, cat: 0, param: 0, type: 128, values: [q.v] }).then((r: any) => { diagLog('ostrość', 'ostrość ATEM ' + q.v + ' → wejście ' + q.input, r); if (r?.error) g.error = 'Ostrość przez ATEM: ' + r.error }).catch(() => {}) }
  if (now) { clearTimeout(lensT); fire() } else if (!lensT) lensT = window.setTimeout(fire, 80)
}

/* ---------- kalibracja silnika F na obiektywie „bez końca” (focus-by-wire) ---------- */
// Pierścień takiego obiektywu kręci się bez oporu, a ostrość zmienia elektronika obiektywu. Koniec zakresu widać tylko
// w obrazie: silnik dalej kręci, a obraz przestaje się zmieniać. Kalibracja:
//   1) szum obrazu w bezruchu, 2) jazda w dół, aż obraz stanie (obiektyw na bliskim końcu), 3) jazda w górę ze stałą
//   szybkością, aż obraz znów stanie — tyle jednostek silnika (L) zajmuje cały zakres ostrości.
// Okno [o, o + L]: pozycja w nim = ta sama ostrość, póki silnik jeździ z tą samą szybkością (rate) i nie wychodzi z okna.
// Gdy obraz się „rozjedzie” (ktoś pokręcił pierścieniem, kamera się zrestartowała) — wyrównanie: dociśnięcie do końca.
export interface FocusCal { rate: number, L: number, o: number, at: number }
export const focusCal = (g: Gimbal): FocusCal | null => settings.gimbalFocusCal?.[g.name] || null
const putCal = (g: Gimbal, c: FocusCal | null) => { const all = { ...(settings.gimbalFocusCal || {}) }; if (c) all[g.name] = c; else delete all[g.name]; settings.gimbalFocusCal = all }
export function clearFocusCal(g: Gimbal) { putCal(g, null) }
export const calState = reactive<Record<number, { busy: boolean, text: string, pct: number, ok?: boolean }>>({})
const calSeq = new Map<number, number>()
export function stopFocusCal(g: Gimbal) { calSeq.set(g.key, (calSeq.get(g.key) || 0) + 1) }
// jazda surowa (bez okna) do pozycji ze stałą szybkością; czeka, aż silnik dojedzie
async function rawTo(g: Gimbal, pos: number, rate: number, alive: () => boolean) {
  setZoom(g, pos, rate, FOCUS, true)
  const goal = Math.max(0, Math.min(4095, Math.round(pos))), t0 = Date.now(), max = Math.abs(goal - (g.motors[FOCUS].pos ?? goal)) / rate * 1000 + 3000
  while (Date.now() - t0 < max && g.motors[FOCUS].pos !== goal && alive()) await sleep(15)
}
export async function calibrateFocus(g: Gimbal): Promise<boolean> {
  const m = g.motors[FOCUS]
  const set = (text: string, pct: number, busy = true, ok?: boolean) => { calState[g.key] = { busy, text, pct, ok } }
  if (!m?.seen || !m.calibrated) { set('Silnik F nie odpowiada albo nie jest skalibrowany na gimbalu (dwa razy ○ na silniku).', 0, false, false); return false }
  if (!camHooks.change) { set('Brak obrazu z kamery — otwórz Stream.', 0, false, false); return false }
  const input = atemInput(g)
  if (input) { const st = await api.atemState?.().catch(() => null); if (st?.connected && st.program !== input) { set('Ta kamera nie jest na wizji ATEM — kalibracja widzi tylko obraz z wizji.', 0, false, false); return false } }
  const seq = (calSeq.get(g.key) || 0) + 1; calSeq.set(g.key, seq)
  const alive = () => calSeq.get(g.key) === seq
  const quit = () => { set('Przerwano.', 0, false, false); return false }
  const STEP = 100, STILL = 4
  // 1) szum: kilka próbek bez ruchu
  set('Mierzę obraz w bezruchu…', 3)
  await camHooks.change(true); const noise: number[] = []
  for (let i = 0; i < 6 && alive(); i++) { const v = await camHooks.change(); if (v != null) noise.push(v) }
  if (!alive()) return quit()
  if (noise.length < 3) { set('Brak obrazu z kamery.', 0, false, false); return false }
  noise.sort((a, b) => a - b)
  const tol = Math.max(0.35, noise[Math.floor(noise.length * 0.7)] * 2.2)
  // jazda krokami w jedną stronę: zwraca pozycję, od której obraz stoi (STILL kroków bez zmiany), albo null — dojechał do końca silnika
  const walk = async (dir: number, rate: number, pct0: number, pct1: number, label: string) => {
    let still = 0, firstStill: number | null = null, moved = false
    await camHooks.change!(true)
    for (let pos = g.motors[FOCUS].pos ?? 2048; alive(); ) {
      const next = Math.max(0, Math.min(4095, pos + dir * STEP))
      if (next === pos) return { end: null, moved }
      await rawTo(g, next, rate, alive); pos = next
      await sleep(140)
      const d = await camHooks.change!()
      if (d == null) return { end: null, moved, noImage: true }
      if (d <= tol) { if (!still) firstStill = pos; still++ } else { still = 0; firstStill = null; moved = true }
      set(label, Math.round(pct0 + (pct1 - pct0) * (dir > 0 ? pos / 4095 : 1 - pos / 4095)))
      if (still >= STILL && moved) return { end: firstStill!, moved }
      if (still >= STILL * 3 && !moved) return { end: firstStill!, moved } // od początku nic się nie zmienia — już na końcu
    }
    return { end: null, moved }
  }
  let rate = 1200
  for (let attempt = 0; attempt < 4 && alive(); attempt++) {
    // 2) w dół do bliskiego końca obiektywu (jeśli silnik dojdzie do 0 przed końcem obiektywu — od góry jeszcze raz)
    let down = await walk(-1, rate, 5, 40, 'Szukam bliskiego końca ostrości…')
    if (!alive()) return quit()
    if ((down as any).noImage) { set('Obraz z kamery przestał płynąć.', 0, false, false); return false }
    if (down.end == null) {
      await rawTo(g, 4095, rate, alive)
      down = await walk(-1, rate, 5, 40, 'Szukam bliskiego końca ostrości (drugi przejazd)…')
      if (!alive()) return quit()
      if (down.end == null) { rate = Math.min(6000, rate * 2); set('Zakres obiektywu dłuższy niż silnik — szybciej…', 10); continue }
    }
    // obiektyw stoi na bliskim końcu; dociśnięcie do 0 nic nie zmienia (dalej koniec), a daje start od zera
    await rawTo(g, 0, rate, alive)
    // 3) w górę do dalekiego końca — długość zakresu L
    const up = await walk(1, rate, 45, 95, 'Szukam dalekiego końca ostrości…')
    if (!alive()) return quit()
    if (up.end == null) { rate = Math.min(6000, rate * 2); set('Zakres obiektywu dłuższy niż silnik — szybciej…', 10); continue }
    const L = up.end
    if (L > 2600 && rate < 6000) { rate = Math.min(6000, Math.round(rate * L / 1800)); set('Zakres za długi — poprawiam szybkość…', 10); continue }
    if (L < 300) { set('Obraz prawie się nie zmienia — skieruj kamerę na coś z detalami (blisko i daleko) i spróbuj jeszcze raz.', 0, false, false); return false }
    // obiektyw stoi na dalekim końcu, silnik — za nim (pos); okno kończy się tutaj
    const pos = g.motors[FOCUS].pos ?? up.end
    putCal(g, { rate, L, o: Math.max(0, pos - L), at: Date.now() })
    set('Gotowe: zakres ostrości = ' + L + ' jednostek silnika przy ' + rate + ' j./s.', 100, false, true)
    note(g, 'kalibracja ostrości: L=' + L + ', rate=' + rate)
    return true
  }
  if (!alive()) return quit()
  set('Nie znalazłem końców zakresu ostrości. Skieruj kamerę na scenę z detalami i spróbuj jeszcze raz.', 0, false, false)
  return false
}
// Wyrównanie: dociska obiektyw do końca z większym zapasem (silnik idzie za koniec okna), ustawia okno od nowa
// i wraca do tej samej ostrości (część okna) co przed wyrównaniem.
export async function realignFocus(g: Gimbal) {
  const cal = focusCal(g), m = g.motors[FOCUS]
  if (!cal || !m?.seen) return false
  const seq = (calSeq.get(g.key) || 0) + 1; calSeq.set(g.key, seq)
  const alive = () => calSeq.get(g.key) === seq
  const u = Math.max(0, Math.min(1, ((m.pos ?? cal.o) - cal.o) / cal.L))
  calState[g.key] = { busy: true, text: 'Wyrównuję ostrość…', pct: 30 }
  const downRoom = cal.o, upRoom = 4095 - (cal.o + cal.L)
  if (downRoom >= upRoom) { await rawTo(g, 0, cal.rate, alive); putCal(g, { ...cal, o: 0 }) }
  else { await rawTo(g, 4095, cal.rate, alive); putCal(g, { ...cal, o: 4095 - cal.L }) }
  if (!alive()) { calState[g.key] = { busy: false, text: 'Przerwano.', pct: 0, ok: false }; return false }
  const c2 = focusCal(g)!
  await rawTo(g, c2.o + u * c2.L, c2.rate, alive)
  calState[g.key] = { busy: false, text: 'Wyrównane.', pct: 100, ok: true }
  return true
}

// Kalibracja ręczna: użytkownik kręci silnikiem (stała szybkość) i sam mówi, gdzie obraz przestaje się zmieniać — a i b to
// pozycje silnika na obu końcach (w kolejności, w jakiej je wskazał); zapas — ile jednostek odjąć przed każdym końcem.
// Silnik stoi na drugim końcu (b); po zapisie wjeżdża na brzeg okna (o zapas od b) — tą samą szybkością.
export async function saveManualCal(g: Gimbal, a: number, b: number, rate: number, keepA: number, keepB: number) {
  const lo = Math.min(a, b), hi = Math.max(a, b)
  const tLo = a < b ? keepA : keepB, tHi = a < b ? keepB : keepA
  const L = hi - lo - tLo - tHi
  if (L < 100) return 'Zakres po odjęciu zapasu jest za mały (' + L + ' j.). Zmniejsz zapas albo kalibruj szybciej.'
  putCal(g, { rate, L, o: lo + tLo, at: Date.now() })
  const edge = b > a ? hi - tHi : lo + tLo
  await rawTo(g, edge, rate, () => true)
  note(g, 'kalibracja ręczna ostrości: L=' + L + ', rate=' + rate)
  return ''
}
