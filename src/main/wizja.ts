// Koder „Natywny (jak OBS)”: wizję rysuje ukryte okno renderowane poza ekranem („wizja”), a każdą jego klatkę — jako
// współdzieloną teksturę Direct3D 11 — koduje moduł natywny (native/kns-encoder: Media Foundation, sprzętowo: NVIDIA NVENC,
// Intel QuickSync, AMD AMF) poza procesem karty Chromium. Gotowe H.264 idzie do FFmpeg tylko do wysłania (jak „Karta graficzna”).
// Pulpit tylko steruje: wysyła stan studia (wygląd wizji, presety, odtwarzanie…), okno „wizja” rysuje to samo co on.
//
// Liczba klatek = upływ czasu (stałe terminy od startu, jak pętla studia): klatka okna pokrywa wszystkie terminy, które
// minęły od poprzedniej — spóźniona klatka to powtórzony obraz, nie dziura (FFmpeg liczy czas z numeru klatki).
import { app, BrowserWindow } from 'electron'
import path from 'path'
import fs from 'fs'
import os from 'os'

type Opts = { fps: number, kbps: number, w: number, h: number }
type Hooks = { load: (win: BrowserWindow, hash: string) => void, webPreferences: any, video: (b: Buffer) => void, toControl: (ch: string, d?: any) => void, gap?: () => void }

let native: any = null, nativeErr = ''
function loadNative() {
  if (native || nativeErr) return native
  const cands = [
    path.join(process.resourcesPath || '', 'kns_encoder.node'),
    path.join(app.getAppPath(), 'native', 'kns-encoder', 'build', 'kns_encoder.node'),
    path.join(__dirname, '..', '..', 'native', 'kns-encoder', 'build', 'kns_encoder.node'),
  ]
  const file = cands.find(f => { try { return fs.existsSync(f) } catch { return false } })
  if (!file) { nativeErr = 'Brak modułu kodera natywnego w tej wersji aplikacji.'; return null }
  try { native = require(file) } catch (e) { nativeErr = 'Nie mogę wczytać kodera natywnego: ' + (e?.message || e) }
  return native
}
export const nativeAvailable = () => !!loadNative()

let win: BrowserWindow | null = null, enc: any = null, hooks: Hooks | null = null, opts: Opts | null = null
let t0 = 0, n = 0, stats = { paints: 0, chunks: 0, gap: 0, dup: 0, held: 0 }, timer: NodeJS.Timeout | null = null, lastErr = ''
let beat: NodeJS.Timeout | null = null, lastPaint = 0, lastRepl = 0, tsOff = NaN
let sink: ((b: Buffer) => void) | null = null // odbiór gotowego obrazu z kodera
let ready = false, pendingState: any[] = []
// tekstura okna czekająca na zwolnienie: karta kopiuje ją w tle, zwalniamy przy następnej klatce (wcześniej wątek główny
// czekał na kartę w każdej klatce — w tym czasie nie obsługiwał taktu okna, na słabszej karcie stąd spóźnione klatki)
let heldTex: any = null
function releaseHeld() { const t = heldTex; heldTex = null; if (!t) return; try { enc?.settle?.() } catch { /* zamknięty */ } try { t.release() } catch { /* już zwolniona */ } }

export function wizjaWindow() { return win && !win.isDestroyed() ? win : null }

