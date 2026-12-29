<script setup lang="ts">
// Podpowiedź „zespół śpiewa…” — w każdym widoku aplikacji, żeby było ją widać także ze Streamu. Niczego nie zasłania na środku.
import Icon from '@/components/common/Icon.vue'
import { label, role } from '@/stores'
import RehearsalScreen from '@/components/display/RehearsalScreen.vue'
import { find } from '@/stores'
import { dismissHint, listen, listenHint, listenOther, rehearsal, showHint, showOther } from '@/stores/songListen'
</script>

<template>
  <RehearsalScreen v-if="listen.rehearsalOpen" />
  <button v-else-if="listen.rehearsing" class="lh small" title="Otwórz ekran próby" @click="listen.rehearsalOpen = true">
    <Icon name="music" /><span>Zapisuję próbę: {{ listen.error ? 'brak dźwięku' : listen.now ? find(listen.now.id)?.title : 'czekam na śpiew' }}</span><span class="pill">{{ rehearsal.length }}</span><Icon name="up" />
  </button>
  <div v-else-if="listenHint" class="lh" role="status" aria-live="polite">
    <Icon name="music" />
    <span class="lh-t"><small>{{ listenOther ? 'Zespół śpiewa jedną z dwóch — tekst jest w bazie dwa razy' : 'Zespół śpiewa' }}</small><b>{{ label(listenHint) }}</b><b v-if="listenOther">{{ label(listenOther) }}</b></span>
    <span class="lh-b"><button class="primary" :aria-label="'Pokaż: ' + label(listenHint)" @click="showHint"><Icon name="monitor" />Pokaż</button><button v-if="listenOther" class="primary" :aria-label="'Pokaż: ' + label(listenOther)" @click="showOther"><Icon name="monitor" />Pokaż</button></span>
    <button class="iconbtn" title="To nie ta pieśń — nie podpowiadaj jej przez 5 minut" aria-label="Odrzuć podpowiedź" @click="dismissHint"><Icon name="x" /></button>
  </div>
  <div v-else-if="listen.on && role !== 'display'" class="lh small" role="status"><Icon name="music" />Słucham zespołu</div>
</template>

<style scoped>
.lh { position: fixed; z-index: 900; left: 50%; bottom: 18px; translate: -50% 0; display: flex; align-items: center; gap: 14px; max-width: min(640px, calc(100vw - 28px)); padding: 10px 12px 10px 16px; border-radius: 14px; background: var(--panel); color: var(--text); border: 1px solid var(--accent); box-shadow: 0 14px 40px rgba(0, 0, 0, .5); }
.lh > :deep(svg) { flex: none; width: 22px; height: 22px; color: var(--accent); }
.lh-t { display: grid; min-width: 0; }
.lh-t small { font-size: 12px; color: var(--muted); }
.lh-t b { font-size: 16px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lh-t b + b { margin-top: 14px; }
.lh-b { display: grid; gap: 6px; flex: none; align-self: end; }
.lh button { flex: none; }
.lh.small { gap: 8px; padding: 6px 12px; font-size: 13px; border-color: var(--line); color: var(--muted); }
.lh.small > :deep(svg) { width: 16px; height: 16px; }
</style>
