<script setup lang="ts">
import { computed, ref } from 'vue'
import { settings } from '@/stores'
import { music, seekMusic, trackInfo } from '@/services/studio'
import { mmss } from '@/composables/stream/useStudioMedia'
import MusicEq from './MusicEq.vue'
import Icon from '@/components/common/Icon.vue'

// Co teraz gra (tytuł, wykonawca, pasek postępu) — osobno, żeby tykanie (kilka razy na sekundę) nie przerysowywało listy utworów.
// big — karta odtwarzacza w panelu muzyki; bez — jedna linijka
defineProps<{ big?: boolean }>()
const track = computed(() => settings.musicList.find(x => x.id === music.current) || null)
const info = computed(() => (track.value ? trackInfo(track.value) : null))
const nowName = computed(() => track.value?.name || 'Nic nie gra')
// przewijanie: w trakcie przeciągania pasek trzyma pozycję palca (odczyty co ułamek sekundy go nie cofają), puszczenie — skok
const drag = ref<number | null>(null)
const shown = computed(() => drag.value ?? music.time)
const pct = computed(() => (music.duration ? Math.min(100, (shown.value / music.duration) * 100) : 0))
const seekVal = (e: Event) => +(e.target as HTMLInputElement).value
async function seekDone(e: Event) { const v = seekVal(e); await seekMusic(v); setTimeout(() => { drag.value = null }, 600) }
</script>

<template>
  <div v-if="big" class="mp-now" :class="{ playing: music.playing }">
    <span class="mp-art" aria-hidden="true"><MusicEq v-if="music.playing" /><Icon v-else name="music" /></span>
    <div class="mp-meta">
      <b>{{ info?.title || 'Nic nie gra' }}</b>
      <small>{{ info ? info.artist + (track?.yt ? ' · z YouTube' : '') : 'Wybierz utwór z listy albo „Odtwórz wszystkie”' }}</small>
      <div class="mp-prog" :class="{ on: track && music.duration }">
        <i :style="{ width: pct + '%' }"></i>
        <input v-if="track && music.duration" type="range" min="0" :max="music.duration" step="0.5" :value="shown" aria-label="Przewiń utwór" :title="'Przewiń — ' + mmss(shown)" @input="drag = seekVal($event)" @change="seekDone">
      </div>
      <div class="mp-time"><span>{{ track && music.duration ? mmss(shown) : '0:00' }}</span><span>{{ track && music.duration ? mmss(music.duration) : '–:––' }}</span></div>
    </div>
  </div>
  <span v-else class="desk-music-now"><MusicEq v-if="music.playing" />{{ nowName }}<small v-if="music.current && music.duration"> · {{ mmss(music.time) }} / {{ mmss(music.duration) }}</small></span>
</template>

<style scoped>
.mp-now { display: flex; gap: 12px; align-items: center; min-width: 0; }
.mp-art { flex: none; display: grid; place-items: center; width: 52px; height: 52px; border-radius: 12px; color: var(--muted);
  background: linear-gradient(135deg, color-mix(in srgb, var(--accent) 22%, var(--panel2)), color-mix(in srgb, #3ccf73 14%, var(--panel2))); }
.mp-art .icon { width: 22px; height: 22px; }
.mp-art :deep(.music-eq) { width: 22px; height: 20px; gap: 3px; }
.playing .mp-art { color: var(--text); box-shadow: 0 0 0 1px color-mix(in srgb, #3ccf73 45%, transparent), 0 6px 18px -8px #3ccf73; }
.mp-meta { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.mp-meta b { font-size: 15px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mp-meta small { color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mp-prog { position: relative; height: 4px; margin-top: 6px; border-radius: 99px; background: color-mix(in srgb, var(--text) 12%, transparent); }
.mp-prog.on { height: 6px; cursor: pointer; }
.mp-prog input { position: absolute; inset: -7px 0; width: 100%; height: calc(100% + 14px); margin: 0; opacity: 0; cursor: pointer; }
.mp-prog.on:hover i::after { content: ''; position: absolute; right: -6px; top: 50%; width: 12px; height: 12px; margin-top: -6px; border-radius: 50%; background: #fff; box-shadow: 0 1px 4px rgba(0, 0, 0, .5); }
.mp-prog i { position: absolute; inset: 0 auto 0 0; border-radius: 99px; background: linear-gradient(90deg, var(--accent), #3ccf73); transition: width .25s linear; }
.mp-time { display: flex; justify-content: space-between; font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums; }
@media (prefers-reduced-motion: reduce) { .mp-prog i { transition: none; } }
</style>
