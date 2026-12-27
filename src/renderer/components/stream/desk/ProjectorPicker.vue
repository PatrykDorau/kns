<script setup lang="ts">
import Icon from '@/components/common/Icon.vue'
import { settings } from '@/stores'
import { ago, useProjectorList } from '@/composables/stream/useProjectorList'

// Zakładka „Z rzutnika”: z którego laptopa z rzutnikiem bierzemy materiały (to samo co Ustawienia nadawania → Rzutnik).
const { otherProjectors, pickedProjector, pickProjector, refreshProjectors } = useProjectorList()
</script>

<template>
  <div v-if="settings.streamLyrics === 'remote'" class="desk-media-bar pp-row">
    <div class="fld"><label class="pp-lbl" for="pp-sel">Laptop z rzutnikiem</label><select id="pp-sel" :value="pickedProjector" @change="pickProjector(($event.target as HTMLSelectElement).value)">
      <option v-if="!pickedProjector" value="">{{ otherProjectors.length ? '— wybierz —' : '— nie widzę rzutnika —' }}</option>
      <option v-for="p in otherProjectors" :key="p.id" :value="p.id">{{ p.name }}{{ p.id === settings.deviceId ? ' (ten komputer)' : '' }} · {{ ago(p.updated) }}</option>
    </select></div>
    <button class="small" title="Odśwież listę" aria-label="Odśwież listę rzutników" @click="refreshProjectors"><Icon name="refresh" /></button>
  </div>
</template>

<style scoped>
.pp-row { align-items: center; }
.pp-lbl { font-size: 12.5px; color: var(--muted); white-space: nowrap; }
.pp-row select { flex: 1; min-width: 0; }
</style>
