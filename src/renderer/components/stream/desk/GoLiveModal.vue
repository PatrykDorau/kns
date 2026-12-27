<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { api, nearestService, serviceTime, settings } from '@/stores'
import { sermonThumb, thumbTag } from '@/services/studio/thumbs'
import { ask } from '@/utils/ask'
import { useDesk } from '@/composables/stream/useStreamDesk'
import { PRIVACY, tagList, when } from '@/composables/stream/useYouTube'
import { rec, recTarget } from '@/services/studio/record'
import ReadyList from './ReadyList.vue'
import ThumbPicker from './ThumbPicker.vue'
import BroadcastForm, { type Draft } from './BroadcastForm.vue'
import { cancelStart, dayTime, hhmm, planStart, planned, ymd } from './plannedStart'

// Okno transmisji: co nadajemy (nowa ze szczegółami jak w YouTube Studio albo zaplanowana, z edycją), kiedy (teraz, za chwilę,
// zaplanuj na godzinę — wtedy widzowie widzą zapowiedź), jakość, nagrywanie i gotowość. Start i odliczanie robi to okno.
const props = defineProps<{ plan?: boolean, editId?: string }>()
const emit = defineEmits<{ close: [] }>()
const { yt, ytBusy, ytError, ytWarn, upcoming, chosenId, chosen, newTitle, createNew, saveBroadcast, removeBroadcast, goLive, liveOn, liveError, engine, readiness, readyCount, readyTotal, lyricsInfo, service, autoKbps, openCfg } = useDesk()

const svc = computed(() => service.value || nearestService.value)
const svcAt = computed(() => (svc.value ? new Date(`${svc.value.date}T${serviceTime(svc.value)}`).getTime() : 0))

// kiedy: teraz, za N minut albo zaplanowana na YouTube (domyślnie godzina nabożeństwa, gdy jeszcze nie minęła)
const mode = ref<'now' | 'in' | 'plan'>(props.plan ? 'plan' : 'now')
const inMin = ref(5)
const atDay = ref(''), atTime = ref('')
function suggest() {
  const b = chosen.value, t = b?.start && new Date(b.start).getTime() > Date.now() ? new Date(b.start).getTime() : svcAt.value > Date.now() + 5 * 60000 ? svcAt.value : Math.ceil((Date.now() + 15 * 60000) / 900000) * 900000
  atDay.value = ymd(t); atTime.value = hhmm(t)
}
if (props.plan) chosenId.value = 'new'
if (props.editId) chosenId.value = props.editId
watch(chosenId, suggest, { immediate: true })
const atMs = computed(() => new Date(`${atDay.value}T${atTime.value || '00:00'}`).getTime() || 0)
const planBad = computed(() => (mode.value === 'plan' && atMs.value < Date.now() + 60000 ? 'Wybierz godzinę w przyszłości.' : ''))
// '' — start ręczny; liczba — ile minut przed godziną aplikacja sama zaczyna nadawać
const auto = ref<string>(planned.at && planned.id === chosenId.value ? '0' : '')
const inAt = computed(() => Date.now() + inMin.value * 60000)

// edycja zaplanowanej transmisji
const draft = ref<Draft | null>(null), editBusy = ref(false), editErr = ref('')
watch(chosenId, () => { draft.value = null; editErr.value = '' })
async function openEdit() {
  const b = chosen.value
  if (!b) return
  editBusy.value = true; editErr.value = ''
  const d = await api.ytDetails(b.id).catch((e: Error) => ({ error: e.message }))
  editBusy.value = false
  if (d?.error) { editErr.value = d.error; return }
  draft.value = { title: d.title, description: d.description, privacy: d.privacy, kids: d.kids, dvr: d.dvr, embed: d.embed, latency: d.latency, category: d.category, tags: (d.tags || []).join(', '), playlist: '' }
}
if (props.editId) onMounted(openEdit)
async function saveEdit() {
  const b = chosen.value, d = draft.value
  if (!b || !d) return false
  if (!d.title.trim()) { editErr.value = 'Wpisz tytuł.'; return false }
  editErr.value = ''
  const start = mode.value === 'plan' && !planBad.value ? new Date(atMs.value).toISOString() : b.start
  const r = await saveBroadcast(b.id, { ...d, title: d.title.trim(), tags: tagList(d.tags), start })
  if (!r || r.error) { editErr.value = r?.error || 'Nie udało się zapisać.'; return false }
  draft.value = null
  return true
}
async function remove() { const b = chosen.value; if (b && await removeBroadcast(b)) { if (planned.id === b.id) cancelStart(); emit('close') } }

