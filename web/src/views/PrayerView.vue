<script setup lang="ts">
// Post i modlitwa — jedna strona: trwający czas postu i modlitwy (dni, zapisy, dyżury), a pod nim wspólna lista intencji.
import { ref } from 'vue'
import Prayers from '@/components/Prayers.vue'
import ThemeView from '@/views/ThemeView.vue'

const editing = ref(false) // otwarty formularz organizatora — bez listy pod spodem
</script>

<template>
  <div class="pv">
    <ThemeView @editing="editing = $event" />
    <div v-show="!editing"><Prayers /></div>
  </div>
</template>
