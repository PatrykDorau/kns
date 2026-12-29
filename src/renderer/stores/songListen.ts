// Wykrywanie pieśni po śpiewie zespołu: nasłuch → słowa (whisper.cpp na tym komputerze, src/main/whisper.ts) → pieśń z bazy.
// Domyślnie tylko podpowiada („Pokaż”). „Włączaj sama” — pieśni z listy na nabożeństwo wchodzą na rzutnik bez klikania;
// zwrotek nie przełącza nigdy. „Próba” zapisuje kolejność pieśni (same tytuły, bez dźwięku) i pozwala ustawić ją na liście.
// Nasłuch jest zawsze wyłączony po uruchomieniu aplikacji.
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { buildIndex, type SongIndex } from '@/services/songDetect/match'
import { dbOf, openInput, type Tap } from '@/services/songDetect/input'
import { quickIndex, type QuickIndex } from '@/services/songDetect/quick'
import { SongTracker, applyRehearsal, mayShow, nextOnList, type Hint } from '@/services/songDetect/tracker'
import { RehearsalLog, SongFinder, usable, type Rehearsed } from '@/services/songDetect/rehearsal'
import { flash, goLive } from './display'
import { serviceList } from './lists'
import { find, label, liveItem, rawVerseKey, rawVerses, slidesOf } from './live'
import { api, frozen, hidden, liveId, output, previewIndex, selectedId, settings, songIndex, songs, tab, textPopup, uid } from './state'

const CHUNK_S = 4 // tyle ostatnich sekund rozpoznajemy naraz: krótko, bo wstęp grany bez śpiewu zagłusza pierwsze słowa
const LONG_S = 10 // na próbie liczy się dokładność, nie pośpiech: dłuższy fragment to pewniejsze słowa
const LONG_HOP_MS = 3000
const AGAIN_S = 3 // po przerwanym liczeniu (model się zapętlił) — inny kawałek, żeby nie zapętlił się na tym samym
const HOP_MS = 1000 // tak często, gdy ktoś mówi albo śpiewa pieśń z rzutnika; na wolniejszym komputerze rzadziej (liczenie zajmuje najwyżej połowę czasu)
const REST_MS = 60 // a w czasie wstępu — niemal bez przerwy, żeby złapać pierwsze słowo
const LATE_MS = 3000 // dłuższe liczenie — podpowiedzi będą wyraźnie spóźnione
const QUIET_DB = -50 // ciszej — nikt nie śpiewa, nie ma czego rozpoznawać

