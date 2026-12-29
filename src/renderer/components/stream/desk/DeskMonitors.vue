<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { settings } from '@/stores'
import { breakOff, breakOn, sceneKey, sceneName, differs, pendingWhat, music, previewCanvas, programMonitor, reconnectCamera, setFps, stopMusic, studio, take } from '@/services/studio'
import { api } from '@/stores'
import Icon from '@/components/common/Icon.vue'
import MusicEq from './MusicEq.vue'
import ProjLinkStatus from './ProjLinkStatus.vue'
import { PROJ_MEDIA } from '@/services/studio'
import type { Look } from '@/types'
// rzutnik widać na tym wyglądzie (scena „Rzutnik” albo okienko z rzutnikiem) — wtedy stan łącza z rzutnikiem obok
const showsProj = (L: Look) => L.scene === 'projector' || (L.omedia === PROJ_MEDIA && L.ovl !== 'off' && L.scene !== 'media')
import AudioMeter from './AudioMeter.vue'
import LiveChat from './LiveChat.vue'
import FollowBoxes from './FollowBoxes.vue'
import { gimbals } from '@/services/gimbal'
import { followOf } from '@/services/gimbal/follow'
import { followPlace, monitorsOn } from '@/services/gimbal/followSource'
// chat — czat na żywo przypięty w tej kolumnie, pod dźwiękiem (układ „kolumna”)
const props = defineProps<{ chat?: boolean }>()

// Studio: podgląd i wizja (płótna rysowane przez moduł studio) i „Na wizję”; „Od razu na wizję” — w Ustawieniach nadawania.
const stageEl = ref<HTMLElement | null>(null)
const pvEl = ref<HTMLElement | null>(null)
watch(stageEl, el => { if (el) { setFps(settings.streamFps); el.appendChild(programMonitor()) } }, { flush: 'post' })
watch(pvEl, el => { if (el) el.appendChild(previewCanvas()) }, { flush: 'post' })

// podążanie za osobą: wskazuje się ją tutaj, na obrazie, który i tak widać
onMounted(() => { monitorsOn.value = true }); onBeforeUnmount(() => { monitorsOn.value = false })
const followOn = (place: string) => gimbals.find(g => followOf(g).open && followPlace(g) === place)
const pickPv = computed(() => followOn('preview')), pickPgm = computed(() => followOn('program'))

const pending = computed(() => !studio.direct && differs())
const what = computed(() => { const l = pending.value ? pendingWhat() : []; return l.slice(0, 2).join(', ') + (l.length > 2 ? ' +' + (l.length - 2) : '') })
const whatAll = computed(() => (pending.value ? pendingWhat().join(', ') : ''))

// Kamera na wizji: z ATEM po sieci — nazwa wejścia, które mikser ma na wyjściu (np. „Sony”); bez tego — urządzenie USB.
const atem = ref<any>(null)
let offAtem: (() => void) | null = null
onMounted(async () => { offAtem = api.onAtemState?.(s => { atem.value = s }) || null; atem.value = (await api.atemState?.().catch(() => null)) || null })
onBeforeUnmount(() => offAtem?.())
const camName = computed(() => {
  const a = atem.value, inp = a?.connected && a.inputs?.find(i => i.id === a.program)
  if (inp) return 'ATEM: ' + (inp.long || inp.name || 'wejście ' + inp.id)
  return studio.cameraLabel || ''
})
// kliknięcie w „brak obrazu”: zawsze jakaś odpowiedź — łączy od nowa albo mówi, czego brakuje
const camMsg = ref('')
let camMsgTimer = 0
async function camClick() {
  if (studio.cameraLabel) return
  camMsg.value = 'Szukam kamery…'
  const r = await reconnectCamera()
  camMsg.value = r === 'none' ? 'Nie widzę ATEM ani kamery — podłącz ATEM kablem USB albo wybierz kamerę w Ustawieniach nadawania → Kamera i dźwięk.' : 'Łączę z kamerą od nowa…'
  clearTimeout(camMsgTimer); camMsgTimer = window.setTimeout(() => { camMsg.value = '' }, 8000)
}
onBeforeUnmount(() => clearTimeout(camMsgTimer))
const camTip = computed(() => studio.cameraLabel ? 'Obraz z: ' + studio.cameraLabel + (atem.value?.connected ? ' — na wyjściu miksera: ' + camName.value.replace('ATEM: ', '') : ' (połącz ATEM w ustawieniach, żeby widzieć, która kamera jest na wyjściu miksera)') : 'Kamera nie daje obrazu — kliknij, żeby połączyć od nowa')

