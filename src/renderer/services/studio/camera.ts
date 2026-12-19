// Kamera (ATEM po USB): wybór urządzenia, rysowanie obrazu i pilnowanie, żeby obraz naprawdę płynął.
// ATEM otwieramy od razu przy starcie aplikacji i trzymamy, póki działa (startCameraHold) — Windows daje kamerę temu,
// kto otworzył ją pierwszy, więc inny program (np. Discord) jej nie przejmie.
// Gdy kamerę trzyma inny program (także schowany w zasobniku), gdy po jego zamknięciu urządzenie
// przez chwilę nie daje klatek, gdy obraz stanie albo kabel zostanie odpięty — kamera otwiera się ponownie sama
// (co kilka sekund), a na obrazie widać, na co czeka.
import { settings } from '@/stores'
import { H, W, studio } from './state'
import { fit, g, text } from './paint'

let camVideo: HTMLVideoElement = null, camStream: MediaStream = null
let wanted = '' // urządzenie, które ma grać (deviceId)
let seq = 0 // kolejne otwarcia — starsze, spóźnione nie nadpisują nowszego
let lastFrame = 0 // kiedy przyszła ostatnia klatka (performance.now)
let opening = false, retryAt = 0, tries = 0
let note = '' // co widać na obrazie, gdy nie ma klatek
const FROZEN_MS = 4000 // tyle bez nowej klatki = obraz stanął

