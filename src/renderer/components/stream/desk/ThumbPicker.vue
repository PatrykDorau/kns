<script setup lang="ts">
import InfoTip from '@/components/common/InfoTip.vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Icon from '@/components/common/Icon.vue'
import PhotoPicker from './PhotoPicker.vue'
import { nearestService, settings } from '@/stores'
import { THUMB_COLORS, THUMB_LAYOUTS, sermonThumb, setThumbOwn, thumbImage, thumbLook, thumbOwn } from '@/services/studio/thumbs'
import { useDesk } from '@/composables/stream/useStreamDesk'
import type { ThumbLook } from '@/types'

// Wybór miniatury transmisji: układ (kafelki z tym nabożeństwem), kolor, napis i co na niej jest — albo własny wgrany obraz.
// Wygląd zostaje na następny raz; własny napis i obraz — tylko dla tego nabożeństwa. Na YouTube idzie dopiero przyciskiem albo przy starcie.
const emit = defineEmits<{ close: [] }>()
const { chosen, service, thumbBusy, thumbError, thumbKey, thumbOf, askThumb, mediaList, addMediaFiles } = useDesk()
const svc = computed(() => service.value || nearestService.value)
const look = computed(thumbLook), own = computed(() => thumbOwn(svc.value))
const ownSrc = computed(() => thumbImage(own.value?.pic)), useOwn = computed(() => !!own.value?.on && !!ownSrc.value)
const set = (patch: Partial<ThumbLook>) => { settings.ytThumbLook = { ...(settings.ytThumbLook || {}), ...patch } }
const mine = (patch: { text?: string, pic?: string, on?: boolean }) => { if (svc.value) setThumbOwn(svc.value, patch) }
function pick(id: ThumbLook['layout']) { set({ layout: id }); if (own.value?.on) mine({ on: false }) }
const show: [('passage' | 'speaker' | 'date' | 'brand'), string][] = [['passage', 'Fragment'], ['speaker', 'Kaznodzieja'], ['date', 'Data'], ['brand', 'Logo i nazwa']]
// w układzie „Fragment” fragment jest tytułem — nie ma czego wyłączać
const showNow = computed(() => (look.value.layout === 'fragment' ? show.slice(1) : show))
// plik z dysku: trafia do Biblioteki i od razu jest miniaturą
async function upload() {
  const before = new Set(mediaList.value.map(x => x.id))
  if (!(await addMediaFiles())) return
  const it = mediaList.value.find(x => x.type === 'image' && !before.has(x.id))
  if (it) mine({ pic: it.id, on: true })
}

// duży podgląd — to, co pójdzie na YouTube; kafelki — to samo nabożeństwo w każdym układzie
const big = ref(''), tiles = ref<Record<string, string>>({}), error = ref('')
let timer = 0, turn = 0
async function redraw() {
  const s = svc.value, n = ++turn
  if (!s) return
  try { const im = await sermonThumb(s); if (n !== turn) return; big.value = im; error.value = '' } catch (e) { if (n !== turn) return; big.value = ''; error.value = 'Miniatura: ' + ((e as Error).message || e) }
  for (const [id] of THUMB_LAYOUTS) {
    const im = await sermonThumb(s, { ...look.value, layout: id }, 480).catch(() => '')
    if (n !== turn) return
    tiles.value = { ...tiles.value, [id]: im }
  }
}
watch(() => JSON.stringify([svc.value && [svc.value.id, svc.value.sermonTitle, svc.value.passage, svc.value.speaker, svc.value.date], look.value, own.value]), () => { clearTimeout(timer); timer = window.setTimeout(redraw, 200) })
onMounted(redraw)
onBeforeUnmount(() => { clearTimeout(timer); turn = -1e9 })
const sent = computed(() => !!(chosen.value && svc.value && thumbOf(chosen.value.id) === thumbKey(svc.value)))
</script>

