<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Icon from '@/components/common/Icon.vue'
import Thumb from '@/components/common/Thumb.vue'
import TextStyle from '@/components/display/TextStyle.vue'
import ColorAlpha from '@/components/common/ColorAlpha.vue'
import qrcode from 'qrcode-generator'
import { openPilot, pilot } from '@/services/preacherPilot'
import {
  COUNTDOWN, liveId, nextServiceStart, sendText, KIND, entrySlide, frozenAt, itemById, items, label, pickFiles, removeEntry, selected, selectedStep, setLoopStep, settings, textPopup, uid,
  rawVerseKey, rawVerses, savedOrder, setSongOrder, songOrder, useSongOrder,
} from '@/stores'

const startLabel = computed(() => new Date(nextServiceStart.value).toLocaleString('pl', { weekday: 'long', hour: '2-digit', minute: '2-digit' }))
// „Za N minut” liczy się od kliknięcia; wyświetlany tekst od razu dostaje nowy czas.
function startCountdown() {
  selected.value.target = Date.now() + Math.max(1, +selected.value.minutes || 5) * 60000
  if (selected.value.id === liveId.value) sendText()
}
// pilot kaznodziei: kod QR z kluczem tej sesji (przy prezentacji)
const pilotOpen = ref(false)
const pilotQr = computed(() => { if (!pilot.url) return ''; const q = qrcode(0, 'M'); q.addData(pilot.url); q.make(); return q.createSvgTag({ cellSize: 6, margin: 3, scalable: true }) })
const phoneOn = computed(() => pilot.phones && Date.now() - pilot.seen < 120000)
function showPilot() { openPilot(); pilotOpen.value = !pilotOpen.value }
// adres pilota do wysłania (np. komunikatorem), gdy kaznodzieja nie skanuje kodu
const pilotCopied = ref(false)
function copyPilot() { navigator.clipboard.writeText(pilot.url).then(() => { pilotCopied.value = true; setTimeout(() => { pilotCopied.value = false }, 2000) }).catch(() => {}) }
const loopCandidates = computed(() => items.value.filter(i => i.type !== 'scene' && !i.hidden && !i.lib))
const secondsLabel = ms => (ms / 1000).toLocaleString('pl', { maximumFractionDigits: 2 }) + ' s'

// Kolejność pieśni na to nabożeństwo (np. ustalona na próbie: refren 2 razy, inna kolejność zwrotek)
const inService = computed(() => selected.value?.type === 'song' && settings.service.some(e => e.songId === selected.value.id))
const order = computed(() => savedOrder(selected.value) || []) // zapisana (także gdy teraz zwykły widok)
const orderOn = computed(() => !!songOrder(selected.value))
const ordering = ref(false)
watch(() => selected.value?.id, () => { ordering.value = false })
const orderAdd = (i: number) => setSongOrder(selected.value, [...order.value, i])
const orderDrop = (at: number) => setSongOrder(selected.value, order.value.filter((_, k) => k !== at))
// przeciąganie i strzałki w edytorze kolejności
const odrag = ref<number | null>(null), oover = ref<number | null>(null)
function orderMove(from: number, to: number) {
  if (to < 0 || to >= order.value.length) return
  const l = [...order.value]; l.splice(to, 0, ...l.splice(from, 1)); setSongOrder(selected.value, l)
}
function orderDropAt(k: number) { if (odrag.value != null && odrag.value !== k) orderMove(odrag.value, k); odrag.value = oover.value = null }
// nowa kolejność zaczyna się od tekstu z refrenem po każdej zwrotce (najczęstszy układ), gdy pieśń ma refren [R]
function orderStart() {
  ordering.value = true
  if (order.value.length) { useSongOrder(selected.value, true); return }
  const n = rawVerses(selected.value).length, keys = Array.from({ length: n }, (_, i) => rawVerseKey(selected.value, i).toUpperCase())
  const r = keys.indexOf('R'), base = Array.from({ length: n }, (_, i) => i)
  setSongOrder(selected.value, r < 0 ? base : base.filter(i => i !== r).flatMap(i => [i, r]))
}
function orderDelete() { setSongOrder(selected.value, null); ordering.value = false }
const firstOf = (i: number) => (rawVerses(selected.value)[i] || '').split(String.fromCharCode(10))[0]

