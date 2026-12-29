<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import Icon from '@/components/common/Icon.vue'
import InfoTip from '@/components/common/InfoTip.vue'
import { settings } from '@/stores'
import { FOCUS, atShot, RATE_MAX, RATE_MIN, motorKey, motorName, motorsOf, setLock, afState, atemInput, autoFocusOn, autofocus, camHooks, disconnectGimbal, setAtemInput, setAutoFocus, center, focusHeld, gimbals, goShot, label, lastShot, reconnect, shotsOf, setTune, setZoom, startZoom, stopMove, stopZoom, nudgeZoom, ZOOM, afMethod, autofocusAny, mafState, stopMotorAF, afBlock, noteCamSignal, focusCal, lensFocus, setLensFocus, calState, drive, tune, type Gimbal, type ShotDraft } from '@/services/gimbal'
import GimbalStick from './GimbalStick.vue'
import GimbalMap from './GimbalMap.vue'
import ShotEditor from './ShotEditor.vue'
import { arrowGimbal, useGimbalKeys } from '@/composables/stream/useGimbalKeys'
import CameraSettings from './CameraSettings.vue'
import LensSettings from './LensSettings.vue'
import PhonePilot from './PhonePilot.vue'
import FollowPanel from './FollowPanel.vue'
import { followOf, following, openFollow, stopFollow } from '@/services/gimbal/follow'
import { startFollowSource } from '@/services/gimbal/followSource'
import { remote } from '@/services/gimbal/remote'
import { cameraChange, cameraSharpness, cameraSignal, cameraSnapshot } from '@/services/studio/camera'
import { showsCamera, studio } from '@/services/studio'
import { useAtem } from '@/composables/stream/useAtem'

