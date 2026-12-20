<script setup lang="ts">
import { computed, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { autofocus, atemInput, goShot, refreshThumb, shotTime, shotsOf, type Gimbal } from '@/services/gimbal'

// Podgląd ujęcia po najechaniu (przycisk ujęcia albo punkt na mapie): klatka z kamery, położenie, czas przejścia
// i opcje: jedź, edytuj, nowy podgląd (klatka z obecnego obrazu), autofocus. Pokazuje go CSS rodzica (:hover).
const props = defineProps<{ g: Gimbal, i: number, up?: boolean }>()
const emit = defineEmits<{ edit: [] }>()
const s = computed(() => shotsOf(props.g)[props.i])
const deg = (n: number) => n.toFixed(1).replace('.', ',') + '°'
const live = computed(() => props.g.state === 'on' && !props.g.asleep)
const shooting = ref(false)
async function snap() { shooting.value = true; await refreshThumb(props.g, props.i); shooting.value = false }
</script>

<template>
  <div v-if="s" class="peek" :class="{ up }" role="tooltip" @click.stop @contextmenu.stop>
    <div class="peek-in">
      <img v-if="s.thumb" :src="s.thumb" alt="" class="peek-img">
      <div v-else class="peek-img none">Brak podglądu — „Nowy podgląd” zrobi klatkę z obecnego obrazu ATEM</div>
      <b class="peek-name">{{ s.name }}</b>
      <span class="peek-meta">Pan {{ deg(s.yaw) }} · Tilt {{ deg(s.pitch) }}<template v-if="s.zoom != null"> · Focus {{ s.zoom }}</template><template v-if="s.zoom2 != null"> · Zoom {{ s.zoom2 }}</template> · przejście {{ String(shotTime(g, s)).replace('.', ',') }} s{{ s.time == null ? ' (domyślne)' : '' }}</span>
      <span class="peek-btns">
        <button class="small primary" :disabled="!live" @click="goShot(g, i)"><Icon name="camera" />Jedź</button>
        <button class="small" @click="emit('edit')"><Icon name="pencil" />Edytuj</button>
        <button class="small" :disabled="shooting" title="Klatka z obecnego obrazu ATEM (gdy kamera jest w tym ujęciu i na wizji)" @click="snap"><Icon name="refresh" />Nowy podgląd</button>
        <button v-if="atemInput(g)" class="small" title="Autofocus kamery przez ATEM" @click="autofocus(g)"><Icon name="target" />AF</button>
      </span>
    </div>
  </div>
</template>

<style scoped>
.peek { position: absolute; left: 50%; top: 100%; transform: translateX(-50%); padding-top: 8px; z-index: 30; display: none; cursor: default; }
.peek.up { top: auto; bottom: 100%; padding: 0 0 8px; }
.peek-in { width: 260px; display: flex; flex-direction: column; gap: 6px; padding: 10px; border: 1px solid var(--line); border-radius: 12px; background: var(--panel); box-shadow: 0 10px 30px rgba(0,0,0,.5); text-align: left; }
.peek-img { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 8px; background: #000; display: block; }
.peek-img.none { display: grid; place-items: center; padding: 10px; font-size: 11px; color: var(--muted); text-align: center; background: var(--panel2); }
.peek-name { font-size: 13px; color: var(--text); }
.peek-meta { font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums; }
.peek-btns { display: flex; flex-wrap: wrap; gap: 6px; }
.peek-btns button { display: inline-flex; align-items: center; gap: 5px; }
.peek :deep(.icon) { width: 14px; height: 14px; }
</style>
