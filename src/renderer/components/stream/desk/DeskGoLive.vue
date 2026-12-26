<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { now, settings } from '@/stores'
import Icon from '@/components/common/Icon.vue'
import GoLiveModal from './GoLiveModal.vue'
import { cancelStart, dayTime, hhmm, leftText, planStart, planned } from './plannedStart'
import { useDesk } from '@/composables/stream/useStreamDesk'

// Nagłówek pulpitu: start i koniec transmisji zawsze pod ręką — także gdy prawa kolumna jest zwinięta
// (na laptopie jest zwinięta prawie zawsze). Te same działania co w sekcji „Transmisja” w prawej kolumnie.
// „Rozpocznij” otwiera okno z wyborem transmisji, godziną startu, jakością i gotowością.
const { yt, ytBusy, stopLive, liveOn, engine, nextTitle, chosen, chosenId, upcoming, goLive } = useDesk()
const open = ref(false)
// zaplanowana na YouTube: przycisk mówi, na kiedy; pół godziny przed znowu czerwone „Rozpocznij”
const startMs = computed(() => (chosen.value?.start && ['created', 'ready'].includes(chosen.value.status) ? new Date(chosen.value.start).getTime() : 0))
const soon = computed(() => startMs.value > now.value - 3600000 && startMs.value < now.value + 30 * 60000)
const isPlanned = computed(() => startMs.value >= now.value + 30 * 60000)
// samoczynny start zaplanowany przed zamknięciem aplikacji: wraca, gdy ta transmisja dalej jest na kanale, a godzina nie minęła
watch(upcoming, list => {
  const p = settings.ytPlan
  if (!p || planned.at || liveOn.value || !yt.value.broadcasts) return
  if (p.at < Date.now() || !list.some(b => b.id === p.id)) { settings.ytPlan = null; return }
  planStart(p.at, () => { if (!liveOn.value) { chosenId.value = p.id; goLive() } }, p.id)
}, { immediate: true })
</script>

<template>
  <button v-if="!yt.loggedIn" class="dgo dgo-yt" title="Połącz konto YouTube — w prawej kolumnie" @click="settings.railFolded = false">YouTube…</button>
  <button v-else-if="!liveOn && planned.at" class="dgo wait" title="Nadawanie zacznie się samo. Kliknij, żeby anulować" @click="cancelStart"><i></i>Start za {{ leftText() }} · anuluj</button>
  <button v-else-if="!liveOn && isPlanned" class="dgo set" :title="'Zaplanowana na YouTube: ' + nextTitle + '. Kliknij, żeby zmienić albo zacząć wcześniej'" @click="open = true"><Icon name="calendar" />Zaplanowana · {{ dayTime(startMs) }}</button>
  <button v-else-if="!liveOn" class="dgo" :disabled="ytBusy || (engine === 'simple' && !settings.streamVideo)" :title="'Rozpocznij transmisję: ' + nextTitle" @click="open = true"><i></i>{{ soon ? 'Rozpocznij · ' + hhmm(startMs) : 'Rozpocznij…' }}</button>
  <button v-else class="dgo stop" title="Zakończ transmisję" @click="stopLive"><i></i>Zakończ</button>
  <GoLiveModal v-if="open" @close="open = false" />
</template>

<style scoped>
.dgo { display: inline-flex; align-items: center; gap: 7px; height: 30px; min-height: 0; padding: 0 14px 0 12px; border: 0; border-radius: 999px; background: #e5484d; color: #fff; font-size: 13px; font-weight: 800; white-space: nowrap; }
.dgo i { width: 9px; height: 9px; border-radius: 50%; background: #fff; }
.dgo:hover:not(:disabled) { background: #f05a5f; }
.dgo:disabled { opacity: .5; }
.dgo.stop { background: transparent; border: 1.5px solid #e5484d; color: #ff8a8d; }
.dgo.stop i { border-radius: 2px; background: #e5484d; }
.dgo.set { background: color-mix(in srgb, #3fbf6a 16%, transparent); color: #7ddb9b; }
.dgo.set:hover:not(:disabled) { background: color-mix(in srgb, #3fbf6a 26%, transparent); }
.dgo.set :deep(svg) { width: 15px; height: 15px; }
.dgo.wait { background: transparent; border: 1.5px dashed #e5484d; color: #ff8a8d; font-variant-numeric: tabular-nums; }
.dgo.wait i { animation: dgo-blink 1s steps(2) infinite; background: #e5484d; }
@keyframes dgo-blink { 50% { opacity: .2 } }
.dgo-yt { background: var(--panel3, #2a2d34); color: var(--text); font-weight: 600; }
</style>
