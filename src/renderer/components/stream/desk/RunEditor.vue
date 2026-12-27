<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Icon from '@/components/common/Icon.vue'
import InfoTip from '@/components/common/InfoTip.vue'
import { ask } from '@/utils/ask'
import { label, settings } from '@/stores'
import { useDesk } from '@/composables/stream/useStreamDesk'
import { mediaKind } from '@/composables/stream/useStudioMedia'
import { editStep, ends, hasAnn, hasBoard, lookText, realScene, resetRun, runOnly, runTouched, setRunLook, setRunOnly, shotNames, stepLook, type RunStep, type useRun } from '@/composables/stream/useRun'
import { ANN_MEDIA, allScenes, lookShot, myScene, sceneName, slideCandidates, studio } from '@/services/studio'
import { BOARD, presetsOf } from '@/services/studio/presets'
import type { RunLook } from '@/types/settings'

// Okno przebiegu: po lewej punkty (przeciąganie, dodawanie, chowanie), po prawej wszystko o wybranym punkcie — nazwa, godzina, scena
// z zawartością, ujęcie i nakładki — z obrazkiem, jak to wyjdzie. Każda zmiana zapisuje się od razu i nie rusza wizji.
const props = defineProps<{ run: ReturnType<typeof useRun>; start?: string }>()
const emit = defineEmits<{ close: [] }>()
const { quick, svcId, steps, every, isHidden, look, planned, current, ready, mark, prepare, place, shift, addStep, removeStep, showStep } = props.run
const { service, mediaList } = useDesk()

const at = ref(props.start || '')
const sel = computed(() => every.value.find(s => s.key === at.value) || every.value[0])
const hid = computed(() => isHidden(sel.value.key))
const l = computed<RunLook>(() => look(sel.value))
const val = (e: Event) => (e.target as HTMLInputElement).value
function set(patch: Partial<RunLook>) {
  setRunLook(sel.value.key, svcId.value, patch)
  if (ready.value?.key === sel.value.key && !studio.direct) prepare(sel.value) // już na podglądzie — podgląd idzie za zmianą
}
// inna scena: preset, materiał i ogłoszenia poprzedniej już nie pasują
function setSceneOf(id: string) { set({ scene: id, preset: '', ann: '', annOnly: [], media: '' }) }
function text(field: 'name' | 'detail' | 'time', e: Event) {
  const el = e.target as HTMLInputElement
  editStep(sel.value, svcId.value, { [field]: el.value })
  nextTick(() => { el.value = sel.value[field] }) // wyczyszczone pole wraca do tego, co w planie
}

/* wybory */
const scenes = computed(() => allScenes().filter(x => x !== 'break'))
const mine = computed(() => scenes.value.filter(x => myScene(x))), basic = computed(() => scenes.value.filter(x => !myScene(x)))
const lost = computed(() => l.value.scene !== realScene(l.value))
const presets = computed(() => (hasBoard(l.value) ? presetsOf(BOARD[myScene(l.value.scene)?.scene || l.value.scene]) : []))
const isMedia = computed(() => l.value.scene === 'media')
const noMedia = computed(() => !!l.value.media && l.value.media !== ANN_MEDIA && !mediaList.value.some(x => x.id === l.value.media))
const noAnn = computed(() => !!l.value.ann && !['app', 'pick'].includes(l.value.ann) && !mediaList.value.some(x => x.id === l.value.ann))
const slides = computed(() => slideCandidates().filter(s => !s.sermon))
const picked = computed(() => l.value.annOnly || [])
const toggleAnn = (id: string) => set({ annOnly: picked.value.includes(id) ? picked.value.filter(x => x !== id) : [...picked.value, id] })
const shots = computed(shotNames)
const flags = computed(() => [['lower', 'Pasek mówcy', 'text'], ['prayer', 'Modlitwa', 'heart'], ['lyrics', 'Napisy pieśni', 'music']] as ['lower' | 'prayer' | 'lyrics', string, string][])

/* obrazek punktu: po zmianie i jeszcze raz, gdy doczytają się grafiki */
const pic = ref('')
let t1 = 0, t2 = 0
const draw = () => { pic.value = lookShot(stepLook(l.value)) }
watch(() => JSON.stringify([sel.value.key, l.value, settings.studioPresets?.length]), () => { clearTimeout(t1); clearTimeout(t2); t1 = window.setTimeout(draw, 60); t2 = window.setTimeout(draw, 1400) }, { immediate: true })
onBeforeUnmount(() => { clearTimeout(t1); clearTimeout(t2) })

