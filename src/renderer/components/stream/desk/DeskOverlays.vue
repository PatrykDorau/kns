<script setup lang="ts">
import { computed, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import Thumb from '@/components/common/Thumb.vue'
import { label, settings } from '@/stores'
import { OVERLAYS, addPip, pipsPending, pipsToProgram, previewOverlay, removePip, setEndOverlay, toggleMusicTag, setLowerThird, setOverlayMode, setPipBox, setPrayer, setQr, studio, toggleLyrics } from '@/services/studio'
import { answerLive, confirmLive, ovlAsk } from '@/composables/stream/ovlAsk'
import { CORNERS, useDesk } from '@/composables/stream/useStreamDesk'
import { mediaKind } from '@/composables/stream/useStudioMedia'
import PresetPicker from './PresetPicker.vue'
import QrPanel from './QrPanel.vue'
import VersePanel from './VersePanel.vue'

// Nakładki: zawsze pod ręką (napisy, pasek mówcy, modlitwa, PIP z materiałem, grafika na cały kadr, PIP z kamerą, baner).
// Napis na cały kadr — od razu na wizję, po potwierdzeniu; wyłączenie — od razu.
// Pasek mówcy, modlitwa i baner — pod przyciskiem wybór presetu i własne „Na wizję”; wyłączenie — od razu.
// PIP (kamera, materiał) — najpierw na podgląd (zielony), na wizję przyciskiem „Na wizję” przy PIP (z potwierdzeniem).
// Na wizji — czerwone z kropką. Napisy pieśni — od razu, bez pytania.
const { pvOver, pgOver, mediaList, deskTab, pipSources } = useDesk()
// każda nakładka tylko na scenach, na których ją widać (PIP z kamerą — na każdej poza Kamerą)
const on = (k: keyof typeof OVERLAYS) => OVERLAYS[k].includes(studio.preview.scene)
const air = (k: keyof typeof OVERLAYS) => OVERLAYS[k].includes(studio.program.scene)
const anyOverlay = computed(() => Object.keys(OVERLAYS).some(k => on(k as keyof typeof OVERLAYS)))
const pvFullOvl = computed(() => studio.preview.ovl === 'full' ? pvOver.value : null)
const pgFullOvl = computed(() => studio.program.ovl === 'full' && air('media') ? pgOver.value : null)
// włącz (z pytaniem) / wyłącz (od razu)
// włączona (na wizji albo czeka na podglądzie) — wyłącz od razu; inaczej: na podgląd + pytanie „Wysłać na wizję?”
function flip(now: boolean, what: string, set: (v: boolean) => void, key: 'lowerThird' | 'prayer' | 'endOvl') {
  if (now) { if (ovlAsk.value?.what === what) ovlAsk.value = null; set(false); return }
  previewOverlay(key, true)
  confirmLive(what, () => set(true), () => previewOverlay(key, false))
}
// nakładka z presetami: włączenie otwiera wybór na podglądzie, wyłączenie zdejmuje od razu
function toggleOverlay(now: boolean, set: (v: boolean) => void, key: 'lowerThird' | 'prayer' | 'endOvl') { if (now) set(false); else if (studio.direct) set(true); else previewOverlay(key, true) }
const verseOpen = ref(false)
const ltOn = computed(() => studio.program.lowerThird || studio.preview.lowerThird)
const prOn = computed(() => !!(studio.program.prayer || studio.preview.prayer))
const qrOn = computed(() => !!(studio.program.qr || studio.preview.qr))
const bnOn = computed(() => !!(studio.program.endOvl || studio.preview.endOvl))
// Okienka PIP (lista): dodawanie z jednego wyboru, każde ze swoim źródłem, rogiem i wielkością
const pvPips = computed(() => studio.preview.pips || [])
const pgPips = computed(() => (studio.program.pips || []))
const SIZES = ['small', 'medium', 'large'], SIZE_NAME: Record<string, string> = { small: 'małe', medium: 'średnie', large: 'duże' }
const nextSize = (v: string) => SIZES[(SIZES.indexOf(v || 'small') + 1) % SIZES.length]
// „Więcej”: Modlitwa, PIP, Baner i Kod QR schowane za przyciskiem — włączona (na podglądzie albo wizji) zostaje widoczna
const more = computed(() => !!settings.ovlMore)
const showPr = computed(() => more.value || prOn.value)
const showPip = computed(() => more.value || pvPips.value.length > 0 || pgPips.value.length > 0)
const showBn = computed(() => more.value || bnOn.value)
const showQr = computed(() => more.value || qrOn.value)
const hidden = computed(() => [on('prayer') && !showPr.value, on('pips') && !showPip.value, on('end') && !showBn.value, on('qr') && !showQr.value].filter(Boolean).length)
function addPick(e: Event) { const el = e.target as HTMLSelectElement, v = el.value; el.value = ''; if (v) addPip(v) }
</script>

<template>
  <div v-if="anyOverlay" class="desk-ovl">
    <small class="desk-lbl">Nakładki</small>
    <span v-if="ovlAsk" class="ovl-ask" role="alertdialog" aria-label="Potwierdź"><Icon name="info" /><span>Na podglądzie: <b>{{ ovlAsk.what }}</b> — dopasuj i wyślij na wizję?</span><button class="primary small" @click="answerLive(true)">Tak, na wizję</button><button class="small" @click="answerLive(false)">Nie</button></span>
    <button v-if="on('musicTag')" class="ovl-btn" :class="{ live: studio.program.musicTag, on: studio.program.musicTag }" :aria-pressed="!!studio.program.musicTag"
            title="Plakietka z tytułem i wykonawcą (i kodem QR, gdy utwór ma link) — od razu na wizji, widać ją tylko, gdy gra podkład" @click="toggleMusicTag"><Icon name="music" />Teraz gra</button>
    <button v-if="on('lyrics')" class="ovl-btn" :class="{ live: studio.program.lyricsOn && air('lyrics'), on: studio.program.lyricsOn }" :aria-pressed="studio.program.lyricsOn"
            title="Napisy pieśni — włączają się i wyłączają od razu na wizji (Kamera, Rzutnik, Materiał)" @click="toggleLyrics"><Icon name="music" />Napisy</button>
    <button v-if="on('lowerThird')" class="ovl-btn" :class="{ on: studio.preview.lowerThird, live: studio.program.lowerThird && air('lowerThird') }" :aria-pressed="studio.preview.lowerThird"
            title="Pasek z mówcą — wybierz preset i wyślij na wizję; wyłączenie od razu" @click="toggleOverlay(ltOn, setLowerThird, 'lowerThird')"><Icon name="text" />Pasek mówcy</button>
    <button v-if="on('verse')" class="ovl-btn" :class="{ on: verseOpen, live: studio.program.verse && air('verse') }" :aria-pressed="verseOpen"
            title="Fragment Biblii na dolnym pasie obrazu — wybierz odnośnik i wyślij na wizję" @click="verseOpen = !verseOpen"><Icon name="book" />Werset</button>
    <button v-if="on('prayer') && showPr" class="ovl-btn" :class="{ on: studio.preview.prayer, live: studio.program.prayer && air('prayer') }" :aria-pressed="!!studio.preview.prayer"
            title="Czas modlitwy: napis u dołu obrazu — wybierz preset i wyślij na wizję; wyłączenie od razu" @click="toggleOverlay(prOn, setPrayer, 'prayer')"><Icon name="heart" />Modlitwa</button>
    <!-- Okienka PIP: kamera, rzutnik, ogłoszenia albo materiał — kilka naraz, każde w swoim rogu; „Na wizję” — wszystkie razem -->
    <span v-if="on('pips') && showPip" class="desk-ovl-media desk-pips" :class="{ on: pvPips.length, live: pgPips.length }">
      <Icon name="layers" /><b class="desk-ovl-tag">PIP</b>
      <span v-for="p in pvPips" :key="p.id" class="desk-pip-row">
        <select :value="p.src" aria-label="Źródło okienka" @change="setPipBox(p.id, { src: ($event.target as HTMLSelectElement).value })">
          <option v-for="[id, n] in pipSources" :key="id" :value="id">{{ n }}</option>
        </select>
        <button v-for="[id, arrow, lbl] in CORNERS" :key="id" class="desk-corner" :class="{ on: p.corner === id }" :title="lbl" :aria-label="lbl" @click="setPipBox(p.id, { corner: id })">{{ arrow }}</button>
        <button class="desk-corner" :title="'Wielkość okienka: ' + SIZE_NAME[p.size] + ' (klik: następna)'" @click="setPipBox(p.id, { size: nextSize(p.size) })">{{ (p.size || 'small')[0].toUpperCase() }}</button>
        <button class="desk-x" title="Zdejmij to okienko (od razu, także z wizji)" aria-label="Zdejmij okienko" @click="removePip(p.id)"><Icon name="x" /></button>
      </span>
      <select class="desk-pip-add" value="" aria-label="Dodaj okienko PIP" @change="addPick($event)">
        <option value="">+ Dodaj PIP…</option>
        <option v-for="[id, n] in pipSources" :key="id" :value="id">{{ n }}</option>
      </select>
      <button v-if="pvPips.length || pgPips.length" class="desk-send" :class="{ ready: pipsPending() }" :disabled="!pipsPending()" :title="pipsPending() ? 'Okienka z podglądu na wizję (reszta wizji bez zmian)' : 'Te okienka są już na wizji'" @click="confirmLive('PIP', pipsToProgram)"><Icon name="play" />Na wizję</button>
      <button v-if="!mediaList.length" class="desk-ovl-add" @click="deskTab = 'media'">Biblioteka…</button>
    </span>
    <!-- grafika albo napis na całym kadrze -->
    <span v-if="on('media') && pvFullOvl" class="desk-ovl-media" :class="{ on: pvFullOvl, live: pgFullOvl }">
      <template v-if="pvFullOvl">
        <Thumb :item="pvFullOvl" />
        <span class="desk-ovl-name" :title="label(pvFullOvl)">{{ label(pvFullOvl) }}</span>
        <button class="desk-corner" title="Do okienka PIP w rogu" @click="addPip(pvFullOvl.id); setOverlayMode('off')">PIP</button>
        <button class="desk-x" title="Zdejmij nakładkę" aria-label="Zdejmij nakładkę" @click="setOverlayMode('off')"><Icon name="x" /></button>
      </template>
    </span>
    <button v-if="on('end') && showBn" class="ovl-btn" :class="{ on: studio.preview.endOvl, live: studio.program.endOvl && air('end') }" :aria-pressed="!!studio.preview.endOvl" title="Baner na obrazie z kamery: napis i kod QR — wybierz preset i wyślij na wizję; wyłączenie od razu" @click="toggleOverlay(bnOn, setEndOverlay, 'endOvl')"><Icon name="image" />Baner</button>
    <button v-if="on('qr') && showQr" class="ovl-btn" :class="{ on: studio.preview.qr, live: studio.program.qr && air('qr') }" :aria-pressed="!!studio.preview.qr" title="Kod QR z własnym linkiem — wpisz link i wyślij na wizję; wyłączenie od razu" @click="qrOn ? setQr(false) : studio.preview.qr = true"><Icon name="qr" />Kod QR</button>
    <button v-if="hidden || more" class="ovl-more" :aria-expanded="more" :title="more ? 'Schowaj rzadziej używane nakładki' : 'Modlitwa, PIP, Baner, Kod QR'" @click="settings.ovlMore = !more">{{ more ? 'Mniej' : 'Więcej' }}<Icon :name="more ? 'up' : 'down'" /></button>
  </div>
  <VersePanel v-if="anyOverlay && on('verse') && verseOpen" />
  <PresetPicker v-if="anyOverlay && on('lowerThird') && studio.preview.lowerThird" kind="lower" />
  <PresetPicker v-if="anyOverlay && on('prayer') && studio.preview.prayer" kind="prayer" />
  <QrPanel v-if="anyOverlay && on('qr') && studio.preview.qr" />
  <PresetPicker v-if="anyOverlay && on('end') && studio.preview.endOvl" kind="banner" />
</template>

<style scoped>
.ovl-more { display: inline-flex; align-items: center; gap: 4px; padding: 6px 10px; border: 1px dashed var(--line) !important; border-radius: 8px; background: transparent; color: var(--muted); font-size: 12px; font-weight: 600; }
.ovl-more:hover { color: var(--text); }
.ovl-more :deep(svg) { width: 13px; height: 13px; }
</style>
