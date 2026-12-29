<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Gimbal } from '@/services/gimbal'
import { clickFollow, followOf } from '@/services/gimbal/follow'
import { cameraVideo } from '@/services/studio/camera'

// Ramki wokół osób do kliknięcia: na podglądzie albo wizji (screen — obraz kamery wypełnia tam kadr 16:9 z przycięciem)
// albo na własnym obrazie w panelu podążania.
const props = defineProps<{ g: Gimbal, screen?: boolean }>()
const f = computed(() => followOf(props.g)), el = ref<HTMLElement | null>(null)
const place = (b: { x: number, y: number, w: number, h: number }) => ({ left: b.x * 100 + '%', top: b.y * 100 + '%', width: b.w * 100 + '%', height: b.h * 100 + '%' })
const mine = (p: { x: number, y: number }) => !!f.value.box && f.value.box.x === p.x && f.value.box.y === p.y
const layer = computed(() => {
  void f.value.people // kamera mogła się zmienić — policz przy każdym nowym wyniku
  const v = props.screen ? cameraVideo() : null, k = v ? v.videoWidth / v.videoHeight / (16 / 9) : 1
  const w = Math.max(1, k) * 100, h = Math.max(1, 1 / k) * 100
  return { width: w + '%', height: h + '%', left: (100 - w) / 2 + '%', top: (100 - h) / 2 + '%' }
})
function click(e: MouseEvent) {
  const r = el.value!.getBoundingClientRect()
  clickFollow(props.g, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height)
}
</script>

<template>
  <div class="flw-clip"><div ref="el" class="flw-layer" :style="layer" title="Kliknij osobę, za którą kamera ma podążać" @click="click">
    <button v-for="(p, i) in f.people" :key="i" class="flw-box" :class="{ mine: mine(p) }" :style="place(p)" :aria-pressed="mine(p)" :aria-label="mine(p) ? 'Śledzona osoba' : 'Podążaj za osobą ' + (i + 1)" @click.stop="clickFollow(g, p.x + p.w / 2, p.y + p.h / 2)"><b v-if="mine(p)">Podążam</b></button>
  </div></div>
</template>

<style scoped>
.flw-clip { position: absolute; inset: 0; overflow: hidden; border-radius: inherit; }
.flw-layer { position: absolute; cursor: pointer; }
.flw-box { position: absolute; min-width: 0; min-height: 0; padding: 0; border: 2px solid rgba(255, 255, 255, .85) !important; border-radius: 6px; background: transparent; box-shadow: 0 0 0 1px rgba(0, 0, 0, .5); cursor: pointer; }
.flw-box:hover, .flw-box:focus-visible { border-color: var(--accent) !important; background: rgba(246, 168, 54, .2); }
.flw-box.mine { border: 3px solid var(--accent) !important; }
.flw-box b { position: absolute; left: 0; bottom: 0; padding: 1px 6px; border-radius: 0 5px 0 0; background: var(--accent); color: #2a1a00; font-size: 11px; }
</style>
