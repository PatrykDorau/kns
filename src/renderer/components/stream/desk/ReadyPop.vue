<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { useDesk } from '@/composables/stream/useStreamDesk'
import ReadyList from './ReadyList.vue'

// Nagłówek pulpitu (przed transmisją): ikonka listy gotowości z liczbą braków — klik otwiera całą listę bez szukania
// jej w prawej kolumnie. Stąd też wejście do przewodnika „Krok po kroku”.
const { readiness, readyCount, readyTotal } = useDesk()
const emit = defineEmits<{ guide: [] }>()
const open = ref(false), root = ref<HTMLElement | null>(null), panel = ref<HTMLElement | null>(null), at = ref({ top: 0, right: 0 })
// okienko nad wszystkim (prawa kolumna przykrywała je w nagłówku) — pod ikonką, przy prawej krawędzi ikonki
function toggle() { const r = root.value?.getBoundingClientRect(); if (r) at.value = { top: r.bottom + 8, right: Math.max(8, window.innerWidth - r.right) }; open.value = !open.value }
const missing = computed(() => readiness.value.filter(r => r.cls === 'bad' || r.cls === 'wait'))
const level = computed(() => (missing.value.some(r => r.cls === 'bad') ? 'bad' : missing.value.length ? 'wait' : 'ok'))
const title = computed(() => 'Gotowość ' + readyCount.value + ' z ' + readyTotal.value + (missing.value.length ? ' — do sprawdzenia: ' + missing.value.map(r => r.k).join(', ') : ' — wszystko gotowe'))
const away = (e: MouseEvent) => { const t = e.target as Node; if (open.value && !root.value?.contains(t) && !panel.value?.contains(t)) open.value = false }
const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') open.value = false }
onMounted(() => { document.addEventListener('mousedown', away); document.addEventListener('keydown', esc) })
onBeforeUnmount(() => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc) })
</script>

<template>
  <span ref="root" class="rpop">
    <button class="rpop-btn" :class="[level, { on: open }]" :title="title" :aria-label="title" :aria-expanded="open" @click="toggle">
      <Icon :name="level === 'ok' ? 'check' : 'checklist'" /><b>{{ readyCount }}/{{ readyTotal }}</b>
    </button>
    <Teleport to="body"><div v-if="open" ref="panel" class="rpop-panel" :style="{ top: at.top + 'px', right: at.right + 'px' }" role="dialog" aria-label="Gotowość przed transmisją">
      <header><b :class="level">Gotowość {{ readyCount }} z {{ readyTotal }}</b><button class="iconbtn" aria-label="Zamknij" @click="open = false"><Icon name="x" /></button></header>
      <button class="rpop-guide" @click="open = false; emit('guide')"><Icon name="route" /><span><b>Krok po kroku</b><small>Poprowadzi Cię przez przygotowanie</small></span><Icon name="right" /></button>
      <ReadyList all />
    </div></Teleport>
  </span>
</template>

<style scoped>
.rpop { position: relative; display: inline-flex; }
.rpop-btn { display: inline-flex; align-items: center; gap: 6px; height: 30px; min-height: 0; padding: 0 11px 0 9px; border-radius: 999px; border: 1px solid transparent; font-variant-numeric: tabular-nums; white-space: nowrap; }
.rpop-btn b { font-size: 14px; } .rpop-btn :deep(svg) { width: 16px; height: 16px; }
.rpop-btn.bad { color: #ffb3ad; background: color-mix(in srgb, var(--live) 24%, transparent); border-color: color-mix(in srgb, var(--live) 60%, transparent); }
.rpop-btn.wait { color: #f6cf8d; background: color-mix(in srgb, var(--accent) 18%, transparent); border-color: color-mix(in srgb, var(--accent) 55%, transparent); }
.rpop-btn.ok { color: var(--ok); background: color-mix(in srgb, var(--ok) 15%, transparent); border-color: color-mix(in srgb, var(--ok) 45%, transparent); }
.rpop-btn:hover, .rpop-btn.on { border-color: currentColor; }
.rpop-guide { display: flex; align-items: center; gap: 12px; width: 100%; margin-top: 6px; padding: 10px 12px; border-radius: 12px; text-align: left; }
.rpop-guide span { flex: 1; display: grid; } .rpop-guide small { color: var(--muted); font-weight: 400; }
.rpop-guide :deep(svg) { flex: none; width: 18px; height: 18px; color: var(--accent); }
.rpop-panel { position: fixed; z-index: 200; width: 380px; max-width: 90vw; max-height: calc(100vh - 120px); overflow: auto; padding: 10px 12px 12px; border-radius: 12px; background: var(--panel); border: 1px solid var(--line); box-shadow: 0 12px 32px rgba(0,0,0,.4); }
.rpop-panel header { display: flex; align-items: center; justify-content: space-between; }
.rpop-panel header b { color: var(--accent); } .rpop-panel header b.ok { color: #3ccf73; } .rpop-panel header b.bad { color: #e5484d; }
.rpop-panel :deep(.desk-ready) { margin-top: 8px; }
</style>
