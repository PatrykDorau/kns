<script setup lang="ts">
// Podpowiedź „zespół śpiewa…” — w każdym widoku aplikacji, żeby było ją widać także ze Streamu. Niczego nie zasłania na środku.
import Icon from '@/components/common/Icon.vue'
import { label, role } from '@/stores'
import { dismissHint, listen, listenHint, showHint } from '@/stores/songListen'
</script>

<template>
  <div v-if="listenHint" class="lh" role="status" aria-live="polite">
    <Icon name="music" />
    <span class="lh-t"><small>Zespół śpiewa</small><b>{{ label(listenHint) }}</b></span>
    <button class="primary" @click="showHint"><Icon name="monitor" />Pokaż</button>
    <button class="iconbtn" title="To nie ta pieśń — nie podpowiadaj jej przez 5 minut" aria-label="Odrzuć podpowiedź" @click="dismissHint"><Icon name="x" /></button>
  </div>
  <div v-else-if="listen.on && role !== 'display'" class="lh small" role="status"><Icon name="music" />{{ listen.rehearsing ? 'Zapisuję próbę' : 'Słucham zespołu' }}</div>
</template>

<style scoped>
.lh { position: fixed; z-index: 900; left: 50%; bottom: 18px; translate: -50% 0; display: flex; align-items: center; gap: 14px; max-width: min(640px, calc(100vw - 28px)); padding: 10px 12px 10px 16px; border-radius: 14px; background: var(--panel); color: var(--text); border: 1px solid var(--accent); box-shadow: 0 14px 40px rgba(0, 0, 0, .5); }
.lh > :deep(svg) { flex: none; width: 22px; height: 22px; color: var(--accent); }
.lh-t { display: grid; min-width: 0; }
.lh-t small { font-size: 12px; color: var(--muted); }
.lh-t b { font-size: 16px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lh button { flex: none; }
.lh.small { gap: 8px; padding: 6px 12px; font-size: 13px; border-color: var(--line); color: var(--muted); }
.lh.small > :deep(svg) { width: 16px; height: 16px; }
</style>
