<script setup lang="ts">
import TextColor from './TextColor.vue'
// Nakładka „Modlitwa” w presecie: napis, podpis i kod QR do próśb modlitewnych.
defineProps<{ look: { ink?: string, style?: string, head: string, text: string, sub: string, link: string, label: string } }>()
</script>

<template>
  <div class="desk-cd desk-banner" role="group" aria-label="Modlitwa">
    <h4 class="prep-h">Wygląd</h4>
    <div class="desk-opt-group">
      <small class="muted">Styl</small>
      <button :class="{ on: look.style !== 'edit' && look.style !== 'glow' }" @click="look.style = 'rock'">Ciemny</button>
      <button :class="{ on: look.style === 'edit' }" @click="look.style = 'edit'">Jasny</button>
      <button :class="{ on: look.style === 'glow' }" title="Obraz przygaszony z ciepłą poświatą, napis na środku" @click="look.style = 'glow'">Światło</button>
    </div>
    <TextColor :look="look" />
    <div class="desk-opt-group desk-cd-text">
      <label>Nagłówek <input v-model="look.head" maxlength="40"></label>
      <label>Napis modlitwy <input v-model="look.text" maxlength="80"></label>
      <label>Podpis <input v-model="look.sub" maxlength="100"></label>
      <label title="Link do strony, gdzie można zostawić prośbę o modlitwę — na nakładce pokaże się kod QR">Kod QR (link) <input v-model="look.link" type="url"></label>
      <label v-if="look.link">Podpis kodu <input v-model="look.label" maxlength="30"></label>
    </div>
  </div>
</template>
