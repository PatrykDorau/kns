<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { splitVerse } from '@/services/studio/verseSplit'
import { parseRef, passage, refLabel, sup, toSlides } from '@/services/bible'
import BiblePick from '@/components/common/BiblePick.vue'
import BibleSelect from '@/components/common/BibleSelect.vue'
import { bibleNow as book, loadBible, nearestService, settings } from '@/stores'
import { setVerse, studio, verseOff } from '@/services/studio'
import { VERSE_DEFAULT } from '@/services/studio/cards'
import PresetPicker from './PresetPicker.vue'

// Werset na wizji: odnośnik i przekład → slajdy po 1–2 wersety → podgląd → „Na wizję”. Gdy fragment jest już na wizji,
// strzałki przełączają od razu (jak slajdy na rzutniku); „Zdejmij” — od razu.
// fragment z nabożeństwa — tylko gdy to prawdziwy odnośnik (wpis „test” itp. nie straszy błędem na start)
const svcRef = nearestService.value?.passage?.trim() || ''
const refText = ref(parseRef(svcRef) ? svcRef : '')
const per = ref(1), at = ref(0), open = ref(false), ready = ref(false)
onMounted(async () => { await loadBible(); ready.value = true })
onBeforeUnmount(() => setVerse(null)) // schowany panel zdejmuje werset z podglądu, wizja zostaje
// ten sam przekład co na rzutniku; dołączony do aplikacji działa od razu
const parsed = computed(() => parseRef(refText.value))
const verses = computed(() => (parsed.value && book.value ? passage(book.value, parsed.value) : []))
// na boku mieści się więcej, a każdy werset zaczyna się od nowej linii
const look = computed(() => ({ ...VERSE_DEFAULT, ...settings.verseLook }))
const side = computed(() => look.value.place !== 'bottom')
const slides = computed(() => (verses.value.length ? toSlides(parsed.value.book, verses.value, per.value, look.value.place === 'bottom' ? 320 : look.value.place === 'window' ? 500 : 900) : []))
// na dolnym pasie najwyżej trzy linie — dłuższy werset dzieli się na części, każda z tym samym odnośnikiem
const parts = computed(() => slides.value.flatMap(s => { const t = s.verses.map(v => sup(v.verse) + ' ' + v.text).join(side.value ? '\n' : ' '); return (side.value ? [t] : splitVerse(t, look.value.textSize)).map(text => ({ verses: s.verses, text })) }))
const payload = computed(() => {
  const s = parts.value[at.value]
  return s ? { text: s.text, ref: refLabel(parsed.value.book, s.verses), tr: book.value.name, look: look.value } : null
})
const hint = computed(() => {
  if (!refText.value.trim()) return ''
  if (!parsed.value) return '' // słowa — wyniki są na liście pod polem
  return book.value && !verses.value.length ? 'W tym przekładzie nie ma takiego fragmentu.' : ''
})
const onAir = computed(() => !!studio.program.verse)
const emit = defineEmits<{ close: [] }>()
let moved = false
watch([refText, per, book], () => { at.value = 0 })
// wpisane słowa (nie odnośnik) — lista znalezionych wersetów otwiera się sama
watch(refText, t => { if (t.trim().length > 2 && !parseRef(t)) open.value = true })
// podgląd idzie za wyborem; na wizji zmienia się tylko slajd tego samego fragmentu
watch(payload, v => { setVerse(v, !!v && (studio.direct || (onAir.value && moved))); moved = false }, { immediate: true })

function go(d: number) { moved = true; at.value = Math.max(0, Math.min(parts.value.length - 1, at.value + d)) }
</script>

<template>
  <section class="verse-panel" aria-label="Werset na wizji">
    <PresetPicker kind="verse" />
    <div class="verse-row">
      <label class="searchbox"><Icon name="search" /><input v-model="refText" placeholder="J 3,16–21 albo słowa z wersetu" aria-label="Odnośnik albo słowa z wersetu"></label>
      <button class="small" :class="{ on: open }" :aria-expanded="open" title="Księga, rozdział i wersety do kliknięcia" @click="open = !open"><Icon name="book" />{{ open ? 'Zwiń' : 'Przeglądaj' }}</button>
      <BibleSelect v-if="ready" />
      <label class="fld" style="min-width: 128px"><span>Wersetów naraz</span><select v-model.number="per"><option v-for="n in [1, 2, 3, 5]" :key="n" :value="n">{{ n }}</option></select></label>
    </div>
    <p v-if="!ready" class="note">Wczytuję Biblię…</p>
    <p v-if="hint" class="note bad">{{ hint }}</p>
    <blockquote v-if="payload">{{ payload.text }}<cite>{{ payload.ref }} · {{ payload.tr }}</cite></blockquote>
    <div class="verse-row">
      <button class="iconbtn" :disabled="at <= 0" title="Poprzedni" aria-label="Poprzedni werset" @click="go(-1)"><Icon name="left" /></button>
      <small v-if="parts.length" class="muted">{{ at + 1 }} / {{ parts.length }}</small>
      <button class="iconbtn" :disabled="at >= parts.length - 1" title="Następny" aria-label="Następny werset" @click="go(1)"><Icon name="right" /></button>
      <span class="spacer"></span>
      <small v-if="book?.note" class="muted verse-src">{{ book.note }}</small>
      <button class="desk-x" title="Zdejmij werset" aria-label="Zdejmij werset" @click="verseOff(); emit('close')"><Icon name="x" /></button>
    </div>
    <!-- pod strzałkami, żeby przewijanie wersetów było zawsze pod ręką -->
    <BiblePick v-if="ready && open" v-model="refText" class="verse-pick" :book="book" />
  </section>
</template>

<style scoped>
.verse-panel { display: grid; gap: 8px; }
.verse-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.verse-row .searchbox { flex: 1 1 200px; }
.verse-row .searchbox input { border: 0; background: transparent; box-shadow: none; }
.verse-row select { max-width: 220px; }
blockquote { margin: 0; padding: 8px 12px; border-left: 3px solid var(--accent); font-size: 15px; line-height: 1.45; }
.verse-pick { max-height: 300px; overflow-y: auto; padding: 10px; border: 1px solid var(--line); border-radius: 12px; }
.verse-src { font-size: 11px; }
cite { display: block; margin-top: 4px; color: var(--muted); font-size: 12px; font-style: normal; }
</style>
