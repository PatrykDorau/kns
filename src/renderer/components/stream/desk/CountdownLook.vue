<script setup lang="ts">
import InfoTip from '@/components/common/InfoTip.vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { label } from '@/stores'
import { CD_DEFAULT } from '@/services/studio/cards'
import { LAYOUTS, TIMERS, layoutThumb } from '@/services/studio/countdown'
import { useDesk } from '@/composables/stream/useStreamDesk'
import LookBg from './LookBg.vue'
import AnnSource from './AnnSource.vue'
import PhotoPicker from './PhotoPicker.vue'
import TextColor from './TextColor.vue'

// Wygląd odliczania w presecie: układ (miniatury z bieżącym wyglądem), styl zegara, kolor, tło, treść w środku, napisy.
const props = defineProps<{ cd: any }>()
const cd = props.cd
for (const [k, v] of Object.entries(CD_DEFAULT)) if (cd[k] === undefined) cd[k] = v // nowe pola po aktualizacji
const { mediaList, addMediaFiles } = useDesk()
const images = computed(() => mediaList.value.filter(it => it.type === 'image'))
// miniatury układów — odświeżane chwilę po zmianie wyglądu (i raz po wczytaniu grafik)
const thumbs = ref<Record<string, string>>({})
let timer = 0
const redraw = () => { clearTimeout(timer); timer = window.setTimeout(() => { thumbs.value = Object.fromEntries(LAYOUTS.map(([id]) => [id, layoutThumb(cd, id)])) }, 250) }
watch(() => JSON.stringify(cd), redraw, { immediate: true })
const late = window.setTimeout(redraw, 2000)
onBeforeUnmount(() => { clearTimeout(timer); clearTimeout(late) })
const content = computed(() => ['rock', 'edit', 'chat', 'top', 'split', 'poster', 'bar'].includes(cd.layout))
// które pola dany układ naprawdę pokazuje; podpis „text” — tylko gdy w środku jest napis zamiast ogłoszeń
const FIELDS = { rock: { sub: true, brand: true, foot: true }, edit: { sub: true, brand: true, foot: true }, chat: { sub: true, brand: true, foot: true }, top: { sub: 'text' }, center: { sub: true }, split: { sub: 'text', foot: true }, poster: { sub: 'text', brand: true, foot: true }, bar: { sub: 'text', foot: true }, minimal: { foot: true }, arch: { sub: true, brand: true, foot: true }, line: { sub: true, brand: true, foot: true } }
const fields = computed(() => FIELDS[cd.layout] || {})
const showSub = computed(() => fields.value.sub === true || (fields.value.sub === 'text' && cd.show === 'text')) // układy z ogłoszeniami w środku
// kolory zegara pod ręką (pomarańczowy i niebieski kościoła); własny — próbnik obok
const ACCENTS = ['#f6a836', '#1a2a9a', '#e5484d', '#2f9e6b', '#f5e66c', '#ffffff', '#2b2b2b']
const subLabel = computed(() => cd.layout === 'line' ? 'Napis na osi' : content.value && cd.show === 'text' ? 'Napis w środku' : 'Podpis')
</script>

