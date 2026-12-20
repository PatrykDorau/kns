<script setup lang="ts">
import { ref } from 'vue'
import { settings } from '@/stores'
import GoLiveModal from './GoLiveModal.vue'
import { cancelStart, leftText, planned } from './plannedStart'
import { ask } from '@/utils/ask'
import { useDesk } from '@/composables/stream/useStreamDesk'

// Nagłówek pulpitu: start i koniec transmisji zawsze pod ręką — także gdy prawa kolumna jest zwinięta
// (na laptopie jest zwinięta prawie zawsze). Te same działania co w sekcji „Transmisja” w prawej kolumnie.
// „Rozpocznij” otwiera okno z wyborem transmisji, godziną startu, jakością i gotowością.
const { yt, ytBusy, stopLive, liveOn, engine, nextTitle } = useDesk()
const open = ref(false)
async function stop() { if (await ask('Zakończyć transmisję? Widzowie zobaczą koniec nagrania.')) stopLive() }
</script>

<template>
  <button v-if="!yt.loggedIn" class="dgo dgo-yt" title="Połącz konto YouTube — w prawej kolumnie" @click="settings.railFolded = false">YouTube…</button>
  <button v-else-if="!liveOn && planned.at" class="dgo wait" title="Zaplanowany start — kliknij, żeby anulować" @click="cancelStart"><i></i>Start za {{ leftText() }} · anuluj</button>
  <button v-else-if="!liveOn" class="dgo" :disabled="ytBusy || (engine === 'simple' && !settings.streamVideo)" :title="'Rozpocznij transmisję: ' + nextTitle" @click="open = true"><i></i>Rozpocznij…</button>
  <button v-else class="dgo stop" title="Zakończ transmisję" @click="stop"><i></i>Zakończ</button>
  <GoLiveModal v-if="open" @close="open = false" />
</template>

<style scoped>
.dgo { display: inline-flex; align-items: center; gap: 7px; height: 30px; min-height: 0; padding: 0 14px 0 12px; border: 0; border-radius: 999px; background: #e5484d; color: #fff; font-size: 13px; font-weight: 800; white-space: nowrap; }
.dgo i { width: 9px; height: 9px; border-radius: 50%; background: #fff; }
.dgo:hover:not(:disabled) { background: #f05a5f; }
.dgo:disabled { opacity: .5; }
.dgo.stop { background: transparent; border: 1.5px solid #e5484d; color: #ff8a8d; }
.dgo.stop i { border-radius: 2px; background: #e5484d; }
.dgo.wait { background: transparent; border: 1.5px dashed #e5484d; color: #ff8a8d; font-variant-numeric: tabular-nums; }
.dgo.wait i { animation: dgo-blink 1s steps(2) infinite; background: #e5484d; }
@keyframes dgo-blink { 50% { opacity: .2 } }
.dgo-yt { background: var(--panel3, #2a2d34); color: var(--text); font-weight: 600; }
</style>
