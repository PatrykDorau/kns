<script setup lang="ts">
import Icon from '@/components/common/Icon.vue'
import Thumb from '@/components/common/Thumb.vue'
import ChurchMaterials from '@/components/display/ChurchMaterials.vue'
import LibraryTrash from '@/components/common/LibraryTrash.vue'
import { ref } from 'vue'
import { busy, itemById, items, label, loadServiceFiles, nearestService, prettyDate, settings, trashFor, trashItem } from '@/stores'
import { computed } from 'vue'
import { ANN_MEDIA, PROJ_MEDIA, setOverlayMode, setScene, showMediaFull, showMediaOverlay, slideCandidates, studio } from '@/services/studio'
import { overlayItem } from '@/composables/stream/ovlAsk'
import { useDesk } from '@/composables/stream/useStreamDesk'
import { mediaKind } from '@/composables/stream/useStudioMedia'

// Zakładka „Biblioteka”: zdjęcie, film, napis albo prezentacja z biblioteki — na ekran albo jako nakładka.
const { mediaList, pvFull, pvOver, onAirIds, pickMedia, addMediaFiles, newText, addMediaText, deskTab } = useDesk()
const showMats = ref(false) // lista „Materiałów” z aplikacji
const showTrash = ref(false) // kosz Biblioteki
const confirmDel = ref('') // usuwanie: najpierw pytanie
// pętla ogłoszeń (ta sama co w odliczaniu): które — zakładka „Ogłoszenia”
const ann = computed(() => { const all = slideCandidates(), on = all.filter(x => !studio.hidden.includes(x.id)); return { all: all.length, on: on.length, pic: on.find(x => x.image)?.image || '' } })
// Co pokazują sceny z ogłoszeniami (Odliczanie, Życie kościoła, ta pętla): ogłoszenia z aplikacji albo materiał z Biblioteki
const annSrc = computed({ get: () => (settings.annSource && itemById(settings.annSource) ? settings.annSource : ''), set: v => { settings.annSource = v } })
const annSrcItem = computed(() => (annSrc.value ? itemById(annSrc.value) : null))
const annPv = computed(() => studio.preview.scene === 'media' && studio.preview.media === ANN_MEDIA)
const annAir = computed(() => studio.program.scene === 'media' && studio.program.media === ANN_MEDIA)
// rzutnik w okienku na innej scenie (np. kamera z rzutnikiem w rogu)
const projFull = computed(() => studio.preview.scene === 'projector')
const projFullAir = computed(() => studio.program.scene === 'projector')
const projPv = computed(() => studio.preview.omedia === PROJ_MEDIA && studio.preview.ovl !== 'off')
const projAir = computed(() => studio.program.omedia === PROJ_MEDIA && studio.program.ovl !== 'off' && studio.program.scene !== 'projector')
const projWhat = computed(() => { const p = studio.projector; return p.kind === 'image' ? 'zdjęcie' : p.kind === 'video' ? 'film' : p.kind === 'text' ? 'tekst' : p.kind === 'loading' ? 'wczytuję…' : studio.remoteScreen ? 'obraz ekranu' : 'nic nie pokazuje' })
const inUse = id => onAirIds.value.includes(id) || pvFull.value?.id === id || pvOver.value?.id === id
async function addFiles() { if (await addMediaFiles()) deskTab.value = 'media' }
// załączniki najbliższego nabożeństwa (prezentacja kaznodziei, zdjęcia, PDF) — do Biblioteki Streamu
const svc = computed(() => nearestService.value)
const svcLeft = computed(() => (svc.value?.files || []).filter(f => !items.value.some(i => i.source === svc.value.id + ':' + f.key && i.lib === 'stream')).length)
const svcMsg = ref('')
async function fromService() {
  const { added, error } = await loadServiceFiles(svc.value, 'stream')
  svcMsg.value = error || (added ? 'Dodano załączniki z nabożeństwa: ' + added + '.' : 'Załączniki tego nabożeństwa są już w Bibliotece.')
  setTimeout(() => { svcMsg.value = '' }, 5000)
}
</script>