function addToLoop(e: Event) {
  const pick = e.target as HTMLSelectElement
  if (pick.value) selected.value.entries.push({ key: uid(), ref: pick.value, seconds: null })
  pick.value = ''
}
function moveEntry(from, to) {
  const list = selected.value.entries
  list.splice(to, 0, ...list.splice(from, 1))
}
// Strona internetowa: adres (bez „https://” dopisuje się sam), przewijanie ekranami.
function setUrl(e: Event) {
  let u = (e.target as HTMLInputElement).value.trim()
  if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u
  if (u === selected.value.url) return
  selected.value.url = u; selected.value.scroll = 0; selected.value.webMax = undefined
  if (!selected.value.name) try { selected.value.name = new URL(u).hostname.replace(/^www\./, '') } catch { /* zły adres */ }
}
// Układanie slajdów przeciąganiem.
const dragFrom = ref(null)
const dragTo = ref(null)
function dropEntry(i) {
  if (dragFrom.value != null && dragFrom.value !== i) moveEntry(dragFrom.value, i)
  dragFrom.value = dragTo.value = null
}
</script>

<template>
  <div v-if="!selected" class="empty">Wybierz element z listy.</div>

  <!-- tekst -->
  <template v-else-if="selected.type === 'text'">
    <div class="labelrow">
      <label for="tText">Treść</label>
      <button class="small" title="Otwórz tekst w dużym oknie" @click="textPopup = selected"><Icon name="expand" />Powiększ</button>
    </div>
    <textarea id="tText" v-model="selected.text" placeholder="Wpisz tekst…"></textarea>
    <div v-if="selected.text.includes(COUNTDOWN)" class="cd-box">
      <label for="cdMode">Odliczanie do</label>
      <select id="cdMode" v-model="selected.countMode">
        <option value="service">najbliższego nabożeństwa{{ nextServiceStart ? ' (' + startLabel + ')' : '' }}</option>
        <option value="minutes">za podaną liczbę minut</option>
      </select>
      <div v-if="selected.countMode === 'minutes'" class="row2">
        <div><label for="cdMin">Minut</label><input id="cdMin" v-model.number="selected.minutes" type="number" min="1" max="600"></div>
        <div><label>&nbsp;</label><button class="wide" @click="startCountdown"><Icon name="play" />{{ selected.target ? 'Od nowa' : 'Start' }}</button></div>
      </div>
      <p v-if="selected.countMode === 'service' && !nextServiceStart" class="note bad">Nie ma zaplanowanego nabożeństwa — odliczanie pokaże kreski.</p>
      <label for="cdEnd">Tekst po zakończeniu</label>
      <input id="cdEnd" v-model="selected.endText" type="text" placeholder="np. Zaraz zaczynamy!">
    </div>
    <p v-else class="note">Wpisz <b>{{ COUNTDOWN }}</b> w treść, żeby pokazać odliczanie czasu.</p>
    <TextStyle :model="selected" />
  </template>

  <!-- pieśń -->
  <template v-else-if="selected.type === 'song'">
    <div class="row-num">
      <div><label for="sNum">Numer</label><input id="sNum" v-model="selected.number" type="text" inputmode="numeric"></div>
      <div><label for="sTitle">Tytuł</label><input id="sTitle" v-model="selected.title" type="text"></div>
    </div>
    <div v-if="inService" class="sorder" :class="{ on: orderOn }">
      <div class="sorder-h">
        <label>Kolejność na to nabożeństwo</label>
        <button v-if="!order.length" class="small" title="Np. ustalona na próbie: refren dwa razy, inna kolejność zwrotek" @click="orderStart"><Icon name="sort" />Ustaw z próby</button>
        <button v-else-if="!ordering" class="small" title="Zmień kolejność z próby" @click="orderStart"><Icon name="pencil" />Zmień</button>
      </div>
      <div v-if="order.length && !ordering" class="seg" role="radiogroup" aria-label="Kolejność slajdów">
        <button role="radio" :aria-checked="!orderOn" :class="{ on: !orderOn }" title="Każda zwrotka i refren raz, jak w tekście pieśni" @click="useSongOrder(selected, false)">Jak w tekście</button>
        <button role="radio" :aria-checked="orderOn" :class="{ on: orderOn }" title="Kolejność ustalona na próbie — rzutnik, strzałki i ekran sceny idą po niej" @click="useSongOrder(selected, true)">
          Z próby<span class="sorder-seq"><span v-for="(i, k) in order" :key="k" class="vnum key">{{ rawVerseKey(selected, i) }}</span></span>
        </button>
      </div>
      <template v-if="ordering">
        <p class="note">Przeciągnij, żeby zmienić kolejność. Ten sam slajd może być kilka razy (np. refren).</p>
        <ol class="ord-list" aria-label="Kolejność z próby">
          <li v-for="(i, k) in order" :key="k" draggable="true" :class="{ dragging: odrag === k, over: oover === k && odrag !== null && odrag !== k }"
              @dragstart="odrag = k" @dragend="odrag = oover = null" @dragover.prevent="oover = k" @drop.prevent="orderDropAt(k)">
            <span class="ord-grip" aria-hidden="true">⋮⋮</span>
            <span class="vnum key">{{ rawVerseKey(selected, i) }}</span>
            <span class="ord-t" :title="rawVerses(selected)[i]">{{ firstOf(i) }}</span>
            <button class="iconbtn ord-mv" :disabled="k === 0" title="Wyżej" aria-label="Przesuń wyżej" @click="orderMove(k, k - 1)"><Icon name="up" /></button>
            <button class="iconbtn ord-mv" :disabled="k === order.length - 1" title="Niżej" aria-label="Przesuń niżej" @click="orderMove(k, k + 1)"><Icon name="down" /></button>
            <button class="iconbtn danger" title="Usuń z kolejności" aria-label="Usuń z kolejności" @click="orderDrop(k)"><Icon name="x" /></button>
          </li>
          <li v-if="!order.length" class="ord-empty">Pusto — dodaj slajdy poniżej.</li>
        </ol>
        <span class="ord-add-l">Dodaj na koniec</span>
        <div class="ord-add">
          <button v-for="(v, i) in rawVerses(selected)" :key="i" class="small" :title="'Dodaj na koniec: ' + v" @click="orderAdd(i)"><Icon name="plus" /><span class="vnum key">{{ rawVerseKey(selected, i) }}</span><span class="ord-t">{{ firstOf(i) }}</span></button>
        </div>
        <div class="sorder-h"><button class="small" @click="orderDelete"><Icon name="trash" />Usuń kolejność</button><span class="spacer"></span><button class="small primary" @click="ordering = false"><Icon name="check" />Gotowe</button></div>
      </template>
    </div>
    <!-- slajdy pieśni — w środku, pod podglądem (Control.vue: .sgrid) -->
    <details class="fold">
      <summary><Icon name="pencil" />Edytuj tekst pieśni<Icon name="down" class="fold-arrow" /></summary>
      <div class="labelrow">
        <label for="sText">Pusta linia = nowy slajd, [2] na początku = skrót</label>
        <button class="small" title="Otwórz tekst w dużym oknie" @click="textPopup = selected"><Icon name="expand" />Powiększ</button>
      </div>
      <textarea id="sText" v-model="selected.text" placeholder="Pierwsza zwrotka…&#10;&#10;Refren…"></textarea>
    </details>
    <details class="fold">
      <summary><Icon name="text" />Wygląd wszystkich pieśni<Icon name="down" class="fold-arrow" /></summary>
      <TextStyle :model="settings.songStyle" />
    </details>
  </template>

  <!-- pętla -->
  <template v-else-if="selected.type === 'scene'">
    <button class="primary wide" @click="pickFiles(selected)"><Icon name="plus" />Dodaj slajdy</button>
    <!-- prezentacja: pilot w telefonie kaznodziei (kod QR) -->
    <div v-if="selected.auto === false" class="pilot-box">
      <button class="wide" @click="showPilot"><Icon name="qr" />{{ pilotOpen ? 'Schowaj kod pilota' : 'Pilot dla kaznodziei (kod QR)' }}</button>
      <template v-if="pilotOpen">
        <div class="pilot-qr" v-html="pilotQr"></div>
        <div class="pilot-url"><input :value="pilot.url" readonly aria-label="Adres pilota" @focus="($event.target as HTMLInputElement).select()"><button class="small" @click="copyPilot">{{ pilotCopied ? 'Skopiowano' : 'Kopiuj' }}</button></div>
        <p class="note">Kaznodzieja skanuje kod telefonem i sam przełącza slajdy — także z innej sieci (wystarczy internet). Kod działa do zamknięcia aplikacji. Najpierw wyświetl prezentację na rzutniku.</p>
        <p class="note" :class="{ ok: phoneOn }">{{ phoneOn ? 'Telefon połączony.' : 'Telefon jeszcze się nie połączył.' }}</p>
      </template>
    </div>
    <div v-if="!selected.entries.length" class="empty">Wybierz kilka zdjęć, filmów, PDF lub prezentacji naraz albo przeciągnij je na okno.</div>
    <ol v-else class="members">
      <li v-for="(e, i) in selected.entries" :key="e.key" draggable="true" title="Kliknij, aby zobaczyć ten slajd"
          @click="entrySlide(selected, i) >= 0 && setLoopStep(entrySlide(selected, i))"
          :class="{ current: entrySlide(selected, i) === selectedStep, ice: frozenAt?.id === selected.id && entrySlide(selected, i) === frozenAt.step % (selected.entries.length || 1), dragging: dragFrom === i, over: dragTo === i && dragFrom !== null && dragFrom !== i }"
          @dragstart="dragFrom = i" @dragend="dragFrom = dragTo = null"
          @dragover.prevent="dragTo = i" @drop.prevent="dropEntry(i)">
        <Thumb :item="itemById(e.ref)" />
        <span class="name">{{ label(itemById(e.ref)) }}</span>
        <input v-if="itemById(e.ref)?.type !== 'video'" v-model.number="e.seconds" class="secs" type="number" @click.stop min="1" max="3600"
               :placeholder="selected.seconds == null ? undefined : String(selected.seconds)" title="Czas tego slajdu w sekundach (puste = domyślny)" aria-label="Czas slajdu w sekundach">
        <button class="iconbtn" :disabled="i === 0" title="Wyżej" aria-label="Przesuń wyżej" @click.stop="moveEntry(i, i - 1)"><Icon name="up" /></button>
        <button class="iconbtn" :disabled="i === selected.entries.length - 1" title="Niżej" aria-label="Przesuń niżej" @click.stop="moveEntry(i, i + 1)"><Icon name="down" /></button>
        <button class="iconbtn danger" title="Usuń z pętli" aria-label="Usuń z pętli" @click.stop="removeEntry(selected, i)"><Icon name="x" /></button>
      </li>
    </ol>

    <label for="lSec">Czas slajdu: {{ selected.seconds }} s</label>
    <input id="lSec" v-model.number="selected.seconds" type="range" min="1" max="60" step="1">
    <p class="note">Inny czas dla pojedynczego slajdu wpisz w polu przy nim. Filmy grają do końca.</p>

    <label class="check"><input type="checkbox" :checked="selected.auto !== false" @change="selected.auto = ($event.target as HTMLInputElement).checked"> Przełączaj slajdy automatycznie</label>
    <p class="note">Prezentacje importują się z wyłączonym automatem. Po wyłączeniu pętla czeka — slajdy zmieniasz strzałkami pod podglądem, klawiszami <kbd>↓</kbd> <kbd>↑</kbd> albo klikając slajd na liście.</p>

    <label for="lTrans">Przejście między slajdami</label>
    <select id="lTrans" v-model="selected.transition">
      <option value="fade">Przenikanie</option>
      <option value="none">Brak (ostre cięcie)</option>
    </select>
    <template v-if="selected.transition !== 'none'">
      <label for="lFade">Czas przejścia: {{ secondsLabel(selected.fadeMs) }}</label>
      <input id="lFade" v-model.number="selected.fadeMs" type="range" min="100" max="3000" step="50">
    </template>

    <label for="lVol">Głośność filmów: {{ Math.round(selected.volume * 100) }}%</label>
    <input id="lVol" v-model.number="selected.volume" type="range" min="0" max="1" step="0.05">

    <template v-if="loopCandidates.length">
      <label for="lAdd">Dodaj z Biblioteki</label>
      <select id="lAdd" @change="addToLoop">
        <option value="">Wybierz…</option>
        <option v-for="c in loopCandidates" :key="c.id" :value="c.id" :disabled="c.missing">{{ KIND[c.type] }}: {{ label(c) }}</option>
      </select>
    </template>
  </template>

  <!-- strona internetowa -->
  <template v-else-if="selected.type === 'web'">
    <label for="wUrl">Adres strony</label>
    <input id="wUrl" style="width:100%" :value="selected.url" type="text" inputmode="url" placeholder="np. https://www.biblia.info.pl" spellcheck="false" @change="setUrl($event)" @keydown.enter="setUrl($event)">
    <p class="note">Strona otwiera się w osobnym, zamkniętym oknie (bez dostępu do komputera). W podglądzie da się klikać, przewijać kółkiem i pisać jak w przeglądarce — to samo dzieje się na rzutniku (np. zgoda na pliki cookie, odtworzenie filmu, przycisk pełnego ekranu w odtwarzaczu — film wypełnia wtedy ekran rzutnika).</p>
    <label for="wZoom">Powiększenie</label>
    <select id="wZoom" v-model.number="selected.zoom">
      <option v-for="z in [0.75, 1, 1.25, 1.5, 1.75, 2]" :key="z" :value="z">{{ Math.round(z * 100) }}%</option>
    </select>
  </template>

  <!-- zdjęcie / film -->
  <template v-else>
    <label for="mFit">Dopasowanie</label>
    <select id="mFit" v-model="selected.fit">
      <option value="contain">Cały obraz (z pasami)</option>
      <option value="cover">Wypełnij ekran (przycina)</option>
    </select>
    <ColorAlpha v-if="selected.fit !== 'cover'" :model="selected" label="Tło obok obrazu (pasy)" empty="#000000ff" />
    <p v-if="selected.fit !== 'cover'" class="note">Czarny = rzutnik w tym miejscu nie świeci — na ścianie widać tylko obraz. Przezroczyste (0%) pokaże pulpit Windows z ekranu rzutnika.</p>
    <label v-if="selected.type === 'video'" class="check">
      <input v-model="selected.loop" type="checkbox"> Odtwarzaj w kółko
    </label>
  </template>