// miniatura
const thumb = ref(''), picking = ref(false)
let thumbTurn = 0
watch(() => [svc.value?.id, svc.value?.sermonTitle, svc.value?.passage, svc.value?.speaker, svc.value?.date, svc.value && thumbTag(svc.value)], async () => {
  const n = ++thumbTurn, im = svc.value && yt.value.loggedIn ? await sermonThumb(svc.value).catch(() => '') : ''
  if (n === thumbTurn) thumb.value = im
}, { immediate: true, deep: true })

const showReady = ref(false)
const recTo = computed(() => { const t = recTarget(); return t ? 'na pendrive ' + t.root : 'na komputer' })
const blocked = computed(() => ytBusy.value || (engine.value === 'simple' && !settings.streamVideo))

async function start() {
  if (mode.value === 'plan') { plan(); return }
  if (draft.value && !(await saveEdit())) return
  const bad = readiness.value.filter(r => r.cls === 'bad').map(r => r.k + ': ' + r.v)
  if (bad.length && !(await ask('Przed startem brakuje:\n\n' + bad.join('\n') + '\n\nRozpocząć mimo to?'))) return
  cancelStart()
  if (mode.value === 'in') { const id = chosenId.value; planStart(inAt.value, () => run(id)) } else goLive()
  emit('close')
}
// start o czasie: ta transmisja, którą zaplanowano, choćby w międzyczasie wybrano inną
function run(id: string) { if (liveOn.value) return; if (id === 'new' || upcoming.value.some(b => b.id === id)) chosenId.value = id; goLive() }
// Zaplanuj: transmisja od razu widoczna na kanale z datą i godziną; aplikacja może sama zacząć nadawać.
async function plan() {
  if (planBad.value) return
  const at = atMs.value, start = new Date(at).toISOString()
  ytWarn.value = ''
  let id = chosen.value?.id || ''
  if (!id) { const r = await createNew(start); if (!r?.id) return; id = r.id }
  else if (draft.value) { if (!(await saveEdit())) return }
  else if (new Date(chosen.value!.start).getTime() !== at) {
    const b = chosen.value!, r = await saveBroadcast(id, { title: b.title, description: b.description, privacy: b.privacy, start })
    if (!r || r.error) return
  }
  if (auto.value !== '') planStart(Math.max(Date.now() + 1000, at - +auto.value * 60000), () => run(id), id)
  else if (planned.id === id) cancelStart()
  if (!ytWarn.value) emit('close')
}
function moreSettings() { emit('close'); openCfg() }
const kbpsText = computed(() => ((+settings.streamKbps || autoKbps.value) / 1000).toLocaleString('pl') + ' Mb/s' + (+settings.streamKbps ? '' : ' (auto)'))
</script>

