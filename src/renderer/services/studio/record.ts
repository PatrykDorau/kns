// Nagrywanie samej kamery z dźwiękiem z miksera — bez nakładek, plansz, muzyki i filmów — wprost na pendrive.
// Obraz to strumień kamery (ATEM po USB), nie płótno wizji: zero dodatkowego rysowania. Koduje MediaRecorder (H.264, sprzętowo,
// gdy karta pozwala), kawałki co sekundę idą do procesu głównego i od razu na pendrive (src/main/recorder.ts).
// Pendrive z FAT32 (najczęstszy) nie zmieści pliku większego niż 4 GB — co ~3,8 GB zaczyna się kolejna część.
// Kamera otwarta ponownie (kabel, inny program) — nowa część z nową ścieżką obrazu. Pendrive wyjęty albo pełny —
// nagrywanie przechodzi na dysk komputera (folder Wideo), żeby nic nie przepadło.
import { reactive, watch } from 'vue'
import { api, settings } from '@/stores'
import { studio } from './state'
import { cameraTrack } from './camera'
import { mixerTrack } from './audio'

export type RecDrive = { root: string, label: string, free: number, size: number, fs: string }
export const rec = reactive({
  on: false, busy: false, startedAt: 0, bytes: 0, part: 1, file: '', files: [] as string[],
  error: '', warn: '', drives: [] as RecDrive[], local: '', onPc: false,
})

const FAT_LIMIT = 3.8e9
const KBPS = 6000 // ~2,7 GB na godzinę
const TYPES = [['video/mp4;codecs=avc1.640028,mp4a.40.2', 'mp4'], ['video/mp4;codecs=avc1,mp4a.40.2', 'mp4'], ['video/x-matroska;codecs=avc1,opus', 'mkv'], ['video/webm;codecs=h264,opus', 'mkv']]
const pickType = () => TYPES.find(([t]) => { try { return MediaRecorder.isTypeSupported(t) } catch { return false } }) || ['', 'mkv']

// docelowy pendrive: wybrany (jeśli podłączony), inaczej pierwszy podłączony; brak — komputer
export const recTarget = () => rec.drives.find(d => d.root === settings.recDrive) || rec.drives[0] || null

let pollT = 0, watchers = 0
export async function refreshDrives() {
  try { const r = await api.recDrives?.(); if (r) { rec.drives = r.drives; rec.local = r.local } } catch { /* bez listy */ }
}
// lista pendrive'ów odświeżana, póki ktoś patrzy (sekcja na pulpicie) albo trwa nagrywanie
export function watchDrives() {
  if (!watchers++) { refreshDrives(); pollT = window.setInterval(refreshDrives, 3000) }
  return () => { if (!--watchers) { clearInterval(pollT); pollT = 0 } }
}

let mr: MediaRecorder | null = null, fileId = 0, track: MediaStreamTrack | null = null, partBytes = 0, dir = '', ext = 'mp4', mime = '', chain = Promise.resolve()
let guard = 0, stopDrives: (() => void) | null = null
const stamp = () => { const d = new Date(), p = (n: number) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + '-' + p(d.getMinutes()) }
let baseName = ''

async function openPart(): Promise<string> {
  const name = baseName + (rec.part > 1 ? ' — część ' + rec.part : '')
  const r = await api.recOpen?.(dir, name, ext)
  if (!r || r.error || !r.id) return r?.error || 'Nagrywanie działa tylko w aplikacji na komputer.'
  fileId = r.id; rec.file = r.file; rec.files.push(r.file); partBytes = 0
  return ''
}

// kawałki po kolei (kolejność w pliku ma znaczenie); błąd zapisu — przejście na komputer
function onData(e: BlobEvent, id: number) {
  if (!e.data?.size) return
  chain = chain.then(async () => {
    const buf = new Uint8Array(await e.data.arrayBuffer())
    const err = await api.recWrite!(id, buf)
    if (err && id === fileId && rec.on) { await fallBack(err); return }
    rec.bytes += buf.length; partBytes += buf.length
  })
}

async function startRecorder(): Promise<string> {
  const v = cameraTrack()
  if (!v) return 'Brak obrazu z kamery — wybierz kamerę (ATEM) i poczekaj na obraz.'
  let a: MediaStreamTrack | null = null
  try { a = await mixerTrack() } catch { /* bez dźwięku */ }
  track = v
  const err = await openPart()
  if (err) return err
  const id = fileId
  try {
    mr = new MediaRecorder(new MediaStream(a ? [v, a] : [v]), { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: KBPS * 1000, audioBitsPerSecond: 192000 })
  } catch (e) { await api.recClose?.(id); return 'Nie mogę uruchomić nagrywania: ' + (e?.message || e) }
  mr.ondataavailable = e => onData(e, id)
  mr.onerror = (e: any) => { rec.error = 'Nagrywanie przerwane: ' + (e?.error?.message || 'błąd kodera') }
  mr.start(1000)
  return ''
}
// zatrzymanie bieżącej części: ostatni kawałek zapisany, plik zamknięty
async function stopRecorder() {
  const m = mr, id = fileId
  mr = null
  if (m && m.state !== 'inactive') await new Promise<void>(res => { m.addEventListener('stop', () => res(), { once: true }); try { m.stop() } catch { res() } })
  await chain
  if (id) await api.recClose?.(id)
}
async function nextPart() {
  await stopRecorder()
  rec.part++
  const err = await startRecorder()
  if (err) { rec.error = err; await stopRec() }
}
async function fallBack(err: string) {
  if (!dir) { rec.error = err; await stopRec(); return }
  rec.warn = err + ' Nagrywanie trwa dalej na komputerze (' + rec.local + ').'
  dir = ''; rec.onPc = true
  await nextPart()
}

export async function startRec() {
  if (rec.on || rec.busy) return
  rec.busy = true; rec.error = ''; rec.warn = ''
  try {
    await refreshDrives()
    const t = recTarget()
    dir = t?.root || ''; rec.onPc = !t
    ;[mime, ext] = pickType()
    baseName = stamp() + ' kamera'
    rec.part = 1; rec.bytes = 0; rec.files = []
    const err = await startRecorder()
    if (err) { rec.error = err; return }
    rec.on = true; rec.startedAt = Date.now()
    stopDrives = watchDrives()
    // co 2 s: kamera zmieniona/otwarta ponownie, limit FAT32, mało miejsca
    guard = window.setInterval(() => {
      if (!rec.on || rec.busy) return
      const cur = cameraTrack()
      const t2 = rec.drives.find(d => d.root === dir)
      if (cur && cur !== track) { rec.busy = true; nextPart().finally(() => { rec.busy = false }); return }
      if (dir && t2 && /fat/i.test(t2.fs) && partBytes > FAT_LIMIT) { rec.busy = true; nextPart().finally(() => { rec.busy = false }); return }
      if (dir && t2 && t2.free < 300e6) { rec.busy = true; fallBack('Na pendrivie kończy się miejsce.').finally(() => { rec.busy = false }) }
    }, 2000)
  } finally { rec.busy = false }
}
export async function stopRec() {
  if (!rec.on && !mr) return
  clearInterval(guard); guard = 0
  rec.on = false
  await stopRecorder()
  stopDrives?.(); stopDrives = null
}
export const showRecFile = () => { if (rec.file) api.recShow?.(rec.file) }

// „Nagrywaj razem z transmisją”: start z transmisją, koniec razem z nią
watch(() => studio.live, (on, was) => {
  if (!settings.recAuto) return
  if (on && !was && !rec.on) startRec()
  else if (!on && was && rec.on) stopRec()
})