/* zakres zmian */
const only = computed(() => runOnly(svcId.value))
const day = computed(() => (service.value?.date || '').split('-').reverse().slice(0, 2).join('.'))
async function scope(on: boolean) {
  if (on === only.value) return
  if (!on && !await ask('Zmiany zrobione tylko dla tego nabożeństwa znikną i wróci wspólny przebieg.', { ok: 'Wróć do wspólnego' })) return
  setRunOnly(svcId.value, on)
}
async function reset() { if (await ask(quick ? 'Przywrócić akcje na start? Twoje akcje znikną.' : only.value ? 'Przywrócić przebieg z planu tylko w tym nabożeństwie?' : 'Przywrócić przebieg z planu? Twoje punkty, kolejność i sceny punktów znikną.', { ok: 'Przywróć', danger: true })) resetRun(svcId.value) }

/* lista */
const listEl = ref<HTMLElement | null>(null)
function open(key: string) { at.value = key; nextTick(() => listEl.value?.querySelector('.re-row.on')?.scrollIntoView({ block: 'nearest' })) }
function add() { open(addStep(sel.value.key === '_end' ? steps.value.at(-2)!.key : sel.value.key)); focusName() }
function copy() { open(addStep(sel.value.key === '_end' ? steps.value.at(-2)!.key : sel.value.key, sel.value)); focusName() }
const nameEl = ref<HTMLInputElement | null>(null)
const focusName = () => nextTick(() => { nameEl.value?.focus(); nameEl.value?.select() })
// chowanie i usuwanie na dwa kliknięcia; schowany punkt zostaje na liście (wyszarzony), więc zawsze widać, skąd go przywrócić
const sure = ref('')
let sureT = 0
watch(at, () => { sure.value = '' })
onBeforeUnmount(() => clearTimeout(sureT))
function remove() {
  const s = sel.value
  clearTimeout(sureT)
  if (sure.value !== s.key) { sure.value = s.key; sureT = window.setTimeout(() => { sure.value = '' }, 4000); return }
  sure.value = ''
  if (s.own) { const i = every.value.findIndex(x => x.key === s.key); at.value = (every.value[i + 1] || every.value[i - 1]).key }
  removeStep(s)
}
const drag = ref(''), over = ref('')
function drop(to: string) { if (drag.value && drag.value !== to) place(drag.value, to); drag.value = ''; over.value = '' }
const canUp = computed(() => !ends(sel.value.key) && steps.value.findIndex(s => s.key === sel.value.key) > (quick ? 0 : 1))
const canDown = computed(() => !ends(sel.value.key) && !hid.value && steps.value.findIndex(s => s.key === sel.value.key) < steps.value.length - (quick ? 1 : 2))
function send(s: RunStep) { prepare(s); emit('close') }

const box = ref<HTMLElement | null>(null)
onMounted(() => { box.value?.focus(); open(sel.value.key) })
</script>

