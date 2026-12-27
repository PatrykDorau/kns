<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { parseRef, passage, refLabel, toSlides } from '@/services/bible'
import BiblePick from '@/components/common/BiblePick.vue'
import BibleSelect from '@/components/common/BibleSelect.vue'
import { activeService, addPassage, bibleNow as book, bibleOpen, goLive, loadBible, nearestService, output, settings } from '@/stores'

// Biblia na rzutniku. Jedno pole na wszystko: odnośnik („J 3,16–21”) albo słowa z wersetu. Bez wpisywania: księga → rozdział →
// wersety. Po prawej od razu slajdy. „Dodaj” — do Biblioteki, „Pokaż teraz” — od razu na ekran w sali.
const refText = ref(''), error = ref(''), loading = ref(true), input = ref<HTMLInputElement | null>(null)
const perSlide = computed({ get: () => settings.biblePer || 2, set: v => { settings.biblePer = v } })
onMounted(async () => { await loadBible(); loading.value = false; await nextTick(); input.value?.focus() })

const servicePassage = computed(() => (activeService.value || nearestService.value)?.passage?.trim() || '')
const parsed = computed(() => parseRef(refText.value))
const verses = computed(() => (parsed.value && book.value ? passage(book.value, parsed.value) : []))
const slides = computed(() => (verses.value.length ? toSlides(parsed.value.book, verses.value, perSlide.value) : []))
async function add(show = false) {
  const res = addPassage(refText.value, perSlide.value, null, book.value)
  if (res.error) { error.value = res.error; return }
  bibleOpen.value = false
  if (show) { await nextTick(); goLive() }
}
</script>

<template>
  <div class="overlay" @click.self="bibleOpen = false" @keydown.esc.stop="bibleOpen = false">
    <div class="modal bb" role="dialog" aria-modal="true" aria-label="Biblia">
      <div class="modal-head">
        <h3>Biblia</h3>
        <BibleSelect v-if="!loading" class="bb-ver" />
        <span class="spacer"></span>
        <button class="iconbtn" aria-label="Zamknij" @click="bibleOpen = false"><Icon name="x" /></button>
      </div>

      <label class="searchbox bb-find"><Icon name="search" /><input ref="input" v-model="refText" type="text" placeholder="J 3,16–21 albo słowa, np. „niczego mi nie zabraknie”" aria-label="Odnośnik albo słowa z wersetu" @keydown.enter="slides.length && add()"><button v-if="refText" class="iconbtn" aria-label="Wyczyść" @click="refText = ''; input?.focus()"><Icon name="x" /></button></label>
      <button v-if="servicePassage && servicePassage !== refText" class="small bb-svc" @click="refText = servicePassage"><Icon name="calendar" />Z nabożeństwa: {{ servicePassage }}</button>

      <p v-if="loading" class="note">Wczytuję…</p>
      <div v-else class="bb-body">
        <BiblePick v-model="refText" class="bb-left" :book="book" />
        <div class="bb-right">
          <div class="bb-rh"><h4>{{ slides.length ? refLabel(parsed.book, verses) + ' · slajdów: ' + slides.length : 'Slajdy' }}</h4>
            <span class="seg" role="group" aria-label="Wersetów na slajd"><button v-for="n in 3" :key="n" :class="{ on: perSlide === n }" :aria-pressed="perSlide === n" :title="n === 1 ? '1 werset na slajd' : n + ' wersety na slajd'" @click="perSlide = n">{{ n }}</button></span></div>
          <ol v-if="slides.length" class="bible-slides"><li v-for="(s, i) in slides" :key="i"><span class="bnum">{{ i + 1 }}</span><span>{{ s.text }}</span></li></ol>
          <p v-else class="empty">Wybierz fragment. Kliknij pierwszy i ostatni werset albo wpisz odnośnik.</p>
        </div>
      </div>
      <p v-if="error" class="note bad">{{ error }}</p>

      <div class="modal-foot">
        <span class="note bb-src">{{ book?.note || '' }}</span><span class="spacer"></span>
        <button :disabled="!slides.length" @click="add()"><Icon name="plus" />Dodaj do Biblioteki</button>
        <button class="primary" :disabled="!slides.length || !output.open" :title="output.open ? 'Dodaje i od razu pokazuje pierwszy slajd' : 'Najpierw włącz rzutnik'" @click="add(true)"><Icon name="monitor" />Pokaż teraz</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.bb { width: min(1080px, 100%); height: min(760px, calc(100vh - 32px)); display: flex; flex-direction: column; gap: 10px; }
.bb .bb-ver { width: 320px; margin: 4px 0 0 8px !important; }
.bb-find { margin: 0; } .bb-find input { font-size: 17px; height: 44px; }
.bb-svc { align-self: flex-start; }
.bb-body { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); gap: 18px; }
.bb-left, .bb-right { min-height: 0; overflow-y: auto; }
.bb-right { display: flex; flex-direction: column; padding-left: 18px; border-left: 1px solid var(--line); }
.bb h4 { margin: 4px 0 8px; font-size: 13px; color: var(--muted); }
.bb-rh { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.bb-right .bible-slides { flex: 1; margin: 6px 0; } .bb-right .bible-slides li { font-size: 14px; }
.bb-src { font-size: 12px; }
@media (max-width: 820px) { .bb-body { grid-template-columns: 1fr; overflow-y: auto; } .bb-left, .bb-right { overflow: visible; } .bb-right { padding: 0; border: 0; } }
</style>
