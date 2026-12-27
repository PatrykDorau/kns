<script setup lang="ts">
import { computed, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { api, settings } from '@/stores'
import { ask } from '@/utils/ask'
import { addMusic, addPlaylist, clearMusic, findMusicLinks, music, nextMusic, playAllMusic, playMusic, removeMusic, setMusicVolume, stopMusic, toggleMusic, trackInfo, ytLink } from '@/services/studio'
import MusicEq from './MusicEq.vue'
import MusicNow from './MusicNow.vue'

// Długa lista (np. playlista z YouTube, kilkaset utworów): widać 40, reszta po „Pokaż więcej” albo przez szukanie —
// setki wierszy na ekranie spowalniały cały pulpit (a z nim obraz transmisji).
const PAGE = 40
const ytCount = computed(() => settings.musicList.filter(t => t.yt).length)
async function clearAll(onlyYt: boolean) {
  const n = onlyYt ? ytCount.value : settings.musicList.length
  if (!(await ask(onlyYt ? 'Usunąć z listy ' + n + ' utworów z YouTube? Same filmy na YouTube zostają.' : 'Usunąć wszystkie utwory z listy (' + n + ')? Pliki dodane z dysku zostaną usunięte z folderu aplikacji.'))) return
  clearMusic(onlyYt)
}
const query = ref(''), limit = ref(PAGE)
const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
const found = computed(() => { const q = norm(query.value.trim()); return q ? settings.musicList.filter(t => norm(t.name).includes(q)) : settings.musicList })
const shown = computed(() => {
  const list = found.value.slice(0, limit.value)
  const cur = settings.musicList.find(t => t.id === music.current) // to, co gra, zawsze na liście
  return cur && !list.includes(cur) && !query.value ? [cur, ...list] : list
})
// Podkład muzyczny na transmisji (np. własne nagrania KNS Music — z YouTube Studio: Treści → ⋮ → Pobierz).
// Gra tylko na transmisji, z własną głośnością; „Wycisz” — płynnie w 3 s.
// gra i nie jest właśnie wyciszana (pauza) — przycisk zmienia się od razu po kliknięciu
const playingNow = computed(() => music.playing && !music.stopping)
const editing = ref('') // utwór z rozwiniętymi polami do plakietki
const linkNote = ref(''), linkBusy = ref(false)
// playlista z YouTube: wybrana z kanału albo z wklejonego linku
// lista playlist kanału wczytuje się od razu po otwarciu panelu; bez połączenia z YouTube — przycisk „Połącz”
const ytOpen = ref(false), ytLists = ref<{ id: string; title: string; count: number }[]>([]), ytPick = ref(''), ytNote = ref(''), ytBusy = ref(false), ytLoading = ref(false), ytLogin = ref(false)
async function loadLists() {
  ytLoading.value = true; ytNote.value = ''; ytLogin.value = false
  const r = await api.ytPlaylists().catch(e => ({ error: e?.message || String(e) }))
  ytLoading.value = false
  if (r.error) { ytNote.value = r.needLogin ? 'Lista playlist kanału jest widoczna po połączeniu aplikacji z YouTube.' : r.error; ytLogin.value = !!r.needLogin }
  else { ytLists.value = r.playlists; if (!r.playlists.length) ytNote.value = 'Kanał nie ma jeszcze playlist — możesz wkleić link do dowolnej playlisty.' }
}
async function openYt() {
  ytOpen.value = !ytOpen.value; ytNote.value = ''
  if (ytOpen.value && !ytLists.value.length) await loadLists()
}
async function connectYt() {
  ytNote.value = 'Otwieram logowanie Google w przeglądarce…'
  const r = await api.ytLogin().catch(e => ({ error: e?.message || String(e) }))
  if (r?.error) { ytNote.value = r.error; return }
  await loadLists()
}
async function addYt() {
  ytBusy.value = true; ytNote.value = ''
  const r = await addPlaylist(ytPick.value)
  ytBusy.value = false
  ytNote.value = r.error || `Dodano ${r.added} z ${r.all} utworów.`
  if (!r.error) ytPick.value = ''
}
async function findLinks() {
  linkBusy.value = true; linkNote.value = ''
  const r = await findMusicLinks()
  linkBusy.value = false
  linkNote.value = r.error || (r.missing ? `Znaleziono ${r.found} z ${r.missing}.${r.found < r.missing ? ' Pozostałym wklej link ręcznie (ołówek przy utworze).' : ''}` : 'Wszystkie utwory mają już link.')
}
</script>

<template>
  <section class="desk-music" aria-label="Podkład muzyczny">
    <div class="desk-music-h">
      <b><MusicEq v-if="music.playing" /><Icon v-else name="music" />Podkład muzyczny</b>
      <button class="small" title="MP3, M4A, WAV albo MP4 (sam dźwięk) — pliki kopiują się do aplikacji" @click="addMusic"><Icon name="plus" />Dodaj muzykę</button>
      <button class="small" :class="{ on: ytOpen }" :aria-expanded="ytOpen" title="Playlista z naszego kanału YouTube (albo z linku) — utwory grają wprost z YouTube, potrzebny dobry internet" @click="openYt"><Icon name="video" />Playlista z YouTube</button>
    </div>
    <div v-if="ytOpen" class="desk-music-yt">
      <select :value="ytLists.some(p => p.id === ytPick) ? ytPick : ''" :disabled="!ytLists.length" aria-label="Playlista kanału" @change="ytPick = ($event.target as HTMLSelectElement).value">
        <option value="">{{ ytLoading ? 'Wczytuję playlisty kanału…' : ytLists.length ? 'Playlista kanału (' + ytLists.length + ')…' : 'Playlisty kanału — niedostępne' }}</option>
        <option v-for="p in ytLists" :key="p.id" :value="p.id">{{ p.title }} ({{ p.count }})</option>
      </select>
      <button v-if="ytLogin" class="small" @click="connectYt"><Icon name="video" />Połącz z YouTube</button>
      <button v-else-if="ytLists.length" class="small" title="Wczytaj listę playlist od nowa" aria-label="Odśwież playlisty" @click="loadLists"><Icon name="refresh" /></button>
      <input :value="ytLists.some(p => p.id === ytPick) ? '' : ytPick" placeholder="albo wklej link do playlisty" @input="ytPick = ($event.target as HTMLInputElement).value.trim()" inputmode="url" aria-label="Link do playlisty">
      <button class="small primary" :disabled="ytBusy || !ytPick" @click="addYt">{{ ytBusy ? 'Dodaję…' : 'Dodaj' }}</button>
      <p v-if="ytNote" class="desk-help">{{ ytNote }}</p>
    </div>
    <p class="desk-help">Gra na każdej scenie, tylko na transmisji (nie w nagłośnieniu sali) — np. przy odliczaniu albo na planszy końcowej.</p>
    <p v-if="!settings.musicList.length" class="desk-help">Utwory z naszego kanału: „Playlista z YouTube” — wybierz playlistę kanału (albo wklej link). Pliki z dysku: „Dodaj muzykę”.</p>
    <template v-else>
      <!-- karta odtwarzacza: co gra, postęp, sterowanie i głośność -->
      <div class="mp-card">
        <MusicNow big />
        <div class="mp-ctl">
          <button class="mp-play" :class="{ on: playingNow }" :title="playingNow ? 'Pauza' : 'Odtwórz'" :aria-label="playingNow ? 'Pauza' : 'Odtwórz'" @click="toggleMusic"><Icon :name="playingNow ? 'pause' : 'play'" /></button>
          <button class="mp-btn" title="Następny utwór" aria-label="Następny utwór" @click="nextMusic"><Icon name="skip" /></button>
          <button class="mp-fade" :disabled="!playingNow" title="Płynne wyciszenie (3 s) i zatrzymanie" @click="stopMusic(3)">Wycisz</button>
          <label class="mp-vol" :title="'Głośność podkładu na transmisji: ' + Math.round(settings.musicVolume * 100) + '%'"><Icon name="volume" /><input type="range" min="0" max="1" step="0.01" :value="settings.musicVolume" :style="{ '--v': settings.musicVolume * 100 + '%' }" aria-label="Głośność podkładu" @input="setMusicVolume(+($event.target as HTMLInputElement).value)"><small>{{ Math.round(settings.musicVolume * 100) }}%</small></label>
        </div>
        <div class="mp-opts">
          <button class="mp-all" :class="{ on: music.all && music.playing }" title="Gra całą listę po kolei (albo losowo) — na końcu cisza, chyba że „W kółko”" @click="playAllMusic"><Icon name="play" />Odtwórz wszystkie <em>{{ settings.musicList.length }}</em></button>
          <button class="mp-chip" :class="{ on: settings.musicLoop }" :aria-pressed="!!settings.musicLoop" title="Po ostatnim utworze od początku" @click="settings.musicLoop = !settings.musicLoop"><Icon name="loop" />W kółko</button>
          <button class="mp-chip" :class="{ on: settings.musicShuffle }" :aria-pressed="!!settings.musicShuffle" title="Kolejność losowa" @click="settings.musicShuffle = !settings.musicShuffle"><Icon name="sort" />Losowo</button>
          <button class="mp-chip" :class="{ on: settings.musicDuck }" :aria-pressed="!!settings.musicDuck" title="Gdy ktoś mówi do mikrofonu, podkład cichnie do 25% i wraca po 1,5 s ciszy" @click="settings.musicDuck = !settings.musicDuck"><Icon name="volume" />Ściszaj pod mową<span v-if="music.ducked" class="mp-ducked">ściszone</span></button>
          <label v-if="settings.musicDuck" class="desk-music-duck" title="Im bardziej w lewo, tym cichszy głos ścisza muzykę">Czułość<input type="range" min="-55" max="-20" step="1" :value="-(settings.musicDuckDb ?? -38) - 75" aria-label="Czułość ściszania" @input="settings.musicDuckDb = -75 - +($event.target as HTMLInputElement).value"></label>
        </div>
      </div>
      <div class="mp-tools">
        <button class="small" :disabled="linkBusy" title="Szuka utworów bez linku wśród filmów kanału YouTube — link to kod QR na plakietce" @click="findLinks"><Icon name="qr" />{{ linkBusy ? 'Szukam…' : 'Znajdź linki na kanale' }}</button>
      </div>
      <p v-if="linkNote" class="desk-help">{{ linkNote }}</p>
      <label v-if="settings.musicList.length > PAGE" class="searchbox desk-music-search"><Icon name="search" /><input v-model="query" :placeholder="'Szukaj wśród ' + settings.musicList.length + ' utworów'" aria-label="Szukaj utworu" @input="limit = PAGE"></label>
      <ul class="desk-music-list">
        <li v-for="(t, i) in shown" :key="t.id" :class="{ on: music.current === t.id, playing: music.current === t.id && music.playing }">
          <button class="desk-music-play" :title="'Odtwórz: ' + t.name" @click="playMusic(t.id)"><span class="mp-n"><MusicEq v-if="music.current === t.id && music.playing" /><template v-else><em>{{ i + 1 }}</em><Icon name="play" /></template></span><span>{{ t.name }}</span></button>
          <Icon v-if="t.yt" name="video" class="desk-music-qr" title="Gra z YouTube" />
          <Icon v-if="t.link" name="qr" class="desk-music-qr" title="Ma link — kod QR na plakietce" />
          <button class="iconbtn" :class="{ on: editing === t.id }" title="Tytuł, wykonawca i link na plakietkę" :aria-label="'Plakietka: ' + t.name" :aria-expanded="editing === t.id" @click="editing = editing === t.id ? '' : t.id"><Icon name="pencil" /></button>
          <button class="iconbtn" title="Usuń z listy" :aria-label="'Usuń: ' + t.name" @click="removeMusic(t.id)"><Icon name="trash" /></button>
          <div v-if="editing === t.id" class="desk-music-edit">
            <label class="fld"><span>Tytuł</span><input v-model="t.title" :placeholder="trackInfo({ name: t.name, yt: t.yt }).title"></label>
            <label class="fld"><span>Wykonawca</span><input v-model="t.artist" :placeholder="trackInfo({ name: t.name, yt: t.yt }).artist"></label>
            <label class="fld"><span>Link na YouTube</span><input :value="t.link" placeholder="https://youtu.be/…" inputmode="url" @change="t.link = ytLink(($event.target as HTMLInputElement).value); ($event.target as HTMLInputElement).value = t.link"></label>
          </div>
        </li>
      </ul>
      <button v-if="found.length > limit" class="small desk-music-more" @click="limit += 100">Pokaż więcej ({{ found.length - limit }})</button>
      <p v-else-if="query && !found.length" class="desk-help">Nie ma takiego utworu.</p>
      <div class="desk-music-clear">
        <button v-if="ytCount && ytCount < settings.musicList.length" class="small" @click="clearAll(true)"><Icon name="trash" />Usuń utwory z YouTube ({{ ytCount }})</button>
        <button class="small" @click="clearAll(false)"><Icon name="trash" />Usuń wszystkie ({{ settings.musicList.length }})</button>
      </div>
      <p v-if="music.error" class="note bad">{{ music.error }}</p>
    </template>
  </section>
</template>

<style scoped>
.desk-music { margin: 0; }
.desk-music-search { margin: 6px 0; }
.desk-music-more { margin-top: 6px; }
.desk-music-clear { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.desk-music-h { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
.desk-music-h b { flex: 1; display: flex; align-items: center; gap: 6px; }
.desk-music-ctl { display: flex; align-items: center; gap: 6px; margin: 4px 0 6px; }
.desk-music-now { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.desk-music-now small { opacity: .7; font-weight: 400; }
.desk-music-opts { display: flex; align-items: center; gap: 14px; margin: 4px 0; }
.desk-music-now { display: flex; align-items: center; gap: 8px; }
.desk-music-vol { display: flex; align-items: center; gap: 8px; }
.desk-music-vol input { flex: 1; }
.desk-music-list { list-style: none; margin: 6px 0 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.desk-music-list li { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; border-radius: 10px; }
.desk-music-yt { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 4px 0 8px; }
.desk-music-yt select { flex: 1 1 240px; min-width: 0; }
.desk-music-yt input { flex: 1 1 200px; min-width: 0; }
.desk-music-yt p { flex-basis: 100%; margin: 0; }
.desk-music-qr { width: 15px; height: 15px; flex: none; opacity: .7; }
.desk-music-find { margin-left: auto; }
.desk-music-duck { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); }
.desk-music-duck input { width: 90px; }
.desk-music-ducked { color: var(--accent); font-weight: 600; }
.desk-music-edit { flex-basis: 100%; display: grid; grid-template-columns: 1fr 1fr; gap: 6px 8px; padding: 6px 8px 10px; }
.desk-music-edit label { display: grid; gap: 3px; font-size: 12px; color: var(--muted); }
.desk-music-edit label:last-child { grid-column: 1 / -1; }
.desk-music-list li.on { background: var(--panel3, rgba(255,255,255,.06)); }
.desk-music-play { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; justify-content: flex-start; border: 0; background: transparent; text-align: left; }
.desk-music-play span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.desk-music-list li.playing .desk-music-play { color: var(--accent, #f2a53c); }
.mp-card { display: flex; flex-direction: column; gap: 12px; margin: 6px 0 8px; padding: 14px; border: 1px solid var(--line); border-radius: 16px;
  background: linear-gradient(160deg, color-mix(in srgb, var(--accent) 7%, var(--panel2)), var(--panel2) 55%); }
.mp-ctl { display: flex; align-items: center; gap: 8px; }
.mp-play { display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 0 !important; border-radius: 50%; background: var(--accent); color: #1a140c; box-shadow: 0 6px 16px -6px var(--accent); }
.mp-play .icon { width: 20px; height: 20px; }
.mp-play:not(.on) .icon { margin-left: 2px; fill: currentColor; }
.mp-play:hover { filter: brightness(1.08); }
.mp-btn { display: grid; place-items: center; width: 38px; height: 38px; padding: 0; border-radius: 50%; background: color-mix(in srgb, var(--text) 8%, transparent); }
.mp-btn .icon { width: 18px; height: 18px; }
.mp-btn .icon :deep(path:first-child), .mp-btn :deep(path:first-child) { fill: currentColor; }
.mp-fade { height: 32px; padding: 0 12px; border-radius: 999px; font-size: 12.5px; }
.mp-vol { flex: 1; display: flex; align-items: center; gap: 8px; min-width: 120px; margin-left: 6px; color: var(--muted); }
.mp-vol .icon { width: 16px; height: 16px; flex: none; }
.mp-vol small { width: 34px; text-align: right; font-variant-numeric: tabular-nums; }
.mp-vol input { flex: 1; min-width: 0; height: 4px; -webkit-appearance: none; appearance: none; border-radius: 99px; background: linear-gradient(90deg, var(--accent) var(--v), color-mix(in srgb, var(--text) 14%, transparent) var(--v)); }
.mp-vol input::-webkit-slider-thumb { -webkit-appearance: none; width: 14px; height: 14px; border-radius: 50%; background: #fff; box-shadow: 0 1px 4px rgba(0, 0, 0, .45); }
.mp-opts { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding-top: 10px; border-top: 1px solid var(--line); }
.mp-all { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 12px; border-radius: 999px; font-size: 12.5px; font-weight: 700; }
.mp-all em { font-style: normal; padding: 0 6px; border-radius: 99px; font-size: 11px; background: color-mix(in srgb, var(--text) 10%, transparent); }
.mp-all.on { color: #3ccf73; border-color: color-mix(in srgb, #3ccf73 50%, transparent) !important; }
.mp-chip { display: inline-flex; align-items: center; gap: 5px; height: 30px; padding: 0 10px; border-radius: 999px; font-size: 12.5px; color: var(--muted); background: transparent; }
.mp-chip .icon { width: 14px; height: 14px; }
.mp-chip.on { color: var(--text); background: color-mix(in srgb, var(--accent) 16%, transparent); border-color: color-mix(in srgb, var(--accent) 55%, transparent) !important; }
.mp-ducked { margin-left: 4px; padding: 0 6px; border-radius: 99px; font-size: 10.5px; color: #1a140c; background: var(--accent); }
.mp-tools { display: flex; justify-content: flex-end; }
.mp-n { position: relative; display: grid; place-items: center; width: 22px; flex: none; }
.mp-n em { font-style: normal; font-size: 11.5px; color: var(--muted); font-variant-numeric: tabular-nums; }
.mp-n .icon { display: none; width: 14px; height: 14px; }
.desk-music-play:hover .mp-n em { display: none; }
.desk-music-play:hover .mp-n .icon { display: block; }
.desk-music-list li { padding: 0 4px; }
.desk-music-list li:hover { background: color-mix(in srgb, var(--text) 5%, transparent); }
</style>
