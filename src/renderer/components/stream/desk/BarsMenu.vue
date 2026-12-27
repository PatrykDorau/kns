<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { settings } from '@/stores'

// Nagłówek Studia: które paski widać nad scenami. Zawsze w tym samym miejscu, więc wyłączony pasek da się włączyć z powrotem.
const open = ref(false), root = ref<HTMLElement | null>(null), panel = ref<HTMLElement | null>(null), at = ref({ top: 0, right: 0 })
function toggle() { const r = root.value?.getBoundingClientRect(); if (r) at.value = { top: r.bottom + 8, right: Math.max(8, innerWidth - r.right) }; open.value = !open.value }
const away = (e: MouseEvent) => { const t = e.target as Node; if (open.value && !root.value?.contains(t) && !panel.value?.contains(t)) open.value = false }
const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') open.value = false }
onMounted(() => { document.addEventListener('mousedown', away); document.addEventListener('keydown', esc) })
onBeforeUnmount(() => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc) })
const on = (e: Event) => (e.target as HTMLInputElement).checked
</script>

<template>
  <span ref="root" class="bars"><button class="iconbtn" :class="{ on: open }" title="Paski nad scenami: szybkie akcje i przebieg nabożeństwa" aria-label="Paski nad scenami" :aria-expanded="open" @click="toggle"><Icon name="layoutTop" /></button></span>
  <Teleport to="body"><div v-if="open" ref="panel" class="bars-pop" role="dialog" aria-label="Paski nad scenami" :style="{ top: at.top + 'px', right: at.right + 'px' }">
    <label><span><b>Szybkie akcje</b><small>Twoje przyciski z gotowym widokiem</small></span><input class="sw" type="checkbox" :checked="settings.quickBar !== false" @change="settings.quickBar = on($event)"></label>
    <label><span><b>Przebieg nabożeństwa</b><small>Punkty po kolei, z godzinami z planu</small></span><input class="sw" type="checkbox" :checked="!!settings.runBar" @change="settings.runBar = on($event)"></label>
  </div></Teleport>
</template>

<style scoped>
.bars { display: inline-flex; }
.bars-pop { position: fixed; z-index: 200; display: grid; gap: 2px; width: 310px; padding: 8px; border: 1px solid var(--line); border-radius: 12px; background: var(--panel); box-shadow: 0 12px 32px rgba(0, 0, 0, .4); }
.bars-pop label { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 0; padding: 8px; border-radius: 8px; color: var(--text); }
.bars-pop label:hover { background: var(--panel2); }
.bars-pop span { display: grid; gap: 1px; } .bars-pop b { font-size: 13.5px; } .bars-pop small { color: var(--muted); font-size: 12px; font-weight: 400; }
</style>
