<script setup lang="ts">
import { computed, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import InfoTip from '@/components/common/InfoTip.vue'
import { api } from '@/stores'
import { FOCUS, calState, calibrateFocus, clearFocusCal, focusCal, realignFocus, stopFocusCal, HOLD_MAX, HOLD_MIN, STEP_MAX, STEP_MIN, ZOOM, afMethod, setAfMethod, atemInput, autoFocusOn, afBlock, camSignal, camNow, camThere, label, motorName, motorsOf, setAtemInput, setAutoFocus, setTune, tune, type Gimbal } from '@/services/gimbal'
import { useAtem } from '@/composables/stream/useAtem'
import FocusCalManual from './FocusCalManual.vue'
import { diag, diagClear } from '@/services/diagLog'
import { diagReport, diagRun, testAfAny, testAtemAf, testAtemLens } from '@/services/camDiag'

// Ustawienia jednego gimbala w zakładkach: Ostrość (kamera, autofocus, kalibracja silnika F), Ruch (szybkość, płynność,
// joystick), Przyciski (skok −/+ i przytrzymanie) i Kamera (przysłona, ISO… — osobne okno).
const props = defineProps<{ g: Gimbal }>()
const emit = defineEmits<{ close: [], camera: [] }>()
const { atem } = useAtem()
const val = (e: Event) => +(e.target as HTMLInputElement).value
const inputs = computed(() => atem.value.connected ? atem.value.inputs.filter(x => x.camera).map(x => ({ id: x.id, name: x.id + ' · ' + x.name })) : [1, 2, 3, 4, 5, 6, 7, 8].map(id => ({ id, name: 'Wejście ' + id })))
const motors = computed(() => {
  const l = motorsOf(props.g)
  return l.length ? l.map(m => ({ addr: m.addr, name: motorName(m) })) : [{ addr: FOCUS, name: 'Focus' }, { addr: ZOOM, name: 'Zoom' }]
})
const stepOf = (addr: number) => addr === ZOOM ? tune(props.g).stepZ : tune(props.g).stepF
const setStep = (addr: number, v: number) => setTune(props.g, addr === ZOOM ? { stepZ: v } : { stepF: v })
const motorSeen = computed(() => !!props.g.motors[FOCUS]?.seen && !!props.g.motors[FOCUS]?.calibrated)
const cal = computed(() => focusCal(props.g))
const manual = ref(false)
const cs = computed(() => calState[props.g.key])
const calDate = computed(() => cal.value ? new Date(cal.value.at).toLocaleDateString('pl') : '')
const pct = (v: number) => (Math.round(v / 4095 * 1000) / 10).toString().replace('.', ',') + '%'

type Tab = 'focus' | 'move' | 'keys' | 'cam' | 'diag'
const tab = ref<Tab>('focus')
const TABS: [Tab, string, string][] = [['focus', 'Ostrość', 'target'], ['move', 'Ruch', 'gimbal'], ['keys', 'Przyciski − / +', 'gauge'], ['cam', 'Kamera', 'camera'], ['diag', 'Diagnostyka', 'chart']]

// stan kamery: jedna linia u góry zakładki „Ostrość”
const cam = computed(() => {
  const i = atemInput(props.g)
  if (camSignal.state === 'none') return { cls: 'bad', text: 'Brak obrazu z ATEM', sub: 'Podłącz mikser po USB — bez obrazu aplikacja nie wie, czy kamera działa.' }
  if (camNow(props.g)) return { cls: 'ok', text: 'Kamera podłączona', sub: 'Jest obraz na wizji' + (i ? ' (wejście ' + i + ')' : '') + '.' }
  if (camThere(props.g)) return { cls: 'ok', text: 'Kamera podłączona', sub: 'Teraz nie jest na wizji — autofocus kamery działa, silnikiem F nie.' }
  return { cls: 'warn', text: 'Nie widzę kamery', sub: i ? 'Włącz kamerę i daj ją raz na wizję ATEM (wejście ' + i + ').' : 'Wybierz wejście ATEM, na którym jest ta kamera.' }
})
const METHODS = computed(() => [
  { id: 'atem' as const, name: 'Kamera przez ATEM', desc: 'Kamera sama łapie ostrość (Blackmagic z obiektywem AF). Działa też, gdy kamera jest na podglądzie.', can: !!atemInput(props.g), need: 'Wybierz wejście ATEM' },
  { id: 'motor' as const, name: 'Silnik F', desc: 'Silnik kręci pierścieniem i szuka najostrzejszego obrazu w środku kadru. Kamera musi być na wizji.', can: motorSeen.value && !!cal.value, need: motorSeen.value ? 'Najpierw skalibruj silnik F (niżej)' : 'Silnik F nie jest podłączony' },
])
const block = computed(() => afBlock(props.g))

// diagnostyka: ostatnie wpisy dziennika i raport do skopiowania (wklej go w rozmowie) albo zapisania do pliku
const recent = computed(() => diag.log.slice(-40).reverse())
const hhmmss = (t: number) => new Date(t).toLocaleTimeString('pl')
const copied = ref('')
async function copyReport() {
  const txt = JSON.stringify(await diagReport(), null, 1)
  try { await navigator.clipboard.writeText(txt); copied.value = 'Skopiowano raport (' + Math.round(txt.length / 1024) + ' KB) — wklej go w rozmowie.' } catch { copied.value = 'Nie udało się skopiować — użyj „Zapisz do pliku”.' }
}
async function saveReport() {
  const txt = JSON.stringify(await diagReport(), null, 1)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([txt], { type: 'application/json' }))
  a.download = 'diagnostyka-kamery-' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.json'
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  copied.value = 'Zapisano plik ' + a.download
}

