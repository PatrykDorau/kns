<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { api, nearestService } from '@/stores'
import { useDesk } from '@/composables/stream/useStreamDesk'
import { setYtForm, steadyText, ytDescription, ytForm } from '@/composables/stream/useYouTube'
import type { YtForm } from '@/types'

// Szczegóły transmisji jak w YouTube Studio. Nowa: tytuł i opis składają się z nabożeństwa i stałego tekstu, a ustawienia zostają
// na następny raz. Edycja zaplanowanej (edit): zmienia tylko tę jedną.
export interface Draft { title: string, description: string, privacy: string, kids: boolean, dvr: boolean, embed: boolean, latency: string, category: string, tags: string, playlist: string }
const edit = defineModel<Draft | null>('edit', { default: null })
const { service, privacy, ownTitle, autoTitle } = useDesk()
const svc = computed(() => service.value || nearestService.value)
const form = computed(ytForm)
const PARTS: [keyof YtForm['parts'], string][] = [['title', 'Tytuł kazania'], ['passage', 'Werset'], ['speaker', 'Mówca'], ['date', 'Data']]
function togglePart(k: keyof YtForm['parts']) { ownTitle.value = ''; setYtForm({ parts: { ...form.value.parts, [k]: !form.value.parts[k] } }) }

const title = computed({ get: () => (edit.value ? edit.value.title : ownTitle.value || autoTitle.value), set: v => { if (edit.value) edit.value.title = v; else ownTitle.value = v === autoTitle.value ? '' : v } })
const vis = computed({ get: () => (edit.value ? edit.value.privacy : privacy.value), set: v => { if (edit.value) edit.value.privacy = v; else privacy.value = v } })
const desc = computed({ get: () => (edit.value ? edit.value.description : form.value.desc), set: v => { if (edit.value) edit.value.description = v; else setYtForm({ desc: v }) } })
type Rest = 'kids' | 'dvr' | 'embed' | 'latency' | 'category' | 'tags' | 'playlist'
const rest = (k: Rest) => (edit.value || form.value)[k] as any
function setRest(k: Rest, v: string | boolean) { if (edit.value) (edit.value as any)[k] = v; else setYtForm({ [k]: v } as Partial<YtForm>) }
const val = (e: Event) => (e.target as HTMLInputElement).value, on = (e: Event) => (e.target as HTMLInputElement).checked
const whole = computed(() => ytDescription(svc.value)), showWhole = ref(false)

// opis z ostatniej zakończonej transmisji na kanale
const lastBusy = ref(false), lastNote = ref('')
async function fromLast() {
  lastBusy.value = true; lastNote.value = ''
  const r = await api.ytLast().catch((e: Error) => ({ error: e.message }))
  lastBusy.value = false
  if (r?.error) { lastNote.value = r.error; return }
  if (r?.none) { lastNote.value = 'Na kanale nie ma jeszcze zakończonej transmisji.'; return }
  const text = steadyText(r.description)
  if (!text) { lastNote.value = 'W opisie „' + r.title + '” są tylko dane nabożeństwa, nie ma stałego tekstu.'; return }
  desc.value = text
  lastNote.value = 'Wzięty z „' + r.title + '”.'
}
const lists = ref<{ id: string, title: string }[]>([])
onMounted(async () => { const r = await api.ytPlaylists().catch(() => null); lists.value = r?.playlists || [] })
const CATS = [['22', 'Ludzie i blogi'], ['29', 'Organizacje non profit'], ['27', 'Edukacja'], ['10', 'Muzyka'], ['24', 'Rozrywka'], ['25', 'Wiadomości i polityka']]
</script>

