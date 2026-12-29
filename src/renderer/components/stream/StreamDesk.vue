<script setup lang="ts">
import { computed, onBeforeUnmount, ref, toRef, watch } from 'vue'
import { KEY_HELP, useDeskKeys } from '@/composables/stream/useDeskKeys'
import Icon from '@/components/common/Icon.vue'
import { settings } from '@/stores'
import { studio } from '@/services/studio'
import { provideDesk } from '@/composables/stream/useStreamDesk'
import type { Service } from '@/types'
import DeskHealth from './desk/DeskHealth.vue'
import SysUsage from './desk/SysUsage.vue'
import ReadyPop from './desk/ReadyPop.vue'
import DeskGoLive from './desk/DeskGoLive.vue'
import DeskMonitors from './desk/DeskMonitors.vue'
import DeskOverlays from './desk/DeskOverlays.vue'
import DeskScenes from './desk/DeskScenes.vue'
import RunBar from './desk/RunBar.vue'
import BarsMenu from './desk/BarsMenu.vue'
import DebugExport from './desk/DebugExport.vue'
import DeskTabs from './desk/DeskTabs.vue'
import DeskPrepare from './desk/DeskPrepare.vue'
import DeskStart from './desk/DeskStart.vue'
import DeskAirControls from './desk/DeskAirControls.vue'
import DeskAtem from './desk/DeskAtem.vue'
import DeskGimbal from './desk/DeskGimbal.vue'
import DeskCams from './desk/DeskCams.vue'
import DeskRecord from './desk/DeskRecord.vue'
import { rec } from '@/services/studio/record'
import { gimbals, label as gimbalLabel } from '@/services/gimbal'
import { startRemote } from '@/services/gimbal/remote'
import DeskYouTube from './desk/DeskYouTube.vue'
import DeskSettings from './desk/DeskSettings.vue'
import { alarmStep } from '@/services/alarm'
import DeskAlarm from './desk/DeskAlarm.vue'
import ResumeBar from './desk/ResumeBar.vue'
import AfterLive from './desk/AfterLive.vue'
import LiveChat from './desk/LiveChat.vue'
import ProjectorAutoLink from './desk/ProjectorAutoLink.vue'
import GimbalChip from './desk/GimbalChip.vue'

// Pulpit streamu: po lewej obraz (podgląd i wizja ze scenami, nakładkami i mediami — albo kamery w trybie prostym)
// i ATEM; po prawej YouTube i ustawienia nadawania. Stan i działania — composables/stream (useDesk w częściach).
const props = withDefaults(defineProps<{ service?: Service | null }>(), { service: null })
startRemote() // pilot kamer na telefonie działa także przy schowanej prawej kolumnie
const { live, liveOn, health, ended, engine, unrail, deskMode, chat } = provideDesk(toRef(props, 'service'))
const unread = () => (chat.unread > 99 ? '99+' : chat.unread)
// skróty klawiszowe (Studio): F1–F6 — sceny, N — napisy (na wizję — tylko przyciskiem)
useDeskKeys(() => engine.value === 'studio' && deskMode.value === 'live')
// alarm na telefon: raz na sekundę stan transmisji (services/alarm.ts)
const alarmTimer = window.setInterval(() => { if (liveOn.value) alarmStep(health.value.alert) }, 1000)
onBeforeUnmount(() => clearInterval(alarmTimer))
const keysOpen = ref(false)
// „Bez nagrania” w nagłówku: rozwija prawą kolumnę i sekcję „Nagrywanie”
function showRec() {
  settings.railFolded = false; settings.recFolded = false
  setTimeout(() => { const el = document.querySelector('.desk-rec'); el?.scrollIntoView({ behavior: 'smooth', block: 'center' }); el?.classList.add('desk-flash'); setTimeout(() => el?.classList.remove('desk-flash'), 2600) }, 350)
}
// Układ „Kolumna” (szerokie okno): pasek ikonek stoi w miejscu, a kolumna wysuwa się nad pulpit; w klasycznym zamieniają się miejscami.
const wideMq = matchMedia('(min-width: 1000px)'), wide = ref(wideMq.matches)
const onWide = () => { wide.value = wideMq.matches }
wideMq.addEventListener('change', onWide)
onBeforeUnmount(() => wideMq.removeEventListener('change', onWide))
const drawer = computed(() => settings.deskLayout === 'cols' && engine.value === 'studio' && wide.value)
// Wysuwana kolumna zasłania sceny: na wejściu schowana, a Esc i klik w pulpit ją chowają (okna i dymki — nie)
watch(drawer, d => { if (d) settings.railFolded = true }, { immediate: true })
function closeDrawer(e: Event) {
  if (!drawer.value || settings.railFolded) return
  const t = e.target as HTMLElement
  if (e instanceof KeyboardEvent ? e.key === 'Escape' && !document.querySelector('.overlay') : !!t.closest?.('.desk-left')) settings.railFolded = true
}
addEventListener('keydown', closeDrawer); addEventListener('pointerdown', closeDrawer)
onBeforeUnmount(() => { removeEventListener('keydown', closeDrawer); removeEventListener('pointerdown', closeDrawer) })
// Bateria gimbala w nagłówku (≤ 20%, nie ładuje się) — w panelu Kamery łatwo ją przeoczyć, gdy jest zwinięty
const lowBatt = computed(() => gimbals.filter(g => g.battery && Date.now() - g.battery.at < 60000 && g.battery.pct <= 20 && !g.battery.charging))
// czat przypięty (domyślnie w układzie „kolumna”): w lewej kolumnie pod podglądem i wizją
const prepFull = computed(() => engine.value === 'studio' && deskMode.value === 'prep' && !liveOn.value)
const chatDocked = computed(() => settings.chatDock !== false && chat.open && settings.deskLayout === 'cols' && engine.value === 'studio' && wide.value)
</script>