<template>
  <div class="desk-media-bar">
    <button class="small" :disabled="!!busy" title="Zdjęcie, film, PDF albo PowerPoint (prezentacja — jako slajdy)" @click="addFiles"><Icon name="plus" />{{ busy || 'Dodaj pliki' }}</button>
    <input v-model="newText" class="desk-media-txt" placeholder="Napis na transmisję, np. „Zbiórka na remont — BLIK 789 571 542”" aria-label="Nowy napis" @keydown.enter="addMediaText">
    <button class="small" :disabled="!newText.trim()" @click="addMediaText"><Icon name="text" />Dodaj napis</button>
    <button class="small" :aria-pressed="showMats" title="Pliki z „Materiałów” w aplikacji" @click="showMats = !showMats"><Icon name="folder" />Z materiałów</button>
    <button class="small" :disabled="!!busy || !svc?.files?.length" :title="!svc ? 'Brak zaplanowanego nabożeństwa' : !svc.files?.length ? 'Nabożeństwo ' + prettyDate(svc.date) + ' nie ma załączników' : 'Załączniki nabożeństwa ' + prettyDate(svc.date) + ' (' + svc.files.length + ') — do Biblioteki Streamu' + (svcLeft ? '' : ' (już są)')" @click="fromService"><Icon name="calendar" />Z nabożeństwa<template v-if="svcLeft"> ({{ svcLeft }})</template></button>
    <button class="small" :aria-pressed="showTrash" title="Usunięte materiały — można je przywrócić" @click="showTrash = !showTrash"><Icon name="trash" />Kosz<template v-if="trashFor('stream').length"> ({{ trashFor('stream').length }})</template></button>
  </div>
  <p v-if="svcMsg" class="desk-help" role="status">{{ svcMsg }}</p>
  <LibraryTrash v-if="showTrash" lib="stream" />
  <div v-if="showMats" class="desk-mats"><ChurchMaterials action="Do mediów" lib="stream" @added="showMats = false" /></div>
  <p class="desk-help desk-help-1" title="Na ekran — materiał zamiast obrazu z kamery (scena „Materiał”). Nakładka — na obrazie z kamery albo rzutnika: w rogu albo na całym kadrze (logo PNG, napis)."><b>Na ekran</b> — zamiast kamery · <b>Nakładka</b> — na kamerze lub rzutniku</p>
  <div class="desk-media-grid">
    <div class="desk-media-it desk-media-ann" :class="{ on: annPv, live: annAir }">
      <button class="desk-media-pic" title="Ogłoszenia w pętli na cały ekran" @click="showMediaFull(ANN_MEDIA)"><Thumb v-if="annSrcItem" :item="annSrcItem" /><img v-else-if="ann.pic" :src="ann.pic" alt=""><span v-else class="desk-ann-ph"><Icon name="slides" /></span></button>
      <span class="desk-media-meta"><b>Ogłoszenia w pętli</b><small v-if="annSrcItem">zamiast nich: {{ label(annSrcItem) }}</small><small v-else>{{ ann.on }} z {{ ann.all }} · co {{ studio.slideEvery }} s</small></span>
      <label class="desk-ann-src" title="Co pokazują sceny z ogłoszeniami (Odliczanie, Życie kościoła i ta pętla). Materiał z Biblioteki: prezentacja zmienia slajdy sama (jeśli ma „automatycznie”), film gra z dźwiękiem w transmisji, gdy scena jest na wizji.">
        <span>Na scenach:</span>
        <select v-model="annSrc" aria-label="Co pokazują sceny zamiast ogłoszeń"><option value="">ogłoszenia z aplikacji</option><option v-for="it in mediaList" :key="it.id" :value="it.id">{{ label(it) }} ({{ mediaKind(it) }})</option></select>
      </label>
      <span class="desk-media-act">
        <button :class="{ on: annPv }" title="Na cały ekran (scena Materiał) — zmieniają się same" @click="showMediaFull(ANN_MEDIA)"><Icon name="monitor" />Na ekran</button>
        <button title="Które ogłoszenia i co ile sekund" @click="deskTab = 'slides'"><Icon name="gear" />Ustaw</button>
      </span>
      <em v-if="annAir">NA WIZJI</em><em v-else-if="annPv" class="pv">PODGLĄD</em>
    </div>
    <div class="desk-media-it desk-media-ann" :class="{ on: projPv || projFull, live: projAir || projFullAir }">
      <button class="desk-media-pic" title="Podgląd: Rzutnik na cały ekran" @click="setScene('projector')"><span class="desk-ann-ph"><Icon name="monitor" /></span></button>
      <span class="desk-media-meta"><b>Rzutnik</b><small>teraz: {{ projWhat }}</small></span>
      <span class="desk-media-act">
        <button :class="{ on: projFull }" title="Rzutnik na cały ekran (scena Rzutnik)" @click="setScene('projector')"><Icon name="monitor" />Na ekran</button>
        <button :class="{ on: projPv }" :aria-pressed="projPv" :title="projPv ? 'Zdejmij rzutnik z okienka' : 'PIP: rzutnik w okienku w rogu — najpierw na podglądzie'" @click="projPv ? setOverlayMode('off') : showMediaOverlay(PROJ_MEDIA)"><Icon name="layers" />Nakładka</button>
      </span>
      <em v-if="projAir || projFullAir">NA WIZJI</em><em v-else-if="projPv || projFull" class="pv">PODGLĄD</em>
    </div>
    <div v-for="it in mediaList" :key="it.id" class="desk-media-it" :class="{ on: pvFull?.id === it.id || pvOver?.id === it.id, live: onAirIds.includes(it.id) }">
      <button class="desk-media-pic" :title="'Podgląd: ' + label(it)" @click="pickMedia(it)"><Thumb :item="it" /></button>
      <span v-if="confirmDel === it.id" class="desk-media-confirm" role="group" :aria-label="'Usunąć ' + label(it) + '?'"><b>Usunąć?</b><button class="del-yes" @click="trashItem(it); confirmDel = ''">Tak, do kosza</button><button @click="confirmDel = ''">Nie</button></span>
      <button v-else-if="!inUse(it.id)" class="desk-media-del" title="Usuń (do kosza — można przywrócić)" :aria-label="'Usuń: ' + label(it)" @click="confirmDel = it.id"><Icon name="trash" /></button>
      <span class="desk-media-meta"><b :title="label(it)">{{ label(it) }}</b><small>{{ mediaKind(it) }}<template v-if="it.type === 'scene'"> · {{ (it.entries || []).length }} slajdów</template></small></span>
      <span class="desk-media-act">
        <button :class="{ on: pvFull?.id === it.id }" title="Na cały ekran (scena Media)" @click="showMediaFull(it.id)"><Icon name="monitor" />Na ekran</button>
        <button :class="{ on: pvOver?.id === it.id }" :title="it.type === 'text' ? 'Napis na całym kadrze — od razu na wizję (po potwierdzeniu)' : 'PIP: w okienku w rogu — najpierw na podglądzie'" @click="pvOver?.id === it.id ? setOverlayMode('off') : overlayItem(it)"><Icon name="layers" />Nakładka</button>
      </span>
      <label v-if="it.type === 'scene'" class="desk-media-auto" title="Slajdy zmieniają się same, gdy prezentacja jest na wizji">
        <input type="checkbox" :checked="!!it.mAuto" @change="it.mAuto = ($event.target as HTMLInputElement).checked"> same co
        <select :value="it.mSec || 8" @change="it.mSec = +($event.target as HTMLSelectElement).value"><option v-for="v in [4, 6, 8, 10, 15, 20, 30]" :key="v" :value="v">{{ v }} s</option></select>
      </label>
      <em v-if="onAirIds.includes(it.id)">NA WIZJI</em><em v-else-if="pvFull?.id === it.id || pvOver?.id === it.id" class="pv">PODGLĄD</em>
    </div>
  </div>
  <p v-if="!mediaList.length" class="note">Biblioteka jest pusta — dodaj pliki albo napis. To ta sama Biblioteka, co w Rzutniku.</p>
  <textarea v-if="(pvOver || pvFull)?.type === 'text'" v-model="(pvOver || pvFull).text" class="desk-media-edit" rows="2" aria-label="Treść napisu" title="Zmiany widać od razu (także na wizji)"></textarea>
</template>