export function drawCamera(x = 0, y = 0, w = W, h = H) {
  if (camVideo && camVideo.readyState >= 2 && camVideo.videoWidth) fit(camVideo, camVideo.videoWidth, camVideo.videoHeight, x, y, w, h, 'cover')
  else {
    g.fillStyle = '#000'; g.fillRect(x, y, w, h)
    const msg = !studio.camera ? 'Wybierz kamerę (ATEM)' : note || 'Czekam na obraz z kamery…'
    text(msg, x + w / 2, y + h / 2, { size: Math.max(24, h / 20), color: '#8f98a8', align: 'center' })
  }
}
export async function listCameras() {
  const all = await navigator.mediaDevices.enumerateDevices()
  return { video: all.filter(d => d.kind === 'videoinput'), audio: all.filter(d => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications') }
}
function release() {
  studio.cameraLabel = ''
  camStream?.getTracks().forEach(tr => tr.stop())
  camStream = null
  if (camVideo) camVideo.srcObject = null
}
async function open() {
  const mine = ++seq, id = wanted
  opening = true
  release()
  try {
    // co druga ponowna próba bez wymagań co do formatu — urządzenie mogło zostać w formacie ustawionym przez inny program
    const plain = tries % 2 === 1
    const stream = await navigator.mediaDevices.getUserMedia({ video: plain ? { deviceId: { exact: id } } : { deviceId: { exact: id }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: studio.fps } }, audio: false })
    if (mine !== seq || id !== wanted) { stream.getTracks().forEach(tr => tr.stop()); return } // w międzyczasie wybrano inną kamerę
    camStream = stream
    if (!camVideo) {
      camVideo = document.createElement('video'); camVideo.muted = true; camVideo.playsInline = true
      const tick = () => { lastFrame = performance.now(); camVideo.requestVideoFrameCallback(tick) }
      camVideo.requestVideoFrameCallback(tick)
    }
    const [track] = stream.getVideoTracks()
    studio.cameraLabel = track?.label || ''
    // odpięty kabel, urządzenie zabrane przez inny program — od razu kolejna próba
    track?.addEventListener('ended', () => { if (camStream === stream) later(1000, 'Kamera się rozłączyła — łączę ponownie…') })
    camVideo.srcObject = stream
    lastFrame = performance.now()
    await camVideo.play().catch(() => {})
    studio.error = ''; note = 'Czekam na obraz z kamery…'
  } catch (e) {
    if (mine !== seq) return
    // Zajęta (NotReadable) to co innego niż „nie odpowiada” (Abort: Timeout starting video source): urządzenie zawiesiło się
    // po innym programie albo nie daje obrazu. Wtedy nie pomoże zamykanie programów, tylko ponowne podłączenie — i rzadsze próby.
    const busy = /NotReadable|TrackStart/.test(e?.name), stuck = e?.name === 'AbortError'
    // po kilku próbach (ok. 20 s): zaciął się sam mikser — pomaga tylko jego wyłączenie; restart komputera nie pomaga
    const power = (stuck || busy) && tries >= 3
    note = power ? 'Brak obrazu z ATEM — wyłącz i włącz mikser' : stuck ? 'Kamera nie odpowiada — ponawiam…' : busy ? 'Kamera zajęta przez inny program — ponawiam…' : 'Nie mogę otworzyć kamery — ponawiam…'
    studio.error = power ? 'ATEM nie wysyła obrazu po USB. Zamknij programy, które mogą używać kamery (np. Discord), a potem wyłącz i włącz mikser — obraz wróci sam, aplikacji nie trzeba zamykać. Restart komputera tu nie pomaga.'
      : stuck ? 'Kamera nie odpowiada. Aplikacja sama ponawia próbę.'
      : busy ? 'Kamera zajęta przez inny program (np. Discord — sprawdź też zasobnik przy zegarze). Aplikacja sama ponawia próbę.' : 'Nie mogę otworzyć kamery: ' + (e?.message || e) + ' — ponawiam.'
    later(stuck ? 10000 : busy ? 3000 : 5000)
  } finally { if (mine === seq) opening = false }
}
function later(ms: number, msg?: string) { if (msg) note = msg; retryAt = performance.now() + ms }

export async function setCamera(deviceId) {
  // ta sama kamera, obraz płynie (np. ponowne wejście w Stream w trakcie transmisji) — bez rozłączania
  if (deviceId && deviceId === wanted && (opening || (camStream?.getVideoTracks()[0]?.readyState === 'live' && performance.now() - lastFrame < FROZEN_MS))) return
  studio.camera = deviceId || ''
  wanted = deviceId || ''
  tries = 0; retryAt = 0; note = ''
  if (!wanted) { seq++; release(); return }
  await open()
}
// podłączono urządzenie (np. kabel USB z ATEM po zawieszeniu) — od razu próba, bez czekania na kolejne ponowienie
navigator.mediaDevices?.addEventListener('devicechange', () => { if (wanted && !opening) retryAt = performance.now() + 800 })
// ATEM (albo zapamiętana kamera) — otwarty od startu aplikacji i po podłączeniu, nie dopiero po wejściu w Stream.
// Tryb prosty: obraz bierze FFmpeg, więc kamery nie trzymamy.
async function holdCamera() {
  if (wanted || settings.streamEngine === 'simple') return
  const d = (await listCameras()).video.find(x => x.label === settings.studioCamera || /blackmagic|atem/i.test(x.label))
  if (d && !wanted && settings.streamEngine !== 'simple') setCamera(d.deviceId)
}
let holding = false
export function startCameraHold() {
  if (holding) return
  holding = true
  holdCamera().catch(() => {})
  navigator.mediaDevices?.addEventListener('devicechange', () => { holdCamera().catch(() => {}) })
}
// ręcznie: „Połącz kamerę” / „Odśwież kamery” — zamyka i otwiera od nowa (najpierw bez wymagań co do formatu: urządzenie
// mogło zostać w formacie ustawionym przez inny program); bez wybranej — bierze zapamiętaną albo ATEM
// wynik: 'none' — nie widać ATEM ani zapamiętanej kamery (nie ma czego łączyć), 'retry' — łączy od nowa
export async function reconnectCamera(): Promise<'none' | 'retry'> {
  if (!wanted) { await holdCamera().catch(() => {}); return wanted ? 'retry' : 'none' }
  seq++; release(); tries = 1; retryAt = 0; note = 'Łączę z kamerą…'; studio.error = ''
  await new Promise(r => setTimeout(r, 400)) // Windows potrzebuje chwili na zwolnienie urządzenia
  open()
  return 'retry'
}
export const cameraNote = () => note

// Strażnik: co sekundę sprawdza, czy obraz płynie; jeśli nie — otwiera kamerę ponownie (coraz rzadziej, najwyżej co 10 s).
setInterval(() => {
  if (!wanted || opening) return
  const now = performance.now()
  if (retryAt && now >= retryAt) { retryAt = 0; tries++; open(); return }
  if (retryAt) return
  const live = camStream?.getVideoTracks()[0]?.readyState === 'live'
  if (!live || now - lastFrame > FROZEN_MS) {
    later(Math.min(10000, 1500 * (tries + 1)), tries ? 'Nadal brak obrazu z kamery — ponawiam (sprawdź kabel USB)…' : 'Brak obrazu z kamery — łączę ponownie…')
  } else if (tries) { tries = 0; studio.error = '' }
}, 1000)
// obraz z kamery bez niczego (nagrywanie samej kamery — record.ts); null, gdy kamera nie gra
export const cameraTrack = (): MediaStreamTrack | null => { const t = camStream?.getVideoTracks()[0]; return t && t.readyState === 'live' ? t : null }

// Mała klatka z obrazu ATEM (USB) jako JPEG — podgląd ujęcia gimbala; null, gdy obraz nie płynie.
export function cameraSnapshot(w = 240) {
  if (!camVideo || camVideo.readyState < 2 || !camVideo.videoWidth || performance.now() - lastFrame > FROZEN_MS) return null
  const c = document.createElement('canvas')
  c.width = w; c.height = Math.round(w * camVideo.videoHeight / camVideo.videoWidth)
  c.getContext('2d')!.drawImage(camVideo, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.7)
}