const probe = ref<{ busy: boolean, text: string, ok?: boolean }>({ busy: false, text: '' })
async function check() {
  probe.value = { busy: true, text: 'Sprawdzam…' }
  const r: any = await api.atemUsb?.('probe').catch((e: any) => ({ ok: false, error: String(e?.message || e) }))
  probe.value = { busy: false, ok: !!r?.ok, text: r?.ok ? 'Połączono: ' + (r.product || 'ATEM') : (r?.error || 'brak odpowiedzi') }
}
</script>

<template>
  <Teleport to="body">
    <div class="overlay ls-overlay" @click.self="emit('close')" @keydown.esc.stop="emit('close')">
      <div class="modal ls" role="dialog" aria-modal="true" :aria-label="'Ustawienia gimbala: ' + label(g)">
        <div class="modal-head">
          <h3>Ustawienia gimbala <span class="ls-name">{{ label(g) }}</span></h3>
          <button class="iconbtn" aria-label="Zamknij" @click="emit('close')"><Icon name="x" /></button>
        </div>
        <nav class="ls-tabs" role="tablist" aria-label="Działy ustawień">
          <button v-for="[id, name, icon] in TABS" :key="id" role="tab" :aria-selected="tab === id" :class="{ on: tab === id }" @click="tab = id"><Icon :name="icon" />{{ name }}</button>
        </nav>

        <!-- OSTROŚĆ -->
        <div v-if="tab === 'focus'" class="ls-body" role="tabpanel">
          <div class="ls-cam" :class="cam.cls">
            <i class="ls-dot"></i>
            <span class="ls-cam-txt"><b>{{ cam.text }}</b><small>{{ cam.sub }}</small></span>
            <label class="fld ls-in"><span>Wejście ATEM</span><select :value="atemInput(g)" @change="setAtemInput(g, val($event))">
                <option :value="0">nie wybrano</option>
                <option v-for="inp in inputs" :key="inp.id" :value="inp.id">{{ inp.name }}</option>
              </select>
            </label>
          </div>

          <h4>Autofocus</h4>
          <div class="ls-methods" role="radiogroup" aria-label="Czym robić autofocus">
            <button v-for="m in METHODS" :key="m.id" type="button" role="radio" class="ls-method" :class="{ on: afMethod(g) === m.id }" :aria-checked="afMethod(g) === m.id" :disabled="!m.can" @click="setAfMethod(g, m.id)">
              <span class="ls-radio"></span>
              <span class="ls-method-txt"><b>{{ m.name }}</b><small>{{ m.can ? m.desc : m.need }}</small></span>
            </button>
          </div>
          <label class="ls-switch">
            <span><b>Sam po każdym ujęciu <InfoTip>Rusza po dojechaniu do ujęcia, gdy kamera jest podłączona. Każde ujęcie może mieć własne ustawienie.</InfoTip></b></span>
            <input type="checkbox" class="sw" :checked="autoFocusOn(g)" :disabled="!afMethod(g)" @change="setAutoFocus(g, ($event.target as HTMLInputElement).checked)">
          </label>
          <p v-if="afMethod(g) && block" class="ls-note warn">Autofocus teraz nie zadziała: {{ block.charAt(0).toLowerCase() + block.slice(1) }}.</p>

          <template v-if="motorSeen || cal">
            <h4>Kalibracja silnika F <InfoTip>Pierścień obiektywu kręci się bez końca, więc koniec ostrości widać tylko w obrazie. Po kalibracji ta sama pozycja silnika to zawsze ta sama ostrość.</InfoTip></h4>
            <div class="ls-card">
              <div class="ls-cal-head">
                <span v-if="cal" class="ls-badge ok">Skalibrowany</span>
                <span v-else class="ls-badge warn">Nie skalibrowany — silnik F zablokowany</span>
                <small v-if="cal" class="ls-muted">zakres {{ cal.L }} j. · {{ cal.rate }} j./s · {{ calDate }}</small>
              </div>
              <div v-if="cs?.busy" class="ls-prog" role="progressbar" :aria-valuenow="cs.pct" aria-valuemin="0" aria-valuemax="100"><i :style="{ width: cs.pct + '%' }"></i></div>
              <p v-if="cs?.text" class="ls-note" :class="{ bad: cs.ok === false, ok: cs.ok && !cs.busy }" role="status">{{ cs.text }}</p>
              <FocusCalManual v-if="manual" :g="g" @done="manual = false" @cancel="manual = false" />
              <div v-else class="ls-btns">
                <template v-if="!cs?.busy">
                  <button class="primary small" title="Kręcisz silnikiem i mówisz, gdzie kończy się ostrość; potem odejmujesz zapas" @click="manual = true">{{ cal ? 'Kalibruj ręcznie od nowa' : 'Kalibruj ręcznie' }}</button>
                  <button class="small" :disabled="!camNow(g)" :title="camNow(g) ? 'Kamera na wizji, w kadrze coś z detalami. Trwa 1–2 min, ostrość na wizji pływa.' : 'Potrzebny obraz tej kamery na wizji'" @click="calibrateFocus(g)">Automatycznie z obrazu</button>
                  <button v-if="cal" class="small" title="Gdy ostrość z ujęć przestała się zgadzać: dociska obiektyw do końca i ustawia zakres od nowa" @click="realignFocus(g)">Wyrównaj</button>
                  <span class="ls-sp"></span>
                  <button v-if="cal" class="linkbtn ls-del" @click="clearFocusCal(g)">Usuń kalibrację</button>
                </template>
                <button v-else class="small" @click="stopFocusCal(g)">Przerwij</button>
              </div>
            </div>
            <p class="ls-hint">Nie kalibruj w trakcie transmisji.</p>
          </template>
        </div>

        <!-- RUCH -->
        <div v-else-if="tab === 'move'" class="ls-body" role="tabpanel">
          <div class="ls-grid">
            <span class="ls-lbl"><label for="ls-sx">Szybkość w bok (pan)</label> <InfoTip>Szybkość dotyczy pełnego wychylenia joysticka (także z telefonu). Z wciśniętym Shift kamera jedzie wolniej.</InfoTip></span>
            <span class="ls-row"><input id="ls-sx" type="range" min="5" max="100" step="5" :value="tune(g).speedX" @input="setTune(g, { speedX: val($event) })"><b class="ls-val">{{ tune(g).speedX }}%</b></span>
            <label class="ls-lbl" for="ls-sy">Szybkość w górę / dół (tilt)</label>
            <span class="ls-row"><input id="ls-sy" type="range" min="5" max="100" step="5" :value="tune(g).speedY" @input="setTune(g, { speedY: val($event) })"><b class="ls-val">{{ tune(g).speedY }}%</b></span>
            <label class="ls-lbl" for="ls-sm">Płynność ruszania i hamowania</label>
            <span class="ls-row"><input id="ls-sm" type="range" min="0" max="100" step="10" :value="tune(g).smooth" @input="setTune(g, { smooth: val($event) })"><b class="ls-val">{{ tune(g).smooth }}%</b></span>
            <span class="ls-lbl">Joystick</span>
            <span class="ls-seg" role="group" aria-label="Ruch joysticka">
              <button type="button" class="small" :class="{ on: tune(g).axis }" :aria-pressed="tune(g).axis" @click="setTune(g, { axis: true })">Jedna oś naraz</button>
              <button type="button" class="small" :class="{ on: !tune(g).axis }" :aria-pressed="!tune(g).axis" @click="setTune(g, { axis: false })">Także po skosie</button>
            </span>
          </div>
        </div>

        <!-- PRZYCISKI -->
        <div v-else-if="tab === 'keys'" class="ls-body" role="tabpanel">
          <div class="ls-grid">
            <template v-for="m in motors" :key="m.addr">
              <label class="ls-lbl" :for="'ls-st' + m.addr">{{ m.name }}: jedno kliknięcie</label>
              <span class="ls-row"><input :id="'ls-st' + m.addr" type="range" :min="STEP_MIN" :max="STEP_MAX" step="10" :value="stepOf(m.addr)" @input="setStep(m.addr, val($event))"><b class="ls-val">{{ pct(stepOf(m.addr)) }}</b></span>
            </template>
            <span class="ls-lbl"><label for="ls-hold">Przytrzymanie</label> <InfoTip>Kliknięcie przesuwa silnik o podaną część zakresu. Przytrzymanie jedzie płynnie, aż puścisz; liczba to czas przejazdu przez cały zakres.</InfoTip></span>
            <span class="ls-row"><input id="ls-hold" type="range" :min="HOLD_MIN" :max="HOLD_MAX" step="100" :value="tune(g).hold" @input="setTune(g, { hold: val($event) })"><b class="ls-val">{{ (4095 / tune(g).hold).toFixed(1).replace('.', ',') }} s</b></span>
          </div>
        </div>

        <!-- DIAGNOSTYKA -->
        <div v-else-if="tab === 'diag'" class="ls-body" role="tabpanel">
          <p class="ls-hint">Do testu z włączoną kamerą: daj ją na wizję ATEM, skieruj na coś z detalami i uruchom testy. Każdy mierzy obraz przed i po i zapisuje wynik. Na koniec skopiuj raport i wklej go w rozmowie.</p>
          <div class="ls-btns">
            <button class="small" :disabled="!!diagRun.busy" title="Wysyła autofocus przez ATEM i sprawdza, czy obraz się zmienił" @click="testAtemAf(g)">Test: autofocus ATEM</button>
            <button class="small" :disabled="!!diagRun.busy" title="Ustawia ostrość przez ATEM blisko i daleko, mierzy obraz, potem przywraca" @click="testAtemLens(g)">Test: ostrość ATEM</button>
            <button class="small" :disabled="!!diagRun.busy" title="Autofocus tak jak przycisk na pulpicie (wybraną metodą)" @click="testAfAny(g)">Test: autofocus z pulpitu</button>
          </div>
          <p v-if="diagRun.busy" class="ls-note" role="status">{{ diagRun.step || 'Testuję…' }}</p>
          <div class="ls-log" role="log" aria-label="Dziennik diagnostyczny">
            <p v-if="!recent.length" class="ls-muted">Dziennik jest pusty.</p>
            <p v-for="(e, i) in recent" :key="e.t + ':' + i" :class="'k-' + e.kind"><time>{{ hhmmss(e.t) }}</time>{{ e.msg }}</p>
          </div>
          <div class="ls-btns">
            <button class="primary small" @click="copyReport">Kopiuj raport</button>
            <button class="small" @click="saveReport">Zapisz do pliku</button>
            <span class="ls-sp"></span>
            <button class="linkbtn ls-del" @click="diagClear(); copied = ''">Wyczyść dziennik</button>
          </div>
          <p v-if="copied" class="ls-note ok" role="status">{{ copied }}</p>
        </div>

        <!-- KAMERA -->
        <div v-else class="ls-body" role="tabpanel">
          <button class="ls-big" :disabled="!atemInput(g)" @click="emit('camera')">
            <Icon name="camera" /><span><b>Obraz kamery</b><small>{{ atemInput(g) ? 'Przysłona, ISO, balans bieli, migawka — przez ATEM' : 'Najpierw wybierz wejście ATEM w zakładce „Ostrość”' }}</small></span><Icon name="right" />
          </button>
          <div class="ls-card ls-conn">
            <span class="ls-cam-txt"><b>{{ atem.connected ? 'ATEM ' + (atem.via === 'usb' ? 'po USB' : 'po sieci') : 'ATEM nie połączony' }}</b><small>{{ atem.connected ? (atem.model || '') : 'Po USB potrzebny jest zainstalowany ATEM Software Control (nie musi być włączony).' }}</small></span>
            <button class="small" :disabled="probe.busy" @click="check">Sprawdź</button>
          </div>
          <p v-if="probe.text" class="ls-note" :class="{ bad: probe.ok === false, ok: probe.ok }" role="status">{{ probe.text }}</p>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.ls-overlay { z-index: 70; }
