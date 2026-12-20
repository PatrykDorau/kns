<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Icon from '@/components/common/Icon.vue'
import GimbalStick from './GimbalStick.vue'
import GimbalMap from './GimbalMap.vue'
import { cameraTrack } from '@/services/studio/camera'
import { FOCUS, ZOOM, focusCal, afMethod, autoFocusOn, type FocusMode, type ZoomMode, motorKey, motorName, motorPos, motorsOf, center, focusHeld, setZoom, dropShot, editShot, refreshThumb, gimbals, goShot, label, moveShot, saveShot, shotsOf, tune, type Gimbal, type ShotDraft } from '@/services/gimbal'

// Okno (modal) ujęcia: na górze obraz z kamery (ATEM po USB) i sterowanie — joystick, środek, focus motor, mapa —
// żeby ustawić kadr bez zamykania okna. Edytor ujęcia. Nowe: 1) ustaw kamerę (joystick, mapa, focus motor), 2) nazwa i czas przejścia, 3) „Zapisz ujęcie”.
// Istniejące (ołówek przy ujęciu): szkic zmian — nazwa, czas przejścia, „Weź obecne położenie”; wszystko naraz zapisuje
// „Zapisz zmiany” (Enter), „Anuluj”/Esc porzuca. Kolejność i usuwanie (z potwierdzeniem) działają od razu.
const props = defineProps<{ ed: ShotDraft, g: Gimbal }>()
const emit = defineEmits<{ close: [] }>()
const shot = computed(() => props.ed.i >= 0 ? shotsOf(props.g)[props.ed.i] || null : null)
const dirty = computed(() => { const e = props.ed, s = shot.value; return !!s && (e.name.trim() !== s.name || (e.time ?? null) !== (s.time ?? null) || !!e.pose || e.focusMode !== s.focusMode || e.zoomMode !== s.zoomMode) })
// co robią silniki po przejściu do ujęcia — bez wyboru: ostrość wg „autofocus po każdym ujęciu”, zoom — zapisany
const fMode = computed<FocusMode>(() => props.ed.focusMode ?? (autoFocusOn(props.g) ? 'af' : 'go'))
const zMode = computed<ZoomMode>(() => props.ed.zoomMode ?? 'go')
const hasF = computed(() => !!props.g.motors[FOCUS]?.seen || shot.value?.zoom != null || afMethod(props.g) !== null)
const hasZ = computed(() => !!props.g.motors[ZOOM]?.seen || shot.value?.zoom2 != null)
const F_OPTS: [FocusMode, string, string][] = [['go', 'Zapisana', 'Silnik F jedzie do ostrości zapisanej w ujęciu'], ['af', 'Autofocus', 'Po dojechaniu kamera sama ustawia ostrość (silnikiem F albo przez ATEM — zębatka przy „Autofocus”)'], ['keep', 'Nie ruszaj', 'Ostrość zostaje — ustawisz ręcznie']]
const Z_OPTS: [ZoomMode, string, string][] = [['go', 'Zapisany', 'Silnik Z jedzie do zoomu zapisanego w ujęciu'], ['keep', 'Nie ruszaj', 'Zoom zostaje — ustawisz ręcznie po zmianie ujęcia']]
const motors = computed(() => motorsOf(props.g))
const TIMES = [0.5, 1, 1.5, 2, 3, 4, 5, 7, 10]
const sec = (n: number) => String(n).replace('.', ',') + ' s'
const deg = (n: number) => n.toFixed(1).replace('.', ',') + '°'
const fmt = (p: { yaw: number, pitch: number } | null | undefined, z: number | null | undefined, z2?: number | null) =>
  p ? `Pan ${deg(p.yaw)} · Tilt ${deg(p.pitch)}${z != null ? ' · Focus ' + z : ''}${z2 != null ? ' · Zoom ' + z2 : ''}` : 'brak położenia (poczekaj chwilę)'
