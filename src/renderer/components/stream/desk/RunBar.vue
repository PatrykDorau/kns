<script setup lang="ts">
import { computed, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import InfoTip from '@/components/common/InfoTip.vue'
import { useDesk } from '@/composables/stream/useStreamDesk'
import { RUN_KINDS, lookText, runLook, setRunLook, shotNames, useRun, type RunStep } from '@/composables/stream/useRun'
import { allScenes, sceneName } from '@/services/studio'

// Pasek przebiegu (pod dźwiękiem): co trwa, co następne; przycisk ustawia następny punkt na podglądzie. Lista — dowolny punkt
// i co ma się ustawić przy każdym rodzaju punktu (scena, ujęcie, nakładki).
const { service } = useDesk()
const { steps, planned, current, next, ready, late, move, prepare, waitShot } = useRun(service)
const open = ref(false), edit = ref(false)
const title = (s: RunStep) => s.name + (s.detail ? ' — ' + s.detail : '')
const kinds = computed(() => { const used = new Set(steps.value.map(s => s.cat)); return RUN_KINDS.filter(k => used.has(k[0])) })
const val = (e: Event) => (e.target as HTMLSelectElement).value
const on = (e: Event) => (e.target as HTMLInputElement).checked
function pick(s: RunStep) { prepare(s); open.value = false }
</script>

<template>
  <section class="run" aria-label="Przebieg nabożeństwa">
    <div class="run-now">
      <button class="iconbtn" :disabled="current.key === steps[0].key" title="Cofnij o punkt (bez zmian w obrazie)" aria-label="Poprzedni punkt" @click="move(-1)"><Icon name="left" /></button>
      <span class="run-txt" :title="title(current)"><small>Teraz</small><b>{{ title(current) }}</b></span>
      <button class="iconbtn" :disabled="!next" title="Pomiń: następny punkt bez zmian w obrazie" aria-label="Następny punkt" @click="move(1)"><Icon name="right" /></button>
      <button class="iconbtn" title="Cały przebieg i ustawienia punktów" aria-label="Cały przebieg" @click="open = true"><Icon name="checklist" /></button>
    </div>
    <p v-if="ready" class="run-ready" role="status"><Icon name="check" /><span><b>{{ ready.name }}</b> na podglądzie. Wyślij „Na wizję”.<template v-if="waitShot"> Kamera pojedzie wtedy do ujęcia {{ waitShot }}.</template></span></p>
    <button v-else-if="next" class="run-next" :class="{ late }" :title="'Na podgląd: ' + lookText(runLook(next.cat))" @click="prepare(next)">
      <span class="run-txt"><small>Następne{{ next.time ? ' · ' + next.time : '' }}</small><b>{{ title(next) }}</b><em>{{ lookText(runLook(next.cat)) }}</em></span><span class="run-go">Przygotuj</span>
    </button>
  </section>

  <Teleport to="body">
    <div v-if="open" class="overlay run-ov" @click.self="open = false" @keydown.esc="open = false">
      <div class="modal run-modal" role="dialog" aria-modal="true" aria-label="Przebieg nabożeństwa">
        <div class="modal-head"><h3>Przebieg nabożeństwa <InfoTip>Kliknięcie punktu ustawia go na podglądzie. Widzowie zobaczą go dopiero po „Na wizję”.</InfoTip></h3><button class="iconbtn" aria-label="Zamknij" @click="open = false"><Icon name="x" /></button></div>
        <p v-if="!planned" class="note">To nabożeństwo nie ma programu w planie, więc widać typowy przebieg.</p>
        <div class="run-tabs" role="tablist"><button role="tab" :aria-selected="!edit" :class="{ on: !edit }" @click="edit = false">Punkty</button><button role="tab" :aria-selected="edit" :class="{ on: edit }" @click="edit = true">Co się ustawia</button></div>
        <ol v-if="!edit" class="run-list">
          <li v-for="s in steps" :key="s.key"><button :class="{ cur: s.key === current.key, rdy: s.key === ready?.key }" @click="pick(s)"><span class="run-time">{{ s.time }}</span><span class="run-txt"><b>{{ title(s) }}</b><em>{{ lookText(runLook(s.cat)) }}</em></span><i v-if="s.key === current.key">teraz</i><i v-else-if="s.key === ready?.key">na podglądzie</i></button></li>
        </ol>
        <div v-else class="run-edit">
          <div v-for="[id, name] in kinds" :key="id" class="run-row" role="group" :aria-label="name">
            <b>{{ name }}</b>
            <select :value="runLook(id).scene" :aria-label="'Scena: ' + name" @change="setRunLook(id, { scene: val($event) })"><option v-for="sid in allScenes().filter(x => x !== 'break')" :key="sid" :value="sid">{{ sceneName(sid) }}</option></select>
            <select :value="runLook(id).shot || ''" :aria-label="'Ujęcie: ' + name" @change="setRunLook(id, { shot: val($event) })"><option value="">ujęcie bez zmian</option><option v-if="runLook(id).shot && !shotNames().includes(runLook(id).shot!)" :value="runLook(id).shot">{{ runLook(id).shot }} (brak)</option><option v-for="n in shotNames()" :key="n" :value="n">{{ n }}</option></select>
            <label class="check"><input type="checkbox" :checked="!!runLook(id).lower" @change="setRunLook(id, { lower: on($event) })"> Pasek mówcy</label>
            <label class="check"><input type="checkbox" :checked="!!runLook(id).prayer" @change="setRunLook(id, { prayer: on($event) })"> Modlitwa</label>
            <label class="check"><input type="checkbox" :checked="!!runLook(id).lyrics" @change="setRunLook(id, { lyrics: on($event) })"> Napisy</label>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.run { display: grid; gap: 6px; margin-top: 8px; padding: 6px; border: 1px solid var(--line); border-radius: 12px; background: var(--panel2); }
.run-now { display: flex; align-items: center; gap: 2px; }
.run .iconbtn { flex: none; width: 30px; height: 30px; }
.run-txt { flex: 1; min-width: 0; display: grid; line-height: 1.25; text-align: left; }
.run-txt small { font-size: 11px; color: var(--muted); font-weight: 600; }
.run-txt b { font-size: 13.5px; }
.run-txt em { font-style: normal; font-size: 11.5px; font-weight: 400; color: var(--muted); }
.run-txt > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.run-now .run-txt { padding: 0 6px; }
.run-next { display: flex; align-items: center; gap: 10px; width: 100%; padding: 7px 8px 7px 12px; border: 1px solid color-mix(in srgb, #3fbf6a 45%, transparent) !important; border-radius: 9px; background: color-mix(in srgb, #3fbf6a 10%, transparent); }
.run-next:hover { background: color-mix(in srgb, #3fbf6a 18%, transparent) !important; }
.run-next.late { border-color: var(--accent) !important; background: color-mix(in srgb, var(--accent) 12%, transparent); }
.run-go { flex: none; padding: 5px 11px; border-radius: 999px; background: #3fbf6a; color: #0b2a16; font-size: 12.5px; font-weight: 700; }
.late .run-go { background: var(--accent); color: #2a1a00; }
.run-ready { display: flex; align-items: center; gap: 8px; margin: 0; padding: 8px 12px; border-radius: 9px; background: color-mix(in srgb, #3fbf6a 14%, transparent); font-size: 12.5px; line-height: 1.35; }
.run-ready :deep(svg) { flex: none; width: 16px; height: 16px; color: #3fbf6a; }
.run-ov { z-index: 60; }
.run-modal { width: min(860px, 100%); }
.run-tabs { display: flex; gap: 4px; margin: 4px 0 12px; }
.run-tabs button.on { background: var(--panel3); }
.run-list { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
.run-list button { display: flex; align-items: center; gap: 12px; width: 100%; padding: 8px 12px; border-radius: 10px; }
.run-list button.cur { background: var(--panel3); }
.run-list button.rdy { box-shadow: inset 0 0 0 1px #3fbf6a; }
.run-list i { font-style: normal; font-size: 12px; font-weight: 700; color: var(--accent); }
.run-list .rdy i { color: #3fbf6a; }
.run-time { flex: none; width: 44px; color: var(--muted); font-size: 13px; font-variant-numeric: tabular-nums; text-align: left; }
.run-edit { display: grid; gap: 2px; }
.run-row { display: grid; grid-template-columns: 150px minmax(110px, 1fr) minmax(130px, 1.2fr) auto auto auto; align-items: center; gap: 8px 14px; padding: 7px 0; border-bottom: 1px solid var(--line); font-size: 13px; }
.run-row label { margin: 0; white-space: nowrap; }
@media (max-width: 760px) { .run-row { grid-template-columns: 1fr 1fr; } .run-row > b { grid-column: 1 / -1; } }
@media (max-height: 780px) { .run-next em { display: none; } }
</style>