<template>
  <ResumeBar />
  <AfterLive v-if="ended" />
  <div class="desk" :class="{ cols: settings.deskLayout === 'cols' && engine === 'studio', 'prep-full': prepFull }">
    <div class="desk-main">
      <div class="desk-left">
      <!-- Podgląd: przed startem obraz z kamer (ATEM po USB), w trakcie — dokładnie to, co widzą widzowie -->
      <section class="desk-stage">
        <div class="desk-stage-head" :class="{ 'one-line': engine === 'studio' }">
          <!-- w Przygotowaniu strzałka wraca do Studia (wyjście ze służby — dopiero w Studiu) -->
          <button v-if="engine === 'studio' && deskMode === 'prep'" class="small desk-back-studio" title="Wróć do Studia" @click="deskMode = 'live'"><Icon name="left" />Studio</button>
          <slot v-else name="back" />
          <!-- w Studiu bez tytułu: podgląd i wizja mają swoje podpisy, miejsce w nagłówku na stan transmisji -->
          <h2 v-if="engine !== 'studio'">{{ liveOn ? 'To widzą widzowie' : 'Podgląd' }}</h2>
          <b v-if="liveOn" class="desk-onair" :class="live.running ? 'live' : 'wait'">{{ live.running ? '● NA ŻYWO' : 'Łączę z YouTube…' }}</b>
          <!-- zdrowie transmisji zawsze na widoku: czas, wysyłanie, klatki, widzowie -->
          <DeskHealth v-if="liveOn" head />
          <span class="spacer"></span>
          <b v-if="rec.on" class="rec-live" title="Nagrywanie samej kamery (sekcja „Nagrywanie” w prawej kolumnie)"><i></i>REC</b>
          <button v-else-if="liveOn && engine === 'studio'" class="rec-off" title="Transmisja trwa, ale nagranie kamery nie idzie — kliknij, żeby przejść do „Nagrywanie”" @click="showRec"><i></i>Bez nagrania</button>
          <button v-for="g in lowBatt" :key="g.key" class="desk-batt" :title="'Bateria gimbala ' + gimbalLabel(g) + ': ' + g.battery!.pct + '% — podłącz ładowanie'" @click="settings.camsFolded = false"><Icon name="gimbal" />{{ gimbals.length > 1 ? gimbalLabel(g) + ' ' : '' }}{{ g.battery!.pct }}%</button>
          <GimbalChip v-if="engine === 'studio'" />
          <SysUsage v-if="engine === 'studio'" />
          <ReadyPop v-if="!liveOn" />
          <!-- start i koniec transmisji, gdy sekcja „Transmisja” z prawej kolumny jest schowana -->
          <DeskGoLive v-if="engine === 'studio' && (settings.railFolded || drawer)" />
          <slot v-if="!liveOn && engine !== 'studio'" name="tools" />
          <BarsMenu v-if="engine === 'studio' && !prepFull" />
          <button v-if="engine === 'studio'" class="iconbtn" :title="'Skróty klawiszowe: ' + KEY_HELP.map(([k, v]) => k + ' — ' + v).join(', ')" aria-label="Skróty klawiszowe" @click="keysOpen = !keysOpen"><Icon name="info" /></button>
          <slot name="actions" />
        </div>
        <div v-if="keysOpen" class="desk-keys" role="note"><span v-for="[k, v] in KEY_HELP" :key="k"><kbd>{{ k }}</kbd> {{ v }}</span><button class="iconbtn" aria-label="Zamknij" @click="keysOpen = false"><Icon name="x" /></button></div>
        <!-- statystyki: w prawej kolumnie; gdy zwinięta — pod jej przyciskami, a tu tylko podpowiedź o problemie -->
        <DeskHealth v-if="liveOn && settings.railFolded" alert />
        <template v-if="engine === 'studio'">
          <!-- 1. podgląd i wizja, „Na wizję”, sceny; 2. gimbal; 3. nakładki; 4. co gra na wizji; 5. ustawienia i źródła -->
          <!-- w Przygotowaniu bez transmisji podgląd i wizja niepotrzebne — miejsce dla presetów -->
          <DeskMonitors v-if="!prepFull" :chat="chatDocked" />
          <!-- reszta pulpitu; w układzie „kolumna” przewija się sama, podgląd i wizja stoją obok -->
          <div class="desk-stage-rest">
            <RunBar v-if="!prepFull && settings.quickBar !== false" quick />
            <RunBar v-if="!prepFull && settings.runBar" />
            <!-- Studio: tylko wybór gotowych rzeczy; Przygotowanie: cała konfiguracja plansz i nakładek (przełącznik w prawej kolumnie) -->
            <DeskPrepare v-if="deskMode === 'prep'" />
            <template v-else>
            <DeskScenes />
            <DeskCams />
            <DeskOverlays />
            <DeskAirControls />
            <DeskTabs />
            </template>
            <p v-if="studio.error" class="note bad">{{ studio.error }}</p>
          </div>
        </template>
        <div v-else class="desk-screen">
          <img v-if="liveOn && live.previewUrl" class="desk-preview" :src="live.previewUrl" alt="Podgląd — to widzą widzowie">
          <slot v-else name="preview" />
        </div>
        <DeskCams v-if="engine !== 'studio'" />
      </section>
      </div>

      <!-- Prawa kolumna: YouTube, ustawienia nadawania i (ze Stream) sygnały dla kamerzysty — sekcje zwijane -->
      <div class="desk-right" :class="{ rail: settings.railFolded || drawer }">
      <!-- zwinięta kolumna: same ikonki (transmisja, sygnały, nabożeństwo) — podgląd i wizja na całą szerokość -->
      <!-- zwinięta: przycisk rozwinięcia (z kropką „na żywo”) i tylko sygnały 1 2 3; zwijanie i rozwijanie z animacją -->
      <Transition name="rail-swap">
      <nav v-if="settings.railFolded || drawer" class="desk-rail" aria-label="Zwinięta kolumna">
        <button class="rail-btn rail-toggle" :class="{ live: liveOn }" :title="liveOn ? 'Rozwiń kolumnę — transmisja NA ŻYWO' : 'Rozwiń kolumnę'" aria-label="Rozwiń kolumnę" @click="settings.railFolded = false"><Icon name="left" /><i v-if="liveOn" class="rail-dot"></i></button>
        <slot name="rail" :open="unrail" />
        <div v-if="engine === 'studio'" class="rail-mode" role="tablist" aria-label="Tryb pulpitu">
          <button role="tab" class="rail-btn" :class="{ on: deskMode === 'live' }" :aria-selected="deskMode === 'live'" title="Studio" aria-label="Studio" @click="deskMode = 'live'"><Icon name="monitor" /></button>
          <button role="tab" class="rail-btn" :class="{ on: deskMode === 'prep' }" :aria-selected="deskMode === 'prep'" title="Przygotowanie" aria-label="Przygotowanie" @click="deskMode = 'prep'"><Icon name="gear" /></button>
        </div>
        <button class="rail-btn" :class="{ on: chat.open }" :aria-pressed="chat.open" :title="chat.unread ? 'Czat na żywo — nieodczytane: ' + chat.unread : 'Czat na żywo'" aria-label="Czat na żywo" @click="chat.open = !chat.open"><Icon name="chat" /><em v-if="chat.unread" class="chat-badge">{{ unread() }}</em></button>
        <DeskHealth v-if="liveOn" rail />
        <DebugExport rail />
      </nav>
      </Transition>
      <Transition :name="drawer ? 'drawer' : 'rail-swap'">
      <div v-if="!settings.railFolded" class="desk-right-full">
      <!-- przypięte u góry przy przewijaniu: zwijanie, tryb pulpitu, czat -->
      <div class="desk-right-head">
      <div v-if="engine === 'studio'" class="desk-mode" role="tablist" aria-label="Tryb pulpitu">
        <button role="tab" :aria-selected="deskMode === 'live'" :class="{ on: deskMode === 'live' }" @click="deskMode = 'live'">Studio</button>
        <button role="tab" :aria-selected="deskMode === 'prep'" :class="{ on: deskMode === 'prep' }" @click="deskMode = 'prep'">Przygotowanie</button>
      </div>
      <span v-else class="spacer"></span>
      <button class="head-ic" :class="{ on: chat.open }" :aria-pressed="chat.open" :title="chat.unread ? 'Czat na żywo — nieodczytane: ' + chat.unread : 'Czat na żywo'" aria-label="Czat na żywo" @click="chat.open = !chat.open"><Icon name="chat" /><em v-if="chat.unread" class="chat-badge">{{ unread() }}</em></button>
      <button class="head-ic" title="Zwiń kolumnę — więcej miejsca na podgląd i wizję" aria-label="Zwiń kolumnę" @click="settings.railFolded = true"><Icon name="right" /></button>
      </div>
      <DeskHealth v-if="liveOn" vertical />
      <DeskStart />
      <DeskAlarm />
      <DeskYouTube />
      <DeskSettings />
      <DeskAtem />
      <DeskGimbal />
      <DeskRecord v-if="engine === 'studio'" />
      <slot name="side" />
      <DebugExport />
      </div>
      </Transition>
      </div>
    </div>

    <LiveChat v-if="!chatDocked" />
    <!-- laptop z rzutnikiem się zgłosił — „Połącz” (obraz i napisy naraz) -->
    <ProjectorAutoLink />
  </div>
</template>
