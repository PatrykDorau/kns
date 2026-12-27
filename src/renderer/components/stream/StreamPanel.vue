<script setup lang="ts">
import { computed, markRaw, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Icon from '@/components/common/Icon.vue'
import InfoTip from '@/components/common/InfoTip.vue'
import SyncButton from '@/components/common/SyncButton.vue'
import Brand from '@/components/common/Brand.vue'
import Countdown from '@/components/display/Countdown.vue'
import StreamDesk from '@/components/stream/StreamDesk.vue'
import { reconnectCamera, studio } from '@/services/studio'
import { camView, newCamKey, setTally, startCamView } from '@/services/camView'
import qrcode from 'qrcode-generator'
import { api, cameraLock, cloud, servicePlace, serviceTime, nearestService, now, prettyDate, role, services, settings, songs, sortedServices, uid, today, DEFAULT_TIME } from '@/stores'
import { addMinutes, categoryName } from '@web/services/church'

// Stream: podgląd wszystkich kamer podłączonych do komputera i dane nabożeństwa pod ręką.
const cams = ref([]) // { id, label, stream | error }
const status = ref('Szukam kamer…')
const focusId = ref(null)
const serviceId = ref(nearestService.value?.id ?? null)
const service = computed(() => services.value.find(s => s.id === serviceId.value) || null)
const copied = ref('')
// dane nabożeństwa w prawej kolumnie pulpitu — zwijane (zapamiętane)
const showInfo = computed({ get: () => !settings.svcFolded, set: v => { settings.svcFolded = !v } })

// Układy kamer. Główna kamera (do układów „duża + małe” i „jedna”) to kliknięta albo pierwsza.
const LAYOUTS = [['grid', 'grid', 'Siatka'], ['big', 'layoutBig', 'Duża + małe'], ['row', 'layoutRow', 'Obok siebie'], ['column', 'layoutColumn', 'Jedna pod drugą'], ['one', 'layoutOne', 'Tylko jedna']]
const mainId = computed(() => (cams.value.some(c => c.id === focusId.value) ? focusId.value : cams.value[0]?.id))
const shown = computed(() => {
  if (settings.camLayout === 'one') return cams.value.filter(c => c.id === mainId.value)
  if (settings.camLayout === 'big') return [...cams.value].sort((a, b) => Number(b.id === mainId.value) - Number(a.id === mainId.value))
  return cams.value
})
const cols = computed(() => Math.ceil(Math.sqrt(shown.value.length || 1)))
let before = null // układ sprzed powiększenia kamery kliknięciem
function clickCam(cam) {
  const zoomed = settings.camLayout === 'big' || settings.camLayout === 'one'
  if (!zoomed) { before = settings.camLayout; focusId.value = cam.id; settings.camLayout = 'big'; return }
  if (cam.id !== mainId.value) { focusId.value = cam.id; return }
  if (before) { settings.camLayout = before; before = null }
}
function setLayout(id) { settings.camLayout = id; before = null }


// Sygnały dla kamerzysty: jego telefon (ze słuchawką) ma otwarty ekran „Kamera” w aplikacji na telefon
// (przez internet) albo stronę z tego komputera (ta sama sieć) i dostaje sygnał dźwiękowy przy każdej zmianie stanu.
const CUES = [['live', 'NA WIZJI', '1', 'wizja'], ['ready', 'PRZYGOTUJ SIĘ', '2', 'uwaga'], ['off', 'POZA WIZJĄ', '3', 'poza']]
const cueUrl = ref('')
const cueError = ref('')
const cueClients = ref(0)
const cueRemote = ref({ phones: 0, got: 0, error: '' })
// Strona w sieci lokalnej nie potwierdza odbioru — jej telefony liczą się jako „mają sygnał”.
const phones = computed(() => cueRemote.value.phones + cueClients.value)
const got = computed(() => cueRemote.value.got + cueClients.value)
const cuePushed = ref(null) // ostatnia wysyłka sygnału jako powiadomienia: { sent } albo { error }
const quota = ref(null) // { used, limit, left } — darmowy limit wiadomości ntfy na dziś
const cueState = ref('off')
let offCue = null
// announce — zmiana przez operatora (telefony dostają ciche „poza wizją”); przy otwarciu Streamu bez wysyłania
async function applyCue(announce = true) {
  if (!settings.cueToken) settings.cueToken = uid()
  const res = await api.setCue(settings.cue, settings.cueToken, announce)
  cueUrl.value = res.url || ''
  cueError.value = res.error || ''
  cueState.value = 'off'
  cueRemote.value = { phones: 0, got: 0, error: '' }
}
// Samoczynny sygnał z ATEM przychodzi przy każdym cięciu, a ntfy ma dzienny limit (250 na łącze, liczą się też potwierdzenia).
// Ekran kamerzysty i telefony w tej samej sieci dostają go od razu. Przez internet idzie tylko stan, który utrzymał się 2 s,
// tylko gdy słucha tam jakiś telefon i zostaje zapas na sygnały ręczne. Powiadomień push nie wysyła wcale.
const AUTO_KEEP = 80
let autoTimer = 0, netState = 'off'
const autoSaving = computed(() => quota.value?.left != null && quota.value.left <= AUTO_KEEP)
function autoCue(state) {
  if (!settings.cue) return
  cueState.value = state
  api.sendCue(state, 'local')
  clearTimeout(autoTimer)
  autoTimer = window.setTimeout(() => {
    const next = autoSaving.value ? 'off' : state // po limicie telefon nie może zostać na „NA WIZJI”
    if (!settings.cue || next === netState || !cueRemote.value.phones) return
    netState = next; api.sendCue(next, 'net')
  }, 2000)
}
async function sendCue(state) {
  if (!settings.cue) return
  clearTimeout(autoTimer); netState = state
  cueState.value = state
  setTally(state)
  // równolegle: ntfy (proces główny) i powiadomienie na telefony zapisane na sygnały (baza → /api/push)
  cloud?.cuePush?.(state).then(r => { cuePushed.value = r?.error ? { error: r.error } : { sent: r?.sent || 0 } })
  await api.sendCue(state)
}
function onCueKey(e) {
  if (e.target.closest?.('input, textarea, select') || e.ctrlKey || e.altKey || e.metaKey) return
  const hit = CUES.find(c => c[2] === e.key)
  if (hit && settings.cue) { e.preventDefault(); sendCue(hit[0]) }
}

const stop = cam => cam.stream?.getTracks().forEach(t => t.stop())
let retryTimer = 0
watch(cameraLock, () => refresh())
// Podgląd kamer na tej stronie jest tylko dla trybu prostego. W Studio kamerę otwiera services/studio/camera.ts —
// druga, równoległa pętla otwierania tego samego urządzenia przeszkadzała mu (Windows: kamera „w użyciu”, a obrazu brak).
const usesPreview = computed(() => settings.streamEngine === 'simple' || studio.hardware === false)
watch(usesPreview, () => refresh())
const anyBusy = computed(() => cams.value.some(c => c.busy))

async function refresh() {
  if (cameraLock.value) { for (const c of cams.value) stop(c); cams.value = []; status.value = 'Obraz z ATEM idzie teraz w transmisji — podgląd tego, co widzą widzowie, jest w pulpicie u góry.'; return }
  if (!usesPreview.value) {
    clearTimeout(retryTimer)
    for (const c of cams.value) stop(c)
    cams.value = []; status.value = ''
    return
  }
  try {
    // Bez jednorazowej zgody na kamerę system nie podaje nazw urządzeń.
    if (!cams.value.some(c => c.stream)) (await navigator.mediaDevices.getUserMedia({ video: true })).getTracks().forEach(t => t.stop())
  } catch { /* brak kamer albo brak zgody — lista poniżej to pokaże */ }
  const devices = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput' && (!d.label || d.label !== settings.multiviewDevice))
  for (const cam of cams.value) if (!devices.some(d => d.deviceId === cam.id)) stop(cam)
  const next = []
  for (const [i, d] of devices.entries()) {
    let cam = cams.value.find(c => c.id === d.deviceId && c.stream)
    if (!cam) {
      const label = d.label || `Kamera ${i + 1}`
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: d.deviceId }, width: { ideal: 1280 } } })
        cam = { id: d.deviceId, label, stream: markRaw(stream) }
      } catch (e) {
        // NotReadableError: urządzenie trzyma inny program — Windows daje obraz tylko jednemu.
        // AbortError (Timeout starting video source): urządzenie nie odpowiada — zawiesiło się, pomaga ponowne podłączenie.
        const stuck = e?.name === 'AbortError', busy = stuck || ['NotReadableError', 'TrackStartError'].includes(e?.name)
        cam = { id: d.deviceId, label, busy, error: stuck ? 'Kamera nie odpowiada — jeśli to potrwa, wyłącz i włącz ATEM. Spróbuję ponownie sam.' : busy ? 'Kamera zajęta przez inny program (np. Discord). Spróbuję ponownie sam.' : 'Brak obrazu z tej kamery.' }
      }
    }
    next.push(cam)
  }
  cams.value = next
  // Zajęta kamera: co 10 s kolejna próba — gdy drugi program ją zwolni, obraz pojawi się sam.
  clearTimeout(retryTimer)
  if (next.some(c => c.busy)) retryTimer = window.setTimeout(refresh, 10000)
  status.value = next.length ? '' : 'Nie znaleziono żadnej kamery. Podłącz kamerę — pojawi się tu sama.'
}