// Okno „wizja”: 1920×1080 poza ekranem (system przycina większe okna do ekranu — enableLargerThanScreen i rozmiar po utworzeniu).
function openWindow(fps: number) {
  if (wizjaWindow()) { win.webContents.setFrameRate(fps); return win }
  ready = false
  win = new BrowserWindow({
    width: 1920, height: 1080, show: false, frame: false, useContentSize: true, enableLargerThanScreen: true, skipTaskbar: true,
    webPreferences: { ...hooks.webPreferences, offscreen: { useSharedTexture: true, deviceScaleFactor: 1 }, backgroundThrottling: false }, // skala 1: zawsze 1920×1080, także przy skalowaniu Windows 125–150%
  })
  win.setContentSize(1920, 1080)
  win.webContents.setFrameRate(fps)
  win.webContents.setAudioMuted(true) // dźwięk transmisji składa pulpit; filmy w tym oknie tylko dla obrazu
  win.webContents.on('paint', onPaint)
  win.webContents.on('render-process-gone', (_e, d) => { hooks?.toControl('wizja:error', 'Okno wizji przestało działać (' + d.reason + ') — uruchamiam ponownie.'); const o = opts; closeWindow(); if (o && enc) openWindow(o.fps) })
  win.on('closed', () => { win = null; ready = false })
  hooks.load(win, 'wizja')
  return win
}
// W trakcie transmisji procesy, które robią obraz (główny — takt okna i koder, okno wizji, proces karty), mają priorytet
// „powyżej normalnego” (jak gry i OBS): inne programy nie wypychają ich w środku klatki. Ukryte okno Windows traktowałby jak tło.
function boost(on: boolean) {
  const P = os.constants.priority, pr = on ? P.PRIORITY_ABOVE_NORMAL : P.PRIORITY_NORMAL
  const pids = [process.pid]
  try { const w = wizjaWindow(); if (w) pids.push(w.webContents.getOSProcessId()) } catch { /* okno jeszcze startuje */ }
  try { for (const m of app.getAppMetrics()) if (m.type === 'GPU') pids.push(m.pid) } catch { /* bez metryk */ }
  for (const pid of pids) try { if (pid > 0) os.setPriority(pid, pr) } catch { /* brak uprawnień — zostaje normalny */ }
}
// okno wizji gotowe (ma już swój proces) — podnosimy też jego priorytet
function boostWindow() { try { const w = wizjaWindow(), pid = w?.webContents.getOSProcessId(); if (enc && pid) os.setPriority(pid, os.constants.priority.PRIORITY_ABOVE_NORMAL) } catch { /* bez zmian */ } }
function closeWindow() { const w = wizjaWindow(); win = null; ready = false; if (w) w.destroy() }

function onPaint(e: any) {
  const tex = e.texture
  if (!tex) return
  releaseHeld()
  let keep = false
  try {
    if (!enc || !t0) return
    stats.paints++; lastPaint = performance.now()
    // czas klatki: kiedy okno ją narysowało (znacznik klatki), nie kiedy proces główny ją odebrał — chwilowo zajęty proces
    // główny (zapis do FFmpeg, inne okna) dostawał kilka klatek naraz i liczył to jako zacięcie (powtórzenie + pominięcie).
    // Przesunięcie zegarów: najmniejsze widziane opóźnienie (znacznik → odbiór).
    const per = 1000 / opts.fps, now = lastPaint, ts = +tex.textureInfo?.timestamp / 1000
    let at = now
    if (Number.isFinite(ts) && ts > 0) { const d = now - ts; if (!(d >= tsOff) || d - tsOff > 1000) tsOff = d; /* nowe okno (znaczniki od zera) albo długie zawieszenie — nowe przesunięcie */ at = Math.min(now, ts + tsOff) }
    const exact = (at - t0) / per // ile terminów minęło (ułamkowo)
    if (exact - n > opts.fps * 10) { stats.gap += Math.floor(exact - n) - 1; n = Math.floor(exact); hooks?.gap?.() } // zawieszenie > 10 s — bez nadrabiania; wysyłka rusza od nowa (inaczej dźwięk zostałby spóźniony o tę przerwę)
    // Każda klatka okna to jeden termin. Klatki okna przychodzą równo (co 1/kl./s), ale w dowolnej fazie względem terminów —
    // przy twardym przypisaniu drgania co kilka ms dawały na przemian 2 i 0 terminów (powtórzenie + zgubiony obraz).
    // Nadrabiamy (powtórzeniem) albo pomijamy obraz dopiero przy rozjeździe o ponad klatkę.
    const lag = exact - (n + 1)
    const slots = lag > 1 ? 1 + Math.floor(lag) : lag < -1 ? 0 : 1
    if (slots <= 0) return // okno szybsze niż takt — ten obraz pomijamy
    const later = typeof enc.settle === 'function'
    const err = enc.encode(tex.textureInfo.handle.ntHandle, slots, later)
    if (err) { if (err !== lastErr) { lastErr = err; hooks?.toControl('wizja:error', 'Koder natywny: ' + err) } return }
    if (slots > 1) stats.dup += slots - 1
    n += slots
    if (later) { heldTex = tex; keep = true }
  } finally { if (!keep) tex.release() }
}

