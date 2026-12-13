<script setup lang="ts">
import { computed } from 'vue'
import Guide, { type GuideStep } from '@/components/common/Guide.vue'
import { settings } from '@/stores'
import { reconnectCamera, studio } from '@/services/studio'
import { useDesk } from '@/composables/stream/useStreamDesk'

// Stream → „Krok po kroku”: tylko podstawy — sprzęt, dźwięk, YouTube, napisy, start. Resztę pilnuje lista gotowości.
const emit = defineEmits<{ close: [] }>()
const { yt, live, liveOn, engine, deskMode, readiness, fixReady, unrail, battery } = useDesk()

const open = () => { settings.railFolded = false; deskMode.value = 'live' }
type S = GuideStep['state']
type Ready = { k: string, v: string, cls: string, act?: () => void, cfg?: boolean }
const steps = computed<GuideStep[]>(() => {
  const st = engine.value === 'studio'
  const item = (k: string) => (readiness.value as Ready[]).find(r => r.k === k)
  const state = (k: string) => (item(k)?.cls || '') as S
  const heard = studio.audioDb > -45 && !!settings.studioAudio
  const cam = st ? !!studio.cameraLabel : state('Kamera') === 'ok', title = item('Transmisja')
  const list: (GuideStep | false)[] = [
    { id: 'camera', title: 'Włącz sprzęt', state: battery.value || !cam ? 'bad' : 'ok', target: ['.mon.pgm', '.desk-screen'], enter: open,
      info: !cam ? 'Nie ma jeszcze obrazu z kamery' : battery.value ? 'Obraz jest, ale laptop działa na baterii' : 'Obraz z kamery dochodzi',
      text: ['Podłącz do laptopa zasilacz i internet kablem.', 'Włącz kamery i ATEM, podłącz ATEM kablem USB.'],
      tip: cam ? undefined : 'Nadal czarno? Wyłącz i włącz ATEM.',
      act: st && !cam ? { label: 'Połącz kamerę od nowa', run: () => { reconnectCamera() } } : undefined },
    { id: 'sound', title: 'Sprawdź dźwięk', once: st, state: st ? (heard ? 'ok' : 'wait') : state('Dźwięk'), target: ['.am', '#desk-cfg'], enter: open,
      info: !st ? item('Dźwięk')?.v : !settings.studioAudio ? 'Nie wybrano źródła dźwięku' : heard ? 'Dźwięk dochodzi' : 'Teraz jest cisza',
      text: ['Poproś kogoś, żeby powiedział coś do mikrofonu. Pasek dźwięku powinien się ruszać, ale nie dochodzić do czerwonego.'] },
    { id: 'youtube', title: 'Wybierz transmisję', state: !yt.value.loggedIn ? 'bad' : state('Transmisja') === 'wait' ? 'wait' : 'ok', target: ['.desk-yt-login', '.desk-start'], enter: () => { open(); if (!yt.value.loggedIn) unrail('yt') },
      info: yt.value.loggedIn ? 'Transmisja: ' + (title?.v || '') : 'Aplikacja nie jest połączona z YouTube',
      text: [yt.value.loggedIn ? 'W polu „Transmisja” wybierz dzisiejszą. Gdy jej nie ma, zostaw „Nowa”. Sprawdź tytuł.' : 'Kliknij „Połącz z YouTube” i wybierz konto kanału kościoła.'],
      tip: yt.value.loggedIn ? 'Transmisję możesz też zaplanować wcześniej w YouTube Studio. Pojawi się tu na liście.' : undefined,
      act: title?.act ? { label: 'Popraw tytuł na taki jak w planie', run: () => fixReady(title) } : undefined },
    settings.streamLyrics !== 'off' && { id: 'projector', title: 'Sprawdź napisy', state: state('Napisy') as S, info: 'Napisy: ' + (item('Napisy')?.v || ''), target: ['#desk-cfg'], enter: open,
      text: ['Poproś osobę przy rzutniku, żeby pokazała jeden slajd pieśni. Gdy tekst tu dotrze, napisy działają.'] },
    { id: 'start', title: 'Rozpocznij transmisję', once: true, state: live.value.running ? 'ok' : 'wait', info: live.value.running ? 'Transmisja trwa' : liveOn.value ? 'Łączę z YouTube…' : 'Transmisja jeszcze nie ruszyła', target: ['.desk-golive', '.desk-start'], enter: open,
      text: ['10–15 minut przed nabożeństwem kliknij „Rozpocznij transmisję”.', 'Otwórz kanał na telefonie i sprawdź obraz i dźwięk.'] },
    { id: 'during', title: 'Pamiętaj w trakcie', state: '', target: st ? ['.desk-scenes'] : undefined, block: 'end', enter: open,
      text: st ? ['Scenę wybierasz na podglądzie, a widzowie zobaczą ją po kliknięciu „Na wizję ▸”.', 'Przed nabożeństwem „Odliczanie”, potem „Kamera”, przy prezentacji „Rzutnik”, po wszystkim „Koniec”.', 'Klawisz N włącza i wyłącza napisy pieśni.', 'Na końcu kliknij „Zakończ transmisję”.']
        : ['Kamery przełączasz na ATEM.', 'Na końcu kliknij „Zakończ transmisję”.'] },
  ]
  return list.filter(Boolean) as GuideStep[]
})
</script>

<template><Guide id="stream" title="Przygotowanie transmisji" :steps="steps" @close="emit('close')" /></template>
