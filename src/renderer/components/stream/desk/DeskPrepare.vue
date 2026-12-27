<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Icon from '@/components/common/Icon.vue'
import InfoTip from '@/components/common/InfoTip.vue'
import { settings, uid } from '@/stores'
import { ask } from '@/utils/ask'
import { H, W, studio } from '@/services/studio/state'
import { drawPreset } from '@/services/studio/scenes'
import { recordText } from '@/services/studio/paint'
import { PRESET_KINDS, blankPreset, dropPreset, ensurePresets, presetEdited, presetThumb, presetsOf } from '@/services/studio/presets'
import { useDesk } from '@/composables/stream/useStreamDesk'
import type { Preset } from '@/types'
import { applyLooks, looksFromDrive, looksFromFile, looksToDrive, looksToFile } from '@/services/studio/looksSync'
import BannerSettings from './BannerSettings.vue'
import CountdownLook from './CountdownLook.vue'
import EndLook from './EndLook.vue'
import LifeLook from './LifeLook.vue'
import LowerLook from './LowerLook.vue'
import PrayerLook from './PrayerLook.vue'
import QrLook from './QrLook.vue'
import VerseLook from './VerseLook.vue'

// Przygotowanie: tu powstają presety (cały wygląd plansz i nakładek) — w Studio zostaje już tylko ich wybór.
const { prepKind, prepId } = useDesk()
ensurePresets()
const list = computed(() => presetsOf(prepKind.value))
const preset = computed<Preset | null>(() => list.value.find(p => p.id === prepId.value) || list.value[0] || null)
// lista z miniaturami: preset poznaje się po wyglądzie, nie po opisie; rysowane po chwili spokoju, nie przy każdym ruchu suwaka
const thumbs = ref<Record<string, string>>({})
let thumbTimer = 0
const redrawThumbs = () => { thumbs.value = Object.fromEntries(list.value.map(p => [p.id, presetThumb(p)])) }
watch(() => JSON.stringify(list.value), () => { clearTimeout(thumbTimer); thumbTimer = window.setTimeout(redrawThumbs, 400) })
onMounted(() => { redrawThumbs(); thumbTimer = window.setTimeout(redrawThumbs, 1500) })
onBeforeUnmount(() => clearTimeout(thumbTimer))
function add() { const p = blankPreset(prepKind.value); settings.studioPresets.push(p); prepId.value = p.id }
function duplicate() { const p = preset.value, c = { ...JSON.parse(JSON.stringify(p)), id: uid(), name: p.name + ' (kopia)' }; settings.studioPresets.push(c); prepId.value = c.id }
async function remove() { if (await ask('Usunąć preset „' + preset.value.name + '”?')) { dropPreset(preset.value); prepId.value = '' } }
watch(() => JSON.stringify(preset.value?.data), () => { if (preset.value) presetEdited(preset.value) })

// Przeniesienie wyglądów na inny komputer: Dysk Google (to samo konto) albo plik.
const sync = ref(''), syncBad = ref(false), syncBusy = ref(false)
const syncOpen = ref(false) // „Przenieś…”: rzadko używane — schowane za przyciskiem obok rodzajów presetów
const say = (t: string, bad = false) => { sync.value = t; syncBad.value = bad }
async function toDrive() {
  syncBusy.value = true; const r = await looksToDrive(); syncBusy.value = false
  say(r.error || 'Wysłane na Dysk (' + settings.studioPresets.length + ' presetów). Na drugim komputerze: „Pobierz z Dysku”.', !!r.error)
}
async function take(pack, from: string) {
  if (!(await ask('Zastąpić wyglądy na tym komputerze tymi ' + from + '? Obecne presety (' + settings.studioPresets.length + ') zostaną nadpisane.'))) return
  const r = applyLooks(pack)
  prepId.value = ''
  say(r.error || 'Wczytano ' + r.count + ' presetów. Grafiki z Biblioteki muszą być też na tym komputerze.', !!r.error)
}
async function fromDrive() {
  syncBusy.value = true; const r = await looksFromDrive(); syncBusy.value = false
  if (r.error) return say(r.error, true)
  take(r.pack, 'z Dysku (zapisane ' + new Date(r.at).toLocaleString('pl', { dateStyle: 'short', timeStyle: 'short' }) + ')')
}
async function fromFile() { const r = await looksFromFile(); if (r.error) say(r.error, true); else if (r.pack) take(r.pack, 'z pliku') }

