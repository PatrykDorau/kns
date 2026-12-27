// Kodowanie obrazu: WebCodecs, sprzętowo na karcie graficznej (H.264 High, stała przepływność,
// klatka kluczowa co 2 s) → FFmpeg w procesie głównym tylko wysyła na YouTube.
// Rozdzielczość wysyłki z „Jakości” (1080p albo 720p): płótno studia zawsze 1920×1080, przy 720p klatka jest
// najpierw zmniejszana (na karcie graficznej) — słabsza karta koduje ponad 2× mniej pikseli.
import { api, settings } from '@/stores'
import { H, W, frames, studio } from './state'
import { resumeAudio } from './audio'
import { YuvReader } from './yuv'
import { frameBuffer, onWorker, sendVideo, toWorker, videoPipe } from './videoPipe'
import { oweFrames, setNativeOn } from './loop'
import { startLink, stopLink } from './wizjaLink'
import { startTelemetry, stopTelemetry } from './telemetry'

let encoder: VideoEncoder = null, needKey = true
// Koder do wyboru w „Jakości”: „gpu” — przeglądarka (WebCodecs) na karcie graficznej; pozostałe — FFmpeg (jak w OBS):
// aplikacja oddaje gotowe klatki, FFmpeg koduje NVENC / QuickSync / AMF albo procesorem (x264).
export const ENCODERS = [
  ['native', 'Natywny, jak OBS (zalecane)', 'Wizję rysuje osobne, ukryte okno, a koduje ją koder karty (NVIDIA NVENC, Intel QuickSync, AMD) prosto z tekstury, poza przeglądarką — jak OBS. Interfejs i filmy nie spowalniają kodowania.'],
  ['gpu', 'Karta graficzna (przez przeglądarkę)', 'Zapasowy: koduje koder karty przez przeglądarkę, w tym samym procesie co interfejs i filmy — przy 60 kl./s bywa dławiony.'],
  ['nvenc', 'FFmpeg — NVIDIA NVENC', 'Trochę lepsza jakość przy tej samej przepływności, ale każda klatka jest kopiowana z karty do FFmpeg i z powrotem — więcej okazji do zgubienia klatki.'],
  ['qsv', 'FFmpeg — Intel QuickSync', 'Karta zintegrowana Intel przez FFmpeg.'],
  ['amf', 'FFmpeg — AMD AMF', 'Karta AMD przez FFmpeg.'],
  ['x264', 'FFmpeg — procesor (x264)', 'Bez karty graficznej: najwięcej pracy procesora — na starszym komputerze raczej 720p.'],
] as const
let raw = false, rawBusy = 0
// koder w Workerze (tryb „Karta graficzna”): klatki oddane do Workera, zwrócone jako „do nadrobienia”, ostatni raport
let viaWorker = false, posted = 0, wOwed = 0
let statsWait: ((s: any) => void) | null = null
// Ile klatek może czekać w koderze w Workerze: więcej nie pomaga (transmisja na żywo), a długa kolejka to opóźnienie
// i pomijanie seriami. Nad progiem czeka tylko najnowsza.
const WORKER_MAXQ = 3
// Ile klatek może być naraz „w drodze” przez koder (oddane, a jeszcze bez gotowego kawałka). Koder NVIDIA przez Windows
// (Media Foundation) oddaje klatkę dopiero po ~0,3 s, choć koduje 30 na sekundę bez wysiłku — to opóźnienie, nie tempo.
// Limit liczony w klatkach (dawniej 5) przycinał wtedy tempo do 5 / 0,3 s ≈ 17 kl./s przy bezczynnej karcie, a „dług”
// nadrabiany powtórzeniami tylko go pogłębiał. Teraz: sekunda klatek — zatrzymuje tylko koder, który naprawdę stanął.
export const inFlightCap = (fps: number) => WORKER_MAXQ + Math.max(15, fps)
let outW = W, outH = H, small: HTMLCanvasElement = null, sctx: CanvasRenderingContext2D = null

