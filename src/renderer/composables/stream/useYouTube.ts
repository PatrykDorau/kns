import { ask } from '@/utils/ask'
// YouTube: kanał, stały klucz transmisji ze stanem sygnału, zaplanowane transmisje z tytułem i opisem z nabożeństwa.
import { computed, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import { api, prettyDate, servicePlace, serviceTime, settings } from '@/stores'
import type { Service, YtBroadcast, YtForm, YtOverview } from '@/types'
import { sermonThumb, thumbTag } from '@/services/studio/thumbs'

export const B_STATUS = { created: 'Zaplanowana', ready: 'Zaplanowana', testStarting: 'Test…', testing: 'Test', liveStarting: 'Startuje…', live: 'NA ŻYWO' }
export const PRIVACY = { public: 'publiczna', unlisted: 'niepubliczna', private: 'prywatna' }
export const HEALTH = { good: 'dobry', ok: 'w porządku', bad: 'słaby', noData: 'brak danych' }

// Ustawienia nowych transmisji (settings.ytForm): z czego składa się tytuł i opis, reszta jak w YouTube Studio. Zostają na następny raz.
export const YT_FORM: YtForm = { parts: { title: true, passage: true, speaker: true, date: false }, desc: '', info: true, songs: true, kids: false, dvr: true, embed: true, latency: 'normal', category: '', tags: '', playlist: '' }
export const ytForm = (): YtForm => ({ ...YT_FORM, ...(settings.ytForm || {}), parts: { ...YT_FORM.parts, ...(settings.ytForm?.parts || {}) } })
export function setYtForm(patch: Partial<YtForm>) { settings.ytForm = { ...(settings.ytForm || {}), ...patch } }
export const tagList = (t: string) => [...new Set(t.split(/[,\n]/).map(x => x.trim()).filter(Boolean))]
const shortDate = (d: string) => new Date(d + 'T12:00').toLocaleDateString('pl')

// Tytuł z nabożeństwa, z wybranych części: „Tytuł | Fragment | Mówca | Data”.
export function ytTitle(svc: Service) {
  const p = ytForm().parts
  return [p.title && svc.sermonTitle, p.passage && svc.passage, p.speaker && svc.speaker, p.date && shortDate(svc.date)].map(x => (x || '').trim()).filter(Boolean).join(' | ').slice(0, 100) || 'Nabożeństwo ' + shortDate(svc.date)
}
// Opis: dane nabożeństwa (gdy włączone) i stały opis.
export function ytDescription(svc: Service | null) {
  const f = ytForm(), out: string[] = []
  if (svc && f.info) {
    const lines = [`Nabożeństwo Kościoła Na Skale, ${prettyDate(svc.date)}, ${serviceTime(svc)}, ${servicePlace(svc)}.`]
    if (svc.sermonTitle || svc.passage) lines.push('Kazanie: ' + [svc.sermonTitle, svc.passage && `(${svc.passage})`].filter(Boolean).join(' ') + (svc.speaker ? ', ' + svc.speaker : ''))
    if (svc.band) lines.push('Zespół: ' + svc.band)
    out.push(lines.join('\n'))
  }
  if (svc?.songs?.length && f.songs) out.push(['Pieśni:', ...svc.songs.map((e, i) => `${i + 1}. ${e.title}`)].join('\n'))
  if (f.desc.trim()) out.push(f.desc.trim())
  return out.join('\n\n').slice(0, 5000)
}
// Z opisu poprzedniej transmisji zostaje to, co stałe: bez rozdziałów, pieśni i danych tamtego nabożeństwa.
export function steadyText(text: string) {
  return String(text || '').replace(/\r/g, '').split(/\n{2,}/).filter(p => {
    const first = p.trim().split('\n')[0]
    return !/^Rozdziały:|^Pieśni:|^Nabożeństwo Kościoła Na Skale|^Kazanie: |^Zespół: /.test(first) && !/^\d{1,2}:\d{2}(:\d{2})? /.test(first)
  }).join('\n\n').trim()
}
const ytStart = (svc: Service) => new Date(`${svc.date}T${serviceTime(svc)}`).toISOString()
export const when = (b: YtBroadcast) => (b.start ? new Date(b.start).toLocaleString('pl', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')

export function useYouTube(service: Ref<Service | null>) {
  const yt = ref<YtOverview>({ loggedIn: false })
  const ytBusy = ref(false), ytError = ref(''), showKey = ref(false), copied = ref('')
  let ytTimer = 0
  async function loadYt() {
    const res = await api.ytOverview?.()
    if (!res) return
    if (res.error) {
      // zalogowane, ale YouTube zgłosił błąd (np. chwilowy po swojej stronie) — kanał zostaje, a komunikat mówi, co się nie udało
      ytError.value = res.error
      const st = res.needLogin ? { loggedIn: false } : await api.ytStatus()
      yt.value = { ...yt.value, ...st }
      clearInterval(ytTimer)
      if (st.loggedIn) ytTimer = window.setInterval(loadYt, 30000)
      return
    }
    ytError.value = ''
    yt.value = res
    clearInterval(ytTimer)
    if (res.loggedIn) ytTimer = window.setInterval(loadYt, 15000) // stan sygnału i transmisji
  }
  async function ytDo(job: () => Promise<any>) {
    ytBusy.value = true; ytError.value = ''
    try {
      const res = await job()
      await loadYt()
      if (res?.error) ytError.value = res.error // po odświeżeniu, żeby komunikat nie zniknął
      return res
    } finally { ytBusy.value = false }
  }
  const ytLogin = () => ytDo(() => api.ytLogin())
  const ytLogout = async () => { if ((await ask('Odłączyć aplikację od kanału YouTube?'))) ytDo(() => api.ytLogout()) }
  async function copy(name: string, text: string) { await navigator.clipboard.writeText(text); copied.value = name; setTimeout(() => { if (copied.value === name) copied.value = '' }, 1500) }

  // Transmisja na wybrane nabożeństwo: ta, która startuje tego dnia. YouTube planuje tylko przyszłe transmisje.
  const serviceStarted = computed(() => !!service.value && new Date(`${service.value.date}T${serviceTime(service.value)}`).getTime() < Date.now() + 60000)
  const forService = computed(() => (service.value && yt.value.broadcasts || []).find(b => b.start?.slice(0, 10) === service.value.date) || null)
  const privacy = ref(settings.ytPrivacy || 'public')
  watch(privacy, v => { settings.ytPrivacy = v })
  async function createForService() {
    const svc = service.value
    if (!svc) return
    return createNew(ytStart(svc))
  }
  // Nowa transmisja (na teraz albo zaplanowana): tytuł i opis z okna, reszta ustawień z ytForm.
  const extrasOf = (f: YtForm) => ({ kids: f.kids, dvr: f.dvr, embed: f.embed, latency: f.latency, category: f.category, tags: tagList(f.tags).length ? tagList(f.tags) : null, playlist: f.playlist })
  const ytWarn = ref('') // transmisja jest, ale YouTube nie przyjął części ustawień
  async function createNew(start: string) {
    const svc = service.value, own = ownTitle.value
    ytWarn.value = ''
    const res = await ytDo(() => api.ytCreate({ title: newTitle.value, description: ytDescription(svc), start, privacy: privacy.value, ...extrasOf(ytForm()) }))
    if (!res?.id) return res
    ytWarn.value = res.warn || ''
    if (own) keepTitle(res.id)
    ownTitle.value = ''
    if (svc && settings.ytAutoThumb !== false) setThumb(res, svc)
    chosenId.value = res.id
    return res
  }
  const keepTitle = (id: string) => { settings.ytOwnTitle = [...(settings.ytOwnTitle || []).filter(x => x !== id), id].slice(-30) }
  // edycja zaplanowanej: treść z okna, własny tytuł przestaje być porównywany z planem
  async function saveBroadcast(id: string, d: Record<string, any>) {
    ytWarn.value = ''
    const res = await ytDo(() => api.ytUpdate({ id, ...d }))
    if (res && !res.error) { ytWarn.value = res.warn || ''; keepTitle(id) }
    return res
  }
  async function removeBroadcast(b: YtBroadcast) {
    if (!(await ask('Usunąć zaplanowaną transmisję „' + b.title + '” z YouTube? Jej link przestanie działać. Tego nie da się cofnąć.', { ok: 'Usuń', danger: true }))) return false
    const res = await ytDo(() => api.ytDelete(b.id))
    return !!res && !res.error
  }
  // Miniatura z planu (karta kazania: kaznodzieja, tytuł, fragment, data). Zapamiętujemy, której transmisji ją ustawiliśmy
  // i z jakiego planu — zmiana tytułu/kaznodziei w planie = miniatura do odświeżenia.
  const thumbBusy = ref(false), thumbError = ref('')
  const thumbKey = (svc: Service) => [svc.id, svc.sermonTitle, svc.passage, svc.speaker, svc.date].join('|') + thumbTag(svc)
  const thumbOf = (id: string) => settings.ytThumbs?.[id] || ''
  async function setThumb(b: { id: string } | null, svc = service.value) {
    if (!b?.id || !svc || thumbBusy.value) return
    thumbBusy.value = true; thumbError.value = ''
    try {
      const res = await api.ytThumb({ id: b.id, jpeg: await sermonThumb(svc) })
      if (res?.error) { thumbError.value = res.error; return }
      const keep = Object.entries(settings.ytThumbs || {}).slice(-20) // ostatnie transmisje wystarczą
      settings.ytThumbs = { ...Object.fromEntries(keep), [b.id]: thumbKey(svc) }
    } catch (e) { thumbError.value = 'Miniatura: ' + (e?.message || e) } finally { thumbBusy.value = false }
  }
  // ręcznie: najpierw potwierdzenie (miniatura na YouTube zmienia się od razu i nie da się jej cofnąć z aplikacji)
  async function askThumb(b: YtBroadcast | null, svc = service.value) {
    if (b?.id && svc && await ask('Transmisja: „' + b.title + '”\n\nObecna miniatura na YouTube zostanie zastąpiona.', { title: 'Ustawić miniaturę?', ok: 'Ustaw na YouTube' })) await setThumb(b, svc)
  }
  async function refreshFromService(b: YtBroadcast) {
    const svc = service.value
    if (svc) await ytDo(() => api.ytUpdate({ id: b.id, title: ytTitle(svc), description: ytDescription(svc), start: ytStart(svc), privacy: b.privacy }))
  }
  async function endBroadcast(b: YtBroadcast) { if ((await ask('Zakończyć transmisję „' + b.title + '”? Widzowie zobaczą jej koniec.'))) await ytDo(() => api.ytEnd(b.id)) }

  // Którą transmisję wystartować: zaplanowaną (też z YouTube Studio) albo nową z wybranego nabożeństwa.
  const upcoming = computed(() => (yt.value.broadcasts || []).filter(b => ['created', 'ready', 'testStarting', 'testing', 'liveStarting', 'live'].includes(b.status)))
  const chosenId = ref('')
  watch(upcoming, list => {
    if (chosenId.value === 'new' ? false : list.some(b => b.id === chosenId.value)) return
    chosenId.value = (forService.value || list[0])?.id || 'new'
  }, { immediate: true })
  const chosen = computed(() => upcoming.value.find(b => b.id === chosenId.value) || null)
  // własny tytuł wpisany w oknie — tylko dla tej jednej transmisji
  const ownTitle = ref('')
  watch(() => service.value?.id, () => { ownTitle.value = '' })
  const autoTitle = computed(() => (service.value ? ytTitle(service.value) : 'Transmisja na żywo, Kościół Na Skale ' + new Date().toLocaleDateString('pl')))
  const newTitle = computed(() => (ownTitle.value.trim() || autoTitle.value).slice(0, 100))
  const nextTitle = computed(() => chosen.value?.title || newTitle.value)

  const signal = computed(() => {
    const s = yt.value.stream
    if (!s) return { text: '', cls: '' }
    if (s.status !== 'active') return { text: 'brak sygnału', cls: 'idle' }
    return { text: 'sygnał ' + (HEALTH[s.health] || s.health), cls: s.health === 'bad' ? 'bad' : 'ok' }
  })

  onMounted(loadYt)
  onBeforeUnmount(() => clearInterval(ytTimer))

  return {
    yt, ytBusy, ytError, showKey, copied, loadYt, ytDo, ytLogin, ytLogout, copy,
    serviceStarted, forService, privacy, createForService, refreshFromService, endBroadcast, thumbBusy, thumbError, thumbKey, thumbOf, setThumb, askThumb,
    ytWarn, createNew, saveBroadcast, removeBroadcast, ownTitle, autoTitle,
    upcoming, chosenId, chosen, newTitle, nextTitle, signal,
  }
}
export type YouTube = ReturnType<typeof useYouTube>
