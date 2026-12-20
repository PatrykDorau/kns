<script setup lang="ts">
import { computed, ref } from 'vue'
import { addShotAt, bigMove, goShot, goTo, lastShot, shotsOf, type Gimbal } from '@/services/gimbal'
import ShotPeek from './ShotPeek.vue'

// Mapa położeń gimbala: w poziomie obrót (pan) −180…180°, w pionie pochylenie (tilt) −90…90°.
// Kliknięcie w mapę — kamera jedzie w to miejsce (w czasie przejścia), kliknięcie w punkt ujęcia — jak przycisk ujęcia,
// najechanie na punkt — podgląd ujęcia (klatka z kamery i opcje), prawy klik na mapie — kamera jedzie tam i zapisuje nowe ujęcie.
// Daleki ruch (duży obrót, pochylenie albo powrót przechyłu — kable od kamery) czeka na potwierdzenie „Jedź” nad mapą.
// Kropka z obwódką — gdzie kamera jest teraz; punkty — zapisane ujęcia (edytowane — przerywana obwódka).
const props = defineProps<{ g: Gimbal, disabled?: boolean, edit?: number, draft?: { yaw: number, pitch: number } | null }>()
const emit = defineEmits<{ edit: [i: number] }>()
const adding = ref(false)
// potwierdzenie dalekiego ruchu: co zrobić po „Jedź”; samo znika po 6 s
const ask = ref<{ text: string, at: { yaw: number, pitch: number }, run: () => void } | null>(null)
let askTimer: any
function guard(t: { yaw: number, pitch: number }, run: () => void) {
  clearTimeout(askTimer)
  const big = bigMove(props.g, t)
  if (!big) { ask.value = null; run(); return }
  ask.value = { text: big, at: t, run }
  askTimer = setTimeout(() => { ask.value = null }, 6000)
}
function confirmGo() { const a = ask.value; clearTimeout(askTimer); ask.value = null; a?.run() }
async function addHere(e: PointerEvent) {
  if (props.disabled || adding.value) return
  const p = at(e)
  guard(p, async () => {
    adding.value = true; aim.value = p
    try { await addShotAt(props.g, p.yaw, p.pitch) } finally { adding.value = false }
  })
}
const W = 360, H = 180
const px = (yaw: number) => ((Math.max(-180, Math.min(180, yaw)) + 180) / 360) * W
const py = (pitch: number) => ((90 - Math.max(-90, Math.min(90, pitch))) / 180) * H
const svg = ref<SVGSVGElement | null>(null)
const hover = ref<{ yaw: number, pitch: number } | null>(null)
const aim = ref<{ yaw: number, pitch: number } | null>(null) // dokąd kamera jedzie po kliknięciu (znika, gdy dojedzie)
let aimTimer: any

function at(e: PointerEvent) {
  const r = svg.value!.getBoundingClientRect()
  const yaw = Math.round(((e.clientX - r.left) / r.width) * 360 - 180)
  const pitch = Math.round(90 - ((e.clientY - r.top) / r.height) * 180)
  return { yaw: Math.max(-180, Math.min(180, yaw)), pitch: Math.max(-90, Math.min(90, pitch)) }
}
function click(e: PointerEvent) {
  if (props.disabled) return
  const p = at(e)
  guard(p, () => {
    aim.value = p; clearTimeout(aimTimer); aimTimer = setTimeout(() => { aim.value = null }, 12000)
    goTo(props.g, { ...p, zoom: null })
  })
}
function shot(i: number) {
  if (props.disabled) return
  const s = shotsOf(props.g)[i]
  if (!s) return
  guard(s, () => { aim.value = null; goShot(props.g, i) })
}
const shots = computed(() => shotsOf(props.g))
const pose = computed(() => props.g.pose)
// kamera dojechała — znacznik celu znika
const near = computed(() => aim.value && pose.value && Math.abs(aim.value.yaw - pose.value.yaw) < 3 && Math.abs(aim.value.pitch - pose.value.pitch) < 3)
const deg = (n: number) => (n > 0 ? '+' : '') + n + '°'
const GRID_X = [-135, -90, -45, 0, 45, 90, 135]
const GRID_Y = [-60, -30, 0, 30, 60]
</script>

