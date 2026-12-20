<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { sceneThumb } from '@/services/studio'

// Miniatura sceny w pasku scen — płótno rysowane przez pętlę studia (loop.ts: sceneThumb).
const props = defineProps<{ id: string }>()
const host = ref<HTMLElement | null>(null)
watch(host, el => { if (el) el.appendChild(sceneThumb(props.id)) }, { flush: 'post' })
onBeforeUnmount(() => { const cv = host.value?.firstChild; if (cv) host.value!.removeChild(cv) })
</script>

<template>
  <span ref="host" class="sc-thumb" aria-hidden="true"></span>
</template>