<template>
  <div class="bf">
    <label class="fld bf-f"><span>Tytuł <small>{{ title.length }}/100</small></span><input v-model="title" maxlength="100"></label>
    <div v-if="!edit && svc" class="bf-chips" role="group" aria-label="Z czego składa się tytuł">
      <button v-for="[k, n] in PARTS" :key="k" type="button" class="small" :class="{ on: form.parts[k] && !ownTitle }" :aria-pressed="form.parts[k]" @click="togglePart(k)">{{ n }}</button>
      <button v-if="ownTitle" type="button" class="linkbtn" @click="ownTitle = ''">Wróć do tytułu z planu</button>
    </div>
    <div class="bf-f"><span>Widoczność</span>
      <div class="bf-chips" role="group" aria-label="Widoczność"><button v-for="[v, n] in [['public', 'Publiczna'], ['unlisted', 'Niepubliczna'], ['private', 'Prywatna']]" :key="v" type="button" class="small" :class="{ on: vis === v }" :aria-pressed="vis === v" @click="vis = v">{{ n }}</button></div>
    </div>
    <label class="fld bf-f"><span>{{ edit ? 'Opis' : 'Stały opis' }} <small>{{ edit ? 'pod filmem na YouTube' : 'zostaje na następne transmisje' }}</small></span><textarea v-model="desc" rows="4" maxlength="4500" :placeholder="edit ? '' : 'Np. o kościele, adres, linki, numer konta'"></textarea></label>
    <div class="bf-row">
      <button type="button" class="small" :disabled="lastBusy" @click="fromLast"><Icon name="undo" />{{ lastBusy ? 'Szukam…' : 'Weź z poprzedniej transmisji' }}</button>
      <small v-if="lastNote" class="bf-note" role="status">{{ lastNote }}</small>
    </div>
    <template v-if="!edit">
      <div class="bf-row">
        <label class="bf-c"><input type="checkbox" :checked="form.info" @change="setYtForm({ info: on($event) })"> Dodaj dane nabożeństwa</label>
        <label class="bf-c"><input type="checkbox" :checked="form.songs" @change="setYtForm({ songs: on($event) })"> Dodaj listę pieśni</label>
        <button type="button" class="linkbtn" :aria-expanded="showWhole" @click="showWhole = !showWhole">{{ showWhole ? 'Ukryj cały opis' : 'Zobacz cały opis' }}</button>
      </div>
      <pre v-if="showWhole" class="bf-pre">{{ whole || 'Opis będzie pusty.' }}</pre>
    </template>
    <details class="bf-more">
      <summary>Więcej ustawień</summary>
      <div class="bf-grid">
        <label class="fld bf-f"><span>Playlista</span><select :value="rest('playlist')" @change="setRest('playlist', val($event))"><option value="">{{ edit ? 'bez zmian' : 'żadna' }}</option><option v-for="l in lists" :key="l.id" :value="l.id">{{ l.title }}</option></select></label>
        <label class="fld bf-f"><span>Kategoria</span><select :value="rest('category')" @change="setRest('category', val($event))"><option value="">domyślna kanału</option><option v-for="[id, n] in CATS" :key="id" :value="id">{{ n }}</option></select></label>
        <label class="fld bf-f"><span>Opóźnienie</span><select :value="rest('latency')" @change="setRest('latency', val($event))"><option value="normal">Normalne, najlepsza jakość</option><option value="low">Małe, szybsza rozmowa na czacie</option><option value="ultraLow">Bardzo małe, bez napisów YouTube</option></select></label>
        <label class="fld bf-f"><span>Tagi</span><input :value="rest('tags')" placeholder="kazanie, uwielbienie" @change="setRest('tags', val($event))"></label>
      </div>
      <label class="bf-c"><input type="checkbox" :checked="rest('dvr')" @change="setRest('dvr', on($event))"> Widzowie mogą przewijać wstecz w trakcie</label>
      <label class="bf-c"><input type="checkbox" :checked="rest('embed')" @change="setRest('embed', on($event))"> Można odtwarzać na innych stronach</label>
      <label class="bf-c"><input type="checkbox" :checked="rest('kids')" @change="setRest('kids', on($event))"> Treść dla dzieci (YouTube wyłączy czat i komentarze)</label>
      <p class="bf-note">Czat, ograniczenie wieku i zarabianie ustawisz tylko w YouTube Studio.</p>
    </details>
  </div>
</template>

<style scoped>
.bf { display: flex; flex-direction: column; gap: 12px; }
.bf-f { display: flex; flex-direction: column; gap: 5px; margin: 0; font-size: 12.5px; color: var(--muted); }
label.bf-f { display: grid; grid-template-columns: 1fr auto; }
label.bf-f > :is(input, textarea, select) { grid-column: 1 / -1; width: 100%; min-width: 0; font: inherit; font-size: 14px; color: var(--text); }
.bf-f textarea { resize: vertical; line-height: 1.45; }
.bf-chips, .bf-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
.bf-chips { gap: 4px; margin-top: -4px; }
.bf-f .bf-chips { margin-top: 0; }
.bf-chips .on { background: var(--accent); color: var(--accent-ink, #000); }
.bf-row button.small { display: inline-flex; align-items: center; gap: 6px; }
.bf .bf-c { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 13px; color: var(--text); }
.bf-note { margin: 0; font-size: 12.5px; color: var(--muted); }
.bf-pre { margin: 0; padding: 10px 12px; max-height: 180px; overflow: auto; border-radius: 10px; background: var(--panel2); font: inherit; font-size: 13px; line-height: 1.45; white-space: pre-wrap; }
.bf-more > summary { cursor: pointer; font-size: 13px; font-weight: 600; }
.bf-more[open] { display: grid; gap: 10px; }
.bf-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; margin: 10px 0; }
</style>
