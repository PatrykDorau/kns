// Pilot kamer na telefonie: strona kns-nabo.netlify.app/kamery?k=… (kod QR: przycisk „Telefon” przy gimbalu) steruje gimbalami
// połączonymi z tym komputerem i pokazuje, co jest na wizji. Zestawienie połączenia idzie kanałem na żywo bazy „kamery-<klucz>”
// (bez zapisu, bez logowania); potem obraz i ruch idą prosto między telefonem a komputerem (WebRTC), a kanał bazy zostaje jako
// zapas, gdy sieć na to nie pozwala. Klucz jest stały (ustawienia), żeby zapisany na telefonie pilot działał przy kolejnych
// nabożeństwach; „Nowy kod” unieważnia stary.
//   telefon → komputer: { t: 'hello', id } | { t: 'drive', k, x, y } (co 60–150 ms, póki palec na joysticku) | { t: 'stop', k }
//                       | { t: 'shot', k, i } | { t: 'center', k } | { t: 'af', k } | { t: 'save', k, name }
//                       | { t: 'zoom', k, d, m } (−1/1 co ~300 ms, 0 — stop; m: 'f' ostrość, 'z' zoom)
//                       | { t: 'thumbs', id, k, i: [numery] } | { t: 'still', id, v } | podgląd: videoHost.ts (v: 'program' | 'camera' | 'mine:<k>' | 'multi' | 'off')
//     id, n — telefon i rosnący numer polecenia: ruch, zoom i stop, które przyszły po nowszym, są pomijane
//   komputer → telefon: { t: 'state', prog, scene, mv, cams: [{ k, mine, name, state, asleep, shots: [nazwy], looks: [{ c, th }], last, at, pose, air, motors: ['f','z'], focus, why: { f, z }, af, batt }] }
//                       | { t: 'thumb', k, i, th, img } | { t: 'still', to, img } | { t: 'snap', k, img, at } (ostatnia klatka kamery z wizji)
// 'program' — to, co widzą widzowie (scena, napisy, plansze); 'camera' — sam obraz z ATEM po USB, do kadrowania.
// 'mine:<k>' — kamera k bez względu na wizję, 'multi' — wszystkie; tylko z przejściówką HDMI–USB (studio/multiview.ts).
// Z jednego kabla USB jest jeden obraz, więc bez przejściówki dla kamery, która nie jest na wizji ATEM, telefon pokazuje jej ostatnią klatkę (snap).
// Bezpieczeństwo: ruch i zoom z telefonu stają same, gdy przez chwilę nie przyjdzie nowe polecenie (zerwane połączenie).
import { reactive, watch } from 'vue'
import { api, liveChannel, settings, uid } from '@/stores'
import { FOCUS, ZOOM, afBlock, afMethod, atShot, atemInput, autofocusAny, center, drive, focusCal, gimbals, goShot, halt, takeOver, label, lastShot, lensFocus, mafState, motorsOf, saveShot, setLensFocus, settledPose, shotsOf, startZoom, stopMotorAF, stopMove, stopZoom, type Gimbal } from '.'
import { cameraSnapshot, cameraTrack } from '@/services/studio/camera'
import { phoneProgram, programShot, programTrack, sceneKey, sceneName, studio } from '@/services/studio'
import { multiviewShot, multiviewTrack, mv, needMultiview, tileOf, tileShot, tileTrack } from '@/services/studio/multiview'
import { videoHost } from '@/services/videoHost'
import type { AtemState } from '@/types'

export const REMOTE_PAGE = 'https://kns-nabo.netlify.app/kamery?k='
export const remote = reactive({ url: '', phones: 0 })

let ch: { send: (m: unknown) => void, close: () => void } | null = null
let chKey = ''
const zoomAt = new Map<string, { g: Gimbal, addr: number, at: number }>()
const seen = new Map<string, number>() // telefon → kiedy ostatnio się odezwał
const lastN = new Map<string, number>() // telefon → numer ostatniego polecenia ruchu
const owner = new Map<number, { id: string, at: number }>() // kto teraz rusza kamerą — dwa telefony naraz szarpałyby gimbalem

/* ---------- ATEM: co jest na wizji (po USB albo po sieci) ---------- */
const atem = reactive<{ s: AtemState | null }>({ s: null })
const onAir = (g: Gimbal) => !!atem.s?.connected && !!atemInput(g) && atem.s.program === atemInput(g)
const progName = () => { const s = atem.s; if (!s?.connected || s.program == null) return ''; const i = s.inputs.find(x => x.id === s.program); return i?.name || 'wejście ' + s.program }