// duży podgląd presetu: własne płótno, niezależne od podglądu i wizji. Najwyżej 15 razy na sekundę, w trakcie transmisji 5:
// dawniej przy każdym odświeżeniu ekranu (laptop 120 Hz — 120 pełnych scen na sekundę), co zajmowało proces GPU,
// przez który idzie też koder — transmisja spadała do 0–4 kl./s, gdy ktoś otworzył „Przygotowanie”.
const canvas = ref<HTMLCanvasElement | null>(null)
let frame = 0
function draw() {
  const c = canvas.value, p = preset.value
  if (c && p && document.visibilityState === 'visible') {
    const ctx = c.getContext('2d')
    ctx.setTransform(c.width / W, 0, 0, c.height / H, 0, 0)
    recordText(true)
    try { drawPreset(ctx, p.kind, p.data, performance.now(), true) } finally { boxes = recordText(false) || [] }
    outline(ctx)
  }
  // szybko (15 kl./s) tylko przez 3 s po ruchu myszy nad podglądem albo zmianie presetu; w spoczynku 4 kl./s, w transmisji 2
  const busy = performance.now() - busyAt < 3000
  frame = window.setTimeout(draw, studio.live ? (busy ? 200 : 500) : busy ? 66 : 250)
}
let busyAt = 0
const wake = () => { const was = performance.now() - busyAt < 3000; busyAt = performance.now(); if (!was) { clearTimeout(frame); draw() } }
watch(() => JSON.stringify(preset.value?.data) + preset.value?.id, wake)
onMounted(() => { studio.prepOpen = true; draw() })

