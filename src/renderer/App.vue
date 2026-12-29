<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import Icon from '@/components/common/Icon.vue'
import Brand from '@/components/common/Brand.vue'
import AskDialog from '@/components/common/AskDialog.vue'
import GoogleRelogin from '@/components/common/GoogleRelogin.vue'
import LoginWait from '@/components/common/LoginWait.vue'
import Control from '@/components/display/Control.vue'
import KidsCallBanner from '@/components/display/KidsCallBanner.vue'
import QaScreenBanner from '@/components/display/QaScreenBanner.vue'
import ListenHint from '@/components/display/ListenHint.vue'
import * as songListen from '@/stores/songListen'
import PlannerPanel from '@/components/planner/PlannerPanel.vue'
import StreamPanel from '@/components/stream/StreamPanel.vue'
import CalendarView from '@/components/planner/CalendarView.vue'
import PeopleView from '@/components/planner/PeopleView.vue'
import HomeBoard from '@/components/home/HomeBoard.vue'
import WebShell from '@/components/home/WebShell.vue'
import LaunchChooser from '@/components/home/LaunchChooser.vue'
import { lyricsFeed, startLyricsFeed } from '@/services/lyricsFeed'
import { startProjectorFeed } from '@/services/projectorFeed'
import { followSlide, pilot, startPreacherPilot } from '@/services/preacherPilot'
import { stage, startStageScreen } from '@/services/stageScreen'
import { onShow, projFiles, startProjectorMirror } from '@/services/projectorMirror'
import { presetThumb } from '@/services/studio/presets'
import { cardPic, setCardPic, showSlide, speakerPic } from '@/services/studio/cards'
import { sermonThumb } from '@/services/studio/thumbs'
import { music } from '@/services/studio/music'
import { paintOn } from '@/services/studio/paint'
import { drawPreset, musicTag } from '@/services/studio/scenes'
import { choosePhoto, lowerNow } from '@/services/studio/cards'
import { rec, startRec, stopRec } from '@/services/studio/record'
import { sys } from '@/services/studio/sys'
import { audioInfo, bannerPending, benchEncoder, studioCanvas, bannerToProgram, setAudio, setCamera, setEndOverlay, startCameraHold, startDuck, startEncoding, stopEncoding, studio, frames, setScene, take, setLowerThird, setMonitor, monitorInfo } from '@/services/studio'
import { YuvReader } from '@/services/studio/yuv'
import { clientDirect, serveDirect } from '@/services/mirrorDirect'
import SermonThoughts from '@/components/home/SermonThoughts.vue'
import GuestBoard from '@/components/home/GuestBoard.vue'
import InboxBell from '@/components/common/InboxBell.vue'
import SyncButton from '@/components/common/SyncButton.vue'
import * as store from '@/stores'
import { access, accessReason, canUse, refreshAccess, api, appUpdate, busy, init, planAlert, planReady, role, serviceModal, services, settings, sharedStatus, syncShared, syncing, googleExpired, googleError, loginGoogle, logoutGoogle } from '@/stores'

// Strona startowa: konto, cztery służby (według rang) i tablica — komunikaty rady, newsletter,
// najbliższe nabożeństwo i ten tydzień. Bez zalogowania wszystko jest zablokowane.
const ready = ref(false)
onMounted(async () => {
  window.rzutnik = store // uchwyt do podglądania stanu z konsoli i w testach
  window.rzutnikStream = { songListen, sys, frames, setScene, take, setLowerThird, YuvReader, mirrorDirect: { serveDirect, clientDirect }, benchEncoder, studioCanvas, cardPic, sermonThumb, setCardPic, setAudio, startDuck, studio, lyricsFeed, startEncoding, stopEncoding, audioInfo, setCamera, setEndOverlay, bannerPending, bannerToProgram, followSlide, pilot, stage, projFiles, projectorMessage: onShow, presetThumb, lowerNow, choosePhoto, showSlide, musicTag, music, paintOn, speakerPic, drawPreset, rec, startRec, stopRec, setMonitor, monitorInfo }
  await init()
  ready.value = true
  // tryb zapamiętany na tym komputerze — od razu; inaczej pytanie (okno wyboru)
  // przerwana transmisja czeka na wznowienie — od razu Stream
  const cut = await api.streamSession?.().catch(() => null)
  if (cut?.broadcast) launch('stream')
  else if (['stream', 'display', 'full'].includes(settings.launchMode)) launch(settings.launchMode as Mode)
})

