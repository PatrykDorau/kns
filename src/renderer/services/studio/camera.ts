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
// Która kamera gra sama: zawsze ATEM/Blackmagic, gdy jest podłączony; potem zapamiętana (byle nie wirtualna OBS —
// bez działającego OBS nie daje obrazu i pokazuje „kamera zajęta przez inny program”); na końcu pierwsza prawdziwa.
export const isBm = (l: string) => /blackmagic|atem/i.test(l), isVirtual = (l: string) => /obs|virtual/i.test(l)
export function pickCamera<T extends { label: string }>(all: T[], saved = ''): T | null {
  const list = all.filter(d => !settings.multiviewDevice || d.label !== settings.multiviewDevice) // przejściówka z multiview to nie kamera transmisji
  return list.find(d => isBm(d.label)) || list.find(d => d.label === saved && !isVirtual(d.label)) || list.find(d => !isVirtual(d.label)) || null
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
  const d = pickCamera((await listCameras()).video, settings.studioCamera)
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
export const cameraVideo = () => (camVideo && camVideo.readyState >= 2 && camVideo.videoWidth ? camVideo : null) // pomiar synchronizacji (avSync.ts)

// obraz i chwila ostatniej klatki (podążanie gimbala samo ocenia, czy klatka jest świeża)
export const cameraFrame = () => { const v = cameraVideo(); return v ? { video: v, at: lastFrame } : null }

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

// Ostrość obrazu (autofocus silnikiem F): środek kadru (40%) zmniejszony do 384×216, suma kwadratów różnic jasności
// sąsiednich pikseli (Tenengrad) na piksel — im ostrzej, tym więcej. Czeka na nową klatkę; null, gdy obraz nie płynie.
let sharpC: HTMLCanvasElement | null = null, sharpX: CanvasRenderingContext2D | null = null
export async function cameraSharpness(): Promise<number | null> {
  const v = camVideo
  if (!v || v.readyState < 2 || !v.videoWidth || performance.now() - lastFrame > FROZEN_MS) return null
  await new Promise<void>(r => { const t = setTimeout(r, 200); v.requestVideoFrameCallback(() => { clearTimeout(t); r() }) })
  const W2 = 384, H2 = 216
  if (!sharpC) { sharpC = document.createElement('canvas'); sharpC.width = W2; sharpC.height = H2; sharpX = sharpC.getContext('2d', { willReadFrequently: true }) }
  const vw = v.videoWidth, vh = v.videoHeight, rw = vw * 0.4, rh = vh * 0.4
  sharpX!.drawImage(v, (vw - rw) / 2, (vh - rh) / 2, rw, rh, 0, 0, W2, H2)
  const d = sharpX!.getImageData(0, 0, W2, H2).data
  const lum = new Float32Array(W2 * H2)
  for (let i = 0, p = 0; i < lum.length; i++, p += 4) lum[i] = d[p] * 0.299 + d[p + 1] * 0.587 + d[p + 2] * 0.114
  let s = 0
  for (let y = 1; y < H2 - 1; y++) for (let x = 1; x < W2 - 1; x++) {
    const i = y * W2 + x, gx = lum[i + 1] - lum[i - 1], gy = lum[i + W2] - lum[i - W2]
    s += gx * gx + gy * gy
  }
  return s / ((W2 - 2) * (H2 - 2))
}

// jasna, jednolita plansza (np. białe tło z ATEM) to nie awaria — alarm tylko przy ciemnym kadrze
export const isBlack = (mean: number, sd: number) => (mean < 12 && sd < 4) || (mean < 40 && sd < 1.5)
// Czy z ATEM płynie prawdziwy obraz kamery: 'none' — obraz nie płynie, 'black' — czarny / jednolity (kamera wyłączona,
// brak sygnału HDMI), 'ok' — jest obraz. Szybko: cały kadr 64×36, średnia i rozrzut jasności.
let sigC: HTMLCanvasElement | null = null, sigX: CanvasRenderingContext2D | null = null
// liczby z ostatniego sprawdzenia obrazu (diagnostyka)
export const signalStats = { mean: 0, sd: 0, w: 0, h: 0, age: 0 }
export function cameraSignal(): 'none' | 'black' | 'ok' {
  const v = camVideo
  if (!v || v.readyState < 2 || !v.videoWidth || performance.now() - lastFrame > FROZEN_MS) return 'none'
  if (!sigC) { sigC = document.createElement('canvas'); sigC.width = 64; sigC.height = 36; sigX = sigC.getContext('2d', { willReadFrequently: true }) }
  sigX!.drawImage(v, 0, 0, 64, 36)
  const d = sigX!.getImageData(0, 0, 64, 36).data
  let s = 0, s2 = 0
  const n = d.length / 4
  for (let p = 0; p < d.length; p += 4) { const l = d[p] * 0.299 + d[p + 1] * 0.587 + d[p + 2] * 0.114; s += l; s2 += l * l }
  const mean = s / n, sd = Math.sqrt(Math.max(0, s2 / n - mean * mean))
  Object.assign(signalStats, { mean: Math.round(mean * 10) / 10, sd: Math.round(sd * 10) / 10, w: v.videoWidth, h: v.videoHeight, age: Math.round(performance.now() - lastFrame) })
  return isBlack(mean, sd) ? 'black' : 'ok'
}

// Zmiana obrazu (kalibracja silnika F): średnia różnica jasności między tą a poprzednią próbką, cały kadr 160×90.
// Obiektyw „bez końca” (focus-by-wire): gdy dojdzie do końca zakresu, dalsze kręcenie nic nie zmienia — różnica spada do szumu.
// reset — zaczyna od nowa (pierwsza próbka zwraca 0). null — obraz nie płynie.
let diffC: HTMLCanvasElement | null = null, diffX: CanvasRenderingContext2D | null = null, diffPrev: Float32Array | null = null
export async function cameraChange(reset = false): Promise<number | null> {
  const v = camVideo
  if (!v || v.readyState < 2 || !v.videoWidth || performance.now() - lastFrame > FROZEN_MS) return null
  await new Promise<void>(r => { const t = setTimeout(r, 200); v.requestVideoFrameCallback(() => { clearTimeout(t); r() }) })
  const W2 = 160, H2 = 90
  if (!diffC) { diffC = document.createElement('canvas'); diffC.width = W2; diffC.height = H2; diffX = diffC.getContext('2d', { willReadFrequently: true }) }
  diffX!.drawImage(v, 0, 0, W2, H2)
  const d = diffX!.getImageData(0, 0, W2, H2).data, cur = new Float32Array(W2 * H2)
  for (let i = 0, p = 0; i < cur.length; i++, p += 4) cur[i] = d[p] * 0.299 + d[p + 1] * 0.587 + d[p + 2] * 0.114
  const prev = reset ? null : diffPrev
  diffPrev = cur
  if (!prev) return 0
  let s = 0
  for (let i = 0; i < cur.length; i++) s += Math.abs(cur[i] - prev[i])
  return s / cur.length
}
