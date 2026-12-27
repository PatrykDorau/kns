<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'
import qrcode from 'qrcode-generator'
import Icon from '@/components/common/Icon.vue'
import { settings } from '@/stores'
import { studio } from '@/services/studio'
import { DELAY_MAX } from '@/services/studio/audio'
import { SYNC_PAGE, applySync, avSync, startSync, stopSync, syncTarget } from '@/services/studio/avSync'

// Zgranie dźwięku z obrazem: telefon błyska i pika, aplikacja mierzy różnicę i ustawia suwak.
const emit = defineEmits<{ close: [] }>()
const qr = computed(() => { const q = qrcode(0, 'M'); q.addData(SYNC_PAGE); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }) })
onMounted(() => { startSync() }); onBeforeUnmount(stopSync)
const target = computed(syncTarget)
const already = computed(() => target.value != null && Math.abs(target.value - (settings.audioDelay || 0)) <= 20)
const tooFar = computed(() => avSync.ms != null && Math.abs(avSync.ms) > DELAY_MAX + 10)
const result = computed(() => avSync.ms == null ? '' : Math.abs(avSync.ms) <= 20 ? 'Z urządzeń dźwięk i obraz przychodzą razem.' : avSync.ms > 0 ? `Z urządzeń dźwięk przychodzi ${avSync.ms} ms za obrazem.` : `Z urządzeń dźwięk przychodzi ${-avSync.ms} ms przed obrazem.`)
</script>

<template>
  <Teleport to="body">
    <div class="overlay sy-overlay" @click.self="emit('close')" @keydown.esc.stop="emit('close')">
      <div class="modal sy" role="dialog" aria-modal="true" aria-label="Zgranie dźwięku z obrazem">
        <div class="modal-head"><h3>Zgraj dźwięk z obrazem</h3><span class="spacer"></span><button class="iconbtn" aria-label="Zamknij" @click="emit('close')"><Icon name="x" /></button></div>
        <div class="sy-body">
          <div class="sy-qr" v-html="qr"></div>
          <ol>
            <li>Zeskanuj kod telefonem, dotknij „Start” i daj głośność na pełną.</li>
            <li>Trzymaj telefon tuż przy mikrofonie z konsolety (np. na mównicy), ekranem do kamery. Pozostałe mikrofony wycisz, a kamerę przybliż na telefon.</li>
            <li>Poczekaj około 15 sekund. Trzymaj telefon nieruchomo.</li>
          </ol>
        </div>
        <ul class="sy-state" role="status">
          <li :class="{ ok: avSync.picture }">{{ avSync.picture ? 'Obraz z kamery jest' : 'Nie ma obrazu z kamery' }}</li>
          <li :class="{ ok: avSync.beeps > 0 }">{{ !studio.audio ? 'Nie wybrano mikrofonu' : avSync.beeps ? 'Słyszę piki: ' + avSync.beeps : 'Nie słyszę jeszcze pików. Miernik stoi? Sprawdź, czy konsoleta dochodzi do komputera.' }}</li>
          <li :class="{ ok: avSync.ms != null }">{{ avSync.ms != null ? result : avSync.beeps >= 8 ? 'Nie widzę błysków w rytmie pików. Przybliż kamerę na ekran telefonu.' : 'Mierzę…' }}</li>
        </ul>
        <p v-if="tooFar" class="sy-note bad">To więcej, niż da się tu wyrównać ({{ DELAY_MAX }} ms). Sprawdź w ATEM opóźnienie wejścia Mic 1 (Fairlight → Input Delay) i zmierz jeszcze raz.</p>
        <p v-else-if="avSync.ms != null && avSync.ms > 120" class="sy-note">Dźwięk jest mocno spóźniony. Zajrzyj do ATEM: opóźnienie wejścia Mic 1 (Fairlight → Input Delay) powinno być na zero.</p>
        <div class="modal-foot">
          <span v-if="avSync.done && already" class="sy-done"><Icon name="check" />Ustawione: {{ settings.audioDelay || 0 }} ms</span>
          <span v-else-if="target != null && already" class="sy-done"><Icon name="check" />Suwak stoi już dobrze</span>
          <span class="spacer"></span>
          <button v-if="target != null && !already" class="primary" @click="applySync()">Ustaw {{ target > 0 ? '+' : '' }}{{ target }} ms</button>
          <button v-else @click="emit('close')">Zamknij</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.sy-overlay { z-index: 40; }
.sy { width: min(560px, 100%); display: flex; flex-direction: column; gap: 14px; }
.sy-body { display: grid; grid-template-columns: 150px 1fr; gap: 18px; align-items: center; }
.sy-qr { padding: 6px; border-radius: 10px; background: #fff; }
.sy-qr :deep(svg) { display: block; width: 100%; height: auto; }
.sy ol { display: grid; gap: 8px; margin: 0; padding-left: 20px; font-size: 14px; line-height: 1.45; }
.sy-state { display: grid; gap: 6px; margin: 0; padding: 12px 14px; list-style: none; border-radius: 10px; background: var(--panel2); font-size: 14px; }
.sy-state li { display: flex; align-items: center; gap: 9px; color: var(--muted); }
.sy-state li::before { content: ''; flex: none; width: 9px; height: 9px; border-radius: 50%; background: var(--muted); opacity: .5; }
.sy-state li.ok { color: var(--text); } .sy-state li.ok::before { background: #2fbf71; opacity: 1; }
.sy-note { margin: 0; font-size: 13px; color: var(--muted); } .sy-note.bad { color: #ff8a8d; }
.sy-done { display: inline-flex; align-items: center; gap: 7px; font-size: 14px; color: #2fbf71; }
.sy-done :deep(svg) { width: 16px; height: 16px; }
</style>
