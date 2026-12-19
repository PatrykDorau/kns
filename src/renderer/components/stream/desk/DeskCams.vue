<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { api, settings } from '@/stores'
import { TIME_MAX, TIME_MIN, addGimbal, setLock, afState, atemInput, autoFocusOn, autofocus, camHooks, disconnectGimbal, setAtemInput, setAutoFocus, center, focusHeld, gimbals, goShot, label, lastShot, reconnect, scan, shotsOf, setTune, setZoom, startZoom, stopMove, stopZoom, drive, tune, type Gimbal, type ShotDraft } from '@/services/gimbal'
import GimbalStick from './GimbalStick.vue'
import GimbalMap from './GimbalMap.vue'
import ShotEditor from './ShotEditor.vue'
import ShotPeek from './ShotPeek.vue'
import { cameraSnapshot } from '@/services/studio/camera'
import { useAtem } from '@/composables/stream/useAtem'

// Pasek „Kamery” w Studiu (pod scenami), w stylu „Nakładek”.
// Górna linia: ujęcia jednym kliknięciem (ołówek — edycja), „+ Ujęcie”, zwijanie.
// Pod spodem dla każdej kamery: joystick (+ środek, roll) | mapa położeń (klik — jazda, punkty — ujęcia) | focus motor,
// niżej pasek ustawień (szybkość pan i tilt osobno, płynność, czas przejścia do ujęć, jedna oś / dowolny), a pod nim edytor ujęcia.
// Zwinięte — zostaje górna linia (edytor wtedy pod nią).
// Łączenie, nazwy gimbali, pilot na telefonie — w prawej kolumnie („Gimbale DJI”).
const shown = computed(() => gimbals.length > 0 || Object.keys(settings.gimbalNames || {}).length > 0 || Object.values(settings.gimbalShots || {}).some(l => l.length))
const editor = ref<ShotDraft | null>(null) // i = −1 — nowe ujęcie
const edG = computed(() => editor.value ? gimbals.find(g => g.key === editor.value!.key) || null : null)
const isEd = (g: Gimbal, i: number) => editor.value?.key === g.key && editor.value.i === i
function openNew(g: Gimbal) { if (isEd(g, -1)) { editor.value = null; return } editor.value = { key: g.key, i: -1, name: 'Ujęcie ' + (shotsOf(g).length + 1), time: null, pose: null } }
function openEdit(g: Gimbal, i: number) {
  if (isEd(g, i)) { editor.value = null; return }
  const s = shotsOf(g)[i]
  editor.value = { key: g.key, i, name: s?.name || '', time: s?.time ?? null, pose: null }
}
const fmt = (p: { yaw: number, pitch: number } | null | undefined, z: number | null | undefined) =>
  p ? `Pan ${deg(p.yaw)} · Tilt ${deg(p.pitch)}${z != null ? ' · Focus ' + z : ''}` : 'brak położenia'
