<script lang="ts">
// Jeden krok przewodnika. state: ok — sprawdzone samo, wait/bad — aplikacja widzi, że czegoś brakuje, '' — trzeba
// odhaczyć samemu. once: wystarczy raz (np. dźwięk było słychać) — potem krok zostaje odhaczony.
export interface GuideStep {
  id: string
  title: string
  text: string[] // co zrobić, po kolei
  tip?: string
  state: 'ok' | 'wait' | 'bad' | ''
  info?: string // co aplikacja teraz widzi
  once?: boolean
  target?: string[] // co podświetlić (pierwszy widoczny element)
  block?: ScrollLogicalPosition // jak przewinąć do podświetlonego miejsca (domyślnie: tylko gdy go nie widać)
  enter?: () => void // np. otwórz właściwą zakładkę
  act?: { label: string, run: () => void }
}
</script>
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { settings, today } from '@/stores'

// „Krok po kroku”: okienko, które prowadzi przez przygotowanie do nabożeństwa. Nie zasłania pracy (nie jest oknem
// na cały ekran) — podświetla właściwe miejsce, samo sprawdza, co się da, i pamięta postęp do końca dnia.
const props = defineProps<{ id: string, title: string, steps: GuideStep[] }>()
const emit = defineEmits<{ close: [] }>()

const saved = computed(() => { const g = settings.guide?.[props.id]; return g?.day === today() ? g : { day: today(), step: '', done: [] as string[] } })
const save = (p: Partial<{ step: string, done: string[] }>) => { settings.guide = { ...settings.guide, [props.id]: { ...saved.value, ...p } } }
const index = computed(() => Math.max(0, props.steps.findIndex(s => s.id === saved.value.step)))
const step = computed(() => props.steps[index.value])
const last = computed(() => index.value === props.steps.length - 1)
const stateOf = (s: GuideStep) => (saved.value.done.includes(s.id) ? 'ok' : s.state)
const mark = (id: string) => { if (!saved.value.done.includes(id)) save({ done: [...saved.value.done, id] }) }
const readyCount = computed(() => props.steps.filter(s => stateOf(s) === 'ok').length)
const left = computed(() => props.steps.filter((s, i) => i < props.steps.length - 1 && stateOf(s) !== 'ok'))
const listOpen = ref(false)

watch(() => props.steps.filter(s => s.once && s.state === 'ok').map(s => s.id).join(), ids => { for (const id of ids.split(',').filter(Boolean)) mark(id) }, { immediate: true })

function go(i: number) { const s = props.steps[Math.max(0, Math.min(props.steps.length - 1, i))]; if (s) save({ step: s.id }); listOpen.value = false }
function next() {
  if (!step.value.state) mark(step.value.id)
  if (last.value) emit('close')
  else go(index.value + 1)
}
const nextLabel = computed(() => (last.value ? 'Zakończ' : stateOf(step.value) === 'ok' ? 'Dalej' : step.value.state ? 'Pomiń na razie' : 'Zrobione, dalej'))

