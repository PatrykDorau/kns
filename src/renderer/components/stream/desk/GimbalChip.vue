<script setup lang="ts">
import Icon from '@/components/common/Icon.vue'
import { addGimbal, gimbals, scan } from '@/services/gimbal'

// Nagłówek pulpitu: gdy żaden gimbal nie jest połączony, zamiast całej karty „Kamery” — mały przycisk „Połącz gimbal”.
</script>

<template>
  <button v-if="!gimbals.length" class="gchip" :class="{ bad: scan.error }" :disabled="scan.busy" :title="scan.error || 'Gimbal DJI nie jest połączony — kliknij, żeby wyszukać i połączyć'" @click="addGimbal">
    <Icon name="gimbal" />{{ scan.busy ? 'Szukam…' : 'Połącz gimbal' }}
  </button>
</template>

<style scoped>
.gchip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border: 1px dashed var(--line); border-radius: 999px; background: transparent; color: var(--muted); font-size: 12px; font-weight: 600; white-space: nowrap; }
.gchip:hover:not(:disabled) { color: var(--text); border-color: color-mix(in srgb, var(--text) 35%, var(--line)); }
.gchip.bad { color: #ff8a8d; border-color: color-mix(in srgb, #e5484d 50%, transparent); }
.gchip :deep(svg) { width: 14px; height: 14px; }
</style>
