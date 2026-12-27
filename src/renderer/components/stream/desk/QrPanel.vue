<script setup lang="ts">
import { computed, watch } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { settings } from '@/stores'
import { qrReady } from '@/services/studio'
import { presetsOf, qrEdited } from '@/services/studio/presets'
import PresetPicker from './PresetPicker.vue'

// Kod QR w Studio: link i napis wpisane od ręki (zapisują się w wybranym presecie), niżej wybór wyglądu i „Na wizję”.
const preset = computed(() => presetsOf('qr').find(p => p.id === settings.presetOn?.qr) || presetsOf('qr')[0])
watch(() => JSON.stringify(preset.value?.data), () => { if (preset.value) qrEdited(preset.value) })
</script>

<template>
  <section class="qrp" aria-label="Kod QR na wizji">
    <div v-if="preset" class="qrp-row">
      <label class="fld"><span>Link</span><input v-model="preset.data.link" type="url" maxlength="500" placeholder="https://…"></label>
      <label class="fld"><span>Napis</span><input v-model="preset.data.title" maxlength="60" placeholder="np. Zapisy na obóz"></label>
    </div>
    <p v-if="!qrReady()" class="qrp-hint"><Icon name="info" />Wpisz link — wtedy kod będzie można wysłać na wizję.</p>
    <PresetPicker kind="qr" />
  </section>
</template>

<style scoped>
.qrp { display: grid; gap: 8px; margin-top: 8px; }
.qrp-row { display: grid; grid-template-columns: 3fr 2fr; gap: 10px; }
.qrp-row label { display: grid; gap: 4px; min-width: 0; font-size: 12px; color: var(--muted); }
.qrp-row input { width: 100%; min-width: 0; border-color: color-mix(in srgb, var(--text) 18%, transparent) !important; }
.qrp-hint { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 13px; color: var(--muted); }
.qrp-hint :deep(svg) { width: 15px; height: 15px; }
</style>
