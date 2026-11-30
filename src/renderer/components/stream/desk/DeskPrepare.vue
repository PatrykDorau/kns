<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { settings, uid } from '@/stores'
import { ask } from '@/utils/ask'
import { H, W, studio } from '@/services/studio/state'
import { drawPreset } from '@/services/studio/scenes'
import { recordText } from '@/services/studio/paint'
import { PRESET_KINDS, blankPreset, dropPreset, ensurePresets, presetEdited, presetsOf } from '@/services/studio/presets'
import { useDesk } from '@/composables/stream/useStreamDesk'
import type { Preset } from '@/types'
import { applyLooks, looksFromDrive, looksFromFile, looksToDrive, looksToFile } from '@/services/studio/looksSync'
import BannerSettings from './BannerSettings.vue'
import CountdownLook from './CountdownLook.vue'
import EndLook from './EndLook.vue'
import LifeLook from './LifeLook.vue'
import LowerLook from './LowerLook.vue'
import PrayerLook from './PrayerLook.vue'
import VerseLook from './VerseLook.vue'

// Przygotowanie: tu powstają presety (cały wygląd plansz i nakładek) — w Studio zostaje już tylko ich wybór.
const { prepKind, prepId } = useDesk()
ensurePresets()
const list = computed(() => presetsOf(prepKind.value))
const preset = computed<Preset | null>(() => list.value.find(p => p.id === prepId.value) || list.value[0] || null)
function add() { const p = blankPreset(prepKind.value); settings.studioPresets.push(p); prepId.value = p.id }
function duplicate() { const p = preset.value, c = { ...JSON.parse(JSON.stringify(p)), id: uid(), name: p.name + ' (kopia)' }; settings.studioPresets.push(c); prepId.value = c.id }
async function remove() { if (await ask('Usunąć preset „' + preset.value.name + '”?')) { dropPreset(preset.value); prepId.value = '' } }
watch(() => JSON.stringify(preset.value?.data), () => { if (preset.value) presetEdited(preset.value) })

// Przeniesienie wyglądów na inny komputer: Dysk Google (to samo konto) albo plik.
const sync = ref(''), syncBad = ref(false), syncBusy = ref(false)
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
  frame = window.setTimeout(draw, studio.live ? 200 : 66)
}
onMounted(() => { draw() })

