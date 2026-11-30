<script setup lang="ts">
// Prośba z pytań (Q&A) o ekran pytań na rzutniku — czeka na decyzję osoby przy rzutniku (jak wezwania z Kids Club):
// pasek u góry panelu z tytułem wydarzenia, kto prosi i pytanie wybrane na ekran; „Pokaż na rzutniku” albo „Nie teraz”.
// Logika: stores/qaScreen.ts. Gdy czeka też wezwanie z Kids Club, pasek stoi pod nim.
import Icon from '@/components/common/Icon.vue'
import { output } from '@/stores'
import { kidsActive, kidsPending } from '@/stores/kidsCalls'
import { laterQa, qaActive, qaPending, showQa } from '@/stores/qaScreen'
</script>

<template>
  <div v-if="qaActive && qaPending.length" class="qsb" :class="{ low: kidsActive && kidsPending.length }" role="alertdialog" aria-live="assertive" aria-label="Prośba o ekran pytań">
    <div v-for="r in qaPending.slice(0, 2)" :key="r.id" class="qsb-row">
      <div class="qsb-ic"><Icon name="chat" /></div>
      <div class="qsb-main">
        <small>Pytania (Q&amp;A) — prośba o ekran na rzutniku</small>
        <b>{{ r.title }}</b>
        <span v-if="r.question" class="qsb-q">„{{ r.question.length > 140 ? r.question.slice(0, 138) + '…' : r.question }}”</span>
        <span v-if="r.by" class="qsb-by">Prosi: {{ r.by }} · dalej pytania wybiera z telefonu</span>
      </div>
      <div class="qsb-act">
        <button class="primary" @click="showQa(r)"><Icon name="monitor" />Pokaż na rzutniku</button>
        <button @click="laterQa(r)">Nie teraz</button>
        <small v-if="!output.open">Rzutnik włączy się sam</small>
      </div>
    </div>
  </div>
</template>

<style scoped>
.qsb { position: fixed; z-index: 8998; top: 14px; left: 50%; translate: -50% 0; display: flex; flex-direction: column; gap: 8px; width: min(980px, calc(100vw - 28px)); }
.qsb.low { top: 128px; }
.qsb-row { display: flex; align-items: center; gap: 16px; padding: 14px 16px 14px 14px; border-radius: 18px; background: #12161d; color: #f4f6fa; border: 2px solid #6ea8ff;
  box-shadow: 0 18px 50px rgba(0, 0, 0, .55); animation: qsb-in .35s cubic-bezier(.2, .8, .2, 1), qsb-pulse 1.6s ease-in-out .35s infinite; }
@keyframes qsb-in { from { opacity: 0; transform: translateY(-16px) scale(.98); } }
@keyframes qsb-pulse { 50% { border-color: #b9d4ff; box-shadow: 0 18px 50px rgba(0, 0, 0, .55), 0 0 0 8px rgba(110, 168, 255, .0); } }
@media (prefers-reduced-motion: reduce) { .qsb-row { animation: none; } }
.qsb-ic { flex: none; display: grid; place-items: center; width: 52px; height: 52px; border-radius: 14px; background: #6ea8ff; color: #0b1422; }
.qsb-ic :deep(svg) { width: 28px; height: 28px; }
.qsb-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.qsb-main small { font-size: 12px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; color: #9cc3ff; }
.qsb-main b { font-size: 20px; line-height: 1.2; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.qsb-q { font-size: 14.5px; color: #dfe7f3; }
.qsb-by { font-size: 12.5px; color: #a9b6c8; }
.qsb-act { flex: none; display: flex; flex-direction: column; align-items: stretch; gap: 6px; }
.qsb-act button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 38px; }
.qsb-act :deep(svg) { width: 18px; height: 18px; }
.qsb-act small { font-size: 11.5px; color: #a9b6c8; text-align: center; }
@media (max-width: 760px) { .qsb-row { flex-wrap: wrap; } .qsb-main { flex-basis: calc(100% - 70px); } }
</style>
