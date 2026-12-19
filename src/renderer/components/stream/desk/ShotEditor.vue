<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { dropShot, editShot, refreshThumb, gimbals, goShot, label, moveShot, saveShot, shotsOf, tune, type Gimbal, type ShotDraft } from '@/services/gimbal'

// Edytor ujęcia. Nowe: 1) ustaw kamerę (joystick, mapa, focus motor), 2) nazwa i czas przejścia, 3) „Zapisz ujęcie”.
// Istniejące (ołówek przy ujęciu): szkic zmian — nazwa, czas przejścia, „Weź obecne położenie”; wszystko naraz zapisuje
// „Zapisz zmiany” (Enter), „Anuluj”/Esc porzuca. Kolejność i usuwanie (z potwierdzeniem) działają od razu.
const props = defineProps<{ ed: ShotDraft, g: Gimbal }>()
const emit = defineEmits<{ close: [] }>()
const shot = computed(() => props.ed.i >= 0 ? shotsOf(props.g)[props.ed.i] || null : null)
const dirty = computed(() => { const e = props.ed, s = shot.value; return !!s && (e.name.trim() !== s.name || (e.time ?? null) !== (s.time ?? null) || !!e.pose) })
const TIMES = [0.5, 1, 1.5, 2, 3, 4, 5, 7, 10]
const sec = (n: number) => String(n).replace('.', ',') + ' s'
const deg = (n: number) => n.toFixed(1).replace('.', ',') + '°'
const fmt = (p: { yaw: number, pitch: number } | null | undefined, z: number | null | undefined) =>
  p ? `Pan ${deg(p.yaw)} · Tilt ${deg(p.pitch)}${z != null ? ' · Focus ' + z : ''}` : 'brak położenia (poczekaj chwilę)'
const live = computed(() => props.g.state === 'on' && !props.g.asleep)
const err = ref('')
const root = ref<HTMLFormElement | null>(null)
function focusName() { nextTick(() => { const el = root.value?.querySelector('input') as HTMLInputElement | null; el?.focus(); el?.select() }) }
onMounted(focusName)
watch(() => [props.ed.key, props.ed.i], () => { asking.value = false; err.value = '' })

function save() {
  const e = props.ed, g = props.g
  if (e.i < 0) {
    if (!saveShot(g, e.name)) { err.value = 'Gimbal nie podał jeszcze położenia — poczekaj chwilę.'; return }
    if (e.time != null) editShot(g, shotsOf(g).length - 1, { time: e.time })
    emit('close'); return
  }
  if (dirty.value) { editShot(g, e.i, { name: e.name, time: e.time, ...(e.pose || {}) }); if (e.pose) refreshThumb(g, e.i) } // nowe położenie — nowy podgląd
  emit('close')
}
function takeHere() { const g = props.g; if (g.pose) props.ed.pose = { yaw: g.pose.yaw, pitch: g.pose.pitch, zoom: g.zoom.seen ? g.zoom.pos : (shot.value?.zoom ?? null) } }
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
  <form ref="root" class="sed" @submit.prevent="save" @keydown.esc="emit('close')">
    <div class="sed-head">
      <b>{{ ed.i < 0 ? 'Nowe ujęcie' : 'Edycja ujęcia „' + (shot?.name || '') + '”' }}<template v-if="gimbals.length > 1"> · {{ label(g) }}</template></b>
      <button type="button" class="iconbtn" aria-label="Zamknij bez zapisywania" title="Zamknij bez zapisywania (Esc)" @click="emit('close')"><Icon name="x" /></button>
    </div>

    <ol v-if="ed.i < 0" class="sed-steps">
      <li>Ustaw kadr: joystick, klik na mapie albo focus motor.</li>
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

    <div class="sed-pos">
      <template v-if="ed.i < 0">
        <span>Położenie: <b>{{ fmt(g.pose, g.zoom.seen ? g.zoom.pos : null) }}</b></span>
      </template>
      <template v-else-if="shot">
        <span>Położenie: <b :class="{ old: ed.pose }">{{ fmt(shot, shot.zoom) }}</b><template v-if="ed.pose"> → <b class="new">{{ fmt(ed.pose, ed.pose.zoom) }}</b></template></span>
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
</template>

<style scoped>
.sed { display: flex; flex-direction: column; gap: 12px; padding: 14px 16px; border: 1px dashed var(--accent); border-radius: 12px; background: color-mix(in srgb, var(--accent) 5%, transparent); }
.sed button { display: inline-flex; align-items: center; gap: 6px; }
.sed :deep(.icon) { width: 16px; height: 16px; flex: none; }
.sed-head { display: flex; align-items: center; gap: 10px; font-size: 14px; }
.sed-head .iconbtn { margin-left: auto; }
.sed-steps { margin: 0; padding-left: 20px; font-size: 13px; color: var(--muted); display: grid; gap: 2px; }
.sed-fields { display: flex; flex-wrap: wrap; gap: 10px 18px; }
.sed-fields label { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); }
.sed-fields input { width: 220px; }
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
