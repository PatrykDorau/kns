// Wykrywanie pieśni po śpiewie zespołu: nasłuch → słowa (whisper.cpp na tym komputerze, src/main/whisper.ts) → pieśń z bazy.
// Domyślnie tylko podpowiada („Pokaż”). „Włączaj sama” — pieśni z listy na nabożeństwo wchodzą na rzutnik bez klikania;
// zwrotek nie przełącza nigdy. „Próba” zapisuje kolejność pieśni (same tytuły, bez dźwięku) i pozwala ustawić ją na liście.
// Nasłuch jest zawsze wyłączony po uruchomieniu aplikacji.
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { buildIndex, type SongIndex } from '@/services/songDetect/match'
import { dbOf, openInput, type Tap } from '@/services/songDetect/input'
import { quickIndex, type QuickIndex } from '@/services/songDetect/quick'
import { SongTracker, applyRehearsal, mayShow, nextOnList, type Hint } from '@/services/songDetect/tracker'
import { flash, goLive } from './display'
import { serviceList } from './lists'
import { find, label, liveItem, slidesOf } from './live'
import { api, frozen, hidden, liveId, output, previewIndex, selectedId, settings, songIndex, songs, tab, textPopup, uid } from './state'

const CHUNK_S = 4 // tyle ostatnich sekund rozpoznajemy naraz: krótko, bo wstęp grany bez śpiewu zagłusza pierwsze słowa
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
  pct: -1, // pobieranie modelu
  info: null as { program: boolean, models: Record<string, boolean>, running: boolean } | null,
})
export const listenModel = computed(() => (settings.listenModel === 'turbo' ? 'turbo' : 'small'))
export const listenReady = computed(() => !!listen.info?.program && !!listen.info.models[listenModel.value])
export const listenInput = computed(() => settings.listenInput || settings.studioAudio || '')
export const listenHint = computed(() => (listen.hint && !listen.rehearsing ? find(listen.hint.id) : null))
export const listenOther = computed(() => (listenHint.value && listen.hint?.other ? find(listen.hint.other) : null))
export const rehearsal = computed(() => (settings.rehearsal?.songs || []).map(id => find(id)).filter(Boolean))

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
    const t = await openInput(listenInput.value, CHUNK_S + 1, db => { listen.db = db }, () => { if (mine === run) lost('Wejście dźwięku zniknęło — szukam go ponownie.') })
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
  }, took && tracker.eager(Date.now()) ? Math.max(REST_MS, took * 0.15) : Math.max(HOP_MS - took, took))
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
  const pcm = tap?.last(again ? AGAIN_S : CHUNK_S)
  if (!pcm) return
  const mine = run
  busy = true
  try {
    let text = ''
    if (dbOf(pcm) > QUIET_DB) {
      const r = await api.whisperHear(new Uint8Array(pcm.buffer))
      if (mine !== run) return
      if (r.error) { lost(r.error); return }
      text = r.text || ''
      again = !!r.cut && !again
      late = (r.ms || 0) > LATE_MS ? late + 1 : 0 // pojedynczy długi fragment się zdarza (sama gra) — ostrzegamy po trzech z rzędu
      listen.slow = late >= 3
    }
    listen.text = text.trim()
    heard(text)
  } finally { busy = false }
}
// Usłyszany fragment → podpowiedź, zapis próby albo samodzielne włączenie. (Testy podają tekst wprost.)
export function heard(text: string, at = Date.now()) {
  if (dirty || !index) { index = buildIndex(songs.value); dirty = false; quickFor = '' }
  const service = listed()
  const live = listen.rehearsing ? null : liveItem.value?.type === 'song' ? liveId.value : null
  const near = [...new Set([...service, ...(live ? [live] : [])])]
  if (quickFor !== near.join()) { quickFor = near.join(); quick = quickIndex(songs.value.filter(s => near.includes(s.id))) }
  const m = tracker.push(text, at, index, { service, liveId: live, next: listen.rehearsing ? null : nextOnList(service, lastSong), quick })
  listen.hint = m ? { ...m } : null
  if (!m || (listen.rehearsing && m.soft)) return
  if (listen.rehearsing) {
    const r = settings.rehearsal
    if (r && !r.songs.includes(m.id)) r.songs.push(m.id)
    return
  }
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

/* ---------- kolejność z próby ---------- */
export async function startRehearsal() {
  if (!listen.on) await startListen()
  if (!listen.on) return
  settings.rehearsal = { at: Date.now(), songs: [] }
  tracker.reset(); listen.hint = null
  listen.rehearsing = true
}
export function stopRehearsal() { listen.rehearsing = false; tracker.reset(); listen.hint = null }
export function dropRehearsed(id: string) { if (settings.rehearsal) settings.rehearsal.songs = settings.rehearsal.songs.filter(x => x !== id) }
export function useRehearsal() {
  const ids = (settings.rehearsal?.songs || []).filter(id => find(id))
  if (!ids.length) return
  settings.service = applyRehearsal(settings.service, ids, songId => ({ key: uid(), songId }))
  lastSong = null
  flash('Lista na nabożeństwo ma teraz kolejność z próby.')
}

watch(songs, () => { dirty = true }, { deep: true })
watch([liveId, songIndex, hidden, frozen], ([id], [was]) => {
  if (liveItem.value?.type === 'song') lastSong = id
  if (ours) return
  manualAt = Date.now()
  if (id !== was) { if (was) tracker.dismiss(manualAt, was); tracker.reset(); listen.hint = null }
})
