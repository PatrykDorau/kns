<script setup lang="ts">
import { computed, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { itemById, label, settings, uid } from '@/stores'
import { showSlide, studio, upcomingService } from '@/services/studio'
import { ANN_SCENES, annSource, cardPic, currentSpeaker, hasSermon, moveSlide, setCardPic } from '@/services/studio/cards'
import PhotoPicker from './PhotoPicker.vue'
import AnnSource from './AnnSource.vue'

// Zakładka „Ogłoszenia”: pętla ogłoszeń w odliczaniu — które są w pętli, co ile sekund, pokaż teraz.
const props = defineProps<{ slides: { id: string; title: string; image?: string; text?: string; service?: boolean; sermon?: boolean; own?: boolean }[] }>()
function toggleSlide(id: string) { const h = new Set(settings.studioHidden || []); h.has(id) ? h.delete(id) : h.add(id); settings.studioHidden = [...h] }
// własne ogłoszenia: grafika albo tekst, tylko na transmisję
const writing = ref(false), newTitle = ref(''), newText = ref('')
const extra = (x: { title: string; pic?: string; text?: string }) => { settings.studioExtra = [...(settings.studioExtra || []), { id: 'x' + uid(), ...x }] }
function addText() { extra({ title: newTitle.value.trim(), text: newText.value.trim() }); newTitle.value = ''; newText.value = ''; writing.value = false }
function dropExtra(id: string) { settings.studioExtra = (settings.studioExtra || []).filter(x => x.id !== id) }
// sceny, które zamiast ogłoszeń pokazują materiał z Biblioteki (wybór przy scenie i w Bibliotece)
const replaced = computed(() => ANN_SCENES.map(([k, name]) => ({ k, name, id: annSource(k) })).filter(r => r.id).map(r => ({ ...r, what: label(itemById(r.id)) })))
function backToAnn() {
  settings.annSourceBy = {}; settings.annSource = ''
  for (const p of settings.studioPresets || []) if (p.data?.annSrc) delete p.data.annSrc
  for (const k of ['cdLook', 'lifeLook'] as const) if (settings[k]?.annSrc) { const l = { ...settings[k] }; delete l.annSrc; settings[k] = l }
}
// przeciąganie kafelków i strzałki
const dragged = ref(''), over = ref('')
function drop(to: string) { if (dragged.value) moveSlide(dragged.value, to); dragged.value = ''; over.value = '' }
function step(id: string, by: number) { const i = props.slides.findIndex(x => x.id === id), to = props.slides[i + by]; if (to) moveSlide(id, to.id) }
</script>

<template>
  <p v-if="replaced.length" class="desk-help" role="status">Z Biblioteki zamiast ogłoszeń: <template v-for="(r, i) in replaced" :key="r.k">{{ i ? ' · ' : '' }}{{ r.name }} — <b>{{ r.what }}</b></template>. <button class="small" @click="backToAnn">Wróć do ogłoszeń wszędzie</button></p>
  <div class="desk-slide-bar">
    <AnnSource scene="all" text="Zamiast ogłoszeń (wszystkie sceny)" />
    <label class="fld"><span>Zmiana co</span><select v-model.number="settings.studioSlideSec"><option v-for="v in [5, 8, 10, 15, 20]" :key="v" :value="v">{{ v }} s</option></select></label>
    <span class="desk-slide-info" tabindex="0" role="note" aria-label="Jak działa pętla ogłoszeń" title="Kliknij grafikę — pokaże się teraz. Oko — w pętli albo pominięte. Przeciągnij kafelek, żeby zmienić kolejność.
Pętla gra w Odliczaniu i na scenie Materiał (Biblioteka → „Ogłoszenia w pętli” → Na ekran). Pętla „Ogłoszenia — grafiki” z Rzutnika to osobna kopia.
Są tu tylko ogłoszenia „dla wszystkich” z „Pokaż na nabożeństwie” — dodasz je albo wyłączysz w Ogłoszeniach. Lista zmienia się sama."><Icon name="info" /></span>
  </div>
  <div class="desk-slide-add">
    <PhotoPicker text="Dodaj grafikę…" @pick="(pic, title) => extra({ title, pic })" />
    <button class="small" :class="{ on: writing }" :aria-expanded="writing" @click="writing = !writing"><Icon name="text" />Dodaj tekst</button>
  </div>
  <div v-if="currentSpeaker()" class="desk-slide-add">
    <small class="muted">Zdjęcie na kartę kazania: {{ currentSpeaker() }}</small>
    <PhotoPicker :model-value="cardPic(currentSpeaker())" @update:model-value="setCardPic(currentSpeaker(), $event)" />
    <button v-if="cardPic(currentSpeaker())" class="small" @click="setCardPic(currentSpeaker(), '')">Bez zdjęcia</button>
  </div>
  <form v-if="writing" class="desk-slide-form" @submit.prevent="addText">
    <label class="fld"><span>Tytuł</span><input v-model="newTitle" placeholder="Tytuł" maxlength="80"></label>
    <label class="fld"><span>Treść (opcjonalnie)</span><input v-model="newText" placeholder="Treść (opcjonalnie)" maxlength="240"></label>
    <button class="primary small" :disabled="!newTitle.trim()">Dodaj</button>
  </form>
  <div class="desk-slide-grid">
    <div v-for="sl in slides" :key="sl.id" class="desk-slide" :class="{ off: studio.hidden.includes(sl.id), now: studio.slideId === sl.id && !studio.hidden.includes(sl.id), over: over === sl.id && dragged !== sl.id }"
         draggable="true" @dragstart="dragged = sl.id" @dragover.prevent="over = sl.id" @dragleave="over === sl.id && (over = '')" @drop.prevent="drop(sl.id)" @dragend="dragged = ''; over = ''">
      <button class="desk-slide-pic" :disabled="studio.hidden.includes(sl.id) || (sl.sermon && !hasSermon())" :title="sl.sermon && !hasSermon() ? 'W planie nabożeństwa nie ma kazania ani mówcy' : 'Pokaż teraz: ' + sl.title" @click="showSlide(sl.id)">
        <img v-if="sl.image" :src="sl.image" alt="" loading="lazy">
        <span v-else class="desk-slide-txt"><b>{{ sl.title }}</b><small v-if="sl.text">{{ sl.text }}</small><small v-if="sl.sermon">{{ !hasSermon() ? '⚠ brak kazania i mówcy — uzupełnij w Organizacji' : cardPic(currentSpeaker()) ? 'tytuł, fragment i zdjęcie kaznodziei' : '⚠ bez zdjęcia: ' + (currentSpeaker() || 'brak mówcy') + ' — dodaj powyżej' }}</small><small v-if="sl.service">{{ upcomingService() ? 'data, miejsce i kazanie' : '⚠ brak zaplanowanego — uzupełnij w Organizacji' }}</small></span>
        <em v-if="studio.slideId === sl.id && !studio.hidden.includes(sl.id)">TERAZ</em>
      </button>
      <span class="desk-slide-name" :title="sl.title">{{ sl.title }}</span>
      <button class="desk-slide-eye" title="Wcześniej" :aria-label="'Wcześniej: ' + sl.title" @click="step(sl.id, -1)"><Icon name="left" /></button>
      <button class="desk-slide-eye" title="Później" :aria-label="'Później: ' + sl.title" @click="step(sl.id, 1)"><Icon name="right" /></button>
      <button v-if="sl.own" class="desk-slide-eye" title="Usuń to ogłoszenie" :aria-label="'Usuń: ' + sl.title" @click="dropExtra(sl.id)"><Icon name="x" /></button>
      <button class="desk-slide-eye" :title="studio.hidden.includes(sl.id) ? 'Włącz do pętli' : 'Pomiń w pętli'" :aria-label="studio.hidden.includes(sl.id) ? 'Włącz do pętli' : 'Pomiń w pętli'" @click="toggleSlide(sl.id)"><Icon :name="studio.hidden.includes(sl.id) ? 'eyeoff' : 'eye'" /></button>
    </div>
  </div>
</template>

<style scoped>
.desk-slide-info { display: inline-flex; align-items: center; color: var(--muted); cursor: help; }
.desk-slide-info:hover, .desk-slide-info:focus { color: var(--text); }
.desk-slide-info :deep(svg) { width: 16px; height: 16px; }
</style>
