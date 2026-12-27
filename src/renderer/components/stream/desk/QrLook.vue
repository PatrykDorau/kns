<script setup lang="ts">
import { computed } from 'vue'
import { qrText } from '@/services/studio/cards'
import LayoutPick from './LayoutPick.vue'
import TextColor from './TextColor.vue'

// Nakładka „Kod QR” w presecie: link, napis, wygląd, róg i wielkość.
const props = defineProps<{ look: any }>()
const full = computed(() => props.look.style === 'full')
const PLACES = [['tl', 'Lewy górny'], ['tr', 'Prawy górny'], ['bl', 'Lewy dolny'], ['br', 'Prawy dolny']] as const
const SIZES = [['s', 'Mały'], ['m', 'Średni'], ['l', 'Duży']] as const
</script>

<template>
  <div class="desk-cd desk-banner" role="group" aria-label="Kod QR">
    <h4 class="prep-h">Treść</h4>
    <div class="desk-opt-group desk-cd-text">
      <label class="fld"><span>Link</span><input v-model="look.link" type="url" maxlength="500" placeholder="https://…"></label>
      <label class="fld"><span>Napis</span><input v-model="look.title" maxlength="60"></label>
      <label class="fld"><span>Podpis</span><input v-model="look.sub" maxlength="80"></label>
    </div>
    <p v-if="look.link" class="desk-help">Po zeskanowaniu otworzy się: {{ qrText(look.link) }}</p>
    <h4 class="prep-h">Wygląd</h4>
    <LayoutPick kind="qr" :look="look" field="style" label="Styl" fallback="card" :options="[['card', 'Karta', 'Biała karta z kodem, napis pod nim'], ['plate', 'Plakietka', 'Ciemna plakietka, napis obok kodu'], ['full', 'Duży kod', 'Na środku, obraz przygaszony']]" />
    <template v-if="!full">
      <div class="desk-opt-group">
        <small class="muted">Miejsce</small>
        <button v-for="[id, name] in PLACES" :key="id" class="small" :class="{ on: look.place === id }" :aria-pressed="look.place === id" @click="look.place = id">{{ name }}</button>
      </div>
      <div class="desk-opt-group">
        <small class="muted">Wielkość</small>
        <button v-for="[id, name] in SIZES" :key="id" class="small" :class="{ on: look.size === id }" :aria-pressed="look.size === id" @click="look.size = id">{{ name }}</button>
      </div>
    </template>
    <TextColor :look="look" />
    <p class="desk-help">Im krótszy link, tym większe kratki i łatwiejsze skanowanie z ekranu. Krótki link i kod z terminem ważności zrobisz w aplikacji KNS: Więcej → Kody QR.</p>
  </div>
</template>
