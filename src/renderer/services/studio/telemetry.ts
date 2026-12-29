// Telemetria transmisji: co sekundę jeden wiersz do pliku stream-telemetria.txt (w danych aplikacji), żeby serie zgubionych
// klatek dało się dopasować do zdarzeń (inny program, czat, zmiana sceny, okno w tle). Bez danych osobowych:
// liczby klatek, kolejka kodera, czas kodowania, zacięcia strony, widok.
// Też źródło prawdziwego tempa w panelu (kl./s z kawałków, które wyszły z kodera — FFmpeg przy kopiowaniu pokazuje stałe 30).
import { api } from '@/stores'
import { frames, studio } from './state'
import { workerStats } from './encoder'
import { sys, watchSys } from './sys'

let unSys: (() => void) | null = null, timer = 0, lt = { n: 0, max: 0 }, obs: PerformanceObserver | null = null
let last = { sent: 0, dup: 0, skipped: 0, at: 0 }

function view() {
  if (!document.querySelector('.desk')) return 'poza Streamem'
  return document.querySelector('.desk .prep') ? 'Przygotowanie' : 'Studio'
}

async function sample() {
  const now = performance.now(), dt = (now - last.at) / 1000 || 1
  const sent = frames.sent - last.sent
  if (frames.due < 0) studio.outFps = Math.round(sent / dt * 10) / 10 // koder natywny — tempo z procesu głównego
  const w = await workerStats().catch(() => null)
  const row = {
    t: new Date().toISOString(),
    fps: studio.outFps, // klatki, które wyszły z kodera (albo poszły do FFmpeg) w tej sekundzie
    dup: frames.dup - last.dup, // powtórzone (takt się spóźnił)
    skip: studio.skipped - last.skipped, // powtórzone, bo koder był zatkany
    owed: frames.owed,
    q: w?.q, qMax: w?.qMax, lat: w ? Math.round(w.lat) : undefined, latMax: w ? Math.round(w.latMax) : undefined, repl: w?.replaced, gwait: w?.wait, paints: w?.paints, held: w?.held,
    lt: lt.n, ltMax: Math.round(lt.max), // zacięcia strony (> 50 ms)
    paint: studio.paintMs,
    vis: document.visibilityState, focus: document.hasFocus(),
    view: view(), scene: studio.program.scene,
    cpu: sys.cpu, appCpu: sys.appCpu, gpu: sys.gpu, gpuEnc: sys.gpuEnc, ram: sys.ram, // zużycie komputera (%) — co 2 s
    other: sys.top?.filter(p => p.v >= 3).map(p => p.n + ' ' + p.v).join(', ') || undefined, // inne programy zajmujące procesor
    prep: studio.prepOpen || undefined,
    db: Math.round(studio.audioDb), silent: studio.silentFor || undefined, micLost: studio.micLost || undefined, cam: studio.cameraLabel ? undefined : 'brak', err: studio.error || undefined, // dźwięk, kamera, błąd na pulpicie
  }
  last = { sent: frames.sent, dup: frames.dup, skipped: studio.skipped, at: now }
  lt = { n: 0, max: 0 }
  api.telemetry?.(JSON.stringify(row))
}

export function startTelemetry() {
  stopTelemetry()
  last = { sent: frames.sent, dup: frames.dup, skipped: studio.skipped, at: performance.now() }
  try { obs = new PerformanceObserver(l => { for (const e of l.getEntries()) { lt.n++; lt.max = Math.max(lt.max, e.duration) } }); obs.observe({ type: 'longtask' }) } catch { obs = null }
  api.telemetry?.(JSON.stringify({ t: new Date().toISOString(), start: studio.encoder, fps: studio.fps }))
  unSys = watchSys()
  timer = window.setInterval(() => { sample() }, 1000)
}
export function stopTelemetry() {
  if (timer) { clearInterval(timer); timer = 0 }
  unSys?.(); unSys = null
  obs?.disconnect(); obs = null
  studio.outFps = 0
}
