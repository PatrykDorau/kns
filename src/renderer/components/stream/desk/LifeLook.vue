<script setup lang="ts">
import LookBg from './LookBg.vue'
import AnnSource from './AnnSource.vue'
import TextColor from './TextColor.vue'

// Scena „Życie kościoła” w presecie: tło ramki, napisy, co pokazać obok kamery i kod QR.
defineProps<{ look: any }>()
const QRS = [['bank', 'Wsparcie (przelew / BLIK)'], ['youtube', 'YouTube'], ['spotify', 'Spotify'], ['link', 'Własny link'], ['none', 'Bez kodu']] as const
</script>

<template>
  <div class="desk-cd" role="group" aria-label="Ramka">
    <h4 class="prep-h">Układ</h4>
    <div class="desk-opt-group">
      <small class="muted">Układ</small>
      <button :class="{ on: !['frame', 'float', 'column'].includes(look.layout) }" title="Kamera na całą wysokość, ogłoszenia jadą z prawej i nachodzą na obraz" @click="look.layout = 'side'">Boczny</button>
      <button :class="{ on: look.layout === 'float' }" title="Kamera w oknie na tle, ogłoszenie nachodzi na nią z prawej, baner w rogu" @click="look.layout = 'float'">Pływający</button>
      <button :class="{ on: look.layout === 'frame' }" title="Kamera w oknie, ogłoszenia obok, u dołu pas z wydarzeniami" @click="look.layout = 'frame'">Ramka</button>
      <button :class="{ on: look.layout === 'column' }" title="Kamera w zaokrąglonym oknie, obok kolumna z wydarzeniami i kodem QR" @click="look.layout = 'column'">Kolumna</button>
    </div>
    <h4 class="prep-h">Tło i kolory</h4>
    <LookBg :look="look" />
    <TextColor :look="look" />
    <h4 class="prep-h">Treść</h4>
    <div class="desk-opt-group desk-cd-text">
      <label>Napis <input v-model="look.title" maxlength="50"></label>
      <label>Nazwa <input v-model="look.brand" maxlength="40"></label>
    </div>
    <!-- etykiety w jednej kolumnie, pola równo obok -->
    <div class="lf-grid">
      <span class="lf-lab">Pokaż</span>
      <div class="lf-row">
        <label class="check" title="Plakietka z napisem, logo i kodem QR"><input :checked="look.banner !== false" type="checkbox" @change="look.banner = ($event.target as HTMLInputElement).checked"> Baner</label>
        <label class="check"><input v-model="look.ann" type="checkbox"> Ogłoszenia</label>
        <label v-if="look.layout !== 'float'" class="check" title="Tylko wydarzenia zaznaczone „Pokaż na nabożeństwie” i dostępne dla wszystkich"><input v-model="look.events" type="checkbox"> Najbliższe wydarzenia</label>
      </div>
      <template v-if="look.ann !== false">
        <span class="lf-lab">Zamiast ogłoszeń</span>
        <div class="lf-row"><AnnSource scene="all" :look="look" /></div>
      </template>
      <span class="lf-lab">Kod QR</span>
      <div class="lf-row">
        <select v-model="look.qr" aria-label="Kod QR">
          <option v-for="[id, name] in QRS" :key="id" :value="id">{{ name }}</option>
        </select>
        <input v-if="look.qr === 'link'" v-model="look.link" type="url" aria-label="Link do kodu QR" placeholder="https://…">
      </div>
    </div>
    <p class="desk-help">Puste pole nic nie pokazuje. Ogłoszenia wybierasz w zakładce „Ogłoszenia” — albo zamiast nich zdjęcie, film czy prezentację z Biblioteki. Wydarzenia: tylko zaznaczone „Pokaż na nabożeństwie” i dostępne dla wszystkich.</p>
  </div>
</template>

<style scoped>
.lf-grid { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 10px 16px; align-items: center; margin: 8px 0; }
.lf-lab { font-size: 13px; color: var(--muted); }
.lf-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; min-width: 0; }
.lf-row select, .lf-row input[type=url], .lf-row :deep(.desk-ann-src select) { width: 320px; max-width: 100%; flex: 0 1 320px; }
.lf-row :deep(.desk-ann-src > span) { display: none; }
.lf-row :deep(.desk-ann-src) { flex: 0 1 320px; }
</style>