// Tryb pracy: sam Stream, sam Rzutnik albo cała aplikacja. W trybie pojedynczym nie ma strony startowej (wbudowanej
// strony kns-nabo, która w całości działała w tle także w trakcie transmisji), a komputer przy rzutniku nie zajmuje ATEM.
type Mode = 'stream' | 'display' | 'full'
const mode = ref<Mode | ''>('')
function startFor(m: Mode) {
  startLyricsFeed() // napisy na stream niezależnie od otwartego ekranu
  startProjectorFeed() // scena „Rzutnik”: to, co pokazuje rzutnik na tym komputerze
  startPreacherPilot() // pilot kaznodziei w telefonie i slajdy prezentacji w Stream
  startStageScreen() // ekran sceny (kaznodzieja, zespół) — gdy włączony w Rzutniku
  startProjectorMirror() // Stream na innym komputerze pokazuje ten sam materiał co rzutnik (własna kopia z Dysku)
  if (m !== 'display') startCameraHold() // ATEM po USB trzymany od startu — inny program go nie przejmie
}
// Stream albo Rzutnik otwarty inną drogą (kafelek strony, testy) — jego usługi też muszą działać
watch(role, r => { if (r === 'stream' || r === 'display') startFor(r) })
async function launch(m: Mode) {
  mode.value = m
  startFor(m)
  if (m === 'full') return
  if (!canUse(m)) await refreshAccess().catch(() => {})
  if (canUse(m)) choose(m)
}
// wstecz z Rzutnika / Streamu w trybie pojedynczym — z powrotem do wyboru trybu
const chooser = computed(() => ready.value && !role.value && mode.value !== 'full')

function choose(next) {
  if (!canUse(next)) return
  role.value = next
  // Służba rzutnika zaczyna od propozycji wczytania zaplanowanego nabożeństwa.
  if (next === 'display' && services.value.length) serviceModal.value = true
}
// Powitanie jak na pulpicie: pora dnia i imię z konta.
const hour = new Date().getHours()
const greeting = hour >= 5 && hour < 18 ? 'Dzień dobry' : 'Dobry wieczór'
const firstName = computed(() => (access.name || access.email.split('@')[0] || '').split(/\s+/)[0])
const initials = computed(() => (access.name || access.email).split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join(''))
// Kafelki tylko z tym, do czego jest dostęp (bez uprawnień — w ogóle się nie pokazują).
const visibleTiles = computed(() => TILES.filter(([id]) => ready.value && canUse(id)))
// Ekran startowy = strona kns-nabo; z jej kafelków — Rzutnik i Stream (ekrany aplikacji).
const shell = ref(null)
// Rzutnik/Stream z kafelka strony: strona bywa zalogowana, a aplikacja nie (wygasłe logowanie Google) — wtedy
// sprawdzamy dostęp jeszcze raz, w razie potrzeby prosimy o zalogowanie, a bez dostępu mówimy dlaczego (nie po cichu).
async function openNative(next) {
  if (!['display', 'stream'].includes(next)) return
  if (!canUse(next)) await refreshAccess().catch(() => {})
  if (!canUse(next) && (!access.status || googleExpired.value)) { await loginGoogle(); await refreshAccess().catch(() => {}) }
  if (canUse(next)) choose(next)
  else alert((next === 'display' ? 'Rzutnik' : 'Stream') + ' — ' + (accessReason(next) || 'brak dostępu') + '.' + (access.error ? ' ' + access.error : ''))
}
async function webLogin() { await loginGoogle(); shell.value?.reload() }
// wylogowanie: aplikacja i zapamiętane logowanie strony w środku (inaczej strona od razu loguje się z powrotem)
async function webLogout() { await logoutGoogle(); await api.webClear?.().catch(() => {}); shell.value?.reload() }
const TILES = [
  ['display', 'monitor', 'Rzutnik', 'Pieśni, zdjęcia, filmy i teksty'],
  ['stream', 'camera', 'Stream', 'Kamery i sygnały dla kamerzysty'],
  ['planner', 'pencil', 'Nabożeństwa', 'Kazanie, pieśni, program'],
  ['calendar', 'calendar', 'Kalendarz', 'Wszystkie wydarzenia'],
]
</script>