/* ---------- podświetlenie i miejsce okienka ---------- */
// Ramka to obrys samego elementu (atrybut data-guide, style niżej) — przewija się razem z nim i chowa tam, gdzie on.
const card = ref<HTMLElement | null>(null)
const corner = ref('br')
// Przeciągnięte za nagłówek zostaje tam, gdzie je położono (do zamknięcia); dwa kliknięcia — znów samo wybiera róg.
const pos = ref<{ x: number, y: number } | null>(null)
let grab: { dx: number, dy: number } | null = null
const inside = (x: number, y: number) => ({ x: Math.max(8, Math.min(x, innerWidth - (card.value?.offsetWidth || 400) - 8)), y: Math.max(8, Math.min(y, innerHeight - (card.value?.offsetHeight || 320) - 8)) })
function dragDown(e: PointerEvent) {
  if (e.button || (e.target as HTMLElement).closest('button')) return
  const r = card.value!.getBoundingClientRect()
  card.value!.getAnimations().forEach(a => a.cancel())
  grab = { dx: e.clientX - r.left, dy: e.clientY - r.top }
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function dragMove(e: PointerEvent) { if (grab) pos.value = inside(e.clientX - grab.dx, e.clientY - grab.dy) }
function dragUp() { grab = null }
let marked: Element | null = null
function find(): Element | null {
  for (const sel of step.value?.target || []) {
    for (const el of document.querySelectorAll(sel)) { const r = el.getBoundingClientRect(); if (r.width > 4 && r.height > 4) return el }
  }
  return null
}
function outline(el: Element | null) {
  if (el === marked && (!el || el.hasAttribute('data-guide'))) {
    if (el instanceof HTMLElement) el.style.setProperty('--gd-off', room(el) + 'px') // kolumna mogła zmienić szerokość
    return
  }
  marked?.removeAttribute('data-guide')
  if (marked instanceof HTMLElement) marked.style.removeProperty('--gd-off')
  marked = el
  if (el instanceof HTMLElement) el.style.setProperty('--gd-off', room(el) + 'px')
  el?.setAttribute('data-guide', '')
}
// Ile miejsca jest wokół elementu, zanim utnie go przewijana kolumna — bez zapasu ramka idzie do środka, zamiast znikać z boku.
function room(el: HTMLElement) {
  const r = el.getBoundingClientRect()
  let gap = Math.min(r.left, innerWidth - r.right)
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const o = getComputedStyle(p)
    if (o.overflowX === 'visible' && o.overflowY === 'visible') continue
    const b = p.getBoundingClientRect(), top = b.top + p.clientTop, left = b.left + p.clientLeft
    gap = Math.min(gap, r.left - left, left + p.clientWidth - r.right, r.top - top + p.scrollTop, p.scrollHeight - p.scrollTop - (r.bottom - top))
  }
  return Math.max(-2, Math.min(4, Math.floor(gap) - 2))
}
async function place() {
  const el = find(), r = el?.getBoundingClientRect()
  outline(el)
  if (pos.value) { // przeciągnięte: tylko pilnuj, żeby nie wyszło poza ekran (kroki mają różną wysokość)
    const p = inside(pos.value.x, pos.value.y)
    if (!grab && (p.x !== pos.value.x || p.y !== pos.value.y)) pos.value = p
    return
  }
  // okienko w rogu, w którym najmniej zasłania podświetlone miejsce (przy remisie zostaje tam, gdzie jest)
  const w = card.value?.offsetWidth || 400, h = card.value?.offsetHeight || 320, M = 16
  const over = (c: string) => {
    if (!r) return 0
    const x = c[1] === 'r' ? innerWidth - w - M : M, y = c[0] === 'b' ? innerHeight - h - M : 72
    return Math.max(0, Math.min(x + w, r.right + 6, innerWidth) - Math.max(x, r.left - 6)) * Math.max(0, Math.min(y + h, r.bottom + 6, innerHeight) - Math.max(y, r.top - 6))
  }
  const best = ['br', 'bl', 'tr', 'tl'].reduce((a, c) => (over(c) < over(a) ? c : a), corner.value)
  if (best === corner.value) return
  // płynny przejazd do nowego rogu
  const from = card.value?.getBoundingClientRect()
  corner.value = best
  await nextTick()
  const to = card.value?.getBoundingClientRect()
  if (from && to) card.value!.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.22, .8, .24, 1)' })
}
watch(() => step.value?.id, async () => {
  step.value?.enter?.()
  await nextTick()
  setTimeout(() => { place(); marked?.scrollIntoView({ block: step.value?.block || 'nearest', behavior: 'smooth' }) }, 260) // po rozwinięciu kolumny
}, { immediate: true })
let timer = 0
onMounted(() => { timer = window.setInterval(place, 300); addEventListener('resize', place) })
onBeforeUnmount(() => { clearInterval(timer); removeEventListener('resize', place); outline(null) })
</script>

<template>
  <Teleport to="body">
    <div ref="card" class="gd" :class="pos ? '' : corner" :style="pos ? { left: pos.x + 'px', top: pos.y + 'px' } : null" role="dialog" :aria-label="title">
      <header title="Przeciągnij, żeby przesunąć. Dwa kliknięcia — wraca na swoje miejsce" @pointerdown="dragDown" @pointermove="dragMove" @pointerup="dragUp" @pointercancel="dragUp" @dblclick="pos = null">
        <b>{{ title }}</b>
        <button class="gd-count" :aria-expanded="listOpen" title="Pokaż wszystkie kroki" @click="listOpen = !listOpen">Krok {{ index + 1 }} z {{ steps.length }}<Icon :name="listOpen ? 'up' : 'down'" /></button>
        <button class="iconbtn" aria-label="Zamknij przewodnik" title="Zamknij — postęp zostaje do końca dnia" @click="emit('close')"><Icon name="x" /></button>
      </header>
      <div class="gd-bar" role="progressbar" :aria-valuenow="readyCount" aria-valuemin="0" :aria-valuemax="steps.length" :aria-label="'Gotowe: ' + readyCount + ' z ' + steps.length"><i v-for="s in steps" :key="s.id" :class="[stateOf(s), { cur: s.id === step.id }]"></i></div>

      <ol v-if="listOpen" class="gd-list">
        <li v-for="(s, i) in steps" :key="s.id"><button :class="{ cur: i === index }" :aria-current="i === index ? 'step' : undefined" @click="go(i)"><span class="gd-n" :class="stateOf(s)"><Icon v-if="stateOf(s) === 'ok'" name="check" /><template v-else>{{ i + 1 }}</template></span>{{ s.title }}</button></li>
      </ol>
      <div v-else :key="step.id" class="gd-body">
        <h3>{{ step.title }}</h3>
        <ol v-if="step.text.length > 1"><li v-for="t in step.text" :key="t">{{ t }}</li></ol>
        <p v-else>{{ step.text[0] }}</p>
        <p v-if="step.tip" class="gd-tip">{{ step.tip }}</p>
        <p v-if="step.info || stateOf(step) === 'ok'" class="gd-info" :class="stateOf(step)" role="status"><Icon :name="stateOf(step) === 'ok' ? 'check' : 'info'" /><span>{{ step.info || 'Zrobione' }}</span></p>
        <div v-if="last && left.length" class="gd-left"><b>Zostało do sprawdzenia</b><button v-for="s in left" :key="s.id" class="small" @click="go(steps.indexOf(s))">{{ s.title }}</button></div>
        <button v-if="step.act" class="gd-act" @click="step.act.run()">{{ step.act.label }}</button>
      </div>
      <footer>
        <button class="ghostbtn" :disabled="!index" @click="go(index - 1)">Wstecz</button>
        <span class="spacer"></span>
        <button :class="{ primary: nextLabel !== 'Pomiń na razie' }" @click="next">{{ nextLabel }}</button>
      </footer>
    </div>
  </Teleport>
