<script setup lang="ts">
// Wezwanie z Kids Club czeka na decyzję osoby przy rzutniku: wyraźny pasek u góry panelu (pulsuje, z dźwiękiem przy nowym
// numerze), wybór miejsca nakładki na schemacie ekranu i „Pokaż na rzutniku” albo „Nie teraz”. Pokazane numery —
// mała pigułka w rogu z „Zdejmij”. Logika: stores/kidsCalls.ts; nakładka: src/main/kidsOverlay.ts (nie idzie na stream).
import { ref, watch } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { output, settings } from '@/stores'
import { hideKids, kidsActive, kidsOnScreen, kidsPending, laterKids, showKids } from '@/stores/kidsCalls'

const POS = [['top-left', 'u góry z lewej'], ['top', 'u góry'], ['top-right', 'u góry z prawej'], ['bottom-left', 'na dole z lewej'], ['bottom', 'na dole'], ['bottom-right', 'na dole z prawej']]
const pos = ref(settings.kidsPos || 'top')
watch(() => kidsPending.value.length, (n, was) => { if (n && !was) pos.value = settings.kidsPos || 'top' })
</script>

<template>
  <div v-if="kidsActive && kidsPending.length" class="kcb" role="alertdialog" aria-live="assertive" aria-label="Wezwanie z Kids Club">
    <div class="kcb-ic"><Icon name="bell" /></div>
    <div class="kcb-main">
      <small>Kids Club prosi o wezwanie rodzica</small>
      <div class="kcb-nums"><b v-for="c in kidsPending" :key="c.id" :title="c.room || ''">{{ c.num }}</b><span v-if="kidsPending.some(c => c.room)" class="kcb-room">{{ [...new Set(kidsPending.map(c => c.room).filter(Boolean))].join(', ') }}</span></div>
    </div>
    <div class="kcb-where"><small>Gdzie</small><div class="kcb-pos" role="radiogroup" aria-label="Gdzie pokazać na rzutniku">
      <button v-for="[id, name] in POS" :key="id" type="button" role="radio" :aria-checked="pos === id" :class="['p-' + id, { on: pos === id }]" :title="name" :aria-label="name" @click="pos = id"><i></i></button>
    </div></div>
    <div class="kcb-act">
      <button class="primary" :disabled="!output.open" :title="output.open ? '' : 'Najpierw rozpocznij wyświetlanie na rzutniku'" @click="showKids(kidsPending, pos)"><Icon name="monitor" />Pokaż na rzutniku</button>
      <button @click="laterKids()">Nie teraz</button>
      <small v-if="!output.open">Rzutnik jest wyłączony</small>
    </div>
  </div>
  <div v-if="kidsActive && kidsOnScreen.length" class="kcb-on" role="status">
    <Icon name="monitor" /><span>Na rzutniku: <b>{{ kidsOnScreen.map(c => c.num).join(', ') }}</b></span>
    <button class="small" @click="hideKids()">Zdejmij</button>
  </div>
</template>

<style scoped>
.kcb { position: fixed; z-index: 9000; top: 14px; left: 50%; translate: -50% 0; display: flex; align-items: center; gap: 18px; width: min(980px, calc(100vw - 28px));
  padding: 14px 16px 14px 14px; border-radius: 18px; background: #1d140c; color: #fff8ee; border: 2px solid var(--accent);
  box-shadow: 0 18px 50px rgba(0, 0, 0, .55), 0 0 0 0 rgba(242, 165, 60, .55); animation: kcb-in .35s cubic-bezier(.2, .8, .2, 1), kcb-pulse 1.6s ease-in-out .35s infinite; }
@keyframes kcb-in { from { opacity: 0; transform: translateY(-16px) scale(.98); } }
@keyframes kcb-pulse { 50% { box-shadow: 0 18px 50px rgba(0, 0, 0, .55), 0 0 0 10px rgba(242, 165, 60, 0); border-color: #ffd28a; } }
@media (prefers-reduced-motion: reduce) { .kcb { animation: none; } }
.kcb-ic { flex: none; display: grid; place-items: center; width: 52px; height: 52px; border-radius: 14px; background: var(--accent); color: #241505; }
.kcb-ic :deep(svg) { width: 28px; height: 28px; }
.kcb-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.kcb-main small { font-size: 12px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; color: var(--accent); }
.kcb-nums { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.kcb-nums b { display: grid; place-items: center; min-width: 52px; height: 48px; padding: 0 12px; border-radius: 12px; background: #fff8ee; color: #1b120c; font-size: 28px; font-weight: 800; font-variant-numeric: tabular-nums; }
.kcb-room { font-size: 13px; color: #e9cfa8; }
.kcb-where { flex: none; display: flex; flex-direction: column; align-items: center; gap: 4px; }
.kcb-where small { font-size: 11px; font-weight: 700; color: #e9cfa8; }
@media (max-width: 760px) { .kcb { flex-wrap: wrap; } .kcb-main { flex-basis: calc(100% - 70px); } }
.kcb-pos { flex: none; display: grid; grid-template-columns: repeat(3, 24px); grid-template-rows: 24px 24px; gap: 4px; padding: 6px; border-radius: 10px; background: rgba(255, 248, 238, .1); }
.kcb-pos button { position: relative; min-height: 0; width: 24px; height: 24px; padding: 0; border-radius: 5px; border: 1px solid rgba(255, 248, 238, .25); background: transparent; }
.kcb-pos button i { position: absolute; width: 12px; height: 6px; border-radius: 2px; background: rgba(255, 248, 238, .45); }
.kcb-pos .p-top i, .kcb-pos .p-bottom i { left: 50%; translate: -50% 0; }
.kcb-pos [class*=p-top] i { top: 3px; } .kcb-pos [class*=p-bottom] i { bottom: 3px; }
.kcb-pos [class*=-left] i { left: 3px; } .kcb-pos [class*=-right] i { right: 3px; }
.kcb-pos button.on { border-color: var(--accent); background: rgba(242, 165, 60, .18); }
.kcb-pos button.on i { background: var(--accent); }
.kcb-act { flex: none; display: flex; flex-direction: column; align-items: stretch; gap: 6px; }
.kcb-act button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 38px; }
.kcb-act :deep(svg) { width: 18px; height: 18px; }
.kcb-act small { font-size: 11.5px; color: #e9cfa8; text-align: center; }
.kcb-on { position: fixed; z-index: 8999; right: 14px; bottom: 14px; display: flex; align-items: center; gap: 10px; padding: 8px 8px 8px 14px; border-radius: 999px;
  background: #1d140c; color: #fff8ee; border: 1px solid var(--accent); box-shadow: 0 10px 30px rgba(0, 0, 0, .45); font-size: 13px; }
.kcb-on :deep(svg) { width: 16px; height: 16px; color: var(--accent); }
.kcb-on b { color: var(--accent); }
</style>