// Pasek „Kamery” w Studiu (pod scenami), w stylu „Nakładek”.
// Dla każdej kamery: nagłówek (stan, szybkość przejazdu, ustawienia), kafelki ujęć, a pod nimi joystick | mapa | zoom i ostrość.
// Nowe ujęcie i edycja — w oknie (ShotEditor) z obrazem kamery i sterowaniem. Zwinięte — zostają nagłówek i ujęcia jako same nazwy.
// Łączenie, nazwy gimbali, pilot na telefonie — w prawej kolumnie („Gimbale DJI”).
// bez połączonego gimbala karta znika — „Połącz” jest wtedy małym przyciskiem w nagłówku pulpitu (GimbalChip)
const shown = computed(() => gimbals.length > 0)
const editor = ref<ShotDraft | null>(null) // i = −1 — nowe ujęcie
const edG = computed(() => editor.value ? gimbals.find(g => g.key === editor.value!.key) || null : null)
const isEd = (g: Gimbal, i: number) => editor.value?.key === g.key && editor.value.i === i
function openNew(g: Gimbal) { if (isEd(g, -1)) { editor.value = null; return } editor.value = { key: g.key, i: -1, name: 'Ujęcie ' + (shotsOf(g).length + 1), time: null, pose: null } }
function openEdit(g: Gimbal, i: number) {
  if (isEd(g, i)) { editor.value = null; return }
  const s = shotsOf(g)[i]
  editor.value = { key: g.key, i, name: s?.name || '', time: s?.time ?? null, color: s?.color, focusMode: s?.focusMode, zoomMode: s?.zoomMode, pose: null }
}
// suwaki silników (F — ostrość, Z — zoom): póki trzymany, pokazuje wartość z ręki (nie z silnika — to „cofało” suwak)
const drag = ref<Record<number, number>>({})
function focusDown(g: Gimbal, addr: number) { const k = motorKey(g, addr); focusHeld.add(k); const up = () => { focusHeld.delete(k); delete drag.value[k]; window.removeEventListener('pointerup', up) }; window.addEventListener('pointerup', up) }
function focusInput(g: Gimbal, addr: number, v: number) { drag.value[motorKey(g, addr)] = v; setZoom(g, v, undefined, addr) }
// silniki do pokazania: te, które odpowiadają; gdy żaden — jeden pusty (podpowiedź, żeby podłączyć)
const motorsShown = (g: Gimbal) => { const l = motorsOf(g); return l.length ? l : [g.motors[FOCUS]] }
const batt = (g: Gimbal) => g.battery && Date.now() - g.battery.at < 60000 ? g.battery : null
// ani podgląd, ani wizja nie pokazują kamery (np. Odliczanie) — zostają same ujęcia; strzałka rozwija mimo to, do zmiany sceny
const camScene = computed(() => showsCamera(studio.preview) || showsCamera(studio.program))
const peek = ref(false)
watch(camScene, () => { peek.value = false })
const folded = computed(() => !!settings.camsFolded || (!camScene.value && !peek.value))
function toggleFold() {
  if (folded.value) { settings.camsFolded = false; peek.value = true }
  else if (camScene.value) settings.camsFolded = true
  else peek.value = false
}
// przechył (roll) przyciskiem — póki trzymany
const rollHold = (g: Gimbal, dir: number) => drive(g, 0, 0, undefined, false, dir * 0.6)
// strzałki: jeden przełącznik na kamerę — włączenie na drugiej przenosi sterowanie
useGimbalKeys()
const arrowsOn = (g: Gimbal) => !!settings.gimbalArrows && arrowGimbal.value === g
function toggleArrows(g: Gimbal) { const on = !arrowsOn(g); settings.gimbalArrowsFor = g.name; settings.gimbalArrows = on }
const live = (g: Gimbal) => g.state === 'on' && !g.asleep
const val = (e: Event) => +(e.target as HTMLInputElement).value
// podgląd ujęć: klatka z obrazu ATEM po USB (ten sam, który idzie do streamu)
camHooks.snapshot = () => cameraSnapshot()
camHooks.sharpness = cameraSharpness // autofocus silnikiem F
camHooks.change = cameraChange // kalibracja silnika F
// czy kamera jest podłączona — z obrazu ATEM (autofocus działa tylko z kamerą)
const sigTimer = window.setInterval(() => noteCamSignal(cameraSignal(), atem.value.connected ? atem.value.program ?? null : null), 1500)
onBeforeUnmount(() => { camHooks.snapshot = null; camHooks.sharpness = null; camHooks.change = null; clearInterval(sigTimer) })
// silnik F po kalibracji: suwak tylko w oknie ostrości, wartość w % (blisko → daleko)
const win = (g: Gimbal, addr: number) => addr === FOCUS ? focusCal(g) : null
const locked = (g: Gimbal, m: { addr: number, seen: boolean, calibrated: boolean }) => m.addr === FOCUS && m.seen && m.calibrated && !focusCal(g)
const motorShown = (g: Gimbal, m: { addr: number, pos: number | null }) => {
  const v = drag.value[motorKey(g, m.addr)] ?? m.pos, c = win(g, m.addr)
  return v == null ? '—' : c ? Math.round(Math.max(0, Math.min(1, (v - c.o) / c.L)) * 100) + '%' : v
}
// ostrość przez ATEM (obiektyw elektroniczny): suwak 0–100%, −/+ o 1%
const lensDrag = ref<Record<string, number>>({})
const lensVal = (g: Gimbal) => lensDrag.value[g.name] ?? lensFocus(g) ?? 0.5
function lensInput(g: Gimbal, v: number) { lensDrag.value[g.name] = v / 1000; setLensFocus(g, v / 1000) }
function lensUp(g: Gimbal) { delete lensDrag.value[g.name] }
function lensStep(g: Gimbal, d: number) { setLensFocus(g, lensVal(g) + d * 0.01, true) }
// Autofocus: silnikiem F (szuka najostrzejszego obrazu) albo kamerą przez ATEM; w trakcie szukania — drugi klik przerywa
function afClick(g: Gimbal) {
  if (mafState[g.key]?.busy) return stopMotorAF(g)
  if (!afMethod(g)) { lensOpen.value = g; return }
  if (afBlock(g)) return
  autofocusAny(g)
}
const afTip = (g: Gimbal) => { const m = afMethod(g), why = m && afBlock(g); if (why) return why; return m === 'motor' ? 'Autofocus silnikiem F: szuka najostrzejszego obrazu (środek kadru, obraz z wizji ATEM)' : m === 'atem' ? 'Autofocus kamery przez ATEM (wejście ' + atemInput(g) + ')' : 'Podłącz silnik F albo wybierz kamerę w ATEM (zębatka obok)' }
// autofocus Blackmagic przez ATEM: które wejście ATEM to kamera na tym gimbalu
const { atem } = useAtem()
// −/+ przy silniku: krótkie kliknięcie — skok o ustawioną wartość, przytrzymanie (ponad 250 ms) — jazda płynna
const press = new Map<number, { t: number, held: boolean, dir: number }>()
const stepOf = (g: Gimbal, addr: number) => addr === ZOOM ? tune(g).stepZ : tune(g).stepF
function motorDown(g: Gimbal, dir: number, addr: number) {
  const k = motorKey(g, addr)
  clearTimeout(press.get(k)?.t)
  const p = { t: 0, held: false, dir }
  p.t = window.setTimeout(() => { p.held = true; startZoom(g, dir, addr, tune(g).hold) }, 250)
  press.set(k, p)
}
function motorUp(g: Gimbal, addr: number, cancel = false) {
  const k = motorKey(g, addr), p = press.get(k)
  if (!p) return
  press.delete(k); clearTimeout(p.t)
  if (p.held) stopZoom(g, addr)
  else if (!cancel) nudgeZoom(g, p.dir, addr)
}
onBeforeUnmount(() => press.forEach(p => clearTimeout(p.t)))
const lensOpen = ref<Gimbal | null>(null) // okno „Kamera i obiektyw”
// „Telefon”: kod QR pilota; kliknięcie od razu włącza sterowanie z telefonu (wyłącznik jest w oknie)
const phoneOpen = ref(false)
function openPhone() { settings.gimbalRemote = true; phoneOpen.value = true }
const camOpen = ref<{ input: number, title: string } | null>(null) // okno ustawień kamery Blackmagic
// gimbal, którego kamera jest teraz na wizji ATEM (po USB albo po sieci)
const onAir = (g: Gimbal) => !!atemInput(g) && atem.value.connected && atem.value.program === atemInput(g)
// podążanie za osobą: przycisk w nagłówku (także przy zwiniętej karcie) — otwiera i chowa obraz kamery, a gdy jest schowany, zatrzymuje
startFollowSource()
const followStop = (g: Gimbal) => following(g) && !followOf(g).open
const followClick = (g: Gimbal) => followStop(g) ? stopFollow(g) : openFollow(g, !followOf(g).open)
onBeforeUnmount(() => { for (const g of gimbals) { stopFollow(g); openFollow(g, false) } }) // bez pulpitu nie byłoby jak zatrzymać
const afFlash = (g: Gimbal) => Date.now() - (afState[g.key] || 0) < 1500
const tick = ref(0); const tickTimer = setInterval(() => tick.value++, 500); onBeforeUnmount(() => clearInterval(tickTimer))
</script>