<template>
  <Teleport to="body">
    <div class="overlay re-ov" @click.self="emit('close')" @keydown.esc="emit('close')">
      <div ref="box" class="modal re" role="dialog" aria-modal="true" :aria-label="quick ? 'Szybkie akcje' : 'Przebieg nabożeństwa'" tabindex="-1">
        <div class="modal-head">
          <h3 v-if="quick">Szybkie akcje <InfoTip>Klik w akcję ustawia na podglądzie scenę z nakładkami i ujęciem. Widzowie zobaczą ją po „Na wizję”. Zmiany zapisują się od razu.</InfoTip></h3>
          <h3 v-else>Przebieg nabożeństwa <InfoTip>Zmiany zapisują się od razu i nie ruszają tego, co na wizji. Nazwy i godziny biorą się z planu, dopóki ich tu nie zmienisz. Kolejne punkty tego samego rodzaju mają osobne ustawienia, np. pierwsze i drugie ogłoszenia.</InfoTip></h3>
          <span class="spacer"></span>
          <span v-if="svcId && !quick" class="seg re-scope" role="group" aria-label="Których nabożeństw dotyczą zmiany">
            <button :class="{ on: !only }" :aria-pressed="!only" title="Ten sam układ na każdym nabożeństwie" @click="scope(false)">Każde nabożeństwo</button>
            <button :class="{ on: only }" :aria-pressed="only" title="Zmiany tylko na to jedno nabożeństwo" @click="scope(true)">Tylko {{ day || 'to' }}</button>
          </span>
          <button class="iconbtn" aria-label="Zamknij" @click="emit('close')"><Icon name="x" /></button>
        </div>
        <p v-if="!planned && !quick" class="note">To nabożeństwo nie ma programu w planie, więc widać typowy przebieg.</p>

        <div class="re-body">
          <div class="re-left">
            <ol ref="listEl" class="re-list">
              <li v-for="s in every" :key="s.key" class="re-row" :class="{ hid: isHidden(s.key), on: s.key === sel.key, over: over === s.key && drag !== s.key && s.key !== '_start' }"
                  :draggable="!ends(s.key)" @dragstart="drag = s.key" @dragover.prevent="over = s.key" @dragleave="over === s.key && (over = '')" @drop.prevent="drop(s.key)" @dragend="drag = ''; over = ''">
                <span class="re-grip" :class="{ none: ends(s.key) }" aria-hidden="true">⠿</span>
                <button class="re-main" :aria-pressed="s.key === sel.key" @click="open(s.key)" @dblclick="isHidden(s.key) || send(s)">
                  <span v-if="!quick" class="re-time">{{ s.time }}</span>
                  <span class="re-txt"><b>{{ s.name }}<template v-if="s.detail">: {{ s.detail }}</template></b><em>{{ lookText(look(s)) }}</em></span>
                  <i v-if="isHidden(s.key)" class="hd">schowany</i><i v-else-if="s.key === ready?.key" class="pv">podgląd</i><i v-else-if="s.key === current?.key">{{ quick ? 'na wizji' : 'teraz' }}</i>
                </button>
                <button v-if="isHidden(s.key)" class="iconbtn re-go back" :title="'Przywróć: ' + s.name" :aria-label="'Przywróć: ' + s.name" @click="showStep(s.key); open(s.key)"><Icon name="eye" /></button>
                <button v-else class="iconbtn re-go" :title="'Na podgląd: ' + s.name" :aria-label="'Na podgląd: ' + s.name" @click="send(s)"><Icon name="play" /></button>
              </li>
            </ol>
            <div class="re-tools"><button @click="add"><Icon name="plus" />{{ quick ? 'Dodaj akcję' : 'Dodaj punkt' }}</button><span class="spacer"></span><button v-if="runTouched(svcId)" class="small" @click="reset">{{ quick ? 'Przywróć na start' : 'Przywróć z planu' }}</button></div>
          </div>

          <div class="re-right" role="group" :aria-label="'Punkt: ' + sel.name">
            <img v-if="pic" class="re-pic" :src="pic" alt="Tak będzie wyglądał ten punkt">
            <div class="re-names">
              <label class="fld"><span>Nazwa</span><input ref="nameEl" :key="'n' + sel.key" :value="sel.name" maxlength="50" @change="text('name', $event)"></label>
              <label v-if="!ends(sel.key) && !quick" class="fld re-t"><span>Godzina</span><input :key="'t' + sel.key" type="time" :value="sel.time" @change="text('time', $event)"></label>
              <label v-if="!quick" class="fld re-wide"><span>Dopisek</span><input :key="'d' + sel.key" :value="sel.detail" maxlength="90" @change="text('detail', $event)"></label>
            </div>

            <div class="re-grid">
              <label class="fld"><span>Scena</span><select :value="l.scene" @change="setSceneOf(val($event))">
                <option v-if="lost" :value="l.scene">usunięta scena, będzie Kamera</option>
                <option v-for="id in basic" :key="id" :value="id">{{ sceneName(id) }}</option>
                <optgroup v-if="mine.length" label="Twoje sceny"><option v-for="id in mine" :key="id" :value="id">{{ sceneName(id) }}</option></optgroup>
              </select></label>
              <label v-if="presets.length" class="fld"><span>Wygląd planszy</span><select :value="l.preset || ''" @change="set({ preset: val($event) })">
                <option value="">{{ myScene(l.scene) ? 'jak w scenie' : 'ostatnio wybrany' }}</option><option v-for="p in presets" :key="p.id" :value="p.id">{{ p.name }}</option>
              </select></label>
              <label v-if="isMedia" class="fld"><span>Co pokazać</span><select :value="l.media || ''" @change="set({ media: val($event) })">
                <option value="">ostatnio wybrany materiał</option><option :value="ANN_MEDIA">Ogłoszenia w pętli</option>
                <option v-if="noMedia" :value="l.media">usunięty materiał</option>
                <option v-for="it in mediaList" :key="it.id" :value="it.id">{{ label(it) }} ({{ mediaKind(it).toLowerCase() }})</option>
              </select></label>
              <label v-if="hasAnn(l)" class="fld"><span>W miejscu ogłoszeń</span><select :value="l.ann || ''" @change="set({ ann: val($event) })">
                <option value="">jak w wyglądzie planszy</option><option value="app">wszystkie ogłoszenia</option><option value="pick">wybrane ogłoszenia</option>
                <option v-if="noAnn" :value="l.ann">usunięty materiał</option>
                <optgroup v-if="mediaList.length" label="Z Biblioteki"><option v-for="it in mediaList" :key="it.id" :value="it.id">{{ label(it) }} ({{ mediaKind(it).toLowerCase() }})</option></optgroup>
              </select></label>
              <label class="fld"><span>Ujęcie kamery</span><select :value="l.shot || ''" @change="set({ shot: val($event) })">
                <option value="">bez zmian</option><option v-if="l.shot && !shots.includes(l.shot)" :value="l.shot">{{ l.shot }} (brak)</option><option v-for="n in shots" :key="n" :value="n">{{ n }}</option>
              </select></label>
            </div>

            <div v-if="hasAnn(l) && l.ann === 'pick'" class="re-anns" role="group" aria-label="Ogłoszenia w tym punkcie">
              <button v-for="s in slides" :key="s.id" :class="{ on: picked.includes(s.id) }" :aria-pressed="picked.includes(s.id)" @click="toggleAnn(s.id)">
                <img v-if="s.image" :src="s.image" alt="" loading="lazy"><Icon v-else name="text" /><span>{{ s.title }}</span><Icon v-if="picked.includes(s.id)" name="check" class="re-ok" />
              </button>
              <small v-if="!picked.length" class="muted">Zaznacz ogłoszenia. Bez wyboru widać wszystkie z pętli.</small>
            </div>

            <div class="re-flags" role="group" aria-label="Nakładki">
              <button v-for="[k, name, icon] in flags" :key="k" :class="{ on: l[k] }" :aria-pressed="!!l[k]" @click="set({ [k]: !l[k] })"><Icon :name="icon" />{{ name }}</button>
            </div>

            <div class="re-foot">
              <button class="iconbtn" :disabled="!canUp" title="Wyżej" aria-label="Przesuń wyżej" @click="shift(sel.key, -1)"><Icon name="up" /></button>
              <button class="iconbtn" :disabled="!canDown" title="Niżej" aria-label="Przesuń niżej" @click="shift(sel.key, 1)"><Icon name="down" /></button>
              <button v-if="!ends(sel.key)" class="iconbtn" title="Powiel" aria-label="Powiel" @click="copy"><Icon name="copy" /></button>
              <button v-if="!ends(sel.key) && !hid && (!quick || every.length > 1)" :class="sure === sel.key ? 'del-yes re-sure' : 'iconbtn'" :title="sel.own ? 'Usuń' : 'Schowaj punkt (w planie zostaje)'" :aria-label="sel.own ? 'Usuń punkt' : 'Schowaj punkt'" @click="remove"><Icon :name="sel.own ? 'trash' : 'eyeoff'" /><template v-if="sure === sel.key">{{ sel.own ? 'Na pewno usunąć?' : 'Na pewno schować?' }}</template></button>
              <span class="spacer"></span>
              <button v-if="sel.key !== current?.key && !hid && !quick" title="Zaznacza, że trwa ten punkt. Obraz się nie zmienia." @click="mark(sel.key)">Trwa teraz</button>
              <button v-if="hid" class="primary" @click="showStep(sel.key)"><Icon name="eye" />Przywróć punkt</button>
              <button v-else class="primary" @click="send(sel)"><Icon name="play" />Na podgląd</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.re-ov { z-index: 60; }
