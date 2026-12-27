// Okno „wizja” (koder „Natywny (jak OBS)”): ukryte, renderowane poza ekranem; rysuje tylko wizję — ten sam kod co pulpit,
// ze stanem przysłanym z pulpitu (wizjaLink.ts). Każdą jego klatkę proces główny koduje modułem natywnym (src/main/wizja.ts).
// Pulpit dalej rysuje podgląd i mały ekran „Na wizji”, gra dźwięk (filmy, muzyka, mikser) i wysyła go do FFmpeg.
import { api, churchAnnouncements, churchEvents, items, services, settings } from '@/stores'
import { studio } from './state'
import { fade } from './look'
import { music } from './music'
import { setCamera } from './camera'
import { seekVideo, videos } from './media'
import { setSilent } from './audio'
import { setWizjaMode, studioCanvas, warmAll, warmLook } from './loop'

const seekCost = new WeakMap<HTMLVideoElement, number>() // ile trwał ostatni skok filmu (s)
let lastFade = 0, lastCamera: string | null = null, warmAt = 0, warmTimer = 0

// Zegar strony jak na pulpicie: czasy w stanie (wjazd paska mówcy, przenikanie, start banera…) to performance.now() pulpitu.
function alignClock(controlOrigin: number) {
  const own = performance.now.bind(performance), shift = performance.timeOrigin - controlOrigin
  if (!Number.isFinite(shift) || (performance as any).__knsShift === shift) return
  ;(performance as any).__knsShift = shift
  performance.now = () => own() + shift
}

// pola zastępowane całością (tablice / obiekty z pulpitu); settings — klucze usunięte na pulpicie też znikają
function replaceObject(target: any, src: any) {
  for (const k of Object.keys(target)) if (!(k in src)) delete target[k]
  Object.assign(target, src)
}

function apply(p: any) {
  if (!p) return
  if (p.origin) alignClock(p.origin)
  if (p.settings) replaceObject(settings, p.settings)
  if (p.set) { Object.assign(settings, p.set); for (const k of p.gone || []) delete (settings as any)[k] }
  if (p.items) items.value = p.items
  if (p.services) services.value = p.services
  if (p.events) churchEvents.value = p.events
  if (p.announcements) churchAnnouncements.value = p.announcements
  if (p.music) Object.assign(music, p.music)
  // przejście (przenikanie): poprzedni wygląd wizji z tego okna, start — teraz
  if (p.fade && p.fade !== lastFade) { lastFade = p.fade; fade.from = JSON.parse(JSON.stringify(studio.program)); fade.at = performance.now() }
  // wizja i podgląd — te same obiekty, tylko z nowymi polami: animacje wejścia (Życie kościoła, szkic, plakietka muzyki)
  // pamiętają swój start po obiekcie wyglądu; nowy obiekt przy każdej paczce stanu = animacja od początku
  if (p.studio) {
    const { program, preview, ...rest } = p.studio
    Object.assign(studio, rest)
    if (program) replaceObject(studio.program, program)
    if (preview) replaceObject(studio.preview, preview)
  }
  // rozgrzewanie (loop.ts): nowy podgląd od razu, wszystkie sceny dopiero 1,5 s po ostatniej zmianie ustawień/biblioteki
  if (p.studio) warmLook(studio.preview)
  if (p.settings || p.set || p.items || p.announcements || p.events || p.services) {
    clearTimeout(warmTimer)
    warmTimer = window.setTimeout(() => { warmAt = Date.now(); warmAll(studio.preview, true) }, warmAt ? 1500 : 0)
  }
  if (p.studio && studio.camera !== lastCamera) { lastCamera = studio.camera; setCamera(studio.camera) }
  // filmy: obraz tutaj, dźwięk na pulpicie — pilnujemy, żeby szły razem. Mały rozjazd: film chwilę gra odrobinę
  // szybciej/wolniej (bez skoku); duży (przewinięcie na pulpicie) — skok, od razu o tyle dalej, ile trwał poprzedni skok.
  // Dawniej każdy rozjazd > 0,15 s był skokiem, a skok sam trwa dłużej — kolejne skoki, długie przewijanie i czarne mignięcia.
  if (p.times) for (const [id, t] of Object.entries(p.times) as [string, number][]) {
    const v = videos.get(id)
    if (!v || v.seeking || v.readyState < 1) continue
    const d = t - v.currentTime
    if (Math.abs(d) > (v.paused ? 0.1 : 0.6)) {
      const at = performance.now(), ahead = v.paused ? 0 : (seekCost.get(v) ?? 0.2)
      v.addEventListener('seeked', () => seekCost.set(v, Math.min(1.5, (performance.now() - at) / 1000)), { once: true })
      v.playbackRate = 1; seekVideo(v, t + ahead)
    } else if (!v.paused) v.playbackRate = Math.abs(d) < 0.06 ? 1 : d > 0 ? 1.08 : 0.92
  }
}

export function runWizja() {
  setSilent(true)
  setWizjaMode(true)
  document.documentElement.style.cssText = 'margin:0;background:#000;overflow:hidden'
  document.body.style.cssText = 'margin:0;background:#000;overflow:hidden'
  const c = studioCanvas()
  c.className = ''
  c.style.cssText = 'display:block;position:fixed;left:0;top:0;width:100vw;height:100vh'
  document.body.appendChild(c)
  // czcionki interfejsu (CSS) płótno samo nie wczytuje — wczytujemy wszystkie od razu
  try { document.fonts.forEach(f => { f.load().catch(() => {}) }) } catch { /* bez czcionek — zastępcze */ }
  api.onWizjaState?.(apply)
  api.wizjaReady?.()
}