const live = computed(() => props.g.state === 'on' && !props.g.asleep)
const err = ref('')
const root = ref<HTMLFormElement | null>(null)
// podgląd obrazu kamery: ta sama ścieżka co w streamie, bez otwierania kamery drugi raz
const video = ref<HTMLVideoElement | null>(null)
const hasVideo = ref(false)
function attachVideo() {
  const t = cameraTrack(), v = video.value
  if (!v) return
  const cur = (v.srcObject as MediaStream | null)?.getVideoTracks()[0]
  if (t && cur !== t) { v.srcObject = new MediaStream([t]); v.play().catch(() => {}) }
  if (!t && v.srcObject) v.srcObject = null
  hasVideo.value = !!t
}
const vTimer = setInterval(attachVideo, 1000)
onMounted(attachVideo)
onBeforeUnmount(() => { clearInterval(vTimer); if (video.value) video.value.srcObject = null })
// suwaki silników (F, Z): póki trzymany, pokazuje wartość z ręki
const drag = ref<Record<number, number>>({})
function focusDown(addr: number) { const k = motorKey(props.g, addr); focusHeld.add(k); const up = () => { focusHeld.delete(k); delete drag.value[addr]; window.removeEventListener('pointerup', up) }; window.addEventListener('pointerup', up) }
function focusInput(addr: number, e: Event) { const v = +(e.target as HTMLInputElement).value; drag.value[addr] = v; setZoom(props.g, v, undefined, addr) }
function focusName() { nextTick(() => { const el = root.value?.querySelector('input') as HTMLInputElement | null; el?.focus(); el?.select() }) }
onMounted(focusName)
watch(() => [props.ed.key, props.ed.i], () => { asking.value = false; err.value = '' })

function save() {
  const e = props.ed, g = props.g
  if (e.i < 0) {
    if (!saveShot(g, e.name)) { err.value = 'Gimbal nie podał jeszcze położenia — poczekaj chwilę.'; return }
    const extra = { ...(e.time != null ? { time: e.time } : {}), ...(e.focusMode ? { focusMode: e.focusMode } : {}), ...(e.zoomMode ? { zoomMode: e.zoomMode } : {}) }
    if (Object.keys(extra).length) editShot(g, shotsOf(g).length - 1, extra)
    emit('close'); return
  }
  if (dirty.value) { editShot(g, e.i, { name: e.name, time: e.time, focusMode: e.focusMode, zoomMode: e.zoomMode, ...(e.pose || {}) }); if (e.pose) refreshThumb(g, e.i) } // nowe położenie — nowy podgląd
  emit('close')
}
function takeHere() { const g = props.g, mp = motorPos(g); if (g.pose) props.ed.pose = { yaw: g.pose.yaw, pitch: g.pose.pitch, zoom: mp.zoom ?? shot.value?.zoom ?? null, zoom2: mp.zoom2 ?? shot.value?.zoom2 ?? null, fu: mp.fu ?? shot.value?.fu ?? null, lens: mp.lens ?? shot.value?.lens ?? null } }
function move(d: number) { const e = props.ed, j = e.i + d; if (j < 0 || j >= shotsOf(props.g).length) return; moveShot(props.g, e.i, d); e.i = j }
// usuwanie: pierwsze kliknięcie pyta („Na pewno usunąć?”), drugie usuwa; po 3 s pytanie znika
const asking = ref(false)
let askTimer: any
function del() {
  clearTimeout(askTimer)
  if (asking.value) { asking.value = false; dropShot(props.g, props.ed.i); emit('close'); return }
  asking.value = true; askTimer = setTimeout(() => { asking.value = false }, 3000)
}
</script>

