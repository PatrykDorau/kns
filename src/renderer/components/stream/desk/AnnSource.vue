<script setup lang="ts">
import { computed } from 'vue'
import { itemById, items, label, settings } from '@/stores'
import { mediaKind } from '@/composables/stream/useStudioMedia'

// Co pokazuje plansza w miejscu ogłoszeń: ogłoszenia z aplikacji albo materiał z Biblioteki Streamu (zdjęcie, film,
// prezentacja, napis).
// - look (preset Odliczania / Życia kościoła): tylko ten preset; puste — jak ustawienie ogólne
// - scene="loop": pętla ogłoszeń (scena Materiał, okienko); puste — jak ogólne
// - scene="all": ustawienie ogólne (zakładka „Ogłoszenia”)
const props = defineProps<{ scene: 'all' | 'loop'; text?: string; look?: { annSrc?: string } }>()
const list = computed(() => items.value.filter(it => it.lib === 'stream' && !it.hidden && !it.missing && ['image', 'video', 'text', 'scene'].includes(it.type)))
const ok = (id?: string) => (id && (id === 'app' || itemById(id)) ? id : '')
const general = computed(() => { const it = settings.annSource && itemById(settings.annSource); return it ? label(it) : 'ogłoszenia z aplikacji' })
const src = computed({
  get: () => (props.look ? ok(props.look.annSrc) : props.scene === 'loop' ? ok(settings.annSourceBy?.loop) : ok(settings.annSource)),
  set: v => {
    if (props.look) props.look.annSrc = v || undefined
    else if (props.scene === 'loop') settings.annSourceBy = { ...(settings.annSourceBy || {}), loop: v }
    else settings.annSource = v
  },
})
</script>

<template>
  <label class="desk-ann-src" :title="look ? 'Tylko w tym presecie. Ustawienie dla wszystkich — zakładka „Ogłoszenia” pod pulpitem.' : 'Zdjęcie, film (gra z dźwiękiem, gdy scena jest na wizji), prezentacja (slajdy zmieniają się same, jeśli ma „automatycznie”) albo napis z Biblioteki Streamu'">
    <span>{{ text || (look ? 'Zamiast ogłoszeń (ten preset):' : 'Zamiast ogłoszeń:') }}</span>
    <select v-model="src" aria-label="Co pokazać w miejscu ogłoszeń">
      <option v-if="look || scene === 'loop'" value="">jak ogólne ({{ general }})</option>
      <option :value="look || scene === 'loop' ? 'app' : ''">ogłoszenia z aplikacji</option>
      <option v-for="it in list" :key="it.id" :value="it.id">{{ label(it) }} ({{ mediaKind(it) }})</option>
    </select>
  </label>
</template>
