<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { nearestService, serviceTime, settings } from '@/stores'
import { sermonThumb } from '@/services/studio/cards'
import { ask } from '@/utils/ask'
import { useDesk } from '@/composables/stream/useStreamDesk'
import { PRIVACY, when } from '@/composables/stream/useYouTube'
import { rec, recTarget } from '@/services/studio/record'
import ReadyList from './ReadyList.vue'
import { planStart } from './plannedStart'

// Okno „Rozpocznij transmisję”: co nadajemy, kiedy (teraz / za chwilę / o godzinie), jakość, nagrywanie, napisy
// i gotowość — wszystko przed startem w jednym miejscu. Start i odliczanie robi to okno; przycisk w nagłówku je otwiera.
const emit = defineEmits<{ close: [] }>()
const { yt, ytBusy, upcoming, chosenId, chosen, newTitle, privacy, goLive, liveError, engine, readiness, readyCount, readyTotal, lyricsInfo, service, autoKbps, openCfg } = useDesk()

const svc = computed(() => service.value || nearestService.value)
const svcAt = computed(() => (svc.value ? new Date(`${svc.value.date}T${serviceTime(svc.value)}`).getTime() : 0))

// kiedy: teraz, za N minut albo o godzinie (domyślnie 10 min przed nabożeństwem, gdy jeszcze nie minęło)
const mode = ref<'now' | 'in' | 'at'>('now')
const inMin = ref(5)
const pad = (n: number) => String(n).padStart(2, '0')
const hhmm = (t: number) => { const d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()) }
const atTime = ref(hhmm(svcAt.value - 10 * 60000 > Date.now() ? svcAt.value - 10 * 60000 : Date.now() + 10 * 60000))
const atMs = computed(() => {
  const [h, m] = atTime.value.split(':').map(Number), d = new Date()
  d.setHours(h || 0, m || 0, 0, 0)
  if (d.getTime() < Date.now() - 60000) d.setDate(d.getDate() + 1) // godzina już minęła — jutro
  return d.getTime()
})
const startAt = computed(() => (mode.value === 'now' ? 0 : mode.value === 'in' ? Date.now() + inMin.value * 60000 : atMs.value))
const atNote = computed(() => {
  if (mode.value !== 'at') return ''
  const min = Math.round((atMs.value - Date.now()) / 60000)
  const day = new Date(atMs.value).getDate() !== new Date().getDate() ? 'jutro, ' : ''
  return min <= 0 ? 'czyli od razu' : `${day}za ${min >= 60 ? Math.floor(min / 60) + ' h ' + (min % 60) + ' min' : min + ' min'}`
})

// miniatura z planu
const thumb = ref('')
watch(() => [svc.value?.id, svc.value?.sermonTitle, svc.value?.passage, svc.value?.speaker, settings.cardPhotos], async () => {
  thumb.value = svc.value && yt.value.loggedIn ? await sermonThumb(svc.value) : ''
}, { immediate: true, deep: true })

const showReady = ref(false)
const recTo = computed(() => { const t = recTarget(); return t ? 'na pendrive ' + t.root : 'na komputer' })
const blocked = computed(() => ytBusy.value || (engine.value === 'simple' && !settings.streamVideo))

async function start() {
  const bad = readiness.value.filter(r => r.cls === 'bad').map(r => r.k + ': ' + r.v)
  if (bad.length && !(await ask('Przed startem brakuje:\n\n' + bad.join('\n') + '\n\nRozpocząć mimo to?'))) return
  if (!startAt.value || startAt.value <= Date.now() + 1000) { emit('close'); goLive(); return }
  planStart(startAt.value, () => goLive())
  emit('close')
}
function moreSettings() { emit('close'); openCfg() }
const kbpsText = computed(() => ((+settings.streamKbps || autoKbps.value) / 1000).toLocaleString('pl') + ' Mb/s' + (+settings.streamKbps ? '' : ' (auto)'))
</script>