export const listen = reactive({
  on: false,
  state: 'off' as 'off' | 'starting' | 'on' | 'error',
  error: '',
  db: -100,
  slow: false, // komputer nie nadąża z rozpoznawaniem
  text: '', // ostatnio usłyszane słowa (tylko na ekranie)
  hint: null as Hint | null,
  rehearsing: false,
  rehearsalOpen: false, // duży ekran próby (zmniejszony — zapis trwa dalej w małym okienku, RehearsalMini.vue)
  hears: 'quiet' as 'quiet' | 'music' | 'song' | 'words', // co teraz słychać: cisza, sama gra, rozpoznana pieśń, inne słowa
  now: null as { id: string, verse: number | null } | null, // śpiewana teraz pieśń (tylko przy zapisie próby)
  pct: -1, // pobieranie modelu
  info: null as { program: boolean, models: Record<string, boolean>, running: boolean } | null,
})
export const listenModel = computed(() => (settings.listenModel === 'turbo' ? 'turbo' : 'small'))
export const listenReady = computed(() => !!listen.info?.program && !!listen.info.models[listenModel.value])
export const listenInput = computed(() => settings.listenInput || settings.studioAudio || '')
export const listenHint = computed(() => (listen.hint && !listen.rehearsing ? find(listen.hint.id) : null))
export const listenOther = computed(() => (listenHint.value && listen.hint?.other ? find(listen.hint.other) : null))
// Zapis próby gotowy do pokazania: tytuł, zwrotki po kolei i te, których nie usłyszano.
export const rehearsal = computed(() => (settings.rehearsal?.songs || []).flatMap(r => {
  const song = find(r.id)
  if (!song) return []
  const count = rawVerses(song).length, order = r.order.filter(i => i < count)
  const all = Array.from({ length: count }, (_, i) => ({ i, key: rawVerseKey(song, i), text: rawVerses(song)[i] }))
  // refren bez oznaczenia [R], ale wpisany w tekście kilka razy
  const text = (v: { text: string }) => v.text.toLowerCase().replace(/[^\p{L}]/gu, '')
  if (!all.some(v => /^r/i.test(v.key))) for (const v of all) if (all.some(x => x.i !== v.i && text(x) === text(v))) v.key = 'R'
  const single = all.filter((v, i) => all.findIndex(x => x.text === v.text) === i) // bez powtórzeń tego samego refrenu
  return [{ ...r, song, order: order.map(i => all[i]), all, missing: single.filter(v => !order.some(i => all[i].text === v.text)), usable: r.fixed ? order.length > 0 : usable(order, single.length) }]
}))
// pieśni z listy na nabożeństwo, których na próbie nie było
export const notRehearsed = computed(() => serviceList.value.filter(e => !settings.rehearsal?.songs.some(r => r.id === e.song.id)).map(e => e.song))

const tracker = new SongTracker()
let tap: Tap | null = null, timer = 0, retry = 0, busy = false, again = false, run = 0, late = 0
let index: SongIndex | null = null, dirty = true
let quick: QuickIndex = [], quickFor = ''
let manualAt = -Infinity, ours = false, lastSong: string | null = null

export async function refreshListen() { listen.info = (await api.whisperInfo?.()) || null }
export async function downloadListen() {
  listen.error = ''; listen.pct = 0
  const off = api.onWhisperProgress?.(p => { listen.pct = p })
  try {
    const r = await api.whisperDownload?.(listenModel.value)
    if (r?.error) listen.error = r.error
  } finally { off?.(); listen.pct = -1; await refreshListen() }
}

export async function startListen() {
  if (listen.on) return
  await refreshListen()
  if (!listenReady.value) { listen.error = 'Najpierw pobierz model rozpoznawania.'; return }
  if (!listenInput.value) { listen.error = 'Wybierz wejście dźwięku.'; return }
  listen.on = true
  await open()
}
async function open() {
  const mine = ++run
  clearTimeout(retry)
  listen.state = 'starting'; listen.error = ''
  const problem = (await api.whisperStart?.(listenModel.value)) ?? 'Rozpoznawanie działa tylko w aplikacji na komputer.'
  if (mine !== run) return
  if (problem) { fail(problem); return }
  try {
    const t = await openInput(listenInput.value, LONG_S + 1, db => { listen.db = db }, () => { if (mine === run) lost('Wejście dźwięku zniknęło — szukam go ponownie.') })
    if (mine !== run) { t.stop(); return }
    tap = t
  } catch (e) { if (mine === run) lost('Nie mogę otworzyć dźwięku: ' + (e?.message || e)); return }
  tracker.reset(); listen.hint = null; listen.slow = false; late = 0; listen.state = 'on'
  loop(mine)
}
function loop(mine: number, took = 0) {
  clearTimeout(timer)
  timer = window.setTimeout(async () => {
    const t = performance.now()
    await hear()
    if (mine === run) loop(mine, performance.now() - t)
  }, listen.rehearsing ? Math.max(LONG_HOP_MS - took, took) : took && tracker.eager(Date.now()) ? Math.max(REST_MS, took * 0.15) : Math.max(HOP_MS - took, took))
}
function shut() { run++; clearTimeout(timer); clearTimeout(retry); tap?.stop(); tap = null; tracker.reset(); listen.hint = null; listen.db = -100; listen.text = '' }
function fail(msg: string) { shut(); listen.on = false; listen.rehearsing = false; listen.state = 'error'; listen.error = msg; api.whisperStop?.() }
// kabel wypadł: nasłuch zostaje włączony i sam wraca, gdy to samo wejście znowu się pojawi (nigdy inne)
function lost(msg: string) { shut(); listen.state = 'error'; listen.error = msg; retry = window.setTimeout(() => { if (listen.on) open() }, 3000) }
export function stopListen() {
  shut()
  listen.on = false; listen.rehearsing = false; listen.state = 'off'; listen.error = ''
  api.whisperStop?.()
}
// zmiana wejścia albo modelu w trakcie nasłuchu
export function reopenListen() { if (listen.on) { shut(); open() } }

