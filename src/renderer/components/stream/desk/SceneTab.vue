<script setup lang="ts">
import { computed } from 'vue'
import Thumb from '@/components/common/Thumb.vue'
import { label, settings } from '@/stores'
import { remote as remoteScreen } from '@/services/screenShare'
import { ANN_MEDIA, addCountdown, setCountdown, setSplit, studio } from '@/services/studio'
import PresetPicker from './PresetPicker.vue'
import LookBg from './LookBg.vue'
import SceneText from './SceneText.vue'
import { TEXT_SCENES } from '@/services/studio/sceneText'
import ProjLinkStatus from './ProjLinkStatus.vue'
import { useDesk } from '@/composables/stream/useStreamDesk'
import { fetchAllProjFiles, projFiles } from '@/services/projectorMirror'

// Ustawienia sceny w podglądzie (stale pod przyciskami scen) (odliczanie, kamera w okienku, okienko z materiałem).
const { pvFull, deskTab, pipSources } = useDesk()
// tło sceny „Dwa okna” (ustawienie ogólne — od razu na podglądzie i wizji)
if (!settings.splitLook) settings.splitLook = { bg: 'dark', c1: '#1d2a44', c2: '#4a3524', image: '', dim: 0 }
const splitLook = computed(() => settings.splitLook!)
// Biblioteka jest niżej na pulpicie — przewiń do niej i mrugnij ramką, żeby było widać, gdzie wybrać materiał
function toLibrary() {
  deskTab.value = 'media'
  setTimeout(() => {
    const el = document.querySelector('.desk-sources') as HTMLElement | null
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    el.classList.remove('desk-flash'); void el.offsetWidth; el.classList.add('desk-flash')
  }, 30)
}

const clock = (sec: number) => { const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), x = sec % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0') }
const countdownInfo = computed(() => (studio.left ? 'zostało ' + clock(studio.left) : 'na planszy: „Zaraz zaczynamy”') + (studio.countdownTo ? '' : ' · do nabożeństwa'))
// rzutnik przysłał pliki, a w trakcie transmisji pobranie to decyzja operatora
const waiting = computed(() => projFiles.list.filter(f => f.state === 'new'))
const waitMb = computed(() => Math.round(waiting.value.reduce((s, f) => s + f.size, 0) / 1e6))
// co widać na scenie „Rzutnik”
const projectorNote = computed(() => remoteScreen.state === 'on' ? '● obraz z rzutnika przez sieć'
  : studio.projector.kind !== 'none' ? (studio.projector.remote ? '● Rzutnik na innym komputerze' : '● Rzutnik na tym komputerze')
  : remoteScreen.state === 'connecting' ? 'Obraz z rzutnika przez sieć: ' + (remoteScreen.error || remoteScreen.step)
  : settings.studioLocalProjector ? 'Rzutnik w tej aplikacji nic teraz nie pokazuje.'
  : settings.streamLyrics === 'remote' ? 'Rzutnik na innym komputerze nic nie wysyła — tam w Ustawieniach aplikacji włącz „Udostępniaj obraz rzutnika”.'
  : 'Rzutnik na tym komputerze nic teraz nie pokazuje. Rzutnik na innym laptopie: Ustawienia nadawania → Napisy pieśni → „Rzutnik na innym komputerze”.')
</script>

<template>
  <div v-if="studio.preview.scene === 'countdown' || studio.program.scene === 'countdown'" class="desk-opt-group" role="group" aria-label="Odliczanie">
    <small class="muted">{{ studio.preview.scene === 'countdown' ? 'Zegar' : 'Zegar na wizji' }}</small>
    <button :class="{ on: !studio.countdownTo }" title="Odliczanie do godziny nabożeństwa" @click="setCountdown(0)">do nabożeństwa</button>
    <button v-for="m in [5, 10, 15]" :key="m" @click="setCountdown(m)">{{ m }} min</button>
    <button title="Dodaj minutę" @click="addCountdown(1)">+1</button>
    <small class="desk-left-time">{{ countdownInfo }}</small>
    <label class="check" title="Po zerze 3 s „Zaraz zaczynamy”, potem sama przełącza na Kamerę"><input class="sw" v-model="settings.studioAutoCamera" type="checkbox"> po zerze Kamera</label>
  </div>
  <SceneText v-if="TEXT_SCENES.includes(studio.preview.scene)" :key="studio.preview.scene" />
  <!-- plansze: wybór gotowego presetu; wygląd ustawia się w „Przygotowaniu” -->
  <PresetPicker v-if="studio.preview.scene === 'countdown'" kind="cd" />
  <PresetPicker v-if="studio.preview.scene === 'end'" kind="end" />
  <PresetPicker v-if="studio.preview.scene === 'life'" kind="life" />
  <ProjLinkStatus v-if="studio.preview.scene === 'projector'" />
  <p v-if="studio.preview.scene === 'projector' && settings.streamLyrics !== 'remote'" class="desk-ov-note" :class="remoteScreen.state === 'on' || studio.projector.kind !== 'none' ? 'ok' : 'muted'">{{ projectorNote }}</p>
  <div v-if="studio.preview.scene === 'projector' && (waiting.length || projFiles.sending)" class="desk-opt-group" role="status">
    <small v-if="projFiles.sending" class="muted">Rzutnik wysyła: {{ projFiles.sending.label }}<template v-if="projFiles.sending.left > 1"> (i {{ projFiles.sending.left - 1 }} więcej)</template></small>
    <template v-if="waiting.length">
      <span>Rzutnik przesłał {{ waiting.length }} {{ waiting.length === 1 ? 'plik' : 'pliki' }}<template v-if="waitMb"> ({{ waitMb }} MB)</template> — pobranie zajmie internet transmisji.</span>
      <button @click="fetchAllProjFiles">Pobierz</button>
      <button @click="deskTab = 'proj'">Zobacz listę</button>
    </template>
  </div>
  <div v-if="studio.preview.scene === 'split'" class="desk-opt-group" role="group" aria-label="Dwa okna">
    <label class="fld"><span>Lewe okno</span><select :value="studio.preview.split?.a" aria-label="Lewe okno" @change="setSplit({ a: ($event.target as HTMLSelectElement).value })"><option v-for="[id, n] in pipSources" :key="id" :value="id">{{ n }}</option></select></label>
    <label class="fld"><span>Prawe okno</span><select :value="studio.preview.split?.b" aria-label="Prawe okno" @change="setSplit({ b: ($event.target as HTMLSelectElement).value })"><option v-for="[id, n] in pipSources" :key="id" :value="id">{{ n }}</option></select></label>
  </div>
  <!-- tło „Dwa okna” — od razu na podglądzie i wizji (jak wygląd plansz) -->
  <LookBg v-if="studio.preview.scene === 'split'" :look="splitLook" dark />
  <div v-if="studio.preview.scene === 'media'" class="desk-opt-group">
    <template v-if="studio.preview.media === ANN_MEDIA"><b>Ogłoszenia w pętli</b><button @click="deskTab = 'slides'">Które ogłoszenia…</button><button @click="toLibrary">Zmień</button></template>
    <template v-else-if="pvFull"><Thumb :item="pvFull" /><b>{{ label(pvFull) }}</b><button @click="toLibrary">Zmień</button></template>
    <template v-else><small class="muted">Scena „Materiał” pokazuje na cały ekran grafikę, film albo napis z Biblioteki.</small><button class="small" @click="toLibrary">Wybierz w Bibliotece ↓</button></template>
  </div>
</template>