export const outSize = (q = settings.streamQuality) => (q === '720' ? [1280, 720] : [W, H])
const config = (hw: HardwareAcceleration, w = W, h = H, fps = studio.fps, bitrate = studio.bitrate): VideoEncoderConfig => ({ codec: 'avc1.640028', width: w, height: h, bitrate, framerate: fps, hardwareAcceleration: hw, latencyMode: 'realtime', bitrateMode: 'constant', avc: { format: 'annexb' } })
// Ile klatek może czekać w koderze, zanim następną pominiemy. Koder sprzętowy (zwłaszcza Intel/AMD przez Windows)
// trzyma kilka klatek „w drodze” nawet wtedy, gdy nadąża — przy progu 4 gubiliśmy klatki, choć karta dawała radę.
// Pół sekundy zapasu: pomijamy dopiero, gdy kolejka naprawdę rośnie.
const maxQueue = (fps: number) => Math.max(8, Math.round(fps / 2))
// Czy karta graficzna zakoduje H.264 1080p (WebCodecs) — od tego zależy studio; bez tego zostaje tryb prosty.
export async function checkHardware() {
  if (typeof VideoEncoder === 'undefined') return (studio.hardware = false)
  try { studio.hardware = !!(await VideoEncoder.isConfigSupported(config('prefer-hardware'))).supported } catch { studio.hardware = false }
  return studio.hardware
}
// klatka do kodera w rozdzielczości wysyłki
function source(canvas: HTMLCanvasElement) {
  if (outW === W) return canvas
  if (!small) { small = document.createElement('canvas'); sctx = small.getContext('2d', { alpha: false }) }
  if (small.width !== outW) { small.width = outW; small.height = outH; sctx.imageSmoothingQuality = 'high' }
  sctx.drawImage(canvas, 0, 0, outW, outH)
  return small
}
// Format surowej klatki z płótna (BGRX / RGBX …) i rozmiar — FFmpeg musi je znać przed pierwszą klatką.
// Najpierw I420 przeliczane na karcie (3,1 MB na klatkę 1080p zamiast 8,3 MB); bez WebGL2 — surowe RGBX jak dawniej.
let yuv: YuvReader | null = null
function yuvFor(w: number, h: number) {
  if (yuv && yuv.w === w && yuv.h === h) return yuv
  yuv?.dispose(); yuv = YuvReader.create(w, h)
  return yuv
}
export function rawInfo(canvas: HTMLCanvasElement, quality = settings.streamQuality) {
  ;[outW, outH] = outSize(quality)
  if (yuvFor(outW, outH)) return { w: outW, h: outH, format: 'I420' }
  const vf = new VideoFrame(source(canvas), { timestamp: 0 })
  const format = vf.format
  vf.close()
  return { w: outW, h: outH, format }
}
// Klatka do FFmpeg: kopia z karty w tle (bez czekania pętli rysowania); gdy poprzednie jeszcze się kopiują — pominięta.
// `send` dostaje bufor na własność (z puli videoPipe) — oddaje go dalej bez kopii
function sendRaw(canvas: HTMLCanvasElement, t: number, busy: { n: number }, onLost: () => void, send: (b: Uint8Array) => void): boolean {
  const y = yuv && yuv.w === outW && yuv.h === outH ? yuv : null
  if (y) {
    y.drain(send, () => frameBuffer(y.bytes)) // gotowe klatki z poprzednich wywołań
    if (!y.push(source(canvas))) { onLost(); return false }
    return true
  }
  if (busy.n >= 2) { onLost(); return false }
  const vf = new VideoFrame(source(canvas), { timestamp: Math.round(t * 1000) })
  const opt = { rect: { x: 0, y: 0, width: outW, height: outH }, layout: [{ offset: 0, stride: outW * 4 }] }
  // bufor z puli (bez nowej tablicy 8 MB co klatkę — to dławiło odśmiecanie pamięci i pętlę rysowania)
  const size = outW * outH * 4
  const buf = frameBuffer(size)
  busy.n++
  vf.copyTo(buf, opt).then(() => send(buf), () => onLost()).finally(() => { vf.close(); busy.n-- })
  return true
}
// Gotowe klatki z karty (I420) do FFmpeg także między taktami — nie czekają do następnej klatki.
function drainSoon(send: (b: Uint8Array) => void) {
  const y = yuv
  if (!y || !y.pending()) return
  setTimeout(() => { if (y === yuv) y.drain(send, () => frameBuffer(y.bytes)) }, 8)
}
const onAir = (on: boolean) => document.documentElement.classList.toggle('kns-onair', on) // bez ciągłych animacji interfejsu (style.css)
const resetCounters = () => { onAir(true); needKey = true; studio.skipped = 0; studio.late = 0; frames.sent = 0; frames.dup = 0; frames.owed = 0; frames.gap = 0; frames.due = native ? 0 : -1; frames.liveAt = performance.now(); startTelemetry() }
const rawBusyBox = { n: 0 }
export async function startEncoding(mode = 'gpu') {
  await resumeAudio()
  encoder?.close?.(); encoder = null
  ;[outW, outH] = outSize()
  if (mode === 'native') return startNative()
  raw = mode !== 'gpu'; rawBusyBox.n = 0
  if (raw) {
    await videoPipe()
    studio.encoder = (ENCODERS.find(e => e[0] === mode)?.[1] || 'FFmpeg') + ' · ' + outH + 'p'
    resetCounters()
    studio.live = true
    return
  }
  if (await videoPipe()) {
    viaWorker = true; posted = 0; wOwed = 0
    onWorker(d => {
      if (d.chunk) frames.sent++
      else if (d.owe) { wOwed += d.owe; oweFrames(d.owe) }
      else if (d.stats) { if (d.stats.lat) studio.encLat = Math.round(d.stats.lat); statsWait?.(d.stats); statsWait = null }
      else if (d.error) studio.error = 'Kodowanie obrazu: ' + d.error
    })
    toWorker({ cmd: 'start', config: config('prefer-hardware', outW, outH), fps: studio.fps, maxQ: WORKER_MAXQ, delay: (window as any).__knsEncDelay || 0 })
    studio.encoder = 'karta graficzna · ' + outH + 'p'
    resetCounters()
    studio.live = true
    return
  }
  encoder = new VideoEncoder({
    output: chunk => { const b = new Uint8Array(chunk.byteLength); chunk.copyTo(b); api.studioVideo(b); frames.sent++ },
    error: e => { studio.error = 'Kodowanie obrazu: ' + (e?.message || e) },
  })
  encoder.configure(config('prefer-hardware', outW, outH))
  studio.encoder = 'karta graficzna · ' + outH + 'p'
  resetCounters()
  studio.live = true
}
export function stopEncoding() {
  studio.live = false; raw = false; onAir(false)
  if (native) { native = false; frames.due = -1; setNativeOn(false); stopLink(); offStats?.(); offStats = null; offErr?.(); offErr = null; api.wizjaStop?.() }
  stopTelemetry()
  if (viaWorker) { toWorker({ cmd: 'stop' }); viaWorker = false }
  try { encoder?.close() } catch { /* już zamknięty */ }
  encoder = null
}
// FFmpeg wystartował od nowa (np. po zerwaniu łącza) — następna klatka kluczowa, żeby YouTube od razu miał obraz.
// Koder „Natywny”: okno wizji + moduł natywny w procesie głównym (src/main/wizja.ts); tu tylko stan dla okna i liczniki.
let native = false, offStats: (() => void) | null = null, offErr: (() => void) | null = null, nativeStats: any = null
async function startNative() {
  if (!(await api.wizjaAvailable?.())) return startEncoding('gpu') // brak modułu (wersja deweloperska bez build:native) — koder karty przez przeglądarkę
  native = true; setNativeOn(true); nativeStats = null
  offStats = api.onWizjaStats?.(st => {
    nativeStats = st
    frames.sent += st.chunks || 0; frames.dup += (st.dup || 0) + (st.held || 0); frames.gap += st.gap || 0
    if (st.lat) studio.encLat = Math.round(st.lat)
    if (st.due != null) frames.due = st.due
    if (st.ms > 0) studio.outFps = Math.round((st.chunks || 0) / (st.ms / 1000) * 10) / 10
  }) || null
  offErr = api.onWizjaError?.(m => { studio.error = m }) || null
  startLink()
  const err = await api.wizjaStart?.({ fps: studio.fps, kbps: Math.round(studio.bitrate / 1000), quality: settings.streamQuality })
  if (err) { studio.error = err; stopEncoding(); return }
  studio.encoder = 'natywny · ' + outH + 'p'
  resetCounters()
  studio.live = true
}
// inna przepływność w trakcie (koder karty przez przeglądarkę); natywny zmienia proces główny
export function setBitrate(kbps: number) { studio.bitrate = kbps * 1000; if (viaWorker) toWorker({ cmd: 'config', config: config('prefer-hardware', outW, outH) }) }
export function requestKeyFrame() { needKey = true; if (viaWorker) toWorker({ cmd: 'key' }) }
// Raport Workera z ostatniej sekundy (telemetria): kawałki, najdłuższa kolejka, czas kodowania, podmienione klatki.
export function workerStats(): Promise<any> {
  if (native) { const st = nativeStats; nativeStats = null; return Promise.resolve(st ? { q: st.q, qMax: st.q, lat: st.lat, latMax: st.latMax, replaced: st.replaced, wait: st.wait, paints: st.paints, held: st.held } : null) }
  if (!viaWorker) return Promise.resolve(null)
  return new Promise(r => { statsWait = r; toWorker({ cmd: 'stats' }); setTimeout(() => { if (statsWait === r) { statsWait = null; r(null) } }, 500) })
}
// Klatka nr idx płótna do kodera; false — koder zajęty (termin do nadrobienia, klatka pójdzie w następnym takcie).
// Znacznik czasu z numeru klatki (nie z zegara) — równe odstępy w strumieniu.
const rawSend = (b: Uint8Array) => { sendVideo(b, true); frames.sent++ }
// pominięcie liczy pętla (powtórzenie przy nadrabianiu), tu nic — ta sama zaległa klatka bywa pomijana kilka razy
const onSkip = () => {}
export function encodeFrame(canvas: HTMLCanvasElement, idx: number): boolean {
  const ts = Math.round(idx * 1e6 / studio.fps)
  if (raw) { if (!studio.live) return false; const ok = sendRaw(canvas, ts / 1000, rawBusyBox, onSkip, rawSend); drainSoon(rawSend); return ok }
  if (viaWorker) {
    if (!studio.live) return false
    // koder zatkany (w kolejce + czekająca + w drodze): nie dokładamy klatek, termin nadrobimy później
    // (na starcie koder się rozgrzewa — pierwsza klatka bywa po ~0,3 s — wtedy zapas jak dawniej)
    if (posted - frames.sent - wOwed >= inFlightCap(studio.fps)) return false
    const vf = new VideoFrame(source(canvas), { timestamp: ts })
    toWorker({ cmd: 'frame', frame: vf }, [vf as any])
    posted++
    return true
  }
  return encodeOne(canvas, ts, idx)
}
// Worker: jeden obraz na takt, pokrywa do k terminów (powtórzenia robi Worker z tego samego obrazu, bez kopii płótna).
// Zwraca, ile terminów przyjął (0 — koder zatkany, nadrobimy w następnym takcie). Inne tryby — po jednej klatce na termin.
export function encodeSlots(canvas: HTMLCanvasElement, idx: number, k: number): number {
  if (!viaWorker) { let e = 0; while (e < k && e < 3 && encodeFrame(canvas, idx + e)) e++; return e }
  if (!studio.live) return 0
  const room = inFlightCap(studio.fps) - (posted - frames.sent - wOwed)
  const take = Math.min(k, room)
  if (take <= 0) return 0
  const vf = new VideoFrame(source(canvas), { timestamp: Math.round(idx * 1e6 / studio.fps) })
  toWorker({ cmd: 'frame', frame: vf, slots: take }, [vf as any])
  posted += take
  return take
}
function encodeOne(canvas: HTMLCanvasElement, ts: number, idx: number): boolean {
  if (!encoder || encoder.state !== 'configured') return false
  if (encoder.encodeQueueSize > maxQueue(studio.fps)) { onSkip(); return false } // karta nie nadąża — nadrobimy powtórzeniem
  const vf = new VideoFrame(source(canvas), { timestamp: ts })
  const key = needKey || idx % (studio.fps * 2) === 0
  needKey = false
  encoder.encode(vf, { keyFrame: key })
  vf.close()
  return true
}
// Ile klatek jest jeszcze „w drodze” (w koderze albo w kopiowaniu z karty) — do liczenia strat.
export function inFlight() { return native ? (nativeStats?.q || 0) : raw ? (yuv?.pending() || 0) + rawBusyBox.n : viaWorker ? Math.max(0, posted - frames.sent - wOwed) : (encoder?.encodeQueueSize || 0) }