<template>
  <div class="desk-cd" role="group" aria-label="Wygląd odliczania">
    <h4 class="prep-h">Układ</h4>
    <div class="desk-layouts" role="group" aria-label="Układ">
      <button v-for="[id, name, tip] in LAYOUTS" :key="id" class="desk-layout" :class="{ on: cd.layout === id }" :aria-pressed="cd.layout === id" :title="tip" @click="cd.layout = id">
        <img v-if="thumbs[id]" :src="thumbs[id]" alt=""><span v-else class="desk-layout-ph"></span>{{ name }}
      </button>
    </div>
    <div v-if="cd.layout !== 'bar' && cd.layout !== 'chat'" class="desk-opt-group">
      <small class="muted">Zegar</small>
      <button v-for="[id, name] in TIMERS" :key="id" :class="{ on: cd.timer === id }" :aria-pressed="cd.timer === id" @click="cd.timer = id">{{ name }}</button>
    </div>
    <h4 class="prep-h">Tło i kolory</h4>
    <LookBg :look="cd" />
    <div class="desk-opt-group">
      <small class="muted">Zegar i akcent</small>
      <label class="desk-color" title="Własny kolor zegara, ramek i pasków"><input v-model="cd.accent" type="color" aria-label="Kolor zegara i akcentu"></label>
      <button v-for="c in ACCENTS" :key="c" class="desk-swatch" :class="{ on: (cd.accent || '').toLowerCase() === c }" :style="{ background: c }" :title="c === '#f6a836' ? 'Pomarańczowy kościoła' : c === '#1a2a9a' ? 'Niebieski kościoła' : c" :aria-label="'Kolor zegara ' + c" @click="cd.accent = c"></button>
    </div>
    <TextColor :look="cd" />
    <h4 class="prep-h">Treść <InfoTip>Puste pole nic nie pokazuje.<template v-if="fields.foot"> {nabożeństwo} wstawia najbliższe nabożeństwo.</template></InfoTip></h4>
    <div v-if="cd.layout === 'arch'" class="desk-opt-group">
      <label class="fld"><span>W łuku</span><select v-model="cd.photo" aria-label="Co w łuku">
        <optgroup label="Gotowe">
          <option value="">Góry</option>
          <option value="@camera">Kamera</option>
        </optgroup>
        <optgroup v-if="images.length" label="Grafiki z Biblioteki">
          <option v-for="it in images" :key="it.id" :value="it.id">{{ label(it) }}</option>
        </optgroup>
      </select></label>
      <PhotoPicker :model-value="cd.photo?.startsWith('@') ? '' : cd.photo" text="Zdjęcie z Materiałów…" @update:model-value="cd.photo = $event" />
    </div>
    <div v-if="content" class="desk-opt-group">
      <small class="muted">W środku</small>
      <button :class="{ on: cd.show !== 'text' }" title="Ogłoszenia w pętli (które — zakładka „Ogłoszenia” niżej)" @click="cd.show = 'ann'">Ogłoszenia</button>
      <button :class="{ on: cd.show === 'text' }" title="Własny duży napis zamiast ogłoszeń" @click="cd.show = 'text'">Napis</button>
      <AnnSource v-if="cd.show !== 'text'" scene="all" :look="cd" />
      <template v-if="cd.layout === 'split'">
        <label class="fld"><span>Z lewej</span><select v-model="cd.photo" aria-label="Co z lewej">
          <optgroup label="Gotowe">
            <option value="">Szczyt</option>
            <option value="@sketch">Szkic</option>
            <option value="@paper">Papier</option>
            <option value="@accent">Kolor akcentu</option>
          </optgroup>
          <optgroup v-if="images.length" label="Grafiki z Biblioteki">
            <option v-for="it in images" :key="it.id" :value="it.id">{{ label(it) }}</option>
          </optgroup>
        </select></label>
        <PhotoPicker :model-value="cd.photo?.startsWith('@') ? '' : cd.photo" text="Zdjęcie z Materiałów…" @update:model-value="cd.photo = $event" />
      </template>
    </div>
    <div class="desk-opt-group desk-cd-text">
      <label class="fld"><span>Napis przy zegarze</span><input v-model="cd.title" maxlength="40"></label>
      <label class="fld"><span>Po zerze</span><input v-model="cd.done" maxlength="40"></label>
      <label class="fld" v-if="showSub"><span>{{ subLabel }}</span><input v-model="cd.sub" maxlength="90"></label>
      <label class="fld" v-if="fields.brand"><span>Nazwa</span><input v-model="cd.brand" maxlength="40"></label>
      <label class="fld" v-if="fields.foot"><span>Stopka</span><input v-model="cd.foot" maxlength="90"></label>
      <button class="small" title="Przywróć domyślny wygląd" @click="Object.assign(cd, CD_DEFAULT)">Domyślny</button>
    </div>
  </div>
</template>
