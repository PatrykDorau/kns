<script setup lang="ts">
// Wybór układu / stylu z małymi podglądami (jak układy Odliczania): każdy przycisk to miniatura presetu z tą opcją.
// Miniatury to zwykłe obrazki rysowane raz (i po zmianie ustawień, z opóźnieniem) — nic się nie animuje, laptop nie pracuje.
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { H, W } from '@/services/studio/state'
import { drawPreset } from '@/services/studio/scenes'

const props = defineProps<{ kind: string, look: any, field: string, options: readonly (readonly [string, string, string?])[], label?: string, fallback?: string, root?: any, nest?: string }>()
const thumbs = ref<Record<string, string>>({})
function thumb(id: string) {
  const c = document.createElement('canvas'); c.width = 320; c.height = 180
  const ctx = c.getContext('2d')!
  ctx.setTransform(320 / W, 0, 0, 180 / H, 0, 0)
  // root + nest: opcja leży głębiej w presecie (np. baner: preset.banner.style)
  const own = { ...JSON.parse(JSON.stringify(props.look)), [props.field]: id }
  const data = props.root && props.nest ? { ...JSON.parse(JSON.stringify(props.root)), [props.nest]: own } : own
  try { drawPreset(ctx, props.kind, data, 6000) } catch { return '' }
  return c.toDataURL('image/jpeg', 0.8)
}
let timer = 0
const redraw = () => { clearTimeout(timer); timer = window.setTimeout(() => { thumbs.value = Object.fromEntries(props.options.map(([id]) => [id, thumb(id)])) }, 300) }
// zmiana czegokolwiek poza samym wyborem (kolory, tło, napisy) — miniatury od nowa; grafiki wczytują się chwilę — jeszcze raz po 1,5 s
watch(() => JSON.stringify({ ...props.look, [props.field]: '' }), redraw)
onMounted(() => { redraw(); timer = window.setTimeout(redraw, 1500) })
onBeforeUnmount(() => clearTimeout(timer))
const cur = () => props.look[props.field] || props.fallback || props.options[0][0]
</script>

<template>
  <div class="desk-layouts" role="group" :aria-label="label || 'Układ'">
    <button v-for="[id, name, tip] in options" :key="id" class="desk-layout" :class="{ on: cur() === id }" :aria-pressed="cur() === id" :title="tip || name" @click="look[field] = id">
      <img v-if="thumbs[id]" :src="thumbs[id]" alt=""><span v-else class="desk-layout-ph"></span>{{ name }}
    </button>
  </div>
</template>
