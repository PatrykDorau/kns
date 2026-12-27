// Pulpit → okno „wizja” (koder „Natywny (jak OBS)”): stan, z którego okno rysuje wizję tak samo jak pulpit.
// Zmiany zbierane i wysyłane razem (najwyżej co klatkę); po (ponownym) wczytaniu okna — całość od nowa.
import { watch, type WatchStopHandle } from 'vue'
import { api, churchAnnouncements, churchEvents, items, services, settings } from '@/stores'
import { studio } from './state'
import { setFadeHook } from './look'
import { music } from './music'
import { videos } from './media'

// pola stanu studia, które są tylko pulpitu (liczniki, miernik dźwięku, stan kodera) — nie idą do okna
const LOCAL = new Set(['skipped', 'paintMs', 'outFps', 'encLat', 'late', 'audioDb', 'audioPeak', 'audioCh', 'monitor', 'clipAt', 'silentFor', 'micLost', 'cameraLabel', 'hardware', 'error', 'encoder', 'left', 'remoteScreen'])
const plain = (x: any) => JSON.parse(JSON.stringify(x ?? null))
function pickStudio() {
  const o: any = {}
  for (const k of Object.keys(studio)) if (!LOCAL.has(k) && k !== 'mplay') o[k] = (studio as any)[k]
  // odtwarzanie bez czasu filmu (zmienia się co klatkę — okno dostaje go osobno, co sekundę)
  const m = studio.mplay
  o.mplay = { playing: m.playing, loop: m.loop, volume: m.volume, slides: m.slides, time: 0, duration: 0 }
  return o
}

// ustawienia, których obraz nie używa (gimbale z miniaturami ujęć, suwaki kamer, dźwięk, zwinięte panele…): nie jadą do okna wizji.
// Dawniej każdy ruch suwaka przysłony wysyłał całość ustawień (~100 kB, 20 razy na sekundę) i kazał rysować zawczasu wszystkie sceny.
const NO_LOOK = /^(gimbal|yt|monitor|audio|rec[A-Z]|alarm|check|guide$|camCtl$|cams|camInput$|camView|studioGain$|runLog$|runAt$|runLooks$|runCustom$|quickBar$|runBar$|bible|chatPos$|chatDock$|dockPos$|monSize$|cfgTab$|gpuBench$|eco$|libraryTrash$|deletedSongs$|serviceTrash$)|Folded$/
const keyStops = new Map<string, WatchStopHandle>()
function queueKey(k: string) {
  const set = { ...(pending?.set || {}) }, gone = (pending?.gone || []).filter((x: string) => x !== k)
  if (k in settings) set[k] = (settings as any)[k]; else { delete set[k]; gone.push(k) }
  queue({ set, gone })
}
function watchKeys(send: boolean) {
  for (const [k, stop] of keyStops) if (!(k in settings)) { stop(); keyStops.delete(k); queueKey(k) }
  for (const k of Object.keys(settings)) if (!NO_LOOK.test(k) && !keyStops.has(k)) { keyStops.set(k, watch(() => (settings as any)[k], () => queueKey(k), { deep: true })); if (send) queueKey(k) }
}

let stops: WatchStopHandle[] = [], pending: any = null, timer = 0, times = 0, offFull: (() => void) | null = null

function flush() {
  timer = 0
  if (!pending) return
  const p = pending; pending = null
  try { api.wizjaState?.(plain({ ...p, origin: performance.timeOrigin })) } catch { /* okno zamknięte */ }
}
function queue(part: any) {
  pending = { ...(pending || {}), ...part }
  if (!timer) timer = window.setTimeout(flush, 0)
}
const full = () => ({ settings, items: items.value, services: services.value, events: churchEvents.value, announcements: churchAnnouncements.value, music, studio: pickStudio() })

const hooked = new WeakSet<HTMLVideoElement>()
export function startLink() {
  stopLink()
  queue(full())
  stops = [
    watch(pickStudio, v => queue({ studio: v }), { deep: true }),
    watch(() => Object.keys(settings).join(), () => watchKeys(true)),
    watch(items, v => queue({ items: v }), { deep: true }),
    watch(services, v => queue({ services: v }), { deep: true }),
    watch(churchEvents, v => queue({ events: v }), { deep: true }),
    watch(churchAnnouncements, v => queue({ announcements: v }), { deep: true }),
    watch(music, () => queue({ music }), { deep: true }),
  ]
  watchKeys(false)
  // przenikanie na wizji: razem z nowym wyglądem, żeby okno wzięło „poprzedni” ze swojej wizji
  setFadeHook(() => queue({ fade: performance.now(), studio: pickStudio() }))
  offFull = api.onWizjaNeedFull?.(() => queue(full())) || null
  // filmy grające na wizji: czas co sekundę (okno dopasowuje swój obraz do dźwięku z pulpitu)
  // przewinięcie (także w pauzie) — od razu, nie czekając na następną sekundę
  const sendTimes = (also?: HTMLVideoElement) => {
    const t: Record<string, number> = {}
    for (const [id, v] of videos) {
      if (!hooked.has(v)) { hooked.add(v); v.addEventListener('seeked', () => { if (times) sendTimes(v) }) }
      if (!v.paused || v === also) t[id] = v.currentTime
    }
    if (Object.keys(t).length) queue({ times: t })
  }
  times = window.setInterval(() => sendTimes(), 1000)
}
export function stopLink() {
  for (const s of stops) s()
  stops = []
  for (const s of keyStops.values()) s()
  keyStops.clear()
  setFadeHook(null)
  offFull?.(); offFull = null
  clearInterval(times); times = 0
  clearTimeout(timer); timer = 0; pending = null
}