// Test karty graficznej przed transmisją: przez kilka sekund koduje prawdziwy obraz studia (bez wysyłania)
// w danej rozdzielczości i tempie, tak samo jak w trakcie transmisji. Wynik: procent klatek, które trzeba by pominąć.
export const bench = { running: false, stop: false, hold: false }
// Start transmisji przerywa test kodera i czeka, aż test po sobie posprząta. Dawniej test (~10 s)
// kończył się już w trakcie transmisji i wyłączał jej koder: obraz u widzów stawał, a pulpit pokazywał 30 kl./s.
// hold — do końca startu żaden test nie ruszy (releaseBench).
export async function stopBench() {
  bench.hold = true; bench.stop = true
  const until = performance.now() + 8000
  while (bench.running && performance.now() < until) await new Promise(r => setTimeout(r, 50))
  bench.stop = false
}
export function releaseBench() { bench.hold = false }
// Nazwa karty graficznej (do wyniku testu) — z WebGL, bez uprawnień.
export function gpuName() {
  try {
    const gl = document.createElement('canvas').getContext('webgl')
    const ext = gl?.getExtension('WEBGL_debug_renderer_info')
    const n = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : ''
    return n.replace(/^ANGLE \((.*)\)$/, '$1').replace(/,? ?Direct3D.*$/i, '').replace(/^(NVIDIA|AMD|Intel(?:\(R\))?|Google)[^,]*, /, '').replace(/ \(0x[0-9A-F]+\)/gi, '').trim()
  } catch { return '' }
}
// Takt testu taki sam jak w transmisji (stałe terminy, do 3 klatek naraz po spóźnieniu). Wynik: terminy, klatki oddane
// do kodera, w tym powtórzone (spóźniony takt) — strata = terminy bez własnej klatki.
function paced(fps: number, ms: number, step: (idx: number) => boolean, stop: () => boolean = () => false) {
  return new Promise<{ due: number, made: number, dup: number, owed: number }>(done => {
    const per = 1000 / fps, t0 = performance.now()
    let n = 0, made = 0, dup = 0, skip = 0, carry = 0
    const tick = () => {
      const now = performance.now()
      if (now - t0 > ms || stop()) { done({ due: Math.floor(Math.min(now - t0, ms) / per), made, dup, owed: skip }); return }
      const due = Math.floor((now - t0) / per) + 1, back = Math.min(carry, due - n)
      let e = 0
      while (e < 3 && n < due) { if (!step(n)) break; n++; made++; e++ }
      const extra = Math.max(0, e - 1), bs = Math.min(extra, back)
      skip += bs; dup += extra - bs; carry = due - n
      setTimeout(tick, Math.max(0, t0 + due * per - performance.now()))
    }
    tick()
  })
}
export async function benchEncoder(canvas: HTMLCanvasElement, quality: string, fps: number, ms = 4000, mode = 'gpu'): Promise<{ lost: number, error?: string, lat?: number, stopped?: boolean }> {
  if (bench.hold) return { lost: 0, stopped: true }
  const r = await runBench(canvas, quality, fps, ms, mode)
  return bench.stop ? { lost: 0, stopped: true } : r
}
async function runBench(canvas: HTMLCanvasElement, quality: string, fps: number, ms: number, mode: string): Promise<{ lost: number, error?: string, lat?: number }> {
  if (mode === 'native') return benchNative(quality, fps, ms)
  if (mode !== 'gpu') return benchFfmpeg(canvas, quality, fps, ms + 1000, mode)
  if (typeof VideoEncoder === 'undefined') return { lost: 100, error: 'Brak kodowania na karcie graficznej.' }
  const [w, h] = outSize(quality)
  let err = ''
  let out = 0, posted = 0, latSum = 0
  const at = new Map<number, number>(), delay = (window as any).__knsEncDelay || 0
  const got = (ts: number) => { out++; const t = at.get(ts); if (t != null) { latSum += performance.now() - t; at.delete(ts) } }
  const enc = new VideoEncoder({ output: c => { const ts = c.timestamp; if (delay) setTimeout(() => got(ts), delay); else got(ts) }, error: e => { err = String(e?.message || e) } })
  bench.running = true
  try {
    enc.configure(config('prefer-hardware', w, h, fps, quality === '720' ? 3500000 : 6800000))
    let c = null, cx = null
    if (w !== W) { c = document.createElement('canvas'); c.width = w; c.height = h; cx = c.getContext('2d', { alpha: false }) }
    let skipped = 0
    const r = await paced(fps, ms, idx => {
      if (enc.encodeQueueSize > maxQueue(fps) || posted - out >= inFlightCap(fps)) { skipped++; return false }
      if (cx) cx.drawImage(canvas, 0, 0, w, h)
      const vf = new VideoFrame(c || canvas, { timestamp: Math.round(idx * 1e6 / fps) })
      at.set(vf.timestamp, performance.now()); posted++
      enc.encode(vf, { keyFrame: idx % (fps * 2) === 0 }); vf.close()
      return true
    }, () => !!err || bench.stop)
    await enc.flush().catch(() => {})
    const lost = r.dup + r.owed + Math.max(0, r.due - r.made) // powtórzone (takt / koder) + terminy bez klatki
    return { lost: err ? 100 : Math.round((Math.min(lost, r.due) / Math.max(1, r.due)) * 1000) / 10, error: err || undefined, lat: out ? Math.round(latSum / out) : 0 }
  } catch (e) { return { lost: 100, error: String(e?.message || e) } }
  finally { bench.running = false; try { enc.close() } catch { /* zamknięty */ } }
}

