<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { settings } from '@/stores'
import { FOCUS, TIME_MAX, TIME_MIN, motorKey, motorName, motorsOf, addGimbal, setLock, afState, atemInput, autoFocusOn, autofocus, camHooks, disconnectGimbal, setAtemInput, setAutoFocus, center, focusHeld, gimbals, goShot, label, lastShot, reconnect, scan, shotsOf, setTune, setZoom, startZoom, stopMove, stopZoom, nudgeZoom, ZOOM, afMethod, autofocusAny, mafState, stopMotorAF, afBlock, noteCamSignal, focusCal, lensFocus, setLensFocus, calState, drive, tune, type Gimbal, type ShotDraft } from '@/services/gimbal'
import GimbalStick from './GimbalStick.vue'
import GimbalMap from './GimbalMap.vue'
import ShotEditor from './ShotEditor.vue'
import ShotPeek from './ShotPeek.vue'
import CameraSettings from './CameraSettings.vue'
import LensSettings from './LensSettings.vue'
import { cameraChange, cameraSharpness, cameraSignal, cameraSnapshot } from '@/services/studio/camera'
import { useAtem } from '@/composables/stream/useAtem'

// Pasek „Kamery” w Studiu (pod scenami), w stylu „Nakładek”.
// Górna linia: ujęcia jednym kliknięciem (ołówek — edycja), „+ Ujęcie”, zwijanie.
// Pod spodem dla każdej kamery: joystick (+ środek, roll) | mapa położeń (klik — jazda, punkty — ujęcia) | focus motor,
// niżej pasek ustawień (szybkość pan i tilt osobno, płynność, czas przejścia do ujęć, jedna oś / dowolny).
// Nowe ujęcie i edycja — w oknie (ShotEditor) z obrazem kamery i sterowaniem. Zwinięte — zostaje górna linia.
// Łączenie, nazwy gimbali, pilot na telefonie — w prawej kolumnie („Gimbale DJI”).
const shown = computed(() => gimbals.length > 0 || Object.keys(settings.gimbalNames || {}).length > 0 || Object.values(settings.gimbalShots || {}).some(l => l.length))
const editor = ref<ShotDraft | null>(null) // i = −1 — nowe ujęcie
const edG = computed(() => editor.value ? gimbals.find(g => g.key === editor.value!.key) || null : null)
const isEd = (g: Gimbal, i: number) => editor.value?.key === g.key && editor.value.i === i
function openNew(g: Gimbal) { if (isEd(g, -1)) { editor.value = null; return } editor.value = { key: g.key, i: -1, name: 'Ujęcie ' + (shotsOf(g).length + 1), time: null, pose: null } }
function openEdit(g: Gimbal, i: number) {
  if (isEd(g, i)) { editor.value = null; return }
  const s = shotsOf(g)[i]
  editor.value = { key: g.key, i, name: s?.name || '', time: s?.time ?? null, focusMode: s?.focusMode, zoomMode: s?.zoomMode, pose: null }
}
const fmt = (p: { yaw: number, pitch: number } | null | undefined, z: number | null | undefined) =>
  p ? `Pan ${deg(p.yaw)} · Tilt ${deg(p.pitch)}${z != null ? ' · Focus ' + z : ''}` : 'brak położenia'
