<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { exportDebug } from '@/services/debugExport'
import { useDesk } from '@/composables/stream/useStreamDesk'

// „Eksport debug”: jeden plik ZIP w Pobranych — dziennik, telemetria i stan Streamu do szukania przyczyny awarii. Działa też w trakcie transmisji.
const { health } = useDesk()
const busy = ref(false), res = ref<{ file?: string, size?: number, error?: string } | null>(null)
const size = computed(() => { const n = res.value?.size || 0; return n < 1e6 ? Math.ceil(n / 1000) + ' kB' : (n / 1e6).toLocaleString('pl', { maximumFractionDigits: 1 }) + ' MB' })
let timer = 0
async function run() {
  if (busy.value) return
  busy.value = true; res.value = null; clearTimeout(timer)
  res.value = await exportDebug(health.value)
  busy.value = false
  if (!res.value.error) timer = window.setTimeout(() => { res.value = null }, 12000)
}
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <button class="small dbg" :disabled="busy" title="Zapisuje w Pobranych jeden plik z dziennikiem, telemetrią i stanem Streamu. Bez kluczy i haseł." @click="run"><Icon name="export" />{{ busy ? 'Zbieram…' : 'Eksport debug' }}</button>
  <Teleport to="body"><div v-if="res" class="dbg-note" :class="{ bad: res.error }" role="status">
    <span v-if="res.error"><b>Eksport się nie udał</b><small>{{ res.error }}</small></span>
    <span v-else><b>Plik jest w Pobranych</b><small>{{ res.file?.split(/[\\/]/).pop() }} · {{ size }}</small></span>
    <button class="iconbtn" aria-label="Zamknij" @click="res = null"><Icon name="x" /></button>
  </div></Teleport>
</template>

<style scoped>
.dbg { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.dbg :deep(svg) { width: 15px; height: 15px; }
.dbg-note { position: fixed; right: 16px; bottom: 16px; z-index: 300; display: flex; align-items: center; gap: 12px; max-width: 420px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 12px; background: var(--panel); color: var(--text); box-shadow: 0 12px 32px rgba(0, 0, 0, .4); }
.dbg-note.bad { border-color: #e5484d; }
.dbg-note span { display: grid; gap: 2px; min-width: 0; } .dbg-note small { color: var(--muted); font-size: 12.5px; overflow-wrap: anywhere; }
</style>