// Test kodera FFmpeg: prawdziwe klatki studia do FFmpeg, który koduje wybranym koderem „do nikąd” (bez wysyłania).
// Zgubione = pominięte przy kopiowaniu z karty + pominięte przed FFmpeg (gdy koder nie nadąża, kolejka rośnie
// i po pół sekundzie zaległości klatki są pomijane — tak samo jak w transmisji). Tempo z FFmpeg nie jest miarą:
// x264 na starcie zbiera klatki do analizy i przez pierwsze sekundy pokazuje „wolniej”, choć nadąża.
async function benchFfmpeg(canvas: HTMLCanvasElement, quality: string, fps: number, ms: number, mode: string): Promise<{ lost: number, error?: string }> {
  if (studio.live) return { lost: 0, error: 'Trwa transmisja.' }
  bench.running = true
  const keep = [outW, outH]
  try {
    const info = rawInfo(canvas, quality)
    await videoPipe()
    const r = await api.streamBenchStudio?.({ fps, kbps: quality === '720' ? 3500 : 6800, encoder: mode, raw: info })
    if (!r || r.error) return { lost: 100, error: r?.error || 'Brak FFmpeg.' }
    const busy = { n: 0 }
    let skipped = 0
    await new Promise(r => setTimeout(r, 600)) // FFmpeg startuje
    const send = (b: Uint8Array) => sendVideo(b, true)
    const p = await paced(fps, ms, idx => { const ok = sendRaw(canvas, idx * 1000 / fps, busy, () => { skipped++ }, send); drainSoon(send); return ok }, () => bench.stop)
    const lost = p.dup + p.owed + Math.max(0, p.due - p.made) // powtórzone (takt / kopiowanie) + terminy bez klatki
    await new Promise(r => setTimeout(r, 500))
    const st: any = (await api.streamState?.()) || {}
    await api.streamStop?.()
    if (st.error) return { lost: 100, error: st.error }
    if (!st.running && !st.time) return { lost: 100, error: 'FFmpeg nie zakodował ani jednej klatki.' }
    const pct = Math.min(100, ((lost + (st.skipped || 0)) / Math.max(1, p.due)) * 100)
    return { lost: Math.round(pct * 10) / 10 }
  } catch (e) { await api.streamStop?.().catch(() => {}); return { lost: 100, error: String(e?.message || e) } }
  finally { bench.running = false; [outW, outH] = keep }
}

