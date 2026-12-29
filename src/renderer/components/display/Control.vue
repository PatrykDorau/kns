<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Stage from '@/components/display/Stage.vue'
import Icon from '@/components/common/Icon.vue'
import { ask } from '@/utils/ask'
import Brand from '@/components/common/Brand.vue'
import MaterialsPanel from '@/components/display/MaterialsPanel.vue'
import ChurchMaterials from '@/components/display/ChurchMaterials.vue'
import SongsPanel from '@/components/display/SongsPanel.vue'
import Inspector from '@/components/display/Inspector.vue'
import AppSettings from '@/components/display/AppSettings.vue'
import MirrorStatus from '@/components/display/MirrorStatus.vue'
import NoticePanel from '@/components/display/NoticePanel.vue'
import StagePanel from '@/components/display/StagePanel.vue'
import ListenPanel from '@/components/display/ListenPanel.vue'
import { listen } from '@/stores/songListen'
import { stage } from '@/services/stageScreen'
import { kidsOnScreen } from '@/stores/kidsCalls'
import { useOutputFrame } from '@/services/outputFrame'
import VideoBar from '@/components/display/VideoBar.vue'
import DisplayGuide from '@/components/display/DisplayGuide.vue'
import SongManager from '@/components/display/SongManager.vue'
import TextPopup from '@/components/display/TextPopup.vue'
import ServiceImport from '@/components/display/ServiceImport.vue'
import BiblePopup from '@/components/display/BiblePopup.vue'
import {
  bibleOpen, view, addFiles, api, busy, canGo, displayId, displays, followStep, frozen, frozenAt, frozenLabel, goLive, jumpToKey, role, loopPlaying, loopStep, selectedStep, stepLoop, hidden, init, label, liveId, liveIsVideo, liveItem, liveView,
  managerOpen, mirroring, notice, output, selected, selectedId, selectedIndex, selectedView, previewVideo, selectedFrozen, sendText, serviceList, serviceModal, startRename, stepBy, tab, textPopup, toggleFrozen, toggleHidden,
  textDirty, toggleOutput, verses, video, savedOrder, songOrder, useSongOrder, setSongOrder, rawVerses, rawVerseKey, settings, setVerse, verseKey, songIndex, lyricsParts, streamPart,
} from '@/stores'

