<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { settings } from '@/stores'
import InfoTip from '@/components/common/InfoTip.vue'
import { DELAY_MAX, setDelay, setGain, setLimit, setMonitor, setMonitorOut, setMonitorVol, studio } from '@/services/studio'
import SyncModal from './SyncModal.vue'
import { useDesk } from '@/composables/stream/useStreamDesk'

defineOptions({ inheritAttrs: false })
// Dźwięk transmisji pod wizją: duży miernik jak w mikserze (zielony do −18 dB, żółty do −6, czerwony do 0),
// kreska szczytu z ostatnich 1,5 s, napis PRZESTER (świeci 3 s po każdym przesterowaniu), źródło dźwięku
// i suwak wzmocnienia wejścia — działa także w trakcie transmisji.
const { studioDevices, chooseAudio } = useDesk()
// zapamiętany mikrofon, którego teraz nie ma (odłączony) — zostaje na liście, żeby było widać, czego brakuje
const missing = computed(() => !!settings.studioAudio && !studioDevices.value.audio.some(d => d.label === settings.studioAudio))
const FLOOR = -60
const pos = (db: number) => Math.max(0, Math.min(100, ((db - FLOOR) / -FLOOR) * 100))
const now = ref(Date.now())
const tick = setInterval(() => { now.value = Date.now() }, 250)
onBeforeUnmount(() => clearInterval(tick))
const clip = computed(() => now.value - studio.clipAt < 3000)
const level = computed(() => (clip.value ? 'clip' : studio.audioPeak > -6 ? 'hot' : studio.audioDb < -50 ? 'low' : 'ok'))
const status = computed(() => ({ clip: settings.audioLimit === false ? 'PRZESTER — ścisz' : 'za głośno — ścisz', hot: 'głośno', low: 'cisza', ok: 'dobrze' }[level.value]))
const MARKS = [-48, -36, -24, -18, -12, -6, 0]
// kanały L/P (gdy miernik stereo jeszcze nie ruszył — wspólny poziom)
const chans = ['L', 'P']
const ch = (i: number) => (studio.audioCh?.[i] ?? studio.audioDb)
const hold = (i: number) => (studio.audioCh?.[2 + i] ?? studio.audioPeak)
const zone = (db: number) => (db >= -6 ? 'red' : db >= -18 ? 'yellow' : '')

