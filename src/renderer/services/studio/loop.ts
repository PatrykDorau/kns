// Pętla rysowania: co klatkę wizja (pełna rozdzielczość — to idzie na YouTube) z przenikaniem po „Na wizję”,
// co drugą — podgląd w połowie rozdzielczości (słabszy komputer); klatka wizji idzie do kodera.
// Działa niezależnie od otwartego widoku (moduł), żeby wyjście z ekranu Stream nie przerwało transmisji.
import type { Look } from '@/types'
import { H, W, frames, studio } from './state'
import { paintOn, preload, takeFresh } from './paint'
import { countdownLeft, slideCandidates } from './cards'
import { syncVideos } from './media'
import { differs, fade, sceneLook } from './look'
import { SCENE_DRAW, musicTag } from './scenes'
import { bench, encodeSlots } from './encoder'
import { ecoOn } from './sys'
import { api } from '@/stores'

let canvas: HTMLCanvasElement = null, main: CanvasRenderingContext2D = null, timer = 0, running = false
let pvCanvas: HTMLCanvasElement = null, pv: CanvasRenderingContext2D = null, frameNo2 = 0
const PV = 0.5
// Okno „Na wizji” na pulpicie: mała kopia wizji, 15 razy na sekundę. Płótno 1080p (to idzie na YouTube) nie jest na stronie —
// przeglądarka nie musi co klatkę skalować i przerysowywać go w oknie aplikacji.
let monCanvas: HTMLCanvasElement = null, mon: CanvasRenderingContext2D = null, monNo = 0
const MON = 0.4
// telefon ogląda wizję (pilot kamer): ta sama mała kopia idzie do niego, także gdy pulpit jest zminimalizowany
let phoneOn = false, phoneTrack: MediaStreamTrack | null = null
export function phoneProgram(on: boolean) {
  if (on === phoneOn) return
  phoneOn = on
  if (!on) { phoneTrack?.stop(); phoneTrack = null }
}
export function programTrack(): MediaStreamTrack | null {
  const c = programMonitor()
  if (!phoneTrack || phoneTrack.readyState !== 'live') phoneTrack = c.captureStream(15).getVideoTracks()[0] || null
  return phoneTrack
}
// jedna klatka wizji (telefon bez połączenia bezpośredniego)
export function programShot(w = 480): string | null {
  programMonitor()
  const c = document.createElement('canvas'); c.width = w; c.height = Math.round(w * H / W)
  c.getContext('2d')!.drawImage(canvas, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.6)
}
let scratch: HTMLCanvasElement = null
// Koder natywny: okno „wizja” rysuje wizję w takt swojego odświeżania (rAF = klatka okna, każdą koduje proces główny);
// pulpit wtedy nie koduje, a wizję rysuje tylko dla małego ekranu „Na wizji” (15 kl./s) — karta pracuje dla okna wizji.
let wizjaMode = false, nativeOn = false, thin = 0
export const setWizjaMode = (v: boolean) => { wizjaMode = v }
export const setNativeOn = (v: boolean) => { nativeOn = v }
// Pulpit „na luzie”: gdy jego płótno 1080p nie idzie do kodera (koder natywny — wizję rysuje okno „wizja”; albo bez transmisji),
// pętla chodzi 20 razy na sekundę zamiast 50–60: podgląd, okno „Na wizji” i wizja pulpitu po 20 kl./s. Dawniej takt był
// pełny (60/s) i co klatkę synchronizował filmy, liczył odliczanie itd. — procesor laptopa pracował dla obrazu, którego nikt nie nadaje.
const slowHz = () => (ecoOn() ? 10 : 20)
const slow = () => !wizjaMode && !bench.running && (!studio.live || nativeOn)
const cancel = () => { if (wizjaMode) cancelAnimationFrame(timer); else clearTimeout(timer) }
// Rozgrzewanie (okno wizji): pierwsze narysowanie sceny kosztuje — karta wgrywa jej grafiki, czcionki w nowych rozmiarach
// i efekty — i okno raz zwalniało na 30–40 ms (2–5 powtórzonych klatek przy każdej pierwszej zmianie sceny). Okno rysuje więc
// zawczasu każdą scenę i każdy nowy podgląd na osobnym płótnie (po jednym na klatkę), a grafiki ogłoszeń — gdy się zdekodują.
// Po „Na wizję” wszystko jest już w karcie. Kopia wyglądu (nie ten sam obiekt) — animacje wejścia nie startują.
let warmCv: HTMLCanvasElement = null, warmCtx: CanvasRenderingContext2D = null, warmQ: Look[] = [], warmKeys = new Set<string>()
export function warmLook(L: Look) {
  if (!wizjaMode || !L) return
  const k = JSON.stringify(L)
  if (warmKeys.has(k)) return
  if (warmKeys.size > 300) warmKeys.clear()
  warmKeys.add(k); warmQ.push(JSON.parse(k))
  if (warmQ.length > 40) warmQ.shift()
}
// wszystkie sceny na bazie podglądu; fresh — ustawienia/biblioteka się zmieniły (wygląd scen mógł się zmienić)
export function warmAll(base: Look, fresh = false) {
  if (!wizjaMode || !base) return
  if (fresh) warmKeys.clear()
  for (const sc of Object.keys(SCENE_DRAW)) warmLook({ ...base, scene: sc })
}
function warmStep(t: number) {
  if (!warmCv) { warmCv = document.createElement('canvas'); warmCv.width = W; warmCv.height = H; warmCtx = warmCv.getContext('2d', { alpha: false }) }
  const L = warmQ.shift()
  if (L) { try { draw(warmCtx, L, t) } catch { /* scena bez danych — nic */ } return }
  // grafika zdekodowana od ostatniej klatki: raz do karty (rysunek mały, ale wgrywa się cała)
  const im = takeFresh()
  if (im) try { warmCtx.drawImage(im, 0, 0, 8, 8) } catch { /* obraz zepsuty */ }
}
function getScratch() { if (!scratch) { scratch = document.createElement('canvas'); scratch.width = W; scratch.height = H } return scratch }