const previewStage = ref(null)
const showSettings = ref<boolean | string>(false) // true albo nazwa zakładki
const guideOpen = ref(false) // „Krok po kroku”: przygotowanie do nabożeństwa
const stageOpen = ref(false) // „Ekran sceny”: kaznodzieja i zespół — adres, czas kazania, wiadomości
const listenOpen = ref(false) // „Pieśń po śpiewie”: nasłuch zespołu i kolejność z próby
const noticeOpen = ref(false) // „Powiadomienia”: wezwania z Kids Club i ekran pytań — ręcznie, na żądanie
// Wysokość elementów pod dużym podglądem: nagłówek, przyciski i skróty (220), pasek filmu, „wyślij zmiany”, następny slajd.
// Pieśń: pod podglądem siatka wszystkich slajdów (ok. 40% wysokości) — zamiast małego „następnego slajdu”.
const songGrid = computed(() => selected.value?.type === 'song' && canGo.value)
const reserve = computed(() => `calc(${170 + (bar.value ? 56 : 0) + (textDirty.value ? 56 : 0) + (nextSlot.value ? 34 : 0)}px${nextSlot.value ? ' + var(--mini)' : ''}${songGrid.value ? ' + 40cqh' : ''})`)
// Następny slajd pieśni albo pętli — mały podgląd pod przyciskami, żeby wiedzieć, co będzie dalej.
const nextView = computed(() => {
  const it = selected.value
  if (!it || !canGo.value) return null
  if (it.type === 'song') return selectedIndex.value + 1 < verses(it).length ? view(it, selectedIndex.value + 1) : null
  if (it.type === 'scene') {
    const all = selectedView.value?.slides || []
    return all.length > 1 ? { ...all[(selectedStep.value + 1) % all.length], fadeMs: 0 } : null
  }
  return null
})
// Miejsce na następny slajd zostaje też na ostatnim slajdzie — duży podgląd nie zmienia wtedy rozmiaru.
const nextSlot = computed(() => { const it = selected.value; return !!it && canGo.value && (it.type === 'scene' && (selectedView.value?.slides?.length || 0) > 1) })
// Co widzi sala — zawsze w tym samym miejscu, także gdy podgląd pokazuje co innego
const wall = computed(() => {
  if (!output.value.open) return { cls: 'off', text: output.value.waiting ? 'czekam na rzutnik' : 'wyświetlanie wyłączone' }
  if (!liveId.value) return { cls: 'empty', text: 'nic' }
  if (hidden.value) return { cls: 'empty', text: 'ukryte' }
  if (frozen.value) return { cls: 'ice', text: 'zamrożone: ' + frozenLabel.value }
  const it = liveItem.value
  return { cls: 'on', text: label(it) + (it?.type === 'song' ? ' · ' + (songIndex.value + 1) + '/' + verses(it).length : '') }
})
// to, co wybrane, już jest na rzutniku — czerwone „Wyświetl” nie ma wtedy nic do zrobienia
const shownNow = computed(() => selectedLive.value && output.value.open && !hidden.value && !frozen.value && (selected.value?.type !== 'song' || selectedIndex.value === songIndex.value) && !textDirty.value)
// Ostatni slajd pieśni: jedno kliknięcie ustawia na podglądzie następną z listy (na rzutnik dalej „Wyświetl”)
const nextSong = computed(() => {
  const l = serviceList.value, i = l.findIndex(e => e.song.id === selected.value?.id)
  return selected.value?.type === 'song' && i >= 0 ? l[i + 1]?.song || null : null
})
const songEnd = computed(() => selected.value?.type === 'song' && selectedIndex.value >= verses(selected.value).length - 1)
// zamknięcie okna rzutnika w trakcie gasi obraz całej sali — najpierw pytanie
async function power() {
  if (output.value.open && liveId.value && !hidden.value && !(await ask('Zakończyć wyświetlanie? Z rzutnika zniknie: ' + label(liveItem.value) + '.'))) return
  toggleOutput()
}
const dragging = ref(false)
// siatka slajdów idzie za bieżącym slajdem (strzałki, klawisze 1–9)
const sgrid = ref<HTMLElement | null>(null)
// co naprawdę widać na rzutniku: zamrożony — slajd z chwili zamrożenia (a nie ten, po którym się przesuwasz), ukryty — nic
const iceAt = (i: number) => frozen.value && frozenAt.value?.id === selected.value?.id && frozenAt.value?.index === i
const onAir = (i: number) => !frozen.value && !hidden.value && selected.value?.id === liveId.value && i === songIndex.value
// Kolejność na to nabożeństwo — w samej siatce: przeciągnij kafelek, ⧉ powtarza slajd (np. refren), × usuwa, „+” dodaje.
// Działa, gdy pieśń jest w nabożeństwie. Przy zapisanej kolejności z próby i widoku „Jak w tekście” — najpierw przełącz na „Z próby”.
const inService = computed(() => selected.value?.type === 'song' && settings.service.some(e => e.songId === selected.value.id))
const canOrder = computed(() => inService.value && (!!songOrder(selected.value) || !savedOrder(selected.value)))
const baseOrder = () => songOrder(selected.value)?.slice() || rawVerses(selected.value).map((_, i) => i)
const gdrag = ref<number | null>(null), gover = ref<number | null>(null), addOpen = ref(false)
watch(() => selected.value?.id, () => { addOpen.value = false })
function gridDrop(to: number) {
  const from = gdrag.value; gdrag.value = gover.value = null
  if (from == null || from === to) return
  const l = baseOrder(); l.splice(to, 0, ...l.splice(from, 1)); setSongOrder(selected.value, l)
}
function gridDup(k: number) { const l = baseOrder(); l.splice(k + 1, 0, l[k]); setSongOrder(selected.value, l) }
function gridDel(k: number) { const l = baseOrder(); if (l.length < 2) return; l.splice(k, 1); setSongOrder(selected.value, l) }
function gridAdd(i: number) { setSongOrder(selected.value, [...baseOrder(), i]); addOpen.value = false }
const firstOf = (i: number) => (rawVerses(selected.value)[i] || '').split('\n')[0]
// (przewija tylko siatkę — scrollIntoView przesuwał też ukryte przewijanie okna wyżej)
watch([selectedIndex, songGrid], () => requestAnimationFrame(() => {
  const box = sgrid.value, cur = box?.children[selectedIndex.value] as HTMLElement | undefined
  if (!box || !cur) return
  const top = cur.offsetTop, gap = 6 // .sgrid ma position: relative
  if (top < box.scrollTop) box.scrollTo({ top: top - gap, behavior: 'smooth' })
  else if (top + cur.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTo({ top: top + cur.offsetHeight - box.clientHeight + gap, behavior: 'smooth' })
}))

const displayLabel = d => `${d.label} — ${d.width}×${d.height}${d.current ? ' (ten ekran)' : ''}`

/* ---------- film na rzutniku ---------- */
// Pasek pod podglądem steruje filmem, który jest wybrany (na rzutniku albo tylko w podglądzie — tam zawsze bez dźwięku,
// bo głośniki są wspólne z salą). Film z rzutnika, gdy wybrane jest co innego, ma swoje sterowanie w okienku „na żywo”.
const onPreviewVideo = v => { previewVideo.value = { time: v.currentTime, duration: isFinite(v.duration) ? v.duration : 0, paused: v.paused } }
watch([selectedId, selectedIndex], () => { previewVideo.value = null })
// Odtwarzany podgląd pętli sam przechodzi dalej — zapamiętujemy, gdzie jest, żeby po zatrzymaniu został na tym slajdzie.
function onPreviewStep(n) {
  previewVideo.value = null
  if (loopPlaying.value) loopStep.value = n
}
const selectedLive = computed(() => !!selected.value && selected.value.id === liveId.value)
const bar = computed(() => (selectedLive.value ? (liveIsVideo.value ? video.value : null) : previewVideo.value))

function toggleLive() {
  // Film zatrzymany przez „Zamroź” lub „Ukryj”: przycisk odtwarzania znosi ten stan, żeby
  // nakładka nie została na ekranie, gdy film już leci na rzutniku.
  if (frozen.value || hidden.value) {
    frozen.value = hidden.value = false
    return api.videoCmd({ type: 'play' })
  }
  return api.videoCmd({ type: 'toggle' })
}
const seekLive = (time: number) => api.videoCmd({ type: 'seek', value: time })
function toggleBar() {
  if (selectedLive.value) return toggleLive()
  const v = previewStage.value?.video
  if (v) v.paused ? v.play().catch(() => {}) : v.pause()
}
function seekBar(time: number) {
  if (selectedLive.value) seekLive(time)
  else if (previewStage.value?.video) previewStage.value.video.currentTime = time
}
// Spacja: najpierw film na rzutniku, potem ten w podglądzie
const togglePlay = () => (liveIsVideo.value ? toggleLive() : toggleBar())
// Film w podglądzie (i w okienku „na żywo”) idzie za rzutnikiem. Czas z rzutnika jest sprzed chwili (przychodzi ~4 razy na
// sekundę) — liczymy, gdzie film jest teraz. Mały rozjazd: podgląd gra odrobinę szybciej/wolniej (bez przewijania);
// przewija tylko duży (np. przewinięcie na pasku). Dawniej podgląd przewijał się co chwilę przy rozjeździe > 0,3 s —
// każde przewinięcie filmu 1080p to skok pracy dekodera, a ten sam komputer w tym czasie gra film na rzutniku (gubione klatki).
function follow(v: HTMLVideoElement | undefined, big: number) {
  if (!v || v.readyState < 1 || v.seeking) return
  const s = video.value
  const now = s.paused ? s.time : s.time + (performance.now() - (s.at || performance.now())) / 1000
  const d = now - v.currentTime
  if (s.paused !== v.paused) s.paused ? v.pause() : v.play().catch(() => {})
  if (Math.abs(d) > (s.paused ? 0.1 : big)) { v.playbackRate = 1; v.currentTime = now + (s.paused ? 0 : 0.15) }
  else if (!s.paused) v.playbackRate = Math.abs(d) < 0.08 ? 1 : d > 0 ? 1.06 : 0.94
}
// Gdy wybrany film jest na żywo, podgląd idzie za rzutnikiem — jeden wspólny czas.
watch([video, mirroring], () => { if (mirroring.value) follow(previewStage.value?.video, 1.5) }, { flush: 'post' })

/* ---------- okienko „na żywo” ---------- */
// Podgląd pokazuje inny materiał niż rzutnik — w rogu małe okienko z tym, co widzi sala. Kliknięcie wraca do tego materiału.
const liveStage = ref(null)
const showLive = computed(() => !!liveId.value && selected.value?.id !== liveId.value && !!liveView.value)
// zamrożony rzutnik stoi na swoim slajdzie, nawet gdy pieśń idzie dalej
const liveMini = computed(() => (frozen.value && frozenAt.value && liveItem.value?.type === 'song' ? view(liveItem.value, frozenAt.value.index) : liveView.value))
const liveFollow = computed(() => (liveMini.value?.type !== 'scene' ? null : frozen.value && frozenAt.value ? frozenAt.value.step : video.value.step || 0))
// film w okienku idzie za filmem na rzutniku (bez dźwięku)
watch([video, showLive], () => { if (showLive.value) follow(liveStage.value?.video, 2) }, { flush: 'post' })

/* ---------- film na rzutniku: podgląd z okna rzutnika ---------- */
// Gdy rzutnik gra film, podgląd i okienko „na żywo” pokazują obraz z okna rzutnika (services/outputFrame.ts) zamiast drugi raz
// dekodować ten sam film. Ukryty rzutnik (film stoi) i nieudane zrzuty — po staremu: film w panelu idzie za rzutnikiem.
const previewFrameOn = computed(() => mirroring.value && !hidden.value)
const pipFrameOn = computed(() => showLive.value && liveIsVideo.value && !hidden.value)
const { src: outFrame, failed: outFrameFailed } = useOutputFrame(computed(() => previewFrameOn.value || pipFrameOn.value))
const frameFor = (on: boolean) => (on && !outFrameFailed.value ? outFrame.value : null)

/* ---------- przeciąganie plików ---------- */
let dragDepth = 0
const hasFiles = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files')
function onDragEnter(e) { if (hasFiles(e)) { dragDepth++; dragging.value = true } }
function onDragLeave(e) { if (hasFiles(e) && --dragDepth <= 0) { dragDepth = 0; dragging.value = false } }
function onDragOver(e) { if (hasFiles(e)) e.preventDefault() }
function onDrop(e) {
  if (!hasFiles(e)) return
  e.preventDefault()
  dragDepth = 0
  dragging.value = false
  // Gdy wybrana jest pętla, upuszczone pliki stają się jej slajdami.
  addFiles([...e.dataTransfer.files].map(f => api.pathForFile(f)), selected.value?.type === 'scene' ? selected.value : null)
}

/* ---------- klawiatura ---------- */
function onKey(e) {
  if (showSettings.value || managerOpen.value || textPopup.value || serviceModal.value || bibleOpen.value || e.target.closest?.('textarea, select, input:not([type=range]):not([type=checkbox]):not([type=color])') || e.ctrlKey || e.altKey || e.metaKey) return
  const onButton = !!e.target.closest?.('button, input')
  if (e.key === 'Enter' && !onButton) { e.preventDefault(); goLive() }
  else if (e.key === 'Escape') toggleHidden(true)
  else if (e.key === 'h' || e.key === 'H') toggleHidden()
  else if (e.key === 'f' || e.key === 'F') toggleFrozen()
  else if (e.key === 'F2' && selected.value && selected.value.type !== 'song') startRename(selected.value)
  else if (e.key === ' ' && !onButton && (bar.value || liveIsVideo.value)) { e.preventDefault(); togglePlay() }
  // Slajdy pieśni: strzałki w dół / w górę; PageDown / PageUp wysyłają też piloty do prezentacji.
  else if (['ArrowDown', 'ArrowRight', 'PageDown'].includes(e.key)) { e.preventDefault(); stepBy(1) }
  else if (['ArrowUp', 'ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); stepBy(-1) }
  // Pozostałe pojedyncze klawisze: skrót [x] slajdu pieśni albo cyfra = numer slajdu.
  else if (e.key.length === 1 && jumpToKey(e.key)) e.preventDefault()
}

const listeners = { keydown: onKey, dragenter: onDragEnter, dragleave: onDragLeave, dragover: onDragOver, drop: onDrop }
onMounted(() => {
  for (const [name, fn] of Object.entries(listeners)) window.addEventListener(name, fn)
})
onBeforeUnmount(() => { for (const [name, fn] of Object.entries(listeners)) window.removeEventListener(name, fn) })
</script>

<template>
  <div class="app" :class="{ drag: dragging }">
    <header>
      <button class="iconbtn" title="Zmień służbę" aria-label="Zmień służbę" @click="role = null"><Icon name="left" /></button>
      <Brand />
      <h1>Rzutnik</h1>
      <MirrorStatus />
      <span class="spacer"></span>
      <label v-if="displays.length > 1" class="screen">
        <span class="lbl-wide">Wyświetlaj na</span>
        <select v-model="displayId" :disabled="output.open" title="Ekran (rzutnik), na którym pojawi się obraz">
          <option v-for="d in displays" :key="d.id" :value="d.id">{{ displayLabel(d) }}</option>
        </select>
      </label>
      <button class="power" :class="{ on: output.open, waiting: output.waiting }" @click="power"
              :title="output.open || output.waiting ? 'Zamyka okno z obrazem na wybranym ekranie' : 'Otwiera okno z obrazem na wybranym ekranie'">
        <span class="dot"></span>
        {{ output.waiting ? 'Czekam na rzutnik… (anuluj)' : output.open ? 'Zakończ wyświetlanie' : 'Rozpocznij wyświetlanie' }}
      </button>
      <button class="guidebtn" :class="{ on: guideOpen }" :aria-pressed="guideOpen" aria-label="Krok po kroku" title="Przeprowadzi Cię przez wszystko, co trzeba zrobić przed nabożeństwem" @click="guideOpen = !guideOpen"><Icon name="route" /><span class="lbl-wide">Krok po kroku</span></button>
      <span class="np-wrap">
        <button class="iconbtn" :class="{ on: stageOpen || stage.msg || stage.timer || stage.win }" title="Ekran sceny — dla kaznodziei i zespołu: co na rzutniku i co dalej, czas kazania, wiadomości" aria-label="Ekran sceny" :aria-expanded="stageOpen" @click="stageOpen = !stageOpen; noticeOpen = listenOpen = false"><Icon name="stage" /></button>
        <StagePanel v-if="stageOpen" @close="stageOpen = false" />
      </span>
      <span class="np-wrap">
        <button class="iconbtn" :class="{ on: noticeOpen || kidsOnScreen.length }" title="Powiadomienia na rzutniku — wezwanie rodzica (Kids Club), ekran pytań (Q&A)" aria-label="Powiadomienia na rzutniku" :aria-expanded="noticeOpen" @click="noticeOpen = !noticeOpen; stageOpen = listenOpen = false"><Icon name="bell" /></button>
        <NoticePanel v-if="noticeOpen" @close="noticeOpen = false" />
      </span>
      <span class="np-wrap">
        <button :class="listen.on ? 'listenbtn' : 'iconbtn'" title="Pieśń po śpiewie — podpowiada pieśń, którą śpiewa zespół, i zapisuje kolejność z próby" aria-label="Pieśń po śpiewie" :aria-expanded="listenOpen" @click="listenOpen = !listenOpen; stageOpen = noticeOpen = false"><Icon name="music" /><span v-if="listen.on" class="ltxt" :class="{ bad: listen.state === 'error' }">{{ listen.state === 'error' ? 'Brak dźwięku' : listen.state === 'starting' ? 'Włączam…' : listen.rehearsing ? 'Zapisuję próbę' : 'Słucham' }}</span></button>
        <ListenPanel v-if="listenOpen" @close="listenOpen = false" />
      </span>
      <button class="iconbtn" title="Ustawienia aplikacji" aria-label="Ustawienia aplikacji" @click="showSettings = true"><Icon name="gear" /></button>
    </header>

    <p v-if="output.waiting" class="warn">
      <Icon name="missing" />
      <span>Rzutnik został odłączony. Obraz wróci sam, gdy tylko ekran pojawi się ponownie.</span>
    </p>
    <p v-else-if="displays.length < 2" class="warn">
      <Icon name="missing" />
      <span>Windows widzi tylko jeden ekran. Podłącz rzutnik i naciśnij <kbd>Win</kbd> + <kbd>P</kbd> → <b>Rozszerz</b>.
      Do tego czasu obraz otworzy się w zwykłym oknie.</span>
    </p>

    <main class="display" :class="{ wide: settings.propsFolded }">
      <section>
        <div class="tabs tabs-names" role="tablist">
          <button role="tab" :aria-selected="tab === 'materials'" title="Biblioteka" aria-label="Biblioteka" @click="tab = 'materials'"><Icon name="image" /><span class="tl">Biblioteka</span></button>
          <button role="tab" :aria-selected="tab === 'songs'" title="Pieśni na to nabożeństwo" aria-label="Pieśni" @click="tab = 'songs'"><Icon name="music" /><span class="tl">Pieśni</span><span v-if="serviceList.length" class="pill">{{ serviceList.length }}</span></button>
          <button role="tab" :aria-selected="tab === 'church'" title="Materiały — pliki z „Materiałów” w aplikacji (protokoły, instrukcje, pliki pomocnicze)" aria-label="Materiały" @click="tab = 'church'"><Icon name="folder" /><span class="tl">Materiały</span></button>
        </div>
        <MaterialsPanel v-if="tab === 'materials'" />
        <ChurchMaterials v-else-if="tab === 'church'" action="Do biblioteki" @added="tab = 'materials'" />
        <SongsPanel v-else />
      </section>

      <!-- Duży podgląd zostawia miejsce na wszystko, co jest pod nim (przyciski, film, następny slajd). -->
      <section class="center" :class="{ song: songGrid, few: songGrid && verses(selected).length <= 4 }" :style="{ '--reserve': reserve }">
        <div class="chead"><h2>Podgląd<span v-if="selected" class="h2name"> · {{ label(selected) }}</span></h2><button class="wall" :class="wall.cls" :disabled="!liveId || selectedLive" :title="liveId && !selectedLive ? 'Wróć do tego, co jest na rzutniku' : 'Co teraz widzi sala'" @click="selectedId = liveId"><i></i><span>Na rzutniku: <b>{{ wall.text }}</b></span></button></div>
        <!-- pieśń: podgląd i przyciski obok siebie u góry, a cała reszta wysokości — siatka slajdów -->
        <div class="toprow">
        <div class="topleft">
        <div class="frame">
          <div class="preview" :class="{ hiddenlive: liveId && hidden, frozenlive: liveId && frozen }">
            <div v-if="liveId && (hidden || frozen)" class="state" role="status">
              <span v-if="hidden"><Icon name="eyeoff" />UKRYTE <small>na rzutniku nic nie widać · <kbd>H</kbd> pokaż</small></span>
              <span v-if="frozen"><Icon name="freeze" />ZAMROŻONE <small>rzutnik stoi na: {{ frozenLabel }}</small></span>
            </div>
            <div v-if="!selected" class="placeholder">Wybierz coś z listy po lewej</div>
            <div v-else-if="selected.missing" class="placeholder">Nie znaleziono pliku:<br>{{ selected.path }}</div>
            <div v-else-if="!canGo" class="placeholder">{{ selected.type === 'song' ? 'Pieśń nie ma jeszcze tekstu' : selected.type === 'web' ? 'Wpisz adres strony po prawej' : 'Pętla jest pusta — dodaj slajdy po prawej' }}</div>
            <Stage v-else ref="previewStage" instant interact :item="selectedView" :mirror="mirroring" :frame="frameFor(previewFrameOn)" :follow-step="followStep" @video="onPreviewVideo" @step="onPreviewStep" @webmax="m => { if (selected?.type === 'web') selected.webMax = m }" />
            <div v-if="showLive" class="livepip">
            <button class="lp-open" :title="'Na rzutniku: ' + label(liveItem) + ' — kliknij, aby wrócić do tego materiału'" :aria-label="'Wróć do materiału na rzutniku: ' + label(liveItem)" @click="selectedId = liveId">
              <Stage ref="liveStage" :item="liveMini" :frame="frameFor(pipFrameOn)" :follow-step="liveFollow" :frozen="frozen" />
              <span class="lp-tag" :class="{ off: hidden, ice: frozen && !hidden }">{{ hidden ? 'UKRYTE' : frozen ? 'ZAMROŻONE' : 'NA ŻYWO' }}</span>
            </button>
            <div v-if="liveIsVideo" class="lp-ctl" role="group" aria-label="Film na rzutniku"><VideoBar :v="video" @toggle="toggleLive" @seek="seekLive" /></div>
            </div>
          </div>
        </div>

        <div v-if="bar" class="bar vctl"><VideoBar :v="bar" @toggle="toggleBar" @seek="seekBar" /></div>

        <div v-if="textDirty" class="bar pending">
          <span>Zmiany w tekście nie są jeszcze na rzutniku.</span>
          <button class="primary" @click="sendText"><Icon name="check" />Wyślij zmiany</button>
        </div>
        </div>

        <div class="bar ctl">
          <button class="go" :class="{ done: shownNow }" :disabled="!canGo" :title="shownNow ? 'To jest już na rzutniku' : 'Pokaż na rzutniku (Enter)'" @click="goLive"><Icon :name="shownNow ? 'check' : 'monitor'" />{{ shownNow ? 'Na rzutniku' : 'Wyświetl' }}</button>
          <template v-if="selected?.type === 'song' && canGo">
            <span class="navgrp">
            <button class="iconbtn solid" title="Poprzedni slajd (strzałka w lewo lub w górę)" aria-label="Poprzedni slajd" :disabled="selectedIndex === 0" @click="stepBy(-1)"><Icon name="left" /></button>
            <span class="time">{{ selectedIndex + 1 }} / {{ verses(selected).length }}</span>
            <button class="iconbtn solid" title="Następny slajd (strzałka w prawo lub w dół)" aria-label="Następny slajd" :disabled="selectedIndex >= verses(selected).length - 1" @click="stepBy(1)"><Icon name="right" /></button>
            </span>
            <button v-if="savedOrder(selected)" class="small ordtgl" :class="{ on: !!songOrder(selected) }" :aria-pressed="!!songOrder(selected)" :title="songOrder(selected) ? 'Teraz kolejność z próby — kliknij, żeby pokazać każdą zwrotkę raz, jak w tekście' : 'Teraz jak w tekście — kliknij, żeby wrócić do kolejności z próby'" @click="useSongOrder(selected, !songOrder(selected))"><Icon name="sort" />{{ songOrder(selected) ? 'Z próby' : 'Jak w tekście' }}</button>
          </template>
          <template v-if="selected?.type === 'scene' && canGo">
            <button class="iconbtn solid" title="Poprzedni slajd (strzałka w lewo lub w górę)" aria-label="Poprzedni slajd" @click="stepLoop(-1)"><Icon name="left" /></button>
            <span class="time">{{ selectedStep + 1 }} / {{ selectedView.slides.length }}</span>
            <button class="iconbtn solid" title="Następny slajd (strzałka w prawo lub w dół)" aria-label="Następny slajd" @click="stepLoop(1)"><Icon name="right" /></button>
            <button v-if="selected.id !== liveId" :aria-pressed="loopPlaying" title="Odtwarza pętlę tylko w podglądzie" @click="loopPlaying = !loopPlaying">
              <Icon :name="loopPlaying ? 'pause' : 'play'" />{{ loopPlaying ? 'Zatrzymaj podgląd' : 'Odtwórz podgląd' }}
            </button>
          </template>
          <button v-if="liveId" :class="{ active: hidden }" :aria-pressed="hidden" title="Chowa obraz na rzutniku (H)" @click="toggleHidden()"><Icon name="eyeoff" />{{ hidden ? 'Pokaż' : 'Ukryj' }}</button>
          <button v-if="liveId && (!liveIsVideo || frozen)" :class="{ ice: selectedFrozen }" :aria-pressed="selectedFrozen"
                  :title="selectedFrozen ? 'Odmraża rzutnik (F)' : 'Zatrzymuje rzutnik na tym, co jest teraz wyświetlane (F)'" @click="toggleFrozen">
            <Icon name="freeze" />{{ selectedFrozen ? 'Odmroź' : 'Zamroź' }}
          </button>
          <button v-if="nextSong" class="nextsong" :class="{ now: songEnd && shownNow }" :title="'Na podgląd: ' + label(nextSong)" @click="selectedId = nextSong.id"><span><small>Następna pieśń</small><b>{{ label(nextSong) }}</b></span><Icon name="right" /></button>
          <span class="notice" role="status">{{ busy || notice }}</span>
        </div>
        </div>

        <ol v-if="songGrid" ref="sgrid" class="sgrid" aria-label="Slajdy pieśni — kliknij, aby pokazać">
          <li v-for="(v, i) in verses(selected)" :key="i" :draggable="canOrder" :class="{ dragging: gdrag === i, over: gover === i && gdrag !== null && gdrag !== i }"
              @dragstart="gdrag = i" @dragend="gdrag = gover = null" @dragover.prevent="canOrder && (gover = i)" @drop.prevent="gridDrop(i)">
            <button :class="{ current: i === selectedIndex, live: onAir(i), ice: iceAt(i) }" :aria-current="i === selectedIndex ? 'step' : undefined" :title="v + (i < 9 ? '\n\n(klawisz ' + (i + 1) + ')' : '')" @click="setVerse(i)">
              <span class="sg-n" :class="{ key: verseKey(selected, i) !== String(i + 1) }" :aria-label="'Slajd ' + verseKey(selected, i)">{{ verseKey(selected, i) }}</span><span v-if="onAir(i) || iceAt(i)" class="sg-live" :class="{ ice: iceAt(i) }">{{ iceAt(i) ? 'ZAMROŻONE NA EKRANIE' : 'NA EKRANIE' }}</span><span class="sg-t">{{ v }}</span>
              <em v-if="onAir(i) && lyricsParts.length > 1" class="vpart" title="Ta część zwrotki jest teraz w napisach na streamie">stream {{ streamPart + 1 }}/{{ lyricsParts.length }}</em>
            </button>
            <span v-if="canOrder" class="sg-tools">
              <button class="iconbtn" title="Powtórz ten slajd zaraz po nim (np. refren)" aria-label="Powtórz slajd" @click="gridDup(i)"><Icon name="copy" /></button>
              <button v-if="verses(selected).length > 1" class="iconbtn" title="Usuń ten slajd z kolejności na to nabożeństwo (tekst pieśni zostaje)" aria-label="Usuń slajd z kolejności" @click="gridDel(i)"><Icon name="x" /></button>
            </span>
          </li>
          <li v-if="canOrder" class="sg-add">
            <button v-if="!addOpen" class="sg-add-btn" title="Dodaj slajd na koniec kolejności" @click="addOpen = true"><Icon name="plus" />Dodaj slajd</button>
            <div v-else class="sg-add-pick" role="group" aria-label="Dodaj slajd na koniec">
              <button v-for="(t, i) in rawVerses(selected)" :key="i" class="small" :title="t" @click="gridAdd(i)"><b>{{ rawVerseKey(selected, i) }}</b> {{ firstOf(i) }}</button>
              <button class="small" @click="addOpen = false">Anuluj</button>
            </div>
          </li>
        </ol>
        <div v-if="nextSlot" class="nextslide">
          <span class="nl">Następny slajd</span>
          <div class="mini"><Stage v-if="nextView" :item="nextView" /><span v-else class="mini-end">Ostatni slajd</span></div>
        </div>

        <p class="keys">
          <span><kbd>Enter</kbd> wyświetl</span><span><kbd>H</kbd> ukryj</span><span><kbd>F</kbd> zamroź</span>
          <span><kbd>←</kbd><kbd>→</kbd> slajd</span><span><kbd>1</kbd>–<kbd>9</kbd> slajd pieśni</span><span><kbd>Spacja</kbd> pauza filmu</span>
        </p>
      </section>

      <section class="props fixed-head" :class="{ folded: settings.propsFolded }">
        <button v-if="settings.propsFolded" class="iconbtn props-open" title="Pokaż ustawienia materiału" aria-label="Pokaż ustawienia materiału" aria-expanded="false" @click="settings.propsFolded = false"><Icon name="left" /></button>
        <template v-else>
        <div class="props-h"><h2>Ustawienia materiału</h2><button class="iconbtn" title="Zwiń — więcej miejsca na podgląd i slajdy" aria-label="Zwiń ustawienia" aria-expanded="true" @click="settings.propsFolded = true"><Icon name="right" /></button></div>
        <div class="props-body"><Inspector /></div>
        </template>
      </section>
    </main>

    <DisplayGuide v-if="guideOpen" @close="guideOpen = false" @settings="t => showSettings = t" />
    <AppSettings v-if="showSettings" :start="typeof showSettings === 'string' ? showSettings : undefined" @close="showSettings = false" />
    <SongManager v-if="managerOpen" />
    <TextPopup v-if="textPopup" />
    <ServiceImport v-if="serviceModal" />
    <BiblePopup v-if="bibleOpen" />
  </div>
</template>