// suwaki silników (F — ostrość, Z — zoom): póki trzymany, pokazuje wartość z ręki (nie z silnika — to „cofało” suwak)
const drag = ref<Record<number, number>>({})
function focusDown(g: Gimbal, addr: number) { const k = motorKey(g, addr); focusHeld.add(k); const up = () => { focusHeld.delete(k); delete drag.value[k]; window.removeEventListener('pointerup', up) }; window.addEventListener('pointerup', up) }
function focusInput(g: Gimbal, addr: number, v: number) { drag.value[motorKey(g, addr)] = v; setZoom(g, v, undefined, addr) }
// silniki do pokazania: te, które odpowiadają; gdy żaden — jeden pusty (podpowiedź, żeby podłączyć)
const motorsShown = (g: Gimbal) => { const l = motorsOf(g); return l.length ? l : [g.motors[FOCUS]] }
const batt = (g: Gimbal) => g.battery && Date.now() - g.battery.at < 60000 ? g.battery : null
const folded = computed(() => !!settings.camsFolded && gimbals.length > 0)
// przechył (roll) przyciskiem — póki trzymany
const rollHold = (g: Gimbal, dir: number) => drive(g, 0, 0, undefined, false, dir * 0.6)
const deg = (n: number | undefined) => n === undefined ? '—' : n.toFixed(1).replace('.', ',') + '°'
const sec = (n: number) => String(n).replace('.', ',') + ' s'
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
const camOpen = ref<{ input: number, title: string } | null>(null) // okno ustawień kamery Blackmagic
// gimbal, którego kamera jest teraz na wizji ATEM (po USB albo po sieci)
const onAir = (g: Gimbal) => !!atemInput(g) && atem.value.connected && atem.value.program === atemInput(g)
const afFlash = (g: Gimbal) => Date.now() - (afState[g.key] || 0) < 1500
const tick = ref(0); const tickTimer = setInterval(() => tick.value++, 500); onBeforeUnmount(() => clearInterval(tickTimer))
</script>

