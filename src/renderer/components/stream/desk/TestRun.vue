<script setup lang="ts">
import { onBeforeUnmount, reactive, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { api, settings } from '@/stores'
import { studio } from '@/services/studio'
import { cameraSignal } from '@/services/studio/camera'
import { check, gimbals, label } from '@/services/gimbal'
import { lyricsFeed } from '@/services/lyricsFeed'
import { recTarget, refreshDrives } from '@/services/studio/record'
import { useDesk } from '@/composables/stream/useStreamDesk'

// Próba przed nabożeństwem: 30 sekund, w których aplikacja patrzy na prawdziwy obraz, dźwięk i internet — a nie tylko na to,
// czy coś jest wybrane. Nic nie wysyła na YouTube.
const LEN = 30
const { yt, loadYt, kbps, battery, engine, liveOn } = useDesk()
interface Row { k: string, st: 'run' | 'ok' | 'mid' | 'bad', v: string }
const run = ref(false), left = ref(LEN), done = ref(false)
const rows = reactive<Row[]>([])
let timer = 0
const row = (k: string, v = 'sprawdzam…'): Row => { const r = reactive<Row>({ k, st: 'run', v }); rows.push(r); return r }
const set = (r: Row, st: Row['st'], v: string) => { r.st = st; r.v = v }
const mb = (k: number) => (k / 1000).toLocaleString('pl', { maximumFractionDigits: 1 }) + ' Mb/s'

async function start() {
  if (run.value || liveOn.value) return
  rows.splice(0); run.value = true; done.value = false; left.value = LEN
  const cam = row('Obraz'), snd = row('Dźwięk', 'powiedz coś do mikrofonu…'), net = row('Internet'), y = row('YouTube'), lyr = settings.streamLyrics === 'off' ? null : row('Napisy', 'pokaż na rzutniku slajd pieśni…')
  const gim = gimbals.map(g => ({ g, r: row(label(g)) })), rec = settings.recAuto ? row('Nagranie') : null, pow = row('Zasilanie')
  let ok = 0, black = 0, n = 0, peak = -100, clip = false
  const since = Date.now()
  timer = window.setInterval(() => {
    n++; left.value = Math.max(0, LEN - Math.floor((Date.now() - since) / 1000))
    const s = cameraSignal(); if (s === 'ok') ok++; else if (s === 'black') black++
    peak = Math.max(peak, studio.audioPeak); if (studio.clipAt > since) clip = true
    if (n % 2 === 0 && snd.st === 'run' && peak > -30) snd.v = 'słyszę, ' + Math.round(peak) + ' dB'
    if (lyr && lyricsFeed.tested > since) set(lyr, 'ok', 'tekst dotarł')
    if (left.value <= 0) finish()
  }, 500)
  function finish() {
    clearInterval(timer); timer = 0
    if (!settings.studioCamera && engine.value === 'studio') set(cam, 'bad', 'nie wybrano kamery')
    else if (ok === n) set(cam, 'ok', 'płynie bez przerw')
    else if (black > ok) set(cam, 'bad', 'czarny — włącz kamerę i sprawdź kabel HDMI')
    else if (!ok) set(cam, 'bad', 'nie ma obrazu — sprawdź kabel USB z ATEM')
    else set(cam, 'mid', 'znikał na ' + Math.round((n - ok) / 2) + ' s — sprawdź kable')
    if (!settings.studioAudio && engine.value === 'studio') set(snd, 'bad', 'nie wybrano mikrofonu')
    else if (peak < -50) set(snd, 'bad', 'cisza — sprawdź mikser i USB')
    else if (clip) set(snd, 'mid', 'za głośno — ścisz na mikserze')
    else if (peak < -24) set(snd, 'mid', 'cicho (' + Math.round(peak) + ' dB) — podgłośnij')
    else set(snd, 'ok', 'dobry poziom (' + Math.round(peak) + ' dB)')
    if (lyr && lyr.st === 'run') set(lyr, 'mid', 'nie przyszedł żaden tekst')
    for (const r of rows) if (r.st === 'run') set(r, 'mid', 'nie zdążyłem sprawdzić')
    run.value = false; done.value = true
  }
  set(pow, battery.value ? 'bad' : 'ok', battery.value ? 'na baterii — podłącz zasilacz' : 'zasilacz')
  if (rec) refreshDrives().then(() => { const t = recTarget(); if (!t) set(rec, 'mid', 'bez pendrive’a — nagranie na komputerze'); else set(rec, t.free < 10e9 ? 'mid' : 'ok', t.label + ': wolne ' + Math.round(t.free / 1e9) + ' GB') })
  loadYt().then(() => set(y, !yt.value.loggedIn ? 'bad' : yt.value.stream ? 'ok' : 'mid', !yt.value.loggedIn ? 'połącz konto kanału' : yt.value.stream ? yt.value.channel || 'połączony' : 'nie mam klucza transmisji'))
  for (const { g, r } of gim) (g.state === 'on' ? check(g) : Promise.resolve(false)).then(x => set(r, x ? (g.battery && g.battery.pct <= 30 ? 'mid' : 'ok') : 'bad', x ? 'odpowiada' + (g.battery ? ', bateria ' + g.battery.pct + '%' : '') : 'nie odpowiada'))
  const u = await api.netUpload?.().catch(() => null), need = kbps.value
  if (!u || u.error) set(net, 'mid', u?.error || 'nie udało się zmierzyć')
  else set(net, u.kbps < need * 1.1 ? 'bad' : u.kbps < need * 1.5 ? 'mid' : 'ok', 'wysyła ' + mb(u.kbps) + (u.kbps < need * 1.5 ? ' — transmisja potrzebuje ok. ' + mb(need * 1.5) : ''))
}
onBeforeUnmount(() => clearInterval(timer))
</script>

<template>
  <div class="tr">
    <button class="tr-go" :disabled="run || liveOn" @click="start"><Icon :name="done ? 'refresh' : 'check'" />{{ run ? 'Próba trwa, jeszcze ' + left + ' s' : done ? 'Powtórz próbę' : 'Zrób próbę (30 s)' }}</button>
    <ul v-if="rows.length" aria-live="polite"><li v-for="r in rows" :key="r.k" :class="r.st"><i></i><b>{{ r.k }}</b><span>{{ r.v }}</span></li></ul>
    <p v-if="done" class="tr-sum" :class="rows.some(r => r.st === 'bad') ? 'bad' : rows.some(r => r.st === 'mid') ? 'mid' : 'ok'">{{ rows.some(r => r.st === 'bad') ? 'Najpierw popraw czerwone punkty.' : rows.some(r => r.st === 'mid') ? 'Można zaczynać, ale sprawdź żółte punkty.' : 'Wszystko gotowe.' }}</p>
  </div>
</template>

<style scoped>
.tr { margin: 8px 0 12px; }
.tr-go { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 38px; font-weight: 700; }
.tr ul { display: grid; gap: 6px; margin: 10px 0; padding: 0; list-style: none; font-size: 13px; }
.tr li { display: grid; grid-template-columns: 10px 92px 1fr; gap: 10px; align-items: baseline; }
.tr li i { width: 9px; height: 9px; border-radius: 50%; background: var(--line); }
.tr li.ok i { background: #3ccf73; } .tr li.mid i { background: var(--accent); } .tr li.bad i { background: #e5484d; }
.tr li.run i { animation: tr-b 1s steps(2) infinite; } @keyframes tr-b { 50% { opacity: .2 } }
.tr li b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .tr li span { color: var(--muted); }
.tr-sum { margin: 0; font-weight: 700; } .tr-sum.ok { color: #3ccf73; } .tr-sum.mid { color: var(--accent); } .tr-sum.bad { color: #ff8a8d; }
@media (prefers-reduced-motion: reduce) { .tr li.run i { animation: none; } }
</style>
