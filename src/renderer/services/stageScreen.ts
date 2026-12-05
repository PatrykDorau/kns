// Ekran sceny (dla kaznodziei i zespołu): strona kns-nabo.netlify.app/scena?k=… na telewizorze przy scenie, tablecie albo
// drugim monitorze. Kanał na żywo „scena-<klucz>” (jak pilot kaznodziei — przez internet, bez zapisu w bazie):
//   ekran → rzutnik: { t: 'hello' } (przy połączeniu i co 20 s);
//   rzutnik → ekran: { t: 'state', now, c, up, hidden, frozen, msg, timer } — co jest na rzutniku (tekst zwrotki albo
//   podgląd slajdu), co dalej, kolejne pieśni z planu, wiadomość od technika i czas kazania.
// Klucz jest stały (adres można zapisać w telewizorze); „Nowy adres” go zmienia — stary ekran przestaje działać.
import { computed, reactive, watch } from 'vue'
import { COUNTDOWN, api, clamp, frozen, hidden, label, liveChannel, liveId, liveItem, liveView, serviceList, settings, songIndex, uid, verseKey, verses, video, view } from '@/stores'
import { thumb } from '@/services/preacherPilot'

export const STAGE_PAGE = 'https://kns-nabo.netlify.app/scena?k='
export const stage = reactive({
  seen: 0, // ostatni znak życia od któregoś ekranu
  win: false, // okno ekranu sceny na monitorze tego komputera
  msg: null as null | { id: string, text: string, at: number },
  timer: null as null | { end: number, len: number, label: string, paused?: number },
})
export const stageUrl = computed(() => (settings.stageKey ? STAGE_PAGE + settings.stageKey : ''))
export const stageLinked = computed(() => !!stage.seen && Date.now() - stage.seen < 60000)

const newKey = () => (uid() + uid() + uid()).replace(/[^\w]/g, '').slice(0, 20)
export function enableStage(on = true) {
  if (on && !settings.stageKey) settings.stageKey = newKey()
  settings.stageOn = on
  if (!on && stage.win) api.stageClose()
}
export function renewStageKey() { settings.stageKey = newKey(); stage.seen = 0; if (stage.win) openStageWindow(settings.stageDisplay ?? null) }
// okno na monitorze tego komputera (np. telewizor przy scenie podłączony do tego komputera)
export async function openStageWindow(displayId: number | null) {
  enableStage(true)
  settings.stageDisplay = displayId
  const r = await api.stageOpen(stageUrl.value, displayId)
  return r?.error || ''
}
export const closeStageWindow = () => api.stageClose()

/* ---------- wiadomości i czas kazania (od technika) ---------- */
export function stageMessage(text: string) {
  text = String(text || '').trim().slice(0, 120)
  stage.msg = text ? { id: uid(), text, at: Date.now() } : null
}
export function stageTimer(min: number, lbl = 'Kazanie') {
  stage.timer = min > 0 ? { end: Date.now() + min * 60000, len: min, label: lbl } : null
}
export function stageTimerAdd(min: number) {
  const t = stage.timer
  if (!t) return
  stage.timer = t.paused != null ? { ...t, paused: Math.max(0, t.paused + min * 60000) } : { ...t, end: t.end + min * 60000 }
}
export function stageTimerPause() {
  const t = stage.timer
  if (!t) return
  stage.timer = t.paused != null ? { ...t, end: Date.now() + t.paused, paused: undefined } : { ...t, paused: t.end - Date.now() }
}