const newKey = () => (uid() + uid() + uid()).replace(/[^\w]/g, '').slice(0, 24)
export function newRemoteKey() { settings.gimbalRemoteKey = newKey() }

// wersja miniatury: telefon prosi o obrazek tylko wtedy, gdy ma inny
const version = (t?: string) => (t ? t.length + '.' + t.slice(-12, -4) : '')
// silniki F i Z: '' — działa; inaczej powód, który telefon pokazuje pod nazwą (przyciski nie mogą milczeć)
const motorWhy = (g: Gimbal, addr: number) => { const m = g.motors[addr]; return !m?.seen ? 'brak silnika' : !m.calibrated ? 'skalibruj silnik' : addr === FOCUS && !focusCal(g) ? 'ustaw w Streamie' : '' }
const hasF = (g: Gimbal) => !motorWhy(g, FOCUS)
const focusWhy = (g: Gimbal) => (atemInput(g) ? '' : motorWhy(g, FOCUS)) // bez silnika F — ostrość obiektywu przez ATEM
function state() {
  return {
    t: 'state',
    prog: progName(), scene: sceneName(sceneKey(studio.program)), mv: !!settings.multiviewDevice,
    cams: gimbals.map(g => ({
      k: g.key, name: label(g), state: g.state, asleep: g.asleep, last: lastShot[g.key] ?? -1, pose: !!g.pose, air: onAir(g), mine: !!tileOf(g.name),
      shots: shotsOf(g).map(s => s.name), looks: shotsOf(g).map(s => ({ c: s.color, th: version(s.thumb) })), at: shotsOf(g).findIndex((s, i) => lastShot[g.key] === i && atShot(g, s)),
      motors: motorsOf(g).map(m => m.addr === ZOOM ? 'z' : 'f'), focus: !focusWhy(g), why: { f: focusWhy(g), z: motorWhy(g, ZOOM) },
      af: !afMethod(g) ? '' : mafState[g.key]?.busy ? 'busy' : afBlock(g) ? 'off' : 'on', batt: g.battery && !g.battery.charging ? g.battery.pct : null,
    })),
  }
}
let pending = 0
function push() { if (!ch || pending) return; pending = window.setTimeout(() => { pending = 0; ch?.send(state()) }, 200) }
const reply = (id: string, m: any) => { if (!host.data(id, m)) ch?.send(m) }

function onMsg(m: any) {
  if (!m || typeof m !== 'object') return
  const id = String(m.id || m.from || 'telefon').slice(0, 40)
  if (m.t === 'bye') seen.delete(id); else seen.set(id, Date.now())
  remote.phones = seen.size
  if (m.t === 'hello') { ch?.send(state()); for (const [k, sn] of snaps) reply(id, { t: 'snap', k, ...sn }); return }
  if (['want', 'src', 'answer', 'bye'].includes(m.t) || (m.t === 'ice' && m.from)) { host.onMsg(m).catch(() => {}); return }
  if (m.t === 'still') { const img = still(String(m.v || '')); if (img) reply(id, { t: 'still', to: id, img }); return }
  const g = gimbals.find(x => x.key === m.k)
  if (!g) { push(); return }
  if (m.t === 'thumbs') { const l = shotsOf(g); for (const i of (Array.isArray(m.i) ? m.i : []).slice(0, 40)) { const t = l[+i]?.thumb; if (t) reply(id, { t: 'thumb', k: g.key, i: +i, th: version(t), img: t }) } return }
  if (['drive', 'stop', 'zoom'].includes(m.t) && m.n) { if (+m.n <= (lastN.get(id) || 0)) return; lastN.set(id, +m.n) }
  if (g.state !== 'on') { push(); return }
  if (m.t === 'drive') {
    const o = owner.get(g.key), now = Date.now()
    if (o && o.id !== id && now - o.at < 800) return
    owner.set(g.key, { id, at: now })
    drive(g, +m.x || 0, +m.y || 0, undefined, true)
  } else if (m.t === 'stop') { if ((owner.get(g.key)?.id ?? id) === id) { owner.delete(g.key); takeOver(g, 'zatrzymano z telefonu') ? halt(g) : stopMove(g) } }
  else if (m.t === 'shot') { goShot(g, +m.i); push() }
  else if (m.t === 'center') center(g)
  else if (m.t === 'af') { if (mafState[g.key]?.busy) stopMotorAF(g); else autofocusAny(g); push() }
  else if (m.t === 'save') { settledPose(g).then(() => { saveShot(g, String(m.name || '')); push() }) }
  else if (m.t === 'zoom') {
    const d = Math.sign(+m.d || 0), addr = m.m === 'z' ? ZOOM : FOCUS, zk = g.key + ':' + addr
    if (addr === FOCUS && !hasF(g)) { if (d && atemInput(g)) setLensFocus(g, (lensFocus(g) ?? 0.5) + d * 0.01); return } // bez silnika F — ostrość obiektywu przez ATEM
    if (!d) { zoomAt.delete(zk); stopZoom(g, addr) } else { zoomAt.set(zk, { g, addr, at: Date.now() }); startZoom(g, d, addr) }
  }
}