// Test kodera natywnego: okno wizji + moduł natywny jak w transmisji, bez wysyłania. Strata = terminy bez nowego obrazu
// z okna (powtórzone, dopełnione) + obrazy podmienione w kolejce kodera, w kilku pełnych sekundach po rozgrzaniu.
async function benchNative(quality: string, fps: number, ms: number): Promise<{ lost: number, error?: string, lat?: number }> {
  if (studio.live) return { lost: 0, error: 'Trwa transmisja.' }
  if (!(await api.wizjaAvailable?.())) return { lost: 100, error: 'Koder natywny niedostępny w tej wersji aplikacji.' }
  bench.running = true
  const rows: any[] = []
  let err = ''
  const off = api.onWizjaStats?.(st => { rows.push(st) }), offE = api.onWizjaError?.(m => { err = m })
  startLink()
  try {
    const e = await api.wizjaStart?.({ fps, kbps: quality === '720' ? 3500 : 6800, quality, dry: true })
    if (e) return { lost: 100, error: e }
    const need = 2 + Math.max(3, Math.round(ms / 1000)) // 2 s rozgrzewki (wczytanie okna, start kodera)
    const until = performance.now() + need * 1000 + 6000
    while (rows.length < need && !err && !bench.stop && performance.now() < until) await new Promise(r => setTimeout(r, 200))
    const use = rows.slice(2)
    if (err) return { lost: 100, error: err }
    if (!use.length) return { lost: 100, error: 'Okno wizji nie dało obrazu.' }
    const due = use.length * fps
    const bad = use.reduce((a, r) => a + (r.dup || 0) + (r.held || 0) + (r.replaced || 0) + (r.gap || 0), 0)
    const lat = use.filter(r => r.lat).reduce((a, r, _, l) => a + r.lat / l.length, 0)
    return { lost: Math.round(Math.min(100, (bad / due) * 100) * 10) / 10, lat: Math.round(lat) }
  } finally {
    off?.(); offE?.(); stopLink(); api.wizjaStop?.(); bench.running = false
  }
}
