// Pilot kamer na telefonie: strona kns-nabo.netlify.app/kamery?k=… (kod QR w Streamie → „Gimbale DJI”) steruje gimbalami
// połączonymi z tym komputerem. Idzie kanałem na żywo bazy „kamery-<klucz>” (bez zapisu, bez logowania) — telefon może być
// w innej sieci. Klucz jest stały (ustawienia), żeby zapisany na telefonie pilot działał przy kolejnych nabożeństwach;
// „Nowy kod” unieważnia stary.
//   telefon → komputer: { t: 'hello' } | { t: 'drive', k, x, y } (co ~150 ms, póki palec na joysticku) | { t: 'stop', k }
//                       | { t: 'shot', k, i } | { t: 'center', k } | { t: 'zoom', k, d, m } (−1/1 co ~300 ms, 0 — stop; m: 'f' focus, 'z' zoom)
//                       | { t: 'save', k }
//                       | podgląd: { t: 'want', id } | { t: 'answer', id, sdp } | { t: 'ice', from: id, c } | { t: 'bye', id }
//   komputer → telefon: { t: 'state', prog, cams: [{ k, name, state, asleep, shots: [nazwy], last, pose, air, motors: ['f','z'] }] }
//                       | podgląd: { t: 'offer', to, sdp } | { t: 'ice', to, c } | { t: 'snap', k, img, at } (ostatnia klatka kamery z wizji)
// Podgląd na telefonie: obraz z ATEM po USB (to, co jest na wizji) bezpośrednio przez WebRTC (ok. 640×360, do 0,8 Mb/s);
// kanał bazy służy tylko do zestawienia połączenia. Z jednego kabla USB jest jeden obraz, więc dla kamery, która nie jest
// na wizji, telefon pokazuje jej ostatnią klatkę z czasu, gdy była na wizji (snap).
// Bezpieczeństwo: ruch i zoom z telefonu stają same, gdy przez chwilę nie przyjdzie nowe polecenie (zerwane połączenie).
import { reactive, watch } from 'vue'
import { api, liveChannel, settings, uid } from '@/stores'
import { FOCUS, ZOOM, atemInput, center, drive, gimbals, goShot, label, lastShot, motorsOf, saveShot, settledPose, shotsOf, startZoom, stopMove, stopZoom, type Gimbal } from '.'
import { cameraSnapshot, cameraTrack } from '@/services/studio/camera'
import type { AtemState } from '@/types'

export const REMOTE_PAGE = 'https://kns-nabo.netlify.app/kamery?k='
export const remote = reactive({ url: '', phones: 0, seen: 0 })

let ch: { send: (m: unknown) => void, close: () => void } | null = null
let chKey = ''
const zoomAt = new Map<string, { g: Gimbal, addr: number, at: number }>()

/* ---------- ATEM: co jest na wizji (po USB albo po sieci) ---------- */
const atem = reactive<{ s: AtemState | null }>({ s: null })
const onAir = (g: Gimbal) => !!atem.s?.connected && !!atemInput(g) && atem.s.program === atemInput(g)
const progName = () => { const s = atem.s; if (!s?.connected || s.program == null) return ''; const i = s.inputs.find(x => x.id === s.program); return i?.name || 'wejście ' + s.program }

const newKey = () => (uid() + uid() + uid()).replace(/[^\w]/g, '').slice(0, 24)
export function newRemoteKey() { settings.gimbalRemoteKey = newKey() }

function state() {
  return {
    t: 'state',
    prog: progName(),
    cams: gimbals.map(g => ({ k: g.key, name: label(g), state: g.state, asleep: g.asleep, shots: shotsOf(g).map(s => s.name), last: lastShot[g.key] ?? -1, pose: !!g.pose, air: onAir(g), motors: motorsOf(g).map(m => m.addr === ZOOM ? 'z' : 'f') })),
  }
}
let pending = 0
function push() { if (!ch || pending) return; pending = window.setTimeout(() => { pending = 0; ch?.send(state()) }, 200) }