.ls { width: min(620px, 100%); max-height: calc(100vh - 40px); display: flex; flex-direction: column; gap: 12px; overflow: auto; }
.ls :deep(.icon) { width: 16px; height: 16px; flex: none; }
.ls-name { color: var(--muted); font-weight: 500; margin-left: 4px; }
.ls-tabs { display: flex; gap: 4px; padding: 3px; border-radius: 10px; background: var(--panel2); }
.ls-tabs button { flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-height: 0; padding: 7px 6px; border: 0; border-radius: 8px; background: transparent; color: var(--muted); font-size: 13px; white-space: nowrap; }
.ls-tabs button:hover { color: var(--text); }
.ls-tabs button.on { background: var(--panel3, #333); color: var(--text); font-weight: 600; }
.ls-body { flex: none; display: flex; flex-direction: column; gap: 12px; min-height: 300px; }
.ls .ls-body h4 { margin: 2px 0 -4px; font-size: 13px; font-weight: 600; letter-spacing: 0; text-transform: none; color: var(--text); }

.ls-cam { display: flex; align-items: center; gap: 12px; padding: 10px 12px; border-radius: 12px; background: var(--panel2); }
.ls-dot { width: 10px; height: 10px; border-radius: 50%; flex: none; background: var(--muted); }
.ls-cam.ok .ls-dot { background: #3ccf73; box-shadow: 0 0 0 3px rgba(60, 207, 115, .2); }
.ls-cam.warn .ls-dot { background: #e5a93b; }
.ls-cam.bad .ls-dot { background: #e5484d; }
.ls-cam-txt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; font-size: 13px; }
.ls-cam-txt small { color: var(--muted); font-size: 12px; }
.ls .ls-in { display: flex; flex-direction: column; gap: 3px; margin: 0; font-size: 11.5px; color: var(--muted); }
.ls-in select { min-width: 150px; }

.ls-methods { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.ls-method { display: flex; align-items: flex-start; justify-content: flex-start; gap: 10px; font-weight: 400; min-height: 0; padding: 10px 12px; border: 1.5px solid var(--line); border-radius: 12px; background: transparent; text-align: left; color: var(--text); }
.ls-method:hover:not(:disabled) { border-color: color-mix(in srgb, var(--accent) 50%, var(--line)); }
.ls-method.on { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, transparent); }
.ls-method:disabled { opacity: .5; cursor: not-allowed; }
.ls-radio { width: 16px; height: 16px; margin-top: 1px; flex: none; border: 2px solid var(--muted); border-radius: 50%; }
.ls-method.on .ls-radio { border-color: var(--accent); background: radial-gradient(circle, var(--accent) 0 4px, transparent 5px); }
.ls-method-txt { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; font-size: 13px; text-align: left; }
.ls-method-txt small { color: var(--muted); font-size: 12px; line-height: 1.35; }

.ls .ls-switch { display: flex; align-items: center; gap: 12px; margin: 0; padding: 10px 12px; border-radius: 12px; background: var(--panel2); color: var(--text); cursor: pointer; }
.ls-switch > span { flex: 1; display: flex; flex-direction: column; gap: 2px; font-size: 13px; }
.ls-switch small { color: var(--muted); font-size: 12px; }

.ls-card { display: flex; flex-direction: column; gap: 10px; padding: 12px; border-radius: 12px; background: var(--panel2); }
.ls-cal-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.ls-badge { padding: 2px 9px; border-radius: 999px; font-size: 12px; font-weight: 600; }
.ls-badge.ok { background: rgba(60, 207, 115, .15); color: #3ccf73; }
.ls-badge.warn { background: rgba(229, 169, 59, .15); color: #e5a93b; }
.ls-btns { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.ls-sp { flex: 1; }
.ls-del { color: #ff8a8d; font-size: 12.5px; }
.ls-prog { height: 6px; border-radius: 999px; background: var(--panel3, #333); overflow: hidden; }
.ls-prog i { display: block; height: 100%; background: var(--accent); transition: width .3s; }

.ls-grid { display: grid; grid-template-columns: 200px 1fr; gap: 14px 16px; align-items: center; }
.ls-lbl { font-size: 13px; color: var(--muted); }
.ls-row { display: flex; align-items: center; gap: 10px; min-width: 0; }
.ls-row input[type=range] { flex: 1; min-width: 0; accent-color: var(--accent); }
.ls-val { min-width: 46px; text-align: right; font-size: 13px; font-variant-numeric: tabular-nums; }
.ls-seg { display: inline-flex; gap: 4px; }
.ls-seg button.on { border-color: var(--accent); color: var(--text); background: color-mix(in srgb, var(--accent) 16%, transparent); }

.ls-big { display: flex; align-items: center; gap: 12px; min-height: 0; padding: 12px 14px; border-radius: 12px; text-align: left; }
.ls-big > span { flex: 1; display: flex; flex-direction: column; gap: 2px; font-size: 13px; }
.ls-big small { color: var(--muted); font-size: 12px; }
.ls-conn { flex-direction: row; align-items: center; }

.ls-muted { color: var(--muted); font-size: 12px; }
.ls-log { height: 220px; overflow-y: auto; padding: 8px 10px; border-radius: 10px; background: var(--bg, #111); font-size: 12px; line-height: 1.45; }
.ls-log p { margin: 0 0 3px; }
.ls-log time { margin-right: 8px; color: var(--muted); font-variant-numeric: tabular-nums; }
.ls-log .k-wynik { color: #3ccf73; font-weight: 600; }
.ls-log .k-test { color: var(--text); }
.ls-log .k-obraz, .ls-log .k-ostrość { color: var(--muted); }
.ls-hint { margin: 0; font-size: 12px; color: var(--muted); line-height: 1.45; }
.ls-note { margin: 0; font-size: 12.5px; color: var(--text); }
.ls-note.ok { color: #3ccf73; }
.ls-note.bad { color: #ff8a8d; }
.ls-note.warn { color: #e5a93b; }
@media (max-width: 560px) { .ls-methods { grid-template-columns: 1fr; } .ls-grid { grid-template-columns: 1fr; gap: 6px; } }
</style>
