<script setup lang="ts">
import { ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { useDesk } from '@/composables/stream/useStreamDesk'
import { lookText, useRun, type RunStep } from '@/composables/stream/useRun'
import RunEditor from './RunEditor.vue'
import { ensurePresets } from '@/services/studio/presets'

// Pasek nad scenami. quick — szybkie akcje: własne przyciski bez kolejności i godzin, klik ustawia gotowy widok na podglądzie.
// Bez quick — przebieg nabożeństwa: wszystkie punkty naraz, klik ustawia dowolny z nich na podglądzie (bez przechodzenia po kolei).
// Czerwony — trwa, zielony — na podglądzie, przerywany — następny. Prawy przycisk albo ołówek — edycja.
const props = defineProps<{ quick?: boolean }>()
const { service } = useDesk()
ensurePresets()
const run = useRun(service, props.quick)
const { steps, look, current, next, ready, late, prepare, waitShot } = run
const edit = ref<string | null>(null) // okno; klucz punktu otwartego na start
const title = (s: RunStep) => s.name + (s.detail ? ': ' + s.detail : '')
const state = (s: RunStep) => (s.key === ready.value?.key ? 'na podglądzie' : s.key === current.value?.key ? (props.quick ? 'na wizji' : 'teraz') : s.key === next.value?.key ? (late.value ? 'pora na ten punkt' : 'następny') : '')
const tip = (s: RunStep) => [s.time, title(s)].filter(Boolean).join('  ') + '\n' + lookText(look(s)) + (state(s) ? '\n(' + state(s) + ')' : '') + '\n\nKlik: na podgląd. Prawy przycisk: edytuj.'
const past = (i: number) => !props.quick && i < steps.value.findIndex(x => x.key === current.value?.key)
</script>

<template>
  <section class="run" :class="{ quick }" :aria-label="quick ? 'Szybkie akcje' : 'Przebieg nabożeństwa'">
    <div class="run-chips" role="group" :aria-label="quick ? 'Akcje' : 'Punkty przebiegu'">
      <button v-for="(s, i) in steps" :key="s.key" class="run-chip" :class="{ cur: s.key === current?.key, rdy: s.key === ready?.key, next: s.key === next?.key, late: late && s.key === next?.key, past: past(i) }"
              :aria-current="s.key === current?.key ? 'step' : undefined" :aria-pressed="s.key === ready?.key" :title="tip(s)" @click="prepare(s)" @contextmenu.prevent="edit = s.key">
        <span class="run-l1"><b>{{ s.name }}</b><small v-if="s.time">{{ s.time }}</small></span>
        <span v-if="!quick" class="run-l2">{{ lookText(look(s)) }}</span>
        <span v-if="state(s)" class="sr">{{ state(s) }}</span>
      </button>
    </div>
    <button class="run-edit" :title="quick ? 'Dodaj i zmień szybkie akcje' : 'Ułóż przebieg: punkty, kolejność, scena każdego punktu'" :aria-label="quick ? 'Edytuj szybkie akcje' : 'Edytuj przebieg'" @click="edit = current?.key || ''"><Icon name="pencil" /></button>
    <p v-if="ready && waitShot" class="run-ready" role="status"><Icon name="target" /><span><b>{{ title(ready) }}</b> czeka na „Na wizję”. Kamera pojedzie wtedy do ujęcia {{ waitShot }}.</span></p>
  </section>
  <RunEditor v-if="edit !== null" :run="run" :start="edit" @close="edit = null" />
</template>

<style scoped>
section.run { display: grid; grid-template-columns: minmax(0, 1fr) 28px; gap: 6px 8px; margin: 0 0 10px; padding: 0; background: transparent; border-radius: 0; }
.run-chips { display: grid; grid-template-columns: repeat(auto-fit, minmax(124px, 1fr)); gap: 5px; }
.run-chip { position: relative; display: grid; grid-template-columns: minmax(0, 1fr); align-content: center; justify-content: stretch; gap: 1px; min-width: 0; padding: 5px 9px 6px; border: 1px solid var(--line) !important; border-radius: 9px; background: var(--panel2); text-align: left; line-height: 1.25; }
.run-chip:hover { background: var(--panel3); }
.run-l1 { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
.run-l1 b { flex: 1; min-width: 0; font-size: 12.5px; }
.run-l1 small { flex: none; color: var(--muted); font-size: 11px; font-weight: 500; font-variant-numeric: tabular-nums; }
.run-l2 { color: var(--muted); font-size: 11px; font-weight: 400; }
.run-l1 b, .run-l2 { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.run-chip.past:not(.rdy) { opacity: .55; }
.run-chip.past:hover { opacity: 1; }
.run-chip.next { border-style: dashed !important; border-color: color-mix(in srgb, var(--text) 45%, transparent) !important; }
.run-chip.late { border-color: var(--accent) !important; }
.run-chip.late .run-l1 small { color: var(--accent); }
.run-chip.cur { border-color: #e5484d !important; background: color-mix(in srgb, #e5484d 15%, var(--panel2)); }
.run-chip.rdy { border-style: solid !important; border-color: #3fbf6a !important; background: color-mix(in srgb, #3fbf6a 15%, var(--panel2)); }
.run-edit { display: grid; place-items: center; min-height: 28px; padding: 0 !important; color: var(--muted); }
.run-edit :deep(svg) { width: 15px; height: 15px; }
.run-ready { grid-column: 1 / -1; display: flex; align-items: center; gap: 8px; margin: 0; font-size: 12.5px; line-height: 1.35; }
.run-ready :deep(svg) { flex: none; width: 15px; height: 15px; color: #3fbf6a; }
.quick .run-chips { grid-template-columns: repeat(auto-fit, minmax(108px, 1fr)); }
.quick .run-chip { min-height: 34px; }
.quick .run-l1 b { font-size: 13px; text-align: center; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>
