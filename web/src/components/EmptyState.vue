<script setup lang="ts">
// Pusty widok: ikona, jedno zdanie, co tu będzie, i (gdy można) przycisk pierwszej akcji w miejscu, na które się patrzy.
defineProps<{ icon: string, title: string, text?: string }>()
</script>

<template>
  <div class="empty-state">
    <span class="es-ic"><svg class="i" aria-hidden="true"><use :href="'#' + icon"/></svg></span>
    <b>{{ title }}</b>
    <p v-if="text">{{ text }}</p>
    <slot />
  </div>
</template>

<style scoped>
.empty-state { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 32px 20px; margin: 8px 0; border-radius: 24px; background: var(--panel); text-align: center; }
.es-ic { display: grid; place-items: center; width: 52px; height: 52px; margin-bottom: 6px; border-radius: 50%; background: var(--panel2); color: var(--accent-text); }
.es-ic svg { width: 24px; height: 24px; }
.empty-state b { font-size: 17px; }
.empty-state p { margin: 0; max-width: 42ch; color: var(--muted); font-size: 14.5px; line-height: 1.5; }
.empty-state :slotted(button) { margin-top: 12px; }
</style>