<template>
  <div v-if="shown" class="desk-ovl cams" :class="{ folded }" role="region" aria-label="Kamery (gimbale)">
    <ShotEditor v-if="editor && edG" :ed="editor" :g="edG" @close="editor = null" />
    <section v-for="(g, gi) in gimbals" :key="g.key" class="cams-pad" :class="{ dim: !live(g) }" :aria-label="'Kamera: ' + label(g)">
      <!-- 1. która kamera i jej stan; z prawej rzeczy ustawiane raz -->
      <div class="cams-head">
        <Icon name="gimbal" /><b class="cams-tag" :title="g.name">{{ label(g) }}</b>
        <span v-if="g.state !== 'on' || g.asleep" class="cams-state">{{ g.state === 'connecting' ? (g.reconnects !== undefined || g.log[0]?.includes('ponownie') ? 'łączę ponownie…' : 'łączę…') : g.state === 'off' ? (g.retrying ? 'rozłączony, próbuję dalej' : 'rozłączony') : 'śpi' }}</span>
        <span v-if="onAir(g)" class="cams-air" title="Kamera z tego gimbala jest teraz na wizji ATEM">NA WIZJI</span>
        <button class="small cams-follow" :class="{ on: followStop(g) }" :aria-expanded="followOf(g).open" :disabled="!live(g) && !following(g) && !followOf(g).open" :title="followStop(g) ? 'Kamera sama podąża za wskazaną osobą. Klik zatrzymuje.' : 'Wskaż osobę na obrazie, a kamera sama utrzyma ją w kadrze'" @click="followClick(g)"><Icon :name="followStop(g) ? 'x' : 'users'" />{{ followStop(g) ? 'Zatrzymaj podążanie' : 'Podążaj za osobą' }}</button>
        <span v-if="!followOf(g).open && followOf(g).text" class="cams-state" role="status">{{ followOf(g).text }}</span>
        <span v-if="batt(g)" class="cams-batt" :class="{ low: batt(g)!.pct <= 20 && !batt(g)!.charging }" :title="'Bateria gimbala: ' + batt(g)!.volt.toFixed(2).replace('.', ',') + ' V, ' + batt(g)!.temp.toFixed(0) + ' °C' + (batt(g)!.charging ? ', ładuje się' : '')"><i :style="{ width: batt(g)!.pct + '%' }"></i><b>{{ batt(g)!.pct }}%</b><template v-if="batt(g)!.charging"> ⚡</template></span>
        <label v-if="!folded" class="cams-rate" title="Szybkość przejazdu do ujęcia i do miejsca klikniętego na mapie — daleki ruch trwa dłużej, krótki krócej. Ujęcie może mieć własny, stały czas.">
          <span>Przejazd</span>
          <input type="range" :min="RATE_MIN" :max="RATE_MAX" step="5" :value="tune(g).rate" aria-label="Szybkość przejazdu do ujęć w stopniach na sekundę" @input="setTune(g, { rate: val($event) })">
          <b>{{ tune(g).rate }}°/s</b>
        </label>
        <span class="cams-tools" :class="{ solo: folded }">
          <button v-if="g.state === 'connecting'" class="small" title="Przerwij łączenie" @click="disconnectGimbal(g)">Przerwij</button>
          <button v-if="g.state === 'off'" class="small" title="Połącz z tym gimbalem" @click="reconnect(g)"><Icon name="refresh" />Połącz</button>
          <button v-if="gi === 0" class="small cams-phone" :class="{ on: remote.phones }" :title="remote.phones ? 'Połączone telefony: ' + remote.phones : 'Steruj kamerą i oglądaj wizję na telefonie — pokaż kod QR'" @click="openPhone"><Icon name="qr" />Telefon</button>
          <button class="iconbtn" :title="'Ustawienia gimbala — pan ' + tune(g).speedX + '%, tilt ' + tune(g).speedY + '%, płynność ' + tune(g).smooth + '%, joystick: ' + (tune(g).axis ? 'jedna oś' : 'także po skosie')" aria-label="Ustawienia gimbala" @click="lensOpen = g"><Icon name="gear" /></button>
          <button v-if="g.state === 'on' && !folded" class="iconbtn" title="Rozłącz gimbal (np. żeby połączyć go z telefonem); aplikacja nie będzie łączyć się sama" aria-label="Rozłącz gimbal" @click="disconnectGimbal(g)"><Icon name="logout" /></button>
          <button v-if="gi === 0" class="iconbtn" :aria-expanded="!folded" :title="folded ? 'Pokaż sterowanie' : 'Schowaj sterowanie (zostają ujęcia)'" :aria-label="folded ? 'Pokaż sterowanie' : 'Schowaj sterowanie'" @click="toggleFold"><Icon :name="folded ? 'down' : 'up'" /></button>
        </span>
      </div>

      <FollowPanel v-if="followOf(g).open" :g="g" />

      <!-- 2. ujęcia: najczęstsza rzecz w trakcie nabożeństwa — duże kafelki z obrazem; kolor i numer jak na mapie -->
      <div class="cams-shots" role="group" :aria-label="'Ujęcia: ' + label(g)">
        <span v-for="(s, i) in shotsOf(g)" :key="i" class="cams-shot" :class="{ on: lastShot[g.key] === i && atShot(g, s), sel: lastShot[g.key] === i && !atShot(g, s), edit: isEd(g, i) }" :style="{ '--c': s.color }">
          <button class="cams-go" :disabled="!live(g) && g.state !== 'connecting'" :title="s.name + (lastShot[g.key] === i ? atShot(g, s) ? ' — kamera stoi w tym ujęciu' : ' — kamera jedzie albo jest przestawiona; klik: wróć do ujęcia' : ' — klik: jedź')" @click="goShot(g, i)">
            <img v-if="s.thumb && !folded" :src="s.thumb" alt=""><Icon v-else-if="!folded" name="camera" class="cams-noimg" />
            <i class="cams-dot">{{ i + 1 }}</i><span class="cams-name">{{ s.name }}</span>
          </button>
          <button class="cams-pen" :aria-label="'Edytuj ujęcie ' + s.name" title="Edytuj: nazwa, kolor, położenie, czas przejazdu, kolejność, usuwanie" @click="openEdit(g, i)"><Icon name="pencil" /></button>
        </span>
        <button class="cams-add" :class="{ on: isEd(g, -1) }" :disabled="g.state !== 'on'" title="Nowe ujęcie z obecnego kadru" @click="openNew(g)"><Icon name="plus" />Ujęcie</button>
      </div>

      <!-- 3. poprawianie kadru: joystick | mapa | zoom i ostrość -->
      <div v-if="!folded" class="cams-main">
          <div class="cams-col cams-stickcol">
            <GimbalStick class="gstick" :g="g" :size="112" :disabled="!live(g)" />
            <div class="cams-stickbtns">
              <button class="small" :disabled="!live(g)" title="Wyśrodkuj gimbal (pan, tilt i roll na zero)" @click="center(g)"><Icon name="target" />Środek</button>
              <button class="cams-switch" role="switch" :aria-checked="arrowsOn(g)" title="Strzałki na klawiaturze ruszają tą kamerą, gdziekolwiek jesteś w Studiu. Z Shiftem wolniej." @click="toggleArrows(g)"><i></i><span>Strzałki</span></button>
              <button class="cams-more" :aria-expanded="!!settings.gimbalMore" title="Lock i przechył (roll)" @click="settings.gimbalMore = !settings.gimbalMore">{{ settings.gimbalMore ? 'Mniej' : 'Więcej' }}<Icon :name="settings.gimbalMore ? 'up' : 'down'" /></button>
              <button v-if="settings.gimbalMore || g.lock" class="cams-switch" role="switch" :aria-checked="!!g.lock" :disabled="!live(g)" title="Lock — kamera trzyma kierunek, gdy ruszasz rączką gimbala (jak przycisk trybu na gimbalu). Wyłączone — Follow: obrót podąża za rączką." @click="setLock(g, !g.lock)"><i></i><span>Lock</span></button>
              <div v-if="settings.gimbalMore" class="cams-row cams-roll" role="group" aria-label="Przechył (roll)">
                <button class="small" :disabled="!live(g)" title="Przechyl w lewo (przytrzymaj)" aria-label="Przechył w lewo" @pointerdown.prevent="rollHold(g, -1)" @pointerup="stopMove(g)" @pointerleave="stopMove(g)" @pointercancel="stopMove(g)"><Icon name="undo" /></button>
                <span>Roll</span>
                <button class="small" :disabled="!live(g)" title="Przechyl w prawo (przytrzymaj)" aria-label="Przechył w prawo" @pointerdown.prevent="rollHold(g, 1)" @pointerup="stopMove(g)" @pointerleave="stopMove(g)" @pointercancel="stopMove(g)"><Icon name="undo" class="flip" /></button>
              </div>
            </div>
          </div>

          <div class="cams-col cams-mapcol">
            <InfoTip class="cams-maptip" label="Jak działa mapa">Klik — kamera jedzie w to miejsce. Kółko myszy — przybliż i oddal mapę, przeciągnij — przesuń. Prawy klik — jedzie i zapisuje nowe ujęcie. Najechanie na punkt — podgląd ujęcia.</InfoTip>
            <GimbalMap :g="g" :disabled="!live(g)" @edit="i => openEdit(g, i)" :edit="editor?.key === g.key ? editor.i : undefined" :draft="editor?.key === g.key ? editor.pose : null" />
          </div>

          <div class="cams-col cams-focus">
            <div v-for="m in motorsShown(g)" :key="m.addr" class="cams-motor" :class="{ off: !m.seen }" :title="m.seen ? (m.calibrated ? motorName(m) + ' — przeciągnij suwak albo przytrzymaj −/+' : 'Silnik nie jest skalibrowany') : 'Silnik nie odpowiada — podłącz go do gimbala'">
              <span class="cams-sub"><Icon name="zoomIn" />{{ m.seen ? motorName(m) : 'Silnik' }} <small>{{ m.seen ? (m.mode === 2 ? 'Z' : m.mode === 1 ? 'I' : 'F') : '' }}</small> <b>{{ m.seen ? (m.calibrated ? motorShown(g, m) : 'bez kalibracji') : 'brak' }}</b><em v-if="m.addr === FOCUS && calState[g.key]?.busy" class="cams-cal">kalibracja…</em></span>
              <span v-if="m.seen && !m.calibrated" class="cams-note bad">Skalibruj: dwa razy ○ na silniku.</span>
              <button v-if="locked(g, m)" class="small cams-calbtn" title="Obiektyw bez ograniczników: silnik F działa dopiero po kalibracji" @click="lensOpen = g"><Icon name="gear" />Skalibruj silnik F</button>
              <template v-else>
              <input type="range" :min="win(g, m.addr)?.o ?? 0" :max="win(g, m.addr) ? win(g, m.addr)!.o + win(g, m.addr)!.L : 4095" step="1" :value="drag[motorKey(g, m.addr)] ?? m.pos ?? 0" :disabled="g.state !== 'on' || !m.calibrated || !!calState[g.key]?.busy" :aria-label="'Pozycja silnika ' + motorName(m)" @pointerdown="focusDown(g, m.addr)" @input="focusInput(g, m.addr, val($event))">
              <span class="cams-row cams-step">
                <button v-for="d in [-1, 1]" :key="d" class="small" :disabled="g.state !== 'on' || !m.calibrated" :aria-label="motorName(m) + (d < 0 ? ' w stronę 0' : ' w stronę 4095')" :title="'Kliknij — o ' + stepOf(g, m.addr) + ', przytrzymaj — płynnie'" @pointerdown.prevent="motorDown(g, d, m.addr)" @pointerup="motorUp(g, m.addr)" @pointerleave="motorUp(g, m.addr, true)" @pointercancel="motorUp(g, m.addr, true)">{{ d < 0 ? '−' : '+' }}</button>
              </span>
              </template>
            </div>
            <div v-if="atemInput(g)" class="cams-motor" title="Ostrość obiektywu przez ATEM (wartość bezwzględna, jak w ATEM Software Control)">
              <span class="cams-sub"><Icon name="target" />Ostrość <small>ATEM</small> <b>{{ Math.round(lensVal(g) * 100) }}%</b></span>
              <input type="range" min="0" max="1000" step="1" :value="Math.round(lensVal(g) * 1000)" aria-label="Ostrość przez ATEM: w lewo bliżej, w prawo dalej" @input="lensInput(g, val($event))" @change="lensUp(g)">
              <span class="cams-row cams-step">
                <button class="small" aria-label="Ostrość bliżej" title="Bliżej o 1%" @click="lensStep(g, -1)">−</button>
                <button class="small" aria-label="Ostrość dalej" title="Dalej o 1%" @click="lensStep(g, 1)">+</button>
              </span>
            </div>
            <div class="cams-af">
              <button class="cams-af-btn" :class="{ on: tick >= 0 && afFlash(g), busy: mafState[g.key]?.busy, off: !!afMethod(g) && !!afBlock(g) && !mafState[g.key]?.busy }" :aria-disabled="!!afMethod(g) && !!afBlock(g)" :title="afTip(g)" @click="afClick(g)"><Icon name="target" />{{ mafState[g.key]?.busy ? 'Szukam… (stop)' : tick >= 0 && afFlash(g) ? 'Ostro' : 'Autofocus' }}<small v-if="autoFocusOn(g)" class="cams-af-auto" title="Autofocus robi się też sam po każdym ujęciu">auto</small></button>
              <button v-if="!afMethod(g)" class="iconbtn cams-af-set warn" title="Ustawienia gimbala: autofocus, skok −/+, szybkość, płynność, joystick, obraz kamery" aria-label="Ustawienia kamery i obiektywu" @click="lensOpen = g"><Icon name="gear" /></button>
            </div>
          </div>
        </div>
    </section>
    <LensSettings v-if="lensOpen" :g="lensOpen" @close="lensOpen = null" @camera="camOpen = { input: atemInput(lensOpen!), title: label(lensOpen!) }; lensOpen = null" />
    <Teleport to="body">
      <div v-if="phoneOpen" class="overlay cams-phone-ov" @click.self="phoneOpen = false" @keydown.esc.stop="phoneOpen = false">
        <div class="modal cams-phone-box" role="dialog" aria-modal="true" aria-label="Pilot kamer na telefonie">
          <div class="modal-head"><h3>Kamera w telefonie</h3><span class="spacer"></span><button class="iconbtn" aria-label="Zamknij" @click="phoneOpen = false"><Icon name="x" /></button></div>
          <PhonePilot />
        </div>
      </div>
    </Teleport>
    <CameraSettings v-if="camOpen" :input="camOpen.input" :title="camOpen.title" @close="camOpen = null" />
    <p v-for="g in gimbals.filter(x => x.shaky)" :key="'s' + g.key" class="cams-note cams-err">{{ gimbals.length > 1 ? label(g) + ': ' : '' }}Połączenie często się zrywa. Zamknij aplikację Ronin na telefonach, podejdź bliżej z komputerem i przełącz go z Wi-Fi 2,4 GHz na 5 GHz albo kabel.</p>
    <p v-for="g in gimbals.filter(x => x.error)" :key="'e' + g.key" class="cams-note bad cams-err">{{ gimbals.length > 1 ? label(g) + ': ' : '' }}{{ g.error }}</p>
  </div>
