<script setup lang="ts">
// Do sprawdzania na bieżąco: początek dopasowanej zwrotki (cała po najechaniu, usłyszane słowa wyróżnione) i to, co usłyszał komputer.
import VerseTip from '@/components/display/VerseTip.vue'
import { listen } from '@/stores/songListen'
import { nowVerse, opening, status } from '@/components/display/rehearsalStatus'
</script>

<template>
  <div v-if="status?.kind === 'song' && nowVerse || listen.text && listen.hears !== 'quiet'" class="rw">
    <p v-if="listen.text && listen.hears !== 'quiet'" class="rw-heard"><small>Usłyszane:</small> {{ listen.text }}</p>
    <VerseTip v-if="status?.kind === 'song' && nowVerse" :text="nowVerse.text" mark><p class="rw-verse" tabindex="0"><b>{{ nowVerse.key }}</b><span>{{ opening(nowVerse.text, 7) }}</span></p></VerseTip>
  </div>
</template>

<style scoped>
.rw { display: grid; gap: 8px; }
.rw p { margin: 0; line-height: 1.45; }
.rw-verse { display: flex; align-items: baseline; gap: 9px; min-width: 0; max-width: 100%; font-size: 16px; cursor: help; }
.rw-verse b { flex: none; color: var(--ok); }
.rw-verse span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rw-heard { font-size: 13.5px; color: var(--muted); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.rw-heard small { font-size: inherit; color: var(--accent); }
</style>
