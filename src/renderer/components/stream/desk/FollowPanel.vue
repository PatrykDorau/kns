<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import InfoTip from '@/components/common/InfoTip.vue'
import { label, type Gimbal } from '@/services/gimbal'
import { FOVS, followOf, following, fovOf, openFollow, pickFollow, resumeFollow, setFov, stopFollow } from '@/services/gimbal/follow'
import { followPicture } from '@/services/gimbal/followSource'

// Podążanie za osobą: obraz tej kamery z ramkami wokół ludzi. Klik w osobę — gimbal trzyma ją w kadrze; klik w inną — zmiana.
const props = defineProps<{ g: Gimbal }>()
const f = computed(() => followOf(props.g)), on = computed(() => following(props.g))
const video = ref<HTMLVideoElement | null>(null), view = ref<HTMLElement | null>(null)
const has = ref(false), tile = ref({ x: 0, y: 0, s: 1 })
function attach() {
  const p = followPicture(props.g), v = video.value
  if (!v) return
  const cur = (v.srcObject as MediaStream | null)?.getVideoTracks()[0] || null
  if (p.track !== cur) { v.srcObject = p.track ? new MediaStream([p.track]) : null; if (p.track) v.play().catch(() => {}) }
  has.value = !!p.track; tile.value = p.tile
}
const timer = setInterval(attach, 300)
onMounted(attach)
onBeforeUnmount(() => { clearInterval(timer); if (video.value) video.value.srcObject = null })
// okienko multiview: powiększone tak, żeby wypełniło podgląd
const crop = computed(() => { const t = tile.value, z = 100 / t.s; return { width: z + '%', height: z + '%', left: -t.x * z + '%', top: -t.y * z + '%' } })
const place = (b: { x: number, y: number, w: number, h: number }) => ({ left: b.x * 100 + '%', top: b.y * 100 + '%', width: b.w * 100 + '%', height: b.h * 100 + '%' })
const mine = (p: { x: number, y: number }) => !!f.value.box && f.value.box.x === p.x && f.value.box.y === p.y
function click(e: MouseEvent) {
  if ((e.target as HTMLElement).closest('.flw-box')) return
  const r = view.value!.getBoundingClientRect()
  pickFollow(props.g, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height)
}
const status = computed(() => f.value.text || f.value.none || (f.value.phase === 'search' ? 'Szukam osoby… kamera czeka.' : f.value.phase === 'track' ? 'Podążam za wskazaną osobą.' + (f.value.cpu ? ' Wolniej, bo procesor jest zajęty w ' + f.value.cpu + '%.' : '') : !f.value.people.length ? 'Szukam osób na obrazie…' : 'Kliknij osobę, za którą kamera ma podążać.'))
</script>

<template>
  <div class="flw" role="group" :aria-label="'Podążanie za osobą: ' + label(g)">
    <div ref="view" class="flw-view" :class="{ on }" @click="click">
      <video v-show="has" ref="video" muted playsinline :style="crop"></video>
      <span v-if="!has" class="flw-none">Brak obrazu tej kamery</span>
      <button v-for="(p, i) in f.people" :key="i" class="flw-box" :class="{ mine: mine(p) }" :style="place(p)" :aria-pressed="mine(p)" :aria-label="mine(p) ? 'Śledzona osoba' : 'Podążaj za osobą ' + (i + 1)" @click="pickFollow(g, p.x + p.w / 2, p.y + p.h / 2)"><b v-if="mine(p)">Podążam</b></button>
    </div>
    <div class="flw-side">
      <p class="flw-text" :title="f.ms ? 'Rozpoznanie jednej klatki: ' + f.ms + ' ms' : ''" :class="{ bad: f.bad, wait: f.phase === 'search' }" role="status">{{ status }}</p>
      <button v-if="on" class="flw-stop" @click="stopFollow(g)"><Icon name="x" />Zatrzymaj podążanie</button>
      <button v-else-if="f.resume" class="flw-go" title="Podążaj dalej za tą samą osobą" @click="resumeFollow(g)"><Icon name="target" />Wznów</button>
      <div class="flw-fov" role="group" aria-label="Kadr kamery">
        <span>Kadr <InfoTip label="Po co ustawiać kadr">Jak szeroko widzi teraz kamera. Od tego zależy szybkość ruchu. Kamera kołysze się na boki? Wybierz ciaśniejszy. Nie nadąża za osobą? Wybierz szerszy.</InfoTip></span>
        <button v-for="[name, v] in FOVS" :key="v" class="small" :aria-pressed="fovOf(g) === v" @click="setFov(g, v)">{{ name }}</button>
      </div>
      <button class="small flw-close" :title="on ? 'Kamera podąża dalej, a zatrzymasz ją w nagłówku' : ''" @click="openFollow(g, false)">Schowaj</button>
    </div>
  </div>
</template>

<style scoped>
.flw { display: grid; grid-template-columns: minmax(0, 480px) minmax(190px, 1fr); gap: 16px; align-items: start; }
.flw-view { position: relative; aspect-ratio: 16 / 9; overflow: hidden; border: 2px solid var(--line); border-radius: 11px; background: #000; cursor: pointer; }
.flw-view.on { border-color: var(--accent); }
.flw-view video { position: absolute; max-width: none; object-fit: fill; }
.flw-none { position: absolute; inset: 0; display: grid; place-items: center; color: #b3aea8; font-size: 13px; }
.flw-box { position: absolute; min-height: 0; padding: 0; border: 2px solid rgba(255, 255, 255, .85) !important; border-radius: 6px; background: transparent; box-shadow: 0 0 0 1px rgba(0, 0, 0, .5); cursor: pointer; }
.flw-box:hover, .flw-box:focus-visible { border-color: var(--accent) !important; background: rgba(246, 168, 54, .2); }
.flw-box.mine { border: 3px solid var(--accent) !important; }
.flw-box b { position: absolute; left: 0; bottom: 0; padding: 1px 6px; border-radius: 0 5px 0 0; background: var(--accent); color: #2a1a00; font-size: 11px; }
.flw-side { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; min-width: 0; }
.flw-text { margin: 0; font-size: 13.5px; line-height: 1.4; color: var(--text); min-height: 2.8em; }
.flw-text.wait { color: var(--accent); } .flw-text.bad { color: #ff8a8d; }
.flw-stop, .flw-go { display: inline-flex; align-items: center; gap: 8px; min-height: 38px; padding: 6px 14px; font-weight: 700; }
.flw-stop { border-color: #e5484d; background: #e5484d; color: #fff; }
.flw-go { border-color: var(--accent); color: var(--accent); }
.flw-fov { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); }
.flw-fov > span { display: inline-flex; align-items: center; gap: 4px; }
.flw-fov button[aria-pressed=true] { border-color: var(--accent); color: var(--text); background: color-mix(in srgb, var(--accent) 16%, transparent); }
@media (max-width: 900px) { .flw { grid-template-columns: minmax(0, 1fr); } }
</style>
