<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import InfoTip from '@/components/common/InfoTip.vue'
import { api, settings } from '@/stores'
import { lyricsKey } from '@/services/lyricsFeed'
import { remote as remoteScreen } from '@/services/screenShare'
import { ENCODERS, bench, benchEncoder, gpuName, setDirect, studio, studioCanvas } from '@/services/studio'
import { useDesk } from '@/composables/stream/useStreamDesk'
import { ago } from '@/composables/stream/useProjectorList'

// Ustawienia nadawania: obraz i dźwięk, rzutnik i napisy, jakość — dostępne też przed połączeniem z YouTube.
const {
  liveOn, engine, studioDevices, devices, loadDevices, chooseCamera, chooseAudio, autoKbps, lyricsInfo,
  otherProjectors, pickedProjector, pickProjector, refreshProjectors, manualKey,
} = useDesk()
function chooseProjector(id: string) { if (id) pickProjector(id); else manualKey.value = true }
function direct(v: boolean) { settings.studioDirect = v; setDirect(v) }

// Zakładki zamiast jednej długiej listy: każda sprawa osobno, wybrana zakładka pamiętana.
const TABS = [['src', 'Kamera i dźwięk', 'camera'], ['proj', 'Rzutnik', 'monitor'], ['quality', 'Jakość', 'chart'], ['mode', 'Tryb', 'gear']] as const
const tab = computed({ get: () => settings.cfgTab || 'src', set: v => { settings.cfgTab = v } })

// Test karty graficznej: koduje prawdziwy obraz studia przez 4 s (bez wysyłania) — czy nadąży z tą jakością.
// Tylko przyciskiem — nic nie rusza samo przed transmisją. Gdy 1080p nie daje rady — od razu sprawdza 720p.
// v: 3 — test liczy też klatki „w drodze” przez koder, jak transmisja (wcześniejsze wyniki mówiły „nadąża”, gdy koder NVIDIA
// z opóźnieniem ~0,3 s w transmisji gubił klatki) — starsze wyniki pomijamy, trzeba sprawdzić ponownie
const gpu = ref<{ q: string, fps: number, lost: number, lost720?: number, error?: string, name?: string, enc?: string, v?: number, lat?: number } | null>(settings.gpuBench?.v === 3 ? settings.gpuBench : null)
async function testGpu() {
  if (bench.running || liveOn.value || engine.value !== 'studio') return
  const q = settings.streamQuality, fps = +settings.streamFps || 30, enc = settings.streamEncoder || 'native'
  const r = await benchEncoder(studioCanvas(), q, fps, 8000, enc)
  if (r.stopped) return // ruszyła transmisja — test bez wyniku
  const out = { v: 3, q, fps, enc, lost: r.lost, error: r.error, lost720: undefined as number | undefined, name: gpuName(), lat: (r as any).lat || 0 }
  if (q !== '720' && r.lost > 1 && !r.error) { const low = await benchEncoder(studioCanvas(), '720', fps, 8000, enc); if (low.stopped) return; out.lost720 = low.lost }
  gpu.value = out; settings.gpuBench = out
}
// Dwie karty (Intel + NVIDIA/AMD), a aplikacja działa na zintegrowanej — przycisk przełącza ją na mocniejszą.
const gpuInfo = ref<{ gpus: { vendor: string }[], high: boolean } | null>(null)
const strong = computed(() => gpuInfo.value?.gpus.find(x => x.vendor === 'NVIDIA' || x.vendor === 'AMD'))
const usedName = gpuName() // karta, na której naprawdę rysuje aplikacja (WebGL)
const onWeak = computed(() => !!strong.value && /intel|uhd|hd graphics|iris/i.test(usedName))
const gpuSet = ref(''), gpuErr = ref('')
async function useStrong() {
  gpuErr.value = ''
  const r = await api.gpuHigh?.()
  if (r?.error) { gpuErr.value = r.error; return }
  gpuSet.value = strong.value?.vendor || 'mocniejsza'
}
onMounted(async () => { gpuInfo.value = (await api.gpuInfo?.().catch(() => null)) || null })
const gpuStale = computed(() => !!gpu.value && (gpu.value.q !== settings.streamQuality || gpu.value.fps !== (+settings.streamFps || 30) || (gpu.value.enc || 'gpu') !== (settings.streamEncoder || 'native')))
const encHint = computed(() => ENCODERS.find(e => e[0] === (settings.streamEncoder || 'native'))?.[2] || '')
</script>

