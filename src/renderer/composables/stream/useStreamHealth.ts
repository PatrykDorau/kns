// Stan transmisji w trakcie: wysyłanie (z wykresem z ostatniej minuty), opóźnienie/tempo, klatki, internet,
// ocena YouTube, dźwięk, wznowienia — i jedna podpowiedź przy najważniejszym problemie.
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { settings } from '@/stores'
import { frames, gpuName, inFlight, showsCamera, studio } from '@/services/studio'
import { cameraSignal } from '@/services/studio/camera'
import { builtInMic } from '@/services/studio/audio'
import { sys } from '@/services/studio/sys'
import { liveLog, logTrouble } from '@/services/studio/liveLog'

// karta, na której naprawdę działa aplikacja (raz — WebGL) — w podpowiedziach przy zgubionych klatkach
let gpuCache: string | null = null
const onGpu = () => { if (gpuCache == null) gpuCache = gpuName(); return gpuCache ? ' Aplikacja działa teraz na: ' + gpuCache + (/intel|uhd|iris/i.test(gpuCache) ? ' (zintegrowana) — w „Jakości” przełącz na NVIDIA.' : '.') : '' }
import { HEALTH, type YouTube } from './useYouTube'
import type { Broadcast } from './useBroadcast'
import type { StreamDevices } from './useStreamDevices'

export interface HealthChip { id: string; label: string; value: string; cls: string; tip?: string; reasons?: { label: string; n: number; hint: string }[] }

