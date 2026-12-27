<script setup lang="ts">
import InfoTip from '@/components/common/InfoTip.vue'
import { computed, onBeforeUnmount, ref } from 'vue'
import { FOCUS, saveManualCal, startZoom, stopZoom, type Gimbal } from '@/services/gimbal'

// Kalibracja ręczna silnika F: 1) szybkość, 2) kręcisz w jedną stronę, aż obraz przestanie się zmieniać → „To jest koniec”,
// 3) to samo w drugą stronę, 4) zapas przed końcami → „Zapisz”. Silnik jedzie tylko z wybraną szybkością (stałą) —
// od tego zależy, że pozycja = ostrość. Zmiana szybkości w trakcie zaczyna od nowa.
const props = defineProps<{ g: Gimbal }>()
const emit = defineEmits<{ done: [], cancel: [] }>()
const RATES: [number, string][] = [[600, 'wolno'], [1200, 'średnio'], [2400, 'szybko'], [4000, 'bardzo szybko']]
const rate = ref(1200)
const step = ref<1 | 2 | 3>(1)
const a = ref<number | null>(null), b = ref<number | null>(null)
const keepA = ref(30), keepB = ref(30)
const err = ref(''), saving = ref(false)
const pos = computed(() => props.g.motors[FOCUS]?.pos ?? null)
const atLimit = computed(() => pos.value != null && (pos.value <= 0 || pos.value >= 4095))
const holding = ref(0)

function down(dir: number) { holding.value = dir; startZoom(props.g, dir, FOCUS, rate.value, true) }
function up() { if (holding.value) { holding.value = 0; stopZoom(props.g, FOCUS) } }
onBeforeUnmount(up)
function setRate(v: number) { rate.value = v; step.value = 1; a.value = b.value = null; err.value = '' }
function mark() {
  if (pos.value == null) return
  if (step.value === 1) { a.value = pos.value; step.value = 2; return }
  if (Math.abs(pos.value - a.value!) < 200) { err.value = 'Drugi koniec jest za blisko pierwszego — kręć w drugą stronę, aż obraz przestanie się zmieniać.'; return }
  b.value = pos.value; step.value = 3; err.value = ''
}
const span = computed(() => a.value != null && b.value != null ? Math.abs(b.value - a.value) : 0)
const usable = computed(() => span.value - keepA.value - keepB.value)
async function save() {
  saving.value = true
  err.value = await saveManualCal(props.g, a.value!, b.value!, rate.value, keepA.value, keepB.value)
  saving.value = false
  if (!err.value) emit('done')
}
const num = (e: Event) => Math.max(0, Math.min(500, Math.round(+(e.target as HTMLInputElement).value || 0)))
</script>

