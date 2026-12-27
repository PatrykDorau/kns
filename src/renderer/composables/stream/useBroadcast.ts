import { ask } from '@/utils/ask'
// Nadawanie z aplikacji (bez OBS) na YouTube: start (wybrana albo nowa transmisja, przepięcie na stały klucz),
// ręczne „na żywo”, gdy YouTube zobaczy obraz, koniec; zmiana dźwięku w trakcie.
import { computed, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import { api, cameraLock, nearestService, settings } from '@/stores'
import { refeedLyrics } from '@/services/lyricsFeed'
import { oweFrames, rawInfo, requestKeyFrame, setFps, releaseBench, startEncoding, stopBench, stopEncoding, studio, studioCanvas } from '@/services/studio'
import { logStart, logTime, liveLog } from '@/services/studio/liveLog'
import { adapt } from '@/services/studio/adapt'
import type { StreamState, YtBroadcast, Service } from '@/types'
import type { YouTube } from './useYouTube'
import type { StreamDevices } from './useStreamDevices'

export function useBroadcast(service: Ref<Service | null>, youtube: YouTube, dev: StreamDevices) {
  const { yt, loadYt, ytDo, chosen, chosenId, upcoming } = youtube
  const live = ref<StreamState>({ running: false, starting: false })
  const liveOn = computed(() => live.value.running || live.value.starting)
  const liveError = ref('')
  const liveBroadcast = ref<YtBroadcast | null>(null) // transmisja, którą nadajemy (do ręcznego „na żywo” i tytułu w trakcie)
  const battery = ref(false) // laptop na baterii — zegar i karta zwalniają, klatki się gubią

  // przepływność: wybrana albo automatyczna według jakości i klatek
  const hiFps = computed(() => +settings.streamFps > 30)
  const autoKbps = computed(() => (settings.streamQuality === '720' ? (hiFps.value ? 5000 : 3500) : (hiFps.value ? 9000 : 6800)))
  const kbps = computed(() => +settings.streamKbps || autoKbps.value)
  const kbpsLive = computed(() => (live.value.running && adapt.now) || kbps.value) // obniżona w trakcie (słaby internet)

  // Transmisja sprzed zamknięcia aplikacji (albo awarii) — dalej otwarta na YouTube, do wznowienia jednym przyciskiem
  const resume = ref<{ broadcast: string, title: string, sent: number, run: number, crash?: boolean } | null>(null)
  const resumeBc = computed(() => (resume.value && upcoming.value.find(b => b.id === resume.value!.broadcast)) || null)
  const resuming = ref(false), ended = ref(false)
  let misses = 0
  // YouTube odpowiedział i tej transmisji już nie ma (zakończona w YouTube Studio) — nie ma czego wznawiać
  watch([() => yt.value.broadcasts, resume], ([l]) => {
    if (!resume.value || !l || liveOn.value) return
    if (!resumeBc.value) { if (++misses >= 2) { resume.value = null; api.streamForget?.() } return }
    misses = 0
    if (resume.value.crash) { resume.value.crash = false; resumeLive() } // okno padło w trakcie — bez pytania
  })
  async function resumeLive() {
    if (!resumeBc.value || resuming.value || liveOn.value) return
    resuming.value = true
    chosenId.value = resumeBc.value.id
    try { await goLive(true) } finally { resuming.value = false }
    if (!liveError.value) resume.value = null
  }
  async function dropResume() {
    const b = resumeBc.value
    if (b && !(await ask('Zakończyć transmisję „' + b.title + '” na YouTube? Tego nie da się cofnąć.', { ok: 'Zakończ' }))) return
    if (b) { const r = await ytDo(() => api.ytEnd(b.id)); if (r?.error) return }
    resume.value = null; api.streamForget?.()
  }

  async function goLive(again = false) {
    liveError.value = ''
    battery.value = !!(await api.battery?.().catch(() => false))
    if (!again && battery.value && !(await ask('Laptop działa na baterii. Windows zwalnia wtedy zegar i kartę graficzną — obraz będzie gubił klatki (na próbach nawet połowę). Podłącz zasilacz przed transmisją.', { title: 'Brak zasilacza', ok: 'Nadawaj mimo to', cancel: 'Wróć' }))) return
    if (!yt.value.stream) await loadYt()
    if (!yt.value.stream) { liveError.value = 'Nie mam klucza transmisji z YouTube — kliknij odśwież albo połącz kanał ponownie.'; return }
    let b = chosen.value
    if (b && b.streamId !== yt.value.stream.id) {
      // transmisja z YouTube Studio pod innym kluczem — przepinamy ją na stały klucz aplikacji
      const res = await ytDo(() => api.ytBind(b.id))
      if (!res || res.error) return
    }
    if (!b) {
      const res = await youtube.createNew(new Date(Date.now() + 60000).toISOString())
      if (!res?.id) { if (youtube.ytError.value) liveError.value = youtube.ytError.value; return }
      b = res
    }
    liveBroadcast.value = b
    const sent = resume.value?.broadcast === b.id ? resume.value.sent + resume.value.run : 0
    ended.value = false
    // miniatura z planu (jeśli jeszcze nie ustawiona dla tego planu) — w tle, błąd nie blokuje startu
    const plan = service.value || nearestService.value
    if (plan && settings.ytAutoThumb !== false && youtube.thumbOf(b.id) !== youtube.thumbKey(plan)) youtube.setThumb(b, plan)
    // bez automatycznego końca — przerwa w internecie nie może zamknąć transmisji (błąd nie blokuje startu)
    if (b.autoStop) await api.ytKeep(b.id)
    if (dev.engine.value === 'studio') {
      // studio: obraz składa i koduje aplikacja (karta graficzna), FFmpeg tylko wysyła
      setFps(settings.streamFps)
      studio.bitrate = kbps.value * 1000
      // koder: karta przez przeglądarkę (gotowe H.264) albo FFmpeg (surowe klatki — format i rozmiar dla FFmpeg)
      const enc = settings.streamEncoder || 'native'
      const raw = enc !== 'gpu' && enc !== 'native' ? rawInfo(studioCanvas()) : null
      await stopBench() // test kodera nie może wejść w transmisję
      try {
        const res = await api.streamStartStudio({ url: yt.value.stream.url, key: yt.value.stream.key, fps: settings.streamFps, kbps: kbps.value, broadcast: b.id, title: b.title, encoder: enc, raw })
        if (res?.error) { liveError.value = res.error; return }
        logStart(b.id, b.title, sent); adapt.reset(kbps.value)
        await startEncoding(enc)
      } finally { releaseBench() }
      watchGoLive()
      return
    }
    cameraLock.value = true // podgląd kamer w Stream oddaje obraz z ATEM
    await new Promise(r => setTimeout(r, 800))
    const res = await api.streamStart({ title: b.title, url: yt.value.stream.url, key: yt.value.stream.key, video: settings.streamVideo, audio: settings.streamAudio, quality: settings.streamQuality, fps: settings.streamFps, kbps: +settings.streamKbps || 0, broadcast: b.id })
    if (res?.error) { liveError.value = res.error; cameraLock.value = false; return }
    logStart(b.id, b.title, sent)
    refeedLyrics() // napisy od pierwszej klatki
    watchGoLive()
  }
  // Transmisja bez automatycznego startu (np. zaplanowana w YouTube Studio): gdy YouTube zobaczy obraz — „na żywo”.
  let goLiveTimer = 0
  function watchGoLive() {
    clearInterval(goLiveTimer)
    let tries = 0
    goLiveTimer = window.setInterval(async () => {
      if (!liveOn.value || ++tries > 40) { clearInterval(goLiveTimer); return }
      await loadYt()
      const b = upcoming.value.find(x => x.id === liveBroadcast.value?.id)
      if (!b || b.status === 'live') { if (b?.status === 'live') clearInterval(goLiveTimer); return }
      if (yt.value.stream?.status === 'active' && !b.autoStart && ['ready', 'created', 'testing'].includes(b.status)) {
        const res = await api.ytGoLive(b.id)
        if (res?.error) liveError.value = 'YouTube: ' + res.error
        else clearInterval(goLiveTimer)
      }
    }, 6000)
  }
  async function stopLive() {
    if (!(await ask('Zakończyć transmisję? Widzowie zobaczą jej koniec.'))) return
    const b = upcoming.value.find(x => x.id === liveBroadcast.value?.id)
    stopEncoding()
    live.value = await api.streamStop()
    cameraLock.value = false
    ended.value = true; resume.value = null
    // bez automatycznego końca YouTube czekałby dalej; przed wejściem „na żywo” nie ma czego kończyć
    if (b) {
      const res = await api.ytEnd(b.id)
      if (res?.error && b.status === 'live') liveError.value = 'Nie udało się zakończyć transmisji na YouTube — zakończ ją w YouTube Studio. (' + res.error + ')'
    }
    setTimeout(loadYt, 4000)
  }
  // Tryb prosty: dźwięk otwiera FFmpeg — zmiana w trakcie to restart nadawania na 1–2 s.
  async function switchSimpleAudio(e: Event) {
    const pick = e.target as HTMLSelectElement, v = pick.value
    if (live.value.running && !(await ask('W trybie prostym zmiana dźwięku przerywa nadawanie na 1–2 sekundy. Zmienić?'))) { pick.value = settings.streamAudio; return }
    settings.streamAudio = v
    if (liveOn.value) await api.streamAudio?.(v)
  }

  let offLive: (() => void) | null = null, offKey: (() => void) | null = null, offOwe: (() => void) | null = null, offBat: (() => void) | null = null
  onMounted(async () => {
    // próba kodera (test w „Jakości”) to nie transmisja — jej stan nie trafia na pulpit
    offLive = api.onStreamState?.(x => {
      if (x?.dry) return
      live.value = x
      if (x.running && x.time) { logTime(String(x.time).split(':').reduce((t, y) => t * 60 + (parseFloat(y) || 0), 0)); liveLog.restarts = x.restarts || 0; if (settings.adaptKbps && studio.live) adapt.step(x.backlog || 0, kbps.value, settings.streamEncoder || 'native') }
      // koder FFmpeg nie ruszył (np. stary sterownik) — nadawanie stanęło na dobre: koniec wysyłania klatek, błąd zostaje widoczny
      if (studio.live && !x.running && !x.starting && x.error) { stopEncoding(); liveError.value = x.error }
    })
    const ls = await api.streamState?.()
    if (ls && !ls.dry) { live.value = ls; if (ls.running || ls.starting) cameraLock.value = true }
    resume.value = liveOn.value ? null : (await api.streamSession?.().catch(() => null)) || null
    if (resume.value && !resume.value.broadcast) resume.value = null
    offKey = api.onStudioNeedKey?.(() => requestKeyFrame())
    offOwe = api.onStudioOwe?.(k => oweFrames(+k || 0))
    offBat = api.onBattery?.(b => { battery.value = !!b })
    battery.value = !!(await api.battery?.().catch(() => false))
  })
  // goLiveTimer zostaje: transmisja trwa także po wyjściu z ekranu Stream
  onBeforeUnmount(() => { offLive?.(); offKey?.(); offOwe?.(); offBat?.() })

  return { live, liveOn, liveError, liveBroadcast, battery, autoKbps, kbps, kbpsLive, resume, resumeBc, resuming, resumeLive, dropResume, ended, goLive, stopLive, switchSimpleAudio }
}
export type Broadcast = ReturnType<typeof useBroadcast>