// Układ klasyczny (podgląd i wizja u góry, obok siebie): L — cała szerokość, M i S — mniejsze, a „Na wizję” i dźwięk obok.
// Układ „Kolumna”: L — cała szerokość kolumny (kolumna się przewija), M — wszystko (z dźwiękiem) bez przewijania, S — mniejsze.
const col = ref<HTMLElement | null>(null), fitW = ref(0), colW = ref(0)
// [id, napis, część szerokości kolumny]: L — cała, M — do 78% (i bez przewijania), S — do 55%.
// Samo „bez przewijania” nie wystarczało: na wysokim ekranie wszystko się mieściło i M było równe L.
const SIZES = [['s', 'S', 0.55], ['m', 'M', 0.78], ['l', 'L', 0]] as const
function fit() {
  const c = col.value
  if (!c || !c.clientHeight) return
  const scrs = [...c.querySelectorAll<HTMLElement>('.mons-slot .mon-scr')]
  if (!scrs.length) return
  // wysokość treści kolumny bez obu ekranów — z dolnej krawędzi ostatniego elementu, nie ze scrollHeight
  // (gdy treść jest niższa niż kolumna, scrollHeight = wysokość kolumny i M nigdy nie rosło ponad obecny rozmiar)
  const used = scrs.reduce((a, e) => a + e.offsetHeight, 0)
  const last = c.lastElementChild as HTMLElement | null
  // przypięty czat rozciąga się na wolne miejsce — liczy się tylko jego najmniejsza wysokość (inaczej ekrany malały do minimum)
  const chatEl = c.querySelector<HTMLElement>('.mons-chat'), chatExtra = chatEl ? Math.max(0, chatEl.offsetHeight - (parseFloat(getComputedStyle(chatEl).minHeight) || 200)) : 0
  const content = (last ? last.getBoundingClientRect().bottom - c.getBoundingClientRect().top + c.scrollTop : c.scrollHeight) - chatExtra
  const per = Math.max(90, (c.clientHeight - (content - used) - 8) / scrs.length)
  const w = Math.min(Math.floor(per * 16 / 9), c.clientWidth) // M: tyle, ile się zmieści bez przewijania (i nie szerzej niż kolumna)
  if (Math.abs(w - fitW.value) > 2) fitW.value = w
  if (Math.abs(c.clientWidth - colW.value) > 2) colW.value = c.clientWidth
}
let ro: ResizeObserver | null = null
onMounted(() => { ro = new ResizeObserver(() => requestAnimationFrame(() => { fit(); if (docked.value) place() })); if (col.value) ro.observe(col.value); setTimeout(fit, 200) })
onBeforeUnmount(() => ro?.disconnect())
watch(() => [studio.direct, settings.monSize, settings.audioFolded, settings.deskLayout, props.chat], () => requestAnimationFrame(() => requestAnimationFrame(fit)))
const monW = computed(() => {
  // w układzie „kolumna” rozmiar zmienia szerokość samej kolumny (style.css) — ekrany wypełniają ją, ile pozwala wysokość
  const k = settings.deskLayout === 'cols' && (settings.monSize || 'l') !== 'l' ? 1 : SIZES.find(s => s[0] === (settings.monSize || 'l'))?.[2] ?? 0
  if (!k) return '100%'
  if (!fitW.value || !colW.value) return ''
  return Math.max(160, Math.round(Math.min(fitW.value, colW.value * k))) + 'px'
})
const musicName = computed(() => settings.musicList.find(x => x.id === music.current)?.name || '')