const listed = () => serviceList.value.map(e => e.song.id)
async function hear() {
  if (busy) return // poprzedni fragment jeszcze się liczy — ten pomijamy
  const rehearsing = listen.rehearsing
  const pcm = tap?.last(rehearsing ? (again ? LONG_S - 3 : LONG_S) : again ? AGAIN_S : CHUNK_S)
  if (!pcm) return
  const mine = run
  busy = true
  try {
    let text = ''
    if (dbOf(pcm) > QUIET_DB) {
      const r = await api.whisperHear(new Uint8Array(pcm.buffer))
      if (mine !== run || rehearsing !== listen.rehearsing) return
      if (r.error) { lost(r.error); return }
      text = r.text || ''
      again = !!r.cut && !again
      late = (r.ms || 0) > LATE_MS ? late + 1 : 0 // pojedynczy długi fragment się zdarza (sama gra) — ostrzegamy po trzech z rzędu
      listen.slow = late >= 3
    }
    listen.text = text.trim()
    heard(text)
    if (dbOf(pcm) <= QUIET_DB) listen.hears = 'quiet'
  } finally { busy = false }
}
// Usłyszany fragment → podpowiedź, zapis próby albo samodzielne włączenie. (Testy podają tekst wprost.)
export function heard(text: string, at = Date.now()) {
  if (dirty || !index) { index = buildIndex(songs.value); dirty = false; quickFor = '' }
  const service = listed()
  if (listen.rehearsing) {
    if (!finder) finder = new SongFinder(quickIndex(songs.value))
    if (log.push(text, at, finder.push(text, at, service))) mirror()
    const verse = log.verse(at)
    listen.now = verse !== null ? { id: log.current!, verse } : null
    listen.hears = verse !== null ? 'song' : text.trim().length < 25 ? 'music' : 'words'
    return
  }
  const live = liveItem.value?.type === 'song' ? liveId.value : null
  const near = [...new Set([...service, ...(live ? [live] : [])])]
  if (quickFor !== near.join()) { quickFor = near.join(); quick = quickIndex(songs.value.filter(s => near.includes(s.id))) }
  const m = tracker.push(text, at, index, { service, liveId: live, next: nextOnList(service, lastSong), quick })
  listen.hint = m ? { ...m } : null
  if (!m) return
  if (mayShow({ on: !!settings.listenAuto, listed: service.includes(m.id) && !m.other && !m.soft, output: output.value.open, hidden: hidden.value, frozen: frozen.value, editing: !!textPopup.value, liveType: liveItem.value?.type || null, sinceManual: at - manualAt })) show(true)
}
async function show(auto: boolean, id = listen.hint?.id) {
  const h = listen.hint, song = h && find(id)
  if (!song) return
  ours = auto
  try {
    tab.value = 'songs'
    selectedId.value = song.id
    await nextTick() // zmiana zaznaczenia zeruje slajd podglądu
    previewIndex.value = Math.max(0, slidesOf(song).findIndex(s => s.raw === h.verse))
    await goLive()
    if (liveId.value === song.id) { listen.hint = null; tracker.reset(); if (auto) flash(`Włączono po śpiewie: „${label(song)}”.`) }
    await nextTick()
  } finally { ours = false }
}
export const showHint = () => show(false)
export const showOther = () => show(false, listen.hint?.other)
export function dismissHint() { tracker.dismiss(Date.now()); listen.hint = null }

