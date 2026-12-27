<script setup lang="ts">
import InfoTip from '@/components/common/InfoTip.vue'
import LayoutPick from './LayoutPick.vue'
import { computed } from 'vue'
import { label } from '@/stores'
import { END_DEFAULT } from '@/services/studio/cards'
import { useDesk } from '@/composables/stream/useStreamDesk'
import LookBg from './LookBg.vue'
import TextColor from './TextColor.vue'

// Wygląd sceny Koniec w presecie: układ, tło, napis i podpis.
const props = defineProps<{ en: any }>()
for (const [k, v] of Object.entries(END_DEFAULT)) if (props.en[k] === undefined) props.en[k] = v // nowe pola po aktualizacji
const { mediaList, addMediaFiles } = useDesk()
const END_LAYOUTS = [['edit', 'Elegancki', 'Elegancka typografia, kody QR bez ramek'], ['thanks', 'Bez kodów', 'Samo podziękowanie i najbliższe nabożeństwo, z prawej góry z tła'], ['link', 'Jeden kod', 'Podziękowanie i jeden duży kod QR, np. do Linktree ze wszystkimi linkami'], ['web', 'Strona', 'Zaproszenie na stronę: duży adres strony pod napisem'], ['invite', 'Zaproszenie', 'Karta jak drukowane zaproszenie: podwójna ramka, kursywa, kody QR w rzędzie'], ['panel', 'Jasny panel', 'Napis w szeryfie z lewej, biały panel z kodami QR i numerem BLIK z prawej'], ['image', 'Sama grafika', 'Tylko wybrana grafika (np. przygotowana plansza) na cały ekran']] as const
const images = computed(() => mediaList.value.filter(it => it.type === 'image'))
// grafika z dysku: dodaje do Biblioteki i od razu wybiera
async function addPic() { const before = new Set(mediaList.value.map(x => x.id)); if (await addMediaFiles()) { const n = mediaList.value.find(x => x.type === 'image' && !before.has(x.id)); if (n) props.en.pic = n.id } }
</script>

<template>
  <div class="desk-cd" role="group" aria-label="Wygląd końca">
    <h4 class="prep-h">Układ</h4>
    <LayoutPick kind="end" :look="en" field="layout" :options="END_LAYOUTS" />
    <div v-if="en.layout === 'image'" class="desk-opt-group">
      <label class="fld"><span>Grafika</span><select v-model="en.pic" aria-label="Grafika na Koniec">
        <option value="">— wybierz grafikę —</option>
        <option v-for="it in images" :key="it.id" :value="it.id">{{ label(it) }}</option>
      </select></label>
      <button class="small" title="Grafika z dysku — trafi też do Biblioteki" @click="addPic">Z dysku…</button>
    </div>
    <h4 v-if="en.layout !== 'image'" class="prep-h">Tło i kolory</h4>
    <LookBg v-if="en.layout !== 'image'" :look="en" />
    <TextColor v-if="en.layout !== 'image'" :look="en" />
    <h4 v-if="en.layout !== 'image'" class="prep-h">Treść <InfoTip>Puste pole nic nie pokazuje. {nabożeństwo} wstawia najbliższe nabożeństwo.</InfoTip></h4>
    <div v-if="en.layout !== 'image'" class="desk-opt-group desk-cd-text">
      <label class="fld"><span>Napis</span><input v-model="en.title" maxlength="60"></label>
      <label class="fld"><span>Podpis</span><input v-model="en.sub" maxlength="90"></label>
      <template v-if="en.layout === 'link' || en.layout === 'web'">
        <label class="fld"><span>{{ en.layout === 'web' ? 'Adres strony' : 'Link w kodzie' }}</span><input v-model="en.link" type="url" maxlength="300" :placeholder="en.layout === 'web' ? 'np. naszastrona.pl' : 'np. linktr.ee/…'"></label>
        <label class="fld"><span>{{ en.layout === 'web' ? 'Nad adresem' : 'Pod kodem' }}</span><input v-model="en.linkLabel" maxlength="40"></label>
      </template>
      <label class="fld" v-if="['edit', 'invite', 'panel', 'thanks', 'link', 'web'].includes(en.layout)"><span>{{ en.layout === 'invite' ? 'Nad napisem' : 'Nazwa' }}</span><input v-model="en.brand" maxlength="40"></label>
      <button class="small" title="Przywróć domyślny wygląd" @click="Object.assign(en, END_DEFAULT)">Domyślny</button>
    </div>
  </div>
</template>
