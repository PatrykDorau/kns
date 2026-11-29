<script setup lang="ts">
import { computed } from 'vue'
import { itemById, items, label, settings } from '@/stores'
import { ANN_SCENES, annKey } from '@/services/studio/cards'
import { mediaKind } from '@/composables/stream/useStudioMedia'

// Co pokazuje ta scena w miejscu ogłoszeń: ogłoszenia z aplikacji albo materiał z Biblioteki Streamu (zdjęcie, film,
// prezentacja, napis) — osobno dla Odliczania, Życia kościoła i pętli ogłoszeń. Działa od razu (także na wizji).
const props = defineProps<{ scene: string; text?: string }>()
const key = computed(() => annKey(props.scene))
const list = computed(() => items.value.filter(it => it.lib === 'stream' && !it.hidden && !it.missing && ['image', 'video', 'text', 'scene'].includes(it.type)))
const src = computed({
  get: () => { const by = settings.annSourceBy, id = by && key.value in by ? by[key.value] : settings.annSource; return id && itemById(id) ? id : '' },
  set: v => {
    // pierwszy wybór osobno: dotychczasowy wspólny materiał zostaje na pozostałych scenach
    const by = { ...(settings.annSourceBy || Object.fromEntries(ANN_SCENES.map(([k]) => [k, settings.annSource || '']))) }
    by[key.value] = v
    settings.annSourceBy = by
    settings.annSource = ''
  },
})
</script>

<template>
  <label class="desk-ann-src" title="Zamiast ogłoszeń: zdjęcie, film (gra z dźwiękiem, gdy scena jest na wizji), prezentacja (slajdy zmieniają się same, jeśli ma „automatycznie”) albo napis z Biblioteki Streamu">
    <span>{{ text || 'Zamiast ogłoszeń:' }}</span>
    <select v-model="src" :aria-label="'Co pokazuje scena ' + (ANN_SCENES.find(s => s[0] === key)?.[1] || '') + ' w miejscu ogłoszeń'">
      <option value="">ogłoszenia z aplikacji</option>
      <option v-for="it in list" :key="it.id" :value="it.id">{{ label(it) }} ({{ mediaKind(it) }})</option>
    </select>
  </label>
</template>