// Napisy na podglądzie: kliknięcie zaznacza napis, przeciąganie przesuwa (przyciąga do środka), okienko — kolor, rozmiar,
// odstęp liter, czcionka, styl. Prawy przycisk — nowe pole tekstowe. Zmiany zapisują się w presecie:
// tx (klucz napisu → zmiany), texts (własne pola).
type Box = { key: string, x: number, y: number, w: number, h: number }
type Edit = { dx?: number, dy?: number, s?: number, c?: string, ls?: number, f?: string, b?: boolean, i?: boolean, u?: boolean, o?: number, sh?: boolean }
type UserText = { id: string, str: string, x: number, y: number }
let boxes: Box[] = []
const sel = ref(''), hover = ref(''), pop = ref<{ x: number, y: number } | null>(null), menu = ref<{ x: number, y: number, lx: number, ly: number } | null>(null)
let snapX = false, snapY = false
const txHost = () => { const p = preset.value; return p ? (p.kind === 'banner' ? p.data.banner : p.data) : null }
const txMap = (): Record<string, Edit> | null => txHost()?.tx || null
const editNow = computed<Edit>(() => (sel.value && txMap()?.[sel.value]) || {})
const edited = computed(() => Object.keys(txMap() || {}).length + (txHost()?.texts?.length || 0))
const userText = computed<UserText | null>(() => (sel.value.startsWith('u:') && txHost()?.texts?.find((u: UserText) => 'u:' + u.id === sel.value)) || null)
function setEdit(patch: Edit) {
  const host = txHost(), k = sel.value
  if (!host || !k) return
  const tx = host.tx || (host.tx = {}), cur = { ...(tx[k] || {}), ...patch }
  for (const f of ['dx', 'dy', 'ls'] as const) if (!cur[f]) delete cur[f]
  if (!cur.s || cur.s === 100) delete cur.s
  if (cur.o == null || cur.o >= 100) delete cur.o
  if (!cur.c) delete cur.c
  if (!cur.f) delete cur.f
  for (const f of ['b', 'i', 'sh'] as const) if (cur[f] == null) delete cur[f]
  if (!cur.u) delete cur.u
  if (Object.keys(cur).length) tx[k] = cur; else delete tx[k]
}
// przełącznik stylu: brak → włączony → wyłączony (wyłączony też coś znaczy, np. tytuł z kursywą bez kursywy) → jak w presecie
const cycle = (v?: boolean) => (v == null ? true : v ? false : undefined)
async function resetAll() { const h = txHost(); if (h && await ask('Przywrócić wszystkie napisy tego presetu (miejsce, kolor, rozmiar, styl) i usunąć dodane pola?')) { delete h.tx; delete h.texts; sel.value = '' } }
watch(() => preset.value?.id, () => { sel.value = ''; hover.value = ''; menu.value = null })
// siatka (12 × 6) i linie przez środek, gdy coś jest zaznaczone; przyciąganie — linia środka podświetlona
function outline(ctx: CanvasRenderingContext2D) {
  const c = ctx.canvas
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  if (sel.value) {
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(128,128,128,0.3)'
    ctx.beginPath()
    for (let i = 1; i < 12; i++) { const x = Math.round(c.width * i / 12) + 0.5; ctx.moveTo(x, 0); ctx.lineTo(x, c.height) }
    for (let i = 1; i < 6; i++) { const y = Math.round(c.height * i / 6) + 0.5; ctx.moveTo(0, y); ctx.lineTo(c.width, y) }
    ctx.stroke()
    ctx.setLineDash([6, 5])
    for (const [on, x0, y0, x1, y1] of [[snapX, c.width / 2, 0, c.width / 2, c.height], [snapY, 0, c.height / 2, c.width, c.height / 2]] as [boolean, number, number, number, number][]) {
      ctx.lineWidth = on ? 2 : 1; ctx.strokeStyle = on ? '#ff3ea5' : 'rgba(246,168,54,0.55)'
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke()
    }
    ctx.setLineDash([])
  }
  if (!sel.value && !hover.value) return
  for (const b of boxes) {
    if (b.key !== sel.value && b.key !== hover.value) continue
    const on = b.key === sel.value
    ctx.lineWidth = 3; ctx.setLineDash([]); ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.strokeRect(b.x - 5, b.y - 5, b.w + 10, b.h + 10)
    ctx.lineWidth = on ? 2 : 1.5; ctx.setLineDash(on ? [] : [5, 4]); ctx.strokeStyle = on ? '#f6a836' : '#ffffff'; ctx.strokeRect(b.x - 5, b.y - 5, b.w + 10, b.h + 10)
  }
  ctx.setLineDash([])
}
const at = (e: MouseEvent) => { const c = canvas.value, r = c.getBoundingClientRect(); return { x: (e.clientX - r.left) * c.width / r.width, y: (e.clientY - r.top) * c.height / r.height } }
const hit = (x: number, y: number) => { for (let i = boxes.length - 1; i >= 0; i--) { const b = boxes[i]; if (x >= b.x - 6 && x <= b.x + b.w + 6 && y >= b.y - 6 && y <= b.y + b.h + 6) return b.key } return '' }
const bounds = (k: string) => { const m = boxes.filter(b => b.key === k); if (!m.length) return null; const x0 = Math.min(...m.map(b => b.x)), y0 = Math.min(...m.map(b => b.y)); return { x0, y0, x1: Math.max(...m.map(b => b.x + b.w)), y1: Math.max(...m.map(b => b.y + b.h)) } }
function placePop(k: string) {
  const c = canvas.value, b = bounds(k)
  if (!c || !b) { pop.value = null; return }
  const r = c.getBoundingClientRect(), z = r.width / c.width
  pop.value = { x: c.offsetLeft + Math.max(0, Math.min(r.width - 330, b.x0 * z)), y: c.offsetTop + Math.min(r.height - 20, b.y1 * z + 10) }
}
let drag: { x: number, y: number, dx: number, dy: number, moved: boolean, cx: number, cy: number } | null = null
function down(e: PointerEvent) {
  if (e.button !== 0) return
  menu.value = null
  const p = at(e), k = hit(p.x, p.y)
  sel.value = k
  if (!k) { pop.value = null; return }
  const ed = txMap()?.[k] || {}, b = bounds(k)
  drag = { x: e.clientX, y: e.clientY, dx: ed.dx || 0, dy: ed.dy || 0, moved: false, cx: b ? (b.x0 + b.x1) / 2 : 0, cy: b ? (b.y0 + b.y1) / 2 : 0 }
  canvas.value.setPointerCapture(e.pointerId)
  placePop(k)
}
function move(e: PointerEvent) {
  wake()
  if (!drag) { const p = at(e); hover.value = hit(p.x, p.y); return }
  const c = canvas.value, r = c.getBoundingClientRect(), z = c.width / r.width
  let mx = (e.clientX - drag.x) * z, my = (e.clientY - drag.y) * z // w pikselach płótna
  if (!drag.moved && Math.hypot(mx, my) < 3) return
  drag.moved = true; pop.value = null
  // przyciąganie środka napisu do środka obrazu (Alt — bez przyciągania)
  snapX = !e.altKey && Math.abs(drag.cx + mx - c.width / 2) < 8; if (snapX) mx = c.width / 2 - drag.cx
  snapY = !e.altKey && Math.abs(drag.cy + my - c.height / 2) < 8; if (snapY) my = c.height / 2 - drag.cy
  setEdit({ dx: Math.round(drag.dx + mx * W / c.width), dy: Math.round(drag.dy + my * H / c.height) })
}
function up() { if (drag?.moved) setTimeout(() => placePop(sel.value), 80); drag = null; snapX = snapY = false }
function onKey(e: KeyboardEvent) {
  if (!sel.value) return
  if (e.key === 'Escape') { sel.value = ''; return }
  if (e.key === 'Delete' && userText.value) { removeUser(); return }
  const step = e.shiftKey ? 20 : 4, d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
  if (!d) return
  e.preventDefault(); setEdit({ dx: (editNow.value.dx || 0) + d[0], dy: (editNow.value.dy || 0) + d[1] }); setTimeout(() => placePop(sel.value), 80)
}
// prawy przycisk: menu „Dodaj pole tekstowe” w tym miejscu
function context(e: MouseEvent) {
  e.preventDefault()
  const c = canvas.value, p = at(e)
  menu.value = { x: c.offsetLeft + (e.clientX - c.getBoundingClientRect().left), y: c.offsetTop + (e.clientY - c.getBoundingClientRect().top), lx: p.x * W / c.width, ly: p.y * H / c.height }
}
function addText() {
  const host = txHost(), m = menu.value, c = canvas.value
  menu.value = null
  if (!host || !m || !c) return
  // kolor napisu dobrany do tła pod kliknięciem: na jasnym — ciemny, na ciemnym — biały
  const px = c.getContext('2d').getImageData(Math.round(m.lx * c.width / W), Math.round(m.ly * c.height / H), 1, 1).data
  const light = (0.299 * px[0] + 0.587 * px[1] + 0.114 * px[2]) / 255 > 0.6
  const u: UserText = { id: uid(), str: 'Nowy napis', x: Math.round(m.lx), y: Math.round(m.ly + 20) }
  host.texts = [...(host.texts || []), u]
  sel.value = 'u:' + u.id
  setEdit({ c: light ? '#1f2b3a' : '' })
  setTimeout(() => { placePop(sel.value); (document.querySelector('.tx-pop .tx-str') as HTMLInputElement | null)?.select() }, 120)
}
function removeUser() {
  const host = txHost(), u = userText.value
  if (!host || !u) return
  host.texts = host.texts.filter((x: UserText) => x.id !== u.id)
  if (host.tx) delete host.tx['u:' + u.id]
  sel.value = ''
}
const FONTS = [['', 'Jak w presecie'], ['display', 'Szeryf (DM Serif)'], ['serif', 'Szeryf klasyczny'], ['sans', 'Manrope'], ['ui', 'Segoe UI'], ['cond', 'Wąski'], ['poster', 'Plakat']]
const STYLE = [['b', 'B', 'Pogrubienie'], ['i', 'I', 'Kursywa'], ['sh', 'Cień', 'Cień pod napisem']] as const
const SWATCHES = ['#ffffff', '#f4ecdf', '#1f2b3a', '#2f4436', '#1a2a9a', '#e3b26b', '#f6a836', '#b5653a']
onBeforeUnmount(() => { clearTimeout(frame); studio.prepOpen = false })
</script>

