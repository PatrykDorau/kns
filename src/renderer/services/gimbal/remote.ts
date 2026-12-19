// Pilot kamer na telefonie: strona kns-nabo.netlify.app/kamery?k=… (kod QR w Streamie → „Gimbale DJI”) steruje gimbalami
// połączonymi z tym komputerem. Idzie kanałem na żywo bazy „kamery-<klucz>” (bez zapisu, bez logowania) — telefon może być
// w innej sieci. Klucz jest stały (ustawienia), żeby zapisany na telefonie pilot działał przy kolejnych nabożeństwach;
// „Nowy kod” unieważnia stary.
//   telefon → komputer: { t: 'hello' } | { t: 'drive', k, x, y } (co ~150 ms, póki palec na joysticku) | { t: 'stop', k }
//                       | { t: 'shot', k, i } | { t: 'center', k } | { t: 'zoom', k, d } (−1/1 co ~300 ms, 0 — stop) | { t: 'save', k }
//   komputer → telefon: { t: 'state', cams: [{ k, name, state, asleep, shots: [nazwy], last, pose }] }
// Bezpieczeństwo: ruch i zoom z telefonu stają same, gdy przez chwilę nie przyjdzie nowe polecenie (zerwane połączenie).
import { reactive, watch } from 'vue'
import { liveChannel, settings, uid } from '@/stores'
import { center, drive, gimbals, goShot, label, lastShot, saveShot, shotsOf, startZoom, stopMove, stopZoom } from '.'

export const REMOTE_PAGE = 'https://kns-nabo.netlify.app/kamery?k='
export const remote = reactive({ url: '', phones: 0, seen: 0 })

let ch: { send: (m: unknown) => void, close: () => void } | null = null
let chKey = ''
const zoomAt = new Map<number, number>()

const newKey = () => (uid() + uid() + uid()).replace(/[^\w]/g, '').slice(0, 24)
export function newRemoteKey() { settings.gimbalRemoteKey = newKey() }

function state() {
  return {
    t: 'state',
    cams: gimbals.map(g => ({ k: g.key, name: label(g), state: g.state, asleep: g.asleep, shots: shotsOf(g).map(s => s.name), last: lastShot[g.key] ?? -1, pose: !!g.pose })),
  }
}
let pending = 0
function push() { if (!ch || pending) return; pending = window.setTimeout(() => { pending = 0; ch?.send(state()) }, 200) }

function onMsg(m: any) {
  if (!m || typeof m !== 'object') return
  remote.seen = Date.now(); remote.phones = 1
  if (m.t === 'hello') { ch?.send(state()); return }
  const g = gimbals.find(x => x.key === m.k)
  if (!g || g.state !== 'on') { push(); return }
  if (m.t === 'drive') drive(g, +m.x || 0, +m.y || 0, undefined, true)
  else if (m.t === 'stop') stopMove(g)
  else if (m.t === 'shot') { goShot(g, +m.i); push() }
  else if (m.t === 'center') center(g)
  else if (m.t === 'save') { saveShot(g); push() }
  else if (m.t === 'zoom') {
    const d = Math.sign(+m.d || 0)
    if (!d) { zoomAt.delete(g.key); stopZoom(g) } else { zoomAt.set(g.key, Date.now()); startZoom(g, d) }
  }
}

let started = false
export function startRemote() {
  if (started) return
  started = true
  if (!settings.gimbalRemoteKey) settings.gimbalRemoteKey = newKey()
  // kanał otwarty, gdy pilot jest włączony (przełącznik w „Gimbale DJI”); zmiana klucza — nowy kanał
  watch([() => settings.gimbalRemote, () => settings.gimbalRemoteKey], ([on, key]) => {
    remote.url = key ? REMOTE_PAGE + key : ''
    const want = on && key ? key : ''
    if (want === chKey) return
    ch?.close(); ch = null; chKey = want; remote.phones = 0
    if (want) ch = liveChannel('kamery', want, onMsg)
  }, { immediate: true })
  // stan gimbali i ujęć → telefon
  watch(() => [state(), settings.gimbalNames, settings.gimbalShots], push, { deep: true })
  // zoom z telefonu bez odświeżenia przez 700 ms — stop; telefon cicho przez 30 s — „nie połączony”
  setInterval(() => {
    const now = Date.now()
    for (const [k, at] of zoomAt) if (now - at > 700) { zoomAt.delete(k); const g = gimbals.find(x => x.key === k); if (g) stopZoom(g) }
    if (remote.phones && now - remote.seen > 30000) remote.phones = 0
    // kanał mógł nie powstać (baza jeszcze niegotowa) — ponawiamy
    if (!ch && chKey) ch = liveChannel('kamery', chKey, onMsg)
  }, 250)
}
