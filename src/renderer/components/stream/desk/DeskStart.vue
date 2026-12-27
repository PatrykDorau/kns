<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { nearestService, settings } from '@/stores'
import { sermonThumb, thumbTag } from '@/services/studio/thumbs'
import GoLiveModal from './GoLiveModal.vue'
import ThumbPicker from './ThumbPicker.vue'
import { cancelStart, leftText, planned } from './plannedStart'
import { useDesk } from '@/composables/stream/useStreamDesk'
import { PRIVACY, when } from '@/composables/stream/useYouTube'

// Start transmisji: co nadajemy, start i koniec. Lista „Przed startem” jest w nagłówku pulpitu, konto i klucz YouTube — w osobnej sekcji.
const { yt, ytBusy, upcoming, chosenId, chosen, newTitle, nextTitle, privacy, live, liveOn, liveError, liveBroadcast, stopLive, engine, lyricsInfo, service, thumbBusy, thumbError, thumbKey, thumbOf, askThumb } = useDesk()
const modal = ref(false), picking = ref(false)
const svc = computed(() => service.value || nearestService.value)
// podgląd miniatury z planu (karta kazania) — odświeżany po zmianie planu albo zdjęcia
const thumb = ref('')
const thumbState = computed(() => {
  const was = chosen.value && thumbOf(chosen.value.id), auto = settings.ytAutoThumb !== false
  if (!chosen.value) return auto ? { v: 'Ustawi się przy starcie', cls: 'ok' } : { v: 'Nie ustawi się sama', cls: '' }
  return !svc.value || !was ? { v: 'Jeszcze nieustawiona', cls: 'wait' } : was === thumbKey(svc.value) ? { v: 'Ustawiona na YouTube', cls: 'ok' } : { v: 'Zmieniona, jeszcze niewysłana', cls: 'wait' }
})
let thumbTimer = 0, thumbTurn = 0
watch(() => [svc.value?.id, svc.value?.sermonTitle, svc.value?.passage, svc.value?.speaker, svc.value?.date, svc.value && thumbTag(svc.value), yt.value.loggedIn && !liveOn.value], () => {
  clearTimeout(thumbTimer)
  if (!svc.value || !yt.value.loggedIn || liveOn.value) return
  thumbTimer = window.setTimeout(async () => { const n = ++thumbTurn, im = await sermonThumb(svc.value).catch(() => ''); if (n === thumbTurn) thumb.value = im }, 300)
}, { immediate: true, deep: true })
</script>

<template>
  <section v-if="yt.loggedIn" class="desk-ctrl desk-start" aria-label="Transmisja">
    <template v-if="!liveOn">
      <label class="fld desk-field"><span>Transmisja</span><select v-model="chosenId">
          <option v-for="b in upcoming" :key="b.id" :value="b.id">{{ b.title }}{{ when(b) ? ', ' + when(b) : '' }} · {{ PRIVACY[b.privacy] || b.privacy }}</option>
          <option value="new">Nowa: „{{ newTitle }}”</option>
        </select>
      </label>
      <label v-if="chosenId === 'new'" class="fld desk-field"><span>Widoczność</span><select v-model="privacy"><option value="public">Publiczna</option><option value="unlisted">Niepubliczna</option><option value="private">Prywatna</option></select>
      </label>
      <div v-if="svc" class="ythumb">
        <button class="thumb-img" title="Wybierz wygląd miniatury" aria-label="Wybierz wygląd miniatury" @click="picking = true"><img v-if="thumb" :src="thumb" alt="Miniatura transmisji"></button>
        <div class="thumb-txt">
          <b>Miniatura</b>
          <small :class="thumbState.cls">{{ thumbState.v }}</small>
          <label class="check" title="Miniatura ustawia się sama przy tworzeniu i starcie transmisji"><input class="sw" type="checkbox" :checked="settings.ytAutoThumb !== false" @change="settings.ytAutoThumb = ($event.target as HTMLInputElement).checked"> Sama przy starcie</label>
        </div>
        <button class="small thumb-set" @click="picking = true">Zmień wygląd…</button>
        <button v-if="chosen" class="small thumb-set" :disabled="thumbBusy" title="Wyślij miniaturę na YouTube od razu" @click="askThumb(chosen, svc)">{{ thumbBusy ? 'Wysyłam…' : 'Ustaw teraz' }}</button>
        <p v-if="thumbError" class="note bad">{{ thumbError }}</p>
      </div>
      <button v-if="planned.at" class="desk-golive" title="Nadawanie zacznie się samo. Kliknij, żeby anulować" @click="cancelStart"><i></i>Start za {{ leftText() }} · anuluj</button>
      <button v-else class="desk-golive" :disabled="ytBusy || (engine === 'simple' && !settings.streamVideo)" :title="'Rozpocznij: ' + nextTitle" @click="modal = true"><i></i>Rozpocznij albo zaplanuj…</button>
      <ThumbPicker v-if="picking" @close="picking = false" />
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
.ythumb { display: grid; grid-template-columns: 124px minmax(0, 1fr); align-items: center; gap: 8px 12px; margin-top: 10px; padding: 8px; border-radius: 12px; background: var(--panel2); }
.thumb-img { display: block; width: 100%; min-height: 0; padding: 0; border: 0; border-radius: 8px; overflow: hidden; aspect-ratio: 16 / 9; background: var(--panel3); cursor: pointer; }
.thumb-img img { display: block; width: 100%; height: 100%; object-fit: cover; }
.thumb-txt { display: grid; gap: 2px; min-width: 0; font-size: 12.5px; }
.thumb-txt small { color: var(--muted); } .thumb-txt small.ok { color: var(--ok); } .thumb-txt small.wait { color: var(--accent); }
.thumb-txt .check { margin: 4px 0 0; font-size: 12px; white-space: nowrap; }
.ythumb > .note { grid-column: 1 / -1; margin: 0; }
.thumb-set { justify-self: stretch; background: var(--panel3); }
.thumb-set:only-of-type, .thumb-set:last-of-type:nth-of-type(2) { grid-column: 1 / -1; }
</style>
