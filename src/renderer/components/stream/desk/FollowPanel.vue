<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import InfoTip from '@/components/common/InfoTip.vue'
import { label, type Gimbal } from '@/services/gimbal'
import { FOVS, followOf, following, fovOf, openFollow, resumeFollow, setFov, stopFollow } from '@/services/gimbal/follow'
import FollowBoxes from './FollowBoxes.vue'
import { followPicture, followPlace } from '@/services/gimbal/followSource'

// Podążanie za osobą: stan i przyciski. Osobę wskazuje się na podglądzie albo wizji; własny obraz panel pokazuje tylko wtedy,
// gdy tej kamery tam nie widać (np. jest poza wizją i obraz idzie z multiview).
const props = defineProps<{ g: Gimbal }>()
const f = computed(() => followOf(props.g)), on = computed(() => following(props.g))
const place = computed(() => followPlace(props.g))
const video = ref<HTMLVideoElement | null>(null)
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
const where = computed(() => place.value === 'preview' ? 'na podglądzie' : place.value === 'program' ? 'na obrazie „Na wizji”' : 'na obrazie obok')
const how = computed(() => 'Kliknij osobę ' + where.value + ', a kamera zacznie za nią podążać.')
const status = computed(() => f.value.text || f.value.none || (f.value.phase === 'search' ? 'Szukam osoby… kamera czeka.' : f.value.phase === 'track' ? 'Podążam za wskazaną osobą.' + (f.value.cpu ? ' Wolniej, bo procesor jest zajęty w ' + f.value.cpu + '%.' : '') : how.value))
</script>

<template>
  <div class="flw" :class="{ bare: place }" role="group" :aria-label="'Podążanie za osobą: ' + label(g)">
    <div v-if="!place" class="flw-view" :class="{ on }">
      <video v-show="has" ref="video" muted playsinline :style="crop"></video>
      <span v-if="!has" class="flw-none">Brak obrazu tej kamery</span>
      <FollowBoxes v-if="has" :g="g" />
    </div>
    <div class="flw-side">
      <p class="flw-text" :title="f.ms ? 'Rozpoznanie jednej klatki: ' + f.ms + ' ms' : ''" :class="{ bad: f.bad, wait: f.phase === 'search' }" role="status">{{ status }}<small v-if="!on && f.text && !f.none">{{ how }}</small></p>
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
.flw.bare { grid-template-columns: minmax(0, 1fr); }
.flw.bare .flw-side { flex-flow: row wrap; align-items: center; gap: 10px 16px; }
.flw.bare .flw-text { flex: 1 1 100%; min-height: 0; }
.flw-text small { display: block; color: var(--text); font-size: 12.5px; }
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