function onMsg(m: any) {
  if (!m || typeof m !== 'object') return
  remote.seen = Date.now(); remote.phones = 1
  if (m.t === 'hello') { ch?.send(state()); for (const [k, sn] of snaps) ch?.send({ t: 'snap', k, ...sn }); return }
  if (m.t === 'want' || m.t === 'answer' || m.t === 'bye' || (m.t === 'ice' && m.from)) { video(m).catch(() => {}); return }
  const g = gimbals.find(x => x.key === m.k)
  if (!g || g.state !== 'on') { push(); return }
  if (m.t === 'drive') drive(g, +m.x || 0, +m.y || 0, undefined, true)
  else if (m.t === 'stop') stopMove(g)
  else if (m.t === 'shot') { goShot(g, +m.i); push() }
  else if (m.t === 'center') center(g)
  else if (m.t === 'save') { settledPose(g).then(() => { saveShot(g); push() }) }
  else if (m.t === 'zoom') {
    const d = Math.sign(+m.d || 0), addr = m.m === 'z' ? ZOOM : FOCUS, zk = g.key + ':' + addr
    if (!d) { zoomAt.delete(zk); stopZoom(g, addr) } else { zoomAt.set(zk, { g, addr, at: Date.now() }); startZoom(g, d, addr) }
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
    closePeers(); ch?.close(); ch = null; chKey = want; remote.phones = 0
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
    syncTrack()
  }, 2000)
  // stan gimbali i ujęć → telefon
  watch(() => [state(), settings.gimbalNames, settings.gimbalShots], push, { deep: true })
  watch(() => [atem.s?.program, atem.s?.connected], push)
  // zoom z telefonu bez odświeżenia przez 700 ms — stop; telefon cicho przez 30 s — „nie połączony”
  setInterval(() => {
    const now = Date.now()
    for (const [k, z] of zoomAt) if (now - z.at > 700) { zoomAt.delete(k); stopZoom(z.g, z.addr) }
    if (remote.phones && now - remote.seen > 30000) remote.phones = 0
    // kanał mógł nie powstać (baza jeszcze niegotowa) — ponawiamy
    if (!ch && chKey) ch = liveChannel('kamery', chKey, onMsg)
  }, 250)
}

/* ---------- podgląd na telefonie (WebRTC, obraz z ATEM po USB) ---------- */
const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }]
const MAX_PHONES = 6
const peers = new Map<string, { pc: RTCPeerConnection, sender: RTCRtpSender | null }>()
const snaps = new Map<number, { img: string, at: number }>()
const wasAir = new Map<number, boolean>()
export const remoteVideo = reactive({ viewers: 0 })
const count = () => { remoteVideo.viewers = [...peers.values()].filter(p => p.pc.connectionState === 'connected').length }
// mały obraz dla telefonu: ok. 640 px szerokości, do 0,8 Mb/s, do 20 klatek
async function tune(sender: RTCRtpSender, track: MediaStreamTrack) {
  const w = track.getSettings().width || 1920
  const p = sender.getParameters()
  p.encodings = [{ ...(p.encodings?.[0] || {}), maxBitrate: 800_000, maxFramerate: 20, scaleResolutionDownBy: Math.max(1, w / 640) }]
  await sender.setParameters(p).catch(() => {})
}
function drop(id: string) { const p = peers.get(id); if (p) { p.pc.close(); peers.delete(id); count() } }
function closePeers() { for (const id of [...peers.keys()]) drop(id) }
async function video(m: any) {
  const id = String(m.id || m.from || '').slice(0, 40)
  if (!id || !ch) return
  if (m.t === 'bye') { drop(id); return }
  if (m.t === 'answer') { await peers.get(id)?.pc.setRemoteDescription({ type: 'answer', sdp: String(m.sdp) }); return }
  if (m.t === 'ice') { await peers.get(id)?.pc.addIceCandidate(m.c); return }
  // want: nowe połączenie (telefon wszedł albo odświeżył)
  drop(id)
  if (peers.size >= MAX_PHONES) return
  const pc = new RTCPeerConnection({ iceServers: ICE })
  const entry = { pc, sender: null as RTCRtpSender | null }
  peers.set(id, entry)
  const tr = cameraTrack()
  if (tr) { entry.sender = pc.addTrack(tr); await tune(entry.sender, tr) }
  else entry.sender = pc.addTransceiver('video', { direction: 'sendonly' }).sender // obraz dojdzie, gdy kamera ruszy (syncTrack)
  pc.onicecandidate = e => { if (e.candidate) ch?.send({ t: 'ice', to: id, c: e.candidate.toJSON() }) }
  pc.onconnectionstatechange = () => { count(); if (['failed', 'closed'].includes(pc.connectionState) && peers.get(id)?.pc === pc) drop(id) }
  await pc.setLocalDescription(await pc.createOffer())
  ch.send({ t: 'offer', to: id, sdp: pc.localDescription!.sdp })
}
// kamera otwarta od nowa (np. po odłączeniu kabla) — nowy obraz podmieniany w trwających połączeniach
function syncTrack() {
  const tr = cameraTrack()
  for (const p of peers.values()) if (p.sender && p.sender.track !== tr) p.sender.replaceTrack(tr).then(() => tr && tune(p.sender!, tr)).catch(() => {})
}
