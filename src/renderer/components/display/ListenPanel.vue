<script setup lang="ts">
// Rzutnik → „Pieśń po śpiewie”: włącznik nasłuchu, wejście dźwięku, model, samodzielne włączanie i kolejność z próby.
// Logika: stores/songListen.ts.
import { onMounted, onBeforeUnmount, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import InfoTip from '@/components/common/InfoTip.vue'
import { api, label, settings } from '@/stores'
import { inputs } from '@/services/songDetect/input'
import { downloadListen, dropRehearsed, listen, listenInput, listenModel, listenReady, refreshListen, rehearsal, reopenListen, startListen, startRehearsal, stopListen, stopRehearsal, useRehearsal } from '@/stores/songListen'

const emit = defineEmits<{ close: [] }>()
const devices = ref<string[]>([])
const load = async () => { devices.value = [...new Set((await inputs().catch(() => [])).map(d => d.label).filter(Boolean))] }
onMounted(() => { load(); refreshListen(); navigator.mediaDevices.addEventListener('devicechange', load) })
onBeforeUnmount(() => navigator.mediaDevices.removeEventListener('devicechange', load))
function pickInput(e: Event) { settings.listenInput = (e.target as HTMLSelectElement).value; reopenListen() }
async function pickModel(e: Event) { settings.listenModel = (e.target as HTMLSelectElement).value; await refreshListen(); if (listenReady.value) reopenListen(); else stopListen() }
const MODELS = [['small', 'Szybki (190 MB, zalecany)'], ['turbo', 'Dokładniejszy (574 MB, na mocny komputer)']]
const size = () => (listenModel.value === 'small' ? 190 : 574) + (listen.info?.program ? 0 : 9)
const width = () => Math.max(0, Math.min(100, (listen.db + 60) / 60 * 100)) + '%'
</script>

<template>
  <div class="np" role="dialog" aria-label="Pieśń po śpiewie">
    <div class="np-head"><b>Pieśń po śpiewie</b><button class="iconbtn" aria-label="Zamknij" @click="emit('close')"><Icon name="x" /></button></div>

    <section>
      <label class="ln-row">
        <span><b>Słuchaj zespołu</b><small>Rozpoznaje śpiewane słowa i podpowiada pieśń. Dźwięk zostaje na tym komputerze i nie jest zapisywany.</small></span>
        <input class="sw" type="checkbox" :checked="listen.on" :disabled="!listen.on && (!listenReady || !listenInput)" aria-label="Słuchaj zespołu" @change="listen.on ? stopListen() : startListen()">
      </label>
      <label class="fld"><span>Wejście dźwięku</span>
        <select :value="listenInput" @change="pickInput">
          <option value="" disabled>Wybierz…</option>
          <option v-if="listenInput && !devices.includes(listenInput)" :value="listenInput">{{ listenInput }} (niepodłączone)</option>
          <option v-for="d in devices" :key="d" :value="d">{{ d }}</option>
        </select>
      </label>
      <label class="fld"><span>Model</span><select :value="listenModel" @change="pickModel"><option v-for="[id, n] in MODELS" :key="id" :value="id">{{ n }}</option></select></label>

      <div v-if="listen.info && !listenReady" class="ln-dl">
        <template v-if="listen.pct >= 0"><span>Pobieram: {{ listen.pct }}%</span><progress :value="listen.pct" max="100"></progress><button class="small" @click="api.whisperCancel()">Przerwij</button></template>
        <template v-else><span>Model trzeba raz pobrać z internetu ({{ size() }} MB).</span><button class="small primary" @click="downloadListen"><Icon name="import" />Pobierz</button></template>
      </div>

      <p v-if="listen.error" class="ln-bad" role="alert">{{ listen.error }}</p>
      <template v-if="listen.on">
        <div class="ln-level" aria-hidden="true"><i :style="{ width: width() }"></i></div>
        <p class="np-muted">
          <template v-if="listen.state === 'starting'">Wczytuję model…</template>
          <template v-else-if="listen.slow">Komputer nie nadąża z rozpoznawaniem — {{ listenModel === 'turbo' ? 'wybierz model „Szybki”' : 'podpowiedzi będą spóźnione' }}.</template>
          <template v-else-if="listen.text">Słyszę: „{{ listen.text.slice(-140) }}”</template>
          <template v-else>Słucham. Na razie nikt nie śpiewa.</template>
        </p>
      </template>
    </section>

    <section>
      <label class="ln-row">
        <span><b>Włączaj pieśni sama <InfoTip>Dotyczy tylko pieśni z listy na nabożeństwo, gdy rzutnik wyświetla. Nie rusza ukrytego ani zamrożonego obrazu, filmu i strony, a po każdej ręcznej zmianie czeka 20 sekund. Zwrotki przełączasz ręcznie.</InfoTip></b><small>Rozpoznana pieśń z listy wchodzi na rzutnik bez klikania. Wyłączone: tylko podpowiedź z przyciskiem „Pokaż”.</small></span>
        <input v-model="settings.listenAuto" class="sw" type="checkbox" aria-label="Włączaj pieśni sama">
      </label>
    </section>

    <section>
      <h3><Icon name="checklist" />Kolejność z próby</h3>
      <p class="np-muted">Włącz przed próbą. Zapiszą się tytuły pieśni w kolejności, w jakiej zespół je śpiewa.</p>
      <div class="np-row">
        <button v-if="!listen.rehearsing" class="small" :disabled="!listenReady || !listenInput" @click="startRehearsal"><Icon name="play" />{{ rehearsal.length ? 'Zapisz próbę od nowa' : 'Zapisuj próbę' }}</button>
        <button v-else class="small primary" @click="stopRehearsal"><Icon name="check" />Zakończ zapis próby</button>
        <button v-if="rehearsal.length && !listen.rehearsing" class="small primary" title="Pieśni, których nie było na próbie, zostają na końcu listy" @click="useRehearsal"><Icon name="check" />Ustaw tę kolejność na liście</button>
      </div>
      <ol v-if="rehearsal.length" class="ln-order">
        <li v-for="s in rehearsal" :key="s.id"><span>{{ s.title || label(s) }}</span><button class="iconbtn" :aria-label="'Usuń z zapisu: ' + label(s)" title="Usuń z zapisu próby" @click="dropRehearsed(s.id)"><Icon name="x" /></button></li>
      </ol>
      <p v-else-if="listen.rehearsing" class="np-muted">Zapisuję. Czekam na pierwszą pieśń.</p>
    </section>
  </div>
</template>

<style scoped>
.np { position: absolute; z-index: 60; top: calc(100% + 6px); right: 0; width: min(460px, calc(100vw - 24px)); max-height: min(680px, 82vh); overflow: auto; padding: 12px 14px; border-radius: 14px; background: var(--panel); border: 1px solid var(--line); box-shadow: 0 16px 40px rgba(0, 0, 0, .4); display: grid; gap: 12px; text-align: left; }
.np-head { display: flex; align-items: center; justify-content: space-between; }
.np h3 { display: flex; align-items: center; gap: 6px; margin: 0 0 8px; font-size: 14px; }
.np h3 :deep(svg) { width: 16px; height: 16px; }
.np section + section { padding-top: 10px; border-top: 1px solid var(--line); }
.np-row { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
.np-muted { margin: 4px 0 0; font-size: 12.5px; color: var(--muted); }
.ln-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; cursor: pointer; }
.ln-row span { display: grid; gap: 2px; font-size: 14px; }
.ln-row small { color: var(--muted); font-size: 12.5px; line-height: 1.4; }
.np .fld { display: flex !important; margin-top: 14px !important; }
.ln-dl { display: flex; align-items: center; gap: 10px; margin-top: 10px; font-size: 13px; }
.ln-dl span { flex: 1; }
.ln-dl progress { flex: 1; min-width: 0; accent-color: var(--accent); }
.ln-bad { margin: 8px 0 0; font-size: 13px; color: #ff6b70; }
.ln-level { height: 5px; margin-top: 10px; border-radius: 3px; overflow: hidden; background: var(--panel3); }
.ln-level i { display: block; height: 100%; background: #3ccf73; transition: width .2s linear; }
.ln-order { margin: 10px 0 0; padding-left: 22px; font-size: 13.5px; }
.ln-order li::marker { color: var(--muted); }
.ln-order li { padding: 2px 0; }
.ln-order li span { display: inline-block; width: calc(100% - 40px); vertical-align: middle; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
