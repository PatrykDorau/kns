<script setup lang="ts">
// Do sprawdzania na bieżąco: słowa dopasowanej zwrotki z bazy (usłyszane są jaśniejsze) i to, co naprawdę usłyszał komputer.
import { listen } from '@/stores/songListen'
import { nowVerse, status, words } from '@/components/display/rehearsalStatus'
</script>

<template>
  <div v-if="status?.kind === 'song' && nowVerse || listen.text && listen.hears !== 'quiet'" class="rw">
    <p v-if="status?.kind === 'song' && nowVerse" class="rw-verse"><span v-for="(l, i) in words" :key="i"><template v-for="(w, j) in l" :key="j"><b v-if="w.hit">{{ w.text }}</b><template v-else>{{ w.text }}</template>{{ ' ' }}</template></span></p>
    <p v-if="listen.text && listen.hears !== 'quiet'" class="rw-heard"><small>Usłyszane:</small> {{ listen.text }}</p>
  </div>
</template>

<style scoped>
.rw { display: grid; gap: 8px; }
.rw p { margin: 0; line-height: 1.45; }
.rw-verse { font-size: 16px; color: var(--muted); }
.rw-verse span { display: block; }
.rw-verse b { font-weight: 600; color: var(--text); }
.rw-heard { font-size: 13.5px; color: var(--muted); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.rw-heard small { font-size: inherit; color: var(--accent); }
</style>