<template>
  <Teleport to="body">
    <div class="overlay th-ov" @click.self="emit('close')" @keydown.esc.stop="emit('close')">
      <div class="modal th" role="dialog" aria-modal="true" aria-label="Miniatura transmisji">
        <div class="modal-head">
          <h3>Miniatura transmisji</h3>
          <button class="iconbtn" aria-label="Zamknij" @click="emit('close')"><Icon name="x" /></button>
        </div>
        <p v-if="!svc" class="note">Miniatura powstaje z planu nabożeństwa, a w kalendarzu nie ma żadnego nadchodzącego.</p>
        <template v-else>
          <div class="th-grid" role="group" aria-label="Układ miniatury">
            <button v-for="[id, name, tip] in THUMB_LAYOUTS" :key="id" class="th-tile" :class="{ on: !useOwn && look.layout === id }" :aria-pressed="!useOwn && look.layout === id" :title="tip" @click="pick(id)">
              <img v-if="tiles[id]" :src="tiles[id]" alt=""><span v-else class="th-ph"></span>{{ name }}
            </button>
            <button v-if="ownSrc" class="th-tile" :class="{ on: useOwn }" :aria-pressed="useOwn" @click="mine({ on: true })"><img :src="ownSrc" alt="">Własny obraz</button>
            <button v-else class="th-tile" title="JPG, PNG albo WebP, najlepiej 1280×720" @click="upload"><span class="th-ph th-up"><Icon name="import" />Wgraj z dysku…</span>Własny obraz</button>
          </div>
          <div class="th-main">
            <div class="th-big"><img v-if="big" :src="big" alt="Podgląd miniatury"></div>
            <div class="th-side">
              <template v-if="useOwn">
                <div class="th-row"><button class="small" @click="upload"><Icon name="import" />Wgraj inny…</button><PhotoPicker text="Z biblioteki…" @update:model-value="mine({ pic: $event, on: true })" /></div>
                <p class="th-muted">Tylko dla tego nabożeństwa. <InfoTip>Najlepiej 1280×720. Inne proporcje zostaną przycięte do 16:9.</InfoTip></p>
              </template>
              <template v-else>
                <label class="fld th-field"><span>Napis na miniaturze</span><input :value="own?.text || ''" maxlength="90" :placeholder="svc.sermonTitle || svc.passage || svc.speaker || 'Nabożeństwo'" @change="mine({ text: ($event.target as HTMLInputElement).value })">
                </label>
                <div class="th-row" role="group" aria-label="Kolor miniatury">
                  <button v-for="[id, name, bg] in THUMB_COLORS" :key="id" class="desk-swatch" :class="{ on: look.color === id }" :style="{ background: bg }" :title="name" :aria-label="'Kolor: ' + name" :aria-pressed="look.color === id" @click="set({ color: id })"></button>
                </div>
                <div class="th-row" role="group" aria-label="Co pokazać">
                  <label v-for="[k, name] in showNow" :key="k" class="check"><input class="sw" type="checkbox" :checked="look[k]" @change="set({ [k]: ($event.target as HTMLInputElement).checked })"> {{ name }}</label>
                </div>
                <div v-if="!ownSrc" class="th-row"><PhotoPicker text="Własny obraz z biblioteki…" @update:model-value="mine({ pic: $event, on: true })" /></div>
              </template>
            </div>
          </div>
          <p v-if="error || thumbError" class="note bad" role="alert">{{ error || thumbError }}</p>
          <div class="th-foot">
            <span class="th-muted">{{ !chosen ? (settings.ytAutoThumb !== false ? 'Ustawi się na YouTube przy starcie albo zaplanowaniu.' : 'Automatyczne ustawianie jest wyłączone.') : sent ? 'Ta miniatura jest już na YouTube.' : 'Jeszcze niewysłana na YouTube.' }}</span>
            <button v-if="chosen && !sent" :disabled="thumbBusy || !!error" @click="askThumb(chosen, svc)">{{ thumbBusy ? 'Wysyłam…' : 'Ustaw teraz na YouTube' }}</button>
            <button class="primary" @click="emit('close')">Gotowe</button>
          </div>
        </template>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.th-ov { z-index: 75; } /* nad oknem startu transmisji (70) i wysuwaną prawą kolumną (60), pod wyborem zdjęcia i pytaniami */
.th { width: min(900px, 100%); display: flex; flex-direction: column; gap: 14px; }
.th-main { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 18px; align-items: start; }
.th-big { aspect-ratio: 16 / 9; border-radius: 10px; overflow: hidden; background: var(--panel2); }
.th-big img { display: block; width: 100%; height: 100%; }
.th-side { display: grid; gap: 14px; min-width: 0; }
.th .th-field { display: grid; gap: 6px; margin: 0; }
.th-field input { width: 100%; color: var(--text); }
.th-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; }
.th-row .desk-swatch { width: 30px; height: 30px; }
.th .th-row .check { margin: 0; }
.th-muted { margin: 0; color: var(--muted); font-size: 12.5px; }
.th-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.th-tile { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; align-content: start; justify-items: stretch; min-width: 0; min-height: 0; padding: 6px 6px 8px; border: 2px solid transparent; border-radius: 10px; background: var(--panel2); font-size: 13px; line-height: 1.2; text-align: center; }
.th-tile.on { border-color: var(--accent); }
.th-tile img, .th-ph { display: block; width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 6px; background: var(--panel3); }
.th-tile .th-up { display: flex; align-items: center; justify-content: center; gap: 8px; }
.th-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.th-foot .th-muted { flex: 1 1 220px; }
@media (max-width: 760px) { .th-main { grid-template-columns: minmax(0, 1fr); } }
</style>
