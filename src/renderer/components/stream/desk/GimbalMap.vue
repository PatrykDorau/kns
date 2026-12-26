<script setup lang="ts">
import { computed, ref } from 'vue'
import { settings } from '@/stores'
import Icon from '@/components/common/Icon.vue'
import { addShotAt, atShot, bigMove, goShot, goTo, lastShot, shotsOf, type Gimbal } from '@/services/gimbal'
import ShotPeek from './ShotPeek.vue'

// Mapa położeń gimbala: w poziomie obrót (pan), w pionie pochylenie (tilt). Domyślnie dopasowana do ujęć i kamery
// (w całym zakresie 360° ujęcia ze sceny zbijały się w jedną plamę); przycisk w rogu — cały zakres.
// Punkty mają numer i kolor ujęcia, nazwa jest w podglądzie po najechaniu.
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
const full = computed(() => !!settings.gimbalMapFull || !shotsOf(props.g).length)
const view = computed(() => {
  if (full.value) return { x0: -180, x1: 180, y0: -90, y1: 90 }
  const pts: { yaw: number, pitch: number }[] = [...shotsOf(props.g), ...(props.g.pose ? [props.g.pose] : []), ...(props.draft ? [props.draft] : [])]
  // krok 15° — skala nie skacze przy każdym drobnym ruchu kamery
  const fit = (v: number[], pad: number, min: number, lim: number) => {
    let a = Math.floor((Math.min(...v) - pad) / 15) * 15, b = Math.ceil((Math.max(...v) + pad) / 15) * 15
    while (b - a < min) { a -= 15; b += 15 }
    return [Math.max(-lim, a), Math.min(lim, b)]
  }
  const [x0, x1] = fit(pts.map(p => p.yaw), 8, 60, 180), [y0, y1] = fit(pts.map(p => p.pitch), 6, 30, 90)
  return { x0, x1, y0, y1 }
})
const px = (yaw: number) => { const v = view.value; return (Math.max(v.x0, Math.min(v.x1, yaw)) - v.x0) / (v.x1 - v.x0) * W }
const py = (pitch: number) => { const v = view.value; return (v.y1 - Math.max(v.y0, Math.min(v.y1, pitch))) / (v.y1 - v.y0) * H }
const svg = ref<SVGSVGElement | null>(null)
const hover = ref<{ yaw: number, pitch: number } | null>(null)
const aim = ref<{ yaw: number, pitch: number } | null>(null) // dokąd kamera jedzie po kliknięciu (znika, gdy dojedzie)
let aimTimer: any