<template>
  <Teleport to="body">
    <div class="overlay gl-overlay" @click.self="emit('close')" @keydown.esc.stop="emit('close')">
      <div class="modal gl" role="dialog" aria-modal="true" aria-label="Transmisja">
        <div class="modal-head">
          <h3>{{ mode === 'plan' ? 'Zaplanuj transmisję' : 'Rozpocznij transmisję' }}</h3>
          <button class="iconbtn" aria-label="Zamknij" @click="emit('close')"><Icon name="x" /></button>
        </div>

        <section class="gl-sec">
          <h4>Co nadajemy</h4>
          <div class="gl-what">
            <button type="button" class="gl-thumb" title="Wybierz wygląd miniatury" aria-label="Wybierz wygląd miniatury" @click="picking = true"><img v-if="thumb" :src="thumb" alt="Miniatura transmisji"><span>Zmień</span></button>
            <div class="gl-fields">
              <label class="fld"><span>Transmisja</span><select v-model="chosenId">
                <option v-for="b in upcoming" :key="b.id" :value="b.id">{{ b.title }}{{ when(b) ? ', ' + when(b) : '' }} · {{ PRIVACY[b.privacy] || b.privacy }}</option>
                <option value="new">Nowa: „{{ newTitle }}”</option>
              </select></label>
              <template v-if="chosen && !draft">
                <span class="gl-muted">Widoczność: {{ PRIVACY[chosen.privacy] || chosen.privacy }}</span>
                <span class="gl-row"><button type="button" class="small" :disabled="editBusy" @click="openEdit"><Icon name="pencil" />{{ editBusy ? 'Wczytuję…' : 'Zmień tytuł, opis i ustawienia' }}</button><button v-if="!['live', 'liveStarting', 'testing'].includes(chosen.status)" type="button" class="linkbtn gl-del" @click="remove">Usuń</button></span>
              </template>
              <label class="gl-check"><input class="sw" type="checkbox" :checked="settings.ytAutoThumb !== false" @change="settings.ytAutoThumb = ($event.target as HTMLInputElement).checked"> Ustaw tę miniaturę na YouTube</label>
            </div>
          </div>
          <BroadcastForm v-if="chosenId === 'new'" />
          <template v-else-if="draft">
            <BroadcastForm v-model:edit="draft" />
            <div class="gl-row"><button type="button" class="primary small" :disabled="ytBusy" @click="saveEdit">{{ ytBusy ? 'Zapisuję…' : 'Zapisz na YouTube' }}</button><button type="button" class="small" @click="draft = null">Nie zmieniaj</button></div>
          </template>
          <p v-if="editErr" class="note bad" role="alert">{{ editErr }}</p>
        </section>

        <section class="gl-sec">
          <h4>Kiedy</h4>
          <div class="gl-seg" role="group" aria-label="Kiedy rozpocząć">
            <button type="button" class="small" :class="{ on: mode === 'now' }" :aria-pressed="mode === 'now'" @click="mode = 'now'">Teraz</button>
            <button type="button" class="small" :class="{ on: mode === 'in' }" :aria-pressed="mode === 'in'" @click="mode = 'in'">Za kilka minut</button>
            <button type="button" class="small" :class="{ on: mode === 'plan' }" :aria-pressed="mode === 'plan'" @click="mode = 'plan'">Zaplanuj</button>
          </div>
          <div v-if="mode === 'in'" class="gl-seg" role="group" aria-label="Za ile minut">
            <button v-for="m in [1, 3, 5, 10, 15]" :key="m" type="button" class="small" :class="{ on: inMin === m }" :aria-pressed="inMin === m" @click="inMin = m">{{ m }} min</button>
          </div>
          <template v-if="mode === 'plan'">
            <div class="gl-row">
              <label class="fld"><span>Dzień</span><input v-model="atDay" type="date" :min="ymd(Date.now())"></label>
              <label class="fld"><span>Godzina</span><input v-model="atTime" type="time"></label>
              <span v-if="planBad" class="gl-bad">{{ planBad }}</span>
            </div>
            <label class="fld gl-row gl-auto"><span>Nadawanie</span><select v-model="auto"><option value="">zacznę sam przyciskiem</option><option value="0">zacznie się samo o tej godzinie</option><option v-for="m in [5, 10, 15]" :key="m" :value="String(m)">zacznie się samo {{ m }} min wcześniej</option></select></label>
            <p class="gl-muted">Transmisja od razu pojawi się na kanale z datą i odliczaniem.{{ auto !== '' ? ' Aplikacja musi być wtedy włączona.' : '' }}</p>
          </template>
          <p v-if="mode === 'in'" class="gl-muted">Odliczanie widać na przycisku w nagłówku. Tam też je anulujesz.</p>
        </section>

        <section v-if="mode !== 'plan'" class="gl-sec">
          <h4>Przy starcie</h4>
          <label class="gl-check"><input class="sw" v-model="settings.recAuto" type="checkbox"> Nagrywaj razem z transmisją <span class="gl-muted">{{ rec.on ? 'nagrywanie już trwa' : recTo }}</span></label>
          <div class="gl-row gl-q">
            <label class="fld"><span>Rozdzielczość</span><select v-model="settings.streamQuality"><option value="1080">1080p</option><option value="720">720p</option></select></label>
            <label class="fld"><span>Klatki</span><select v-model.number="settings.streamFps"><option :value="25">25</option><option :value="30">30</option><option :value="50">50</option><option :value="60">60</option></select></label>
            <label class="fld"><span>Przepływność</span><select v-model.number="settings.streamKbps"><option :value="0">auto ({{ (autoKbps / 1000).toLocaleString('pl') }} Mb/s)</option><option v-for="v in [3000, 4500, 6000, 8000, 10000, 12000]" :key="v" :value="v">{{ (v / 1000).toLocaleString('pl') }} Mb/s</option></select></label>
          </div>
          <span class="gl-muted">Napisy: {{ lyricsInfo }} · <button class="linkbtn" @click="moreSettings">więcej ustawień (rzutnik, dźwięk, koder)</button></span>
        </section>

        <section v-if="mode !== 'plan'" class="gl-sec">
          <button class="gl-ready" :class="{ full: readyCount === readyTotal }" :aria-expanded="showReady" @click="showReady = !showReady">
            <b>Gotowość {{ readyCount }} z {{ readyTotal }}</b><span>{{ showReady ? 'Zwiń' : 'Pokaż listę' }}</span><Icon :name="showReady ? 'up' : 'down'" />
          </button>
          <ReadyList v-if="showReady" all />
        </section>

        <p v-if="liveError" class="note bad">{{ liveError }}</p>
        <p v-if="mode === 'plan' && ytError" class="note bad" role="alert">{{ ytError }}</p>
        <p v-if="ytWarn" class="note bad" role="alert">{{ ytWarn }}</p>
        <div class="gl-foot">
          <span v-if="mode === 'plan'" class="gl-muted"></span>
          <span v-else class="gl-muted">{{ kbpsText }} · {{ settings.streamQuality === '720' ? '720p' : '1080p' }}{{ settings.streamFps || 30 }}</span>
          <button class="gl-cancel" @click="emit('close')">Anuluj</button>
          <button class="gl-go" :class="{ plan: mode === 'plan' }" :disabled="mode === 'plan' ? ytBusy || !!planBad : blocked" @click="start"><i v-if="mode !== 'plan'"></i>{{ mode === 'now' ? 'Rozpocznij teraz' : mode === 'in' ? 'Rozpocznij za ' + inMin + ' min' : ytBusy ? 'Zapisuję…' : 'Zaplanuj na ' + dayTime(atMs) }}</button>
        </div>
      </div>
    </div>
  </Teleport>
  <ThumbPicker v-if="picking" @close="picking = false" />