// suwak focus motora: póki trzymany, pokazuje wartość z ręki (nie z silnika — to „cofało” suwak)
const drag = ref<Record<number, number>>({})
function focusDown(g: Gimbal) { focusHeld.add(g.key); const up = () => { focusHeld.delete(g.key); delete drag.value[g.key]; window.removeEventListener('pointerup', up) }; window.addEventListener('pointerup', up) }
function focusInput(g: Gimbal, v: number) { drag.value[g.key] = v; setZoom(g, v) }
const zoomHold = (g: Gimbal, dir: number) => startZoom(g, dir)
const folded = computed(() => !!settings.camsFolded && gimbals.length > 0)
// przechył (roll) przyciskiem — póki trzymany
const rollHold = (g: Gimbal, dir: number) => drive(g, 0, 0, undefined, false, dir * 0.6)
const deg = (n: number | undefined) => n === undefined ? '—' : n.toFixed(1).replace('.', ',') + '°'
const sec = (n: number) => String(n).replace('.', ',') + ' s'
const live = (g: Gimbal) => g.state === 'on' && !g.asleep
const val = (e: Event) => +(e.target as HTMLInputElement).value
// podgląd ujęć: klatka z obrazu ATEM po USB (ten sam, który idzie do streamu)
camHooks.snapshot = () => cameraSnapshot()
onBeforeUnmount(() => { camHooks.snapshot = null })
// autofocus Blackmagic przez ATEM: które wejście ATEM to kamera na tym gimbalu
const { atem } = useAtem()
// ATEM po USB: diagnoza pomocnika (czy SDK z ATEM Software Control jest i czy łączy się z mikserem)
const usbProbe = ref<{ busy: boolean, text: string, ok?: boolean }>({ busy: false, text: '' })
async function probeUsb() {
  usbProbe.value = { busy: true, text: 'Sprawdzam…' }
  const r: any = await api.atemUsb?.('probe').catch((e: any) => ({ ok: false, error: String(e?.message || e) }))
  usbProbe.value = { busy: false, ok: !!r?.ok, text: r?.ok ? 'ATEM po USB: ' + (r.product || 'połączono') : (r?.error || 'brak odpowiedzi') }
  console.log('[atem-usb]', r)
}
const afInputs = computed(() => atem.value.connected ? atem.value.inputs.filter(x => x.camera).map(x => ({ id: x.id, name: x.id + ' · ' + x.name })) : [1, 2, 3, 4, 5, 6, 7, 8].map(id => ({ id, name: 'Kamera ' + id })))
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
        <b v-if="gimbals.length > 1 || g.state !== 'on' || g.asleep" class="cams-tag" :class="{ bad: g.state !== 'on' || g.asleep }" :title="g.name">
          {{ label(g) }}<template v-if="g.state !== 'on' || g.asleep"> · {{ g.state === 'connecting' ? (g.reconnects !== undefined || g.log[0]?.includes('ponownie') ? 'łączę ponownie…' : 'łączę…') : g.state === 'off' ? 'rozłączony' : 'śpi' }}</template>
        </b>
        <button v-if="g.state === 'off'" @click="reconnect(g)"><Icon name="refresh" />Połącz</button>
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

    <ShotEditor v-if="editor && edG && folded" class="cams-ed" :ed="editor" :g="edG" @close="editor = null" />

    <div v-if="!folded && gimbals.length" class="cams-pads">
      <section v-for="g in gimbals" :key="g.key" class="cams-pad" :class="{ dim: !live(g) }" :aria-label="'Sterowanie: ' + label(g)">
        <header class="cams-pad-head">
          <b class="cams-tag">{{ label(g) }}</b>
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

          <div class="cams-col cams-focus" :class="{ off: !g.zoom.seen }" :title="g.zoom.seen ? (g.zoom.calibrated ? 'Focus motor — przeciągnij suwak albo przytrzymaj −/+' : 'Focus motor nie jest skalibrowany') : 'Focus motor nie odpowiada — podłącz go do gimbala'">
            <span class="cams-sub"><Icon name="zoomIn" />Focus motor <b>{{ g.zoom.seen ? (g.zoom.calibrated ? (drag[g.key] ?? g.zoom.pos ?? '—') : 'bez kalibracji') : 'brak' }}</b></span>
            <span v-if="g.zoom.seen && g.zoom.mode" class="cams-note bad">Przełącz silnik na F (przycisk ○ na silniku) — w trybie {{ g.zoom.mode === 1 ? 'I' : 'Z' }} rusza tylko raz.</span>
            <span v-else-if="g.zoom.seen && !g.zoom.calibrated" class="cams-note bad">Skalibruj: dwa razy ○ na silniku.</span>
            <input type="range" min="0" max="4095" step="1" :value="drag[g.key] ?? g.zoom.pos ?? 0" :disabled="g.state !== 'on' || !g.zoom.calibrated" aria-label="Pozycja focus motora" @pointerdown="focusDown(g)" @input="focusInput(g, val($event))">
            <span class="cams-row">
              <button class="small" :disabled="g.state !== 'on' || !g.zoom.calibrated" aria-label="Focus motor w stronę 0 (przytrzymaj)" @pointerdown.prevent="zoomHold(g, -1)" @pointerup="stopZoom(g)" @pointerleave="stopZoom(g)" @pointercancel="stopZoom(g)">−</button>
              <span class="cams-note">przytrzymaj</span>
              <button class="small" :disabled="g.state !== 'on' || !g.zoom.calibrated" aria-label="Focus motor w stronę 4095 (przytrzymaj)" @pointerdown.prevent="zoomHold(g, 1)" @pointerup="stopZoom(g)" @pointerleave="stopZoom(g)" @pointercancel="stopZoom(g)">+</button>
            </span>
            <div class="cams-af" title="Autofocus kamery Blackmagic (np. Pocket 4K) przez ATEM — kamera po HDMI, obiektyw z AF">
              <span class="cams-sub"><Icon name="target" />Autofocus kamery</span>
              <span class="cams-af-row">
                <select :value="atemInput(g)" aria-label="Wejście ATEM z tą kamerą" title="Na którym wejściu ATEM jest kamera na tym gimbalu" @change="setAtemInput(g, val($event))">
                  <option :value="0">Kamera w ATEM…</option>
                  <option v-for="inp in afInputs" :key="inp.id" :value="inp.id">{{ inp.name }}</option>
                </select>
                <button class="small" :class="{ on: tick >= 0 && afFlash(g) }" :disabled="!atemInput(g)" @click="autofocus(g)">{{ tick >= 0 && afFlash(g) ? 'Wysłano' : 'AF' }}</button>
              </span>
              <label class="cams-check"><input type="checkbox" :checked="autoFocusOn(g)" :disabled="!atemInput(g)" @change="setAutoFocus(g, ($event.target as HTMLInputElement).checked)"><span>Po każdym ujęciu</span></label>
              <span v-if="!atem.connected" class="cams-note">Przez USB — potrzebny zainstalowany ATEM Software Control. <button class="linkbtn" :disabled="usbProbe.busy" @click="probeUsb">Sprawdź połączenie</button></span>
              <span v-if="usbProbe.text" class="cams-note" :class="{ bad: usbProbe.ok === false, okc: usbProbe.ok }">{{ usbProbe.text }}</span>
            </div>
          </div>
        </div>

        <div class="cams-tune" role="group" aria-label="Ustawienia ruchu">
          <label title="Szybkość obrotu w poziomie (pan) przy pełnym wychyleniu joysticka, także z telefonu. Shift — wolniej.">
            <span>Szybkość pan</span>
            <input type="range" min="5" max="100" step="5" :value="tune(g).speedX" @input="setTune(g, { speedX: val($event) })">
            <b>{{ tune(g).speedX }}%</b>
          </label>
          <label title="Szybkość pochylenia (tilt) przy pełnym wychyleniu joysticka.">
            <span>Szybkość tilt</span>
            <input type="range" min="5" max="100" step="5" :value="tune(g).speedY" @input="setTune(g, { speedY: val($event) })">
            <b>{{ tune(g).speedY }}%</b>
          </label>
          <label title="Jak łagodnie kamera rusza i hamuje przy joysticku. 0 — od razu, więcej — miękko.">
            <span>Płynność</span>
            <input type="range" min="0" max="100" step="10" :value="tune(g).smooth" @input="setTune(g, { smooth: val($event) })">
            <b>{{ tune(g).smooth }}%</b>
          </label>
          <label title="Ile trwa przejazd do ujęcia i do miejsca klikniętego na mapie (kamera i focus motor razem). Ujęcie może mieć własny czas.">
            <span>Przejście do ujęć</span>
            <input type="range" :min="TIME_MIN" :max="TIME_MAX" step="0.5" :value="tune(g).time" @input="setTune(g, { time: val($event) })">
            <b>{{ sec(tune(g).time) }}</b>
          </label>
          <div class="cams-tune-seg" title="Jedna oś: w bok — sam obrót, w górę/dół — samo pochylenie (oś wybiera pierwszy ruch, do puszczenia). Dowolny — także po skosie.">
            <span>Joystick</span>
            <span class="cams-seg" role="group" aria-label="Ruch joysticka">
              <button type="button" class="small" :class="{ on: tune(g).axis }" :aria-pressed="tune(g).axis" @click="setTune(g, { axis: true })">Jedna oś</button>
              <button type="button" class="small" :class="{ on: !tune(g).axis }" :aria-pressed="!tune(g).axis" @click="setTune(g, { axis: false })">Dowolny</button>
            </span>
          </div>
        </div>

        <ShotEditor v-if="editor && edG === g" :ed="editor" :g="g" @close="editor = null" />
      </section>
    </div>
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
.cams-go { padding: 8px 6px 8px 14px; border-radius: 12px 0 0 12px; font-size: 14px; }
.cams-pen { padding: 0 10px; border-radius: 0 12px 12px 0; color: var(--muted); border-left: 1px solid var(--line) !important; }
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
.cams-af { display: flex; flex-direction: column; gap: 6px; margin-top: 6px; padding-top: 10px; border-top: 1px solid var(--line); }
.cams-af-row { display: flex; gap: 6px; }
.cams-note.okc { color: #3ccf73; }
.cams-af-row select { flex: 1; min-width: 0; }
.cams-af-row button { flex: none; min-width: 44px; }
.cams-af button.on { border-color: #3ccf73; color: #3ccf73; }
.cams-check { display: flex !important; flex-direction: row !important; align-items: center; gap: 8px; font-size: 12px; color: var(--text); cursor: pointer; }
.cams-check input { width: 16px !important; height: 16px; margin: 0; flex: none; accent-color: var(--accent); }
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
.cams-focus.off { opacity: .6; }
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
