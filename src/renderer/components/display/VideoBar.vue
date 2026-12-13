<script setup lang="ts">
import { computed, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { volume } from '@/stores'

// Sterowanie filmem: pod podglądem (wybrany film) i w okienku „na żywo” (film, który gra na rzutniku, gdy wybrane jest co innego).
const fmt = (s: number) => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') }
const props = defineProps<{ v: { time: number, duration: number, paused: boolean } }>()
const emit = defineEmits<{ toggle: [], seek: [time: number] }>()
const dragged = ref<number | null>(null) // w trakcie przesuwania pasek nie ucieka za filmem
const pos = computed(() => dragged.value ?? (props.v.duration ? Math.round((props.v.time / props.v.duration) * 1000) : 0))
const time = computed(() => (dragged.value === null ? props.v.time : (dragged.value / 1000) * props.v.duration))
function commit(e: Event) { emit('seek', (+(e.target as HTMLInputElement).value / 1000) * props.v.duration); dragged.value = null }
</script>

<template>
  <button class="iconbtn solid" :title="v.paused ? 'Odtwórz' : 'Pauza'" :aria-label="v.paused ? 'Odtwórz' : 'Pauza'" @click="emit('toggle')"><Icon :name="v.paused ? 'play' : 'pause'" /></button>
  <input class="seek" type="range" min="0" max="1000" :value="pos" aria-label="Pozycja filmu" @input="dragged = +($event.target as HTMLInputElement).value" @change="commit">
  <span class="time">{{ fmt(time) }} / {{ fmt(v.duration) }}</span>
  <span class="vb-vol"><Icon name="volume" /><input v-model.number="volume" class="vol" type="range" min="0" max="1" step="0.05" aria-label="Głośność na rzutniku" :title="'Głośność na rzutniku: ' + Math.round(volume * 100) + '%'"><span class="time">{{ Math.round(volume * 100) }}%</span></span>
</template>
