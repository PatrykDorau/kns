<script setup lang="ts">
// Małe okienko próby: zostaje na wierzchu, gdy ktoś pracuje w aplikacji. Przeciąga się za nagłówek, dwa kliknięcia powiększają.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import VerseTip from '@/components/display/VerseTip.vue'
import RehearsalWords from '@/components/display/RehearsalWords.vue'
import { level as width, nowSong, status } from '@/components/display/rehearsalStatus'
import { settings } from '@/stores'
import { listen, rehearsal } from '@/stores/songListen'

const GAP = 12
const el = ref<HTMLElement | null>(null)
const room = ref({ w: 0, h: 0 }) // tyle okienko może się przesunąć
const measure = () => { if (el.value) room.value = { w: Math.max(0, innerWidth - el.value.offsetWidth - 2 * GAP), h: Math.max(0, innerHeight - el.value.offsetHeight - 2 * GAP) } }
let watcher: ResizeObserver | null = null
onMounted(() => { measure(); watcher = new ResizeObserver(measure); watcher.observe(el.value!); addEventListener('resize', measure) })
onBeforeUnmount(() => { watcher?.disconnect(); removeEventListener('resize', measure) })
// Położenie jako ułamek wolnego miejsca: okienko nigdy nie wypada poza ekran, także gdy urośnie albo zmieni się okno aplikacji.
const place = computed(() => { const p = settings.rehearsalPos || { x: 1, y: 1 }; return { left: GAP + p.x * room.value.w + 'px', top: GAP + p.y * room.value.h + 'px' } })
const share = (v: number, all: number) => (all ? Math.max(0, Math.min(1, v / all)) : 0)
let grab: { dx: number, dy: number } | null = null
const dragging = ref(false)
function down(e: PointerEvent) {
  if (e.button || (e.target as HTMLElement).closest('button')) return
  const r = el.value!.getBoundingClientRect()
  grab = { dx: e.clientX - r.left, dy: e.clientY - r.top }
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function move(e: PointerEvent) {
  if (!grab) return
  dragging.value = true
  settings.rehearsalPos = { x: share(e.clientX - grab.dx - GAP, room.value.w), y: share(e.clientY - grab.dy - GAP, room.value.h) }
}
function up() { grab = null; dragging.value = false }
const enlarge = () => { listen.rehearsalOpen = true }
</script>

<template>
  <div ref="el" class="rm" role="region" :class="[status?.kind, { dragging }]" :style="place" aria-label="Próba zespołu, małe okienko">
    <div class="rm-head" title="Przeciągnij, żeby przesunąć. Dwa kliknięcia powiększają" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @dblclick="enlarge">
      <i class="rm-dot"></i><span>Próba</span>
      <div class="rm-level" aria-hidden="true"><i :style="{ width }"></i></div>
      <small>Zapisane: {{ rehearsal.length }}</small>
      <button class="iconbtn" title="Powiększ" aria-label="Powiększ ekran próby" @click="enlarge"><Icon name="expand" /></button>
    </div>
    <div v-if="status" class="rm-body">
      <b>{{ status.title }}</b>
      <span>{{ status.text }}</span>
      <div v-if="status.kind === 'song' && nowSong" class="rm-order" aria-label="Kolejność zwrotek"><VerseTip v-for="(v, j) in nowSong.order" :key="j" :text="v.text"><i :class="{ on: j === nowSong.order.length - 1 }">{{ v.key }}</i></VerseTip></div>
      <RehearsalWords />
    </div>
  </div>
</template>

<style scoped>
.rm { position: fixed; z-index: 900; width: min(360px, calc(100vw - 24px)); max-height: calc(100vh - 24px); overflow: hidden; border-radius: 14px; border: 1px solid color-mix(in srgb, var(--text) 30%, transparent); background: var(--panel); color: var(--text); box-shadow: 0 14px 40px rgba(0, 0, 0, .55); }
.rm.song { border-color: var(--ok); }
.rm.bad { border-color: var(--live); }
.rm-head { display: flex; align-items: center; gap: 9px; padding: 6px 6px 6px 14px; background: var(--panel2); cursor: grab; user-select: none; touch-action: none; font-weight: 600; font-size: 13.5px; }
.rm.dragging .rm-head { cursor: grabbing; }
.rm-dot { flex: none; width: 9px; height: 9px; border-radius: 50%; background: var(--live); }
.rm-level { flex: 1; height: 5px; border-radius: 3px; overflow: hidden; background: var(--panel3); }
.rm-level i { display: block; height: 100%; background: var(--ok); transition: width .12s linear; }
.rm-head small { font-weight: 400; color: var(--muted); }
.rm-body { display: grid; gap: 3px; padding: 11px 14px 13px; }
.rm-body > b { font-size: 16.5px; line-height: 1.3; }
.rm-body > span { font-size: 13.5px; color: var(--muted); }
.rm-order { display: flex; flex-wrap: wrap; gap: 4px; margin: 5px 0; }
.rm-order i { min-width: 24px; padding: 2px 6px; border-radius: 6px; background: var(--panel3); font-style: normal; font-size: 12.5px; font-weight: 600; text-align: center; }
.rm-order i.on { background: var(--ok); color: #10241a; }
.rm-body :deep(.rw) { margin-top: 5px; }
.rm-body :deep(.rw-verse) { font-size: 14.5px; }
</style>