</template>

<style scoped>
.gl-overlay { z-index: 70; }
.gl { width: min(640px, 100%); display: flex; flex-direction: column; }
.gl :deep(.icon) { width: 16px; height: 16px; }
.gl-sec { flex: none; display: flex; flex-direction: column; gap: 10px; padding: 12px 0; }
.gl-sec + .gl-sec { border-top: 1px solid var(--line); }
.gl .gl-sec h4 { margin: 0; font-size: 13px; font-weight: 600; letter-spacing: 0; text-transform: none; color: var(--text); }
.gl-what { display: grid; grid-template-columns: 150px minmax(0, 1fr); gap: 12px; align-items: start; }
.gl-thumb { position: relative; display: block; width: 100%; min-height: 0; padding: 0; border: 0; cursor: pointer; aspect-ratio: 16 / 9; border-radius: 8px; overflow: hidden; background: var(--panel2); }
.gl-thumb span { position: absolute; left: 6px; bottom: 6px; padding: 3px 8px; border-radius: 6px; background: rgba(0, 0, 0, .72); color: #fff; font-size: 12px; font-weight: 600; }
.gl-thumb img { display: block; width: 100%; height: 100%; object-fit: cover; }
.gl-fields { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.gl-fields select { width: 100%; }
.gl-seg { display: flex; flex-wrap: wrap; gap: 4px; }
.gl-seg .on { background: var(--accent); color: var(--accent-ink, #000); }
.gl-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.gl .gl-q label { display: flex; flex-direction: column; gap: 4px; margin: 0; flex: 1; min-width: 110px; }
.gl .gl-check { display: flex; align-items: center; gap: 8px; margin: 0; color: var(--text); font-size: 13px; }
.gl-muted { color: var(--muted); font-size: 12.5px; margin: 0; }
.gl-ready { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 10px; border: 0; border-radius: 10px; background: var(--panel2); text-align: left; }
.gl-ready b { flex: 1; color: var(--warn, #e5a93b); }
.gl-ready.full b { color: var(--ok); }
.gl-ready span { color: var(--muted); font-size: 12px; font-weight: 500; }
.gl-foot { position: sticky; bottom: -21px; z-index: 1; display: flex; align-items: center; gap: 8px; margin-bottom: -21px; padding: 14px 0 21px; border-top: 1px solid var(--line); background: var(--panel); }
.gl-foot .gl-muted { flex: 1; }
.gl-go { display: inline-flex; align-items: center; gap: 8px; padding: 0 16px; height: 36px; border: 0; border-radius: 999px; background: #e5484d; color: #fff; font-weight: 800; }
.gl-go i { width: 9px; height: 9px; border-radius: 50%; background: #fff; }
.gl-go:hover:not(:disabled) { background: #f05a5f; }
.gl-go:disabled { opacity: .5; }
.gl-go.plan { background: var(--accent); color: var(--accent-ink, #000); }
.gl-go.plan:hover:not(:disabled) { background: var(--accent); filter: brightness(1.08); }
.gl-bad { color: #ff8a8d; font-size: 12.5px; }
.gl .gl-auto { margin: 0; font-size: 13px; color: var(--text); }
.gl-row .small { display: inline-flex; align-items: center; gap: 6px; }
.gl-del { color: #ff8a8d; }
</style>