// widoki z multiview: kamera k („mine:<k>”) albo całość
const mineOf = (v: string) => (v.startsWith('mine:') ? gimbals.find(g => g.key === +v.slice(5)) : undefined)
const wantsMv = (v: string) => v === 'multi' || v.startsWith('mine:')
let stillTimer = 0
function still(v: string) {
  if (!wantsMv(v)) return v === 'camera' ? cameraSnapshot(480) : programShot(480)
  needMultiview('zdjęcia', true); clearTimeout(stillTimer); stillTimer = window.setTimeout(() => needMultiview('zdjęcia', false), 10000)
  const g = mineOf(v)
  return v === 'multi' ? multiviewShot() : g ? tileShot(g.name, () => onAir(g)) : null
}

let started = false
export function startRemote() {
  if (started) return
  started = true
  if (!settings.gimbalRemoteKey) settings.gimbalRemoteKey = newKey()
  // kanał otwarty, gdy pilot jest włączony (przełącznik w oknie „Telefon”); zmiana klucza — nowy kanał
  watch([() => settings.gimbalRemote, () => settings.gimbalRemoteKey], ([on, key]) => {
    remote.url = key ? REMOTE_PAGE + key : ''
    const want = on && key ? key : ''
    if (want === chKey) return
    host.close(); ch?.close(); ch = null; chKey = want; seen.clear(); lastN.clear(); owner.clear(); remote.phones = 0
    if (want) ch = liveChannel('kamery', want, onMsg)
  }, { immediate: true })
  // co jest na wizji ATEM
  api.onAtemState?.((s: AtemState) => { atem.s = s })
  api.atemState?.().then((s: AtemState) => { if (s) atem.s = s }).catch(() => {})
  // klatki kamer na wizji (co 2 s); kamera schodzi z wizji — telefon dostaje jej ostatnią klatkę
  setInterval(() => {
    if (!ch) return
    for (const g of gimbals) {
      const air = onAir(g), was = wasAir.get(g.key)
      if (air) { const img = cameraSnapshot(320); if (img) snaps.set(g.key, { img, at: Date.now() }) }
      if (was && !air && snaps.has(g.key)) ch.send({ t: 'snap', k: g.key, ...snaps.get(g.key) })
      wasAir.set(g.key, air)
    }
    host.sync()
  }, 2000)
  // przejściówka ruszyła albo wskazano inne okienko — od razu nowy obraz
  watch([() => mv.stream, () => settings.multiviewTiles], () => host.sync())
  // stan gimbali, ujęć i wizji → telefon (tylko gdy naprawdę się zmienił)
  watch(() => JSON.stringify(state()), push)
  // zoom z telefonu bez odświeżenia przez 700 ms — stop; telefon cicho przez 25 s — „nie połączony”
  setInterval(() => {
    const now = Date.now()
    for (const [k, z] of zoomAt) if (now - z.at > 700) { zoomAt.delete(k); stopZoom(z.g, z.addr) }
    for (const [id, at] of seen) if (now - at > 25000) { seen.delete(id); lastN.delete(id); host.idle(id) }
    if (remote.phones !== seen.size) remote.phones = seen.size
    // kanał mógł nie powstać (baza jeszcze niegotowa) — ponawiamy
    if (!ch && chKey) ch = liveChannel('kamery', chKey, onMsg)
  }, 250)
}

/* ---------- podgląd na telefonie (WebRTC) ---------- */
const snaps = new Map<number, { img: string, at: number }>()
const wasAir = new Map<number, boolean>()
export const remoteVideo = reactive({ viewers: 0 })
const host = videoHost(m => ch?.send(m), n => { remoteVideo.viewers = n }, {
  track: v => { const g = mineOf(v); return v === 'off' ? null : v === 'program' ? programTrack() : v === 'multi' ? multiviewTrack() : g ? tileTrack(g.name, () => onAir(g)) : wantsMv(v) ? null : cameraTrack() },
  onData: onMsg,
  onUse: views => { phoneProgram(views.includes('program')); needMultiview('telefon', views.some(wantsMv)) }, // pulpit rysuje wizję także zminimalizowany — tylko gdy ktoś ją ogląda
})