const attach = (el, cam) => { if (el && cam.stream && el.srcObject !== cam.stream) el.srcObject = cam.stream }

async function copy(name, text) {
  await navigator.clipboard.writeText(text)
  copied.value = name
  setTimeout(() => { if (copied.value === name) copied.value = '' }, 1500)
}

const fields = computed(() => {
  const s = service.value
  if (!s) return []
  const list = s.songs.map((e, i) => `${i + 1}. ${e.title}${e.number ? ` (nr ${e.number})` : ''}`).join('\n')
  return [
    ['Godzina i miejsce', serviceTime(s) + ', ' + servicePlace(s)],
    ['Tytuł kazania', s.sermonTitle], ['Fragment', s.passage], ['Mówca', s.speaker],
    ['Skład zespołu', s.band], ['Dodatkowe informacje', s.notes], ['Pieśni', list],
  ].filter(([, value]) => value && value.trim())
})

// Program nabożeństwa; w dniu nabożeństwa zaznaczony jest punkt, który właśnie trwa.
const program = computed(() => {
  const s = service.value
  if (!s?.program?.length) return []
  const list = [...s.program].sort((a, b) => a.offset - b.offset).map(p => {
    const time = addMinutes(s.time || DEFAULT_TIME, p.offset)
    const sermon = p.category === 'kazanie' ? [p.title || s.sermonTitle, s.passage].filter(Boolean).join(', ') : p.title
    return { key: p.key, time, now: false, done: false, name: categoryName(p), detail: [sermon, p.person || (p.category === 'kazanie' ? s.speaker : '')].filter(Boolean).join(' — ') }
  })
  if (s.date === today()) {
    const t = new Date(now.value).toTimeString().slice(0, 5)
    let cur = -1
    list.forEach((p, i) => { if (p.time <= t) cur = i })
    list.forEach((p, i) => { p.now = i === cur; p.done = i < cur })
  }
  return list
})
const programText = computed(() => program.value.map(p => p.time + ' ' + p.name + (p.detail ? ' — ' + p.detail : '')).join('\n'))

