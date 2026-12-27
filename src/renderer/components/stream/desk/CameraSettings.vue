<script setup lang="ts">
import { computed, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import InfoTip from '@/components/common/InfoTip.vue'
import { api, settings } from '@/stores'

// Ustawienia kamery Blackmagic (np. Pocket 4K) przez ATEM — po USB albo po sieci (sterowanie kamerą jak w ATEM Software Control).
// Kamera = wejście ATEM, do którego jest podpięta (HDMI); w kamerze numer kamery (ATEM Camera ID) musi być taki sam.
// Kamera nie odsyła swoich ustawień, więc okno pamięta ostatnio wysłane wartości (settings.camCtl według wejścia).
// Numery parametrów — protokół sterowania kamerą Blackmagic (kategoria.parametr).
const props = defineProps<{ input: number, title?: string }>()
const emit = defineEmits<{ close: [] }>()
type Ctl = { iris?: number, iso?: number, kelvin?: number, tint?: number, shutter?: number, gain?: number }
const ctl = computed<Ctl>(() => settings.camCtl?.[props.input] || {})
const ISO = [100, 200, 400, 800, 1250, 1600, 3200, 6400, 12800, 25600]
const SHUTTER = [45, 90, 120, 144, 172.8, 180, 216, 270, 360]
const msg = ref<{ text: string, bad?: boolean } | null>(null)
let msgTimer: any

function remember(patch: Ctl) { settings.camCtl = { ...(settings.camCtl || {}), [props.input]: { ...ctl.value, ...patch } } }
// cat, param, typ (0 flagi/bez wartości, 2 int16, 3 int32, 128 liczba 0–1), wartości
async function send(what: string, cat: number, param: number, type: number, values: number[] = []) {
  const r: any = await api.atemRun?.('camera', { input: props.input, cat, param, type, values }).catch((e: any) => ({ error: e?.message || String(e) }))
  clearTimeout(msgTimer)
  msg.value = r?.error ? { text: what + ': ' + r.error, bad: true } : { text: 'Wysłano: ' + what }
  msgTimer = setTimeout(() => { msg.value = null }, 3000)
}
// suwaki: wysyłka po puszczeniu/zmianie, nie w trakcie przeciągania (każda wartość to polecenie przez ATEM)
const num = (e: Event) => +(e.target as HTMLInputElement).value
function iris(v: number) { remember({ iris: v }); send('przysłona', 0, 3, 128, [v]) }
function iso(v: number) { remember({ iso: v }); send('ISO ' + v, 1, 14, 3, [v]) }
function wb(k: number, t = ctl.value.tint ?? 0) { remember({ kelvin: k, tint: t }); send('balans bieli ' + k + ' K', 1, 2, 2, [k, t]) }
function shutter(a: number) { remember({ shutter: a }); send('migawka ' + String(a).replace('.', ',') + '°', 1, 12, 3, [Math.round(a * 100)]) }
const pct = (v: number | undefined) => v == null ? '—' : Math.round(v * 100) + '%'
</script>

<template>
  <Teleport to="body">
    <div class="overlay cs-overlay" @click.self="emit('close')" @keydown.esc.stop="emit('close')">
      <div class="modal cs" role="dialog" aria-modal="true" :aria-label="'Ustawienia kamery ' + input">
        <div class="modal-head">
          <h3>Kamera {{ input }}<template v-if="title"> · {{ title }}</template> <InfoTip>Przez ATEM (wejście {{ input }}). W kamerze: Ustawienia → Setup → numer kamery ATEM = {{ input }}. Kamera nie podaje swoich ustawień — widać ostatnio wysłane.</InfoTip></h3>
          <button class="iconbtn" aria-label="Zamknij" @click="emit('close')"><Icon name="x" /></button>
        </div>

        <div class="cs-grid">
          <span class="cs-lbl">Ostrość</span>
          <span class="cs-row"><button class="small" @click="send('autofocus', 0, 1, 0)"><Icon name="target" />Autofocus</button></span>

          <span class="cs-lbl">Przysłona <b>{{ pct(ctl.iris) }}</b></span>
          <span class="cs-row">
            <input type="range" min="0" max="1" step="0.01" :value="ctl.iris ?? 0.5" aria-label="Przysłona: w lewo ciemniej, w prawo jaśniej" title="W lewo — ciemniej (przymknięta), w prawo — jaśniej (otwarta)" @change="iris(num($event))">
            <button class="small" title="Kamera sama dobiera przysłonę (jednorazowo)" @click="send('auto przysłona', 0, 5, 0)">Auto</button>
          </span>

          <span class="cs-row cs-all">
            <label class="fld"><span>ISO</span><select :value="ctl.iso ?? ''" @change="iso(num($event))">
              <option value="" disabled>wybierz…</option>
              <option v-for="v in ISO" :key="v" :value="v">{{ v }}{{ v === 400 || v === 3200 ? ' (natywne)' : '' }}</option>
            </select></label>
          </span>

          <span class="cs-lbl">Balans bieli <b>{{ ctl.kelvin ? ctl.kelvin + ' K' : '—' }}</b></span>
          <span class="cs-row">
            <input type="range" min="2500" max="10000" step="100" :value="ctl.kelvin ?? 5600" aria-label="Balans bieli (kelwiny)" @change="wb(num($event))">
            <button class="small" title="Ustaw balans bieli na tym, co kamera widzi (biała kartka przed obiektywem)" @click="send('auto balans bieli', 1, 3, 0)">Auto</button>
          </span>
          <span class="cs-lbl">Odcień <b>{{ ctl.tint ?? 0 }}</b></span>
          <span class="cs-row"><input type="range" min="-50" max="50" step="1" :value="ctl.tint ?? 0" aria-label="Odcień (tint)" @change="wb(ctl.kelvin ?? 5600, num($event))"></span>

          <span class="cs-row cs-all">
            <label class="fld"><span>Migawka</span><select :value="ctl.shutter ?? ''" @change="shutter(num($event))">
              <option value="" disabled>wybierz…</option>
              <option v-for="v in SHUTTER" :key="v" :value="v">{{ String(v).replace('.', ',') }}°{{ v === 180 ? ' (standard)' : v === 172.8 ? ' (bez migotania przy 50 Hz, 24 kl./s)' : '' }}</option>
            </select></label>
          </span>
        </div>
        <p v-if="msg" class="cs-msg" :class="{ bad: msg.bad }" role="status">{{ msg.text }}</p>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.cs-overlay { z-index: 70; }
.cs { width: min(480px, 100%); display: flex; flex-direction: column; gap: 12px; }
.cs :deep(.icon) { width: 16px; height: 16px; }
.cs-hint { margin: 0; font-size: 12px; color: var(--muted); }
.cs-grid { display: grid; grid-template-columns: 140px 1fr; gap: 12px 14px; align-items: center; }
.cs-lbl { font-size: 13px; color: var(--muted); }
.cs-lbl b { color: var(--text); font-variant-numeric: tabular-nums; margin-left: 4px; }
.cs-all { grid-column: 1 / -1; }
.cs-row { display: flex; align-items: center; gap: 8px; }
.cs-row input[type=range] { flex: 1; accent-color: var(--accent); }
.cs-row button { display: inline-flex; align-items: center; gap: 6px; }
.cs-msg { margin: 0; font-size: 12px; color: #3ccf73; }
.cs-msg.bad { color: #ff8a8d; }
</style>
