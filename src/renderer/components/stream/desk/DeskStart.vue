<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { nearestService, settings } from '@/stores'
import { sermonThumb } from '@/services/studio/cards'
import ReadyList from './ReadyList.vue'
import { ask } from '@/utils/ask'
import { useDesk } from '@/composables/stream/useStreamDesk'
import { PRIVACY, when } from '@/composables/stream/useYouTube'

// Start transmisji: co nadajemy, gotowość, start i koniec. Lista sprawdza się sama i pokazuje to, co wymaga uwagi;
// własne punkty odhacza się ręcznie, a następnego dnia wracają puste. Konto i klucz YouTube są w osobnej sekcji.
const { yt, ytBusy, upcoming, chosenId, chosen, newTitle, nextTitle, privacy, live, liveOn, liveError, liveBroadcast, goLive, stopLive, engine, readiness, lyricsInfo, readyCount, readyTotal, service, thumbBusy, thumbError, setThumb } = useDesk()
const all = ref(false)
const svc = computed(() => service.value || nearestService.value)
// podgląd miniatury z planu (karta kazania) — odświeżany po zmianie planu albo zdjęcia
const thumb = ref(''), thumbOpen = ref(false)
let thumbTimer = 0
watch(() => [svc.value?.id, svc.value?.sermonTitle, svc.value?.passage, svc.value?.speaker, svc.value?.date, settings.cardPhotos, thumbOpen.value], () => {
  clearTimeout(thumbTimer)
  if (!svc.value || !thumbOpen.value) return
  thumbTimer = window.setTimeout(async () => { thumb.value = await sermonThumb(svc.value) }, 300)
}, { immediate: true, deep: true })
// poważne braki nie blokują startu, ale trzeba je świadomie zaakceptować
async function start() {
  const bad = readiness.value.filter(r => r.cls === 'bad').map(r => r.k + ': ' + r.v)
  if (bad.length && !(await ask('Przed startem brakuje:\n\n' + bad.join('\n') + '\n\nRozpocząć mimo to?'))) return
  goLive()
}
</script>

<template>
  <section v-if="yt.loggedIn" class="desk-ctrl desk-start" aria-label="Transmisja">
    <template v-if="!liveOn">
      <label class="desk-field">Transmisja
        <select v-model="chosenId">
          <option v-for="b in upcoming" :key="b.id" :value="b.id">{{ b.title }}{{ when(b) ? ' — ' + when(b) : '' }} · {{ PRIVACY[b.privacy] || b.privacy }}</option>
          <option value="new">Nowa: „{{ newTitle }}”</option>
        </select>
      </label>
      <label v-if="chosenId === 'new'" class="desk-field">Widoczność
        <select v-model="privacy"><option value="public">Publiczna</option><option value="unlisted">Niepubliczna</option><option value="private">Prywatna</option></select>
      </label>
      <div v-if="svc" class="thumb-row">
        <button class="linkbtn" :aria-expanded="thumbOpen" @click="thumbOpen = !thumbOpen">Miniatura z planu {{ thumbOpen ? '▴' : '▾' }}</button>
        <label class="check" title="Miniatura ustawia się sama przy tworzeniu i starcie transmisji"><input type="checkbox" :checked="settings.ytAutoThumb !== false" @change="settings.ytAutoThumb = ($event.target as HTMLInputElement).checked"> sama przy starcie</label>
      </div>
      <div v-if="svc && thumbOpen" class="thumb-box">
        <img v-if="thumb" :src="thumb" alt="Miniatura transmisji">
        <button v-if="chosen" class="small" :disabled="thumbBusy" @click="setThumb(chosen, svc)">{{ thumbBusy ? 'Wysyłam…' : 'Ustaw teraz na YouTube' }}</button>
        <small v-else class="muted">Nowa transmisja dostanie ją przy starcie.</small>
        <small class="muted">Zdjęcie kaznodziei — z karty ogłoszeń (Przygotowanie → zdjęcia).</small>
        <p v-if="thumbError" class="note bad">{{ thumbError }}</p>
      </div>
      <button class="ready-head" :class="{ full: readyCount === readyTotal }" :aria-expanded="all" @click="all = !all">
        <b>Gotowość {{ readyCount }} z {{ readyTotal }}</b><span>{{ all ? 'Pokaż tylko braki' : 'Pokaż wszystko' }}</span><Icon :name="all ? 'up' : 'down'" />
      </button>
      <ReadyList :all="all" />
      <button class="desk-golive" :disabled="ytBusy || (engine === 'simple' && !settings.streamVideo)" :title="'Rozpocznij: ' + nextTitle" @click="start"><i></i>Rozpocznij transmisję</button>
      <p v-if="liveError" class="note bad">{{ liveError }}</p>
    </template>
    <template v-else>
      <p class="desk-title">„{{ liveBroadcast?.title || nextTitle }}”</p>
      <p v-if="live.error" class="note bad">{{ live.error }}</p>
      <small class="muted desk-sub">Napisy: {{ lyricsInfo }}</small>
      <button class="desk-stop" @click="stopLive">■ Zakończ transmisję</button>
    </template>
  </section>
</template>

<style scoped>
.ready-head { display: flex; align-items: center; gap: 8px; width: 100%; margin-top: 10px; padding: 8px 10px; border: 0; border-radius: 10px; background: var(--panel2); text-align: left; }
.ready-head b { flex: 1; color: var(--warn, #e5a93b); }
.ready-head.full b { color: var(--ok); }
.ready-head span { color: var(--muted); font-size: 12px; font-weight: 500; }
.thumb-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 8px; font-size: 12.5px; }
.thumb-box { display: grid; gap: 6px; margin-top: 6px; }
.thumb-box img { width: 100%; aspect-ratio: 16 / 9; border-radius: 8px; border: 1px solid var(--line); }
</style>