<template>
  <div v-if="shown" class="desk-ovl cams" :class="{ folded }" role="region" aria-label="Kamery (gimbale)">
    <div class="cams-line">
      <small class="desk-lbl cams-lbl"><Icon name="gimbal" />Kamery</small>
      <template v-if="!gimbals.length">
        <span class="cams-note">Gimbale nie są połączone.</span>
        <button :disabled="scan.busy" @click="addGimbal"><Icon name="search" />{{ scan.busy ? 'Szukam…' : 'Połącz' }}</button>
        <span v-if="scan.error" class="cams-note bad">{{ scan.error }}</span>
      </template>
      <span v-for="g in gimbals" :key="g.key" class="cams-group" :class="{ dim: g.state !== 'on' }" role="group" :aria-label="'Ujęcia: ' + label(g)">
        <span v-if="onAir(g)" class="cams-air" title="Kamera z tego gimbala jest teraz na wizji ATEM">NA WIZJI</span>
        <b v-if="gimbals.length > 1 || g.state !== 'on' || g.asleep" class="cams-tag" :class="{ bad: g.state !== 'on' || g.asleep }" :title="g.name">
          {{ label(g) }}<template v-if="g.state !== 'on' || g.asleep"> · {{ g.state === 'connecting' ? (g.reconnects !== undefined || g.log[0]?.includes('ponownie') ? 'łączę ponownie…' : 'łączę…') : g.state === 'off' ? 'rozłączony' : 'śpi' }}</template>
        </b>
        <button v-if="g.state === 'off'" @click="reconnect(g)"><Icon name="refresh" />Połącz</button>
        <span v-if="batt(g) && batt(g)!.pct <= 15 && !batt(g)!.charging" class="cams-note bad" title="Bateria gimbala prawie pusta">bateria {{ batt(g)!.pct }}%</span>
        <span v-for="(s, i) in shotsOf(g)" :key="i" class="cams-shot" :class="{ on: lastShot[g.key] === i, edit: isEd(g, i) }">
          <ShotPeek :g="g" :i="i" @edit="openEdit(g, i)" />
          <button class="cams-go" :disabled="!live(g) && g.state !== 'connecting'" @click="goShot(g, i)"><Icon name="camera" />{{ s.name }}</button>
          <button class="cams-pen" :aria-label="'Edytuj ujęcie ' + s.name" :aria-expanded="isEd(g, i)" title="Edytuj: nazwa, położenie, czas przejścia, kolejność, usuwanie" @click="openEdit(g, i)"><Icon name="pencil" /></button>
        </span>
        <button class="desk-ovl-add" :class="{ on: isEd(g, -1) }" :disabled="g.state !== 'on'" title="Nowe ujęcie z obecnego kadru" @click="openNew(g)"><Icon name="plus" />Ujęcie</button>
      </span>
      <span class="cams-end">
        <button v-if="gimbals.length" class="iconbtn" :aria-expanded="!folded" :title="folded ? 'Pokaż sterowanie' : 'Schowaj sterowanie'" @click="settings.camsFolded = !folded"><Icon :name="folded ? 'down' : 'up'" /></button>
      </span>
    </div>

    <ShotEditor v-if="editor && edG" :ed="editor" :g="edG" @close="editor = null" />

    <div v-if="!folded && gimbals.length" class="cams-pads">
      <section v-for="g in gimbals" :key="g.key" class="cams-pad" :class="{ dim: !live(g) }" :aria-label="'Sterowanie: ' + label(g)">
        <header class="cams-pad-head">
          <b class="cams-tag">{{ label(g) }}</b>
          <span v-if="onAir(g)" class="cams-air" title="Kamera z tego gimbala jest teraz na wizji ATEM">NA WIZJI</span>
          <span v-if="batt(g)" class="cams-batt" :class="{ low: batt(g)!.pct <= 20 && !batt(g)!.charging }" :title="'Bateria gimbala: ' + batt(g)!.volt.toFixed(2).replace('.', ',') + ' V, ' + batt(g)!.temp.toFixed(0) + ' °C' + (batt(g)!.charging ? ', ładuje się' : '')"><i :style="{ width: batt(g)!.pct + '%' }"></i><b>{{ batt(g)!.pct }}%</b><template v-if="batt(g)!.charging"> ⚡</template></span>
          <span class="cams-pose" title="Położenie z gimbala: obrót (pan), pochylenie (tilt), przechył (roll)">
            <span>Pan <b>{{ deg(g.pose?.yaw) }}</b></span><span>Tilt <b>{{ deg(g.pose?.pitch) }}</b></span><span>Roll <b>{{ deg(g.pose?.roll) }}</b></span>
          </span>
          <button v-if="g.state === 'off'" class="small cams-conn" title="Połącz z tym gimbalem" @click="reconnect(g)"><Icon name="refresh" />Połącz</button>
          <button v-else class="small cams-conn" title="Rozłącz gimbal (np. żeby połączyć go z telefonem); aplikacja nie będzie łączyć się sama" @click="disconnectGimbal(g)"><Icon name="x" />Rozłącz</button>
          <button class="small cams-save" :class="{ on: isEd(g, -1) }" :disabled="g.state !== 'on'" title="Zapisz obecny kadr jako ujęcie" @click="openNew(g)"><Icon name="plus" />Zapisz kadr jako ujęcie</button>
        </header>

        <div class="cams-main">
          <div class="cams-col cams-stickcol">
            <GimbalStick :g="g" :size="104" :disabled="!live(g)" />
            <div class="cams-row">
              <button class="small" :disabled="!live(g)" title="Wyśrodkuj gimbal (pan, tilt i roll na zero)" @click="center(g)"><Icon name="target" />Środek</button>
            </div>
            <div class="cams-row">
              <button class="cams-switch" role="switch" :aria-checked="!!g.lock" :disabled="!live(g)" title="Lock — kamera trzyma kierunek, gdy ruszasz rączką gimbala (jak przycisk trybu na gimbalu). Wyłączone — Follow: obrót podąża za rączką." @click="setLock(g, !g.lock)"><i></i><span>Lock</span></button>
            </div>
            <div class="cams-row cams-roll" role="group" aria-label="Przechył (roll)">
              <button class="small" :disabled="!live(g)" title="Przechyl w lewo (przytrzymaj)" aria-label="Przechył w lewo" @pointerdown.prevent="rollHold(g, -1)" @pointerup="stopMove(g)" @pointerleave="stopMove(g)" @pointercancel="stopMove(g)"><Icon name="undo" /></button>
              <span>Roll</span>
              <button class="small" :disabled="!live(g)" title="Przechyl w prawo (przytrzymaj)" aria-label="Przechył w prawo" @pointerdown.prevent="rollHold(g, 1)" @pointerup="stopMove(g)" @pointerleave="stopMove(g)" @pointercancel="stopMove(g)"><Icon name="undo" class="flip" /></button>
            </div>
          </div>

          <div class="cams-col cams-mapcol">
            <span class="cams-sub">Mapa położeń — klik: jedź · prawy klik: nowe ujęcie · najedź na punkt: podgląd</span>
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
              <button class="iconbtn cams-af-set" :class="{ warn: !afMethod(g) }" title="Ustawienia gimbala: autofocus, skok −/+, szybkość, płynność, joystick, obraz kamery" aria-label="Ustawienia kamery i obiektywu" @click="lensOpen = g"><Icon name="gear" /></button>
            </div>
          </div>
        </div>

        <div class="cams-tune" role="group" aria-label="Przejście do ujęć">
          <label title="Ile trwa przejazd do ujęcia i do miejsca klikniętego na mapie (kamera i silniki razem). Ujęcie może mieć własny czas.">
            <span>Przejście do ujęć</span>
            <input type="range" :min="TIME_MIN" :max="TIME_MAX" step="0.5" :value="tune(g).time" @input="setTune(g, { time: val($event) })">
            <b>{{ sec(tune(g).time) }}</b>
          </label>
          <span class="cams-tune-sum">Pan {{ tune(g).speedX }}% · Tilt {{ tune(g).speedY }}% · płynność {{ tune(g).smooth }}% · {{ tune(g).axis ? 'jedna oś' : 'dowolny' }}</span>
          <button class="small cams-tune-more" title="Szybkość pan i tilt, płynność, joystick, autofocus, skok −/+" @click="lensOpen = g"><Icon name="gear" />Ustawienia gimbala</button>
        </div>

      </section>
    </div>
    <LensSettings v-if="lensOpen" :g="lensOpen" @close="lensOpen = null" @camera="camOpen = { input: atemInput(lensOpen!), title: label(lensOpen!) }; lensOpen = null" />
    <CameraSettings v-if="camOpen" :input="camOpen.input" :title="camOpen.title" @close="camOpen = null" />
    <p v-for="g in gimbals.filter(x => x.error)" :key="'e' + g.key" class="cams-note bad cams-err">{{ gimbals.length > 1 ? label(g) + ': ' : '' }}{{ g.error }}</p>
  </div>
