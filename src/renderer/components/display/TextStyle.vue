<script setup lang="ts">
import InfoTip from '@/components/common/InfoTip.vue'
import Icon from '@/components/common/Icon.vue'
import Thumb from '@/components/common/Thumb.vue'
import ColorAlpha from '@/components/common/ColorAlpha.vue'
import { pickBackground, setBackground } from '@/stores'

// Wygląd tekstu — wspólny dla pojedynczych tekstów i dla wszystkich pieśni.
defineProps({ model: Object })
</script>

<template>
  <label class="rng"><span>Rozmiar tekstu <InfoTip>To największy rozmiar. Dłuższy tekst sam się zmniejszy, żeby zmieścić się na ekranie.</InfoTip></span><b>{{ model.fs }}</b></label>
  <input v-model.number="model.fs" type="range" min="3" max="40" step="0.5" aria-label="Rozmiar tekstu">

  <label>Kolor tekstu</label>
  <input v-model="model.color" type="color" aria-label="Kolor tekstu">
  <ColorAlpha :model="model" label="Kolor tła" :disabled="!!model.bgImage" />

  <label>Zdjęcie w tle</label>
  <div v-if="model.bgImage" class="bgpick">
    <Thumb :item="{ type: 'image', path: model.bgImage }" />
    <button @click="pickBackground(model)">Zmień</button>
    <button class="iconbtn danger" title="Usuń zdjęcie tła" aria-label="Usuń zdjęcie tła" @click="setBackground(model, null)"><Icon name="x" /></button>
  </div>
  <button v-else class="wide" @click="pickBackground(model)"><Icon name="image" />Wybierz zdjęcie tła</button>
  <template v-if="model.bgImage">
    <label class="rng"><span>Przyciemnienie zdjęcia</span><b>{{ Math.round((model.dim ?? 0.45) * 100) }}%</b></label>
    <input :value="model.dim ?? 0.45" type="range" min="0" max="0.9" step="0.05" aria-label="Przyciemnienie zdjęcia"
           @input="model.dim = +($event.target as HTMLInputElement).value">
  </template>

  <div class="row2">
    <div>
      <label class="fld"><span>W poziomie</span><select v-model="model.align">
        <option value="left">Do lewej</option>
        <option value="center">Do środka</option>
        <option value="right">Do prawej</option>
      </select></label>
    </div>
    <div>
      <label class="fld"><span>W pionie</span><select :value="model.valign || 'center'" @change="model.valign = ($event.target as HTMLInputElement).value">
        <option value="top">Od góry</option>
        <option value="center">Na środku</option>
        <option value="bottom">Na dole</option>
      </select></label>
    </div>
  </div>
  <label class="check"><input class="sw" v-model="model.shadow" type="checkbox"> Cień pod literami</label>
  <template v-if="model.shadow">
    <label class="rng"><span>Wyrazistość cienia</span><b>{{ Math.round((model.shadowLevel ?? 0.6) * 100) }}%</b></label>
    <input :value="model.shadowLevel ?? 0.6" type="range" min="0.05" max="1" step="0.05" aria-label="Wyrazistość cienia"
           @input="model.shadowLevel = +($event.target as HTMLInputElement).value">
  </template>
</template>