</template>

<style scoped>
.cams { flex: none; flex-direction: column; align-items: stretch; overflow: visible; gap: 0; } /* ogólna reguła sekcji (flex: 1, overflow: hidden) ściskała pasek do samego napisu */
.cams :deep(.icon) { width: 16px; height: 16px; flex: none; }
.cams-pad { display: flex; flex-direction: column; gap: 10px; min-width: 0; margin: 0; padding: 0 !important; border: 0; border-radius: 0; background: transparent !important; }
.cams-pad + .cams-pad { margin-top: 12px; padding-top: 12px !important; border-top: 1px solid var(--line); }
.cams-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; min-height: 32px; }
.cams-tag { font-size: 13.5px; font-weight: 700; color: var(--text); white-space: nowrap; max-width: 220px; overflow: hidden; text-overflow: ellipsis; margin-left: -4px; }
.cams-state { font-size: 12px; font-weight: 600; color: #ff8a8d; }
.cams-rate { display: inline-flex; align-items: center; gap: 8px; margin-left: auto; font-size: 12px; color: var(--muted); }
.cams-rate input { width: 110px; accent-color: var(--accent); }
.cams-rate b { min-width: 40px; color: var(--text); font-variant-numeric: tabular-nums; }
.cams-follow { display: inline-flex; align-items: center; gap: 6px; }
.cams-follow.on { border-color: #e5484d; background: #e5484d; color: #fff; font-weight: 700; }
.cams-tools { display: inline-flex; align-items: center; gap: 4px; }
.cams-tools.solo { margin-left: auto; }
.cams-tools .small { display: inline-flex; align-items: center; gap: 6px; }
.cams-phone.on { color: #2fbf71; }
.cams-phone-ov { z-index: 70; }
.cams-phone-box { width: min(500px, 100%); display: flex; flex-direction: column; gap: 14px; }
.cams-tools .iconbtn { width: 32px; height: 32px; }

/* ujęcia: kafelki 16:9 jak sceny; kolor ujęcia — kropka z numerem, ramka — stan */
.cams-shots { display: grid; grid-template-columns: repeat(auto-fill, minmax(124px, 1fr)); gap: 8px; }
.cams-shot { position: relative; display: block; min-width: 0; border-radius: 11px; }
.cams-shot .cams-go { position: relative; display: grid; place-items: center; width: 100%; aspect-ratio: 16 / 9; max-height: 92px; padding: 0; overflow: hidden; border: 2px solid var(--line) !important; border-radius: 11px; background: var(--panel3, #262626); }
.cams-go img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.cams-go .cams-noimg { opacity: .28; width: 24px !important; height: 24px !important; margin-bottom: 12px; }
.cams-name { position: absolute; left: 0; right: 0; bottom: 0; padding: 12px 8px 4px; background: linear-gradient(transparent, rgba(0, 0, 0, .8)); color: #fff; font-size: 12.5px; font-weight: 700; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cams-dot { position: absolute; left: 6px; top: 6px; display: grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; background: var(--c); color: #14161a; font-family: inherit; font-size: 12px; font-weight: 800; font-style: normal; line-height: 1; font-variant-numeric: lining-nums tabular-nums; text-align: center; box-shadow: 0 0 0 2px rgba(0, 0, 0, .45); }
.cams-shot.on .cams-go { border-color: var(--c) !important; box-shadow: 0 0 0 1px var(--c); }
.cams-shot.sel .cams-go { border-style: dashed !important; border-color: var(--c) !important; }
.cams-shot.edit .cams-go { border-color: var(--accent) !important; }
.cams-shot .cams-pen { position: absolute; right: 5px; top: 5px; display: grid; place-items: center; width: 26px; height: 26px; min-height: 0; padding: 0; border: 0 !important; border-radius: 8px; background: rgba(0, 0, 0, .55); color: #fff; opacity: .55; }
.cams-shot:hover .cams-pen, .cams-pen:focus-visible { opacity: 1; }
.cams .cams-pen :deep(.icon) { width: 14px; height: 14px; }
.cams-add { display: inline-flex; align-items: center; justify-content: center; gap: 6px; max-height: 92px; border: 1px dashed var(--line) !important; border-radius: 11px; background: transparent; color: var(--muted); font-size: 13px; }
.cams-add.on { color: var(--accent); border-color: var(--accent) !important; }
/* zwinięte: same nazwy w jednym wierszu */
.folded .cams-shots { display: flex; flex-wrap: wrap; }
.folded .cams-shot .cams-go { display: inline-flex; gap: 8px; width: auto; aspect-ratio: auto; padding: 6px 34px 6px 8px; }
.folded .cams-dot, .folded .cams-name { position: static; padding: 0; background: none; box-shadow: none; }
.folded .cams-dot { background: var(--c); }
.folded .cams-shot .cams-pen { top: 50%; transform: translateY(-50%); background: transparent; }
.folded .cams-add { padding: 6px 12px; }

.cams-note { margin: 0; color: var(--muted); font-size: 12px; }
.cams-note.bad { color: #ff8a8d; }
.cams-err { margin-top: 8px; }
.cams-pad.dim .cams-main { opacity: .6; }
.cams-af { display: flex; align-items: center; gap: 6px; }
.cams-af-btn { flex: 1; min-width: 0; min-height: 34px; padding: 5px 8px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; font-size: 13px; }
.cams-af-btn.on { border-color: #3ccf73; color: #3ccf73; }
.cams-calbtn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; border-color: var(--accent); color: var(--accent); }
.cams-cal { font-style: normal; font-size: 11px; color: var(--accent); }
.cams-af .iconbtn { flex: none; width: 34px; height: 34px; margin: 0; padding: 0; }
.cams-af-btn.off { opacity: .45; cursor: not-allowed; }
.cams-af-btn.busy { border-color: var(--accent); color: var(--accent); }
.cams-af-auto { padding: 0 6px; border-radius: 999px; background: color-mix(in srgb, var(--accent) 20%, transparent); color: var(--accent); font-size: 10.5px; font-weight: 700; }

.cams-main { display: grid; grid-template-columns: auto minmax(240px, 1fr) minmax(170px, 220px); gap: 16px; align-items: stretch; }
.cams-col { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.cams-stickcol { flex-direction: row; align-items: center; gap: 14px; }
.cams-stickbtns { display: flex; flex-direction: column; align-items: stretch; gap: 6px; width: 112px; }
.cams-stickbtns > button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 30px; }
.cams-stickbtns .cams-row { justify-content: space-between; }
.cams-more { padding: 2px 6px; border: 0 !important; background: transparent; color: var(--muted); font-size: 12px; min-height: 24px !important; }
/* mapa: stała, niska — z proporcji 2,4:1 przy szerokiej kolumnie rosła na 300+ px i wychodziła poza kartę */
.cams-mapcol { position: relative; }
.cams-mapcol :deep(.gmap) { flex: 1; aspect-ratio: auto; height: auto; min-height: clamp(140px, 17vh, 180px); }
.cams-mapcol :deep(.cams-maptip) { position: absolute !important; left: 4px; bottom: 6px; z-index: 4; }
.cams-row { display: inline-flex; align-items: center; gap: 6px; }
.cams-row button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; touch-action: none; user-select: none; }
.cams-switch { display: inline-flex; align-items: center; gap: 8px; padding: 4px 10px 4px 6px; font-size: 12px; border-radius: 999px; }
.cams-switch i { position: relative; width: 30px; height: 16px; border-radius: 999px; background: var(--panel3, #333); border: 1px solid var(--line); transition: background .15s; }
.cams-switch i::after { content: ''; position: absolute; top: 1px; left: 1px; width: 12px; height: 12px; border-radius: 50%; background: var(--muted); transition: transform .15s, background .15s; }
.cams-switch[aria-checked="true"] i { background: color-mix(in srgb, var(--accent) 40%, transparent); border-color: var(--accent); }
.cams-switch[aria-checked="true"] i::after { transform: translateX(14px); background: var(--accent); }
.cams-roll span { font-size: 12px; color: var(--muted); min-width: 28px; text-align: center; }
.cams-roll button { min-width: 32px; padding: 0; min-height: 28px; }
.cams-sub { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); }
.cams-sub b { color: var(--text); font-variant-numeric: tabular-nums; }
.cams-focus { padding-left: 18px; border-left: 1px solid var(--line); }
.cams-motor { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 4px 8px; }
.cams-motor > :not(input):not(.cams-step) { grid-column: 1 / -1; }
.cams-motor .cams-step { display: contents; }
.cams-motor > input { grid-row: 2; grid-column: 2; }
.cams-motor .cams-step button { grid-row: 2; }
.cams-motor .cams-step button:last-child { grid-column: 3; }
.cams-motor + .cams-motor { padding-top: 6px; border-top: 1px solid var(--line); }
.cams-motor.off { opacity: .6; }
.cams-motor small { color: var(--muted); font-size: 11px; }
.cams-air { font-size: 11px; font-weight: 700; letter-spacing: .06em; color: #fff; background: #e5484d; border-radius: 4px; padding: 2px 6px; }
.cams-batt { position: relative; display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--muted); padding: 2px 8px; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; font-variant-numeric: tabular-nums; }
.cams-batt i { position: absolute; left: 0; top: 0; bottom: 0; background: color-mix(in srgb, #3ccf73 22%, transparent); z-index: 0; }
.cams-batt b { position: relative; color: var(--text); font-weight: 600; }
.cams-batt.low { border-color: #e5484d; }
.cams-batt.low i { background: rgba(229, 72, 77, .3); }
.cams-focus input { width: 100%; accent-color: var(--accent); }
.cams-focus .cams-row { justify-content: space-between; }
.cams-focus .cams-row button { min-width: 32px; min-height: 28px; padding: 0; font-size: 16px; font-weight: 700; }
.cams :deep(.icon.flip) { transform: scaleX(-1); }

.cams-rate { display: inline-flex; align-items: center; gap: 8px; margin-left: auto; font-size: 12px; color: var(--muted); }
.cams-rate input { width: 110px; accent-color: var(--accent); }
.cams-rate b { min-width: 40px; color: var(--text); font-variant-numeric: tabular-nums; }
.cams-seg { display: inline-flex; gap: 4px; }
.cams-seg button.on { border-color: var(--accent); color: var(--text); background: color-mix(in srgb, var(--accent) 16%, transparent); }

@media (max-width: 900px) { .cams-main { grid-template-columns: auto 1fr; } .cams-focus { grid-column: 1 / -1; padding-left: 0; border-left: 0; } }
</style>