/* ---------- próba: kolejność pieśni i zwrotek ---------- */
let log = new RehearsalLog(() => []), finder: SongFinder | null = null
const verseTexts = (id: string) => { const s = find(id); return s ? rawVerses(s) : [] }
const copy = (list: Rehearsed[]) => list.map(r => ({ ...r, order: [...r.order] }))
const mirror = () => { settings.rehearsal = { at: settings.rehearsal?.at || Date.now(), songs: copy(log.songs) } }
// fresh — od pustej listy; inaczej dopisuje do tego, co już zapisano
export async function startRehearsal(fresh = false) {
  if (!listen.on) await startListen()
  if (!listen.on) return
  if (fresh || !settings.rehearsal) settings.rehearsal = { at: Date.now(), songs: [] }
  log = new RehearsalLog(verseTexts, copy(settings.rehearsal.songs))
  finder = null
  tracker.reset(); listen.hint = null; listen.now = null; listen.hears = 'quiet'
  listen.rehearsing = true
}
// Po próbie nasłuch się wyłącza — na nabożeństwie pieśni zmienia osoba przy rzutniku.
export function stopRehearsal() { stopListen(); listen.now = null }
// Ręczne poprawki działają także w trakcie zapisu.
function edit(change: (list: Rehearsed[]) => void) {
  if (!listen.rehearsing) log = new RehearsalLog(verseTexts, copy(settings.rehearsal?.songs || []))
  change(log.songs)
  mirror()
}
const at = (list: Rehearsed[], id: string) => list.findIndex(r => r.id === id)
export function dropRehearsed(id: string) { edit(l => { l.splice(at(l, id), 1); if (log.current === id) log.settle() }) }
export function moveRehearsed(id: string, by: number) { edit(l => { const i = at(l, id), to = i + by; if (l[to]) [l[i], l[to]] = [l[to], l[i]] }) }
// wstawia pieśń (także spoza zapisu) przed inną; before = null — na koniec
export function placeRehearsed(id: string, before: string | null) {
  if (id === before) return
  edit(l => {
    const i = at(l, id), r = i < 0 ? { id, order: [], times: 0 } : l.splice(i, 1)[0], to = before ? at(l, before) : -1
    l.splice(to < 0 ? l.length : to, 0, r)
  })
}
export function addRehearsed(id: string) { edit(l => { if (at(l, id) < 0) l.push({ id, order: [], times: 0 }) }) }
export function setRehearsedOrder(id: string, order: number[]) { edit(l => { const r = l[at(l, id)]; r.order = order; r.fixed = true }) }
export function clearRehearsal() { log = new RehearsalLog(verseTexts); settings.rehearsal = undefined }
export function useRehearsal() {
  const list = rehearsal.value
  if (!list.length) return
  settings.service = applyRehearsal(settings.service, list.map(r => r.id), songId => ({ key: uid(), songId })).map(e => {
    const r = list.find(x => x.id === e.songId)
    return r?.usable ? { ...e, order: r.order.map(v => v.i), orderOff: undefined } : e
  })
  lastSong = null
  listen.rehearsalOpen = false; tab.value = 'songs'
  flash('Lista na nabożeństwo ma teraz kolejność z próby.')
}

watch(songs, () => { dirty = true; finder = null }, { deep: true })
watch([liveId, songIndex, hidden, frozen], ([id], [was]) => {
  if (liveItem.value?.type === 'song') lastSong = id
  if (ours) return
  manualAt = Date.now()
  if (id !== was) { if (was) tracker.dismiss(manualAt, was); tracker.reset(); listen.hint = null }
})
