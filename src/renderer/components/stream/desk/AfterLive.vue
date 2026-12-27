<script setup lang="ts">
import { computed, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { api, settings } from '@/stores'
import { chapters, clock, liveLog, withChapters } from '@/services/studio/liveLog'
import { useDesk } from '@/composables/stream/useStreamDesk'

// Po „Zakończ transmisję”: co się działo i rozdziały z przebiegu nabożeństwa — do opisu filmu jednym kliknięciem.
const { ended, liveBroadcast, ytDo } = useDesk()
const text = ref(chapters()), state = ref(''), busy = ref(false)
const NAME: Record<string, string> = { closed: 'YouTube zakończył transmisję', battery: 'praca na baterii', net: 'brak internetu', error: 'przerwa w nadawaniu', stalled: 'nic nie wychodziło do YouTube', backlog: 'internet nie nadążał', slow: 'wolne wysyłanie', yt: 'słaby sygnał wg YouTube', silence: 'cisza', camera: 'brak obrazu z kamery', paint: 'komputer ledwo nadążał', gpu: 'karta nie nadążała' }
// najdłuższe kłopoty; te krótsze niż 3 s pomijamy
const list = computed(() => {
  const by: Record<string, { id: string, n: number, sec: number, first: number }> = {}
  for (const t of liveLog.troubles) { const d = t.to - t.from; if (d < 3) continue; const x = by[t.id] ||= { id: t.id, n: 0, sec: 0, first: t.from }; x.n++; x.sec += d }
  return Object.values(by).sort((a, b) => b.sec - a.sec).slice(0, 6)
})
const lost = computed(() => liveLog.lostPct.toLocaleString('pl', { maximumFractionDigits: 1 }))
async function save() {
  const b = liveBroadcast.value
  if (!b || busy.value) return
  busy.value = true; state.value = ''
  const r = await ytDo(() => api.ytDescribe!({ id: b.id, text: withChapters(b.description || '', text.value) }))
  busy.value = false
  state.value = r?.error || 'Rozdziały są w opisie filmu.'
}
async function copy() { await navigator.clipboard.writeText(text.value); state.value = 'Skopiowano.' }
</script>

<template>
  <div class="overlay al-ov" @click.self="ended = false" @keydown.esc.stop="ended = false">
    <div class="modal al" role="dialog" aria-modal="true" aria-label="Po transmisji">
      <div class="modal-head"><h3>Transmisja zakończona</h3><span class="spacer"></span><button class="iconbtn" aria-label="Zamknij" @click="ended = false"><Icon name="x" /></button></div>
      <div class="al-nums">
        <span><b>{{ clock(liveLog.sec) }}</b><small>nadane</small></span>
        <span><b>{{ lost }}%</b><small>zgubionych klatek</small></span>
        <span><b>{{ liveLog.restarts }}</b><small>wznowień łącza</small></span>
      </div>
      <p v-if="!list.length" class="al-ok"><Icon name="check" />Bez kłopotów.</p>
      <ul v-else class="al-list"><li v-for="x in list" :key="x.id"><b>{{ NAME[x.id] || x.id }}</b><span>{{ clock(x.sec) }}{{ x.n > 1 ? ' w ' + x.n + ' przerwach' : '' }}, pierwszy raz w {{ clock(x.first) }}</span></li></ul>
      <p v-if="liveLog.lowered" class="note">Jakość obniżona przez słaby internet: {{ liveLog.lowered }}×.</p>
      <h4>Rozdziały na YouTube</h4>
      <template v-if="text">
        <label class="fld"><span>Rozdziały</span><textarea v-model="text" rows="7"></textarea></label>
        <p class="note">Czasy biorą się z „Przebiegu nabożeństwa”. Możesz je poprawić przed zapisaniem.</p>
      </template>
      <p v-else class="note">Za mało punktów. Rozdziały powstają, gdy w trakcie przechodzisz przez co najmniej trzy punkty „Przebiegu nabożeństwa”.</p>
      <p v-if="state" class="note" role="status">{{ state }}</p>
      <div class="modal-foot"><span class="spacer"></span>
        <button v-if="text" @click="copy"><Icon name="copy" />Kopiuj</button>
        <button v-if="text" class="primary" :disabled="busy" @click="save">{{ busy ? 'Zapisuję…' : 'Dodaj do opisu filmu' }}</button>
        <button v-else class="primary" @click="ended = false">Zamknij</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.al-ov { z-index: 70; } /* nad wysuwaną prawą kolumną (60) */
.al { width: min(560px, 94vw); }
.al-nums { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.al-nums span { display: grid; padding: 12px; border-radius: 12px; background: var(--panel2); }
.al-nums b { font-size: 22px; font-variant-numeric: tabular-nums; } .al-nums small { color: var(--muted); }
.al-ok { display: flex; align-items: center; gap: 8px; color: var(--ok); }
.al-list { display: grid; gap: 6px; margin: 12px 0; padding: 0; list-style: none; font-size: 14px; }
.al-list li { display: flex; justify-content: space-between; gap: 12px; } .al-list b::first-letter { text-transform: uppercase; } .al-list span { color: var(--muted); }
.al h4 { margin: 16px 0 8px; }
.al textarea { width: 100%; font: 14px/1.5 ui-monospace, Consolas, monospace; }
</style>
