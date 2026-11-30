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
    <div class="desk-opt-group">
      <label class="check" title="Plakietka z napisem, logo i kodem QR"><input :checked="look.banner !== false" type="checkbox" @change="look.banner = ($event.target as HTMLInputElement).checked"> Baner</label>
      <label class="check"><input v-model="look.ann" type="checkbox"> Ogłoszenia</label>
      <AnnSource v-if="look.ann !== false" scene="life" />
      <label v-if="look.layout !== 'float'" class="check" title="Tylko wydarzenia zaznaczone „Pokaż na nabożeństwie” i dostępne dla wszystkich"><input v-model="look.events" type="checkbox"> Najbliższe wydarzenia</label>
      <small class="muted">Kod QR</small>
      <select v-model="look.qr" aria-label="Kod QR">
        <option v-for="[id, name] in QRS" :key="id" :value="id">{{ name }}</option>
      </select>
      <input v-if="look.qr === 'link'" v-model="look.link" type="url" aria-label="Link do kodu QR" style="min-width: 260px">
    </div>
    <p class="desk-help">Puste pole nic nie pokazuje. Ogłoszenia wybierasz w zakładce „Ogłoszenia” — albo zamiast nich zdjęcie, film czy prezentację z Biblioteki. Wydarzenia: tylko zaznaczone „Pokaż na nabożeństwie” i dostępne dla wszystkich.</p>
  </div>
</template>