// ATEM: kamera kamerzysty weszła na wizję albo z niej zeszła — sygnał idzie sam (jak kliknięcie)
const atemInputs = computed(() => (camView.atem?.inputs || []).filter(i => i.camera !== false && i.id > 0))
const camMissing = computed(() => !!settings.camInput && !atemInputs.value.some(i => i.id === settings.camInput))
const camQr = computed(() => { if (!camView.url) return ''; const q = qrcode(0, 'M'); q.addData(camView.url); q.make(); return q.createSvgTag({ cellSize: 5, margin: 2, scalable: true }) })

onMounted(() => {
  startCamView(autoCue)
  const offClients = api.onCueClients(n => { cueClients.value = n })
  const offRemote = api.onCueRemote(r => { cueRemote.value = r })
  const offQuota = api.onCueQuota(q => { quota.value = q })
  offCue = () => { offClients(); offRemote(); offQuota() }
  window.addEventListener('keydown', onCueKey)
  if (settings.cue) applyCue(false)
  refresh()
  navigator.mediaDevices.addEventListener('devicechange', refresh)
})
onBeforeUnmount(() => {
  offCue?.()
  window.removeEventListener('keydown', onCueKey)
  clearTimeout(autoTimer)
  api.setCue(false, '')
  navigator.mediaDevices.removeEventListener('devicechange', refresh)
  clearTimeout(retryTimer)
  cams.value.forEach(stop)
})
</script>

