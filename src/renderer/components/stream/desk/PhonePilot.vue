<script setup lang="ts">
import { computed, ref } from 'vue'
import qrcode from 'qrcode-generator'
import Icon from '@/components/common/Icon.vue'
import { settings } from '@/stores'
import { newRemoteKey, remote, remoteVideo } from '@/services/gimbal/remote'
import { gimbals } from '@/services/gimbal'
import { tileOf } from '@/services/studio/multiview'
import MultiviewSetup from './MultiviewSetup.vue'

// Pilot kamer na telefonie: kod QR, adres i wyłącznik. W oknie „Telefon” przy gimbalu i w kolumnie „Gimbale DJI”.
const qr = computed(() => { if (!remote.url) return ''; const q = qrcode(0, 'M'); q.addData(remote.url); q.make(); return q.createSvgTag({ cellSize: 5, margin: 2, scalable: true }) })
const mvOpen = ref(false)
const mvState = computed(() => !settings.multiviewDevice ? 'Potrzebna przejściówka HDMI–USB' : gimbals.some(g => !tileOf(g.name)) ? 'Wskaż okienka kamer' : 'Włączone')
const copied = ref(false), askNew = ref(false)
function copy() { navigator.clipboard.writeText(remote.url).then(() => { copied.value = true; setTimeout(() => { copied.value = false }, 2000) }).catch(() => {}) }
const status = computed(() => !remote.phones ? 'Czekam na telefon' : (remote.phones === 1 ? 'Telefon połączony' : 'Połączone telefony: ' + remote.phones) + (remoteVideo.viewers ? ', ogląda podgląd' : ''))
</script>

<template>
  <div class="pp">
    <label class="pp-on"><b>Sterowanie z telefonu</b><input v-model="settings.gimbalRemote" class="sw" type="checkbox" role="switch" aria-label="Sterowanie z telefonu"></label>
    <template v-if="settings.gimbalRemote && remote.url">
      <div class="pp-main">
        <div class="pp-qr" role="img" aria-label="Kod QR pilota kamer" v-html="qr"></div>
        <div class="pp-txt">
          <p>Zeskanuj aparatem telefonu. Zobaczysz, co jest na wizji, i poruszysz kamerą: ujęcia, joystick, ostrość i zoom.</p>
          <p class="muted">Najszybciej działa w tym samym Wi-Fi co ten komputer.</p>
          <span class="pp-st" :class="{ ok: remote.phones }" role="status">{{ status }}</span>
        </div>
      </div>
      <div class="pp-url"><input :value="remote.url" readonly aria-label="Adres pilota kamer" @focus="($event.target as HTMLInputElement).select()"><button class="small" @click="copy"><Icon name="copy" />{{ copied ? 'Skopiowano' : 'Kopiuj' }}</button></div>
      <div class="pp-mv"><span><b>Moja kamera cały czas na telefonie</b><small class="muted">{{ mvState }}</small></span><button class="small" @click="mvOpen = true"><Icon name="camera" />Multiview z ATEM</button></div>
      <button v-if="!askNew" class="small pp-new" title="Kto ma stary kod, straci dostęp" @click="askNew = true"><Icon name="refresh" />Nowy kod</button>
      <span v-else class="pp-ask"><span class="muted">Stary kod przestanie działać na wszystkich telefonach.</span><button class="small" @click="newRemoteKey(); askNew = false">Zmień kod</button><button class="small" @click="askNew = false">Anuluj</button></span>
    </template>
    <MultiviewSetup v-if="mvOpen" @close="mvOpen = false" />
  </div>
</template>

<style scoped>
.pp { display: flex; flex-direction: column; gap: 12px; }
.pp-on { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.pp-main { display: flex; flex-wrap: wrap; gap: 16px; align-items: center; }
.pp-qr { flex: none; width: 190px; padding: 8px; border-radius: 10px; background: #fff; }
.pp-qr :deep(svg) { display: block; width: 100%; height: auto; }
.pp-txt { flex: 1 1 180px; display: grid; gap: 10px; justify-items: start; font-size: 14px; line-height: 1.45; }
.pp-txt p { margin: 0; }
.pp-st { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; color: var(--muted); }
.pp-st::before { content: ''; width: 9px; height: 9px; border-radius: 50%; background: var(--muted); opacity: .5; }
.pp-st.ok { color: var(--text); } .pp-st.ok::before { background: #2fbf71; opacity: 1; }
.pp-url { display: flex; gap: 6px; } .pp-url input { flex: 1; min-width: 0; font-size: 12px; }
.pp-mv { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; padding: 10px 12px; border-radius: 10px; background: var(--panel2); font-size: 14px; }
.pp-mv span { display: grid; gap: 2px; } .pp-mv small { font-size: 13px; }
.pp-new { align-self: flex-start; }
.pp-ask { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 13px; }
</style>
