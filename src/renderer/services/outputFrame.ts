// Obraz z okna rzutnika w panelu: gdy rzutnik gra film, podgląd (i okienko „na żywo”) pokazuje to, co rysuje okno rzutnika,
// zamiast drugiego odtwarzania tego samego filmu — komputer dekoduje film tylko raz (płynność na sali).
// Dwa sposoby: zrzuty ok. 5 razy na sekundę (lekkie, zawsze działają) i obraz na żywo (płynny, do 30 kl./s).
// Najważniejszy jest film na rzutniku, więc obraz na żywo: rusza dopiero, gdy film już równo gra, tylko z kartą graficzną
// (bez niej w pomiarach gubił 2–4% klatek), a gdy rzutnik zgubi klatki — od razu wracają zrzuty i tak już zostaje
// (settings.smoothPreview = false; można włączyć z powrotem w Ustawieniach aplikacji → Obraz i pliki).
// src: '' — jeszcze bez pierwszej klatki, strumień albo adres zrzutu; failed — nic się nie udaje, panel gra film sam.
import { onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue'
import { api, settings, video } from '@/stores/state'
import { flash } from '@/stores/display'

const EVERY_MS = 200
const CALM_MS = 3000 // tyle film musi grać bez zgubionej klatki, zanim ruszy obraz na żywo
const FIRST_MS = 3000 // tyle czeka na pierwszą klatkę obrazu na żywo
const FPS = 30
const MAX_LOST = 3, LOST_MS = 10000 // tyle zgubionych klatek w tym czasie wyłącza obraz na żywo

const stop = (s: MediaStream | null) => s?.getTracks().forEach(t => t.stop())

// Obraz na żywo okna rzutnika; null — nie da się przechwycić albo nie przyszła żadna klatka.
async function openStream(): Promise<MediaStream | null> {
  let s: MediaStream | null = null
  try {
    const o = await api.outputSource?.()
    if (!o) return null
    s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: o.id, maxWidth: o.width, maxHeight: o.height, maxFrameRate: FPS } } } as any)
    const v = document.createElement('video')
    v.muted = true
    v.srcObject = s
    const ok = await new Promise<boolean>(r => {
      const t = setTimeout(() => r(false), FIRST_MS)
      v.onloadeddata = () => { clearTimeout(t); r(true) }
      v.play().catch(() => {})
    })
    v.srcObject = null
    if (ok) return s
  } catch { /* zostają zrzuty */ }
  stop(s)
  return null
}

export function useOutputFrame(on: Ref<boolean>, width = 640) {
  const src = shallowRef<string | MediaStream>('')
  const failed = ref(false)
  let run = 0, timer = 0
  const guard: { t: number, n: number }[] = [] // zgubione klatki w trakcie obrazu na żywo
  const drop = (u: string | MediaStream) => { if (typeof u !== 'string') stop(u); else if (u) setTimeout(() => URL.revokeObjectURL(u), 1000) }
  const swap = (next: string | MediaStream) => { const old = src.value; src.value = next; drop(old) }
  const lost = () => video.value.lost || 0
  const smooth = () => settings.smoothPreview !== false

  // zrzuty — aż do zmiany (run) albo przejścia na obraz na żywo
  async function snaps(id: number) {
    let miss = 0
    while (id === run) {
      const t = performance.now()
      const buf = await api.outputFrame?.(width).catch(() => null)
      if (id !== run || typeof src.value !== 'string') break
      if (buf && buf.byteLength) {
        miss = 0
        swap(URL.createObjectURL(new Blob([buf], { type: 'image/jpeg' })))
      } else if (++miss >= 5) { failed.value = true; break } // dalej panel gra film sam (do następnego włączenia)
      await new Promise(r => setTimeout(r, Math.max(30, EVERY_MS - (performance.now() - t))))
    }
  }
  const toSnaps = (id: number) => { swap(''); snaps(id) }

  // film gra równo → obraz na żywo
  function tryLive(id: number) {
    const before = lost()
    clearTimeout(timer)
    timer = window.setTimeout(async () => {
      const ok = () => id === run && smooth() && !failed.value && typeof src.value === 'string'
      if (!ok()) return
      if (video.value.paused || lost() !== before) return tryLive(id)
      const s = await openStream()
      if (!s) return // zostają zrzuty
      if (!ok()) { stop(s); return }
      // przechwytywanie przerwane w trakcie (np. okno rzutnika otwarte od nowa) — dalej zrzuty
      s.getVideoTracks()[0].onended = () => { if (id === run && src.value === s) toSnaps(id) }
      guard.length = 0
      swap(s)
    }, CALM_MS)
  }
  // pilnowanie rzutnika
  watch(lost, (n, was) => {
    if (typeof src.value === 'string' || n <= was) return
    const t = performance.now()
    guard.push({ t, n: n - was })
    while (guard.length && t - guard[0].t > LOST_MS) guard.shift()
    if (guard.reduce((a, g) => a + g.n, 0) < MAX_LOST) return
    settings.smoothPreview = false
    flash('Rzutnik zgubił klatki filmu — podgląd odświeża się teraz rzadziej, żeby film na sali był płynny.')
  })
  watch(() => settings.smoothPreview, () => {
    if (!on.value || failed.value) return
    if (smooth()) tryLive(run)
    else { clearTimeout(timer); if (typeof src.value !== 'string') toSnaps(run) }
  })

  watch(on, v => {
    run++
    clearTimeout(timer)
    swap('')
    failed.value = !api.outputFrame
    if (v && !failed.value) { snaps(run); if (smooth()) tryLive(run) }
  }, { immediate: true })
  onBeforeUnmount(() => { run++; clearTimeout(timer); drop(src.value) })
  return { src, failed }
}