<template>
  <div class="app">
    <main class="stream wide">
      <section>
        <StreamDesk :service="service">
          <template #back>
            <button class="iconbtn desk-back" title="Wróć (zmień służbę albo tryb)" aria-label="Zmień służbę" @click="role = null"><Icon name="left" /></button>
          </template>
          <template #actions>
            <button class="iconbtn" title="Odśwież kamery (połącz od nowa)" aria-label="Odśwież kamery" @click="reconnectCamera(); refresh()"><Icon name="refresh" /></button>
          </template>
          <template #tools>
            <div class="seg" role="group" aria-label="Układ kamer">
              <button v-for="[id, icon, name] in LAYOUTS" :key="id" :class="{ on: settings.camLayout === id }" :title="name" :aria-label="name" :aria-pressed="settings.camLayout === id" @click="setLayout(id)"><Icon :name="icon" /></button>
            </div>
            <label class="check"><input class="sw" v-model="settings.camLabels" type="checkbox"> Podpisy</label>
          </template>
          <template #preview>
            <div v-if="status" class="empty desk-empty">{{ status }}</div>
            <div v-else class="cams" :class="'l-' + settings.camLayout" :style="{ '--cols': cols, '--n': Math.max(shown.length - 1, 1) }">
              <button v-for="cam in shown" :key="cam.id" class="cam" :class="{ main: cam.id === mainId }"
                      :title="settings.camLayout === 'big' || settings.camLayout === 'one' ? (cam.id === mainId ? 'Kliknij, aby wrócić do poprzedniego układu' : 'Kliknij, aby ta kamera była duża') : 'Kliknij, aby powiększyć'" @click="clickCam(cam)">
                <video v-if="cam.stream" :ref="el => attach(el, cam)" autoplay muted playsinline></video>
                <span v-else class="placeholder">{{ cam.error }}</span>
                <span v-if="settings.camLabels" class="cam-label">{{ cam.label }}</span>
              </button>
            </div>
          </template>
          <template #rail="{ open }">
            <small v-if="settings.cue" class="rail-cue-lbl">Sygnał</small>
            <button v-for="[state, text, key, short] in settings.cue ? CUES : []" :key="state" class="rail-cue" :class="[state, { current: cueState === state }]" :title="'Sygnał dla kamerzysty: ' + text + ' (klawisz ' + key + ')'" :aria-label="'Sygnał: ' + text" :aria-pressed="cueState === state" @click="sendCue(state)"><b>{{ key }}</b><small>{{ short }}</small></button>
          </template>
          <template #side>
          <section class="desk-ctrl cue" :class="{ folded: settings.cueFolded }">
            <div class="desk-head">
              <button class="desk-fold" :aria-expanded="!settings.cueFolded" :title="settings.cueFolded ? 'Rozwiń' : 'Zwiń'" @click="settings.cueFolded = !settings.cueFolded"><Icon :name="settings.cueFolded ? 'right' : 'down'" /></button>
              <h2 class="desk-fold-title" @click="settings.cueFolded = !settings.cueFolded">Sygnały dla kamerzysty</h2>
              <InfoTip>Sygnał wysyłasz klawiszami 1, 2, 3 albo przyciskami w zwiniętej kolumnie.</InfoTip>
              <span class="desk-dot" :class="!settings.cue ? 'off' : phones ? 'ok' : 'wait'" :title="!settings.cue ? 'Wyłączone' : phones ? 'Telefony: ' + phones : 'Włączone — żaden telefon nie jest połączony'"></span>
            </div>
            <template v-if="!settings.cueFolded">
              <label class="cue-on">
                <span><b>{{ settings.cue ? 'Włączone' : 'Wyłączone' }}</b></span>
                <input v-model="settings.cue" class="sw" type="checkbox" role="switch" aria-label="Sygnały dla kamerzysty" @change="applyCue()">
              </label>
              <p v-if="cueRemote.error" class="note bad">{{ cueRemote.error }}</p>
              <template v-if="settings.cue">
                <div class="cue-buttons">
                  <button v-for="[state, text, key] in CUES" :key="state" :class="[state, { current: cueState === state }]" :aria-pressed="cueState === state" @click="sendCue(state)"><kbd>{{ key }}</kbd>{{ text }}</button>
                </div>
                <p class="cue-state" :class="{ none: !phones || got < phones }" role="status">{{ !phones ? 'Żaden telefon nie jest połączony' : 'Telefony: ' + phones + ' · ' + (got === phones ? 'sygnał odebrany ✓' : 'odebrało ' + got + ' z ' + phones + '…') }}</p>
                <p v-if="cuePushed" class="cue-state" :class="{ none: cuePushed.error || !cuePushed.sent }" :title="cuePushed.error || 'Telefony, które na ekranie Kamera włączyły „Sygnały jako powiadomienie” (także zegarki)'">{{ cuePushed.error ? 'Powiadomienie: ' + cuePushed.error : 'Powiadomienia: ' + cuePushed.sent + (cuePushed.sent === 1 ? ' telefon' : ' telefony') }}</p>
                <p v-if="quota?.limit" class="cue-quota" :class="{ low: quota.left < 30 }" title="Darmowa usługa przesyłania sygnałów (ntfy) ma dzienny limit wiadomości na jedno łącze internetowe. Liczą się sygnały i potwierdzenia z telefonów w tej samej sieci.">Wysłane dziś: {{ quota.used }} z {{ quota.limit }}</p>
              </template>
              <label class="fld desk-field"><span>Kamera kamerzysty</span><select v-model.number="settings.camInput" aria-label="Wejście ATEM z kamerą kamerzysty">
                  <option :value="0">sygnały tylko ręcznie</option>
                  <option v-if="camMissing" :value="settings.camInput">wejście {{ settings.camInput }}</option>
                  <option v-for="i in atemInputs" :key="i.id" :value="i.id">{{ i.name }}</option>
                </select>
              </label>
              <p v-if="settings.camInput" class="cue-state" :class="{ none: !camView.auto }" role="status">{{ camView.auto ? 'Sygnały idą same z ATEM · teraz: ' + ({ live: 'na wizji', ready: 'przygotuj się', off: 'poza wizją' })[camView.tally] : 'ATEM nie jest połączony — na razie działają przyciski' }}</p>
              <p v-if="settings.camInput && settings.cue && autoSaving" class="note">Kończy się dzienny limit sygnałów. Samoczynne idą już tylko na ekran kamerzysty i telefony w tej sieci, a klawisze 1, 2, 3 działają dalej.</p>
              <label class="cue-on">
                <span><b>Podgląd na telefonie</b> <InfoTip>Kamerzysta widzi na telefonie obraz z wizji ATEM i wielką ramkę: czerwoną, gdy jego kamera jest na wizji. Kod niczym nie steruje.</InfoTip></span>
                <input v-model="settings.camView" class="sw" type="checkbox" role="switch" aria-label="Podgląd dla kamerzysty na telefonie">
              </label>
              <template v-if="settings.camView && camView.url">
                <p class="cue-state" :class="{ none: !camView.phones }" role="status">{{ camView.phones ? 'Telefony: ' + camView.phones + (camView.video ? ' · podgląd działa' : ' · łączę podgląd…') : 'Zeskanuj telefonem kamerzysty' }}</p>
                <div class="cam-qr" v-html="camQr"></div>
                <div class="cam-url"><button class="small" @click="copy('cam', camView.url)"><Icon :name="copied === 'cam' ? 'check' : 'copy'" />{{ copied === 'cam' ? 'Skopiowano' : 'Kopiuj link' }}</button><button class="small" title="Stary kod przestanie działać" @click="newCamKey"><Icon name="refresh" />Nowy kod</button></div>
              </template>
              <details class="desk-help">
                <summary>Jak połączyć telefon</summary>
                <p>Na telefonie kamerzysty otwórz aplikację <b>Kościół Na Skale</b> → <b>Kamera</b> i załóż słuchawkę. Działa w każdej sieci.</p>
                <p v-if="cueUrl">Albo w tej samej sieci Wi-Fi: <b>{{ cueUrl }}</b></p>
                <p>Na wizji to dwa krótkie wysokie dźwięki, przygotuj się to jeden średni, poza wizją to jeden długi niski.</p>
              </details>
            </template>
          </section>
          <section class="props desk-svc" :class="{ folded: !showInfo }">
            <div class="desk-head">
              <button class="desk-fold" :aria-expanded="showInfo" :title="showInfo ? 'Zwiń' : 'Rozwiń'" @click="showInfo = !showInfo"><Icon :name="showInfo ? 'down' : 'right'" /></button>
              <h2 class="desk-fold-title" @click="showInfo = !showInfo">Nabożeństwo</h2>
              <span class="spacer"></span>
              <SyncButton status />
            </div>
            <template v-if="showInfo">
            <Countdown compact />
            <div v-if="!services.length" class="empty">Nie ma zaplanowanego nabożeństwa. Tworzy je służba „Organizacja nabożeństw”.</div>
            <template v-else>
              <label class="fld"><span>Nabożeństwo</span><select v-model="serviceId">
                <option v-for="s in sortedServices" :key="s.id" :value="s.id">{{ prettyDate(s.date) }}{{ s.sermonTitle ? ' · ' + s.sermonTitle : '' }}</option>
              </select></label>
              <div v-if="!fields.length && !program.length" class="empty">To nabożeństwo nie ma jeszcze wpisanych informacji.</div>
              <div v-if="program.length" class="info">
                <div class="labelrow">
                  <label>Program</label>
                  <button class="small" @click="copy('Program', programText)"><Icon :name="copied === 'Program' ? 'check' : 'copy'" />{{ copied === 'Program' ? 'Skopiowano' : 'Kopiuj' }}</button>
                </div>
                <ol class="prog">
                  <li v-for="p in program" :key="p.key" :class="{ now: p.now, done: p.done }"><b>{{ p.time }}</b><span>{{ p.name }}<small v-if="p.detail">{{ p.detail }}</small></span><em v-if="p.now">TERAZ</em></li>
                </ol>
              </div>
              <div v-for="[name, value] in fields" :key="name" class="info">
                <div class="labelrow">
                  <label>{{ name }}</label>
                  <button class="small" @click="copy(name, value)"><Icon :name="copied === name ? 'check' : 'copy'" />{{ copied === name ? 'Skopiowano' : 'Kopiuj' }}</button>
                </div>
                <p>{{ value }}</p>
              </div>
            </template>
            </template>
          </section>
          </template>
        </StreamDesk>
        <div v-if="anyBusy" class="busy-tip">
          <b>Kamera zajęta?</b> Windows zwykle daje obraz z kamery (także z ATEM Mini po USB) tylko jednemu programowi naraz. Co możesz zrobić:
          <ul>
            <li>Windows 11: Ustawienia → Bluetooth i urządzenia → Kamery → wybierz kamerę (np. Blackmagic Design) → włącz „Zezwalaj wielu aplikacjom na jednoczesne używanie kamery”, potem uruchom aplikację ponownie.</li>
            <li>Nadal brak obrazu? Wyłącz i włącz ATEM — restart komputera tu nie pomaga.</li>
          </ul>
          ATEM Mini wysyła przez USB jeden obraz (to, co jest na wyjściu programu), nie osobno każdą kamerę.
        </div>
      </section>

    </main>
  </div>
</template>

<style scoped>
.cam-qr { width: 170px; padding: 8px; background: #fff; border-radius: 10px; }
.cam-qr :deep(svg) { display: block; width: 100%; height: auto; }
.cam-url { display: flex; gap: 6px; margin-top: 8px; }
</style>