<template>
  <LaunchChooser v-if="chooser" @pick="launch" />
  <WebShell v-if="mode === 'full'" v-show="!role" ref="shell" class="app-web" @open="openNative" @login="webLogin" @logout="webLogout">
  <template #fallback>
  <div class="home">
    <div class="kh">
      <div class="kh-top">
        <Brand :title="appUpdate.current ? 'Kościół Na Skale — wersja ' + appUpdate.current : ''" />
        <span class="kh-name">Kościół Na Skale</span>
        <span class="kh-spacer"></span>
        <template v-if="ready && access.status === 'active'">
          <button v-if="googleExpired" class="small primary" @click="loginGoogle">Zaloguj ponownie</button>
          <button v-else class="kh-ib" :class="{ spin: syncing }" :disabled="syncing" :title="(access.offline ? 'Bez internetu — ostatnie sprawdzenie. ' : '') + (sharedStatus || 'Synchronizuj z bazą danych')" aria-label="Synchronizuj" @click="syncShared"><Icon name="refresh" /></button>
          <InboxBell />
          <button v-if="access.manage" class="kh-ib" title="Osoby — zatwierdzanie kont i rangi" aria-label="Osoby" @click="role = 'people'"><Icon name="users" /></button>
          <span class="kh-me" :title="access.email">
            <span class="kh-av">{{ initials }}</span>
            <span class="kh-me-text"><b>{{ access.name || access.email }}</b><small>{{ access.names.filter(n => n !== 'Członek').join(', ') || 'Członek' }}</small></span>
            <Icon v-if="!/\S+\s+\S+/.test((access.name || '').trim())" name="missing" class="kh-warn" title="Uzupełnij imię i nazwisko w aplikacji na telefon (Mój profil)" />
          </span>
          <button class="kh-ib" title="Wyloguj" aria-label="Wyloguj" @click="logoutGoogle"><Icon name="logout" /></button>
        </template>
        <template v-else-if="ready && access.status">
          <span class="kh-me warn"><span class="kh-av">{{ initials }}</span><span class="kh-me-text"><b>{{ access.email }}</b>
            <small>{{ access.status === 'pending' ? 'czeka na zatwierdzenie (telefon → Więcej → Osoby)' : 'brak dostępu' }}</small></span></span>
          <button class="small" @click="refreshAccess">Sprawdź ponownie</button>
          <button class="kh-ib" title="Wyloguj" aria-label="Wyloguj" @click="logoutGoogle"><Icon name="logout" /></button>
        </template>
      </div>

      <div v-if="ready && access.status === 'active'" class="kh-hello">
        <h1>{{ greeting }}{{ firstName ? ', ' + firstName : '' }}</h1>
        <p>Oto co dzieje się w kościele.</p>
      </div>
      <SermonThoughts v-if="ready && access.status === 'active'" />

      <div v-if="ready && !access.status" class="login-card">
        <Brand full />
        <p>Zaloguj się kontem Google, żeby korzystać z aplikacji. Rzutnik i Stream są dla służby technicznej, Nabożeństwa — dla osób z prawem edycji;
          rangi nadaje administrator w aplikacji na telefon.</p>
        <button class="primary" @click="loginGoogle"><Icon name="check" />Zaloguj kontem Google</button>
        <p v-if="googleError || access.error" class="bad">{{ googleError || access.error }}</p>
      </div>

      <GuestBoard v-if="ready && access.status !== 'active'" />
      <div class="kh-tiles">
        <button v-for="[id, icon, name, desc] in visibleTiles" :key="id" class="kh-tile" :class="{ locked: ready && !canUse(id) }" :disabled="!ready || !canUse(id)" :title="accessReason(id)" @click="choose(id)">
          <span class="kh-tile-ic"><Icon :name="icon" /></span>
          <span class="kh-tile-text">
            <span class="kh-tile-name">{{ name }}
              <em v-if="id === 'planner' && ready && canUse(id) && planAlert" class="kh-pill bad">Braki</em>
              <em v-else-if="id === 'planner' && ready && canUse(id) && planReady" class="kh-pill ok">Komplet</em></span>
            <span class="kh-tile-desc">{{ ready && accessReason(id) ? accessReason(id) : desc }}</span>
          </span>
          <Icon v-if="ready && canUse(id)" name="right" class="kh-tile-go" />
          <Icon v-else name="missing" class="kh-tile-go" />
        </button>
      </div>

      <HomeBoard v-if="ready && access.status === 'active'" />
    </div>
  </div>
  </template>
  </WebShell>
  <Control v-if="role === 'display'" />
  <StreamPanel v-else-if="role === 'stream'" />
  <CalendarView v-else-if="role === 'calendar'" />
  <PeopleView v-else-if="role === 'people'" />
  <PlannerPanel v-else-if="role" />

  <!-- Nowa wersja aplikacji: pobrana w tle (instalator) albo do pobrania (wersja przenośna). -->
  <div v-if="appUpdate.version" class="update-bar" role="status">
    <Icon name="import" />
    <span>Nowa wersja <b>{{ appUpdate.version }}</b>{{ appUpdate.ready ? ' jest gotowa.' : ' jest dostępna.' }}</span>
    <button class="small primary" @click="api.installUpdate()">{{ appUpdate.ready ? 'Uruchom ponownie i zaktualizuj' : 'Pobierz' }}</button>
  </div>

  <!-- Komunikat o trwającej pracy (np. import prezentacji) — widoczny w każdej służbie. -->
  <div v-if="busy" class="toast" role="status"><span class="spinner" aria-hidden="true"></span>{{ busy }}</div>
  <!-- wezwania z Kids Club czekające na decyzję osoby przy rzutniku -->
  <KidsCallBanner />
  <QaScreenBanner />
  <ListenHint />
  <AskDialog />
  <GoogleRelogin />
  <LoginWait />
</template>

<style scoped>
.app-web { height: 100%; }
.home { height: 100%; overflow-y: auto; display: flex; flex-direction: column; padding: 16px 28px 14px;
  background: var(--kh-scene) center bottom / max(100%, 1200px) auto no-repeat fixed; }
.home > .kh { flex: 1 0 auto; }
.login-card { display: flex; flex-direction: column; align-items: center; gap: 12px; align-self: center; max-width: 560px; padding: 24px; border-radius: 18px; background: var(--panel); border: 1px solid var(--line); text-align: center; }
.login-card p { margin: 0; color: var(--muted); }
.login-card .bad { color: #ff8a82; }
</style>