<template>
  <div class="prep">
    <nav class="prep-kinds" aria-label="Rodzaj presetu">
      <button v-for="[id, name, tip] in PRESET_KINDS" :key="id" :class="{ on: prepKind === id }" :aria-pressed="prepKind === id" :title="tip" @click="prepKind = id; prepId = ''">{{ name }} <em>{{ presetsOf(id).length }}</em></button>
      <span class="spacer"></span>
      <button class="small prep-sync-btn" :class="{ on: syncOpen }" :aria-expanded="syncOpen" title="Przenieś wyglądy na inny komputer: Dysk Google albo plik" @click="syncOpen = !syncOpen"><Icon name="export" />Przenieś…</button>
    </nav>
    <div v-if="syncOpen || sync" class="prep-sync" role="group" aria-label="Przeniesienie wyglądów na inny komputer">
      <span><b>Wyglądy na inny komputer</b><small>Ustaw w domu, przenieś na laptop w kościele (to samo konto Google).</small></span>
      <button class="small" :disabled="syncBusy" @click="toDrive"><Icon name="export" />Wyślij na Dysk</button>
      <button class="small" :disabled="syncBusy" @click="fromDrive"><Icon name="import" />Pobierz z Dysku</button>
      <button class="small" title="Zapisz plik z wyglądami (np. na pendrive)" @click="looksToFile"><Icon name="export" />Do pliku</button>
      <button class="small" title="Wczytaj plik z wyglądami" @click="fromFile"><Icon name="import" />Z pliku</button>
      <p v-if="sync" class="prep-sync-note" :class="{ bad: syncBad }">{{ sync }}</p>
    </div>
    <div class="prep-body">
      <aside class="prep-list" aria-label="Presety">
        <button v-for="p in list" :key="p.id" :class="{ on: preset?.id === p.id }" :aria-pressed="preset?.id === p.id" :title="p.desc || p.name" @click="prepId = p.id"><img v-if="thumbs[p.id]" :src="thumbs[p.id]" alt=""><b>{{ p.name }}</b></button>
        <button class="prep-add" @click="add"><Icon name="plus" />Nowy preset</button>
      </aside>
      <div v-if="preset" class="prep-main">
        <!-- szeroko: podgląd i nazwa w kolumnie po lewej (stoją w miejscu), ustawienia obok; wąsko — podgląd przypięty u góry -->
        <div class="prep-side">
        <div class="prep-preview">
          <canvas ref="canvas" class="prep-canvas" width="800" height="450" tabindex="0" aria-label="Podgląd presetu — kliknij napis, żeby go przesunąć albo zmienić wygląd; prawy przycisk dodaje pole tekstowe" :style="{ cursor: hover ? 'move' : 'default' }" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @pointerleave="hover = ''" @keydown="onKey" @contextmenu="context"></canvas>
          <p class="tx-hint">Kliknij napis, żeby go zmienić <InfoTip>Przeciągnij napis, żeby go przesunąć (sam przyciąga się do środka, z Alt bez przyciągania). Prawy przycisk na podglądzie dodaje nowe pole tekstowe.</InfoTip> <button v-if="edited" class="tx-link" @click="resetAll">Przywróć wszystkie napisy</button></p>
          <div v-if="menu" class="tx-menu" :style="{ left: menu.x + 'px', top: menu.y + 'px' }" role="menu" @pointerdown.stop>
            <button role="menuitem" @click="addText"><Icon name="plus" />Dodaj pole tekstowe</button>
          </div>
          <div v-if="sel && pop" class="tx-pop" :style="{ left: pop.x + 'px', top: pop.y + 'px' }" role="dialog" aria-label="Wygląd napisu" @pointerdown.stop>
            <div v-if="userText" class="tx-row">
              <input v-model="userText.str" class="tx-str" maxlength="120" aria-label="Treść napisu" placeholder="Treść napisu">
              <button class="small" title="Usuń to pole" aria-label="Usuń pole" @click="removeUser"><Icon name="trash" /></button>
            </div>
            <div class="tx-row">
              <span class="tx-lab">Kolor</span>
              <button class="tx-sw tx-auto" :class="{ on: !editNow.c }" title="Kolor z presetu" @click="setEdit({ c: '' })">A</button>
              <button v-for="c in SWATCHES" :key="c" class="tx-sw" :class="{ on: editNow.c === c }" :style="{ background: c }" :title="c" @click="setEdit({ c })"></button>
              <input type="color" :value="editNow.c || '#ffffff'" aria-label="Własny kolor" @input="setEdit({ c: ($event.target as HTMLInputElement).value })">
            </div>
            <div class="tx-row">
              <span class="tx-lab">Rozmiar</span>
              <input type="range" min="40" max="300" step="5" :value="editNow.s || 100" aria-label="Rozmiar napisu" @input="setEdit({ s: +($event.target as HTMLInputElement).value })">
              <span class="tx-val">{{ editNow.s || 100 }}%</span>
            </div>
            <div class="tx-row">
              <span class="tx-lab">Odstęp liter</span>
              <input type="range" min="-8" max="60" step="1" :value="editNow.ls || 0" aria-label="Odstęp między literami" @input="setEdit({ ls: +($event.target as HTMLInputElement).value })">
              <span class="tx-val">{{ editNow.ls || 0 }}</span>
            </div>
            <div class="tx-row">
              <span class="tx-lab">Krycie</span>
              <input type="range" min="10" max="100" step="5" :value="editNow.o ?? 100" aria-label="Krycie napisu" @input="setEdit({ o: +($event.target as HTMLInputElement).value })">
              <span class="tx-val">{{ editNow.o ?? 100 }}%</span>
            </div>
            <div class="tx-row">
              <label class="fld"><span>Czcionka</span><select class="tx-font" :value="editNow.f || ''" @change="setEdit({ f: ($event.target as HTMLSelectElement).value })">
                <option v-for="[id, name] in FONTS" :key="id" :value="id">{{ name }}</option>
              </select></label>
            </div>
            <div class="tx-row">
              <span class="tx-lab">Styl</span>
              <button v-for="[f, lab, tip] in STYLE" :key="f" class="small tx-st" :class="{ on: editNow[f] === true, off: editNow[f] === false, ['tx-' + f]: true }" :title="tip + (editNow[f] == null ? ' — jak w presecie' : editNow[f] ? ' — włączone' : ' — wyłączone') + ' (klik: włącz / wyłącz / jak w presecie)'" @click="setEdit({ [f]: cycle(editNow[f]) })">{{ lab }}</button>
              <button class="small tx-st" :class="{ on: editNow.u }" title="Wielkie litery" @click="setEdit({ u: !editNow.u })">AA</button>
            </div>
            <div class="tx-row">
              <button class="small" :disabled="!editNow.dx && !editNow.dy" @click="setEdit({ dx: 0, dy: 0 }); placePop(sel)">Na swoje miejsce</button>
              <button class="small" :disabled="!txMap()?.[sel]" title="Wygląd jak w presecie" @click="setEdit({ dx: 0, dy: 0, s: 100, c: '', ls: 0, f: '', b: undefined, i: undefined, sh: undefined, u: false, o: 100 }); placePop(sel)">Przywróć</button>
              <button class="small tx-x" aria-label="Zamknij" @click="sel = ''"><Icon name="x" /></button>
            </div>
          </div>
        </div>
        <div class="prep-head">
          <label class="fld"><span>Nazwa</span><input v-model="preset.name" maxlength="30" placeholder="np. Zbiórka na remont"></label>
          <label class="fld"><span>Opis</span><input v-model="preset.desc" maxlength="60" placeholder="np. Po kazaniu"></label>
          <button class="small" @click="duplicate"><Icon name="copy" />Duplikuj</button>
          <button class="small" @click="remove"><Icon name="trash" />Usuń</button>
        </div>
        </div>
        <div class="prep-set">
        <CountdownLook v-if="preset.kind === 'cd'" :key="preset.id" :cd="preset.data" />
        <EndLook v-else-if="preset.kind === 'end'" :key="preset.id" :en="preset.data" />
        <BannerSettings v-else-if="preset.kind === 'banner'" :key="preset.id" :preset="preset.data" />
        <LifeLook v-else-if="preset.kind === 'life'" :key="preset.id" :look="preset.data" />
        <LowerLook v-else-if="preset.kind === 'lower'" :key="preset.id" :look="preset.data" />
        <QrLook v-else-if="preset.kind === 'qr'" :key="preset.id" :look="preset.data" />
        <VerseLook v-else-if="preset.kind === 'verse'" :key="preset.id" :look="preset.data" />
        <PrayerLook v-else :key="preset.id" :look="preset.data" />
        </div>
      </div>
      <p v-else class="desk-help">Dodaj pierwszy preset.</p>
    </div>
  </div>
