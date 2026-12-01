// Wezwania z Kids Club (moduł Kids Club w telefonie) na rzutniku. Komputer z rzutnikiem (widok Rzutnika albo włączony
// rzutnik) co 5 s pobiera z bazy wezwania. Nowy numer NIE trafia od razu na ekran: w panelu pojawia się wyraźne
// powiadomienie (z dźwiękiem) — osoba przy rzutniku wybiera miejsce i decyduje „Pokaż” albo „Nie teraz”.
// Pokazane numery idą do okna nakładki (src/main/kidsOverlay.ts — tylko na rzutniku, nie na streamie), a baza zapisuje,
// że są na ekranie (nauczyciel widzi to w telefonie). „Pokaż próbnie” w Ustawieniach — przykładowe wezwanie.
import { computed, reactive, ref, watch } from 'vue'
import { api, cloud, output, role, settings } from './state'

export type KidCall = { id: number, num: string, room?: string, shown?: boolean }
export const kidsCalls = ref<KidCall[]>([])
const local = reactive({ shown: new Set<number>(), hidden: new Set<number>(), later: new Set<number>(), test: [] as KidCall[] })
export const kidsTest = computed(() => local.test.length > 0)
const all = computed(() => [...kidsCalls.value, ...local.test])
const isShown = (c: KidCall) => !local.hidden.has(c.id) && (local.shown.has(c.id) || !!c.shown)
// czekają na decyzję osoby przy rzutniku / są na ekranie
export const kidsPending = computed(() => all.value.filter(c => !isShown(c) && !local.later.has(c.id)))
export const kidsOnScreen = computed(() => all.value.filter(isShown))
export const kidsActive = computed(() => settings.kidsCalls !== false && (role.value === 'display' || output.value.open))
let timer: ReturnType<typeof setInterval> | 0 = 0

function push() {
  if (!api?.kidsOverlay) return
  api.kidsOverlay({ calls: kidsActive.value && output.value.open ? kidsOnScreen.value : [], pos: settings.kidsPos || 'top', inPage: !settings.screenShare })
}
// krótki, wyraźny sygnał przy nowym wezwaniu (trzy tony w górę)
function chime() {
  try {
    const a = new AudioContext()
    ;[660, 880, 1100].forEach((f, i) => {
      const o = a.createOscillator(), g = a.createGain(), t = a.currentTime + i * 0.16
      o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3)
      o.connect(g).connect(a.destination); o.start(t); o.stop(t + 0.35)
    })
    setTimeout(() => a.close().catch(() => {}), 1500)
  } catch { /* bez dźwięku */ }
}
async function poll() {
  if (!cloud || !kidsActive.value) return
  const r: any = await cloud.kidCalls().catch(() => null)
  if (!r || r.error) return // bez logowania albo bez sieci — zostaje ostatni stan (wezwania i tak wygasają w bazie)
  const next: KidCall[] = (r.calls || []).map(c => ({ id: c.id, num: String(c.num), room: c.room || '', shown: !!c.shown }))
  const known = new Set(kidsCalls.value.map(c => c.id))
  const fresh = next.some(c => !known.has(c.id) && !c.shown)
  // stan z bazy wygrywa: zdjęte przez innego operatora albo nauczyciela — porządki w lokalnych znacznikach
  for (const set of [local.shown, local.hidden, local.later]) for (const id of [...set]) if (id > 0 && !next.some(c => c.id === id)) set.delete(id)
  if (JSON.stringify(next) !== JSON.stringify(kidsCalls.value)) kidsCalls.value = next
  if (fresh) chime()
}
export function startKidsCalls() {
  if (timer) return
  timer = setInterval(poll, 5000)
  poll()
  watch(() => [kidsActive.value, output.value.open, settings.kidsPos, settings.screenShare, kidsOnScreen.value.map(c => c.num).join(',')], push)
  watch(kidsActive, on => { if (on) poll() })
}
const mark = (c: KidCall, on: boolean) => { if (c.id > 0) cloud?.kidCallShown(c.id, on).catch(() => {}) }
// osoba przy rzutniku: pokaż wybrane (albo wszystkie czekające) w wybranym miejscu
export function showKids(calls: KidCall[] = kidsPending.value, pos?: string) {
  if (pos) settings.kidsPos = pos
  for (const c of calls) { local.shown.add(c.id); local.hidden.delete(c.id); local.later.delete(c.id); if (c.id > 0) c.shown = true; mark(c, true) }
}
export function laterKids(calls: KidCall[] = kidsPending.value) {
  for (const c of calls) local.later.add(c.id)
  local.test = local.test.filter(t => !calls.includes(t))
}
export function hideKids(calls: KidCall[] = kidsOnScreen.value) {
  for (const c of calls) { local.shown.delete(c.id); local.hidden.add(c.id); local.later.add(c.id); if (c.id > 0) c.shown = false; mark(c, false) }
  local.test = local.test.filter(t => !calls.includes(t))
}
// „Pokaż próbnie”: przykładowe wezwanie czeka w panelu jak prawdziwe (bez bazy)
let testN = 0
export function testKidsCalls() {
  for (const set of [local.shown, local.hidden, local.later]) for (const id of [...set]) if (id < 0) set.delete(id)
  testN += 2
  local.test = [{ id: -testN - 1, num: '30', room: 'próba' }, { id: -testN - 2, num: '7', room: 'próba' }]; chime()
}
