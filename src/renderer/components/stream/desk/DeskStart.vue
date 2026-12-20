<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { nearestService, settings } from '@/stores'
import { sermonThumb } from '@/services/studio/cards'
import ReadyList from './ReadyList.vue'
import GoLiveModal from './GoLiveModal.vue'
import { cancelStart, leftText, planned } from './plannedStart'
import { useDesk } from '@/composables/stream/useStreamDesk'
import { PRIVACY, when } from '@/composables/stream/useYouTube'

// Start transmisji: co nadajemy, gotowość, start i koniec. Lista sprawdza się sama i pokazuje to, co wymaga uwagi;
// własne punkty odhacza się ręcznie, a następnego dnia wracają puste. Konto i klucz YouTube są w osobnej sekcji.
const { yt, ytBusy, upcoming, chosenId, chosen, newTitle, nextTitle, privacy, live, liveOn, liveError, liveBroadcast, stopLive, engine, lyricsInfo, readyCount, readyTotal, service, thumbBusy, thumbError, thumbKey, thumbOf, askThumb } = useDesk()
const all = ref(false), modal = ref(false)
const svc = computed(() => service.value || nearestService.value)
// podgląd miniatury z planu (karta kazania) — odświeżany po zmianie planu albo zdjęcia
const thumb = ref(''), thumbBig = ref(false)
const thumbState = computed(() => {
  const was = chosen.value && thumbOf(chosen.value.id), auto = settings.ytAutoThumb !== false
  if (!chosen.value) return auto ? { v: 'Ustawi się przy starcie', cls: 'ok' } : { v: 'Nie ustawi się sama', cls: '' }
  return !svc.value || !was ? { v: 'Jeszcze nieustawiona', cls: 'wait' } : was === thumbKey(svc.value) ? { v: 'Ustawiona na YouTube', cls: 'ok' } : { v: 'Plan się zmienił', cls: 'wait' }
})
let thumbTimer = 0
watch(() => [svc.value?.id, svc.value?.sermonTitle, svc.value?.passage, svc.value?.speaker, svc.value?.date, settings.cardPhotos, yt.value.loggedIn && !liveOn.value], () => {
  clearTimeout(thumbTimer)
  if (!svc.value || !yt.value.loggedIn || liveOn.value) return
  thumbTimer = window.setTimeout(async () => { thumb.value = await sermonThumb(svc.value) }, 300)
}, { immediate: true, deep: true })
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
      <div v-if="svc" class="ythumb" :class="{ big: thumbBig }">
        <button class="thumb-img" :title="thumbBig ? 'Pomniejsz' : 'Powiększ miniaturę'" :aria-label="thumbBig ? 'Pomniejsz miniaturę' : 'Powiększ miniaturę'" :aria-expanded="thumbBig" @click="thumbBig = !thumbBig"><img v-if="thumb" :src="thumb" alt="Miniatura transmisji z planu nabożeństwa"></button>
        <div class="thumb-txt">
          <b>Miniatura z planu</b>
          <small :class="thumbState.cls">{{ thumbState.v }}</small>
          <label class="check" title="Miniatura ustawia się sama przy tworzeniu i starcie transmisji"><input type="checkbox" :checked="settings.ytAutoThumb !== false" @change="settings.ytAutoThumb = ($event.target as HTMLInputElement).checked"> Sama przy starcie</label>
        </div>
        <button v-if="chosen" class="small thumb-set" :disabled="thumbBusy" title="Wyślij miniaturę na YouTube od razu" @click="askThumb(chosen, svc)">{{ thumbBusy ? 'Wysyłam…' : 'Ustaw teraz' }}</button>
        <p v-if="thumbError" class="note bad">{{ thumbError }}</p>
      </div>
      <button class="ready-head" :class="{ full: readyCount === readyTotal }" :aria-expanded="all" @click="all = !all">
        <b>Gotowość {{ readyCount }} z {{ readyTotal }}</b><span>{{ all ? 'Zwiń' : 'Pokaż listę' }}</span><Icon :name="all ? 'up' : 'down'" />
      </button>
      <ReadyList v-if="all" all />
      <button v-if="planned.at" class="desk-golive" title="Zaplanowany start — kliknij, żeby anulować" @click="cancelStart"><i></i>Start za {{ leftText() }} · anuluj</button>
      <button v-else class="desk-golive" :disabled="ytBusy || (engine === 'simple' && !settings.streamVideo)" :title="'Rozpocznij: ' + nextTitle" @click="modal = true"><i></i>Rozpocznij transmisję…</button>
      <GoLiveModal v-if="modal" @close="modal = false" />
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
.ythumb { display: grid; grid-template-columns: 124px minmax(0, 1fr); align-items: center; gap: 8px 12px; margin-top: 10px; padding: 8px; border-radius: 12px; background: var(--panel2); }
.thumb-img { display: block; width: 100%; min-height: 0; padding: 0; border: 0; border-radius: 8px; overflow: hidden; aspect-ratio: 16 / 9; background: var(--panel3); cursor: zoom-in; }
.thumb-img img { display: block; width: 100%; height: 100%; object-fit: cover; }
.thumb-txt { display: grid; gap: 2px; min-width: 0; font-size: 12.5px; }
.thumb-txt small { color: var(--muted); } .thumb-txt small.ok { color: var(--ok); } .thumb-txt small.wait { color: var(--accent); }
.thumb-txt .check { margin: 4px 0 0; font-size: 12px; white-space: nowrap; }
.thumb-set, .ythumb > .note { grid-column: 1 / -1; margin: 0; }
.thumb-set { justify-self: stretch; background: var(--panel3); }
.ythumb.big { grid-template-columns: minmax(0, 1fr); }
.ythumb.big .thumb-img { cursor: zoom-out; }
</style>