<template>
  <Teleport to="body">
  <div class="overlay sed-overlay" @keydown.esc.stop="emit('close')">
  <form ref="root" class="modal sed" role="dialog" aria-modal="true" :aria-label="ed.i < 0 ? 'Nowe ujęcie' : 'Edycja ujęcia'" @submit.prevent="save">
    <div class="sed-head">
      <b>{{ ed.i < 0 ? 'Nowe ujęcie' : 'Edycja ujęcia „' + (shot?.name || '') + '”' }}<template v-if="gimbals.length > 1"> · {{ label(g) }}</template></b>
      <button type="button" class="iconbtn" aria-label="Zamknij bez zapisywania" title="Zamknij bez zapisywania (Esc)" @click="emit('close')"><Icon name="x" /></button>
    </div>

    <div class="sed-live">
      <div class="sed-view">
        <video v-show="hasVideo" ref="video" muted playsinline></video>
        <span v-if="!hasVideo" class="sed-noview">Brak obrazu z kamery (ATEM po USB)</span>
      </div>
      <div class="sed-ctl">
        <GimbalStick :g="g" :size="112" :disabled="!live" />
        <button type="button" class="small" :disabled="!live" title="Wyśrodkuj gimbal" @click="center(g)"><Icon name="target" />Środek</button>
        <div v-for="m in motors" :key="m.addr" class="sed-focus" :class="{ off: !m.calibrated }">
          <span>{{ motorName(m) }} <b>{{ m.calibrated ? (drag[m.addr] ?? m.pos ?? '—') : 'bez kalibracji' }}</b></span>
          <input type="range" min="0" max="4095" step="1" :value="drag[m.addr] ?? m.pos ?? 0" :disabled="g.state !== 'on' || !m.calibrated || (m.addr === FOCUS && !focusCal(g))" :title="m.addr === FOCUS && !focusCal(g) ? 'Silnik F — najpierw kalibracja (Ustawienia gimbala)' : ''" :aria-label="'Pozycja silnika ' + motorName(m)" @pointerdown="focusDown(m.addr)" @input="focusInput(m.addr, $event)">
        </div>
      </div>
    </div>
    <GimbalMap class="sed-map" :g="g" :disabled="!live" :edit="ed.i >= 0 ? ed.i : undefined" :draft="ed.pose" />

    <ol v-if="ed.i < 0" class="sed-steps">
      <li>Ustaw kadr: joystick, klik na mapie, silniki focus i zoom — obraz z kamery widać wyżej.</li>
      <li>Nazwij ujęcie i wybierz czas przejścia.</li>
      <li>Zapisz — przycisk ujęcia pojawi się w górnej linii i jako punkt na mapie.</li>
    </ol>

    <div class="sed-fields">
      <label><span>Nazwa</span><input v-model="ed.name" maxlength="20" placeholder="np. Ambona" aria-label="Nazwa ujęcia"></label>
      <label title="Ile trwa przejazd kamery (i focus motora) do tego ujęcia. Domyślny czas — w ustawieniach pod mapą."><span>Przejście</span>
        <select v-model="ed.time" aria-label="Czas przejścia do ujęcia">
          <option :value="null">domyślne ({{ sec(tune(g).time) }})</option>
          <option v-for="t in TIMES" :key="t" :value="t">{{ sec(t) }}</option>
        </select>
      </label>
    </div>

    <div v-if="hasF || hasZ" class="sed-modes">
      <div v-if="hasZ" class="sed-mode"><span>Zoom po przejściu</span>
        <span class="sed-seg" role="group" aria-label="Zoom po przejściu do ujęcia"><button v-for="[id, name, tip] in Z_OPTS" :key="id" type="button" class="small" :class="{ on: zMode === id }" :aria-pressed="zMode === id" :title="tip" @click="ed.zoomMode = id">{{ name }}</button></span>
      </div>
      <div v-if="hasF" class="sed-mode"><span>Ostrość po przejściu</span>
        <span class="sed-seg" role="group" aria-label="Ostrość po przejściu do ujęcia"><button v-for="[id, name, tip] in F_OPTS" :key="id" type="button" class="small" :class="{ on: fMode === id }" :aria-pressed="fMode === id" :title="tip" @click="ed.focusMode = id">{{ name }}</button></span>
      </div>
      <p v-if="fMode === 'af' && zMode === 'go'" class="sed-tip">Dobre połączenie: po zmianie zoomu obraz bywa nieostry — autofocus poprawi go po dojechaniu.</p>
    </div>

    <div class="sed-pos">
      <template v-if="ed.i < 0">
        <span>Położenie: <b>{{ fmt(g.pose, motorPos(g).zoom, motorPos(g).zoom2) }}</b></span>
      </template>
      <template v-else-if="shot">
        <span>Położenie: <b :class="{ old: ed.pose }">{{ fmt(shot, shot.zoom, shot.zoom2) }}</b><template v-if="ed.pose"> → <b class="new">{{ fmt(ed.pose, ed.pose.zoom, ed.pose.zoom2) }}</b></template></span>
        <span class="sed-pos-btns">
          <button type="button" class="small" :disabled="!live" title="Kamera jedzie do zapisanego położenia — potem popraw kadr joystickiem albo na mapie" @click="goShot(g, ed.i)"><Icon name="camera" />Jedź do ujęcia</button>
          <button type="button" class="small" :disabled="!g.pose" title="Podmienia położenie ujęcia na obecne (kamera i focus); zapisze się z „Zapisz zmiany”" @click="takeHere"><Icon name="pin" />Weź obecne położenie</button>
          <button v-if="ed.pose" type="button" class="linkbtn" @click="ed.pose = null">cofnij</button>
        </span>
      </template>
    </div>

    <div class="sed-foot">
      <template v-if="ed.i < 0">
        <button type="submit" class="primary" :disabled="!g.pose || !ed.name.trim()"><Icon name="check" />Zapisz ujęcie</button>
        <button type="button" @click="emit('close')">Anuluj</button>
      </template>
      <template v-else-if="shot">
        <button type="submit" class="primary" :disabled="!dirty || !ed.name.trim()"><Icon name="check" />Zapisz zmiany</button>
        <button type="button" @click="emit('close')">Anuluj</button>
        <span v-if="dirty" class="sed-warn">Niezapisane zmiany</span>
        <span class="sed-end">
          <span class="sed-order" title="Kolejność ujęć (zmienia się od razu)">
            <button type="button" class="small" :disabled="ed.i === 0" aria-label="Przesuń w lewo" @click="move(-1)"><Icon name="left" /></button>
            <button type="button" class="small" :disabled="ed.i >= shotsOf(g).length - 1" aria-label="Przesuń w prawo" @click="move(1)"><Icon name="right" /></button>
          </span>
          <button type="button" class="small sed-del" :class="{ ask: asking }" @click="del"><Icon name="trash" />{{ asking ? 'Na pewno usunąć?' : 'Usuń' }}</button>
        </span>
      </template>
      <span v-if="err" class="sed-err" role="status">{{ err }}</span>
    </div>
  </form>
  </div>
  </Teleport>
