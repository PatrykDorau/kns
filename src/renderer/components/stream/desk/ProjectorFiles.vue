<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { settings } from '@/stores'
import { ask } from '@/utils/ask'
import { AUTO_WIPE_MS, fetchAllProjFiles, fetchProjFile, projAsk, projFiles, projGroups, rejectProjFiles, wipeProjFiles, type ProjFile, type ProjGroup } from '@/services/projectorMirror'
import { studio } from '@/services/studio'
import ProjLinkStatus from './ProjLinkStatus.vue'
import ProjectorPicker from './ProjectorPicker.vue'

// Zakładka „Z rzutnika”: pliki, które rzutnik z innego komputera przesłał (bezpośrednio albo przez Dysk Google) — co jest
// gotowe, co się pobiera, ponawianie po błędzie (z przyczyną) i decyzja o pobraniu w trakcie transmisji.
// Prezentacja to jeden wiersz (rozwijany do slajdów), żeby lista nie miała 30 pozycji na jedną prezentację.
const list = computed(() => projFiles.list)
const done = computed(() => list.value.filter(f => f.state === 'done').length)
const open = computed(() => list.value.filter(f => f.state === 'new' || f.state === 'error'))
const mb = (n: number) => (n >= 1e9 ? (n / 1e9).toLocaleString('pl', { maximumFractionDigits: 1 }) + ' GB' : Math.max(1, Math.round(n / 1e6)) + ' MB')
const KIND = { image: 'Zdjęcie', video: 'Film' }
const size = (f: ProjFile) => f.total || f.size
const pct = (f: ProjFile) => (size(f) ? Math.min(100, Math.round((f.got / size(f)) * 100)) : 0)
const STATE = { new: 'czeka na Twoją decyzję', queued: 'w kolejce', done: 'gotowy' }
const why = (f: ProjFile) => f.upError || f.error || 'nie udało się'
const status = (f: ProjFile) => (f.own ? 'mamy już u siebie (Biblioteka Streamu)' : f.state === 'loading' ? 'pobieram ' + pct(f) + '%' + (f.via === 'direct' ? ' (bezpośrednio)' : f.via === 'drive' ? ' (z Dysku)' : '') : f.state === 'error' ? why(f) : f.state === 'new' && f.upError ? 'rzutnik nie może wysłać: ' + f.upError : STATE[f.state])

// grupa (prezentacja albo pojedynczy plik): stan zbiorczy
const sum = (g: ProjGroup) => g.files.reduce((a, f) => a + (size(f) || 0), 0)
const gState = (g: ProjGroup) => {
  const fs = g.files
  if (fs.some(f => f.state === 'loading')) return 'loading'
  if (fs.every(f => f.state === 'done')) return 'done'
  if (fs.some(f => f.state === 'error')) return 'error'
  if (fs.some(f => f.state === 'queued')) return 'queued'
  return 'new'
}
const gPct = (g: ProjGroup) => { const t = sum(g); return t ? Math.min(100, Math.round((g.files.reduce((a, f) => a + (f.state === 'done' ? size(f) || 0 : f.state === 'loading' ? f.got : 0), 0) / t) * 100)) : 0 }
const gStatus = (g: ProjGroup) => {
  if (!g.deck) return status(g.files[0])
  const n = g.files.length, ok = g.files.filter(f => f.state === 'done').length, bad = g.files.filter(f => f.state === 'error')
  const st = gState(g)
  if (st === 'done') return g.files.every(f => f.own) ? 'mamy już u siebie' : 'gotowa'
  if (st === 'loading') return 'pobieram ' + ok + ' z ' + n + ' slajdów'
  if (bad.length) return 'nie pobrano ' + bad.length + ' z ' + n + ': ' + why(bad[0])
  if (st === 'queued') return 'w kolejce (' + ok + ' z ' + n + ' gotowe)'
  const upErr = g.files.find(f => f.upError && f.state !== 'done')
  return upErr ? 'rzutnik nie może wysłać: ' + upErr.upError : 'czeka na Twoją decyzję' + (ok ? ' (' + ok + ' z ' + n + ' już są)' : '')
}
const gOpen = (g: ProjGroup) => g.files.filter(f => f.state === 'new' || f.state === 'error')
const fetchGroup = (g: ProjGroup) => { for (const f of gOpen(g)) fetchProjFile(f.name) }
const isAsk = (g: ProjGroup) => g.files.some(f => f.state === 'new')
const rejectGroup = (g: ProjGroup) => rejectProjFiles(g.files.filter(f => f.state === 'new' || f.state === 'error').map(f => f.name))
const rejectAll = () => rejectProjFiles(projAsk.value.map(f => f.name))
const acceptAll = () => { for (const f of projAsk.value) fetchProjFile(f.name) }
const wipeMin = AUTO_WIPE_MS / 60000
const expanded = reactive(new Set<string>())
const toggle = (k: string) => (expanded.has(k) ? expanded.delete(k) : expanded.add(k))