const gain = computed(() => settings.studioGain || 0)
const delay = computed(() => settings.audioDelay || 0), syncOpen = ref(false)
// odsłuch w słuchawkach: lista wyjść dźwięku (odświeżana po podłączeniu/odłączeniu)
const outs = ref<MediaDeviceInfo[]>([])
const loadOuts = async () => { try { outs.value = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audiooutput' && d.deviceId !== 'default' && d.deviceId !== 'communications') } catch { outs.value = [] } }
onMounted(() => { loadOuts(); navigator.mediaDevices?.addEventListener('devicechange', loadOuts) })
onBeforeUnmount(() => navigator.mediaDevices?.removeEventListener('devicechange', loadOuts))
const outMissing = computed(() => !!settings.monitorOut && !outs.value.some(d => d.label === settings.monitorOut))
const monVol = computed(() => Math.round((settings.monitorVol ?? 0.8) * 100))
// bez wyboru użytkownika: w układzie „kolumna” zwinięty (podgląd i wizja mieszczą się bez przewijania), w klasycznym rozwinięty
const folded = computed(() => settings.audioFolded ?? settings.deskLayout === 'cols')
</script>

<template>
  <SyncModal v-if="syncOpen" @close="syncOpen = false" />
  <div class="am" v-bind="$attrs" :class="['am-' + level, { 'am-fold': folded }]" role="group" aria-label="Dźwięk transmisji">
    <!-- zwinięty: sam wskaźnik, stan i odsłuch w jednym wierszu — więcej miejsca na podgląd i wizję -->
    <button type="button" class="am-tog" :aria-expanded="!folded" :title="folded ? 'Rozwiń dźwięk (mikrofon, wzmocnienie, słuchawki)' : 'Zwiń dźwięk do jednego wiersza — więcej miejsca na podgląd i wizję'" @click="settings.audioFolded = !folded"><Icon :name="folded ? 'down' : 'up'" /></button>
    <label class="am-src" title="Źródło dźwięku — zmiana także w trakcie transmisji, bez przerwy"><Icon name="volume" />
      <select :value="settings.studioAudio" aria-label="Źródło dźwięku (mikrofon)" @change="chooseAudio(($event.target as HTMLSelectElement).value)">
        <option value="">bez mikrofonu (tylko muzyka)</option>
        <option v-if="missing" :value="settings.studioAudio">{{ settings.studioAudio }} (niepodłączony)</option>
        <option v-for="d in studioDevices.audio" :key="d.deviceId" :value="d.label">{{ d.label || 'Mikrofon' }}</option>
      </select></label>
    <div class="am-bar" role="meter" :aria-valuenow="Math.round(studio.audioDb)" aria-valuemin="-60" aria-valuemax="0" aria-label="Poziom dźwięku w dB" title="Cały dźwięk transmisji: mikrofon i muzyka razem — lewy i prawy kanał">
      <div v-for="(c, i) in chans" :key="c" class="am-ch">
        <span class="am-l">{{ c }}</span>
        <div class="am-track">
          <i class="am-zones"></i>
          <i class="am-fill" :style="{ clipPath: 'inset(0 ' + (100 - pos(ch(i))) + '% 0 0)' }"></i>
          <i class="am-peak" :class="zone(hold(i))" :style="{ left: pos(hold(i)) + '%' }"></i>
        </div>
        <b class="am-db">{{ hold(i) > -60 ? Math.round(hold(i)) : '−∞' }}</b>
      </div>
      <div class="am-scale" aria-hidden="true"><span v-for="m in MARKS" :key="m" :style="{ left: pos(m) + '%' }">{{ m }}</span></div>
    </div>
    <b class="am-state">{{ status }}</b>
    <label class="am-gain" title="Wzmocnienie dźwięku z miksera. Przester — przesuń w lewo (lepiej ściszyć na mikserze). Za cicho — w prawo.">
      <span>Wzmocnienie <em>{{ gain > 0 ? '+' : '' }}{{ gain }} dB</em></span>
      <input type="range" min="-24" max="24" step="1" :value="gain" aria-label="Wzmocnienie dźwięku w dB" @input="setGain(+($event.target as HTMLInputElement).value)" @dblclick="setGain(0)">
    </label>
    <div class="am-extra">
      <label class="am-delay"><span>Dźwięk względem obrazu <em>{{ delay > 0 ? '+' : '' }}{{ delay }} ms</em> <InfoTip>W prawo: głos później (gdy usta spóźniają się za głosem). W lewo: głos wcześniej (gdy głos spóźnia się za ustami). „Zmierz” ustawi to samo, z pomocą telefonu. Nagranie samej kamery umie tylko opóźnić głos.</InfoTip></span>
        <input type="range" :min="-DELAY_MAX" :max="DELAY_MAX" step="10" :value="delay" aria-label="Dźwięk względem obrazu w milisekundach" title="Dwuklik — zero" @input="setDelay(+($event.target as HTMLInputElement).value)" @dblclick="setDelay(0)"></label>
      <button type="button" class="small am-sync" title="Telefon błyska i pika przed kamerą, aplikacja mierzy różnicę i sama ustawia suwak" @click="syncOpen = true">Zmierz</button>
      <label class="am-lim" title="Nagły krzyk albo oklaski nie trzeszczą u widzów. Cichszych miejsc nie zmienia."><input type="checkbox" :checked="settings.audioLimit !== false" @change="setLimit(($event.target as HTMLInputElement).checked)"> Ogranicznik</label>
    </div>
    <div class="am-mon" :class="{ on: studio.monitor }" role="group" aria-label="Odsłuch">
      <button type="button" class="am-mon-btn" :aria-pressed="studio.monitor" title="Odsłuch — słyszysz w słuchawkach dokładnie to, co idzie na stream (mikser, muzyka, filmy). Nie zmienia dźwięku transmisji." @click="setMonitor(!studio.monitor)"><Icon name="headphones" /><span class="am-mon-t">{{ studio.monitor ? 'Odsłuch włączony' : 'Odsłuch' }}</span></button>
      <span class="am-mon-l">Wyjście</span>
      <select :value="settings.monitorOut || ''" aria-label="Wyjście odsłuchu (słuchawki)" title="Gdzie grać odsłuch — wybierz słuchawki" @change="setMonitorOut(($event.target as HTMLSelectElement).value)">
        <option value="">domyślne wyjście</option>
        <option v-if="outMissing" :value="settings.monitorOut">{{ settings.monitorOut }} (niepodłączone)</option>
        <option v-for="d in outs" :key="d.deviceId" :value="d.label">{{ d.label || 'Wyjście dźwięku' }}</option>
      </select>
      <input type="range" min="0" max="100" step="1" :value="monVol" :aria-label="'Głośność odsłuchu ' + monVol + '%'" :title="'Głośność odsłuchu: ' + monVol + '%'" @input="setMonitorVol(+($event.target as HTMLInputElement).value / 100)">
    </div>
  </div>
</template>

<style scoped>
.am { display: grid; grid-template-columns: 1fr auto auto; grid-template-areas: 'src state tog' 'bar bar bar' 'gain gain gain' 'ext ext ext' 'mon mon mon'; align-items: center; gap: 4px 10px; margin-top: 10px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 12px; background: var(--panel2); }
.am-src { grid-area: src; display: flex; align-items: center; gap: 6px; min-width: 0; font-size: 12px; color: var(--muted); }
.am-src select { flex: 1; min-width: 0; padding: 3px 6px; border: 1px solid var(--line); border-radius: 7px; background: var(--bg); color: var(--text); font-size: 12px; font-weight: 600; }
.am-bar { grid-area: bar; min-width: 0; display: grid; gap: 4px; padding-top: 2px; }
.am-ch { display: grid; grid-template-columns: 14px 1fr 30px; align-items: center; gap: 8px; }
.am-l { font-size: 10px; font-weight: 800; color: var(--muted); text-align: center; }
.am-db { font-size: 11px; font-weight: 700; color: var(--muted); text-align: right; font-variant-numeric: tabular-nums; }
/* jak w mikserze: segmenty (diody), strefy kolorów zawsze widoczne przygaszone, zapalone do poziomu;
   −60…−18 zielony, −18…−6 żółty, −6…0 czerwony */
.am-track { position: relative; height: 12px; border-radius: 3px; background: color-mix(in srgb, #000 35%, var(--bg)); box-shadow: inset 0 1px 2px rgba(0, 0, 0, .45); overflow: hidden;
  --seg: repeating-linear-gradient(90deg, #000 0 calc(100% / 48 - 2px), transparent calc(100% / 48 - 2px) calc(100% / 48)); }
.am-zones, .am-fill { position: absolute; inset: 2px; border-radius: 1px; -webkit-mask: var(--seg); mask: var(--seg);
  background: linear-gradient(90deg, #22c55e 0 70%, #facc15 70% 90%, #ef4444 90% 100%); }
.am-zones { opacity: .16; }
.am-fill { filter: drop-shadow(0 0 3px rgba(34, 197, 94, .55)) saturate(1.15); transition: clip-path 70ms linear; }
.am-peak { position: absolute; top: 2px; bottom: 2px; width: 3px; margin-left: -2px; border-radius: 1px; background: #86efac; box-shadow: 0 0 6px #22c55e; transition: left 120ms linear; }
.am-peak.yellow { background: #fde047; box-shadow: 0 0 6px #facc15; }
.am-peak.red { background: #fca5a5; box-shadow: 0 0 6px #ef4444; }
.am-scale { position: relative; height: 13px; margin: 0 38px 0 22px; font-size: 10px; color: var(--muted); font-variant-numeric: tabular-nums; }
.am-scale span { position: absolute; top: 0; transform: translateX(-50%); }
.am-scale span:last-child { transform: translateX(-100%); }
.am-state { grid-area: state; min-width: 92px; padding: 4px 8px; border-radius: 6px; font-size: 12px; text-align: center; background: color-mix(in srgb, #2fbf71 18%, transparent); color: #2fbf71; }
.am-hot .am-state { background: color-mix(in srgb, #e5c33b 20%, transparent); color: #d9a400; }
.am-low .am-state { background: color-mix(in srgb, var(--text) 8%, transparent); color: var(--muted); }
.am-clip { border-color: #e5484d; box-shadow: 0 0 0 1px #e5484d inset; }
.am-clip .am-state { background: #e5484d; color: #fff; animation: am-blink 0.6s steps(2) infinite; }
@keyframes am-blink { 50% { opacity: 0.55; } }
@media (prefers-reduced-motion: reduce) { .am-clip .am-state { animation: none; } .am-fill, .am-peak { transition: none; } }
.am-gain { grid-area: gain; display: flex; align-items: center; gap: 10px; font-size: 12px; color: var(--muted); }
.am-gain em { color: var(--text); font-style: normal; font-variant-numeric: tabular-nums; }
.am-gain input { flex: 1; min-width: 0; accent-color: var(--accent); }
.am-mon { grid-area: mon; display: flex; align-items: center; gap: 8px; padding-top: 6px; margin-top: 2px; border-top: 1px solid var(--line); font-size: 12px; }
.am-mon-btn { display: inline-flex; align-items: center; gap: 6px; flex: none; padding: 4px 10px; border: 1px solid var(--line); border-radius: 999px; background: var(--bg); color: var(--text); font-size: 12px; font-weight: 700; cursor: pointer; }
.am-mon-btn :deep(svg) { width: 15px; height: 15px; }
.am-mon.on .am-mon-btn { background: #2f9e6b; border-color: #2f9e6b; color: #fff; }
.am-mon select { flex: 1; min-width: 0; padding: 3px 6px; border: 1px solid var(--line); border-radius: 7px; background: var(--bg); color: var(--text); font-size: 12px; }
.am-mon-l { flex: none; margin-left: 4px; color: var(--muted); }
/* listy wyboru widać jak listy: własne tło i ramka, szerokość na nazwę (na całą szerokość wyglądały jak zwykły napis) */
.am-src select, .am-mon select { flex: 0 1 300px; height: 30px; padding: 0 10px; border: 1px solid color-mix(in srgb, var(--text) 22%, transparent) !important; border-radius: 9px; background-color: var(--panel3) !important; text-overflow: ellipsis; cursor: pointer; }
.am-src select:hover, .am-mon select:hover { border-color: color-mix(in srgb, var(--text) 45%, transparent) !important; }
.am-mon input { margin-left: auto; width: 90px; flex: none; accent-color: #2f9e6b; }
.am-tog { grid-area: tog; display: grid; place-items: center; width: 26px; height: 26px; padding: 0; border: 1px solid var(--line); border-radius: 7px; background: var(--bg); color: var(--muted); cursor: pointer; }
.am-tog :deep(svg) { width: 15px; height: 15px; }
.am-tog:hover { color: var(--text); }
.am-fold { grid-template-columns: 1fr auto auto auto; grid-template-areas: 'bar state mon tog'; padding: 5px 8px; margin-top: 6px; }
.am-fold .am-src, .am-fold .am-scale, .am-fold .am-gain, .am-fold .am-extra, .am-fold .am-mon select, .am-fold .am-mon-l, .am-fold .am-mon input, .am-fold .am-mon-t { display: none; }
.am-fold .am-bar { gap: 2px; padding: 0; }
.am-fold .am-track { height: 7px; }
.am-fold .am-ch { grid-template-columns: 10px 1fr 24px; gap: 5px; }
.am-fold .am-state { min-width: 0; padding: 3px 8px; }
.am-fold .am-mon { padding: 0; margin: 0; border: 0; }
.am-fold .am-mon-btn { padding: 4px 7px; }
.am-sync { flex: none; }
.am-extra { grid-area: ext; display: flex; flex-wrap: wrap; align-items: center; gap: 14px; font-size: 12px; color: var(--muted); }
.am-delay { flex: 1 1 260px; display: flex; align-items: center; gap: 10px; min-width: 0; }
.am-delay em { color: var(--text); font-style: normal; font-variant-numeric: tabular-nums; }
.am-delay input { flex: 1; min-width: 60px; accent-color: var(--accent); }
.am-lim { display: inline-flex; align-items: center; gap: 6px; flex: none; color: var(--text); }
</style>