// Błąd rysowania nie może zatrzymać pętli: dawniej jeden wyjątek w klatce kończył takt bez zaplanowania kolejnego —
// podgląd i wizja stawały, aż pulpit uruchomił pętlę od nowa (np. po wyjściu z Przygotowania). Teraz klatka z błędem
// zostaje niedorysowana, pętla idzie dalej, a błąd trafia do konsoli i do pliku stream-telemetria.txt (raz na 10 s).
let errAt = -1e9
function drawError(e: any, where: string) {
  const now = performance.now()
  if (now - errAt < 10000) return
  errAt = now
  console.error('Rysowanie (' + where + '):', e)
  try { api.telemetry?.(JSON.stringify({ t: 'blad-rysowania', at: new Date().toISOString(), where, msg: String(e?.message || e).slice(0, 300), stack: String(e?.stack || '').slice(0, 1500) })) } catch { /* bez zapisu */ }
}
// Rysuje wygląd L na płótnie ctx (scena; nieznana — jak Kamera), potem wraca do wizji na głównym płótnie.
function draw(ctx: CanvasRenderingContext2D, L: Look, t: number) {
  paintOn(ctx, L)
  try { (SCENE_DRAW[L.scene] || SCENE_DRAW.camera)(t); musicTag(t) } catch (e) { drawError(e, L.scene); (ctx as any).reset?.() } // reset: niedomknięte save()/clip z przerwanej klatki nie zostają na następne finally { paintOn(main, studio.program) }
}

