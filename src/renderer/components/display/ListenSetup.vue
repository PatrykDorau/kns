<script setup lang="ts">
// Wejście dźwięku i model rozpoznawania — wspólne dla „Pieśń po śpiewie” i ekranu próby.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { api, settings } from '@/stores'
import { inputs } from '@/services/songDetect/input'
import { downloadListen, listen, listenInput, listenModel, listenReady, refreshListen, reopenListen, stopListen } from '@/stores/songListen'

const devices = ref<string[]>([])
const load = async () => { devices.value = [...new Set((await inputs().catch(() => [])).map(d => d.label).filter(Boolean))] }
onMounted(() => { load(); refreshListen(); navigator.mediaDevices.addEventListener('devicechange', load) })
onBeforeUnmount(() => navigator.mediaDevices.removeEventListener('devicechange', load))
function pickInput(e: Event) { settings.listenInput = (e.target as HTMLSelectElement).value; reopenListen() }
async function pickModel(e: Event) { settings.listenModel = (e.target as HTMLSelectElement).value; await refreshListen(); if (listenReady.value) reopenListen(); else stopListen() }
const MODELS = [['small', 'Szybki (190 MB, zalecany)'], ['turbo', 'Dokładniejszy (574 MB, na mocny komputer)']]
const size = computed(() => (listenModel.value === 'small' ? 190 : 574) + (listen.info?.program ? 0 : 9))
</script>

<template>
  <div class="ls">
    <label><span>Wejście dźwięku</span>
      <select :value="listenInput" @change="pickInput">
        <option value="" disabled>Wybierz…</option>
        <option v-if="listenInput && !devices.includes(listenInput)" :value="listenInput">{{ listenInput }} (niepodłączone)</option>
        <option v-for="d in devices" :key="d" :value="d">{{ d }}</option>
      </select>
    </label>
    <label><span>Model</span><select :value="listenModel" @change="pickModel"><option v-for="[id, n] in MODELS" :key="id" :value="id">{{ n }}</option></select></label>
    <div v-if="listen.info && !listenReady" class="ln-dl">
      <template v-if="listen.pct >= 0"><span>Pobieram: {{ listen.pct }}%</span><progress :value="listen.pct" max="100"></progress><button class="small" @click="api.whisperCancel()">Przerwij</button></template>
      <template v-else><span>Model trzeba raz pobrać z internetu ({{ size }} MB).</span><button class="small primary" @click="downloadListen"><Icon name="import" />Pobierz</button></template>
    </div>
  </div>
</template>

<style scoped>
.ls { display: grid; gap: 10px; }
.ls label { display: grid; grid-template-columns: 130px minmax(0, 1fr); align-items: center; gap: 10px; margin: 0; font-size: 13.5px; color: var(--muted); }
.ls select { min-width: 0; color: var(--text); }
.ln-dl { display: flex; align-items: center; gap: 10px; font-size: 13.5px; }
.ln-dl span { flex: 1; }
.ln-dl progress { flex: 1; min-width: 0; accent-color: var(--accent); }
</style>