// Napisy na podglądzie: kliknięcie zaznacza napis, przeciąganie przesuwa, okienko — kolor i rozmiar.
// Zmiany zapisują się w presecie (tx: klucz napisu → przesunięcie, rozmiar w %, kolor).
type Box = { key: string, x: number, y: number, w: number, h: number }
type Edit = { dx?: number, dy?: number, s?: number, c?: string }
let boxes: Box[] = []
const sel = ref(''), hover = ref(''), pop = ref<{ x: number, y: number } | null>(null)
const txHost = () => { const p = preset.value; return p ? (p.kind === 'banner' ? p.data.banner : p.data) : null }
const txMap = (): Record<string, Edit> | null => txHost()?.tx || null
const editNow = computed<Edit>(() => (sel.value && txMap()?.[sel.value]) || {})
const edited = computed(() => Object.keys(txMap() || {}).length)
function setEdit(patch: Edit) {
  const host = txHost(), k = sel.value
  if (!host || !k) return
  const tx = host.tx || (host.tx = {}), cur = { ...(tx[k] || {}), ...patch }
  if (!cur.dx) delete cur.dx
  if (!cur.dy) delete cur.dy
  if (!cur.s || cur.s === 100) delete cur.s
  if (!cur.c) delete cur.c
  if (Object.keys(cur).length) tx[k] = cur; else delete tx[k]
}
async function resetAll() { const h = txHost(); if (h && await ask('Przywrócić wszystkie napisy tego presetu (miejsce, kolor, rozmiar)?')) { delete h.tx; sel.value = '' } }
watch(() => preset.value?.id, () => { sel.value = ''; hover.value = '' })
function outline(ctx: CanvasRenderingContext2D) {
  if (!sel.value && !hover.value) return
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  for (const b of boxes) {
    if (b.key !== sel.value && b.key !== hover.value) continue
    const on = b.key === sel.value
    ctx.lineWidth = 3; ctx.setLineDash([]); ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.strokeRect(b.x - 5, b.y - 5, b.w + 10, b.h + 10)
    ctx.lineWidth = on ? 2 : 1.5; ctx.setLineDash(on ? [] : [5, 4]); ctx.strokeStyle = on ? '#f6a836' : '#ffffff'; ctx.strokeRect(b.x - 5, b.y - 5, b.w + 10, b.h + 10)
  }
  ctx.setLineDash([])
}
const at = (e: PointerEvent) => { const c = canvas.value, r = c.getBoundingClientRect(); return { x: (e.clientX - r.left) * c.width / r.width, y: (e.clientY - r.top) * c.height / r.height } }
const hit = (x: number, y: number) => { for (let i = boxes.length - 1; i >= 0; i--) { const b = boxes[i]; if (x >= b.x - 6 && x <= b.x + b.w + 6 && y >= b.y - 6 && y <= b.y + b.h + 6) return b.key } return '' }
function placePop(k: string) {
  const c = canvas.value, mine = boxes.filter(b => b.key === k)
  if (!c || !mine.length) { pop.value = null; return }
  const r = c.getBoundingClientRect(), z = r.width / c.width, x0 = Math.min(...mine.map(b => b.x)), y1 = Math.max(...mine.map(b => b.y + b.h))
  pop.value = { x: c.offsetLeft + Math.max(0, Math.min(r.width - 300, x0 * z)), y: c.offsetTop + Math.min(r.height - 20, y1 * z + 10) }
}
let drag: { x: number, y: number, dx: number, dy: number, moved: boolean } | null = null
function down(e: PointerEvent) {
  const p = at(e), k = hit(p.x, p.y)
  sel.value = k
  if (!k) { pop.value = null; return }
  const ed = txMap()?.[k] || {}
  drag = { x: e.clientX, y: e.clientY, dx: ed.dx || 0, dy: ed.dy || 0, moved: false }
  canvas.value.setPointerCapture(e.pointerId)
  placePop(k)
}
function move(e: PointerEvent) {
  if (!drag) { const p = at(e); hover.value = hit(p.x, p.y); return }
  const r = canvas.value.getBoundingClientRect(), mx = e.clientX - drag.x, my = e.clientY - drag.y
  if (!drag.moved && Math.hypot(mx, my) < 3) return
  drag.moved = true; pop.value = null
  setEdit({ dx: Math.round(drag.dx + mx * W / r.width), dy: Math.round(drag.dy + my * H / r.height) })
}
function up() { if (drag?.moved) setTimeout(() => placePop(sel.value), 80); drag = null }
function onKey(e: KeyboardEvent) {
  if (!sel.value) return
  if (e.key === 'Escape') { sel.value = ''; return }
  const step = e.shiftKey ? 20 : 4, d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
  if (!d) return
  e.preventDefault(); setEdit({ dx: (editNow.value.dx || 0) + d[0], dy: (editNow.value.dy || 0) + d[1] }); setTimeout(() => placePop(sel.value), 80)
}
const SWATCHES = ['#ffffff', '#f4ecdf', '#1f2b3a', '#2f4436', '#1a2a9a', '#e3b26b', '#f6a836', '#b5653a']
onBeforeUnmount(() => clearTimeout(frame))
</script>

