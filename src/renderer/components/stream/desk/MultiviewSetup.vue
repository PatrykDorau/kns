<script setup lang="ts">
import InfoTip from '@/components/common/InfoTip.vue'
import { computed, onBeforeUnmount, onMounted, ref, watchEffect } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { settings } from '@/stores'
import { gimbals, label } from '@/services/gimbal'
import { chooseMultiview, multiviewDevices, mv, needMultiview, type Tile } from '@/services/studio/multiview'

// Ustawienie multiview (raz): wybór przejściówki HDMI–USB i kliknięcie okienka każdej kamery na żywym obrazie.
const emit = defineEmits<{ close: [] }>()
const devices = ref<{ label: string }[]>([])
const refused = ref('')
const loadDevices = async () => { devices.value = await multiviewDevices().catch(() => []) }
const missing = computed(() => !!settings.multiviewDevice && !devices.value.some(d => d.label === settings.multiviewDevice))
async function choose(e: Event) { const el = e.target as HTMLSelectElement; refused.value = await chooseMultiview(el.value); el.value = settings.multiviewDevice || '' }

const vid = ref<HTMLVideoElement | null>(null)
watchEffect(() => { if (vid.value) vid.value.srcObject = mv.stream })
onMounted(() => { loadDevices(); navigator.mediaDevices.addEventListener('devicechange', loadDevices); needMultiview('ustawienia', true) })
onBeforeUnmount(() => { navigator.mediaDevices.removeEventListener('devicechange', loadDevices); needMultiview('ustawienia', false) })

const picked = ref('')
const cur = computed(() => gimbals.find(g => g.name === picked.value) || gimbals.find(g => !tile(g.name)) || gimbals[0])
const big = ref(false)
const tile = (name: string): Tile | undefined => settings.multiviewTiles?.[name]
const cells = computed(() => { const n = big.value ? 2 : 4; return Array.from({ length: n * n }, (_, i) => ({ x: (i % n) / n, y: Math.floor(i / n) / n, s: 1 / n })) })
const place = (t: Tile) => ({ left: t.x * 100 + '%', top: t.y * 100 + '%', width: t.s * 100 + '%', height: t.s * 100 + '%' })
function assign(t: Tile) {
  const g = cur.value
  if (!g) return
  settings.multiviewTiles = { ...(settings.multiviewTiles || {}), [g.name]: t }
  picked.value = gimbals.find(x => !tile(x.name))?.name || g.name
}
</script>

<template>
  <Teleport to="body">
    <div class="overlay mv-ov" @click.self="emit('close')" @keydown.esc.stop="emit('close')">
      <div class="modal mv" role="dialog" aria-modal="true" aria-label="Multiview z ATEM">
        <div class="modal-head"><h3>Multiview z ATEM</h3><span class="spacer"></span><button class="iconbtn" aria-label="Zamknij" @click="emit('close')"><Icon name="x" /></button></div>
        <label class="fld mv-dev"><span>Przejściówka HDMI–USB</span><select :value="settings.multiviewDevice || ''" @change="choose">
            <option value="">Nie używam</option>
            <option v-if="missing" :value="settings.multiviewDevice">{{ settings.multiviewDevice }} (niepodłączona)</option>
            <option v-for="d in devices" :key="d.label" :value="d.label">{{ d.label }}</option>
          </select>
        </label>
        <p v-if="refused" class="note bad">{{ refused }}</p>
        <template v-if="settings.multiviewDevice">
          <p v-if="!gimbals.length" class="muted mv-p">Połącz gimbal, żeby wskazać okienko jego kamery.</p>
          <div v-else class="mv-bar">
            <span v-if="gimbals.length > 1" class="mv-seg" role="group" aria-label="Kamera"><button v-for="g in gimbals" :key="g.key" class="small" :aria-pressed="cur === g" @click="picked = g.name">{{ label(g) }}</button></span>
            <span>Kliknij okienko, w którym jest <b>{{ label(cur!) }}</b>.</span>
            <label class="mv-big"><input class="sw" v-model="big" type="checkbox"> Duże okienko</label>
          </div>
          <div class="mv-view">
            <video ref="vid" muted autoplay playsinline></video>
            <p v-if="!mv.stream" class="mv-msg" role="status">{{ mv.error || 'Łączę z przejściówką…' }}</p>
            <template v-if="mv.stream && gimbals.length">
              <button v-for="(c, i) in cells" :key="i" class="mv-cell" :style="place(c)" :aria-label="'Okienko ' + (i + 1)" @click="assign(c)"></button>
            </template>
            <template v-for="g in gimbals" :key="g.key"><span v-if="tile(g.name)" class="mv-tile" :class="{ on: cur === g }" :style="place(tile(g.name)!)"><b>{{ label(g) }}</b></span></template>
          </div>
          <p class="muted mv-p">Zamiast multiview widać program? <InfoTip>W ATEM Software Control wybierz Output i ustaw to wyjście HDMI na Multiview.</InfoTip></p>
        </template>
        <p v-else class="muted mv-p">Podłącz wolne wyjście HDMI z ATEM (w Mini Extreme HDMI 2 ma multiview od nowości) do przejściówki, a przejściówkę do USB w tym komputerze. Potem wybierz ją z listy. Transmisja dalej bierze obraz kablem USB z ATEM.</p>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.mv-ov { z-index: 75; }
.mv { width: min(860px, 100%); display: flex; flex-direction: column; gap: 12px; }
.mv-dev { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; font-weight: 600; } .mv-dev select { flex: 1 1 240px; min-width: 0; }
.mv-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; font-size: 14px; }
.mv-seg { display: inline-flex; gap: 6px; } .mv-seg button[aria-pressed=true] { border-color: var(--accent); }
.mv-big { margin-left: auto; display: inline-flex; align-items: center; gap: 6px; }
.mv-view { position: relative; width: 100%; aspect-ratio: 16 / 9; background: #000; border-radius: 8px; overflow: hidden; }
.mv-view video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: fill; }
.mv-msg { position: absolute; inset: 0; display: grid; place-items: center; margin: 0; padding: 20px; text-align: center; color: #b3aea8; }
.mv-cell { position: absolute; padding: 0; border: 1px solid rgba(255, 255, 255, .18); border-radius: 0; background: transparent; cursor: pointer; }
.mv-cell:hover, .mv-cell:focus-visible { background: rgba(246, 168, 54, .28); border-color: var(--accent); }
.mv-tile { position: absolute; border: 3px solid #fff; pointer-events: none; } .mv-tile.on { border-color: var(--accent); }
.mv-tile b { position: absolute; left: 4px; top: 4px; padding: 2px 7px; border-radius: 5px; background: rgba(0, 0, 0, .8); color: #fff; font-size: 12px; }
.mv-p { margin: 0; font-size: 13px; line-height: 1.45; }
</style>
