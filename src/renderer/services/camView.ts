// Ekran kamerzysty (kns-nabo.netlify.app/kamerzysta?k=…, kod QR w „Sygnały dla kamerzysty”): na żywo to, co jest na wizji ATEM,
// i wielka ramka „jesteś na wizji / przygotuj się / poza wizją”. Osobny klucz niż pilot gimbali — ten link niczym nie steruje.
//   komputer → telefon: { t: 'state', state, scene, prog, auto } przy każdej zmianie i co 4 s (telefon wie, że stan jest świeży)
//   telefon → komputer: { t: 'hello', id } i podgląd (videoHost)
// Stan sam z ATEM (settings.camInput — wejście z kamerą kamerzysty):
//   na wizji  — ATEM ma jego wejście na programie, a transmisja pokazuje kamerę (nie planszę ani rzutnik)
//   uwaga     — jego wejście jest na programie ATEM, ale transmisja pokazuje co innego; albo operator wybrał je do podglądu ATEM
//   poza      — reszta. Po cięciu ATEM sam wstawia poprzednią kamerę do podglądu — to nie jest „przygotuj się”.
import { reactive, watch } from 'vue'
import { api, liveChannel, settings, uid } from '@/stores'
import { showsCamera, studio } from '@/services/studio'
import { videoHost } from '@/services/videoHost'
import type { AtemState } from '@/types'

export type Tally = 'live' | 'ready' | 'off'
export const CAM_PAGE = 'https://kns-nabo.netlify.app/kamerzysta?k='
export const camView = reactive({ url: '', phones: 0, video: 0, auto: false, tally: 'off' as Tally, state: 'off' as Tally, atem: null as AtemState | null })

let ch: { send: (m: unknown) => void, close: () => void } | null = null
let chKey = ''
const seen = new Map<string, number>()
const host = videoHost(m => ch?.send(m), n => { camView.video = n })
const SCENES_PL: Record<string, string> = { camera: 'Kamera', projector: 'Rzutnik', countdown: 'Odliczanie', media: 'Materiał', life: 'Życie kościoła', end: 'Koniec', split: 'Dwa okna' }

const inputName = (id: number | null | undefined) => { const i = camView.atem?.inputs.find(x => x.id === id); return i?.name || (id != null ? 'wejście ' + id : '') }
const message = () => ({ t: 'state', state: camView.state, scene: SCENES_PL[studio.program.scene] || '', cam: showsCamera(studio.program), prog: camView.atem?.connected ? inputName(camView.atem.program) : '', auto: camView.auto })
const push = () => ch?.send(message())

// stan ręczny (przyciski 1 2 3) albo z ATEM — ostatni wygrywa, aż do następnej zmiany
export function setTally(s: Tally) { camView.state = s; push() }

function newKey() { return (uid() + uid() + uid()).replace(/[^\w]/g, '').slice(0, 24) }
export function newCamKey() { settings.camViewKey = newKey() }

// „przygotuj się” z podglądu ATEM: tylko gdy operator wybrał tam tę kamerę, a nie zostawiło jej tam cięcie
let progAt = 0, chosen = false
export function tallyOf(a: AtemState | null, input: number, shows: boolean, picked: boolean): Tally {
  if (!a?.connected || !input) return 'off'
  if (a.program === input) return shows ? 'live' : 'ready'
  return picked && a.preview === input ? 'ready' : 'off'
}

let started = false
export function startCamView(onAuto: (s: Tally) => void) {
  autoHook = onAuto
  if (started) return
  started = true
  watch([() => settings.camView, () => settings.camViewKey], ([on, key]) => {
    if (on && !key) { settings.camViewKey = newKey(); return }
    camView.url = key ? CAM_PAGE + key : ''
    const want = on && key ? key : ''
    if (want === chKey) return
    host.close(); ch?.close(); ch = null; chKey = want; seen.clear(); camView.phones = 0
    if (want) ch = liveChannel('kamerzysta', want, onMsg)
  }, { immediate: true })
  const take = (s: AtemState | null) => { if (s) camView.atem = s }
  api.onAtemState?.(take)
  api.atemState?.().then(take).catch(() => {})
  watch(() => camView.atem?.program, () => { progAt = Date.now(); chosen = false })
  watch(() => camView.atem?.preview, p => {
    // zmiana podglądu razem z programem (cięcie) — nie licz; ATEM po USB podaje je w dwóch krokach
    if (p !== settings.camInput) { chosen = false; return }
    setTimeout(() => { if (camView.atem?.preview === settings.camInput && Date.now() - progAt > 600) { chosen = true; auto() } }, 350)
  })
  watch(() => [camView.atem?.connected, camView.atem?.program, camView.atem?.preview, settings.camInput, showsCamera(studio.program)], auto, { immediate: true })
  watch(() => studio.program.scene, push)
  setInterval(() => {
    if (!ch && chKey) ch = liveChannel('kamerzysta', chKey, onMsg)
    const now = Date.now()
    for (const [id, at] of seen) if (now - at > 20000) seen.delete(id)
    camView.phones = seen.size
    host.sync(); push()
  }, 4000)
}
let autoHook: (s: Tally) => void = () => {}
function auto() {
  const input = settings.camInput || 0
  camView.auto = !!input && !!camView.atem?.connected
  if (!camView.auto) return
  const t = tallyOf(camView.atem, input, showsCamera(studio.program), chosen)
  if (t === camView.tally && t === camView.state) return
  if (t !== camView.tally) { camView.tally = t; camView.state = t; push(); autoHook(t) }
}
function onMsg(m: any) {
  if (!m || typeof m !== 'object') return
  if (m.id) { seen.set(String(m.id).slice(0, 40), Date.now()); camView.phones = seen.size }
  if (m.t === 'hello') { push(); return }
  host.onMsg(m).catch(() => {})
}
