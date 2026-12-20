<script setup lang="ts">
import { computed, onBeforeUnmount } from 'vue'
import { settings } from '@/stores'
import { hotCpu, sys, watchSys } from '@/services/studio/sys'

// Nagłówek pulpitu: zużycie procesora, karty graficznej i pamięci (co 2 s); szczegóły w podpowiedzi.
// Kolor: do 70% spokojnie, do 90% uwaga, powyżej — komputer na granicy (transmisja może gubić klatki).
const stop = watchSys()
onBeforeUnmount(stop)
const lvl = (v: number | null) => (v == null ? '' : v >= 90 ? 'lv-bad' : v >= 70 ? 'lv-warn' : 'lv-ok') // nie .warn/.bad — to klasy ogólne (tło, marginesy)
const gb = (mb: number) => (mb / 1024).toLocaleString('pl', { maximumFractionDigits: 1 })
const cells = computed(() => [
  { id: 'cpu', label: 'CPU', v: sys.cpu },
  { id: 'gpu', label: 'GPU', v: sys.gpu },
  { id: 'ram', label: 'RAM', v: sys.ram },
].filter(c => c.v != null))
// spokojnie (wszystko poniżej 70%) — sama zielona kropka „PC”; liczby dopiero, gdy komputer zaczyna się męczyć
const calm = computed(() => !hotCpu() && cells.value.every(c => (c.v ?? 0) < 70))
// programy poza aplikacją, które zajmują procesor (np. przeglądarka z podglądem transmisji) — co zamknąć
const others = computed(() => (sys.top || []).filter(p => p.v >= 2).map(p => p.n + ' ' + p.v + '%').join(', '))
const tip = computed(() => [
  ...(hotCpu() ? ['⚠ Procesor na granicy od kilkunastu sekund — transmisja może gubić klatki. Zamknij inne programy' + (+settings.streamFps > 30 ? '; przy następnej transmisji pomoże 30 kl./s (połowa pracy).' : '.')] : []),
  'Procesor: ' + sys.cpu + '% (ta aplikacja z wysyłką: ' + sys.appCpu + '%)',
  ...(others.value ? ['Inne programy: ' + others.value] : []),
  sys.gpu != null ? 'Karta graficzna: ' + sys.gpu + '% (najbardziej zajęty silnik 3D), koder wideo: ' + (sys.gpuEnc ?? 0) + '%' + (sys.gpuMem ? ', pamięć karty: ' + gb(sys.gpuMem) + ' GB' : '') : 'Karta graficzna: brak liczników Windows',
  'Pamięć: ' + gb(sys.ramUsed) + ' z ' + gb(sys.ramTotal) + ' GB (ta aplikacja: ' + gb(sys.appMem) + ' GB)',
  'Powyżej 90% komputer nie ma zapasu — zamknij inne programy.',
].join('\n'))
</script>

<template>
  <!-- własna podpowiedź: systemowa (title) znikała przy każdym odświeżeniu liczb co 2 s -->
  <span v-if="sys.at" class="sysu" role="status" aria-label="Zużycie komputera" tabindex="0">
    <span v-if="calm" class="sysu-c sysu-calm lv-ok"><i class="sysu-dot"></i><small>PC</small></span>
    <span v-for="c in calm ? [] : cells" :key="c.id" class="sysu-c" :class="lvl(c.v)"><small>{{ c.label }}</small><i :style="{ '--v': c.v + '%' }"></i><b>{{ c.v }}%</b><em v-if="c.id === 'cpu'" class="sysu-hot" :class="{ on: hotCpu() }" :aria-hidden="!hotCpu()" title="Procesor na granicy">!</em></span>
    <span class="sysu-tip" role="tooltip">{{ tip }}</span>
  </span>
</template>