.re { display: flex; flex-direction: column; width: min(1060px, 100%); height: min(720px, calc(100vh - 32px)); outline: none; }
.re .modal-head { display: flex; align-items: center; gap: 10px; }
.re-scope button { white-space: nowrap; }
.re-body { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 20px; }
.re-left { display: flex; flex-direction: column; min-height: 0; gap: 8px; }
.re-list { flex: 1; min-height: 0; overflow-y: auto; display: grid; align-content: start; gap: 3px; margin: 0; padding: 0; list-style: none; }
.re-row { display: flex; align-items: center; border: 1px solid transparent; border-radius: 10px; background: var(--panel2); }
.re-row:hover { background: color-mix(in srgb, var(--panel3) 65%, var(--panel2)); }
.re-row.on { border-color: rgba(255, 255, 255, .28); background: var(--panel3); }
.re-row.over { box-shadow: 0 -3px 0 -1px var(--accent); }
.re-grip { flex: none; width: 22px; text-align: center; color: var(--muted); cursor: grab; font-size: 13px; }
.re-grip.none { visibility: hidden; }
.re-main { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; height: auto; padding: 7px 4px; border: 0 !important; background: transparent !important; text-align: left; }
.re-time { flex: none; width: 38px; color: var(--muted); font-size: 12.5px; font-weight: 500; font-variant-numeric: tabular-nums; }
.re-txt { flex: 1; min-width: 0; display: grid; line-height: 1.3; }
.re-txt > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.re-txt b { font-size: 13.5px; } .re-txt em { color: var(--muted); font-size: 12px; font-style: normal; font-weight: 400; }
.re-main i { flex: none; color: #ff7b7f; font-size: 11.5px; font-style: normal; font-weight: 700; } .re-main i.pv { color: #3fbf6a; }
.re-go { flex: none; width: 32px; height: 32px; margin-right: 5px; color: var(--muted); }
.re-row:hover .re-go, .re-row.on .re-go { color: #3fbf6a; }
.re-row.hid { background: transparent; border: 1px dashed var(--line); } .re-row.hid .re-txt, .re-row.hid .re-time, .re-row.hid .re-grip { opacity: .5; }
.re-main i.hd { color: var(--muted); font-weight: 500; } .re-row .re-go.back { color: var(--text) !important; }
.re-sure { white-space: nowrap; }
.re-tools { display: flex; align-items: center; gap: 8px; }
.re-tools button, .re-foot button, .re-sure { display: inline-flex; align-items: center; gap: 6px; }
.re-right { min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; padding-right: 4px; }
.re-pic { align-self: center; width: min(100%, 38vh * 16 / 9); aspect-ratio: 16 / 9; border-radius: 10px; background: #000; }
.re-names { display: grid; grid-template-columns: minmax(0, 1fr) 118px; gap: 4px 10px; }
.re-names .re-wide { grid-column: 1 / -1; } .re-names > :first-child:nth-last-child(2) { grid-column: 1 / -1; }
.re-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 10px; }
.re .re-names .fld, .re .re-grid .fld { margin-top: 9px !important; }
.re-anns { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 6px; }
.re-anns button { display: flex; align-items: center; gap: 7px; min-width: 0; padding: 4px 8px 4px 4px; border: 1px solid var(--line); font-size: 12px; font-weight: 500; text-align: left; }
.re-anns button.on { border-color: #3fbf6a; background: color-mix(in srgb, #3fbf6a 13%, transparent); }
.re-anns img { flex: none; width: 48px; height: 27px; border-radius: 4px; object-fit: cover; }
.re-anns span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.re-anns :deep(svg) { flex: none; width: 15px; height: 15px; margin-left: 4px; } .re-anns .re-ok { color: #3fbf6a; }
.re-anns small { grid-column: 1 / -1; }
.re-flags { display: flex; flex-wrap: wrap; gap: 6px; }
.re-flags button { display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border: 1px solid var(--line); font-size: 13px; }
.re-flags button.on { border-color: #3fbf6a; background: color-mix(in srgb, #3fbf6a 15%, transparent); }
.re-flags :deep(svg) { width: 15px; height: 15px; }
.re-foot { position: sticky; bottom: 0; display: flex; align-items: center; gap: 6px; margin-top: auto; padding-top: 10px; background: var(--panel); }
@media (max-width: 820px) { .re-body { grid-template-columns: 1fr; overflow-y: auto; } .re-list, .re-right { overflow: visible; } }
</style>
