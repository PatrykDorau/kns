<script setup lang="ts">
import Icon from '@/components/common/Icon.vue'
import { fetchProjFile, projLink } from '@/services/projectorMirror'

// Stan rzutnika na innym komputerze: czy się odzywa, co pokazuje i na jakim etapie jest materiał (Dysk Google, pobieranie).
// compact — pigułka w nagłówku podglądu/wizji (opis w podpowiedzi); bez — wiersz z opisem i przyciskiem.
defineProps<{ compact?: boolean }>()
</script>

<template>
  <span v-if="projLink && compact" class="pls-pill" :class="projLink.cls" :title="projLink.text + (projLink.hint ? ' — ' + projLink.hint : '')" role="status"><Icon name="monitor" />{{ projLink.text }}</span>
  <div v-else-if="projLink" class="pls" :class="projLink.cls" role="status">
    <span class="pls-dot" aria-hidden="true"></span>
    <span class="pls-txt"><b>{{ projLink.text }}</b><small v-if="projLink.hint">{{ projLink.hint }}</small></span>
    <button v-if="projLink.file" class="small" @click="fetchProjFile(projLink.file, true)"><Icon name="import" />{{ projLink.act }}</button>
  </div>
</template>

<style scoped>
.pls { display: flex; align-items: center; gap: 10px; margin: 6px 0; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--line); background: color-mix(in srgb, var(--text) 4%, transparent); }
.pls-dot { width: 9px; height: 9px; border-radius: 50%; flex: none; background: var(--muted); }
.pls.ok .pls-dot { background: #3fb950; }
.pls.warn .pls-dot { background: #e3a008; }
.pls.bad { border-color: #c8352d; }
.pls.bad .pls-dot { background: #e5534b; }
.pls-txt { display: flex; flex-direction: column; min-width: 0; flex: 1; line-height: 1.25; }
.pls-txt b { font-size: 13px; overflow-wrap: anywhere; }
.pls-txt small { font-size: 11px; color: var(--muted); }
.pls-pill { display: inline-flex; align-items: center; gap: 4px; max-width: 60%; margin-left: 8px; padding: 1px 8px; border-radius: 999px; overflow: hidden; font-size: 11px; font-weight: 600; letter-spacing: 0; text-transform: none; text-overflow: ellipsis; white-space: nowrap; vertical-align: middle; background: color-mix(in srgb, var(--text) 10%, transparent); color: var(--text); }
.pls-pill :deep(svg) { width: 13px; height: 13px; flex: none; }
.pls-pill.ok { background: color-mix(in srgb, #3fb950 22%, transparent); }
.pls-pill.warn { background: color-mix(in srgb, #e3a008 28%, transparent); }
.pls-pill.bad { background: #c8352d; color: #fff; }
</style>