/* ---------- co jest na rzutniku ---------- */
async function content() {
  const it = liveItem.value
  if (!it || !liveId.value) return { kind: 'none' }
  const title = label(it)
  if (it.type === 'song') {
    const all = verses(it), i = clamp(songIndex.value, 0, Math.max(0, all.length - 1))
    const list = serviceList.value, at = list.findIndex(e => e.song.id === it.id)
    const after = at >= 0 ? list[at + 1]?.song : null
    return { kind: 'song', title, text: all[i] || '', key: verseKey(it, i), n: i + 1, total: all.length, next: all[i + 1] || '', nextTitle: i + 1 >= all.length && after ? label(after) : '' }
  }
  if (it.type === 'text') {
    const t = String(liveView.value?.text || '')
    return { kind: 'text', title, text: t.includes(COUNTDOWN) ? 'Odliczanie do nabożeństwa' : t }
  }
  if (it.type === 'scene') {
    const slides = view(it).slides
    if (!slides.length) return { kind: 'loop', title }
    const i = (video.value.step || 0) % slides.length
    const cur = slides[i], nxt = it.auto === false ? slides[i + 1] : slides[(i + 1) % slides.length]
    const pic = (s, w) => (s?.type === 'image' ? thumb(s.path, w, 0.55) : Promise.resolve(''))
    const [img, nextImg] = await Promise.all([pic(cur, 800), slides.length > 1 ? pic(nxt, 400) : ''])
    const txt = s => (s?.type === 'text' ? String(s.text || '') : s ? label(s) : '')
    return { kind: it.auto === false ? 'deck' : 'loop', title, n: i + 1, total: slides.length, img, nextImg, text: img ? '' : txt(cur), next: nextImg || !nxt ? '' : txt(nxt) }
  }
  if (it.type === 'image') return { kind: 'image', title, img: await thumb(it.path, 800, 0.55) }
  if (it.type === 'video') {
    const v = video.value, left = Math.max(0, (v.duration || 0) - (v.time || 0)) * 1000
    return { kind: 'video', title, ...(v.duration ? (v.paused ? { end: 1, paused: left } : { end: Date.now() + left }) : {}) }
  }
  return { kind: 'web', title }
}
function upNext() {
  const list = serviceList.value
  if (!list.length) return []
  const it = liveItem.value
  const at = it?.type === 'song' ? list.findIndex(e => e.song.id === it.id) : -1
  return list.slice(at + 1, at + 4).map(e => label(e.song))
}

let ch = null, chKey = '', seq = 0, timer: ReturnType<typeof setTimeout> | 0 = 0
async function send() {
  if (!ch) return
  const my = ++seq
  const c = await content()
  if (my !== seq || !ch) return // w międzyczasie zmiana — wyśle nowsza
  ch.send({ t: 'state', now: Date.now(), c, up: upNext(), hidden: hidden.value, frozen: frozen.value, msg: stage.msg, timer: stage.timer })
}
const soon = () => { clearTimeout(timer); timer = setTimeout(send, 60) }
function onMsg(m) {
  if (m?.t !== 'hello') return
  stage.seen = Date.now()
  soon()
}

let started = false
export function startStageScreen() {
  if (started) return
  started = true
  api.onStageState?.(s => { stage.win = !!s?.open })
  watch(() => (settings.stageOn ? settings.stageKey || '' : ''), key => {
    if (key === chKey) return
    ch?.close(); ch = null; chKey = key
    if (key) { ch = liveChannel('scena', key, onMsg); soon() }
  }, { immediate: true })
  // zmiana na rzutniku, w planie albo od technika → ekrany
  watch([liveId, songIndex, () => video.value.step, hidden, frozen, () => liveView.value?.text, () => serviceList.value.map(e => e.song.id).join(), () => stage.msg, () => stage.timer], soon)
  // film: przewinięcie albo pauza zmienia czas do końca
  let lastEnd = 0
  watch(() => [video.value.paused, video.value.duration, Math.round(video.value.time)], () => {
    if (liveItem.value?.type !== 'video') return
    const end = Date.now() + Math.max(0, (video.value.duration || 0) - (video.value.time || 0)) * 1000
    if (video.value.paused || Math.abs(end - lastEnd) > 2000) { lastEnd = end; soon() }
  })
  // baza mogła nie być gotowa przy starcie
  setInterval(() => { if (!ch && chKey) { ch = liveChannel('scena', chKey, onMsg); soon() } }, 10000)
}
