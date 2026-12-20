<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { loadProjectors, settings } from '@/stores'
import type { ProjectorLink } from '@/composables/stream/useProjectorList'

// Rzutnik na innym laptopie zgłasza się sam (przy starcie aplikacji i przy otwarciu okna rzutnika).
// Stream sprawdza co 20 s: gdy pojawi się (albo odezwie na nowo) laptop z rzutnikiem, z którym nie jesteśmy połączeni —
// okienko „Połącz”. Jedno kliknięcie łączy obraz rzutnika i napisy pieśni (ten sam adres).
// Ten, z którym już jesteśmy połączeni: zmieniony adres (np. „Nowy klucz” na rzutniku) podmienia się sam, bez pytania.
const offer = ref<ProjectorLink | null>(null)
const seen = new Map<string, string>() // id → ostatnie „updated”, żeby nie pytać drugi raz o to samo zgłoszenie
const dismissed = new Set<string>() // „Nie teraz” — do następnego zgłoszenia tego laptopa
const FRESH = 3 * 60000
let timer = 0, first = true

const linked = (p: ProjectorLink) => settings.streamLyrics === 'remote' && settings.streamProjector === p.id
async function poll() {
  const list = await loadProjectors().catch(() => null)
  if (!Array.isArray(list)) return
  for (const p of list as ProjectorLink[]) {
    if (p.id === settings.deviceId) continue
    const prev = seen.get(p.id), isNew = prev !== p.updated
    seen.set(p.id, p.updated)
    if (linked(p)) { if (settings.streamLyricsKey !== p.key) settings.streamLyricsKey = p.key; continue }
    const fresh = Date.now() - new Date(p.updated).getTime() < FRESH
    // pierwsze sprawdzenie po otwarciu Streamu: świeże zgłoszenia też (rzutnik mógł się włączyć chwilę wcześniej)
    if (fresh && (isNew || first) && !offer.value) { if (isNew) dismissed.delete(p.id); if (!dismissed.has(p.id)) offer.value = p }
  }
  first = false
}
function connect() {
  const p = offer.value
  if (!p) return
  settings.streamLyrics = 'remote'
  settings.streamProjector = p.id
  settings.streamLyricsKey = p.key
  if (p.screen) settings.screenRemote = true
  offer.value = null
}
function later() { if (offer.value) dismissed.add(offer.value.id); offer.value = null }
onMounted(() => { poll(); timer = window.setInterval(poll, 20000) })
onBeforeUnmount(() => clearInterval(timer))
</script>

<template>
  <Transition name="pal">
    <div v-if="offer" class="pal" role="alertdialog" aria-labelledby="pal-t">
      <span class="pal-ic"><Icon name="monitor" /></span>
      <span class="pal-txt">
        <b id="pal-t">Rzutnik jest dostępny</b>
        <small>{{ offer.name }} · {{ offer.screen ? 'obraz i napisy pieśni' : 'napisy pieśni' }}</small>
      </span>
      <button class="primary small" @click="connect"><Icon name="link" />Połącz</button>
      <button class="small" @click="later">Nie teraz</button>
    </div>
  </Transition>
</template>

<style scoped>
.pal { position: fixed; z-index: 45; right: 18px; bottom: 18px; display: flex; align-items: center; gap: 12px; max-width: min(460px, calc(100vw - 36px)); padding: 12px 14px; border: 1px solid var(--accent); border-radius: 14px; background: var(--panel); box-shadow: 0 14px 40px rgba(0, 0, 0, .5); }
.pal-ic { display: grid; place-items: center; width: 34px; height: 34px; flex: none; border-radius: 10px; background: color-mix(in srgb, var(--accent) 18%, transparent); color: var(--accent); }
.pal-ic :deep(.icon) { width: 18px; height: 18px; }
.pal-txt { display: flex; flex-direction: column; min-width: 0; flex: 1; line-height: 1.3; }
.pal-txt b { font-size: 13.5px; }
.pal-txt small { color: var(--muted); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pal button { display: inline-flex; align-items: center; gap: 6px; flex: none; }
.pal button :deep(.icon) { width: 15px; height: 15px; }
.pal-enter-active, .pal-leave-active { transition: transform .2s ease, opacity .2s ease; }
.pal-enter-from, .pal-leave-to { transform: translateY(12px); opacity: 0; }
@media (prefers-reduced-motion: reduce) { .pal-enter-active, .pal-leave-active { transition: none; } }
</style>