<template>
  <div class="gmap" :class="{ off: disabled }">
    <svg ref="svg" :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" role="img" aria-label="Mapa położeń gimbala — kliknij, żeby kamera tam pojechała"
      @pointermove="hover = at($event)" @pointerleave="hover = null" @click="click($event as PointerEvent)" @contextmenu.prevent="addHere($event as PointerEvent)">
      <line v-for="x in GRID_X" :key="'x' + x" :x1="px(x)" :x2="px(x)" y1="0" :y2="H" class="gmap-grid" :class="{ zero: x === 0 }" />
      <line v-for="y in GRID_Y" :key="'y' + y" x1="0" :x2="W" :y1="py(y)" :y2="py(y)" class="gmap-grid" :class="{ zero: y === 0 }" />
      <line v-if="hover && !disabled" :x1="px(hover.yaw)" :x2="px(hover.yaw)" y1="0" :y2="H" class="gmap-hover" />
      <line v-if="hover && !disabled" x1="0" :x2="W" :y1="py(hover.pitch)" :y2="py(hover.pitch)" class="gmap-hover" />
    </svg>
    <!-- punkty jako HTML nad mapą (SVG jest rozciągany, kropki mają zostać okrągłe) -->
    <span v-for="(s, i) in shots" :key="i" class="gmap-shot" :class="{ on: lastShot[g.key] === i, edit: edit === i, off: disabled }" role="button" tabindex="0" @keydown.enter="shot(i)"
      :style="{ left: px(s.yaw) / W * 100 + '%', top: py(s.pitch) / H * 100 + '%' }" :aria-label="`${s.name}: pan ${deg(Math.round(s.yaw))}, tilt ${deg(Math.round(s.pitch))} — kliknij, żeby pojechać`"
      @click.stop="shot(i)" @contextmenu.prevent.stop><i></i><span>{{ s.name }}</span><ShotPeek :g="g" :i="i" :up="py(s.pitch) > H / 2" @edit="emit('edit', i)" /></span>
    <i v-if="draft" class="gmap-draft" :style="{ left: px(draft.yaw) / W * 100 + '%', top: py(draft.pitch) / H * 100 + '%' }" title="Nowe położenie edytowanego ujęcia (niezapisane)"></i>
    <i v-if="aim && !near" class="gmap-aim" :style="{ left: px(aim.yaw) / W * 100 + '%', top: py(aim.pitch) / H * 100 + '%' }"></i>
    <i v-if="pose" class="gmap-now" :style="{ left: px(pose.yaw) / W * 100 + '%', top: py(pose.pitch) / H * 100 + '%' }" title="Tu jest kamera"></i>
    <span class="gmap-axis l">−180°</span><span class="gmap-axis c">przód 0°</span><span class="gmap-axis r">+180°</span>
    <span class="gmap-axis t">góra</span><span class="gmap-axis b">dół</span>
    <i v-if="ask" class="gmap-ask-at" :style="{ left: px(ask.at.yaw) / W * 100 + '%', top: py(ask.at.pitch) / H * 100 + '%' }"></i>
    <div v-if="ask" class="gmap-ask" role="alertdialog" aria-label="Potwierdź daleki ruch" @click.stop @contextmenu.prevent.stop>
      <span>Daleki ruch: <b>{{ ask.text }}</b>. Uważaj na kable.</span>
      <button type="button" class="small primary" @click="confirmGo">Jedź</button>
      <button type="button" class="small" @click="ask = null">Anuluj</button>
    </div>
    <span v-if="adding" class="gmap-read">Jadę i zapisuję ujęcie…</span>
    <span v-else-if="hover && !disabled" class="gmap-read">pan {{ deg(hover.yaw) }} · tilt {{ deg(hover.pitch) }} · prawy klik — nowe ujęcie</span>
  </div>