</template>

<style scoped>
.cams { flex: none; flex-direction: column; align-items: stretch; overflow: visible; gap: 0; } /* ogólna reguła sekcji (flex: 1, overflow: hidden) ściskała pasek do samego napisu */
.cams :deep(.icon) { width: 16px; height: 16px; flex: none; }
.cams-line { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; }
.cams-line button:not(.iconbtn):not(.linkbtn) { display: inline-flex; align-items: center; gap: 6px; }
.cams-lbl { display: inline-flex; align-items: center; gap: 6px; }
.cams-lbl :deep(.icon) { width: 14px; height: 14px; }
.cams-group { display: contents; }
.cams-group.dim > button { opacity: .55; }
.cams-tag { font-size: 12px; font-weight: 600; color: var(--muted); white-space: nowrap; max-width: 220px; overflow: hidden; text-overflow: ellipsis; padding: 0 4px; }
.cams-tag.bad { color: #ff8a8d; }
.cams-shot { position: relative; display: inline-flex; align-items: stretch; border: 1px solid var(--line); border-radius: 12px; background: var(--panel3, #262626); }
.cams-shot > button { border: 0 !important; background: transparent; display: inline-flex; align-items: center; gap: 6px; }
.cams-go { padding: 6px 4px 6px 11px; border-radius: 12px 0 0 12px; font-size: 13px; }
.cams-pen { padding: 0 8px; border-radius: 0 12px 12px 0; color: var(--muted); border-left: 1px solid var(--line) !important; }
.cams-pen:hover:not(:disabled) { color: var(--text); }
.cams-shot:hover :deep(.peek), .cams-shot:focus-within :deep(.peek) { display: block; }
.cams-shot:hover { z-index: 20; }
.cams-shot.on { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 14%, transparent); }
.cams-shot.edit { border-color: var(--accent); border-style: dashed; }
.cams-shot.edit .cams-pen { color: var(--accent); }
.desk-ovl-add.on, .cams-save.on { color: var(--accent); border-color: var(--accent); }
.cams-end { display: inline-flex; gap: 2px; margin-left: auto; }
.cams-ed { margin-top: 12px; }
.cams-note { margin: 0; color: var(--muted); font-size: 12px; }
.cams-note.bad { color: #ff8a8d; }
.cams-err { margin-top: 8px; }

.cams-pads { display: flex; flex-direction: column; gap: 16px; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--line); }
.cams-pad { display: flex; flex-direction: column; gap: 14px; }
.cams-pad + .cams-pad { padding-top: 16px; border-top: 1px solid var(--line); }
.cams-pad-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 16px; }
.cams-pad-head .cams-tag { color: var(--text); font-size: 13px; padding: 0; }
.cams-pose { display: inline-flex; gap: 14px; font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
.cams-pose b { color: var(--text); font-weight: 600; display: inline-block; min-width: 44px; }
.cams-conn { margin-left: auto; display: inline-flex; align-items: center; gap: 6px; }
.cams-af { display: flex; gap: 6px; margin-top: 4px; padding-top: 10px; border-top: 1px solid var(--line); }
.cams-af-btn { flex: 1; min-width: 0; display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
.cams-af-btn.on { border-color: #3ccf73; color: #3ccf73; }
.cams-calbtn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; border-color: var(--accent); color: var(--accent); }
.cams-cal { font-style: normal; font-size: 11px; color: var(--accent); }
.cams-af-btn.off { opacity: .45; cursor: not-allowed; }
.cams-af-btn.busy { border-color: var(--accent); color: var(--accent); }
.cams-tune-sum { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cams-tune-more { display: inline-flex; align-items: center; gap: 6px; }
.cams-af-auto { padding: 0 6px; border-radius: 999px; background: color-mix(in srgb, var(--accent) 20%, transparent); color: var(--accent); font-size: 10.5px; font-weight: 700; }
.cams-af-set { flex: none; }
.cams-af-set.warn { color: var(--accent); }
.cams-save { display: inline-flex; align-items: center; gap: 6px; }

.cams-main { display: grid; grid-template-columns: auto minmax(280px, 1fr) minmax(170px, 220px); gap: 18px; align-items: start; }
.cams-col { display: flex; flex-direction: column; gap: 8px; }
.cams-stickcol { align-items: center; }
.cams-row { display: inline-flex; align-items: center; gap: 6px; }
.cams-row button, .cams-col > button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; touch-action: none; user-select: none; }
.cams-switch { display: inline-flex; align-items: center; gap: 8px; padding: 4px 10px 4px 6px; font-size: 12px; border-radius: 999px; }
.cams-switch i { position: relative; width: 30px; height: 16px; border-radius: 999px; background: var(--panel3, #333); border: 1px solid var(--line); transition: background .15s; }
.cams-switch i::after { content: ''; position: absolute; top: 1px; left: 1px; width: 12px; height: 12px; border-radius: 50%; background: var(--muted); transition: transform .15s, background .15s; }
.cams-switch[aria-checked="true"] i { background: color-mix(in srgb, var(--accent) 40%, transparent); border-color: var(--accent); }
.cams-switch[aria-checked="true"] i::after { transform: translateX(14px); background: var(--accent); }
.cams-roll span { font-size: 12px; color: var(--muted); min-width: 28px; text-align: center; }
.cams-roll button { min-width: 34px; }
.cams-sub { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); }
.cams-sub b { color: var(--text); font-variant-numeric: tabular-nums; }
.cams-focus { padding-left: 18px; border-left: 1px solid var(--line); }
.cams-motor { display: flex; flex-direction: column; gap: 8px; }
.cams-motor + .cams-motor { padding-top: 10px; border-top: 1px solid var(--line); }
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
.cams-focus .cams-row button { min-width: 40px; font-size: 16px; font-weight: 700; }
.cams :deep(.icon.flip) { transform: scaleX(-1); }

.cams-tune { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 22px; padding: 10px 14px; border-radius: 10px; background: var(--panel2); font-size: 12px; color: var(--muted); }
.cams-tune label, .cams-tune-seg { display: inline-flex; align-items: center; gap: 8px; }
.cams-tune input { width: 110px; accent-color: var(--accent); }
.cams-tune b { min-width: 34px; color: var(--text); font-variant-numeric: tabular-nums; }
.cams-seg { display: inline-flex; gap: 4px; }
.cams-seg button.on { border-color: var(--accent); color: var(--text); background: color-mix(in srgb, var(--accent) 16%, transparent); }

@media (max-width: 900px) { .cams-main { grid-template-columns: auto 1fr; } .cams-focus { grid-column: 1 / -1; padding-left: 0; border-left: 0; } }
</style>