<template>
  <div class="prep">
    <div class="prep-sync" role="group" aria-label="Przeniesienie wyglądów na inny komputer">
      <span><b>Wyglądy na inny komputer</b><small>Ustaw w domu, przenieś na laptop w kościele (to samo konto Google).</small></span>
      <button class="small" :disabled="syncBusy" @click="toDrive"><Icon name="export" />Wyślij na Dysk</button>
      <button class="small" :disabled="syncBusy" @click="fromDrive"><Icon name="import" />Pobierz z Dysku</button>
      <button class="small" title="Zapisz plik z wyglądami (np. na pendrive)" @click="looksToFile"><Icon name="export" />Do pliku</button>
      <button class="small" title="Wczytaj plik z wyglądami" @click="fromFile"><Icon name="import" />Z pliku</button>
      <p v-if="sync" class="prep-sync-note" :class="{ bad: syncBad }">{{ sync }}</p>
    </div>
    <nav class="prep-kinds" aria-label="Rodzaj presetu">
      <button v-for="[id, name, tip] in PRESET_KINDS" :key="id" :class="{ on: prepKind === id }" :aria-pressed="prepKind === id" :title="tip" @click="prepKind = id; prepId = ''">{{ name }} <em>{{ presetsOf(id).length }}</em></button>
    </nav>
    <div class="prep-body">
      <aside class="prep-list" aria-label="Presety">
        <button v-for="p in list" :key="p.id" :class="{ on: preset?.id === p.id }" :aria-pressed="preset?.id === p.id" @click="prepId = p.id"><b>{{ p.name }}</b><small v-if="p.desc">{{ p.desc }}</small></button>
        <button class="prep-add" @click="add"><Icon name="plus" />Nowy preset</button>
      </aside>
      <div v-if="preset" class="prep-main">
        <!-- podgląd przypięty u góry: przy przewijaniu ustawień zawsze widać efekt -->
        <div class="prep-preview">
          <canvas ref="canvas" class="prep-canvas" width="960" height="540" tabindex="0" aria-label="Podgląd presetu — kliknij napis, żeby go przesunąć albo zmienić kolor i rozmiar" :style="{ cursor: hover ? 'move' : 'default' }" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @pointerleave="hover = ''" @keydown="onKey"></canvas>
          <p class="tx-hint">Kliknij napis na podglądzie: przeciągnij go albo zmień kolor i rozmiar (strzałki przesuwają). <button v-if="edited" class="tx-link" @click="resetAll">Przywróć wszystkie napisy</button></p>
          <div v-if="sel && pop" class="tx-pop" :style="{ left: pop.x + 'px', top: pop.y + 'px' }" role="dialog" aria-label="Wygląd napisu" @pointerdown.stop>
            <div class="tx-row">
              <span class="tx-lab">Kolor</span>
              <button class="tx-sw tx-auto" :class="{ on: !editNow.c }" title="Kolor z presetu" @click="setEdit({ c: '' })">A</button>
              <button v-for="c in SWATCHES" :key="c" class="tx-sw" :class="{ on: editNow.c === c }" :style="{ background: c }" :title="c" @click="setEdit({ c })"></button>
              <input type="color" :value="editNow.c || '#ffffff'" aria-label="Własny kolor" @input="setEdit({ c: ($event.target as HTMLInputElement).value })">
            </div>
            <div class="tx-row">
              <span class="tx-lab">Rozmiar</span>
              <input type="range" min="50" max="250" step="5" :value="editNow.s || 100" aria-label="Rozmiar napisu" @input="setEdit({ s: +($event.target as HTMLInputElement).value })">
              <span class="tx-val">{{ editNow.s || 100 }}%</span>
            </div>
            <div class="tx-row">
              <button class="small" :disabled="!editNow.dx && !editNow.dy" @click="setEdit({ dx: 0, dy: 0 }); placePop(sel)">Na swoje miejsce</button>
              <button class="small" :disabled="!txMap()?.[sel]" @click="setEdit({ dx: 0, dy: 0, s: 100, c: '' }); placePop(sel)">Przywróć</button>
              <button class="small tx-x" aria-label="Zamknij" @click="sel = ''">✕</button>
            </div>
          </div>
        </div>
        <div class="prep-head">
          <label>Nazwa <input v-model="preset.name" maxlength="30" placeholder="np. Zbiórka na remont"></label>
          <label>Opis <input v-model="preset.desc" maxlength="60" placeholder="np. Po kazaniu, przelew i BLIK"></label>
          <button class="small" @click="duplicate"><Icon name="copy" />Duplikuj</button>
          <button class="small" @click="remove"><Icon name="trash" />Usuń</button>
        </div>
        <CountdownLook v-if="preset.kind === 'cd'" :key="preset.id" :cd="preset.data" />
        <EndLook v-else-if="preset.kind === 'end'" :key="preset.id" :en="preset.data" />
        <BannerSettings v-else-if="preset.kind === 'banner'" :key="preset.id" :preset="preset.data" />
        <LifeLook v-else-if="preset.kind === 'life'" :key="preset.id" :look="preset.data" />
        <LowerLook v-else-if="preset.kind === 'lower'" :key="preset.id" :look="preset.data" />
        <VerseLook v-else-if="preset.kind === 'verse'" :key="preset.id" :look="preset.data" />
        <PrayerLook v-else :key="preset.id" :look="preset.data" />
      </div>
      <p v-else class="desk-help">Dodaj pierwszy preset.</p>
    </div>
  </div>
</template>

<style scoped>
.prep-preview { position: sticky; }
.tx-hint { margin: 6px 0 0; font-size: 12px; color: var(--muted); }
.tx-link { background: none; border: 0; padding: 0; margin-left: 6px; color: var(--accent); text-decoration: underline; cursor: pointer; font-size: 12px; }
.tx-pop { position: absolute; z-index: 6; width: 300px; padding: 10px 12px; border-radius: 10px; background: var(--panel); border: 1px solid rgba(127, 127, 127, 0.35); box-shadow: 0 10px 30px rgba(0, 0, 0, 0.35); display: grid; gap: 8px; }
.tx-row { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.tx-lab { font-size: 12px; font-weight: 600; min-width: 56px; }
.tx-sw { width: 20px; height: 20px; padding: 0; border-radius: 50%; border: 1px solid rgba(127, 127, 127, 0.5); cursor: pointer; }
.tx-sw.on { outline: 2px solid var(--accent, #f6a836); outline-offset: 1px; }
.tx-auto { font-size: 10px; font-weight: 700; background: transparent; color: inherit; }
.tx-row input[type=color] { width: 26px; height: 22px; padding: 0; border: 0; background: none; }
.tx-row input[type=range] { flex: 1; }
.tx-val { min-width: 40px; text-align: right; font-size: 12px; }
.tx-x { margin-left: auto; }
</style>
