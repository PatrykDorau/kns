// Multiview z ATEM: wyjście HDMI miksera → przejściówka HDMI–USB → komputer. Widać na nim wszystkie kamery naraz, więc telefon
// operatora może pokazywać jego kamerę bez względu na to, co jest na wizji (po USB ATEM wysyła tylko jeden obraz).
// Przejściówka jest otwarta tylko wtedy, gdy ktoś multiview ogląda (telefon albo okno ustawień) — laptop nie pracuje na próżno.
// Które okienko to która kamera — wskazuje się raz (MultiviewSetup.vue); zapis w ułamkach obrazu, według nazwy gimbala.
import { markRaw, reactive } from 'vue'
import { settings } from '@/stores'
import { cameraVideo, isBm, isVirtual, listCameras, setCamera } from './camera'
import { studio } from './state'

export interface Tile { x: number, y: number, s: number } // lewy górny róg i bok okienka: 0–1; s = 0,25 (małe) albo 0,5 (duże)
export const mv = reactive<{ stream: MediaStream | null, error: string }>({ stream: null, error: '' })
const FROZEN_MS = 4000

const users = new Set<string>()
let video: HTMLVideoElement | null = null, seq = 0, opening = false, lastFrame = 0, retryAt = 0, closeTimer = 0

// urządzenia, które mogą być przejściówką — bez ATEM po USB i wirtualnych kamer
export const multiviewDevices = async () => (await listCameras()).video.filter(d => d.label && !isBm(d.label) && !isVirtual(d.label))

function release() {
  mv.stream?.getTracks().forEach(t => t.stop())
  mv.stream = null; lastFrame = 0
  if (video) video.srcObject = null
}
async function open() {
  const mine = ++seq
  opening = true; retryAt = 0
  release()
  try {
    const dev = (await multiviewDevices()).find(d => d.label === settings.multiviewDevice)
    if (!dev) throw new Error('Nie widzę przejściówki. Sprawdź, czy jest wpięta do USB.')
    const stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: dev.deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } }, audio: false })
    if (mine !== seq || !users.size) { stream.getTracks().forEach(t => t.stop()); return }
    if (!video) {
      const v = video = document.createElement('video'); v.muted = true; v.playsInline = true
      const tick = () => { lastFrame = performance.now(); v.requestVideoFrameCallback(tick) }
      v.requestVideoFrameCallback(tick)
    }
    video.srcObject = stream
    lastFrame = performance.now()
    mv.stream = markRaw(stream); mv.error = ''
    video.play().catch(() => {})
  } catch (e) {
    if (mine !== seq) return
    mv.error = e?.name === 'NotReadableError' ? 'Przejściówkę trzyma inny program (np. OBS). Zamknij go, obraz wróci sam.' : e?.name ? 'Przejściówka nie odpowiada. Wyjmij ją i włóż ponownie.' : ''
    if (!mv.error || e?.name === 'Error') mv.error = e?.message || 'Przejściówka nie odpowiada.'
    retryAt = performance.now() + 3000
  } finally { if (mine === seq) opening = false }
}
// kto ogląda; ostatni wychodzi — po 3 s zamykamy (przełączenie widoku na telefonie nie otwiera jej od nowa)
export function needMultiview(who: string, on: boolean) {
  if (on) users.add(who); else users.delete(who)
  clearTimeout(closeTimer)
  if (users.size) { if (settings.multiviewDevice && !mv.stream && !opening && !retryAt) open() }
  else closeTimer = window.setTimeout(() => { if (!users.size) { seq++; opening = false; retryAt = 0; release(); mv.error = '' } }, 3000)
}
// wybór przejściówki; zwraca powód odmowy
export async function chooseMultiview(label: string): Promise<string> {
  if (label && studio.cameraLabel === label) {
    if (studio.live) return 'To urządzenie jest teraz kamerą transmisji. Zmień je po zakończeniu.'
    setCamera('')
  }
  if (label && settings.studioCamera === label) settings.studioCamera = ''
  settings.multiviewDevice = label
  seq++; opening = false; retryAt = 0; release(); mv.error = ''
  if (label && users.size) await open()
  return ''
}
setInterval(() => {
  const now = performance.now()
  if (users.size && settings.multiviewDevice && !opening) {
    if (retryAt) { if (now >= retryAt) open() }
    else if (!mv.stream || mv.stream.getVideoTracks()[0]?.readyState !== 'live' || now - lastFrame > FROZEN_MS) open()
  }
  for (const [k, t] of tiles) if (now - t.used > 5000) { t.track.stop(); tiles.delete(k) }
}, 1000)

const live = () => (video && mv.stream && video.readyState >= 2 && video.videoWidth && performance.now() - lastFrame < FROZEN_MS ? video : null)
export const multiviewTrack = (): MediaStreamTrack | null => { const t = mv.stream?.getVideoTracks()[0]; return t?.readyState === 'live' ? t : null }
export const multiviewFrame = () => { const v = live(); return v ? { video: v, at: lastFrame } : null } // podążanie gimbala
export const tileOf = (name: string): Tile | null => (settings.multiviewDevice && settings.multiviewTiles?.[name]) || null

/* ---------- jedna kamera ---------- */
// Kamera na wizji: ten sam obraz jest w pełnej jakości z ATEM po USB, więc bierzemy go stamtąd; poza wizją — okienko z multiview.
const tiles = new Map<string, { track: MediaStreamTrack, used: number, draw: () => void }>()
function paint(c: HTMLCanvasElement, name: string, onAir: () => boolean) {
  const cam = onAir() ? cameraVideo() : null, v = cam || live(), t = cam ? { x: 0, y: 0, s: 1 } : tileOf(name)
  if (!v || !t) return false
  c.getContext('2d')!.drawImage(v, t.x * v.videoWidth, t.y * v.videoHeight, t.s * v.videoWidth, t.s * v.videoHeight, 0, 0, c.width, c.height)
  return true
}
const canvas = (w: number) => { const c = document.createElement('canvas'); c.width = w; c.height = Math.round(w * 9 / 16); return c }
export function tileTrack(name: string, onAir: () => boolean): MediaStreamTrack | null {
  if (!tileOf(name)) return null
  let t = tiles.get(name)
  if (!t) {
    const c = canvas(640), draw = () => { paint(c, name, onAir) }
    draw(); c.getContext('2d') // strumień z płótna wymaga istniejącego kontekstu
    t = { track: c.captureStream(15).getVideoTracks()[0], used: 0, draw }
    tiles.set(name, t)
  }
  t.used = performance.now()
  return t.track
}
setInterval(() => { for (const t of tiles.values()) t.draw() }, 66)
const jpeg = (c: HTMLCanvasElement) => c.toDataURL('image/jpeg', 0.6)
export function tileShot(name: string, onAir: () => boolean) { const c = canvas(480); return paint(c, name, onAir) ? jpeg(c) : null }
export function multiviewShot(w = 640) { const v = live(); if (!v) return null; const c = canvas(w); c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height); return jpeg(c) }