// Przewinięte niżej (ustawienia, biblioteka): podgląd i wizja przypinają się pomniejszone u góry, przy prawej krawędzi
// pulpitu — wciąż widać, co idzie na YouTube. Miejsce po nich zostaje (bez skoku treści); przewinięcie w górę — wracają.
const slot = ref<HTMLElement | null>(null)
const docked = ref(false), slotH = ref(0), dockAt = ref({ top: 0, right: 0, width: 0 })
let io: IntersectionObserver | null = null, scroller: HTMLElement | null = null
const scrollParent = (el: HTMLElement | null) => { for (let e = el?.parentElement; e; e = e.parentElement) if (/(auto|scroll)/.test(getComputedStyle(e).overflowY)) return e; return null }
function place() {
  const box = slot.value?.getBoundingClientRect(), top = scroller?.getBoundingClientRect().top ?? 0
  if (!box) return
  dockAt.value = { top: Math.max(0, top) + 8, right: Math.max(8, innerWidth - box.right), width: studio.direct ? 280 : Math.min(470, Math.max(380, box.width * 0.6)) }
  if (settings.dockPos) settings.dockPos = inside(settings.dockPos.x, settings.dockPos.y)
}
// Przypięte okienko da się przeciągnąć w dowolne miejsce (zapamiętane na tym komputerze); dwa kliknięcia — wraca na swoje.
const dockEl = ref<HTMLElement | null>(null)
const dragging = ref(false)
let grab: { dx: number, dy: number } | null = null
function inside(x: number, y: number) {
  const w = dockAt.value.width, h = dockEl.value?.offsetHeight || 220
  return { x: Math.round(Math.max(8, Math.min(x, innerWidth - w - 8))), y: Math.round(Math.max(8, Math.min(y, innerHeight - h - 8))) }
}
function dragDown(e: PointerEvent) {
  if (!docked.value || e.button || (e.target as HTMLElement).closest('button')) return
  const r = dockEl.value!.getBoundingClientRect()
  grab = { dx: e.clientX - r.left, dy: e.clientY - r.top }
  dockEl.value!.setPointerCapture(e.pointerId)
}
function dragMove(e: PointerEvent) {
  if (!grab) return
  dragging.value = true
  settings.dockPos = inside(e.clientX - grab.dx, e.clientY - grab.dy)
}
function dragUp() { grab = null; dragging.value = false }
function dragReset(e: MouseEvent) { if (docked.value && !(e.target as HTMLElement).closest('button')) settings.dockPos = undefined }
const dockStyle = computed(() => {
  if (!docked.value) return null
  const p = settings.dockPos, w = dockAt.value.width + 'px'
  return p ? { left: p.x + 'px', top: p.y + 'px', width: w } : { top: dockAt.value.top + 'px', right: dockAt.value.right + 'px', width: w }
})
// przewija się co innego w każdym układzie i szerokości okna — po zmianie obserwujemy od nowa
function observe() {
  io?.disconnect()
  scroller = scrollParent(slot.value)
  io = new IntersectionObserver(([e]) => {
    const above = e.boundingClientRect.top < (e.rootBounds?.top ?? 0)
    const want = above && e.intersectionRatio < 0.35 && settings.deskLayout !== 'cols' // w kolumnie i tak zawsze widać
    if (want && !docked.value) { slotH.value = slot.value?.offsetHeight || 0; place() }
    docked.value = want
  }, { root: scroller, threshold: [0, 0.35, 0.6, 1] })
  if (slot.value) io.observe(slot.value)
}
function onResize() { if (scrollParent(slot.value) !== scroller) observe(); place() }
onMounted(() => { observe(); addEventListener('resize', onResize) })
watch(() => settings.deskLayout, () => { docked.value = false; observe() }, { flush: 'post' })
onBeforeUnmount(() => { io?.disconnect(); removeEventListener('resize', onResize) })
</script>

