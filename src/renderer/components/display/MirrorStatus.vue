<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { settings } from '@/stores'
import { mirrorOut } from '@/services/projectorMirror'

// Rzutnik: co idzie do Streamu (na drugim laptopie) — w nagłówku, żeby obsługa rzutnika widziała, że film/slajdy
// jeszcze się wysyłają, że Stream jest podłączony, albo że coś nie działa (np. brak logowania do Google).
const now = ref(Date.now())
const t = setInterval(() => { now.value = Date.now() }, 5000)
onBeforeUnmount(() => clearInterval(t))
const st = computed(() => {
  if (!settings.mirrorStream) return null
  const o = mirrorOut, heard = now.value - o.streamSeenAt < 75000
  const busy = o.peers.find(p => p.file)
  if (busy) return { cls: 'wait', text: 'Do Streamu (' + busy.name + ') bezpośrednio: ' + busy.file + ' — ' + busy.pct + '%' }
  if (o.error && settings.mirrorDrive !== false) return { cls: 'bad', text: 'Stream: ' + o.error }
  if (o.live) return { cls: 'wait', text: 'Do Streamu: ' + o.live.label + ' — ' + o.live.pct + '%' }
  if (o.sending) return { cls: heard ? 'ok' : 'muted', text: 'Do Streamu w tle: ' + o.sending.label + ' — ' + o.sending.pct + '% (zostało ' + o.sending.left + ')' }
  const conn = o.peers.filter(p => p.state === 'połączony').map(p => p.name)
  if (conn.length) return { cls: 'ok', text: (o.streamLive ? 'Stream nadaje · ' : 'Stream · ') + 'bezpośrednio: ' + conn.join(', ') }
  return heard ? { cls: 'ok', text: o.streamLive ? 'Stream nadaje — ma to, co na rzutniku' : 'Stream połączony' } : { cls: 'muted', text: 'Stream niepodłączony' }
})
</script>

<template>
  <span v-if="st" class="mst" :class="st.cls" :title="st.text + ' · Materiały dla Streamu (Ustawienia aplikacji → Dla streamu)'" role="status"><Icon name="monitor" /><span>{{ st.text }}</span></span>
</template>

<style scoped>
.mst { display: inline-flex; align-items: center; gap: 6px; max-width: 420px; min-width: 0; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; background: color-mix(in srgb, var(--text) 8%, transparent); color: var(--muted); }
.mst span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mst :deep(svg) { width: 14px; height: 14px; flex: none; }
.mst.ok { color: var(--text); background: color-mix(in srgb, #3fb950 18%, transparent); }
.mst.wait { color: var(--text); background: color-mix(in srgb, #e3a008 26%, transparent); }
.mst.bad { color: #fff; background: #c8352d; }
</style>