function at(e: PointerEvent) {
  const r = svg.value!.getBoundingClientRect()
  const v = view.value, st = full.value ? 1 : 2 // dopasowana mapa jest dokładniejsza: co 0,5°
  const yaw = Math.round((v.x0 + (e.clientX - r.left) / r.width * (v.x1 - v.x0)) * st) / st
  const pitch = Math.round((v.y1 - (e.clientY - r.top) / r.height * (v.y1 - v.y0)) * st) / st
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
const deg = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + String(Math.abs(n)).replace('.', ',') + '°'
const one = (n: number) => Math.round(n * 10) / 10
const grid = (a: number, b: number) => { const s = b - a > 200 ? 45 : b - a > 90 ? 30 : 15, l: number[] = []; for (let n = Math.ceil((a + 1) / s) * s; n < b; n += s) l.push(n); return l }
const GRID_X = computed(() => grid(view.value.x0, view.value.x1)), GRID_Y = computed(() => grid(view.value.y0, view.value.y1))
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
    <span v-for="(s, i) in shots" :key="i" class="gmap-shot" :class="{ on: lastShot[g.key] === i && atShot(g, s), edit: edit === i, off: disabled }" role="button" tabindex="0" @keydown.enter="shot(i)"
      :style="{ left: px(s.yaw) / W * 100 + '%', top: py(s.pitch) / H * 100 + '%', '--c': s.color }" :aria-label="`${s.name}: pan ${deg(Math.round(s.yaw))}, tilt ${deg(Math.round(s.pitch))} — kliknij, żeby pojechać`"
      @click.stop="shot(i)" @contextmenu.prevent.stop><i>{{ i + 1 }}</i><ShotPeek :g="g" :i="i" :up="py(s.pitch) > H / 2" @edit="emit('edit', i)" /></span>
    <i v-if="draft" class="gmap-draft" :style="{ left: px(draft.yaw) / W * 100 + '%', top: py(draft.pitch) / H * 100 + '%' }" title="Nowe położenie edytowanego ujęcia (niezapisane)"></i>
    <i v-if="aim && !near" class="gmap-aim" :style="{ left: px(aim.yaw) / W * 100 + '%', top: py(aim.pitch) / H * 100 + '%' }"></i>
    <i v-if="pose" class="gmap-now" :style="{ left: px(pose.yaw) / W * 100 + '%', top: py(pose.pitch) / H * 100 + '%' }" title="Tu jest kamera"></i>
    <span v-for="x in GRID_X" :key="'l' + x" class="gmap-axis x" :style="{ left: px(x) / W * 100 + '%' }">{{ x === 0 ? 'przód' : deg(x) }}</span>
    <span v-for="y in GRID_Y" :key="'m' + y" class="gmap-axis y" :style="{ top: py(y) / H * 100 + '%' }">{{ deg(y) }}</span>
    <button type="button" class="gmap-full" :aria-pressed="!!settings.gimbalMapFull" :title="settings.gimbalMapFull ? 'Dopasuj mapę do ujęć' : 'Pokaż cały zakres ruchu (360°)'" :aria-label="settings.gimbalMapFull ? 'Dopasuj mapę do ujęć' : 'Pokaż cały zakres ruchu'" @click.stop="settings.gimbalMapFull = !settings.gimbalMapFull"><Icon :name="settings.gimbalMapFull ? 'target' : 'monitor'" />{{ settings.gimbalMapFull ? 'Dopasuj' : '360°' }}</button>
    <i v-if="ask" class="gmap-ask-at" :style="{ left: px(ask.at.yaw) / W * 100 + '%', top: py(ask.at.pitch) / H * 100 + '%' }"></i>
    <div v-if="ask" class="gmap-ask" role="alertdialog" aria-label="Potwierdź daleki ruch" @click.stop @contextmenu.prevent.stop>
      <span>Daleki ruch: <b>{{ ask.text }}</b>. Uważaj na kable.</span>
      <button type="button" class="small primary" @click="confirmGo">Jedź</button>
      <button type="button" class="small" @click="ask = null">Anuluj</button>
    </div>
    <span v-if="adding" class="gmap-read">Jadę i zapisuję ujęcie…</span>
    <span v-else-if="hover && !disabled" class="gmap-read">pan {{ deg(hover.yaw) }} · tilt {{ deg(hover.pitch) }} </span>
    <span v-else-if="pose" class="gmap-read">pan {{ deg(one(pose.yaw)) }} · tilt {{ deg(one(pose.pitch)) }}<template v-if="Math.abs(pose.roll) >= 0.5"> · roll {{ deg(one(pose.roll)) }}</template></span>
  </div>
</template>

<style scoped>
.gmap { position: relative; width: 100%; min-width: 260px; aspect-ratio: 2.4; border: 1px solid var(--line); border-radius: 10px; background: var(--panel2); overflow: visible; cursor: crosshair; user-select: none; }
.gmap.off { opacity: .5; cursor: not-allowed; }
.gmap > svg { position: absolute; inset: 0; width: 100%; height: 100%; display: block; border-radius: 10px; }
.gmap-grid { stroke: var(--line); stroke-width: 1; vector-effect: non-scaling-stroke; }
.gmap-grid.zero { stroke: var(--muted); stroke-dasharray: 4 4; opacity: .7; }
.gmap-hover { stroke: var(--accent); stroke-width: 1; vector-effect: non-scaling-stroke; opacity: .45; pointer-events: none; }
.gmap-shot, .gmap-now, .gmap-aim, .gmap-draft { position: absolute; transform: translate(-50%, -50%); }
.gmap-shot { cursor: pointer; z-index: 1; border-radius: 50%; }
.gmap-shot i { display: grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; background: var(--c, #ccc); color: #14161a; font: 800 11px/1 inherit; font-style: normal; box-shadow: 0 0 0 2px rgba(0, 0, 0, .55); transition: transform .12s; }
.gmap-shot:hover { z-index: 5; }
.gmap-shot:hover i, .gmap-shot:focus-visible i { transform: scale(1.2); }
.gmap-shot:hover :deep(.peek), .gmap-shot:focus-visible :deep(.peek) { display: block; }
.gmap-shot.edit i { outline: 2px dashed var(--accent); outline-offset: 3px; }
.gmap-shot.off { cursor: not-allowed; }
.gmap-now { width: 28px; height: 28px; border-radius: 50%; border: 2.5px solid #fff; background: transparent; box-shadow: 0 0 0 2px rgba(0,0,0,.5); pointer-events: none; z-index: 2; transition: left .4s linear, top .4s linear; }
.gmap-aim { width: 14px; height: 14px; border: 2px dashed var(--accent); border-radius: 50%; pointer-events: none; }
.gmap-draft { width: 12px; height: 12px; border-radius: 50%; background: var(--accent); opacity: .6; pointer-events: none; }
.gmap-axis { position: absolute; font-size: 10px; color: var(--muted); pointer-events: none; }
.gmap-axis.x { bottom: 2px; transform: translateX(3px); }
.gmap-axis.y { left: 4px; transform: translateY(-100%); }
.gmap-full { position: absolute; right: 4px; bottom: 4px; z-index: 4; display: inline-flex; align-items: center; gap: 4px; min-height: 0; padding: 3px 7px; border-radius: 7px; background: color-mix(in srgb, var(--panel) 88%, transparent); color: var(--muted); font-size: 11px; cursor: pointer; }
.gmap-full:hover { color: var(--text); }
.gmap-full :deep(svg) { width: 12px; height: 12px; }
.gmap-read { position: absolute; right: 6px; top: 4px; font-size: 11px; color: var(--text); background: color-mix(in srgb, var(--panel) 85%, transparent); padding: 1px 6px; border-radius: 6px; pointer-events: none; font-variant-numeric: tabular-nums; }
.gmap-ask { position: absolute; left: 50%; top: 8px; transform: translateX(-50%); z-index: 5; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: center; max-width: calc(100% - 16px); padding: 8px 10px; border-radius: 10px; background: var(--panel); border: 1px solid #f5b342; box-shadow: 0 6px 20px rgba(0,0,0,.45); font-size: 12px; color: var(--text); cursor: default; }
.gmap-ask b { color: #f5b342; }
.gmap-ask-at { position: absolute; width: 14px; height: 14px; border: 2px solid #f5b342; border-radius: 50%; transform: translate(-50%, -50%); pointer-events: none; z-index: 3; }
</style>
