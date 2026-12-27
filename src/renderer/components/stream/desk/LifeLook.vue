<script setup lang="ts">
import InfoTip from '@/components/common/InfoTip.vue'
import LayoutPick from './LayoutPick.vue'
import LookBg from './LookBg.vue'
import AnnSource from './AnnSource.vue'
import TextColor from './TextColor.vue'

// Scena „Życie kościoła” w presecie: tło ramki, napisy, co pokazać obok kamery i kod QR.
defineProps<{ look: any }>()
const QRS = [['youtube', 'YouTube'], ['spotify', 'Spotify'], ['link', 'Własny link'], ['none', 'Bez kodu']] as const
</script>

<template>
  <div class="desk-cd" role="group" aria-label="Ramka">
    <h4 class="prep-h">Układ</h4>
    <LayoutPick kind="life" :look="look" field="layout" fallback="side" :options="[['side', 'Boczny', 'Kamera na całą wysokość, ogłoszenia jadą z prawej i nachodzą na obraz'], ['float', 'Pływający', 'Kamera w oknie na tle, ogłoszenie nachodzi na nią z prawej, baner w rogu']]" />
    <h4 class="prep-h">Tło i kolory</h4>
    <LookBg :look="look" />
    <TextColor :look="look" />
    <h4 class="prep-h">Treść <InfoTip>Puste pole nic nie pokazuje. Ogłoszenia wybierasz w zakładce „Ogłoszenia”. Zamiast nich możesz dać zdjęcie, film albo prezentację z Biblioteki.</InfoTip></h4>
    <div class="desk-opt-group desk-cd-text">
      <label class="fld"><span>Napis</span><input v-model="look.title" maxlength="50"></label>
      <label class="fld"><span>Nazwa</span><input v-model="look.brand" maxlength="40"></label>
    </div>
    <!-- etykiety w jednej kolumnie, pola równo obok -->
    <div class="lf-grid">
      <span class="lf-lab">Pokaż</span>
      <div class="lf-row">
        <label class="check" title="Plakietka z napisem, logo i kodem QR"><input class="sw" :checked="look.banner !== false" type="checkbox" @change="look.banner = ($event.target as HTMLInputElement).checked"> Baner</label>
        <label class="check"><input class="sw" v-model="look.ann" type="checkbox"> Ogłoszenia</label>
        <label v-if="look.layout !== 'float'" class="check" title="Tylko wydarzenia zaznaczone „Pokaż na nabożeństwie” i dostępne dla wszystkich"><input class="sw" v-model="look.events" type="checkbox"> Najbliższe wydarzenia <InfoTip>Tylko te z zaznaczonym „Pokaż na nabożeństwie”, dostępne dla wszystkich.</InfoTip></label>
      </div>
      <template v-if="look.ann !== false">
        <div class="lf-row lf-all"><AnnSource scene="all" :look="look" /></div>
      </template>
      <div class="lf-row lf-all">
        <label class="fld"><span>Kod QR</span><select v-model="look.qr">
          <option v-for="[id, name] in QRS" :key="id" :value="id">{{ name }}</option>
        </select></label>
        <label v-if="look.qr === 'link'" class="fld"><span>Link do kodu QR</span><input v-model="look.link" type="url" placeholder="https://…"></label>
      </div>
    </div>
  </div>
</template>

<style scoped>
.lf-grid { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 10px 16px; align-items: center; margin: 8px 0; }
.lf-lab { font-size: 13px; color: var(--muted); }
.lf-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; min-width: 0; }
.lf-all { grid-column: 1 / -1; }
.lf-all > :deep(.fld) { flex: 0 1 320px; }
</style>