</template>

<style scoped>
.gd { position: fixed; z-index: 90; width: 400px; max-width: calc(100vw - 32px); max-height: calc(100vh - 104px); display: flex; flex-direction: column; border-radius: 16px; background: var(--panel2); border: 1px solid color-mix(in srgb, var(--accent) 45%, var(--line)); box-shadow: 0 18px 48px rgba(0, 0, 0, .55); }
.gd.br { right: 16px; bottom: 16px; } .gd.bl { left: 16px; bottom: 16px; } .gd.tr { right: 16px; top: 72px; } .gd.tl { left: 16px; top: 72px; }
.gd header { cursor: grab; touch-action: none; user-select: none; display: flex; align-items: center; gap: 8px; padding: 12px 10px 8px 16px; }
.gd header:active { cursor: grabbing; }
.gd header button { cursor: pointer; }
.gd header > b { flex: 1; min-width: 0; }
.gd-count { display: inline-flex; align-items: center; gap: 4px; padding: 4px 10px; border-radius: 999px; font-size: 12px; color: var(--muted); background: transparent; white-space: nowrap; }
.gd-count :deep(svg) { width: 14px; height: 14px; }
.gd-bar { display: flex; gap: 3px; padding: 0 16px; }
.gd-bar i { flex: 1; height: 4px; border-radius: 2px; background: var(--line); }
.gd-bar i.ok { background: var(--ok); } .gd-bar i.cur { box-shadow: 0 0 0 1.5px var(--accent); }
.gd-body { overflow-y: auto; padding: 14px 16px 4px; }
.gd-body h3 { margin: 0 0 8px; font-size: 18px; line-height: 1.3; }
.gd-body p, .gd-body li { font-size: 14px; line-height: 1.5; }
.gd-body p { margin: 0 0 10px; }
.gd-body ol { margin: 0 0 10px; padding-left: 20px; }
.gd-body li + li { margin-top: 5px; }
.gd-body .gd-tip { color: var(--muted); }
.gd-info { display: flex; align-items: flex-start; gap: 8px; padding: 8px 10px; border-radius: 10px; background: var(--panel3); }
.gd-info span { min-width: 0; overflow-wrap: anywhere; }
.gd-info :deep(svg) { flex: none; width: 16px; height: 16px; margin-top: 2px; }
.gd-info.ok { color: var(--ok); background: color-mix(in srgb, var(--ok) 13%, transparent); }
.gd-info.wait { color: #f3c983; background: color-mix(in srgb, var(--accent) 13%, transparent); }
.gd-info.bad { color: #ff9b94; background: color-mix(in srgb, var(--live) 16%, transparent); }
.gd-act { width: 100%; margin-bottom: 10px; border-color: var(--accent); font-weight: 600; }
.gd-left { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.gd-left b { width: 100%; }
.gd-list { overflow-y: auto; margin: 8px 0 0; padding: 0 10px; list-style: none; }
.gd-list button { display: flex; align-items: center; justify-content: flex-start; gap: 10px; width: 100%; padding: 7px 8px; border-color: transparent; background: transparent; text-align: left; }
.gd-list button.cur { background: var(--panel3); }
.gd-n { flex: none; display: grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; background: var(--line); font-size: 12px; font-weight: 700; }
.gd-n :deep(svg) { width: 13px; height: 13px; }
.gd-n.ok { background: var(--ok); color: #10281c; }
.gd footer { display: flex; align-items: center; gap: 8px; padding: 10px 16px 14px; }
.gd footer button:not(.primary):not(.ghostbtn), .gd-left button { background: var(--panel3); border-color: color-mix(in srgb, var(--text) 18%, transparent); }
</style>

<style>
/* podświetlone miejsce (element spoza tego komponentu) */
[data-guide] { outline: 2px solid var(--accent) !important; outline-offset: var(--gd-off, 4px); scroll-margin: 12px; /* ramka mieści się po przewinięciu */ animation: gd-ring 1.5s ease-in-out .15s 2; }
.desk-scenes[data-guide], ul.list[data-guide], .svc-line[data-guide], .keys[data-guide] { border-radius: 10px; }
@keyframes gd-ring { 50% { outline-color: transparent; } }
@media (prefers-reduced-motion: reduce) { [data-guide] { animation: none; } }
</style>
