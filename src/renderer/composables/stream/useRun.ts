// Przebieg nabożeństwa w Studiu: co trwa, co następne i jedno kliknięcie, które ustawia następny punkt na podglądzie
// (scena, nakładki, ujęcie). Na wizję — zawsze tym samym „Na wizję”; wtedy punkt staje się „teraz”.
// Ujęcie (ruch prawdziwej kamery): gdy transmisja nie pokazuje kamery — od razu, żeby stała gotowa; gdy pokazuje — dopiero
// po „Na wizję”, bo widzowie zobaczyliby przejazd. Napisy pieśni włączają się i wyłączają razem z wejściem na wizję.
import { computed, onBeforeUnmount, onMounted, ref, type Ref } from 'vue'
import { DEFAULT_TIME, now, settings, today } from '@/stores'
import { CATEGORIES, DEFAULT_TYPES, addMinutes, categoryName } from '@web/services/church'
import { change, differs, goScene, myScene, runShot, sceneDefault, sceneName, setText, showsCamera, studio, takeHooks, toggleLyrics } from '@/services/studio'
import { gimbals, goShot, shotsOf } from '@/services/gimbal'
import { logMark } from '@/services/studio/liveLog'
import type { Service } from '@/types'
import type { RunLook } from '@/types/settings'

export interface RunStep { key: string, cat: string, name: string, detail: string, time: string }
export const RUN_KINDS: [string, string][] = [['_start', 'Przed nabożeństwem'], ...CATEGORIES.filter(c => c.id !== 'porzadek').map(c => [c.id, c.name] as [string, string]), ['_end', 'Po nabożeństwie']]
const DEFAULTS: Record<string, RunLook> = {
  _start: { scene: 'countdown', lyrics: false }, _end: { scene: 'end', lyrics: false },
  uwielbienie: { scene: 'camera', lyrics: true }, kazanie: { scene: 'camera', lower: true, lyrics: false },
}
export const runLook = (cat: string): RunLook => ({ ...(DEFAULTS[cat] || { scene: 'camera', lyrics: false }), ...(settings.runLooks?.[cat] || {}) })
export function setRunLook(cat: string, patch: Partial<RunLook>) { settings.runLooks = { ...(settings.runLooks || {}), [cat]: { ...runLook(cat), ...patch } } }
// ujęcia do wyboru: nazwa, bo numer zmienia się po przestawieniu kolejności
export const shotNames = () => [...new Set(gimbals.flatMap(g => shotsOf(g).map(s => s.name)))]
export function lookText(l: RunLook) {
  return [sceneName(l.scene), l.shot && 'ujęcie ' + l.shot, l.lower && 'pasek mówcy', l.prayer && 'modlitwa', l.lyrics && 'napisy'].filter(Boolean).join(' · ')
}
export function toShot(name?: string) {
  if (!name) return
  for (const g of gimbals) { const i = shotsOf(g).findIndex(s => s.name === name); if (i >= 0 && g.state === 'on') { goShot(g, i); return } }
}

const prepared = ref(''), waitShot = runShot // punkt czekający na „Na wizję” i ujęcie, które pojedzie razem z nim

export function useRun(service: Ref<Service | null>) {
  const planned = computed(() => !!service.value?.program?.length)
  const steps = computed<RunStep[]>(() => {
    const s = service.value, items = planned.value ? s!.program! : DEFAULT_TYPES[0].program.map((p, i) => ({ key: 'd' + i, person: '', note: '', ...p }))
    const mid = [...items].filter(p => p.offset >= 0).sort((a, b) => a.offset - b.offset).map(p => ({
      key: p.key, cat: p.category, name: categoryName(p),
      detail: p.category === 'kazanie' ? p.title || s?.sermonTitle || '' : p.title || p.person || '',
      time: planned.value ? addMinutes(s!.time || DEFAULT_TIME, p.offset) : '',
    }))
    return [{ key: '_start', cat: '_start', name: 'Przed nabożeństwem', detail: '', time: '' }, ...mid, { key: '_end', cat: '_end', name: 'Zakończenie', detail: '', time: '' }]
  })
  const clock = computed(() => new Date(now.value).toTimeString().slice(0, 5))
  const at = computed(() => {
    const s = service.value, r = settings.runAt, i = r && r.svc === (s?.id || '') ? steps.value.findIndex(x => x.key === r.key) : -1
    if (i >= 0) return i
    // bez wskazania: w dniu nabożeństwa według zegara, inaczej od początku
    let c = 0
    if (s?.date === today()) steps.value.forEach((x, k) => { if (x.time && x.time <= clock.value) c = k })
    return c
  })
  const current = computed(() => steps.value[at.value]), next = computed(() => steps.value[at.value + 1] || null)
  const ready = computed(() => steps.value.find(x => x.key === prepared.value) || null)
  const late = computed(() => !!next.value?.time && service.value?.date === today() && next.value.time <= clock.value)
  function setAt(key: string) {
    settings.runAt = { svc: service.value?.id || '', key }
    const s = steps.value.find(x => x.key === key)
    if (s) logMark(s.cat === 'kazanie' && s.detail ? 'Kazanie: ' + s.detail : s.name)
  }
  function move(d: number) { const s = steps.value[at.value + d]; if (s) { prepared.value = waitShot.value = ''; setAt(s.key) } }

  function prepare(step: RunStep) {
    const l = runLook(step.cat), def = sceneDefault(l.scene)
    prepared.value = step.key; waitShot.value = ''
    // plansza „Tytuł części” sama bierze nazwę i tytuł z tego punktu
    if (l.scene === 'title') setText('title', { head: step.name, title: step.cat === 'kazanie' ? '' : step.detail, sub: '' })
    const own = myScene(l.scene), shot = l.shot || own?.shot
    if (own) goScene(l.scene)
    change(p => {
      if (own) { if (l.lower && !p.lowerThird) p.lowerAt = performance.now(); Object.assign(p, { lowerThird: !!l.lower || p.lowerThird, prayer: !!l.prayer || p.prayer, verse: null }); return }
      if (def) Object.assign(p, JSON.parse(JSON.stringify(def)))
      else Object.assign(p, { endOvl: false, qr: false, ovl: 'off', pips: [] })
      if (l.lower && !p.lowerThird) p.lowerAt = performance.now()
      Object.assign(p, { scene: l.scene, my: '', sc: null, lowerThird: !!l.lower, prayer: !!l.prayer, verse: null })
    })
    if (shot) { if (showsCamera(studio.program) && !studio.direct) waitShot.value = shot; else toShot(shot) }
    if (studio.direct || !differs()) commit() // obraz już taki jest i żadne ujęcie nie czeka — nie ma czego wysyłać
  }
  function commit() {
    const step = ready.value
    if (!step) return
    const l = runLook(step.cat)
    if (l.lyrics !== undefined && l.lyrics !== studio.program.lyricsOn) toggleLyrics()
    toShot(waitShot.value)
    prepared.value = waitShot.value = ''
    setAt(step.key)
  }
  onMounted(() => takeHooks.add(commit))
  onBeforeUnmount(() => { takeHooks.delete(commit); prepared.value = waitShot.value = '' })
  return { steps, planned, current, next, ready, late, move, prepare, waitShot }
}
