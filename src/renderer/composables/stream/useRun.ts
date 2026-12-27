// Przebieg nabożeństwa w Studiu: co trwa, co następne i jedno kliknięcie, które ustawia następny punkt na podglądzie
// (scena, nakładki, ujęcie). Na wizję — zawsze tym samym „Na wizję”; wtedy punkt staje się „teraz”.
// Ujęcie (ruch prawdziwej kamery): gdy transmisja nie pokazuje kamery — od razu, żeby stała gotowa; gdy pokazuje — dopiero
// po „Na wizję”, bo widzowie zobaczyliby przejazd. Napisy pieśni włączają się i wyłączają razem z wejściem na wizję.
import { computed, onBeforeUnmount, onMounted, ref, type Ref } from 'vue'
import { DEFAULT_TIME, itemById, label, now, settings, today, uid } from '@/stores'
import { DEFAULT_TYPES, addMinutes, categoryName } from '@web/services/church'
import { ANN_MEDIA, change, differs, goScene, myScene, runShot, sceneDefault, sceneName, setText, showsCamera, studio, takeHooks, toggleLyrics } from '@/services/studio'
import { liveStyles, sceneLook } from '@/services/studio/look'
import { BOARD, boardForStep } from '@/services/studio/presets'
import { gimbals, goShot, shotsOf } from '@/services/gimbal'
import { logMark } from '@/services/studio/liveLog'
import type { Look, Service } from '@/types'
import type { RunLook, RunPlan } from '@/types/settings'

// plan — wartości z planu nabożeństwa (podpowiedzi w polach, gdy punkt ma własne)
export interface RunStep { key: string, cat: string, name: string, detail: string, time: string, own?: boolean, plan?: { name: string, detail: string, time: string } }
const DEFAULTS: Record<string, RunLook> = {
  _start: { scene: 'countdown', lyrics: false }, _end: { scene: 'end', lyrics: false },
  uwielbienie: { scene: 'camera', lyrics: true }, kazanie: { scene: 'camera', lower: true, lyrics: false },
}

/* ---------- własny przebieg ---------- */
// Zmiany („Każde nabożeństwo” albo „Tylko to”) leżą obok planu, więc poprawki w planie dalej tu docierają.
const EVERY = '*'
// Szybkie akcje: ten sam mechanizm, ale bez planu — same własne przyciski, jedne dla wszystkich nabożeństw.
export const QUICK = '_quick'
const quickStart = (): RunPlan => {
  const list: [string, RunLook][] = [['Odliczanie', { scene: 'countdown' }], ['Uwielbienie', { scene: 'camera', lyrics: true }], ['Kazanie', { scene: 'camera', lower: true }], ['Modlitwa', { scene: 'camera', prayer: true }], ['Ogłoszenia', { scene: 'life' }], ['Koniec', { scene: 'end' }]]
  return { own: list.map(([name], i) => ({ key: 'q' + i, name })), patch: Object.fromEntries(list.map(([, look], i) => ['q' + i, { look: { lyrics: false, ...look } }])) }
}
export const runOnly = (svc: string) => !!svc && !!settings.runCustom?.[svc]
export const runPlan = (svc: string): RunPlan => svc === QUICK ? settings.runCustom?.[QUICK] || quickStart() : settings.runCustom?.[svc] || settings.runCustom?.[EVERY] || {}
function savePlan(svc: string, fn: (p: RunPlan) => void) {
  const id = svc === QUICK || runOnly(svc) ? svc : EVERY, p: RunPlan = JSON.parse(JSON.stringify(id === QUICK ? runPlan(id) : settings.runCustom?.[id] || {}))
  fn(p); settings.runCustom = { ...(settings.runCustom || {}), [id]: p }
}
export function setRunOnly(svc: string, on: boolean) {
  const all = { ...(settings.runCustom || {}) }
  if (on) {
    all[svc] = JSON.parse(JSON.stringify(all[EVERY] || {}))
    const old = Object.keys(all).filter(k => k !== EVERY && k !== QUICK && k !== svc) // zostaje kilka ostatnich nabożeństw
    for (const k of old.slice(0, Math.max(0, old.length - 7))) delete all[k]
  } else delete all[svc]
  settings.runCustom = all
}
export function resetRun(svc: string) { const all = { ...(settings.runCustom || {}) }; delete all[runOnly(svc) ? svc : EVERY]; settings.runCustom = all }
export const runTouched = (svc: string) => { if (svc === QUICK) return !!settings.runCustom?.[QUICK]; const p = runPlan(svc); return !!(p.order?.length || p.hide?.length || p.own?.length || Object.keys(p.patch || {}).length) }
const catOf = (key: string) => key.split('#')[0]
export const runLook = (key: string, svc: string): RunLook => { const cat = catOf(key); return { ...(DEFAULTS[cat] || { scene: 'camera', lyrics: false }), ...(settings.runLooks?.[cat] || {}), ...(runPlan(svc).patch?.[key]?.look || {}) } }
export function setRunLook(key: string, svc: string, look: Partial<RunLook>) { savePlan(svc, p => { const x = (p.patch ||= {})[key] ||= {}; x.look = { ...(x.look || {}), ...look } }) }
export function editStep(s: RunStep, svc: string, patch: { name?: string, detail?: string, time?: string }) {
  savePlan(svc, p => {
    const own = p.own?.find(o => o.key === s.key)
    if (own) { Object.assign(own, patch); return }
    const x: any = (p.patch ||= {})[s.key] ||= {}
    for (const [k, v] of Object.entries(patch)) if (v?.trim() && v !== (s.plan as any)?.[k]) x[k] = v; else delete x[k] // puste albo jak w planie — wraca plan
  })
}
// kolejność: zapisana lista; punkty, których na niej nie ma (nowe w planie), wchodzą po swoim poprzedniku z planu
export function arrange(base: string[], own: string[], order: string[] = []) {
  const known = new Set([...base, ...own]), out = order.filter((k, i) => known.has(k) && order.indexOf(k) === i)
  if (!out.length) return [...base, ...own]
  base.forEach((k, i) => { if (!out.includes(k)) { const prev = base.slice(0, i).reverse().find(x => out.includes(x)); out.splice(prev ? out.indexOf(prev) + 1 : 0, 0, k) } })
  return [...out, ...own.filter(k => !out.includes(k))]
}
export const ends = (key: string) => key === '_start' || key === '_end'

