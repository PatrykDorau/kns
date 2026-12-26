<script setup lang="ts">
import { computed } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { settings } from '@/stores'
import { music, sceneKey, sceneName, slideCandidates, studio } from '@/services/studio'
import { fetchProjFile, projAsk, projFiles } from '@/services/projectorMirror'
import { useDesk, type InfoTab } from '@/composables/stream/useStreamDesk'
import SceneTab from './SceneTab.vue'
import PresetPicker from './PresetPicker.vue'
import VersePanel from './VersePanel.vue'
import QrPanel from './QrPanel.vue'
import MediaTab from './MediaTab.vue'
import SlidesTab from './SlidesTab.vue'
import MusicPanel from './MusicPanel.vue'
import MusicEq from './MusicEq.vue'
import ProjectorFiles from './ProjectorFiles.vue'

// Źródła (pod scenami): Biblioteka (zdjęcia, filmy, prezentacje, napisy — na ekran albo jako nakładka),
// Ogłoszenia (pętla w odliczaniu) i Muzyka (podkład na każdej scenie). Przed nimi — ustawienia sceny i włączonych nakładek.
const { deskTab, mediaList, infoTabs, verseOpen } = useDesk()
const INFO: Record<InfoTab, [string, string]> = { scene: ['', 'gear'], lower: ['Pasek mówcy', 'text'], verse: ['Werset', 'book'], prayer: ['Modlitwa', 'heart'], banner: ['Baner', 'image'], qr: ['Kod QR', 'qr'] }
const infoName = (t: InfoTab) => t === 'scene' ? (studio.preview.scene === 'camera' || studio.preview.scene === 'media' ? 'Odliczanie' : sceneName(sceneKey(studio.preview))) : INFO[t][0]
const slideList = computed(() => slideCandidates())
const projWaiting = computed(() => projFiles.list.filter(f => f.state !== 'done').length) // czeka albo właśnie się pobiera
// pliki od rzutnika czekające na „Przyjmij” — zakładka świeci i miga, a nad źródłami pasek (z każdej zakładki)
const askN = computed(() => projAsk.value.length)
const acceptAll = () => { for (const f of projAsk.value) fetchProjFile(f.name) }
const shownSlides = computed(() => slideList.value.filter(x => !studio.hidden.includes(x.id)).length)
</script>

<template>
  <section class="desk-sources" aria-label="Źródła">
    <div class="desk-tabs" role="tablist" aria-label="Ustawienia i źródła">
      <button v-for="t in infoTabs" :key="t" role="tab" class="tab-info" :aria-selected="deskTab === t" :class="{ on: deskTab === t }" @click="deskTab = t"><Icon :name="INFO[t][1]" />{{ infoName(t) }}</button>
      <i v-if="infoTabs.length" class="tab-sep" aria-hidden="true"></i>
      <button role="tab" :aria-selected="deskTab === 'media'" :class="{ on: deskTab === 'media' }" @click="deskTab = 'media'"><Icon name="image" />Biblioteka <em>{{ mediaList.length }}</em></button>
      <button role="tab" :aria-selected="deskTab === 'proj'" :class="{ on: deskTab === 'proj', 'tab-ask': askN }" :title="askN ? 'Rzutnik przesyła pliki — czekają na Twoją decyzję' : 'Pliki przesłane przez rzutnik'" @click="deskTab = 'proj'"><Icon name="monitor" />Z rzutnika <em :class="{ live: projWaiting, ask: askN }">{{ askN ? askN + ' czeka' : projWaiting || projFiles.list.length }}</em></button>
      <button role="tab" :aria-selected="deskTab === 'slides'" :class="{ on: deskTab === 'slides' }" @click="deskTab = 'slides'"><Icon name="slides" />Ogłoszenia <em>{{ shownSlides }}/{{ slideList.length }}</em></button>
      <button role="tab" :aria-selected="deskTab === 'music'" :class="{ on: deskTab === 'music' }" @click="deskTab = 'music'"><MusicEq v-if="music.playing" /><Icon v-else name="music" />Muzyka <em v-if="music.playing" class="live">gra</em><em v-else>{{ settings.musicList.length }}</em></button>
    </div>
    <div v-if="askN && deskTab !== 'proj'" class="pf-ask pf-ask-mini" role="alert">
      <span class="pf-ask-dot" aria-hidden="true"></span>
      <b>Rzutnik przesyła {{ askN === 1 ? '1 plik' : askN + (askN < 5 ? ' pliki' : ' plików') }} — czeka na Twoją decyzję</b>
      <button class="small" @click="deskTab = 'proj'">Zobacz</button>
      <button class="primary small" @click="acceptAll"><Icon name="check" />Przyjmij wszystkie</button>
    </div>
    <div class="desk-panel" role="tabpanel">
      <div v-if="deskTab === 'scene'" class="desk-scene-panel"><SceneTab /></div>
      <PresetPicker v-else-if="deskTab === 'lower'" kind="lower" />
      <PresetPicker v-else-if="deskTab === 'prayer'" kind="prayer" />
      <PresetPicker v-else-if="deskTab === 'banner'" kind="banner" />
      <QrPanel v-else-if="deskTab === 'qr'" />
      <MediaTab v-else-if="deskTab === 'media'" />
      <ProjectorFiles v-else-if="deskTab === 'proj'" />
      <SlidesTab v-else-if="deskTab === 'slides'" :slides="slideList" />
      <MusicPanel v-else-if="deskTab === 'music'" />
      <!-- zostaje w tle: schowana zakładka nie zdejmuje wersetu z podglądu -->
      <VersePanel v-if="verseOpen" v-show="deskTab === 'verse'" @close="verseOpen = false" />
    </div>
  </section>
</template>

<style scoped>
.tab-sep { align-self: center; width: 1px; height: 20px; margin: 0 6px; background: var(--line); }
.desk-tabs { flex-wrap: wrap; }
.desk-panel > .desk-scene-panel { padding: 0 !important; border: 0 !important; background: transparent !important; }
</style>