// Takt według stałych terminów (nie setInterval): klatka nr i ma termin t0 + i/kl./s. Zegar Windows bywa zgrubny
// (~15,6 ms na baterii, przy zminimalizowanym oknie, przy usypianiu karty), więc setInterval(33 ms) strzelał co 31/47/62 ms
// i klatek było mniej niż 30 na sekundę — przy prawie bezczynnej karcie. Teraz: każdy takt rysuje raz, a do kodera idzie
// tyle klatek, ile terminów minęło (spóźniony takt → klatka powtórzona, nie zgubiona; do 3 naraz, potem nadrabia).
// Liczba klatek zawsze odpowiada upływowi czasu — FFmpeg liczy czas klatki z jej numeru (bez drgań zegara).
// n — terminy obsłużone; lastDue — terminy minione przy ostatnim takcie (następny takt dopiero przy nowym terminie,
// także gdy koder zatkany — bez kręcenia się w miejscu); carry — zaległość z poprzedniego taktu (pominięte przez koder)
let t0 = 0, n = 0, clockOf = -1, lastDue = 0, carry = 0
function tick() {
  timer = 0
  if (!running) return
  const per = 1000 / studio.fps, now = performance.now()
  if (studio.live && frames.liveAt !== clockOf) { clockOf = frames.liveAt; t0 = frames.liveAt; n = 0; lastDue = 0; carry = 0 } // start kodowania — nowy zegar klatek
  else if (!studio.live && clockOf !== -1) { clockOf = -1; t0 = now; n = 0; lastDue = 0; carry = 0 }
  if (!t0) t0 = now
  let due = Math.floor((now - t0) / per) + 1 // ile terminów już minęło
  // za wcześnie (zaokrąglenie zegara) — czekamy na nowy termin; okno „wizja” rysuje przy każdej swojej klatce (terminy liczy proces główny)
  if (due <= lastDue && !wizjaMode) { schedule(); return }
  // bardzo długa przerwa (uśpienie, zawieszenie > 10 s): nie nadrabiamy, liczymy jako zgubione
  if (due - n > studio.fps * 10) { if (studio.live) { frames.gap += due - n - 1; api.studioGap?.() } n = due - 1; carry = 0 }
  lastDue = due; lastFrameAt = now
  if (!guard) guard = window.setInterval(watchdog, 1000)
  try { frame(now, due) } catch (e) { drawError(e, 'klatka') } finally { schedule() }
}
function schedule() {
  if (!running || timer) return
  const per = 1000 / studio.fps
  if (wizjaMode) { timer = requestAnimationFrame(tick); return }
  if (slow()) { timer = window.setTimeout(tick, Math.max(0, 1000 / slowHz() - (performance.now() - lastFrameAt))); return }
  timer = window.setTimeout(tick, Math.max(0, t0 + lastDue * per - performance.now()))
}
let paintAvg = 0, warmAt = -1e9, snapAt = -1
function frame(t: number, due: number) {
  // grafiki ogłoszeń dekodowane z wyprzedzeniem (co 2 s sprawdzamy nowe) — wjeżdżają bez zacięcia
  if (t - warmAt > 2000) { warmAt = t; try { preload(slideCandidates().map(c => c.image)) } catch { /* stan jeszcze się wczytuje */ } }
  if (studio.program.scene === 'countdown' || studio.preview.scene === 'countdown') { const l = countdownLeft(); if (l !== studio.left) studio.left = l }
  syncVideos()
  const lazy = slow(), hz = lazy ? slowHz() : studio.fps
  // bez transmisji i w Przygotowaniu wizja na pulpicie wystarczy 10 razy na sekundę (nikt jej nie nadaje)
  // koder natywny, a podglądu i wizji nie widać (inny ekran, okno zminimalizowane) — pulpit nie rysuje nic, widzów obsługuje okno „wizja”
  const unseen = !phoneOn && nativeOn && lazy && (document.hidden || (!monCanvas?.isConnected && !pvCanvas?.isConnected))
  const idleAir = unseen || studio.prepOpen && !studio.live && !wizjaMode && thin++ % Math.max(1, Math.round(hz / 10)) !== 0
  // przenikanie po „Na wizję”: ostatni obraz poprzedniej wizji — raz skopiowany (płótno ma go jeszcze z poprzedniej klatki) —
  // znika nad nową. Dawniej co klatkę przez pół sekundy rysowała się cała poprzednia scena drugi raz (podwójna praca
  // dokładnie przy zmianie sceny — wtedy gubiły się klatki).
  const fading = fade.from && t - fade.at < 500
  if (fading && snapAt !== fade.at) { snapAt = fade.at; const c = getScratch().getContext('2d'); c.globalAlpha = 1; c.drawImage(canvas, 0, 0) }
  if (!idleAir) draw(main, studio.program, t)
  if (fading && !idleAir) { main.save(); main.globalAlpha = 1 - (t - fade.at) / 500; main.drawImage(getScratch(), 0, 0); main.restore() }
  else if (!fading) fade.from = null
  // podgląd w połowie rozdzielczości: taki sam jak wizja — kopia gotowej klatki (bez rysowania sceny drugi raz);
  // inny — rysowany co drugą klatkę, a w trakcie transmisji co trzecią (karta ma pracować dla widzów)
  // w Przygotowaniu (tam patrzy się na podgląd presetu) — 5 razy na sekundę
  if (!unseen && pvCanvas?.isConnected && !studio.direct && frameNo2++ % (studio.prepOpen ? Math.max(2, Math.round(hz / 5)) : lazy ? 1 : studio.live ? 3 : 2) === 0) {
    if (!fade.from && !differs()) pv.drawImage(canvas, 0, 0, W * PV, H * PV)
    else {
      pv.setTransform(PV, 0, 0, PV, 0, 0)
      try { draw(pv, studio.preview, t) } finally { pv.setTransform(1, 0, 0, 1, 0, 0) }
    }
  }
  if (studio.live && !wizjaMode && !nativeOn) {
    // jedna klatka na każdy minięty termin (numer klatki = jej czas w strumieniu). Każda dodatkowa klatka w takcie to
    // powtórzony obraz; przyczyna: zaległość z poprzedniego taktu (koder/FFmpeg pominął) albo spóźniony takt (zegar, zacięcie)
    const back = Math.min(carry, due - n)
    // koder zajęty (0) — terminy nadrobimy w następnym takcie
    const e = encodeSlots(canvas, n, due - n)
    n += e
    const extra = Math.max(0, e - 1), bySkip = Math.min(extra, back)
    studio.skipped += bySkip; frames.dup += extra - bySkip
    carry = due - n; frames.owed = carry
  } else n = due
  if (wizjaMode) warmStep(t)
  if (thumbsDirty) thumbStep(t)
  if (!unseen && (phoneOn || monCanvas?.isConnected) && monNo++ % Math.max(1, Math.round(hz / 15)) === 0) mon.drawImage(canvas, 0, 0, W * MON, H * MON)
  // ile trwa jedna klatka (rysowanie + oddanie do kodera), średnio — widać w stanie transmisji
  paintAvg = paintAvg ? paintAvg * 0.95 + (performance.now() - t) * 0.05 : performance.now() - t
  if (frameNo2 % 15 === 0) studio.paintMs = Math.round(paintAvg * 10) / 10
}

