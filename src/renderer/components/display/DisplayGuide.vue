<script setup lang="ts">
import { computed } from 'vue'
import Guide, { type GuideStep } from '@/components/common/Guide.vue'
import { activeService, displayId, displays, goLive, hidden, items, liveId, nearestService, output, prettyDate, selected, selectedId, serviceList, serviceModal, tab, toggleOutput } from '@/stores'

// Rzutnik → „Krok po kroku”: tylko podstawy — rzutnik, nabożeństwo, wyświetlanie, próbny slajd.
const emit = defineEmits<{ close: [], settings: [tab: string] }>()

const steps = computed<GuideStep[]>(() => {
  const svc = activeService.value, near = nearestService.value, two = displays.value.length > 1
  const right = !!svc && (!near || svc.id === near.id)
  const files = (svc?.files || []).filter(f => !items.value.some(i => i.source === svc.id + ':' + f.key))
  const list = serviceList.value, noText = list.filter(e => !e.song.text?.trim())
  const target = displays.value.find(d => d.id === displayId.value)
  const onWall = output.value.open && !!liveId.value && !hidden.value
  return [
    { id: 'screen', title: 'Podłącz rzutnik', state: two ? 'ok' : 'bad', target: ['header .screen', 'p.warn'],
      info: two ? 'Laptop widzi rzutnik' : 'Laptop widzi tylko jeden ekran',
      text: ['Podłącz do laptopa zasilacz i kabel HDMI. Włącz rzutnik pilotem.', 'Naciśnij Win + P i wybierz „Rozszerz”.'],
      act: two ? undefined : { label: 'Pomoc w połączeniu z rzutnikiem', run: () => emit('settings', 'proj') } },
    { id: 'plan', title: 'Wczytaj nabożeństwo', state: !right || files.length ? 'wait' : noText.length ? 'bad' : 'ok', target: ['.svc-modal .svc-list', '.svc-line'], enter: () => { tab.value = 'songs' },
      info: !svc ? 'Nie wczytano nabożeństwa' : !right ? 'Wczytane: ' + prettyDate(svc.date) + '. To nie jest najbliższe nabożeństwo' : files.length ? 'Niewczytane pliki z planu: ' + files.length : noText.length ? 'Bez tekstu: ' + noText.map(e => e.song.title).join(', ') : 'Wczytane: ' + prettyDate(svc.date) + '. Pieśni: ' + list.length,
      text: ['Przy dzisiejszym nabożeństwie kliknij „Wczytaj wszystko”. Pieśni i pliki pojawią się same.', 'Sprawdź, czy lista pieśni zgadza się z tym, co zagra zespół.'],
      act: right && !files.length ? undefined : { label: 'Otwórz listę nabożeństw', run: () => { serviceModal.value = true } } },
    { id: 'start', title: 'Rozpocznij wyświetlanie', target: ['header .power'], enter: () => { serviceModal.value = false },
      state: output.value.open && (output.value.fullscreen || !two) ? 'ok' : 'wait',
      info: output.value.open ? (output.value.fullscreen ? 'Wyświetlanie włączone' : 'Obraz jest w zwykłym oknie, a nie na rzutniku') : output.value.waiting ? 'Czekam, aż rzutnik się podłączy' : two && target?.current ? 'W „Wyświetlaj na” wybrany jest ten laptop — zmień na rzutnik' : 'Wyświetlanie jeszcze nie ruszyło',
      text: ['U góry w „Wyświetlaj na” wybierz rzutnik i kliknij „Rozpocznij wyświetlanie”.'],
      tip: 'Na rzutniku nic się jeszcze nie pokaże. Każdą pieśń, zdjęcie czy film włączasz osobno przyciskiem „Wyświetl”.',
      act: output.value.open || output.value.waiting ? undefined : { label: 'Rozpocznij wyświetlanie', run: () => { toggleOutput() } } },
    { id: 'test', title: 'Pokaż próbny slajd', once: true, target: ['.center .go'], state: onWall ? 'ok' : 'wait',
      info: onWall ? 'Slajd jest na rzutniku' : 'Na rzutniku nic jeszcze nie widać',
      text: ['Kliknij pieśń po lewej, potem „Wyświetl”.', 'Sprawdź z końca sali, czy tekst jest ostry i cały się mieści.'],
      act: list.length && !onWall ? { label: 'Wyświetl pierwszą pieśń', run: () => { tab.value = 'songs'; hidden.value = false; selectedId.value = selected.value?.type === 'song' ? selectedId.value : list[0].song.id; setTimeout(goLive, 50) } } : undefined },
    { id: 'go', title: 'Pamiętaj w trakcie', state: '', target: ['.center .keys'],
      text: ['Strzałki → i ← zmieniają slajd.', 'H chowa obraz i pokazuje go z powrotem, na przykład po pieśni.', 'Będzie film? Puść go wcześniej i sprawdź, czy słychać dźwięk.', 'Na końcu kliknij „Zakończ wyświetlanie” i wyłącz rzutnik pilotem.'] },
  ]
})
</script>

<template><Guide id="display" title="Przygotowanie rzutnika" :steps="steps" @close="emit('close')" /></template>
