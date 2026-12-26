<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Icon from './Icon.vue'
import { BOOKS, findBook, parseRef, passage, searchVerses } from '@/services/bible'

// Wybieranie fragmentu bez znajomości odnośnika: księga → rozdział → wersety (pierwszy i ostatni klik), a gdy w polu są
// zwykłe słowa — wersety, w których występują. Wspólne dla Rzutnika (okno Biblii) i Streamu (nakładka „Werset”).
const props = defineProps<{ book: any }>()
const model = defineModel<string>({ required: true }) // odnośnik albo szukane słowa
const parsed = computed(() => parseRef(model.value))
const verses = computed(() => (parsed.value && props.book ? passage(props.book, parsed.value) : []))
const hits = computed(() => (parsed.value ? [] : searchVerses(props.book, model.value)))

// przeglądanie: księga i rozdział z pola (sama nazwa księgi też wystarcza) albo kliknięte
const bookNo = ref(-1), chapter = ref(0)
watch(model, t => {
  t = t || ''
  const p = parseRef(t)
  if (p) { bookNo.value = p.book; chapter.value = p.parts[0].chapter; return }
  const b = findBook(t)
  if (b >= 0) { bookNo.value = b; chapter.value = 0 } else if (!t.trim()) { bookNo.value = -1; chapter.value = 0 }
}, { immediate: true })
const chapters = computed(() => props.book?.books.find(b => b.index === bookNo.value)?.chapters || [])
const chapterVerses = computed<{ n: number, t: string }[]>(() => (chapters.value[chapter.value - 1] || []).map((t: string, i: number) => ({ n: i + 1, t })))
const chosen = computed(() => new Set(verses.value.filter(v => v.chapter === chapter.value).map(v => v.verse)))
const whole = computed(() => /^\s*\S.*\d\s*$/.test(model.value) && !/[,:]/.test(model.value))
function openChapter(n: number) { chapter.value = n; model.value = BOOKS[bookNo.value][0] + ' ' + n }
// pierwszy klik — werset, drugi — do tego miejsca; klik po zaznaczeniu zakresu zaczyna od nowa
let from = 0
function tapVerse(n: number) {
  const head = BOOKS[bookNo.value][0] + ' ' + chapter.value + ','
  if (!whole.value && from && chosen.value.size === 1 && n !== from) { model.value = head + Math.min(from, n) + '–' + Math.max(from, n); from = 0; return }
  from = n; model.value = head + n
}
const hint = computed(() => (parsed.value && !verses.value.length ? 'W tym przekładzie nie ma takiego fragmentu.' : !parsed.value && bookNo.value < 0 && model.value.trim().length > 2 && !hits.value.length ? 'Nic nie znalazłem. Wpisz odnośnik, np. J 3,16, albo słowa z wersetu.' : ''))
</script>

<template>
  <div>
  <p v-if="hint" class="note bad">{{ hint }}</p>
  <ul v-if="hits.length && bookNo < 0" class="bb-hits"><li v-for="h in hits" :key="h.ref"><button @click="model = h.ref"><b>{{ h.ref }}</b><span>{{ h.text }}</span></button></li></ul>
  <template v-else-if="bookNo < 0">
    <h4>Stary Testament</h4>
    <div class="bb-books"><button v-for="(b, i) in BOOKS.slice(0, 39)" :key="b[0]" :title="b[1]" @click="bookNo = i; chapter = 0">{{ b[0] }}</button></div>
    <h4>Nowy Testament</h4>
    <div class="bb-books"><button v-for="(b, i) in BOOKS.slice(39)" :key="b[0]" :title="b[1]" @click="bookNo = i + 39; chapter = 0">{{ b[0] }}</button></div>
  </template>
  <template v-else>
    <div class="bb-crumb"><button class="small" @click="model = ''; bookNo = -1; chapter = 0"><Icon name="left" />Księgi</button><button v-if="chapter" class="small" @click="chapter = 0">{{ BOOKS[bookNo][0] }}: rozdziały</button><b>{{ BOOKS[bookNo][0] }}{{ chapter ? ' ' + chapter : '' }}</b></div>
    <div v-if="!chapter" class="bb-books nums"><button v-for="n in chapters.length" :key="n" @click="openChapter(+n)">{{ n }}</button></div>
    <ol v-else class="bb-verses"><li v-for="v in chapterVerses" :key="v.n"><button :class="{ on: chosen.has(v.n) && !whole }" :aria-pressed="chosen.has(v.n) && !whole" @click="tapVerse(v.n)"><sup>{{ v.n }}</sup>{{ v.t }}</button></li></ol>
  </template>
  </div>
</template>

<style scoped>
h4 { margin: 4px 0 8px; font-size: 13px; color: var(--muted); }
.bb-books { display: grid; grid-template-columns: repeat(auto-fill, minmax(62px, 1fr)); gap: 6px; margin-bottom: 14px; }
.bb-books button { height: 38px; padding: 0; border-radius: 9px; background: var(--panel2); font-weight: 600; }
.bb-books button:hover { background: var(--panel3); }
.bb-books.nums { grid-template-columns: repeat(auto-fill, minmax(48px, 1fr)); }
.bb-crumb { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; gap: 8px; padding: 0 0 10px; background: var(--panel); } .bb-crumb b { margin-left: auto; font-size: 16px; }
.bb-verses, .bb-hits { display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; }
.bb-verses button, .bb-hits button { display: block; width: 100%; height: auto; padding: 7px 10px; border: 0; border-radius: 9px; background: transparent; text-align: left; font-size: 14px; font-weight: 400; line-height: 1.5; white-space: normal; }
.bb-verses button:hover, .bb-hits button:hover { background: var(--panel2); }
.bb-verses button.on { background: color-mix(in srgb, var(--accent) 22%, var(--panel)); }
.bb-verses sup { margin-right: 6px; color: var(--accent); font-weight: 700; }
.bb-hits b { display: block; color: var(--accent); font-size: 13px; }
</style>
