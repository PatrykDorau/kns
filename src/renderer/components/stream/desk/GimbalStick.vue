<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { drive, fine, halt, stopMove, type Gimbal } from '@/services/gimbal'

// Joystick gimbala: przeciągnij gałkę — im dalej od środka, tym szybciej (obrót w poziomie, pochylenie w pionie);
// puszczenie zatrzymuje. Z klawiatury (po zaznaczeniu): strzałki — ruch, póki trzymane. Z Shiftem — ruch precyzyjny (wolniej).
const props = defineProps<{ g: Gimbal, size?: number, disabled?: boolean }>()
const pad = ref<HTMLElement | null>(null)
const knob = ref({ x: 0, y: 0 })
let active = -1

function at(e: PointerEvent) {
  const r = pad.value!.getBoundingClientRect()
  const rad = r.width / 2
  let x = (e.clientX - r.left - rad) / rad, y = (e.clientY - r.top - rad) / rad
  const len = Math.hypot(x, y); if (len > 1) { x /= len; y /= len }
  fine.on = e.shiftKey
  const [dx, dy] = drive(props.g, x, -y)
  knob.value = { x: dx, y: -dy } // w trybie „jedna oś” gałka chodzi tylko po wybranej osi
}
function down(e: PointerEvent) {
  if (props.disabled) return
  active = e.pointerId; pad.value!.setPointerCapture(e.pointerId); at(e)
}
function move(e: PointerEvent) { if (e.pointerId === active) at(e) }
function up(e: PointerEvent) { if (e.pointerId !== active) return; active = -1; knob.value = { x: 0, y: 0 }; stopMove(props.g) }

const KEYS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }
const held = new Set<string>()
function keyVec() { let x = 0, y = 0; for (const k of held) { x += KEYS[k][0]; y += KEYS[k][1] } return [x, y] }
function kdown(e: KeyboardEvent) {
  if (e.key === 'Shift') { fine.on = true; redrive(); return }
  if (!KEYS[e.key] || props.disabled) return
  e.preventDefault(); if (held.has(e.key)) return
  held.add(e.key); const [x, y] = keyVec(); fine.on = e.shiftKey; const [dx, dy] = drive(props.g, x * 0.6, y * 0.6); knob.value = { x: dx, y: -dy }
}
function kup(e: KeyboardEvent) {
  if (e.key === 'Shift') { fine.on = false; redrive(); return }
  if (!KEYS[e.key]) return
  held.delete(e.key); const [x, y] = keyVec()
  if (held.size) { const [dx, dy] = drive(props.g, x * 0.6, y * 0.6); knob.value = { x: dx, y: -dy } } else { knob.value = { x: 0, y: 0 }; stopMove(props.g) }
}
// Shift wciśnięty/puszczony w trakcie ruchu — od razu nowa szybkość
function redrive() { const { x, y } = knob.value; if (x || y) drive(props.g, x, -y) }
function blur() { fine.on = false; held.clear(); if (active < 0) { knob.value = { x: 0, y: 0 }; stopMove(props.g) } }
onBeforeUnmount(() => halt(props.g))
</script>

<template>
  <div ref="pad" class="gstick" :class="{ off: disabled, on: knob.x || knob.y }" :style="{ width: (size || 96) + 'px', height: (size || 96) + 'px' }"
    role="application" tabindex="0" :aria-disabled="disabled" aria-label="Joystick gimbala — przeciągnij albo użyj strzałek; z Shiftem wolniej" title="Przeciągnij — im dalej, tym szybciej. Shift — precyzyjnie (wolniej)."
    @pointerdown.prevent="down" @pointermove="move" @pointerup="up" @pointercancel="up" @lostpointercapture="up"
    @keydown="kdown" @keyup="kup" @blur="blur">
    <i class="gstick-cross"></i>
    <b class="gstick-knob" :style="{ transform: `translate(${knob.x * 38}%, ${knob.y * 38}%)` }"></b>
  </div>
</template>

<style scoped>
.gstick { position: relative; flex: none; border-radius: 50%; background: var(--panel2); border: 1px solid var(--line); touch-action: none; user-select: none; cursor: grab; display: grid; place-items: center; }
.gstick:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.gstick.on { cursor: grabbing; border-color: var(--accent); }
.gstick.off { opacity: .4; cursor: not-allowed; }
.gstick-cross { position: absolute; inset: 22%; border-radius: 50%; border: 1px dashed var(--line); pointer-events: none; }
.gstick-knob { width: 42%; height: 42%; border-radius: 50%; background: var(--panel3); border: 1px solid var(--muted); box-shadow: 0 2px 6px rgba(0,0,0,.4); transition: transform .08s linear; pointer-events: none; }
.gstick.on .gstick-knob { background: var(--accent); border-color: var(--accent); transition: none; }
</style>
