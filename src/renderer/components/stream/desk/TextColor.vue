<script setup lang="ts">
// Kolor tekstu presetu: własny albo automatyczny (dobrany do tła). Obwódka: gdy napis gubi się na tle albo kamerze.
// Rozmiar napisów: 80–130% wszystkich napisów presetu (dłuższe same się zawiną albo zmniejszą, żeby się zmieściły).
defineProps<{ look: { ink?: string, outline?: string, textSize?: number } }>()
</script>

<template>
  <div class="desk-opt-group">
    <small class="muted">Tekst</small>
    <label class="desk-color" title="Kolor tekstu"><input :value="look.ink || '#ffffff'" type="color" aria-label="Kolor tekstu" @input="look.ink = ($event.target as HTMLInputElement).value"></label>
    <button v-for="c in ['#ffffff', '#f4ecdf', '#2b2b2b', '#1a2a9a', '#f6a836', '#f5e66c']" :key="c" class="desk-swatch" :class="{ on: look.ink === c }" :style="{ background: c }" :title="c" :aria-label="'Kolor tekstu ' + c" @click="look.ink = c"></button>
    <button class="small" :class="{ on: !look.ink }" title="Kolor dobrany do tła" @click="look.ink = ''">Auto</button>
  </div>
  <div class="desk-opt-group">
    <small class="muted">Rozmiar napisów</small>
    <input class="ts-range" type="range" min="80" max="130" step="5" :value="look.textSize || 100" aria-label="Rozmiar napisów" @input="look.textSize = +($event.target as HTMLInputElement).value">
    <span class="ts-val">{{ look.textSize || 100 }}%</span>
    <button class="small" :class="{ on: !look.textSize || look.textSize === 100 }" title="Rozmiar napisów jak w układzie" @click="look.textSize = 100">100%</button>
  </div>
  <div class="desk-opt-group">
    <small class="muted">Obwódka</small>
    <button class="small" :class="{ on: !look.outline }" title="Napisy bez obwódki" @click="look.outline = ''">Brak</button>
    <label class="desk-color" title="Kolor obwódki"><input :value="look.outline || '#000000'" type="color" aria-label="Kolor obwódki" @input="look.outline = ($event.target as HTMLInputElement).value"></label>
    <button v-for="c in ['#000000', '#ffffff', '#f4ecdf', '#1a2a9a', '#f6a836']" :key="c" class="desk-swatch" :class="{ on: look.outline === c }" :style="{ background: c }" :title="c" :aria-label="'Kolor obwódki ' + c" @click="look.outline = c"></button>
  </div>
</template>

<style scoped>
.ts-range { width: 160px; accent-color: var(--accent, #f6a836); }
.ts-val { min-width: 44px; font-variant-numeric: tabular-nums; }
</style>