</template>

<style scoped>
.sorder { margin: 4px 0 10px; padding: 8px 10px; border-radius: 10px; background: color-mix(in srgb, var(--text) 5%, transparent); display: grid; gap: 6px; }
.sorder-h { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.sorder-h label { margin: 0 auto 0 0; }
.sorder-seq { display: flex; flex-wrap: wrap; gap: 4px; margin: 0; }
.sorder-seq .vnum { margin: 0; }
.ord-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
.ord-list li { display: flex; align-items: center; gap: 6px; min-width: 0; padding: 4px 4px 4px 6px; border: 1px solid var(--line); border-radius: 9px; background: var(--panel2); cursor: grab; font-size: 13px; }
.ord-list li.dragging { opacity: .4; }
.ord-list li.over { border-color: var(--accent); box-shadow: inset 0 2px 0 var(--accent); }
.ord-list li.ord-empty { cursor: default; color: var(--muted); justify-content: center; border-style: dashed; }
.ord-list .iconbtn { width: 26px; height: 26px; flex: none; }
.ord-list .iconbtn :deep(svg) { width: 14px; height: 14px; }
.ord-grip { flex: none; color: var(--muted); font-size: 11px; letter-spacing: -2px; opacity: .6; }
.ord-list .ord-mv { display: none; } /* strzałki (bez myszy: klawiatura) — po najechaniu albo fokusie; zwykle wystarczy przeciągnąć */
.ord-list li:hover .ord-mv, .ord-list li:focus-within .ord-mv { display: inline-grid; }
.ord-t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ord-add-l { margin-top: 4px; color: var(--muted); font-size: 12px; }
.ord-add { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; }
.ord-add button { justify-content: flex-start; gap: 5px; min-width: 0; padding: 4px 8px; text-align: left; font-weight: 400; }
.ord-add button :deep(svg) { width: 12px; height: 12px; flex: none; color: var(--accent); }
.ord-add .ord-t { color: var(--muted); font-size: 12px; }
.sorder-h .spacer { flex: 1; }
.sorder .note { margin: 0; }
.sorder.on { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 45%, transparent); }
.seg { display: grid; grid-template-columns: auto 1fr; gap: 2px; padding: 2px; border-radius: 9px; background: color-mix(in srgb, var(--text) 7%, transparent); }
.seg button { min-height: 30px; padding: 4px 10px; border: 0; border-radius: 7px; background: transparent; font-size: 12.5px; justify-content: flex-start; gap: 8px; color: var(--muted); }
.seg button.on { background: var(--panel3, var(--panel)); color: var(--text); box-shadow: 0 1px 3px rgba(0, 0, 0, .3); }
.seg .sorder-seq { flex-wrap: wrap; gap: 3px; }
.seg .vnum { font-size: 11.5px; }
</style>