</template>

<style scoped>
.prep-preview { position: sticky; }
.tx-hint { margin: 6px 0 0; font-size: 12px; color: var(--muted); }
.tx-link { background: none; border: 0; padding: 0; margin-left: 6px; color: var(--accent); text-decoration: underline; cursor: pointer; font-size: 12px; }
.tx-pop { position: absolute; z-index: 6; width: 330px; padding: 10px 12px; border-radius: 10px; background: var(--panel); border: 1px solid rgba(127, 127, 127, 0.35); box-shadow: 0 10px 30px rgba(0, 0, 0, 0.35); display: grid; gap: 8px; }
.tx-row { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.tx-lab { font-size: 12px; font-weight: 600; min-width: 56px; }
.tx-sw { width: 20px; height: 20px; padding: 0; border-radius: 50%; border: 1px solid rgba(127, 127, 127, 0.5); cursor: pointer; }
.tx-sw.on { outline: 2px solid var(--accent, #f6a836); outline-offset: 1px; }
.tx-auto { font-size: 10px; font-weight: 700; background: transparent; color: inherit; }
.tx-row input[type=color] { width: 26px; height: 22px; padding: 0; border: 0; background: none; }
.tx-row input[type=range] { flex: 1; }
.tx-val { min-width: 40px; text-align: right; font-size: 12px; }
.tx-x { margin-left: auto; }
.tx-lab { min-width: 78px; }
.tx-str { flex: 1; min-width: 0; }
.tx-font { flex: 1; }
.tx-st { min-width: 34px; }
.tx-st.on { background: var(--accent, #f6a836); color: #111; }
.tx-st.off { text-decoration: line-through; opacity: 0.7; }
.tx-b { font-weight: 800; }
.tx-i { font-style: italic; font-family: Georgia, serif; }
.tx-menu { position: absolute; z-index: 7; padding: 4px; border-radius: 8px; background: var(--panel); border: 1px solid rgba(127, 127, 127, 0.35); box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35); }
.tx-menu button { display: flex; align-items: center; gap: 6px; background: none; border: 0; padding: 6px 10px; border-radius: 6px; cursor: pointer; color: inherit; white-space: nowrap; }
.tx-menu button:hover { background: color-mix(in srgb, var(--accent, #f6a836) 20%, transparent); }
</style>