// Miniatury scen na pulpicie (pasek scen): stałe obrazki — każda rysuje się raz (gdy się pokaże albo po refreshThumbs,
// np. po zapisaniu domyślnego wyglądu), jedna na takt, potem już nic: zero pracy procesora w czasie nabożeństwa.
// Rysowany jest domyślny wygląd sceny albo obecny podgląd z tą sceną (kopia: animacje wejścia nakładek nie startują).
const TH = 0.1
const thumbs: Record<string, { cv: HTMLCanvasElement, ctx: CanvasRenderingContext2D }> = {}
let thumbsDirty = false
export function refreshThumbs(id?: string) { for (const k of Object.keys(thumbs)) if (!id || k === id) thumbs[k].cv.dataset.fresh = '1'; thumbsDirty = true }
export function sceneThumb(id: string) {
  if (!thumbs[id]) {
    const cv = document.createElement('canvas')
    cv.width = W * TH; cv.height = H * TH; cv.className = 'studio-canvas'
    thumbs[id] = { cv, ctx: cv.getContext('2d', { alpha: false }) }
  }
  thumbs[id].cv.dataset.fresh = '1'; thumbsDirty = true // pierwszy raz albo po powrocie na pasek (wygląd mógł się zmienić, gdy jej nie było)
  return thumbs[id].cv
}
function thumbStep(t: number) {
  const id = Object.keys(thumbs).find(k => thumbs[k].cv.dataset.fresh && thumbs[k].cv.isConnected)
  if (!id) { thumbsDirty = false; return }
  const { cv, ctx } = thumbs[id]
  delete cv.dataset.fresh
  // drugi i ostatni raz po 4 s — grafiki (tła, ogłoszenia) mogły się jeszcze nie wczytać przy pierwszym rysowaniu
  if (!cv.dataset.done) { cv.dataset.done = '1'; setTimeout(() => refreshThumbs(id), 4000) }
  ctx.setTransform(TH, 0, 0, TH, 0, 0)
  try { draw(ctx, sceneLook(id), t) } catch (e) { drawError(e, 'miniatura ' + id) } finally { ctx.setTransform(1, 0, 0, 1, 0, 0) }
}