// ikonki komórek paska (ścieżki SVG 24×24)
export const DH_ICON = {
  rate: ['M12 19V5', 'm5 12 7-7 7 7'],
  lag: ['M12 7v5l3 2', 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z'],
  fps: ['M4 6h16v12H4z', 'M8 6v12', 'M16 6v12'],
  net: ['M2 9a15 15 0 0 1 20 0', 'M5 12.5a10 10 0 0 1 14 0', 'M8.5 16a5 5 0 0 1 7 0', 'M12 19.5h.01'],
  yt: ['M3 8.5C3 6.6 4.6 5 6.5 5h11C19.4 5 21 6.6 21 8.5v7c0 1.9-1.6 3.5-3.5 3.5h-11C4.6 19 3 17.4 3 15.5Z', 'm10 9 5 3-5 3Z'],
  audio: ['M11 5 6 9H3v6h3l5 4Z', 'M15.5 8.5a5 5 0 0 1 0 7', 'M18.5 5.5a9 9 0 0 1 0 13'],
  rs: ['M21 12a9 9 0 1 1-3-6.7L21 8', 'M21 3v5h-5'],
  mic: ['M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z', 'M5 11a7 7 0 0 0 14 0', 'M12 18v3'],
}

export function useStreamHealth(youtube: YouTube, bc: Broadcast, dev: StreamDevices) {
  const { yt } = youtube
  const { live, liveOn, liveBroadcast, kbpsLive: kbps, kbps: kbpsSet, battery } = bc
  const { engine } = dev

  const online = ref(navigator.onLine)
  let lostTotal = 0
  let lostLog: { s: number, n: number, e: number }[] = [] // zgubione klatki co sekundę transmisji (do „ostatniej minuty”); bez reaktywności — tylko pamięć licznika
  const onNet = () => { online.value = navigator.onLine }
  window.addEventListener('online', onNet); window.addEventListener('offline', onNet)
  onBeforeUnmount(() => { window.removeEventListener('online', onNet); window.removeEventListener('offline', onNet) })

  // obraz z kamery, gdy jest na wizji: czarny albo stoi dłużej niż 3 s
  const camBad = ref<'' | 'black' | 'none'>(''), camState = ref<'ok' | 'black' | 'none'>('none')
  let camSince = 0
  const camTimer = window.setInterval(() => {
    if (engine.value !== 'studio' || !settings.studioCamera) { camState.value = 'none'; camBad.value = ''; return }
    const st = camState.value = cameraSignal()
    if (st === 'ok' || !liveOn.value || !showsCamera(studio.program)) { camSince = 0; camBad.value = ''; return }
    camSince ||= Date.now()
    if (Date.now() - camSince > 3000) camBad.value = st
  }, 1000)
  onBeforeUnmount(() => clearInterval(camTimer))

  const kbpsNow = computed(() => parseFloat(String(live.value.bitrate || '').replace(',', '.')) || 0)
  // przepływność z ostatnich 60 s (wykres)
  const rateHistory = ref<number[]>([])
  watch(() => live.value.time, () => { if (!liveOn.value) { rateHistory.value = []; return } rateHistory.value = [...rateHistory.value, kbpsNow.value].slice(-60) })
  const sparkMax = computed(() => Math.max(kbps.value * 1.3, ...rateHistory.value, 1))
  const sparkPoints = computed(() => {
    const h = rateHistory.value
    return h.map((v, i) => (i / Math.max(1, h.length - 1)) * 60 + ',' + (19 - (v / sparkMax.value) * 17).toFixed(1)).join(' ')
  })
  const sparkTarget = computed(() => (19 - (kbps.value / sparkMax.value) * 17).toFixed(1)) // przerywana linia: cel

  const liveBc = computed(() => (yt.value.broadcasts || []).find(b => b.id === liveBroadcast.value?.id) || (yt.value.broadcasts || []).find(b => b.status === 'live') || null)
  // transmisja, którą lista YouTube już pokazała (świeżo utworzona może się jeszcze nie pojawić)
  const seenId = ref('')
  watch(() => yt.value.broadcasts, list => { const id = liveBroadcast.value?.id; if (id && list?.some(b => b.id === id)) seenId.value = id })
  // poziom dźwięku zmienia się 12 razy na sekundę — cały stan przeliczamy dopiero, gdy przekroczy próg
  const loud = computed(() => studio.audioDb > -1)
  const health = computed(() => {
    const L = live.value, chips: HealthChip[] = [], target = kbps.value
    const rateRatio = target ? kbpsNow.value / target : 1
    const slow = engine.value === 'studio' ? (L.backlog || 0) > 2 : (parseFloat(L.speed) || 1) < 0.95
    // wysyłanie
    chips.push({ id: 'rate', label: 'Wysyłanie', value: kbpsNow.value ? (kbpsNow.value / 1000).toLocaleString('pl', { maximumFractionDigits: 1 }) + ' Mb/s' : '—',
      cls: !kbpsNow.value ? '' : rateRatio < 0.6 ? 'bad' : rateRatio < 0.85 ? 'warn' : 'ok', tip: 'Ile danych idzie teraz do YouTube (cel: ' + (target / 1000).toLocaleString('pl') + ' Mb/s' + (target < kbpsSet.value ? ', obniżony przez słaby internet' : '') + '). Przy obrazie bez ruchu bywa mniej — to normalne.' })
    // zaległość (studio) albo tempo (tryb prosty)
    if (engine.value === 'studio') chips.push({ id: 'lag', label: 'Opóźnienie wysyłania', value: (L.backlog || 0).toLocaleString('pl') + ' s', cls: (L.backlog || 0) > 5 ? 'bad' : (L.backlog || 0) > 2 ? 'warn' : 'ok', tip: 'Ile obrazu czeka na wysłanie. Rośnie, gdy internet nie nadąża.' })
    else chips.push({ id: 'lag', label: 'Tempo', value: L.speed || '—', cls: slow ? 'warn' : 'ok', tip: 'Poniżej 1x — komputer albo internet nie nadąża.' })
    // klatki
    const ff = engine.value === 'studio' && !['gpu', 'native'].includes(settings.streamEncoder || 'native')
    const fpsSet = +settings.streamFps || 30
    // Studio: pętla oddaje klatkę na każdy termin (czas od startu × kl./s); spóźniony takt → klatka powtórzona.
    // Strata dla widza = powtórzone (spóźnienie rysowania) + pominięte przez koder/kopiowanie + terminy bez żadnej klatki.
    let lost = 0, expected = 0, secs = 0, reasons: { label: string, n: number, hint: string }[]
    if (engine.value === 'studio') {
      secs = frames.liveAt && studio.live ? (performance.now() - frames.liveAt) / 1000 : 0
      expected = frames.due >= 0 ? frames.due : Math.floor(secs * fpsSet) // natywny: terminy z procesu głównego (bez skoków co sekundę)
      const missing = Math.max(0, expected - frames.sent - inFlight() - 2 - frames.owed) // w drodze i do nadrobienia — to nie straty
      reasons = [
        { label: 'Komputer spóźnił się z klatką (powtórzona)', n: frames.dup, hint: (battery.value ? 'Laptop na baterii — podłącz zasilacz (Windows zwalnia wtedy zegar). ' : '') + 'Procesor zajęty czymś innym albo okno zminimalizowane — zamknij zbędne programy, ustaw plan zasilania „Najwyższa wydajność”.' + onGpu() },
        { label: 'Klatki, które nie powstały', n: missing + frames.gap, hint: 'Aplikacja stała dłużej (np. zawieszenie komputera).' },
        { label: ff ? 'Kopiowanie obrazu z karty nie nadąża' : 'Karta nie nadąża z kodowaniem', n: studio.skipped, hint: (ff ? 'Odczyt obrazu z karty nie nadąża — wybierz koder „Natywny, jak OBS”, 30 kl./s albo 720p.' : 'Koder karty ma kolejkę' + (studio.encLat ? ' (oddaje klatkę po ' + studio.encLat + ' ms)' : '') + ' — pomaga 30 kl./s albo 720p.') + onGpu() },
        { label: ff ? 'FFmpeg (koder albo internet) nie nadąża' : 'Internet nie nadąża — pominięte przed wysłaniem', n: L.skipped || 0, hint: ff ? 'Koder nie wyrabia albo wysyłanie stoi — sprawdź „Opóźnienie wysyłania”.' : 'Zmniejsz przepływność w „Jakości”.' },
      ]
    } else {
      secs = String(L.time || '').split(':').reduce((t, x) => t * 60 + (+x || 0), 0)
      expected = secs * fpsSet
      reasons = [{ label: 'Pominięte przez FFmpeg (komputer albo internet)', n: L.drop || 0, hint: '' }]
    }
    lost = reasons.reduce((a, r) => a + r.n, 0)
    const lostPct = expected ? Math.min(100, (lost / expected) * 100) : 0
    lostTotal = lostPct
    // ostatnia minuta: jeden wpis na sekundę (przeliczeń bywa kilkadziesiąt na sekundę)
    const sec = Math.floor(secs)
    lostLog = [...lostLog.filter(p => p.s > sec - 61 && p.s < sec), { s: sec, n: lost, e: expected }]
    const first = lostLog[0], span = expected - first.e
    const minutePct = sec - first.s >= 5 && span > 0 ? Math.max(0, Math.min(100, ((lost - first.n) / span) * 100)) : lostPct
    const pct = (x: number) => x.toLocaleString('pl', { maximumFractionDigits: x < 1 ? 2 : 1 })
    // tempo: w studiu z kodera (FFmpeg przy kopiowaniu gotowego obrazu pokazuje stałe 30)
    const fpsNow = engine.value === 'studio' ? (studio.outFps || 0) : (L.fps || 0)
    chips.push({ id: 'fps', label: 'Klatki', value: fpsNow.toLocaleString('pl', { maximumFractionDigits: 1 }) + '/s · ' + pct(minutePct) + '% zgub.', cls: minutePct > 5 ? 'bad' : minutePct > 1 ? 'warn' : 'ok',
      tip: 'Zgubione w ostatniej minucie: ' + pct(minutePct) + '%; od startu: ' + pct(lostPct) + '% (' + lost + ' klatek). Do 1% niezauważalne.', reasons: reasons.filter(r => r.n > 0) })
    // internet
    chips.push({ id: 'net', label: 'Internet', value: !online.value ? 'brak' : L.stalled ? 'stoi' : slow ? 'wolny' : 'OK', cls: !online.value || L.stalled ? 'bad' : slow ? 'warn' : 'ok' })
    // YouTube
    const st = yt.value.stream
    if (st) chips.push({ id: 'yt', label: 'YouTube odbiera', value: st.status !== 'active' ? 'brak obrazu' : (HEALTH[st.health] || st.health || '—'), cls: st.status !== 'active' ? 'bad' : st.health === 'bad' ? 'bad' : st.health === 'ok' ? 'warn' : 'ok', tip: (st.issues || []).map(i => i.text || i.reason).join(' · ') || 'Ocena YouTube (odświeżana co 15 s).' })
    if (liveBc.value?.viewers != null) chips.push({ id: 'view', label: 'Widzowie', value: String(liveBc.value.viewers), cls: '' })
    // dźwięk (studio)
    if (engine.value === 'studio') chips.push({ id: 'audio', label: 'Dźwięk', value: !settings.studioAudio ? 'wyłączony' : studio.silentFor > 10 ? 'cisza ' + studio.silentFor + ' s' : loud.value ? 'przester' : 'jest', cls: !settings.studioAudio || studio.silentFor > 10 ? 'warn' : loud.value ? 'warn' : 'ok', tip: 'Poziom dźwięku z miksera (ATEM po USB). Źródło można zmienić w trakcie — bez przerwy w transmisji.' })
    else chips.push({ id: 'audio', label: 'Dźwięk', value: settings.streamAudio ? 'z urządzenia' : 'wyłączony', cls: settings.streamAudio ? 'ok' : 'warn', tip: 'Źródło dźwięku. W trybie prostym zmiana w trakcie przerywa nadawanie na 1–2 s.' })
    if (L.restarts) chips.push({ id: 'rs', label: 'Wznowienia', value: String(L.restarts), cls: 'warn', tip: 'Ile razy połączenie z YouTube zerwało się i wróciło samo.' })
    // podpowiedź — najważniejszy problem
    let alert: { id: string; cls: string; text: string } | null = null
    // trwająca transmisja zniknęła z listy YouTube — wysyłamy obraz w próżnię
    if (liveOn.value && seenId.value && seenId.value === liveBroadcast.value?.id && !(yt.value.broadcasts || []).some(b => b.id === seenId.value)) alert = { id: 'closed', cls: 'bad', text: 'YouTube zakończył tę transmisję. Widzowie nie dostają już obrazu. Zakończ i uruchom nową.' }
    else if (liveOn.value && battery.value) alert = { id: 'battery', cls: 'bad', text: 'Laptop działa na baterii. Podłącz zasilacz. Na baterii Windows zwalnia zegar i kartę, obraz gubi klatki.' }
    else if (!online.value) alert = { id: 'net', cls: 'bad', text: 'Brak internetu w komputerze. Transmisja wznowi się sama, gdy wróci połączenie, nawet po dłuższej przerwie (obraz z tego czasu przepadnie).' }
    else if (L.error) alert = { id: 'error', cls: 'bad', text: L.error }
    else if (camBad.value) alert = { id: 'camera', cls: 'bad', text: camBad.value === 'black' ? 'Kamera pokazuje czarny obraz. Widzowie nic nie widzą. Sprawdź kamerę, kabel HDMI i czy ATEM nie jest wyciemniony.' : 'Obraz z kamery stanął. Sprawdź kabel USB z ATEM. Aplikacja łączy się ponownie sama.' }
    else if (engine.value === 'studio' && studio.micLost) alert = { id: 'mic', cls: liveOn.value ? 'bad' : 'warn', text: 'Zniknęło źródło dźwięku (' + (settings.studioAudio || 'mikrofon') + '). Sprawdź kabel USB. Podłączę je z powrotem samo.' }
    else if (L.stalled) alert = { id: 'stalled', cls: 'bad', text: 'Od kilku sekund nic nie wychodzi do YouTube. Sprawdź internet. Aplikacja próbuje dalej.' }
    else if ((L.backlog || 0) > 5) alert = { id: 'backlog', cls: 'bad', text: 'Internet nie nadąża (opóźnienie ' + L.backlog.toLocaleString('pl') + ' s). Zmniejsz przepływność albo jakość w „Ustawieniach nadawania” przy następnym starcie; przy dużym zatkaniu aplikacja pomija klatki, żeby wrócić na bieżąco.' }
    else if (slow) alert = { id: 'slow', cls: 'warn', text: 'Wysyłanie zwalnia. Internet albo komputer są na granicy możliwości.' }
    else if (st && st.status === 'active' && st.health === 'bad') alert = { id: 'yt', cls: 'warn', text: 'YouTube ocenia sygnał jako słaby' + ((st.issues || []).length ? ': ' + st.issues.map(i => i.text || i.reason).join(' · ') : '.') }
    else if (engine.value === 'studio' && settings.studioAudio && studio.silentFor > 10) alert = { id: 'silence', cls: 'warn', text: 'Od ' + studio.silentFor + ' s nie ma dźwięku. Sprawdź mikser (ATEM) i kabel USB.' }
    else if (sys.at && sys.ram >= 92) alert = { id: 'ram', cls: 'bad', text: 'Kończy się pamięć komputera (' + sys.ram + '%). Grozi zawieszeniem. Zamknij przeglądarkę, OBS i inne programy.' }
    else if (engine.value === 'studio' && builtInMic(settings.studioAudio)) alert = { id: 'builtin', cls: 'warn', text: 'Dźwięk idzie z mikrofonu laptopa, nie z konsolety. Zmień źródło przy mierniku dźwięku.' }
    else if (engine.value === 'studio' && live.value.running && studio.paintMs > 800 / (+settings.streamFps || 30)) alert = { id: 'paint', cls: 'warn', text: 'Komputer ledwo nadąża z rysowaniem obrazu (' + studio.paintMs.toLocaleString('pl') + ' ms na klatkę, limit ' + Math.round(1000 / (+settings.streamFps || 30)) + ' ms). Zamknij inne programy. Pomaga też scena bez ruchomego tła.' }
    else if (engine.value === 'studio' && studio.skipped > 50 && live.value.running) alert = { id: 'gpu', cls: 'warn', text: 'Karta graficzna nie nadąża z kodowaniem' + (settings.streamQuality !== '720' ? ', po tej transmisji ustaw 720p' : +settings.streamFps > 30 ? ', po tej transmisji ustaw 30 kl./s' : ', zamknij inne programy') + ' (Ustawienia nadawania → Jakość → „Sprawdź”).' }
    const level = chips.some(c => c.cls === 'bad') || alert?.cls === 'bad' ? 'bad' : chips.some(c => c.cls === 'warn') || alert ? 'warn' : L.running ? 'ok' : 'wait'
    const title = { bad: 'Problem z transmisją', warn: 'Uwaga', ok: 'Transmisja stabilna', wait: 'Łączę z YouTube…' }[level]
    return { chips: chips.filter(c => c.id !== 'view'), alert, level, title } // widzowie — w podsumowaniu
  })

  // dziennik do raportu po transmisji (to, co trwa, dopisuje się co sekundę)
  const logTimer = window.setInterval(() => {
    if (!live.value.running) return
    const a = health.value.alert
    if (a) logTrouble(a.id, a.text, a.cls)
    liveLog.lostPct = lostTotal
  }, 1000)
  onBeforeUnmount(() => clearInterval(logTimer))

  return { online, camState, camBad, rateHistory, sparkPoints, sparkTarget, liveBc, health }
}
