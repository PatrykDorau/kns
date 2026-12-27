<script setup lang="ts">
import Icon from '@/components/common/Icon.vue'
import InfoTip from '@/components/common/InfoTip.vue'
import { settings } from '@/stores'
import { addGimbal, check, motorName, motorsOf, gimbals, label, reconnect, removeGimbal, rename, scan } from '@/services/gimbal'
import PhonePilot from './PhonePilot.vue'

// Gimbale DJI (prawa kolumna Streamu): łączenie, nazwy, stan silnika zoomu, pilot kamer na telefonie (kod QR) i dziennik.
// Samo sterowanie (ujęcia, joystick, zoom) — w pasku „Kamery” pod scenami.
const fold = () => { settings.gimbalFolded = !settings.gimbalFolded }
const live = () => gimbals.filter(g => g.state === 'on').length
</script>

<template>
  <section class="desk-ctrl" :class="{ folded: settings.gimbalFolded }">
    <div class="desk-head">
      <button class="desk-fold" :aria-expanded="!settings.gimbalFolded" :title="settings.gimbalFolded ? 'Rozwiń' : 'Zwiń'" @click="fold"><Icon :name="settings.gimbalFolded ? 'right' : 'down'" /></button>
      <h2 class="desk-fold-title" @click="fold">Gimbale DJI</h2>
      <InfoTip>Sterowanie i ujęcia są w pasku „Kamery” pod scenami. Gimbal łączy się przez Bluetooth tylko z jednym urządzeniem naraz — zamknij aplikację Ronin na telefonie.</InfoTip>
      <span v-if="live()" class="desk-badge ok">{{ live() }} połącz.</span>
    </div>
    <template v-if="!settings.gimbalFolded">

      <article v-for="g in gimbals" :key="g.key" class="gb-card">
        <div class="gb-top">
          <input class="gb-name" :value="settings.gimbalNames?.[g.name] || ''" :placeholder="g.name" maxlength="24" :aria-label="'Nazwa gimbala ' + g.name" title="Własna nazwa, np. Kamera 1" @change="rename(g, ($event.target as HTMLInputElement).value)">
          <span class="desk-badge" :class="g.state === 'on' ? (g.asleep ? 'bad' : 'ok') : ''">{{ g.state === 'connecting' ? 'łączę…' : g.state === 'off' ? 'rozłączony' : g.asleep ? 'śpi' : 'gotowy' }}</span>
        </div>
        <small class="muted">{{ g.name }}<template v-if="g.state === 'on'"> · odpowiada w {{ g.ping }} ms · silniki: {{ motorsOf(g).length ? motorsOf(g).map(m => motorName(m) + (m.calibrated ? '' : ' (bez kalibracji)')).join(', ') : 'brak' }}<template v-if="g.battery"> · bateria {{ g.battery.pct }}%</template><template v-if="g.reconnects"> · połączenie wróciło samo {{ g.reconnects }}×</template></template></small>
        <p v-if="g.state === 'on' && g.asleep" class="note bad">Silniki śpią. Załóż i wyważ aparat, odblokuj osie i wybudź gimbal przyciskiem zasilania.</p>
        <p v-if="g.error" class="note bad">{{ g.error }}</p>
        <div class="gb-row">
          <button v-if="g.state === 'on'" class="small" @click="check(g)"><Icon name="refresh" />Sprawdź</button>
          <button v-else-if="g.state === 'off'" class="small" @click="reconnect(g)"><Icon name="refresh" />Połącz ponownie</button>
          <button class="small" @click="removeGimbal(g)"><Icon name="x" />Odłącz</button>
        </div>
        <details class="desk-adv">
          <summary>Dziennik</summary>
          <small v-if="g.pose" class="muted">Położenie: obrót {{ g.pose.yaw }}°, pochylenie {{ g.pose.pitch }}°, przechył {{ g.pose.roll }}°</small>
          <pre class="gb-log">{{ g.log.join('\n') }}</pre>
        </details>
      </article>
      <button class="small" :disabled="scan.busy" @click="addGimbal"><Icon :name="gimbals.length ? 'plus' : 'search'" />{{ scan.busy ? 'Szukam…' : gimbals.length ? 'Dodaj kolejny gimbal' : 'Połącz z gimbalem' }}</button>
      <p v-if="scan.error" class="note bad">{{ scan.error }}</p>

      <div class="gb-remote"><PhonePilot /></div>
    </template>
  </section>
</template>

<style scoped>
.gb-card { border: 1px solid var(--line); border-radius: 10px; padding: 10px 12px; margin-bottom: 10px; display: flex; flex-direction: column; gap: 6px; }
.gb-top { display: flex; align-items: center; gap: 8px; }
.gb-name { flex: 1; min-width: 0; font-weight: 700; }
.gb-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.gb-log { max-height: 180px; overflow: auto; font-size: 11px; white-space: pre-wrap; margin: 6px 0 0; }
.gb-remote { margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--line); display: flex; flex-direction: column; gap: 8px; }
</style>
