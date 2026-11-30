<script setup lang="ts">
// Sformatowany opis (znaczniki z RichEditor — utils/richText.ts; HTML od użytkownika zawsze uciekany).
import { computed } from 'vue'
import { renderRich } from '@/utils/richText'
const props = defineProps<{ text?: string | null }>()
const html = computed(() => renderRich(props.text))
</script>

<template>
  <div class="rich" v-html="html"></div>
</template>
