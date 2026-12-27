<script setup lang="ts">
import Icon from '@/components/common/Icon.vue'
import { settings } from '@/stores'
import { useDesk } from '@/composables/stream/useStreamDesk'

// ATEM: przełączanie kamer z aplikacji — po USB (sam, gdy jest ATEM Software Control) albo po sieci; sekcja zwijana.
const { atem, address, atemError, connecting, cameras, others, connect, disconnect, run, pick } = useDesk()
</script>

<template>
  <section class="desk-ctrl desk-atem" :class="{ folded: settings.atemFolded }">
    <div class="desk-head">
      <button class="desk-fold" :aria-expanded="!settings.atemFolded" :title="settings.atemFolded ? 'Rozwiń' : 'Zwiń'" @click="settings.atemFolded = !settings.atemFolded"><Icon :name="settings.atemFolded ? 'right' : 'down'" /></button>
      <h2 class="desk-fold-title" @click="settings.atemFolded = !settings.atemFolded">ATEM</h2>
      <span class="desk-dot" :class="atem.connected ? 'ok' : connecting ? 'wait' : 'off'"></span>
      <span class="spacer"></span>
    </div>
    <template v-if="!settings.atemFolded">
    <small class="muted desk-atem-state">{{ atem.connected ? (atem.model || 'połączono') + ' · ' + (atem.via === 'usb' ? 'po USB' : atem.address) : connecting ? 'łączę z ' + atem.address + '… (sprawdź kabel sieciowy i adres)' : 'przełączanie kamer z aplikacji — niepołączony' }}</small>
    <div class="desk-atem-row">
      <template v-if="atem.connected || connecting">
        <label class="check" title="Kliknięcie kamery od razu wysyła ją na wizję (bez podglądu)"><input class="sw" v-model="settings.atemDirect" type="checkbox"> Od razu na wizję</label>
        <button v-if="atem.via !== 'usb'" class="small" @click="disconnect">Rozłącz</button>
      </template>
      <template v-else>
        <label class="fld"><span>Adres IP ATEM</span><input v-model="address" class="desk-ip" placeholder="np. 192.168.10.240" inputmode="decimal" @keydown.enter="connect"></label>
        <button class="small primary" @click="connect">Połącz</button>
      </template>
    </div>
    <p v-if="atemError" class="note bad">{{ atemError }}</p>
    <details v-if="!atem.connected && !connecting" class="desk-help">
      <summary>Jak podłączyć (opcjonalnie — przyciski na mikserze działają bez tego)</summary>
      <p><b>Po USB</b> (ten sam kabel co obraz): zainstaluj <b>ATEM Software Control</b> ze strony Blackmagic — aplikacja połączy się sama w ciągu minuty (program nie musi być włączony).<template v-if="atem.usb?.error"> Teraz: {{ atem.usb.error }}</template></p>
      <p><b>Po sieci:</b></p>
      <ol>
        <li>Kabel sieciowy: gniazdo <b>ETHERNET</b> w ATEM ↔ gniazdo sieciowe laptopa (albo przejściówka USB → Ethernet). USB-C zostaje na obraz.</li>
        <li><b>ATEM Setup</b> (mikser po USB): Configure → Network → adres stały <b>192.168.10.240</b>, maska 255.255.255.0 → Save.</li>
        <li>Windows: Ustawienia → Sieć i internet → Ethernet → Przypisanie IP → Ręcznie → IPv4: <b>192.168.10.10</b>, maska 255.255.255.0 (bez bramy — internet dalej przez Wi-Fi).</li>
        <li>Tutaj wpisz <b>192.168.10.240</b> → Połącz.</li>
      </ol>
    </details>
    <div v-if="atem.connected" class="desk-cams" role="group" aria-label="Kamery w mikserze">
      <button v-for="i in cameras" :key="i.id" class="desk-cam" :class="{ pgm: atem.program === i.id, pvw: atem.preview === i.id }"
              :aria-pressed="atem.program === i.id" :title="(atem.program === i.id ? 'Na wizji' : atem.preview === i.id ? 'W podglądzie' : settings.atemDirect ? 'Kliknij — na wizję' : 'Kliknij — do podglądu') + ' · ' + i.name" @click="pick(i)">
        <b>{{ i.short || i.id }}</b><span>{{ i.name }}</span>
        <em v-if="atem.program === i.id">NA WIZJI</em><em v-else-if="atem.preview === i.id">PODGLĄD</em>
      </button>
      <button v-for="i in others" :key="i.id" class="desk-cam black" :class="{ pgm: atem.program === i.id, pvw: atem.preview === i.id }" @click="pick(i)"><b>{{ i.short || 'BLK' }}</b><span>Czerń</span></button>
      <div class="desk-trans">
        <button class="desk-cut" title="Natychmiastowe przełączenie podglądu na wizję" @click="run('cut')">CUT</button>
        <button class="desk-auto" title="Płynne przejście podglądu na wizję" @click="run('auto')">AUTO</button>
      </div>
    </div>
    </template>
  </section>
</template>