const message = ref('')
async function wipe() {
  if (!(await ask('Usunąć pliki przesłane przez rzutnik z Dysku Google i z tego komputera? To, co jest teraz na wizji, zostanie. Rzutnik wyśle ponownie tylko to, co pokaże.'))) return
  const r = await wipeProjFiles()
  message.value = r?.error ? 'Nie udało się usunąć z Dysku: ' + r.error : 'Usunięto z Dysku: ' + (r?.removed || 0) + ' plików.'
  setTimeout(() => { message.value = '' }, 6000)
}
</script>

<template>
  <ProjectorPicker />
  <ProjLinkStatus />
  <!-- czeka na decyzję: wyraźny pasek u góry -->
  <div v-if="projAsk.length" class="pf-ask" role="alert">
    <span class="pf-ask-dot" aria-hidden="true"></span>
    <div><b>Rzutnik przesyła {{ projAsk.length === 1 ? '1 plik' : projAsk.length + (projAsk.length < 5 ? ' pliki' : ' plików') }} — czeka na Twoją decyzję</b>
      <small>Przyjmij — pobierze się i będzie można go pokazać na scenie Rzutnik. Odrzuć — nic się nie pobierze.</small></div>
    <button class="primary small" @click="acceptAll"><Icon name="check" />Przyjmij wszystkie</button>
    <button class="small" @click="rejectAll"><Icon name="x" />Odrzuć</button>
  </div>
  <div class="desk-media-bar">
    <button v-if="open.length > projAsk.length" class="small" @click="fetchAllProjFiles"><Icon name="refresh" />Ponów nieudane</button>
    <label class="check" title="Włączone — każdy nowy plik z rzutnika czeka, aż go przyjmiesz. Wyłączone — pobierają się same."><input class="sw" :checked="settings.mirrorAsk !== false" type="checkbox" @change="settings.mirrorAsk = ($event.target as HTMLInputElement).checked"> Pytaj, zanim przyjmę</label>
    <label v-if="settings.mirrorAsk === false" class="check" title="W trakcie transmisji pobieranie z Dysku jest przycięte do 2 MB/s, żeby internet został dla streamu. Wyłączone — nowe pliki z Dysku czekają na Twoją decyzję (bezpośrednio z rzutnika idą zawsze same)."><input class="sw" v-model="settings.mirrorLive" type="checkbox"> Pobieraj sam także w trakcie transmisji</label>
    <label class="check" :title="'Po nabożeństwie (' + wipeMin + ' min po końcu transmisji) pliki z rzutnika znikają z Dysku Google, z tego komputera i z listy'"><input class="sw" :checked="settings.mirrorAutoWipe !== false" type="checkbox" @change="settings.mirrorAutoWipe = ($event.target as HTMLInputElement).checked"> Czyść sam po nabożeństwie</label>
    <button class="small" title="Usuwa pliki z Dysku Google i z tego komputera" :disabled="!list.length" @click="wipe"><Icon name="trash" />Wyczyść teraz</button>
  </div>
  <p v-if="projFiles.wipedAt && !list.length" class="desk-help" role="status">Wyczyszczone samo po nabożeństwie ({{ new Date(projFiles.wipedAt).toLocaleTimeString('pl', { hour: '2-digit', minute: '2-digit' }) }}).</p>
  <p v-if="message" class="desk-help" role="status">{{ message }}</p>
  <p v-if="projFiles.sending" class="desk-help" role="status"><b>Rzutnik wysyła na Dysk:</b> {{ projFiles.sending.label }}<template v-if="projFiles.sending.left > 1"> (i {{ projFiles.sending.left - 1 }} więcej)</template></p>
  <p v-if="settings.mirrorAsk === false && studio.live && open.length && !settings.mirrorLive" class="desk-help">Trwa transmisja — nowe pliki z Dysku czekają, aż je pobierzesz. Po jej zakończeniu pobiorą się same.</p>
  <p v-if="!list.length" class="desk-help">{{ settings.streamLyrics === 'remote' ? 'Rzutnik nic jeszcze nie przesłał. Pliki pojawią się tu, gdy na komputerze z rzutnikiem będą włączone „Materiały dla Streamu”.' : 'Ta lista działa, gdy rzutnik jest na innym komputerze: Ustawienia nadawania → Rzutnik jest: Inny laptop.' }}</p>
  <p v-else class="desk-help">Gotowe: {{ done }} z {{ list.length }} plików. Teksty, pieśni i ogłoszenia nie potrzebują pobierania.</p>
  <ul v-if="list.length" class="desk-pfiles">
    <template v-for="g in projGroups" :key="g.key">
      <li :class="[gState(g), { ask: isAsk(g) }]">
        <span class="pf-name">
          <b>
            <button v-if="g.deck" class="pf-exp" :aria-expanded="expanded.has(g.key)" :aria-label="(expanded.has(g.key) ? 'Zwiń' : 'Rozwiń') + ' slajdy: ' + g.label" @click="toggle(g.key)"><Icon :name="expanded.has(g.key) ? 'down' : 'right'" /></button>{{ g.label }}
          </b>
          <small>{{ g.deck ? ['Prezentacja · slajdów: ' + g.files.length, sum(g) ? mb(sum(g)) : ''].filter(Boolean).join(' · ') : [KIND[g.files[0].kind], size(g.files[0]) ? mb(size(g.files[0])) : ''].filter(Boolean).join(' · ') }}</small>
        </span>
        <span class="pf-state" role="status">{{ gStatus(g) }}</span>
        <span v-if="gOpen(g).length && gState(g) !== 'loading'" class="pf-acts">
          <button class="small" :class="{ primary: isAsk(g) }" @click="g.deck ? fetchGroup(g) : fetchProjFile(g.files[0].name, true)"><Icon :name="gState(g) === 'error' ? 'refresh' : 'check'" />{{ gState(g) === 'error' ? 'Ponów' : 'Przyjmij' }}</button>
          <button class="small" :title="'Odrzuć: ' + g.label" @click="rejectGroup(g)"><Icon name="x" />Odrzuć</button>
        </span>
        <span v-if="gState(g) === 'loading'" class="pf-bar" role="progressbar" :aria-valuenow="gPct(g)" aria-valuemin="0" aria-valuemax="100" :aria-label="'Pobieranie: ' + g.label"><i :style="{ width: (g.deck ? gPct(g) : pct(g.files[0])) + '%' }"></i></span>
      </li>
      <template v-if="g.deck && expanded.has(g.key)">
        <li v-for="f in g.files" :key="f.name" class="pf-sub" :class="f.state">
          <span class="pf-name"><b>Slajd {{ f.no }}</b><small>{{ [KIND[f.kind], size(f) ? mb(size(f)) : ''].filter(Boolean).join(' · ') }}</small></span>
          <span class="pf-state" role="status">{{ status(f) }}</span>
          <button v-if="f.state === 'new' || f.state === 'error'" class="small" @click="fetchProjFile(f.name, true)"><Icon :name="f.state === 'error' ? 'refresh' : 'import'" />{{ f.state === 'error' ? 'Ponów' : 'Przyjmij' }}</button>
        </li>
      </template>
    </template>
  </ul>
</template>