<template>
  <Teleport to="body">
    <div class="overlay gl-overlay" @click.self="emit('close')" @keydown.esc.stop="emit('close')">
      <div class="modal gl" role="dialog" aria-modal="true" aria-label="Rozpocznij transmisję">
        <div class="modal-head">
          <h3>Rozpocznij transmisję</h3>
          <button class="iconbtn" aria-label="Zamknij" @click="emit('close')"><Icon name="x" /></button>
        </div>

        <section class="gl-sec">
          <h4>Co nadajemy</h4>
          <div class="gl-what">
            <div class="gl-thumb"><img v-if="thumb" :src="thumb" alt="Miniatura transmisji z planu nabożeństwa"></div>
            <div class="gl-fields">
              <select v-model="chosenId" aria-label="Transmisja na YouTube">
                <option v-for="b in upcoming" :key="b.id" :value="b.id">{{ b.title }}{{ when(b) ? ' — ' + when(b) : '' }} · {{ PRIVACY[b.privacy] || b.privacy }}</option>
                <option value="new">Nowa: „{{ newTitle }}”</option>
              </select>
              <div v-if="chosenId === 'new'" class="gl-seg" role="group" aria-label="Widoczność">
                <button v-for="[v, n] in [['public', 'Publiczna'], ['unlisted', 'Niepubliczna'], ['private', 'Prywatna']]" :key="v" type="button" class="small" :class="{ on: privacy === v }" :aria-pressed="privacy === v" @click="privacy = v">{{ n }}</button>
              </div>
              <span v-else-if="chosen" class="gl-muted">Widoczność: {{ PRIVACY[chosen.privacy] || chosen.privacy }} (zmienisz w YouTube Studio)</span>
              <label class="gl-check"><input type="checkbox" :checked="settings.ytAutoThumb !== false" @change="settings.ytAutoThumb = ($event.target as HTMLInputElement).checked"> Miniatura z planu nabożeństwa</label>
            </div>
          </div>
        </section>

        <section class="gl-sec">
          <h4>Kiedy</h4>
          <div class="gl-seg" role="group" aria-label="Kiedy rozpocząć">
            <button type="button" class="small" :class="{ on: mode === 'now' }" :aria-pressed="mode === 'now'" @click="mode = 'now'">Teraz</button>
            <button type="button" class="small" :class="{ on: mode === 'in' }" :aria-pressed="mode === 'in'" @click="mode = 'in'">Za kilka minut</button>
            <button type="button" class="small" :class="{ on: mode === 'at' }" :aria-pressed="mode === 'at'" @click="mode = 'at'">O godzinie</button>
          </div>
          <div v-if="mode === 'in'" class="gl-seg" role="group" aria-label="Za ile minut">
            <button v-for="m in [1, 3, 5, 10, 15]" :key="m" type="button" class="small" :class="{ on: inMin === m }" :aria-pressed="inMin === m" @click="inMin = m">{{ m }} min</button>
          </div>
          <div v-if="mode === 'at'" class="gl-row">
            <input v-model="atTime" type="time" aria-label="Godzina startu">
            <span class="gl-muted">{{ atNote }}<template v-if="svcAt > Date.now()"> · nabożeństwo o {{ hhmm(svcAt) }}</template></span>
          </div>
          <p v-if="mode !== 'now'" class="gl-muted">Odliczanie widać na przycisku w nagłówku; tam też je anulujesz. Aplikacja musi być włączona.</p>
        </section>

        <section class="gl-sec">
          <h4>Przy starcie</h4>
          <label class="gl-check"><input v-model="settings.recAuto" type="checkbox"> Nagrywaj razem z transmisją <span class="gl-muted">— {{ rec.on ? 'nagrywanie już trwa' : recTo }}</span></label>
          <div class="gl-row gl-q">
            <label>Rozdzielczość<select v-model="settings.streamQuality"><option value="1080">1080p</option><option value="720">720p</option></select></label>
            <label>Klatki<select v-model.number="settings.streamFps"><option :value="25">25</option><option :value="30">30</option><option :value="50">50</option><option :value="60">60</option></select></label>
            <label>Przepływność<select v-model.number="settings.streamKbps"><option :value="0">auto ({{ (autoKbps / 1000).toLocaleString('pl') }} Mb/s)</option><option v-for="v in [3000, 4500, 6000, 8000, 10000, 12000]" :key="v" :value="v">{{ (v / 1000).toLocaleString('pl') }} Mb/s</option></select></label>
          </div>
          <span class="gl-muted">Napisy: {{ lyricsInfo }} · <button class="linkbtn" @click="moreSettings">więcej ustawień (rzutnik, dźwięk, koder)</button></span>
        </section>

        <section class="gl-sec">
          <button class="gl-ready" :class="{ full: readyCount === readyTotal }" :aria-expanded="showReady" @click="showReady = !showReady">
            <b>Gotowość {{ readyCount }} z {{ readyTotal }}</b><span>{{ showReady ? 'Zwiń' : 'Pokaż listę' }}</span><Icon :name="showReady ? 'up' : 'down'" />
          </button>
          <ReadyList v-if="showReady" all />
        </section>

        <p v-if="liveError" class="note bad">{{ liveError }}</p>
        <div class="gl-foot">
          <span class="gl-muted">{{ kbpsText }} · {{ settings.streamQuality === '720' ? '720p' : '1080p' }}{{ settings.streamFps || 30 }}</span>
          <button class="gl-cancel" @click="emit('close')">Anuluj</button>
          <button class="gl-go" :disabled="blocked" @click="start"><i></i>{{ mode === 'now' || startAt <= Date.now() + 1000 ? 'Rozpocznij teraz' : 'Rozpocznij o ' + hhmm(startAt) }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.gl-overlay { z-index: 40; }
.gl { width: min(560px, 100%); display: flex; flex-direction: column; }
.gl :deep(.icon) { width: 16px; height: 16px; }
.gl-sec { flex: none; display: flex; flex-direction: column; gap: 10px; padding: 12px 0; }
.gl-sec + .gl-sec { border-top: 1px solid var(--line); }
.gl .gl-sec h4 { margin: 0; font-size: 13px; font-weight: 600; letter-spacing: 0; text-transform: none; color: var(--text); }
.gl-what { display: grid; grid-template-columns: 150px minmax(0, 1fr); gap: 12px; align-items: start; }
.gl-thumb { aspect-ratio: 16 / 9; border-radius: 8px; overflow: hidden; background: var(--panel2); }
.gl-thumb img { display: block; width: 100%; height: 100%; object-fit: cover; }
.gl-fields { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.gl-fields select { width: 100%; }
.gl-seg { display: flex; flex-wrap: wrap; gap: 4px; }
.gl-seg .on { background: var(--accent); color: var(--accent-ink, #000); }
.gl-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.gl .gl-q label { display: flex; flex-direction: column; gap: 4px; margin: 0; flex: 1; min-width: 110px; }
.gl .gl-check { display: flex; align-items: center; gap: 8px; margin: 0; color: var(--text); font-size: 13px; }
.gl-muted { color: var(--muted); font-size: 12.5px; margin: 0; }
.gl-ready { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 10px; border: 0; border-radius: 10px; background: var(--panel2); text-align: left; }
.gl-ready b { flex: 1; color: var(--warn, #e5a93b); }
.gl-ready.full b { color: var(--ok); }
.gl-ready span { color: var(--muted); font-size: 12px; font-weight: 500; }
.gl-foot { display: flex; align-items: center; gap: 8px; padding-top: 14px; border-top: 1px solid var(--line); }
.gl-foot .gl-muted { flex: 1; }
.gl-go { display: inline-flex; align-items: center; gap: 8px; padding: 0 16px; height: 36px; border: 0; border-radius: 999px; background: #e5484d; color: #fff; font-weight: 800; }
.gl-go i { width: 9px; height: 9px; border-radius: 50%; background: #fff; }
.gl-go:hover:not(:disabled) { background: #f05a5f; }
.gl-go:disabled { opacity: .5; }
</style>