</template>

<style scoped>
.sed-overlay { background: rgba(0, 0, 0, .45); z-index: 40; }
.sed { width: min(760px, 100%); display: flex; flex-direction: column; gap: 12px; padding: 18px 20px 20px; }
.sed label { margin: 0; }
.sed-live { display: grid; grid-template-columns: 1fr auto; gap: 16px; align-items: start; }
.sed-view { position: relative; aspect-ratio: 16 / 9; border-radius: 10px; overflow: hidden; background: #000; border: 1px solid var(--line); display: grid; place-items: center; }
.sed-view video { width: 100%; height: 100%; object-fit: contain; display: block; }
.sed-noview { color: var(--muted); font-size: 13px; padding: 12px; text-align: center; }
.sed-ctl { display: flex; flex-direction: column; align-items: center; gap: 10px; width: 170px; }
.sed-focus { width: 100%; display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted); }
.sed-focus b { color: var(--text); font-variant-numeric: tabular-nums; }
.sed-focus input { width: 100%; accent-color: var(--accent); }
.sed-focus.off { opacity: .6; }
.sed-map { min-width: 0; }
@media (max-width: 620px) { .sed-live { grid-template-columns: 1fr; } .sed-ctl { width: 100%; flex-direction: row; flex-wrap: wrap; justify-content: center; } }
.sed button { display: inline-flex; align-items: center; gap: 6px; }
.sed :deep(.icon) { width: 16px; height: 16px; flex: none; }
.sed-head { display: flex; align-items: center; gap: 10px; font-size: 14px; }
.sed-head .iconbtn { margin-left: auto; }
.sed-steps { margin: 0; padding-left: 20px; font-size: 13px; color: var(--muted); display: grid; gap: 2px; }
.sed-fields { display: flex; flex-wrap: wrap; gap: 10px 18px; }
.sed-fields label { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); }
.sed-fields input { width: 220px; }
.sed-modes { display: flex; flex-wrap: wrap; gap: 10px 22px; align-items: center; }
.sed-mode { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); }
.sed-seg { display: inline-flex; gap: 4px; }
.sed-seg button.on { border-color: var(--accent); color: var(--text); background: color-mix(in srgb, var(--accent) 16%, transparent); }
.sed-tip { flex: 1 0 100%; margin: 0; font-size: 12px; color: var(--muted); }
.sed-pos { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; font-size: 13px; color: var(--muted); }
.sed-pos b { color: var(--text); font-weight: 600; font-variant-numeric: tabular-nums; }
.sed-pos b.old { text-decoration: line-through; color: var(--muted); }
.sed-pos b.new { color: var(--accent); }
.sed-pos-btns { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.sed-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; padding-top: 12px; border-top: 1px solid var(--line); }
.sed-warn { color: #f5b342; font-size: 13px; }
.sed-err { color: #ff8a8d; font-size: 13px; flex: 1 0 100%; }
.sed-end { display: inline-flex; gap: 8px; margin-left: auto; }
.sed-order { display: inline-flex; gap: 4px; }
.sed-del.ask { color: #fff; background: rgba(229, 72, 77, .22); border-color: #e5484d !important; }
</style>
