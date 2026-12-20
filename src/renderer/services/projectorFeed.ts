// Scena „Rzutnik” w studiu: to, co pokazuje Rzutnik na TYM komputerze (zdjęcie, film, tekst, slajd prezentacji).
// Rzutnik na innym komputerze — przechwytywanie ekranu przez sieć (osobno).
import { watch } from 'vue'
import { api, displayId, hidden, liveSlide, output, publishProjector, settings, unpublishProjector, video } from '@/stores'
import { setRemoteScreen, studio } from '@/services/studio'
import { lyricsKey } from '@/services/lyricsFeed'
import { qaToken } from '@/services/studio/qa'
import { startReceive, startShare, stopReceive, stopShare } from '@/services/screenShare'

const url = p => (/^https?:\/\//.test(p) ? p : 'media://local/' + encodeURIComponent(p))
let started = false
export function startProjectorFeed() {
  if (started) return
  started = true
  // tylko po zaznaczeniu „Rzutnik z tej aplikacji” (domyślnie wyłączone — rzutnik jest na drugim laptopie)
  watch([liveSlide, hidden, () => video.value.paused, () => Math.round(video.value.time || 0), () => settings.studioLocalProjector], () => {
    const v = liveSlide.value
    if (settings.streamLyrics === 'remote' && studio.projector?.remote) return // scenę prowadzi rzutnik z innego komputera (projectorMirror)
    if (!settings.studioLocalProjector || !v || hidden.value) { studio.projector = { kind: 'none' }; return }
    if (v.type === 'image') studio.projector = { kind: 'image', url: url(v.path) }
    else if (v.type === 'video') studio.projector = { kind: 'video', url: url(v.path), playing: !video.value.paused, time: video.value.time || 0, at: Date.now() }
    else if (v.type === 'text') studio.projector = { kind: 'text', text: v.text, style: v }
    else if (v.type === 'web' && qaToken(v.url)) studio.projector = { kind: 'qa', token: qaToken(v.url) }
    else studio.projector = { kind: 'none' }
  }, { immediate: true })
  // Stream na innym komputerze znajdzie ten rzutnik sam (lista w Ustawieniach nadawania) — odświeżane co 10 min
  let host = '', timer = 0
  const announce = async () => {
    if (!settings.deviceId || !settings.lyricsKey) return
    if (!(settings.lyricsOnline || settings.screenShare || settings.mirrorStream)) { clearInterval(timer); timer = 0; unpublishProjector(settings.deviceId); return }
    host = host || (await api.hostname?.().catch(() => '')) || 'Komputer z rzutnikiem'
    publishProjector({ id: settings.deviceId, name: host, key: settings.lyricsKey, screen: !!settings.screenShare })
    if (!timer) timer = window.setInterval(() => { if (settings.lyricsOnline || settings.screenShare || settings.mirrorStream) publishProjector({ id: settings.deviceId, name: host, key: settings.lyricsKey, screen: !!settings.screenShare }) }, 600000)
  }
  // także gdy okno rzutnika się otwiera — Stream na innym komputerze od razu zaproponuje połączenie
  watch([() => settings.lyricsOnline, () => settings.screenShare, () => settings.lyricsKey, () => output.value.open], announce, { immediate: true })
  // laptop przy rzutniku: udostępnia ekran rzutnika (klucz — ten sam co napisy przez internet)
  // tylko gdy rzutnik naprawdę wyświetla (okno rzutnika otwarte) — inaczej to byłby zwykły pulpit tego ekranu
  watch([() => settings.screenShare, () => settings.lyricsKey, displayId, () => output.value.open], ([on, key, disp, open]) => { if (on && key && open) startShare(key, disp); else stopShare() }, { immediate: true })
  // laptop ze streamem: odbiera, gdy napisy idą z innego komputera (wklejony adres z kluczem)
  // (także z własnym kluczem — test „zdalnego” przesyłania na jednym komputerze)
  watch([() => settings.screenRemote, () => settings.streamLyrics, lyricsKey, () => settings.lyricsKey], ([on, mode, key, own]) => { if (on && mode === 'remote' && key) startReceive(key, setRemoteScreen); else stopReceive() }, { immediate: true })
}