// Start kodowania (po starcie FFmpeg w trybie H.264). Zwraca błąd albo nic.
export function startWizja(o: Opts, h: Hooks): string | void {
  const N = loadNative()
  if (!N) return nativeErr
  stopWizja()
  hooks = h; opts = o
  try {
    // testy: KNS_WIZJA_DUMP — gotowe H.264 także do pliku (porównanie obrazu z pulpitem)
    const dump = process.env.KNS_WIZJA_DUMP ? fs.createWriteStream(process.env.KNS_WIZJA_DUMP) : null
    sink = (b: Buffer) => { stats.chunks++; dump?.write(b); hooks?.video(b) }
    enc = new N.Encoder({ width: o.w, height: o.h, fps: o.fps, kbps: o.kbps }, sink)
  } catch (e) { enc = null; return 'Koder natywny: ' + (e?.message || e) }
  openWindow(o.fps)
  boost(true)
  t0 = 0; n = 0; stats = { paints: 0, chunks: 0, gap: 0, dup: 0, held: 0 }; lastErr = ''; lastPaint = 0; lastRepl = 0; tsOff = NaN
  // Okno poza ekranem daje klatkę tylko przy zmianie obrazu (albo staje przy zacięciu strony): po ~100 ms bez nowej (krótsze przerwy to opóźnienie odbioru, nie zacięcie — nadrabia znacznik klatki)
  // dopełniamy terminy powtórzeniem ostatniego obrazu (strumień do YouTube płynie równo) i każemy oknu przerysować się.
  beat = setInterval(() => {
    if (heldTex && performance.now() - lastPaint > 40) releaseHeld()
    if (!enc || !t0) return
    const per = 1000 / opts.fps, now = performance.now()
    if (now - (lastPaint || t0) < Math.max(per * 6, 100)) return
    const k = Math.floor((now - t0) / per) - n
    if (k > 0 && enc.repeat(k)) { stats.held += k; n += k }
    wizjaWindow()?.webContents.invalidate()
  }, 50)
  // zegar klatek rusza, gdy okno wizji jest gotowe (wczytanie strony trwa) — terminy liczone od tej chwili
  if (ready) t0 = performance.now()
  let statAt = performance.now()
  timer = setInterval(() => {
    if (!enc) return
    const s = enc.stats(), repl = s.replaced - lastRepl, now = performance.now()
    lastRepl = s.replaced
    // due — terminy klatek od startu zegara (ile klatek powinno wyjść), ms — długość tej „sekundy” (tempo bez drgań timera)
    hooks?.toControl('wizja:stats', { ...stats, q: s.q, lat: s.lat, latMax: s.latMax, wait: Math.round((s.waitMax || 0) * 10) / 10, replaced: repl, name: s.name, due: t0 ? n : 0, ms: now - statAt })
    statAt = now
    stats = { paints: 0, chunks: 0, gap: 0, dup: 0, held: 0 }
  }, 1000)
}
export function stopWizja() {
  if (timer) { clearInterval(timer); timer = null }
  if (beat) { clearInterval(beat); beat = null }
  releaseHeld()
  boost(false)
  try { enc?.close() } catch { /* zamknięty */ }
  enc = null; t0 = 0
  closeWindow()
}
// Inna przepływność w trakcie (słaby internet): nowy koder obok starego, okno wizji i zegar klatek zostają. Klatki, których
// stary nie zdążył oddać, wracają jako dług terminów (powtórzenie), żeby obraz nie wyprzedził dźwięku. Nie wyszło — zostaje stary.
export function wizjaKbps(kbps: number): boolean {
  if (!enc || !opts || !sink || opts.kbps === kbps) return false
  let next: any
  try { next = new (loadNative().Encoder)({ width: opts.w, height: opts.h, fps: opts.fps, kbps }, sink) } catch { return false }
  releaseHeld()
  const old = enc, waiting = old.stats().q || 0
  enc = next; opts.kbps = kbps; lastRepl = 0; n = Math.max(0, n - waiting)
  try { old.close() } catch { /* zamknięty */ }
  return true
}
export const wizjaLive = () => !!enc
// FFmpeg pominął k klatek (zatkane łącze) — tyle terminów do nadrobienia powtórzeniem następnego obrazu
export function wizjaOwe(k: number) { if (enc && k > 0) n = Math.max(0, n - k) }
export function wizjaKey() { try { enc?.key() } catch { /* zamknięty */ } }

// Stan z pulpitu → okno wizji (zanim okno jest gotowe — w kolejce; po wczytaniu pulpit wysyła całość od nowa).
export function wizjaState(patch: any) {
  const w = wizjaWindow()
  if (!w) return
  if (!ready) { pendingState.push(patch); if (pendingState.length > 50) pendingState.shift(); return }
  w.webContents.send('wizja:state', patch)
}
export function wizjaReady() {
  ready = true
  boostWindow()
  const w = wizjaWindow()
  for (const p of pendingState) w?.webContents.send('wizja:state', p)
  pendingState = []
  hooks?.toControl('wizja:needFull')
  // pierwsza klatka po pełnym stanie z pulpitu (chwila na wczytanie grafik i rozgrzanie scen) — wcześniej byłby pusty kadr
  setTimeout(() => { if (enc && !t0) t0 = performance.now() }, 900)
}
