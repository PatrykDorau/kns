<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref } from 'vue'
import Icon from './Icon.vue'

// Ikonka „i” zamiast długiego opisu: tekst w dymku po najechaniu, zaznaczeniu z klawiatury albo kliknięciu (dotyk).
// Dymek jest w <body>, żeby nie ucinały go przewijane kolumny; mieści się w oknie.
defineOptions({ inheritAttrs: false })
defineProps<{ label?: string }>()
const btn = ref<HTMLElement | null>(null), box = ref<HTMLElement | null>(null)
const open = ref(false), pinned = ref(false), at = ref({ left: 0, top: 0 })
const id = 'tip-' + Math.random().toString(36).slice(2, 8)
async function show() {
  open.value = true
  await nextTick()
  const b = btn.value?.getBoundingClientRect(), t = box.value?.getBoundingClientRect()
  if (!b || !t) return
  const below = b.bottom + 6 + t.height < innerHeight - 8
  at.value = { left: Math.max(8, Math.min(b.left + b.width / 2 - t.width / 2, innerWidth - t.width - 8)), top: below ? b.bottom + 6 : Math.max(8, b.top - 6 - t.height) }
}
function hide() { open.value = false; pinned.value = false }
function leave() { if (!pinned.value) open.value = false }
function click() { if (pinned.value) hide(); else { pinned.value = true; show() } }
const away = (e: Event) => { if (open.value && !btn.value?.contains(e.target as Node)) hide() }
addEventListener('scroll', away, true); addEventListener('pointerdown', away, true)
onBeforeUnmount(() => { removeEventListener('scroll', away, true); removeEventListener('pointerdown', away, true) })
</script>

<template>
  <button ref="btn" v-bind="$attrs" type="button" class="info-tip" :aria-label="label || 'Informacja'" :aria-describedby="open ? id : undefined"
          @mouseenter="show" @mouseleave="leave" @focus="show" @blur="hide" @click.stop.prevent="click" @keydown.esc="hide"><Icon name="info" /></button>
  <Teleport to="body"><span v-if="open" :id="id" ref="box" class="info-tip-box" role="tooltip" :style="{ left: at.left + 'px', top: at.top + 'px' }"><slot /></span></Teleport>
</template>

<style>
button.info-tip, .desk-stage-rest button.info-tip { display: inline-grid; place-items: center; flex: none; width: 22px; height: 22px; min-height: 0; padding: 0 !important; border: 0 !important; border-radius: 50%; background: transparent; color: var(--muted); vertical-align: middle; cursor: help; }
button.info-tip:hover, button.info-tip:focus-visible { color: var(--text); }
button.info-tip svg { width: 15px; height: 15px; }
.info-tip-box { position: fixed; z-index: 1200; width: max-content; max-width: min(320px, calc(100vw - 16px)); padding: 9px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--panel3, #2b2b2b); color: var(--text); font-size: 12.5px; font-weight: 400; line-height: 1.45; text-align: left; white-space: normal; box-shadow: 0 10px 30px rgba(0, 0, 0, .5); pointer-events: none; }
</style>