<template>
  <div class="fcm">
    <div class="fcm-row">
      <span class="fcm-lbl">Szybkość <InfoTip>Tę samą szybkość silnik będzie miał zawsze. Szybciej — cały zakres ostrości na mniejszym kawałku ruchu silnika; jeśli silnik dojdzie do końca swojego zakresu przed końcem ostrości, wybierz szybciej.</InfoTip></span>
      <span class="fcm-seg" role="group" aria-label="Szybkość silnika w kalibracji">
        <button v-for="[v, name] in RATES" :key="v" type="button" class="small" :class="{ on: rate === v }" :aria-pressed="rate === v" @click="setRate(v)">{{ name }}</button>
      </span>
    </div>

    <ol class="fcm-steps">
      <li :class="{ on: step === 1, done: step > 1 }">Kręć w jedną stronę, aż obraz przestanie się zmieniać → <b>To jest koniec</b><span v-if="a != null"> · {{ a }}</span></li>
      <li :class="{ on: step === 2, done: step > 2 }">Teraz w drugą stronę, do drugiego końca → <b>To jest drugi koniec</b><span v-if="b != null"> · {{ b }}</span></li>
      <li :class="{ on: step === 3 }">Zapas przed końcami i zapis</li>
    </ol>

    <div v-if="step < 3" class="fcm-drive">
      <button type="button" class="fcm-hold" :class="{ on: holding < 0 }" aria-label="Kręć w stronę 0 (przytrzymaj)" @pointerdown.prevent="down(-1)" @pointerup="up" @pointerleave="up" @pointercancel="up">◀ przytrzymaj</button>
      <span class="fcm-pos" :class="{ bad: atLimit }">{{ pos ?? '—' }}</span>
      <button type="button" class="fcm-hold" :class="{ on: holding > 0 }" aria-label="Kręć w stronę 4095 (przytrzymaj)" @pointerdown.prevent="down(1)" @pointerup="up" @pointerleave="up" @pointercancel="up">przytrzymaj ▶</button>
      <button type="button" class="primary small" :disabled="pos == null" @click="mark">{{ step === 1 ? 'To jest koniec' : 'To jest drugi koniec' }}</button>
    </div>
    <p v-if="atLimit && step < 3" class="fcm-err">Silnik doszedł do końca swojego zakresu. Jeśli obraz wciąż się zmieniał — wybierz większą szybkość i zacznij od nowa.</p>

    <div v-if="step === 3" class="fcm-keep">
      <label class="fld"><span>Zapas przy pierwszym końcu</span><input type="number" min="0" max="500" step="5" :value="keepA" @input="keepA = num($event)"> j.</label>
      <label class="fld"><span>Zapas przy drugim końcu</span><input type="number" min="0" max="500" step="5" :value="keepB" @input="keepB = num($event)"> j.</label>
      <p class="fcm-hint">Zakres: {{ span }} j., po odjęciu zapasu: <b>{{ usable }}</b> j. Silnik nigdy nie dojedzie bliżej końca niż zapas.</p>
      <span class="fcm-row">
        <button type="button" class="primary small" :disabled="saving || usable < 100" @click="save">{{ saving ? 'Zapisuję…' : 'Zapisz kalibrację' }}</button>
        <button type="button" class="small" @click="setRate(rate)">Od nowa</button>
      </span>
    </div>
    <p v-if="err" class="fcm-err" role="status">{{ err }}</p>
    <button type="button" class="linkbtn fcm-cancel" @click="up(); emit('cancel')">Anuluj kalibrację</button>
  </div>
</template>

<style scoped>
.fcm { display: flex; flex-direction: column; gap: 10px; padding: 12px; border-radius: 10px; background: var(--panel2); }
.fcm-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.fcm-lbl { font-size: 13px; color: var(--muted); }
.fcm-seg { display: inline-flex; flex-wrap: wrap; gap: 4px; }
.fcm-seg button.on { border-color: var(--accent); color: var(--text); background: color-mix(in srgb, var(--accent) 16%, transparent); }
.fcm-hint { margin: 0; font-size: 12px; color: var(--muted); }
.fcm-steps { margin: 0; padding-left: 20px; display: grid; gap: 4px; font-size: 13px; color: var(--muted); }
.fcm-steps li.on { color: var(--text); }
.fcm-steps li.done { color: #3ccf73; }
.fcm-drive { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.fcm-hold { touch-action: none; user-select: none; min-width: 120px; }
.fcm-hold.on { border-color: var(--accent); color: var(--accent); }
.fcm-pos { min-width: 52px; text-align: center; font-weight: 700; font-variant-numeric: tabular-nums; }
.fcm-pos.bad { color: #ff8a8d; }
.fcm-keep { display: flex; flex-direction: column; gap: 8px; font-size: 13px; }
.fcm-keep label { display: flex; align-items: center; gap: 8px; color: var(--muted); }
.fcm-keep input { width: 80px; }
.fcm-err { margin: 0; font-size: 12px; color: #ff8a8d; }
.fcm-cancel { align-self: flex-start; font-size: 12px; }
</style>