<template>
  <!-- podgląd, wizja i „Na wizję” razem — w układzie „kolumna” to lewa kolumna -->
  <div ref="col" class="desk-mons-col" :class="'ms-' + (settings.monSize || 'l')" :style="monW ? { '--mon-w': monW } : null">
  <div class="mons-size" role="group" aria-label="Rozmiar podglądu i wizji"><span>Rozmiar</span><button v-for="[id, name] in SIZES" :key="id" :class="{ on: (settings.monSize || 'l') === id }" :aria-pressed="(settings.monSize || 'l') === id" @click="settings.monSize = id">{{ name }}</button><span class="mons-lay">Układ</span><button class="mons-lay" :class="{ on: settings.deskLayout !== 'cols' }" :aria-pressed="settings.deskLayout !== 'cols'" title="Podgląd i wizja u góry, reszta pod nimi" aria-label="Układ: podgląd u góry" @click="settings.deskLayout = 'classic'"><Icon name="layoutTop" /></button><button class="mons-lay" :class="{ on: settings.deskLayout === 'cols' }" :aria-pressed="settings.deskLayout === 'cols'" title="Podgląd i wizja w kolumnie po lewej, reszta obok" aria-label="Układ: podgląd w kolumnie" @click="settings.deskLayout = 'cols'"><Icon name="layoutSide" /></button></div>
  <div class="mons-in">
  <div ref="slot" class="mons-slot" :style="docked ? { height: slotH + 'px' } : null">
  <div ref="dockEl" class="studio-mons" :class="{ single: studio.direct, docked, dragging }" :style="dockStyle" @pointerdown="dragDown" @pointermove="dragMove" @pointerup="dragUp" @pointercancel="dragUp" @dblclick="dragReset">
    <span v-if="docked" class="mons-grip" title="Przeciągnij, żeby przesunąć. Dwa kliknięcia — wraca na swoje miejsce"></span>
    <figure v-if="!studio.direct" class="mon pvw">
      <figcaption><span class="mon-t">Podgląd</span><small>{{ sceneName(sceneKey(studio.preview)) }}</small><ProjLinkStatus v-if="showsProj(studio.preview) && !showsProj(studio.program)" compact /></figcaption>
      <div class="mon-scr"><div ref="pvEl" class="studio-host"></div><FollowBoxes v-if="pickPv" :key="pickPv.key" :g="pickPv" screen /></div>
    </figure>
    <figure class="mon pgm">
      <figcaption><span class="mon-t">Na wizji</span><small>{{ sceneName(sceneKey(studio.program)) }}</small><button class="mon-cam" :class="{ none: !studio.cameraLabel }" :title="camTip" @click="camClick"><Icon name="camera" />{{ camName || 'brak obrazu — połącz' }}</button><ProjLinkStatus v-if="showsProj(studio.program)" compact /><span v-if="music.playing" class="desk-mon-music" :title="'Na transmisji gra: ' + musicName"><MusicEq />muzyka</span></figcaption>
      <div class="mon-scr"><div ref="stageEl" class="studio-host"></div><FollowBoxes v-if="pickPgm" :key="pickPgm.key" :g="pickPgm" screen /></div>
      <p v-if="camMsg" class="mon-cam-msg" role="status">{{ camMsg }}</p>
    </figure>
    <!-- przypięte: „Na wizję” pod ręką -->
    <div v-if="docked && !studio.direct" class="mons-dock-bar">
      <button class="desk-take-btn" :class="{ ready: pending }" :disabled="!pending" @click="take">Na wizję ▸</button>
      <button class="small" title="Przewiń do góry" @click="slot?.scrollIntoView({ behavior: 'smooth', block: 'start' })">↑</button>
    </div>
  </div>
  </div>
  <div class="mons-side">
  <div class="desk-take">
    <button class="desk-take-btn" :class="{ ready: pending }" :disabled="studio.direct || !pending" :title="pending ? 'Widzowie zobaczą: ' + (whatAll || 'podgląd') : 'Podgląd i wizja są takie same'" @click="take"><b>Na wizję ▸</b><small v-if="what">{{ what }}</small></button>
    <small v-if="studio.direct" class="muted">Zmiany idą od razu na wizję</small>
    <button class="desk-brk" :class="{ on: studio.program.scene === 'break' }" :aria-pressed="studio.program.scene === 'break'" :title="studio.program.scene === 'break' ? 'Obraz i dźwięk wracają do tego, co było' : 'Od razu na wizję: plansza „Zaraz wracamy”, dźwięk wyciszony'" @click="studio.program.scene === 'break' ? breakOff() : breakOn()"><Icon :name="studio.program.scene === 'break' ? 'play' : 'pause'" />{{ studio.program.scene === 'break' ? 'Koniec przerwy' : 'Przerwa' }}</button>
    <small v-if="studio.program.scene === 'break'" class="desk-brk-note" role="status">Widzowie widzą planszę i nie słyszą dźwięku.</small>
    <span class="spacer"></span>
    <span v-if="music.playing" class="desk-music-pill" :title="'Podkład: ' + musicName"><MusicEq /><span>{{ musicName }}</span><button class="small" @click="stopMusic(3)">Wycisz</button></span>
  </div>
  <!-- dźwięk transmisji: zawsze na widoku, obok obrazu -->
  <AudioMeter />
  </div>
  </div>
  <div v-if="chat" class="mons-chat"><LiveChat docked /></div>
  </div>
