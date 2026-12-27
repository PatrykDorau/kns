<script setup lang="ts">
import LayoutPick from './LayoutPick.vue'
import TextColor from './TextColor.vue'
// Nakładka „Modlitwa” w presecie: napis, podpis i kod QR do próśb modlitewnych.
defineProps<{ look: { ink?: string, style?: string, head: string, text: string, sub: string, link: string, label: string } }>()
</script>

<template>
  <div class="desk-cd desk-banner" role="group" aria-label="Modlitwa">
    <h4 class="prep-h">Wygląd</h4>
    <LayoutPick kind="prayer" :look="look" field="style" label="Styl" fallback="rock" :options="[['rock', 'Ciemny', 'Ciemny pas u dołu'], ['edit', 'Jasny', 'Jasny pas u dołu'], ['glow', 'Światło', 'Obraz przygaszony z ciepłą poświatą, napis na środku']]" />
    <TextColor :look="look" />
    <div class="desk-opt-group desk-cd-text">
      <label class="fld"><span>Nagłówek</span><input v-model="look.head" maxlength="40"></label>
      <label class="fld"><span>Napis modlitwy</span><input v-model="look.text" maxlength="80"></label>
      <label class="fld"><span>Podpis</span><input v-model="look.sub" maxlength="100"></label>
      <label class="fld" title="Link do strony, gdzie można zostawić prośbę o modlitwę — na nakładce pokaże się kod QR"><span>Kod QR (link)</span><input v-model="look.link" type="url"></label>
      <label class="fld" v-if="look.link"><span>Podpis kodu</span><input v-model="look.label" maxlength="30"></label>
    </div>
  </div>
</template>