</template>

<style scoped>
.gmap { position: relative; width: 100%; min-width: 260px; aspect-ratio: 2.4; border: 1px solid var(--line); border-radius: 10px; background: var(--panel2); overflow: visible; cursor: crosshair; user-select: none; }
.gmap.off { opacity: .5; cursor: not-allowed; }
.gmap svg { position: absolute; inset: 0; width: 100%; height: 100%; display: block; border-radius: 10px; }
.gmap-grid { stroke: var(--line); stroke-width: 1; vector-effect: non-scaling-stroke; }
.gmap-grid.zero { stroke: var(--muted); stroke-dasharray: 4 4; opacity: .7; }
.gmap-hover { stroke: var(--accent); stroke-width: 1; vector-effect: non-scaling-stroke; opacity: .45; pointer-events: none; }
.gmap-shot, .gmap-now, .gmap-aim, .gmap-draft { position: absolute; transform: translate(-50%, -50%); }
.gmap-shot { display: flex; align-items: center; gap: 4px; padding: 0; border: 0 !important; background: transparent !important; color: var(--text); font-size: 11px; cursor: pointer; transform: translate(-6px, -50%); z-index: 1; }
.gmap-shot i { width: 12px; height: 12px; flex: none; border-radius: 50%; background: var(--panel3, #333); border: 2px solid var(--text); }
.gmap-shot > span { padding: 1px 5px; border-radius: 6px; background: color-mix(in srgb, var(--panel) 85%, transparent); white-space: nowrap; max-width: 110px; overflow: hidden; text-overflow: ellipsis; }
.gmap-shot:hover { z-index: 5; }
.gmap-shot:hover :deep(.peek), .gmap-shot:focus-visible :deep(.peek) { display: block; }
.gmap-shot :deep(.peek) { left: 6px; }
.gmap-shot:hover i, .gmap-shot.on i { background: var(--accent); border-color: var(--accent); }
.gmap-shot.edit i { border-style: dashed; border-color: var(--accent); }
.gmap-shot.off { cursor: not-allowed; }
.gmap-now { width: 16px; height: 16px; border-radius: 50%; border: 3px solid var(--accent); background: transparent; box-shadow: 0 0 0 2px rgba(0,0,0,.5); pointer-events: none; z-index: 2; transition: left .4s linear, top .4s linear; }
.gmap-aim { width: 14px; height: 14px; border: 2px dashed var(--accent); border-radius: 50%; pointer-events: none; }
.gmap-draft { width: 12px; height: 12px; border-radius: 50%; background: var(--accent); opacity: .6; pointer-events: none; }
.gmap-axis { position: absolute; font-size: 10px; color: var(--muted); pointer-events: none; }
.gmap-axis.l { left: 4px; bottom: 2px; } .gmap-axis.r { right: 4px; bottom: 2px; } .gmap-axis.c { left: 50%; bottom: 2px; transform: translateX(4px); }
.gmap-axis.t { left: 4px; top: 2px; } .gmap-axis.b { left: 4px; bottom: 14px; }
.gmap-read { position: absolute; right: 6px; top: 4px; font-size: 11px; color: var(--text); background: color-mix(in srgb, var(--panel) 85%, transparent); padding: 1px 6px; border-radius: 6px; pointer-events: none; font-variant-numeric: tabular-nums; }
.gmap-ask { position: absolute; left: 50%; top: 8px; transform: translateX(-50%); z-index: 5; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: center; max-width: calc(100% - 16px); padding: 8px 10px; border-radius: 10px; background: var(--panel); border: 1px solid #f5b342; box-shadow: 0 6px 20px rgba(0,0,0,.45); font-size: 12px; color: var(--text); cursor: default; }
.gmap-ask b { color: #f5b342; }
.gmap-ask-at { position: absolute; width: 14px; height: 14px; border: 2px solid #f5b342; border-radius: 50%; transform: translate(-50%, -50%); pointer-events: none; z-index: 3; }
</style>