</template>

<style scoped>
.desk-brk { display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 7px 14px; border: 1px solid var(--line); border-radius: 9px; font-size: 13px; font-weight: 600; }
:global(.desk.cols .desk-take .desk-brk) { align-self: flex-end; padding: 5px 12px; font-size: 12.5px; }
.desk-brk.on { background: var(--accent); border-color: var(--accent); color: #2a1a00; }
.desk-brk :deep(svg) { width: 15px; height: 15px; }
.desk-brk-note { color: var(--accent); }
.desk-mons-col:has(> .mons-chat) { display: flex; flex-direction: column; }
.mons-chat { flex: 1 0 auto; min-height: clamp(200px, 30vh, 300px); margin-top: 12px; }
.mons-size { display: flex; align-items: center; gap: 2px; margin: 0 0 6px; font-size: 11px; color: var(--muted); }
.mons-size span { margin-right: 6px; }
.mons-size span.mons-lay { margin-left: 14px; }
.mons-size button :deep(svg) { display: block; width: 15px; height: 15px; }
@media (max-width: 999px) { .mons-lay { display: none; } } /* wąskie okno: kolumny i tak nie ma */
.mons-size button { min-width: 26px; padding: 2px 6px; border: 1px solid var(--line); border-radius: 6px; background: transparent; color: var(--muted); font-size: 11px; font-weight: 700; }
.mons-size button.on { border-color: var(--accent); color: var(--text); }
.mon-cam { border: 0; cursor: default; display: inline-flex; align-items: center; gap: 4px; max-width: 100%; margin-left: 0; padding: 1px 8px; overflow: hidden; border-radius: 999px; background: color-mix(in srgb, var(--text) 10%, transparent); color: var(--text); font-size: 11px; font-weight: 600; letter-spacing: 0; text-transform: none; text-overflow: ellipsis; white-space: nowrap; vertical-align: middle; }
.mon-cam :deep(svg) { width: 13px; height: 13px; flex: none; }
.mon-cam-msg { margin: 6px 0 0; padding: 6px 10px; border-radius: 8px; background: color-mix(in srgb, #e5484d 14%, transparent); color: var(--text); font-size: 12px; }
.mon-cam.none { cursor: pointer; background: color-mix(in srgb, #e5484d 22%, transparent); color: #ff8a8d; }
</style>
