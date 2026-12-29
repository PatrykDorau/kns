<script setup lang="ts">
// Po najechaniu (albo wejściu klawiaturą) pokazuje całą zwrotkę obok elementu. mark — wyróżnia słowa usłyszane przed chwilą.
import { computed, onBeforeUnmount, ref } from 'vue'
import { markWords } from '@/components/display/rehearsalStatus'

const props = defineProps<{ text: string, mark?: boolean }>()
const at = ref<Record<string, string> | null>(null)
const lines = computed(() => (at.value ? markWords(props.text, !!props.mark) : []))
function show(e: Event) {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect(), under = r.bottom < innerHeight * 0.6
  at.value = { left: Math.max(8, Math.min(r.left, innerWidth - 388)) + 'px', ...(under ? { top: r.bottom + 6 + 'px' } : { bottom: innerHeight - r.top + 6 + 'px' }) }
  addEventListener('scroll', hide, true)
}
function hide() { at.value = null; removeEventListener('scroll', hide, true) }
onBeforeUnmount(hide)
</script>

<template>
  <span class="vt" @pointerenter="show" @pointerleave="hide" @focusin="show" @focusout="hide" @dragstart="hide"><slot />
    <Teleport to="body"><div v-if="at" class="vt-box" role="tooltip" :style="at"><span v-for="(l, i) in lines" :key="i"><template v-for="(w, j) in l" :key="j"><b v-if="w.hit">{{ w.text }}</b><template v-else>{{ w.text }}</template>{{ ' ' }}</template></span></div></Teleport>
  </span>
</template>

<style scoped>
.vt { display: flex; min-width: 0; }
.vt-box { position: fixed; z-index: 1000; width: max-content; max-width: min(380px, calc(100vw - 16px)); padding: 11px 14px; border-radius: 11px; border: 1px solid color-mix(in srgb, var(--text) 30%, transparent); background: var(--panel3); color: var(--text); box-shadow: 0 12px 34px rgba(0, 0, 0, .55); font-size: 14.5px; line-height: 1.5; pointer-events: none; }
.vt-box span { display: block; }
.vt-box b { color: var(--ok); font-weight: 600; }
</style>