// Dowolny wygląd jako obrazek (punkt przebiegu w oknie „Przebieg nabożeństwa”) — rysowany raz, na żądanie.
export function lookShot(look: Look, width = 480): string {
  const cv = document.createElement('canvas'); cv.width = width; cv.height = Math.round(width * H / W)
  const ctx = cv.getContext('2d', { alpha: false })!, k = width / W
  ctx.setTransform(k, 0, 0, k, 0, 0)
  try { draw(ctx, look, performance.now()) } catch (e) { drawError(e, 'punkt przebiegu') }
  return cv.toDataURL('image/jpeg', 0.85)
}

export function previewCanvas() {
  if (!pvCanvas) {
    pvCanvas = document.createElement('canvas')
    pvCanvas.width = W * PV; pvCanvas.height = H * PV
    pvCanvas.className = 'studio-canvas'
    pv = pvCanvas.getContext('2d', { alpha: false })
  }
  return pvCanvas
}

export function programMonitor() {
  if (!monCanvas) {
    monCanvas = document.createElement('canvas')
    monCanvas.width = W * MON; monCanvas.height = H * MON
    monCanvas.className = 'studio-canvas'
    mon = monCanvas.getContext('2d', { alpha: false })
  }
  studioCanvas()
  return monCanvas
}

// Płótno studia (ten sam obraz, który idzie na YouTube).
export function studioCanvas() {
  if (!canvas) {
    canvas = document.createElement('canvas')
    canvas.width = W; canvas.height = H
    canvas.className = 'studio-canvas'
    main = canvas.getContext('2d', { alpha: false })
  }
  if (!running) { running = true; restartClock(); tick() }
  return canvas
}
// Nowy zegar klatek. lastDue też od zera: dawniej zostawał z poprzedniego biegu pętli (np. 36 000 po 20 min) — po powrocie
// do Streamu (albo zmianie kl./s) takt czekał, aż minie tyle terminów, czyli tyle, ile pętla wcześniej chodziła:
// podgląd i wizja stały, a potem „same się odwieszały”.
function restartClock() { t0 = 0; n = 0; lastDue = 0; carry = 0; clockOf = -1 }
// Strażnik: gdyby pętla mimo wszystko stanęła (brak klatki > 1,5 s), zapis do telemetrii i start od nowa
let lastFrameAt = 0, guard = 0
function watchdog() {
  if (!running || wizjaMode) return
  const gap = performance.now() - lastFrameAt
  if (lastFrameAt && gap > 1500 && document.visibilityState === 'visible') {
    try { api.telemetry?.(JSON.stringify({ t: 'petla-stoi', at: new Date().toISOString(), ms: Math.round(gap), timer: !!timer, live: studio.live, scene: studio.program.scene })) } catch { /* bez zapisu */ }
    cancel(); timer = 0; restartClock(); tick()
  }
}
export function pauseIdle() { if (!studio.live && !phoneOn && running) { running = false; cancel(); timer = 0 } }
export function setFps(fps) {
  const f = [25, 30, 50, 60].includes(+fps) ? +fps : 30
  if (f === studio.fps) return
  studio.fps = f
  if (running && !studio.live) { cancel(); timer = 0; restartClock(); tick() }
}
// FFmpeg pominął klatki (zatkane wysyłanie) — tyle terminów oddajemy do nadrobienia powtórzeniami, żeby czas obrazu
// nie rozjechał się z dźwiękiem
export function oweFrames(k: number) { if (studio.live && k > 0) { const d = Math.min(k, n); n -= d; carry += d; frames.owed = carry } }