<template>
  <section id="desk-cfg" class="desk-ctrl desk-cfg" :class="{ folded: settings.cfgFolded }">
    <div class="desk-head">
      <button class="desk-fold" :aria-expanded="!settings.cfgFolded" :title="settings.cfgFolded ? 'Rozwiń' : 'Zwiń'" @click="settings.cfgFolded = !settings.cfgFolded"><Icon :name="settings.cfgFolded ? 'right' : 'down'" /></button>
      <h2 class="desk-fold-title" @click="settings.cfgFolded = !settings.cfgFolded">Ustawienia nadawania</h2>
      <span v-if="liveOn" class="st-pill wait" title="W trakcie transmisji część ustawień jest zablokowana">w trakcie</span>
    </div>
    <template v-if="!settings.cfgFolded">
      <div class="st-tabs" role="tablist" aria-label="Ustawienia nadawania">
        <button v-for="[id, name, icon] in TABS" :key="id" role="tab" :aria-selected="tab === id" :class="{ on: tab === id }" @click="tab = id"><Icon :name="icon" />{{ name }}</button>
      </div>
      <!-- tryb pracy -->
      <div v-if="tab === 'mode'" class="st-card">
        <div class="st-card-h"><span class="ic"><Icon name="gear" /></span><span><b>Tryb pracy</b><small>{{ engine === 'studio' ? 'Studio: sceny i nakładki składa aplikacja (karta graficzna).' : 'Prosty: sam obraz z ATEM z napisami.' }}</small></span></div>
        <div class="st-stack">
          <span class="st-lbl">Tryb</span>
          <div class="st-seg" role="group" aria-label="Tryb">
            <button :class="{ on: settings.streamEngine !== 'simple' }" :disabled="liveOn || studio.hardware === false" @click="settings.streamEngine = 'studio'">Studio</button>
            <button :class="{ on: settings.streamEngine === 'simple' }" :disabled="liveOn" @click="settings.streamEngine = 'simple'">Prosty</button>
          </div>
        </div>
        <div v-if="engine === 'studio'" class="st-stack">
          <span class="st-lbl">Układ pulpitu</span>
          <div class="st-seg" role="group" aria-label="Układ pulpitu">
            <button :class="{ on: settings.deskLayout === 'cols' }" title="Podgląd i wizja w kolumnie po lewej, reszta obok" @click="settings.deskLayout = 'cols'">Kolumna</button>
            <button :class="{ on: settings.deskLayout !== 'cols' }" title="Podgląd i wizja nad resztą" @click="settings.deskLayout = 'classic'">Klasyczny</button>
          </div>
        </div>
        <div v-if="engine === 'studio'" class="st-row">
          <span class="st-txt"><b>Od razu na wizję</b><small>Bez podglądu: kliknięcie sceny albo nakładki od razu zmienia obraz na YouTube.</small></span>
          <input :checked="studio.direct" class="sw" type="checkbox" aria-label="Od razu na wizję" @change="direct(($event.target as HTMLInputElement).checked)">
        </div>
      </div>
      <!-- obraz i dźwięk -->
      <div v-if="tab === 'src'" class="st-card">
        <div class="st-card-h"><span class="ic"><Icon name="camera" /></span><span><b>Kamera i dźwięk <InfoTip>Skąd idzie obraz (ATEM po USB) i dźwięk transmisji. Poziom dźwięku widać pod wizją.</InfoTip></b></span></div>
        <div class="st-grid2">
          <template v-if="engine === 'studio'">
            <label class="fld"><span>Kamera</span><select :value="settings.studioCamera" :disabled="liveOn" @change="chooseCamera(($event.target as HTMLSelectElement).value)"><option v-if="!studioDevices.video.length" value="">— brak —</option><option v-for="d in studioDevices.video" :key="d.deviceId" :value="d.label">{{ d.label || 'Kamera' }}</option></select></label>
            <label class="fld"><span>Dźwięk</span><select :value="settings.studioAudio" :disabled="liveOn" @change="chooseAudio(($event.target as HTMLSelectElement).value)"><option value="">bez dźwięku</option><option v-for="d in studioDevices.audio" :key="d.deviceId" :value="d.label">{{ d.label || 'Mikrofon' }}</option></select></label>
          </template>
          <template v-else>
            <label class="fld"><span>Obraz</span><select v-model="settings.streamVideo" :disabled="liveOn"><option v-if="!devices.video.length && !devices.screens.length" value="">— brak —</option><option v-for="d in devices.video" :key="d" :value="d">{{ d }}</option><optgroup v-if="devices.screens.length" label="Ekran (na próbę, bez ATEM)"><option v-for="d in devices.screens" :key="d.value" :value="d.value">{{ d.label }}</option></optgroup></select></label>
            <label class="fld"><span>Dźwięk</span><select v-model="settings.streamAudio" :disabled="liveOn"><option value="">bez dźwięku</option><option v-for="d in devices.audio" :key="d" :value="d">{{ d }}</option></select></label>
          </template>
        </div>
        <p v-if="liveOn" class="st-hint" style="padding-bottom:10px">Źródło dźwięku zmienisz w trakcie na pasku stanu nad podglądem.</p>
        <p v-if="engine === 'simple' && !devices.video.length && !String(settings.streamVideo).startsWith('screen:')" class="note bad">Nie widzę obrazu z ATEM — podłącz mikser po USB-C i <button class="linkbtn" @click="loadDevices">odśwież listę</button>.</p>
      </div>

      <!-- rzutnik i napisy -->
      <div v-if="tab === 'proj'" class="st-card">
        <div class="st-card-h"><span class="ic"><Icon name="monitor" /></span><span><b>Rzutnik i napisy <InfoTip>Skąd scena „Rzutnik” bierze obraz i skąd przychodzą napisy pieśni.</InfoTip></b></span></div>
        <div class="st-stack">
          <span class="st-lbl">Rzutnik jest</span>
          <div class="st-seg" role="group" aria-label="Gdzie jest rzutnik">
            <button :class="{ on: settings.streamLyrics === 'remote' }" @click="settings.streamLyrics = 'remote'">Inny laptop</button>
            <button :class="{ on: settings.streamLyrics === 'local' }" @click="settings.streamLyrics = 'local'">Ta aplikacja</button>
            <button :class="{ on: settings.streamLyrics === 'off' }" @click="settings.streamLyrics = 'off'">Brak</button>
          </div>
        </div>
        <div v-if="settings.streamLyrics !== 'off'" class="st-row">
          <span class="st-txt"><b>Napisy pieśni w dwóch liniach</b><small>Łączy krótkie wersy, żeby nie zasłaniały obrazu.</small></span>
          <input :checked="!settings.lyricsWhole" class="sw" type="checkbox" aria-label="Napisy pieśni w dwóch liniach" @change="settings.lyricsWhole = !($event.target as HTMLInputElement).checked">
        </div>
        <template v-if="settings.streamLyrics === 'remote'">
          <div class="st-stack">
            <div class="st-copy">
              <label class="fld st-grow"><span>Laptop z rzutnikiem</span><select :value="pickedProjector" style="flex:1;min-width:0" @change="chooseProjector(($event.target as HTMLSelectElement).value)">
                <option v-if="!otherProjectors.length" value="">— nie widzę rzutnika —</option>
                <option v-for="p in otherProjectors" :key="p.id" :value="p.id">{{ p.name }}{{ p.id === settings.deviceId ? ' (ten komputer)' : '' }} · {{ p.screen ? 'obraz i napisy' : 'napisy' }} · {{ ago(p.updated) }}</option>
                <option value="">Wklej adres ręcznie…</option>
              </select></label>
              <button class="small" title="Odśwież listę" aria-label="Odśwież listę rzutników" @click="refreshProjectors"><Icon name="refresh" /></button>
            </div>
            <!-- pole na adres: wybrane „Wklej adres ręcznie…” albo żaden rzutnik z listy nie jest wybrany -->
            <template v-if="manualKey || !pickedProjector">
              <span class="st-lbl">Napisy i obraz z rzutnika <InfoTip>To adres, przez który laptop przy rzutniku wysyła napisy pieśni (i obraz rzutnika). Na tamtym laptopie: Ustawienia aplikacji → Dla streamu → „Adres tego rzutnika” → Kopiuj. Zwykle nie trzeba — laptop sam pojawia się na liście powyżej.</InfoTip></span>
              <label class="fld"><span>Adres rzutnika</span><input v-model="settings.streamLyricsKey" class="desk-lyr" placeholder="Wklej adres skopiowany z laptopa przy rzutniku"></label>
            </template>
            <span v-if="!otherProjectors.length" class="st-hint">Na laptopie przy rzutniku: Ustawienia aplikacji → Dla streamu → włącz „Obraz rzutnika” albo „Napisy pieśni”.</span>
          </div>
          <div class="st-row">
            <span class="st-txt"><b>Obraz rzutnika</b><small>Scena „Rzutnik” pokazuje ekran laptopa z rzutnikiem.</small></span>
            <input v-model="settings.screenRemote" class="sw" type="checkbox" aria-label="Obraz rzutnika przez sieć">
          </div>
          <div v-if="settings.screenRemote" class="st-row sub">
            <span :class="['st-pill', remoteScreen.state === 'on' ? 'ok' : remoteScreen.error ? 'bad' : 'wait']">{{ !lyricsKey ? 'Wybierz laptop z rzutnikiem' : remoteScreen.state === 'on' ? 'Obraz dociera' : remoteScreen.error || remoteScreen.step || 'Łączę…' }}</span>
          </div>
        </template>
        <div v-else-if="settings.streamLyrics === 'local'" class="st-row">
          <span class="st-txt"><b>Obraz z Rzutnika w tej aplikacji</b><small>Gdy rzutnik i stream są na jednym komputerze (albo do testów).</small></span>
          <input v-model="settings.studioLocalProjector" class="sw" type="checkbox" aria-label="Obraz z Rzutnika w tej aplikacji">
        </div>
        <div class="st-row sub"><span class="st-txt"><small>Napisy: {{ lyricsInfo }}</small></span></div>
      </div>

      <!-- jakość -->
      <div v-if="tab === 'quality'" class="st-card">
        <div class="st-card-h"><span class="ic"><Icon name="chart" /></span><span><b>Jakość <InfoTip>Internet w kościele musi wysyłać ok. 1,5× przepływności (speedtest.net → „Upload”).</InfoTip></b></span></div>
        <div class="st-grid2">
          <label class="fld"><span>Rozdzielczość</span><select v-model="settings.streamQuality" :disabled="liveOn"><option value="1080">1080p</option><option value="720">720p (słabszy internet albo komputer)</option></select></label>
          <label class="fld" title="Tyle, ile wysyła ATEM: ATEM Software Control → Ustawienia → Standard wideo (np. 1080p50 → 50)"><span>Klatki na sekundę</span><select v-model.number="settings.streamFps" :disabled="liveOn"><option :value="25">25</option><option :value="30">30</option><option :value="50">50</option><option :value="60">60</option></select></label>
        </div>
        <div class="st-stack">
          <span class="st-lbl">Jakość wysyłania <InfoTip>YouTube zaleca dla 1080p 4,5–9 Mb/s. Klatki ustaw jak w ATEM. Przy „słabym sygnale” — zmniejsz.</InfoTip></span>
          <label class="fld"><span>Przepływność</span><select v-model.number="settings.streamKbps" :disabled="liveOn"><option :value="0">automatycznie ({{ (autoKbps / 1000).toLocaleString('pl') }} Mb/s)</option><option v-for="v in [3000, 4500, 6000, 8000, 10000, 12000]" :key="v" :value="v">{{ (v / 1000).toLocaleString('pl') }} Mb/s</option></select></label>
        </div>
        <div v-if="engine === 'studio'" class="st-row">
          <span class="st-txt"><b>Dopasuj do internetu</b><small>Gdy łącze zwalnia w trakcie, obraz robi się trochę mniej ostry, zamiast się zacinać. Nowe: wypróbuj najpierw na transmisji prywatnej.</small></span>
          <input v-model="settings.adaptKbps" class="sw" type="checkbox" aria-label="Dopasuj przepływność do internetu">
        </div>
        <div v-if="engine === 'studio'" class="st-row">
          <span class="st-txt"><b>Oszczędzaj laptop</b><small>Podgląd w aplikacji mniej płynny, obraz dla widzów bez zmian. Wyłączone: włącza się samo, gdy procesor jest zajęty.</small></span>
          <input v-model="settings.eco" class="sw" type="checkbox" aria-label="Oszczędzaj laptop">
        </div>
        <div v-if="engine === 'studio'" class="st-stack">
          <span class="st-lbl">Kodowanie obrazu <InfoTip>{{ encHint }} Po zmianie — „Sprawdź” poniżej pokaże, czy nadąża.</InfoTip></span>
          <label class="fld"><span>Koder</span><select :value="settings.streamEncoder || 'native'" :disabled="liveOn" @change="settings.streamEncoder = ($event.target as HTMLSelectElement).value; testGpu()">
            <option v-for="[id, name] in ENCODERS" :key="id" :value="id">{{ name }}</option>
          </select></label>
          <span v-if="!['gpu', 'native'].includes(settings.streamEncoder || 'native') && (+settings.streamFps || 30) > 30" class="st-hint st-warn">Koder FFmpeg przy {{ settings.streamFps }} kl./s: każda klatka 1080p jest kopiowana z karty do FFmpeg — laptop nie nadąża, klatki giną, a dźwięk (np. muzyka) potrafi zniknąć. Z FFmpeg ustaw 30 kl./s albo wybierz „Natywny, jak OBS”.</span>
        </div>
        <!-- czy karta graficzna nadąży z kodowaniem -->
        <div v-if="engine === 'studio'" class="st-gpu" :class="gpu && !gpuStale && !bench.running ? (gpu.lost > 3 ? 'bad' : gpu.lost > 1 ? 'warn' : 'ok') : ''">
          <span class="st-txt">
            <b>Karta graficzna</b><small v-if="gpu?.name" class="st-gpu-name">{{ gpu.name }}</small>
            <small v-if="onWeak" class="st-gpu-weak">Aplikacja działa na słabszej, zintegrowanej karcie Intel, a w komputerze jest {{ strong?.vendor }}. Przełącz — obraz będzie rysowany i kodowany na {{ strong?.vendor }} (jak w OBS).</small>
            <small v-if="gpuSet" class="st-gpu-weak">Ustawione: {{ gpuSet }}. Zadziała po ponownym uruchomieniu aplikacji.</small>
            <small v-if="gpuErr" class="st-gpu-weak">Nie udało się: {{ gpuErr }}</small>
            <small v-if="bench.running">Sprawdzam — 8 s kodowania obrazu studia. Najlepiej przy tym, co będzie w transmisji (scena, grająca muzyka).</small>
            <small v-else-if="!gpu">Sprawdź, czy ten komputer nadąży z kodowaniem obrazu w tej jakości.</small>
            <small v-else-if="gpuStale">Zmieniono jakość albo koder — sprawdź ponownie.</small>
            <small v-else-if="gpu.error">Nie udało się: {{ gpu.error }}</small>
            <small v-else-if="gpu.lost <= 1">{{ gpu.q }}p, {{ gpu.fps }} kl./s — nadąża ({{ gpu.lost.toLocaleString('pl') }}% pominiętych klatek<template v-if="gpu.lat">, koder oddaje klatkę po {{ gpu.lat }} ms</template>).</small>
            <small v-else>{{ gpu.q }}p, {{ gpu.fps }} kl./s — <b>nie nadąża</b>: {{ gpu.lost.toLocaleString('pl') }}% klatek trzeba by pominąć (szarpanie u widzów).<template v-if="gpu.lost720 != null"> W 720p: {{ gpu.lost720.toLocaleString('pl') }}%.</template></small>
          </span>
          <span class="st-gpu-act">
            <button v-if="onWeak && !gpuSet" class="primary small" :disabled="liveOn" @click="useStrong">Używaj karty {{ strong?.vendor }}</button>
            <button v-if="gpuSet" class="primary small" :disabled="liveOn" title="Zamyka i od razu otwiera aplikację" @click="api.restartApp?.()">Uruchom ponownie</button>
            <button v-if="gpu && !gpuStale && !bench.running && gpu.lost > 1 && settings.streamQuality !== '720' && gpu.lost720 != null && gpu.lost720 <= 1" class="primary small" :disabled="liveOn" @click="settings.streamQuality = '720'; testGpu()">Ustaw 720p</button>
            <button v-else-if="gpu && !gpuStale && !bench.running && gpu.lost > 1 && +settings.streamFps > 30" class="primary small" :disabled="liveOn" @click="settings.streamFps = 30; testGpu()">Ustaw 30 kl./s</button>
            <button class="small" :disabled="bench.running || liveOn" @click="testGpu"><Icon name="refresh" />{{ gpu ? 'Sprawdź ponownie' : 'Sprawdź' }}</button>
          </span>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.st-tabs { display: grid; grid-template-columns: repeat(2, 1fr); gap: 4px; margin: 4px 0 10px; padding: 4px; border-radius: 12px; background: var(--panel2); }
.st-tabs button { display: flex; align-items: center; justify-content: center; gap: 6px; min-width: 0; padding: 7px 8px; border: 0; border-radius: 9px; background: transparent; color: var(--muted); font-size: 13px; font-weight: 600; white-space: nowrap; }
.st-tabs button :deep(svg) { width: 15px; height: 15px; flex: none; }
.st-tabs button.on { background: var(--bg); color: var(--text); box-shadow: 0 1px 0 var(--line); }
.st-gpu { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin: 10px 0 4px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; }
.st-gpu .st-txt { flex: 1 1 200px; }
.st-gpu.ok { border-color: color-mix(in srgb, var(--ok, #2fbf71) 50%, var(--line)); }
.st-gpu.warn { border-color: #e5c33b; }
.st-gpu.bad { border-color: #e5484d; background: color-mix(in srgb, #e5484d 8%, transparent); }
.st-gpu-act { display: flex; gap: 6px; }
.st-gpu-name { opacity: 0.75; }
.st-gpu-weak { display: block; margin-top: 4px; color: #e5a93b; }
</style>