// plansza z ogłoszeniami w tym punkcie: co zamiast tych z presetu
const boardOwn = (l: RunLook) => (l.scene === 'end' || !l.ann ? undefined : l.ann === 'pick' ? { annSrc: 'app', annOnly: l.annOnly || [] } : { annSrc: l.ann })
// scena punktu; usunięta własna scena — Kamera
export const realScene = (l: RunLook) => (sceneName(l.scene) ? l.scene : 'camera')
const kindOf = (l: RunLook) => myScene(l.scene)?.scene || l.scene
export const hasBoard = (l: RunLook) => !!BOARD[kindOf(l)]
export const hasAnn = (l: RunLook) => ['countdown', 'life'].includes(kindOf(l))
// ten sam wygląd, który ustawi „na podgląd” — do obrazka w oknie przebiegu
export function stepLook(l: RunLook): Look {
  const id = realScene(l), look: any = { ...sceneLook(id), lowerThird: !!l.lower, prayer: !!l.prayer, verse: null, lyricsOn: !!l.lyrics }
  const kind = BOARD[look.scene]
  if (kind) {
    const pid = l.preset || myScene(id)?.preset || settings.presetOn?.[kind], p = settings.studioPresets?.find(x => x.id === pid && x.kind === kind), st: any = look.styles || liveStyles()
    look.styles = { ...st, [kind]: { ...(p ? JSON.parse(JSON.stringify(p.data)) : st[kind]), ...(boardOwn(l) || {}) } }
  }
  if (look.scene === 'media' && l.media) look.media = l.media
  return look
}
// ujęcia do wyboru: nazwa, bo numer zmienia się po przestawieniu kolejności
export const shotNames = () => [...new Set(gimbals.flatMap(g => shotsOf(g).map(s => s.name)))]
export function lookText(l: RunLook) {
  const p = l.preset && hasBoard(l) && settings.studioPresets?.find(x => x.id === l.preset)
  const it = l.media && l.scene === 'media' ? l.media === ANN_MEDIA ? 'ogłoszenia w pętli' : itemById(l.media) && label(itemById(l.media)) : ''
  const ann = hasAnn(l) && l.ann && l.ann !== 'app' ? l.ann === 'pick' ? 'wybrane ogłoszenia' : itemById(l.ann) && label(itemById(l.ann)) : ''
  return [sceneName(realScene(l)) + (p ? ' „' + p.name + '”' : ''), it, ann, l.shot && 'ujęcie ' + l.shot, l.lower && 'pasek mówcy', l.prayer && 'modlitwa', l.lyrics && 'napisy'].filter(Boolean).join(' · ')
}
export function toShot(name?: string) {
  if (!name) return
  for (const g of gimbals) { const i = shotsOf(g).findIndex(s => s.name === name); if (i >= 0 && g.state === 'on') { goShot(g, i); return } }
}

