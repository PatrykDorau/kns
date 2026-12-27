<script setup lang="ts">
import InfoTip from '@/components/common/InfoTip.vue'
import { computed, onBeforeUnmount, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { settings } from '@/stores'
import { rec, recTarget, showRecFile, startRec, stopRec, watchDrives } from '@/services/studio/record'

// Nagrywanie samej kamery z dźwiękiem z miksera (bez nakładek) na pendrive — sekcja w prawej kolumnie, zwijana.
const stop = watchDrives()
onBeforeUnmount(stop)
const now = ref(Date.now())
const clock = window.setInterval(() => { now.value = Date.now() }, 1000)
onBeforeUnmount(() => clearInterval(clock))
const gb = (b: number) => (b / 1e9).toLocaleString('pl', { maximumFractionDigits: 1 })
const target = computed(() => recTarget())
// ~2,7 GB na godzinę nagrania
const hours = (free: number) => { const h = free / 2.75e9; return h >= 1 ? '~' + Math.floor(h) + ' h ' + Math.round((h % 1) * 60) + ' min' : '~' + Math.max(0, Math.round(h * 60)) + ' min' }
const time = computed(() => { const s = Math.max(0, Math.floor((now.value - rec.startedAt) / 1000)), p = (n: number) => String(n).padStart(2, '0'); return Math.floor(s / 3600) + ':' + p(Math.floor(s / 60) % 60) + ':' + p(s % 60) })
const driveName = (d: { root: string, label: string }) => d.root.replace(/\\$/, '') + (d.label ? ' (' + d.label + ')' : '')
</script>

<template>
  <section class="desk-ctrl desk-rec" :class="{ folded: settings.recFolded && !rec.on, on: rec.on }">
    <div class="desk-head">
      <button class="desk-fold" :aria-expanded="!settings.recFolded" :title="settings.recFolded ? 'Rozwiń' : 'Zwiń'" @click="settings.recFolded = !settings.recFolded"><Icon :name="settings.recFolded ? 'right' : 'down'" /></button>
      <h2 class="desk-fold-title" @click="settings.recFolded = !settings.recFolded">Nagrywanie</h2> <InfoTip>Nagrywa samą kamerę i dźwięk z miksera, bez napisów, plansz i muzyki. Plik zapisuje się od razu na pendrivie.</InfoTip>
      <b v-if="rec.on" class="rec-live" role="status"><i></i>NAGRYWA {{ time }}</b>
      <span v-else class="desk-dot" :class="target ? 'ok' : 'off'" :title="target ? 'Pendrive podłączony' : 'Brak pendrive’a'"></span>
      <span class="spacer"></span>
    </div>
    <template v-if="!settings.recFolded || rec.on">

      <!-- pendrive: podłączony (z wolnym miejscem) albo prośba o podłączenie -->
      <div v-if="!rec.on" class="rec-drive" :class="{ none: !target }">
        <Icon :name="target ? 'check' : 'info'" />
        <div v-if="target">
          <b>Pendrive {{ driveName(target) }}</b>
          <small>wolne {{ gb(target.free) }} GB — zmieści {{ hours(target.free) }} nagrania{{ /fat/i.test(target.fs) ? ' · pliki po ~3,8 GB (FAT32)' : '' }}</small>
        </div>
        <div v-else>
          <b>Podłącz pendrive</b>
          <small>Bez niego nagranie zapisze się na komputerze, w folderze Wideo.</small>
        </div>
      </div>
      <label v-if="!rec.on && rec.drives.length > 1" class="fld rec-pick"><span>Zapisuj na</span><select v-model="settings.recDrive" aria-label="Pendrive do nagrań">
          <option v-for="d in rec.drives" :key="d.root" :value="d.root">{{ driveName(d) }} · wolne {{ gb(d.free) }} GB</option>
        </select>
      </label>

      <div class="rec-row">
        <button v-if="!rec.on" class="primary rec-btn" :disabled="rec.busy" @click="startRec"><i class="rec-o"></i>{{ rec.busy ? 'Uruchamiam…' : target ? 'Nagrywaj na pendrive' : 'Nagrywaj na komputer' }}</button>
        <button v-else class="rec-btn stop" :disabled="rec.busy" @click="stopRec"><i class="rec-sq"></i>Zakończ nagrywanie</button>
        <label class="check" title="Nagrywanie rusza po „Rozpocznij transmisję” i kończy się razem z nią"><input class="sw" v-model="settings.recAuto" type="checkbox"> Razem z transmisją</label>
      </div>
      <p v-if="rec.on" class="rec-state"><span>{{ rec.onPc ? 'Na komputer' : 'Na pendrive' }} · {{ gb(rec.bytes) }} GB{{ rec.part > 1 ? ' · część ' + rec.part : '' }}</span></p>
      <p v-if="!rec.on && rec.files.length" class="rec-state">Zapisano: {{ rec.files.length > 1 ? rec.files.length + ' części' : rec.file.split('\\').pop() }} <button class="linkbtn" @click="showRecFile">Pokaż plik</button>
        <br v-if="!rec.onPc"><small v-if="!rec.onPc" class="muted">Przed wyjęciem pendrive’a: ikona „Bezpieczne usuwanie sprzętu” na pasku Windows.</small></p>
      <p v-if="rec.warn" class="note rec-warn">{{ rec.warn }}</p>
      <p v-if="rec.error" class="note bad">{{ rec.error }}</p>
    </template>
  </section>
</template>