const prepared = ref(''), waitShot = runShot // punkt czekający na „Na wizję” i ujęcie, które pojedzie razem z nim

// szybka akcja „na wizji”: to, co ustawiła, dalej jest w obrazie (po innej scenie albo nakładce podświetlenie gaśnie)
const seen = (l: Look) => JSON.stringify([l.scene, l.my || '', !!l.lowerThird, !!l.prayer, l.scene === 'media' ? l.media : ''])
const quickSet = ref({ key: '', look: '' }), quickAir = ref({ key: '', look: '' })

export function useRun(service: Ref<Service | null>, quick = false) {
  const planned = computed(() => !!service.value?.program?.length)
  const svcId = computed(() => (quick ? QUICK : service.value?.id || ''))
  const every = computed<RunStep[]>(() => {
    const s = service.value, items = planned.value ? s!.program! : DEFAULT_TYPES[0].program.map((p, i) => ({ key: 'd' + i, person: '', note: '', ...p }))
    const count: Record<string, number> = {}, own = runPlan(svcId.value)
    const mid = [...items].filter(p => p.offset >= 0).sort((a, b) => a.offset - b.offset).map(p => {
      const no = count[p.category] = (count[p.category] || 0) + 1
      const plan = {
        name: categoryName(p), detail: p.category === 'kazanie' ? p.title || s?.sermonTitle || '' : p.title || p.person || '',
        time: planned.value ? addMinutes(s!.time || DEFAULT_TIME, p.offset) : '',
      }
      return { key: p.category + '#' + no, cat: p.category, ...plan, plan }
    })
    const edge = (key: string, name: string): RunStep => ({ key, cat: key, name, detail: '', time: '', plan: { name, detail: '', time: '' } })
    const added = (own.own || []).map(o => ({ key: o.key, cat: '_own', name: o.name || 'Bez nazwy', detail: o.detail || '', time: o.time || '', own: true }))
    if (quick) return arrange([], added.map(x => x.key), own.order).map(k => added.find(x => x.key === k)!)
    const all = [...mid, ...added], order = arrange(mid.map(x => x.key), added.map(x => x.key), own.order)
    return [edge('_start', 'Przed nabożeństwem'), ...order.map(k => all.find(x => x.key === k)!), edge('_end', 'Zakończenie')].map((x: RunStep) => {
      const { look: _, ...text } = own.patch?.[x.key] || {}
      return x.own ? x : { ...x, ...text }
    })
  })
  const steps = computed(() => { const hide = runPlan(svcId.value).hide || []; return every.value.filter(x => !hide.includes(x.key)) })
  const isHidden = (key: string) => (runPlan(svcId.value).hide || []).includes(key)
  const look = (x: RunStep) => runLook(x.key, svcId.value)
  const clock = computed(() => new Date(now.value).toTimeString().slice(0, 5))
  const at = computed(() => {
    const s = service.value, r = settings.runAt, i = r && r.svc === (s?.id || '') ? steps.value.findIndex(x => x.key === r.key) : -1
    if (i >= 0) return i
    // bez wskazania: w dniu nabożeństwa według zegara, inaczej od początku
    let c = 0
    if (s?.date === today()) steps.value.forEach((x, k) => { if (x.time && x.time <= clock.value) c = k })
    return c
  })
  const current = computed<RunStep | undefined>(() => (quick ? steps.value.find(x => x.key === quickAir.value.key && seen(studio.program) === quickAir.value.look) : steps.value[at.value]))
  const next = computed(() => (quick ? null : steps.value[at.value + 1] || null))
  const mine = computed(() => steps.value.find(x => x.key === prepared.value) || null)
  const ready = computed(() => (quick && mine.value && seen(studio.preview) !== quickSet.value.look ? null : mine.value))
  const late = computed(() => !!next.value?.time && service.value?.date === today() && next.value.time <= clock.value)
  function setAt(key: string) {
    if (quick) quickAir.value = { ...quickSet.value, key }
    else settings.runAt = { svc: service.value?.id || '', key }
    const s = steps.value.find(x => x.key === key)
    if (s) logMark(s.cat === 'kazanie' && s.detail ? 'Kazanie: ' + s.detail : s.name)
  }
  // „teraz” bez zmian w obrazie
  function mark(key: string) { prepared.value = waitShot.value = ''; setAt(key) }

  /* układanie: kolejność zapisuje się cała (bez początku i końca, one stoją w miejscu) */
  const midKeys = () => every.value.filter(x => !ends(x.key)).map(x => x.key)
  function place(key: string, before: string) { // przed tym punktem; '_end' — na koniec
    if (ends(key) || key === before) return
    const ks = midKeys().filter(k => k !== key), i = before === '_start' ? 0 : ks.indexOf(before)
    ks.splice(i < 0 ? ks.length : i, 0, key)
    savePlan(svcId.value, p => { p.order = ks })
  }
  function shift(key: string, d: number) { // o jeden widoczny punkt
    const vis = steps.value.filter(x => !ends(x.key)).map(x => x.key), i = vis.indexOf(key), to = i + d
    if (i < 0 || to < 0 || to >= vis.length) return
    place(key, d < 0 ? vis[to] : vis[to + 1] || '_end')
  }
  function addStep(after: string, from?: RunStep) {
    const key = 'own-' + uid(), ks = midKeys(), i = after === '_start' ? 0 : ks.indexOf(after) + 1 || ks.length
    ks.splice(i, 0, key)
    savePlan(svcId.value, p => {
      p.own = [...(p.own || []), { key, name: from ? from.name : quick ? 'Nowa akcja' : 'Nowy punkt', detail: from?.detail || '', time: '' }]
      p.order = ks
      if (from) (p.patch ||= {})[key] = { look: { ...JSON.parse(JSON.stringify(look(from))) } }
    })
    return key
  }
  function removeStep(s: RunStep) { // własny — znika; z planu — tylko schowany tutaj
    if (prepared.value === s.key) prepared.value = waitShot.value = ''
    savePlan(svcId.value, p => {
      if (s.own) { p.own = (p.own || []).filter(o => o.key !== s.key); p.order = (p.order || []).filter(k => k !== s.key); if (p.patch) delete p.patch[s.key] }
      else p.hide = [...(p.hide || []).filter(k => k !== s.key), s.key]
    })
  }
  function showStep(key: string) { savePlan(svcId.value, p => { p.hide = (p.hide || []).filter(k => k !== key) }) }

  function prepare(step: RunStep) {
    const set = look(step), l = { ...set, scene: realScene(set) }, def = sceneDefault(l.scene)
    prepared.value = step.key; waitShot.value = ''
    // plansza „Tytuł części” sama bierze nazwę i tytuł z tego punktu
    if (l.scene === 'title') setText('title', { head: step.name, title: step.cat === 'kazanie' ? '' : step.detail, sub: '' })
    const own = myScene(l.scene), shot = l.shot || own?.shot
    if (own) goScene(l.scene)
    boardForStep(own?.scene || l.scene, l.preset || own?.preset, boardOwn(l))
    change(p => {
      if (own) { if (l.lower && !p.lowerThird) p.lowerAt = performance.now(); Object.assign(p, { lowerThird: !!l.lower || p.lowerThird, prayer: !!l.prayer || p.prayer, verse: null }); if (p.scene === 'media' && l.media) p.media = l.media; return }
      if (def) Object.assign(p, JSON.parse(JSON.stringify(def)))
      else Object.assign(p, { endOvl: false, qr: false, ovl: 'off', pips: [] })
      if (l.lower && !p.lowerThird) p.lowerAt = performance.now()
      Object.assign(p, { scene: l.scene, my: '', sc: null, lowerThird: !!l.lower, prayer: !!l.prayer, verse: null })
      if (l.scene === 'media' && l.media) p.media = l.media
    })
    if (quick) quickSet.value = { key: step.key, look: seen(studio.preview) }
    if (shot) { if (showsCamera(studio.program) && !studio.direct) waitShot.value = shot; else toShot(shot) }
    if (studio.direct || !differs()) commit() // obraz już taki jest i żadne ujęcie nie czeka — nie ma czego wysyłać
  }
  function commit() {
    const step = ready.value
    if (!step) { if (mine.value) prepared.value = waitShot.value = ''; return } // na podglądzie jest już coś innego
    const l = look(step)
    if (l.lyrics !== undefined && l.lyrics !== studio.program.lyricsOn) toggleLyrics()
    toShot(waitShot.value)
    prepared.value = waitShot.value = ''
    setAt(step.key)
  }
  onMounted(() => takeHooks.add(commit))
  onBeforeUnmount(() => { takeHooks.delete(commit); if (mine.value) prepared.value = waitShot.value = '' })
  return { quick, svcId, steps, every, isHidden, look, planned, current, next, ready, late, mark, prepare, waitShot, place, shift, addStep, removeStep, showStep }
}
