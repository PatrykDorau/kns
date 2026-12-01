// Rzutnik → Stream na innym komputerze bez przesyłania obrazu: Stream pokazuje w scenie „Rzutnik” (i w okienku „Rzutnik”)
// ten sam materiał z własnej kopii, sterowany przez rzutnik.
//   • Pliki: rzutnik w tle wysyła zdjęcia i filmy ze swojej biblioteki (także slajdy prezentacji) do folderu
//     „rzutnik-pliki” na Dysku Google; Stream pobiera je z wyprzedzeniem do pamięci podręcznej.
//   • Co widać: kanał na żywo bazy „rzutnik-<klucz napisów>” — { t: 'show', kind, file, playing, time, at, text, style }
//     i lista plików { t: 'files', list } (Stream pobiera brakujące). Działa w każdej sieci — wystarczy internet.
//   • Film: Stream gra swoją kopię bez dźwięku (dźwięk filmu przychodzi z konsoli), zgrany z rzutnikiem co do sekundy.
// Rzutnik nadaje po włączeniu „Materiały dla Streamu” (Ustawienia aplikacji → Dla streamu); Stream odbiera,
// gdy rzutnik jest na innym laptopie (Ustawienia nadawania → Rzutnik jest: Inny laptop).
//   • W trakcie transmisji nowe pliki czekają na decyzję (zakładka „Z rzutnika”), a pobieranie jest przycięte — internet
//     ma zostać dla streamu. Przed transmisją i po niej pobierają się same.
import { computed, reactive, ref, watch } from 'vue'
import { api, googleExpired, hidden, items, label, liveChannel, liveSlide, liveView, loadServiceFiles, nearestService, role, settings, video } from '@/stores'
import { studio } from '@/services/studio'
import { lyricsKey } from '@/services/lyricsFeed'
import { clientDirect, serveDirect, type DirectPeer } from '@/services/mirrorDirect'
import { qaToken } from '@/services/studio/qa'

const mediaUrl = p => 'media://local/' + encodeURIComponent(p)
const local = p => typeof p === 'string' && p && !/^https?:\/\//.test(p)

/* ---------- rzutnik: nadawanie ---------- */
const names = new Map<string, string>() // ścieżka → nazwa pliku na Dysku (odcisk)
const about = new Map<string, { label: string, size: number, kind: string, group?: string, no?: number }>() // nazwa na Dysku → co to za plik (group — prezentacja, no — nr slajdu)
async function nameOf(paths: string[]) {
  const miss = paths.filter(p => local(p) && !names.has(p))
  if (!miss.length) return
  const r = (await api.mirrorNames(miss).catch(() => ({}))) || {}
  for (const [p, n] of Object.entries<{ name: string, size: number }>(r)) {
    const it = items.value.find(i => i.path === p)
    names.set(p, n.name)
    // slajd prezentacji: na Streamie cała prezentacja to jeden wiersz
    const deck = it?.hidden ? items.value.find(d => d.type === 'scene' && !d.lib && d.entries?.some(e => e.ref === it.id)) : null
    about.set(n.name, { label: (it ? label(it) : p.split(/[\\/]/).pop()).slice(0, 60), size: n.size, kind: it?.type || '', ...(deck ? { group: label(deck).slice(0, 60), no: deck.entries.findIndex(e => e.ref === it.id) + 1 } : {}) })
  }
}
// „Do Streamu” (przycisk na liście materiałów): w tle idzie tylko to, co wysłano na żądanie; to, co jest na rzutniku — zawsze.
const onStream = () => {
  const on = new Set<string>()
  for (const i of items.value) {
    if (i.lib || !i.toStream) continue
    if (i.type === 'scene') for (const e of i.entries || []) on.add(e.ref)
    else on.add(i.id)
  }
  return on
}
const libFiles = () => { const on = onStream(); return items.value.filter(i => !i.lib && !i.missing && on.has(i.id) && (i.type === 'image' || i.type === 'video') && local(i.path)).map(i => i.path) }
// pliki materiału (prezentacja — wszystkie slajdy)
const filesOf = (it): string[] => (it?.type === 'scene' ? (it.entries || []).map(e => items.value.find(x => x.id === e.ref)?.path) : [it?.path]).filter(p => local(p))
// Rzutnik: „Do Streamu” — od razu (Stream pobiera bez pytania, także wcześniej odrzucone); ponowne kliknięcie — już nie w tle
export async function pushToStream(it, on = !it.toStream) {
  if (on) it.toStream = true; else delete it.toStream
  if (!on) { sendFiles(); return }
  liveOnly = false
  const paths = filesOf(it)
  await nameOf(paths)
  for (const p of paths) if (driveOn() && !uploaded.has(names.get(p))) needed.add(p)
  out?.send({ t: 'push', names: paths.map(p => names.get(p)).filter(Boolean) })
  sendFiles(); pump()
}
const sending = () => !!settings.lyricsKey && !!settings.mirrorStream
// Dwie drogi do Streamu: bezpośrednio (pierwszeństwo) i Dysk Google. Gdy obie włączone, Dysk pracuje tylko wtedy, gdy żaden
// komputer ze Streamem nie ma połączenia bezpośredniego — albo gdy Stream o plik poprosi (bezpośrednio nie przeszło).
const directOn = () => settings.mirrorDirect !== false
const driveOn = () => settings.mirrorDrive !== false
let direct: ReturnType<typeof serveDirect> | null = null
const driveWanted = () => driveOn() && (!directOn() || !direct?.connected())
const needed = new Set<string>() // ścieżki, o które Stream prosił przez Dysk (bezpośrednio nie przeszło)
const pathOfName = (n: string) => { for (const [p, x] of names) if (x === n) return p; return null }

let out = null, outKey = ''
const uploaded = new Set<string>(), failed = new Map<string, number>()
const failWhy = new Map<string, string>() // nazwa na Dysku → dlaczego nie poszło (Stream pokazuje to przy pliku)
const LOGIN_MSG = 'Logowanie do Google na komputerze z rzutnikiem wygasło (Google wylogowuje co 7 dni, dopóki aplikacja jest w trybie testowym) — zaloguj się ponownie na ekranie startowym. Przesyłanie bezpośrednie działa bez tego.'
let uploading = false, sendingNow = null
let liveOnly = false // Stream usunął pliki po nabożeństwie — biblioteki nie wysyłamy od nowa, tylko to, co pokazujemy
// wysyłanie po kolei: najpierw to, co jest na rzutniku, potem reszta biblioteki
// Stan wysyłania (widać go w Ustawieniach → Dla streamu i na Streamie): ostatni błąd, procent bieżącego pliku.
// streamSeenAt — kiedy Stream ostatnio się odezwał; streamLive — czy właśnie nadaje (wtedy wysyłamy łagodniej)
export const mirrorOut = reactive({ error: '', errorHint: '', sending: null as null | { label: string, left: number, pct: number }, live: null as null | { label: string, pct: number }, streamSeenAt: 0, streamLive: false, peers: [] as DirectPeer[] })
// Limity wysyłania na Dysk (B/s). To, co jest na rzutniku teraz: 3 MB/s, a gdy Stream nadaje — 1,2 MB/s (ok. 10 Mb/s), bo zwykle
// to to samo łącze do internetu co transmisja. Biblioteka w tle: 0,6 MB/s, przy nadawaniu 0,3 MB/s.
const LIVE_CAP = () => (mirrorOut.streamLive ? 1.2e6 : 3e6), LIB_CAP = () => (mirrorOut.streamLive ? 3e5 : 0)
const upPct = new Map<string, number>() // nazwa na Dysku → procent wysłania
const inFlight = new Set<string>() // nazwy właśnie wysyłane (oba tory)
// To, co jest teraz na rzutniku: bieżący slajd, a przy prezentacji — reszta jej slajdów (następne będą zaraz potrzebne).
function nowFiles() {
  const cur = liveSlide.value?.path, v: any = liveView.value
  const deck = v?.type === 'scene' ? (v.slides || []).map(x => x.path) : []
  return [cur, ...deck].filter(local).filter((x, i, a) => a.indexOf(x) === i)
}
async function upload(file: string, live: boolean) {
  const name = names.get(file)
  inFlight.add(name)
  if (live) mirrorOut.live = { label: about.get(name)?.label || '', pct: 0 }
  sendFiles()
  const r: any = await api.mirrorUpload(file, name, { live, cap: live ? LIVE_CAP() : LIB_CAP() }).catch(e => ({ error: e.message }))
  inFlight.delete(name); upPct.delete(name)
  if (live) mirrorOut.live = null
  if (r?.error) {
    failed.set(file, Date.now())
    const why = r.needLogin ? LOGIN_MSG : r.error
    failWhy.set(name, why)
    mirrorOut.error = r.needLogin ? 'Brak logowania do Google — Dysk nie działa' : 'Dysk: „' + (about.get(name)?.label || name) + '” — ' + r.error
    mirrorOut.errorHint = why
  } else { uploaded.add(name); needed.delete(file); failWhy.delete(name); if (!failWhy.size) { mirrorOut.error = ''; mirrorOut.errorHint = '' } }
  sendFiles()
  return r
}
const pending = (paths: string[]) => paths.filter(p => names.has(p) && !uploaded.has(names.get(p)) && !inFlight.has(names.get(p)) && Date.now() - (failed.get(p) || 0) > 60000)
// tor „teraz”: od razu, obok biblioteki (duży film z biblioteki nie blokuje slajdów, które właśnie są na rzutniku)
let liveUploading = false
async function pumpLive() {
  if (liveUploading || !sending() || !driveOn()) return
  liveUploading = true
  try {
    for (;;) {
      const paths = [...(driveWanted() ? nowFiles() : []), ...needed].filter((x, i, a) => a.indexOf(x) === i)
      await nameOf(paths)
      const next = pending(paths)[0]
      if (!next || !sending()) break
      const r = await upload(next, true)
      if (r?.needLogin) break
    }
  } finally { liveUploading = false; sendFiles() }
}
// tor biblioteki: w tle, po jednym pliku
async function pump() {
  // odciski wszystkich plików — do przesyłania bezpośredniego (Stream prosi po nazwie), także bez Dysku
  if (sending()) nameOf([...nowFiles(), ...libFiles()]).then(sendFiles)
  pumpLive()
  if (uploading || !sending() || liveOnly || !driveWanted()) return
  uploading = true
  try {
    for (;;) {
      const paths = libFiles().filter(local)
      await nameOf(paths)
      const now = nowFiles()
      const todo = pending(paths).filter(x => !now.includes(x))
      const next = todo[0]
      if (!next || !sending() || !driveWanted()) break
      sendingNow = { label: about.get(names.get(next))?.label || '', left: todo.length }
      mirrorOut.sending = { ...sendingNow, pct: 0 }
      const r = await upload(next, false)
      if (r?.needLogin) break
    }
  } finally { uploading = false; sendingNow = null; mirrorOut.sending = null; sendFiles() }
}
async function showMsg() {
  const v = liveSlide.value
  if (!v || hidden.value) return { t: 'show', kind: 'none', hidden: hidden.value && !!v }
  if ((v.type === 'image' || v.type === 'video') && local(v.path)) {
    await nameOf([v.path])
    return { t: 'show', kind: v.type, label: about.get(names.get(v.path))?.label || '', file: names.get(v.path) || '', fit: v.fit || 'contain', playing: !video.value.paused, time: video.value.time || 0, at: Date.now() }
  }
  if ((v.type === 'image' || v.type === 'video') && /^https?:\/\//.test(v.path || '')) return { t: 'show', kind: v.type, label: String(label(v)).slice(0, 60), url: v.path, fit: v.fit || 'contain', playing: !video.value.paused, time: video.value.time || 0, at: Date.now() }
  // ekran pytań (Q&A — strona internetowa): Stream rysuje go sam z bazy
  if (v.type === 'web' && qaToken(v.url)) return { t: 'show', kind: 'qa', token: qaToken(v.url), label: String(label(v)).slice(0, 60) }
  if (v.type === 'text') return { t: 'show', kind: 'text', text: v.text || '', style: { bg: v.bg, color: v.color, fs: v.fs, align: v.align, valign: v.valign, shadow: v.shadow } }
  // czegoś nie da się przesłać jako materiał (np. film z linku) — Stream mówi, co to i że potrzebny obraz rzutnika
  return { t: 'show', kind: 'other', label: String(label(v)).slice(0, 60), type: v.type }
}
async function sendShow() { if (out) out.send(await showMsg()) }
let filesTimer = 0
const pushedNames = () => new Set(libFiles().map(p => names.get(p)).filter(Boolean))
function sendFiles() {
  if (!out || filesTimer) return
  // najwyżej ~3 razy na sekundę (postęp wysyłania przychodzi często)
  filesTimer = window.setTimeout(() => {
    filesTimer = 0
    const up = [...inFlight].map(n => ({ name: n, label: about.get(n)?.label || '', pct: upPct.get(n) || 0 }))
    // avail — pliki do wzięcia bezpośrednio (to, co na rzutniku, potem biblioteka)
    const avail = directOn() ? [...nowFiles(), ...(liveOnly ? [] : libFiles())].map(x => names.get(x)).filter(Boolean).filter((x, i, a) => a.indexOf(x) === i) : []
    out?.send({ t: 'files', list: [...uploaded], avail, info: Object.fromEntries([...uploaded, ...inFlight, ...avail].map(n => [n, about.get(n) && { ...about.get(n), push: pushedNames().has(n) }])), sending: sendingNow, up, error: driveOn() && (driveWanted() || needed.size) ? mirrorOut.error : '', errorHint: mirrorOut.errorHint, fails: driveOn() ? Object.fromEntries(failWhy) : {}, screen: !!settings.screenShare, directOn: directOn(), driveOn: driveOn(), block: settings.mirrorBlock || [] })
  }, 300)
}
function onOut(m) {
  if (typeof m?.t === 'string' && m.t.startsWith('dc-')) { direct?.onMsg(m); return }
  if (m?.t === 'hello') { mirrorOut.streamSeenAt = Date.now(); mirrorOut.streamLive = !!m.live; sendShow(); sendFiles() }
  else if (m?.t === 'wiped') { uploaded.clear(); liveOnly = true; sendFiles() }
  else if (m?.t === 'need') { uploaded.delete(m.file); const pth = pathOfName(m.file); if (pth) needed.add(pth); pump() } // Stream potrzebuje go z Dysku
}

/* ---------- Stream: odbiór ---------- */
export interface ProjFile { name: string, label: string, size: number, kind: string, push?: boolean, own?: boolean, group?: string, no?: number, upError?: string, state: 'new' | 'queued' | 'loading' | 'done' | 'error', got: number, total: number, error: string, missing: boolean, via?: '' | 'direct' | 'drive', failAt?: number }
// pliki od rzutnika: zakładka „Z rzutnika” w studiu
export const projFiles = reactive({
  list: [] as ProjFile[], sending: null as null | { label: string, left: number },
  // stan łącza z rzutnikiem: kiedy ostatnio coś przyszło, co rzutnik pokazuje, co wysyła na Dysk (z procentem), błąd po jego stronie
  seenAt: 0, show: null as null | { kind: string, label: string, file: string, hidden?: boolean, url?: string }, up: [] as { name: string, label: string, pct: number }[], error: '', errorHint: '', screen: false,
  // przesyłanie bezpośrednie: rzutnik je oferuje / to połączenie działa / rzutnik wyłączył ten komputer; Dysk po stronie rzutnika
  directOn: false, direct: false, blocked: false, driveOn: true,
  wipedAt: 0, // kiedy lista wyczyściła się sama po nabożeństwie
})
let client: ReturnType<typeof clientDirect> | null = null, myName = ''
const avail = new Set<string>()
// nieudany plik — ponownie najwcześniej po 30 s (bez kręcenia się przy stałym błędzie)
const retryable = (f: ProjFile) => f.state === 'error' && Date.now() - (f.failAt || 0) > 30000
const directUsable = () => !!client?.connected() && projFiles.directOn && !projFiles.blocked
let clientAt = 0
const directSoon = () => projFiles.directOn && !projFiles.blocked && !client?.connected() && Date.now() - clientAt < 20000
function startClient() {
  client?.close(); client = null; projFiles.direct = false; clientAt = Date.now()
  if (!innKey) return
  if (!myName) api.hostname?.().then(n => { myName = n || '' }).catch(() => {})
  client = clientDirect({
    id: settings.deviceId || 'stream', name: () => myName || 'Komputer ze Streamem', send: m => inn?.send(m),
    onState: () => { projFiles.direct = !!client?.connected(); if (projFiles.direct) for (const f of projFiles.list) if ((f.state === 'error' || (f.state === 'new' && !askFirst())) && avail.has(f.name)) fetchProjFile(f.name) },
  })
  client.hello()
}
let inn = null, innKey = ''
const cached = new Map<string, string>() // nazwa → ścieżka w pamięci podręcznej
const gone = new Set<string>() // odrzucone albo usunięte po nabożeństwie — nie wracają same (tylko „Do Streamu” na rzutniku)
// Własne kopie: ten sam plik jest już w Bibliotece Streamu (np. załącznik nabożeństwa) — rozmiar i rozszerzenie → ścieżka
const own = new Map<string, string>()
const ownKey = (size: number, name: string) => size + '|' + (String(name).split('.').pop() || '').toLowerCase()
export async function scanOwnCopies() {
  const paths = items.value.filter(i => i.lib === 'stream' && !i.missing && (i.type === 'image' || i.type === 'video') && local(i.path)).map(i => i.path)
  const r = (await api.mirrorNames(paths).catch(() => ({}))) || {}
  own.clear()
  for (const [p, n] of Object.entries<{ name: string, size: number }>(r)) if (n?.size) own.set(ownKey(n.size, n.name), p)
  for (const f of projFiles.list) if (!cached.has(f.name)) useOwn(f)
}
function useOwn(f: ProjFile) {
  const p = f.size && own.get(ownKey(f.size, f.name))
  if (!p) return false
  cached.set(f.name, p); f.state = 'done'; f.own = true
  if (lastShow?.file === f.name) onShow({ ...lastShow })
  return true
}
const LIVE_LIMIT = 2e6 // w trakcie transmisji najwyżej 2 MB/s pobierania
const queue: string[] = []
let fetching = false
let lastShow = null, lastShowAt = 0 // ostatnia wiadomość „co pokazać” — wraca, gdy plik się pobierze
function fileOf(name: string) {
  let f = projFiles.list.find(x => x.name === name)
  if (!f) { projFiles.list.push({ name, label: name, size: 0, kind: '', state: 'new', got: 0, total: 0, error: '', missing: false }); f = projFiles.list.at(-1) }
  return f
}
// czekamy na decyzję: „Pytaj, zanim przyjmę” (domyślnie) albo trwa transmisja, a automat w jej trakcie wyłączony
export const askFirst = () => settings.mirrorAsk !== false
const holdBack = () => askFirst() || (studio.live && !settings.mirrorLive)
// pliki czekające na decyzję (zakładka „Z rzutnika” świeci i miga)
export const projAsk = computed(() => projFiles.list.filter(f => f.state === 'new'))
export function fetchProjFile(name: string, first = false) {
  const f = fileOf(name)
  if (cached.has(name) || f.state === 'loading' || f.state === 'queued') return
  f.state = 'queued'; f.error = ''; f.missing = false
  if (first) queue.unshift(name); else queue.push(name)
  prefetch()
}
export const fetchAllProjFiles = () => { for (const f of projFiles.list) if (f.state === 'new' || f.state === 'error') fetchProjFile(f.name) }
async function fetchFile(name: string) {
  const f = fileOf(name)
  f.state = 'loading'; f.got = 0; f.via = ''
  // najpierw bezpośrednio z rzutnika (jedno przesłanie, bez internetu); nie przeszło — Dysk, jeśli rzutnik go używa
  if (directUsable() && avail.has(name)) {
    f.via = 'direct'
    const d = await client.get(name, (got, total) => { f.got = got; f.total = total })
    if (d.path) { cached.set(name, d.path); f.state = 'done'; if (lastShow?.file === name) onShow({ ...lastShow, time: (lastShow.time || 0) + (lastShow.playing ? (Date.now() - lastShowAt) / 1000 : 0) }); return }
    if (!projFiles.driveOn) { f.state = 'error'; f.failAt = Date.now(); f.error = 'Bezpośrednio nie przeszło: ' + d.error; return }
  }
  if (directSoon()) { f.state = 'new'; setTimeout(() => { if (f.state === 'new') fetchProjFile(name) }, 20000); return } // za chwilę bezpośrednio
  if (!projFiles.driveOn) { f.state = 'error'; f.failAt = Date.now(); f.missing = false; f.error = projFiles.directOn ? 'Brak połączenia bezpośredniego z rzutnikiem (a Dysk na rzutniku wyłączony).' : 'Na rzutniku wyłączone obie drogi przesyłania.'; return }
  f.via = 'drive'; f.got = 0
  const r = await api.mirrorFetch(name, { limit: studio.live ? LIVE_LIMIT : 0 }).catch(e => ({ error: e.message }))
  if (r?.path) {
    cached.set(name, r.path); f.state = 'done'
    if (lastShow?.file === name) onShow({ ...lastShow, time: (lastShow.time || 0) + (lastShow.playing ? (Date.now() - lastShowAt) / 1000 : 0) })
    return
  }
  f.state = 'error'; f.failAt = Date.now(); f.missing = !!r?.missing
  f.error = r?.missing ? (f.upError ? 'Rzutnik nie może go wysłać na Dysk: ' + f.upError : 'Rzutnik jeszcze nie wysłał go na Dysk.') : r?.needLogin ? 'Logowanie do Google na tym komputerze wygasło — zaloguj się ponownie na ekranie startowym.' : r?.error || 'Nie udało się pobrać.'
  if (r?.missing) inn?.send({ t: 'need', file: name })
}
async function prefetch() {
  if (fetching) return
  fetching = true
  try { while (queue.length) await fetchFile(queue.shift()) } finally { fetching = false }
}
async function onFiles(m) {
  projFiles.sending = m.sending || null
  projFiles.up = Array.isArray(m.up) ? m.up : []
  projFiles.error = m.error || ''; projFiles.errorHint = m.errorHint || ''
  const fails = m.fails || {}
  for (const f of projFiles.list) f.upError = fails[f.name] || ''
  projFiles.screen = !!m.screen
  projFiles.directOn = !!m.directOn; projFiles.driveOn = m.driveOn !== false
  projFiles.blocked = Array.isArray(m.block) && m.block.includes(settings.deviceId)
  avail.clear(); for (const n of m.avail || []) avail.add(n)
  if (projFiles.directOn && !projFiles.blocked && !client?.connected()) helloSoon()
  for (const [n, i] of Object.entries<any>(m.info || {})) if (i && !gone.has(n)) Object.assign(fileOf(n), { label: i.label, size: i.size, kind: i.kind, group: i.group || '', no: i.no || 0, upError: fails[n] || '', push: !!i.push })
  const fresh = [...new Set([...(m.list || []), ...avail])].filter(n => !cached.has(n) && !gone.has(n))
  for (const n of fresh.slice()) if (useOwn(fileOf(n))) fresh.splice(fresh.indexOf(n), 1) // mamy już ten plik u siebie
  if (!fresh.length) return
  const have = (await api.mirrorHave(fresh).catch(() => ({}))) || {}
  for (const n of fresh) {
    const f = fileOf(n)
    if (have[n]) { cached.set(n, have[n]); f.state = 'done' }
    else if (f.push && f.state === 'new') fetchProjFile(n) // wysłane z rzutnika na żądanie — bez pytania
    // bezpośrednio — od razu (nie zajmuje internetu); przez Dysk w trakcie transmisji — po decyzji
    else if ((directUsable() && avail.has(n) && !askFirst()) || (!holdBack() && (f.state === 'new' || f.missing))) { if (f.state === 'new' || retryable(f)) fetchProjFile(n) }
  }
}
let helloAt = 0
const helloSoon = () => { if (Date.now() - helloAt > 10000) { helloAt = Date.now(); client?.hello() } }
export function onShow(m) {
  if (typeof m?.t === 'string' && m.t.startsWith('dc-')) { client?.onMsg(m); return }
  if (m?.t === 'files' || m?.t === 'show') projFiles.seenAt = Date.now()
  if (m?.t === 'files') { onFiles(m); return }
  // „Do Streamu” na rzutniku: pobierz od razu (także wcześniej odrzucone)
  if (m?.t === 'push') { for (const n of Array.isArray(m.names) ? m.names : []) { gone.delete(n); const f = fileOf(n); f.push = true; if (!cached.has(n) && !useOwn(f)) { if (f.state === 'error') f.state = 'new'; fetchProjFile(n) } } return }
  if (m?.t !== 'show') return
  lastShow = m; lastShowAt = Date.now()
  projFiles.show = { kind: m.kind, label: m.label || (m.kind === 'text' ? String(m.text || '').split('\n')[0].slice(0, 60) : ''), file: m.file || '', hidden: !!m.hidden, url: m.url || '' }
  if (m.kind === 'qa' && m.token) { studio.projector = { kind: 'qa', token: m.token, remote: true }; return }
  if (m.kind === 'text') { studio.projector = { kind: 'text', text: m.text, style: m.style || {}, remote: true }; return }
  if ((m.kind === 'image' || m.kind === 'video') && m.url) { studio.projector = { kind: m.kind, url: m.url, fit: m.fit, playing: !!m.playing, time: m.time || 0, at: Date.now(), remote: true }; return }
  if ((m.kind === 'image' || m.kind === 'video') && m.file) {
    const path = cached.get(m.file)
    if (!path) {
      // odrzucony — nie wraca sam (podgląd: „odrzucone”); na żądanie: „Do Streamu” na rzutniku
      if (gone.has(m.file)) { studio.projector = { kind: 'none', remote: true, rejected: true }; return }
      const f = fileOf(m.file)
      if (m.label) { f.label = m.label; f.kind = m.kind }
      if (useOwn(f)) return
      const busy = f.state === 'loading' || f.state === 'queued'
      if (!busy && f.state !== 'error' && holdBack() && (askFirst() || !(directUsable() && avail.has(m.file)))) { studio.projector = { kind: 'loading', remote: true, ask: true }; return }
      studio.projector = { kind: 'loading', remote: true, missing: f.missing }
      if (f.state === 'new') fetchProjFile(m.file, true)
      return
    }
    // czas liczony od odebrania, nie od „at” z rzutnika — zegary komputerów różnią się o sekundy (cofka po każdej pauzie)
    studio.projector = { kind: m.kind, url: mediaUrl(path), fit: m.fit, playing: !!m.playing, time: m.time || 0, at: Date.now(), remote: true }
    return
  }
  studio.projector = { kind: 'none', remote: true }
}
// Po nabożeństwie: pliki z Dysku i kopie na tym komputerze (to, co jest teraz na wizji, zostaje).
// Odrzucone pliki: znikają z listy i nie pobierają się (do czasu, aż rzutnik znowu ich użyje — wtedy wracają z pytaniem)
export function rejectProjFiles(names: string[]) {
  for (const n of names) { gone.add(n); const i = queue.indexOf(n); if (i >= 0) queue.splice(i, 1) }
  projFiles.list = projFiles.list.filter(f => !names.includes(f.name) || f.state === 'done' || f.state === 'loading')
  if (lastShow?.file && names.includes(lastShow.file) && studio.projector?.remote) studio.projector = { kind: 'none', remote: true }
}
export const AUTO_WIPE_MS = 15 * 60000
export async function wipeProjFiles() {
  const keep = lastShow?.file ? [lastShow.file] : []
  const r = await api.mirrorWipe(keep)
  if (r?.error) return r
  for (const n of cached.keys()) if (!keep.includes(n)) cached.delete(n)
  for (const f of projFiles.list) if (!keep.includes(f.name)) gone.add(f.name)
  projFiles.list = projFiles.list.filter(f => keep.includes(f.name))
  queue.length = 0
  inn?.send({ t: 'wiped' })
  return r
}

// Stan łącza Stream ← rzutnik na innym komputerze, w jednym zdaniu (pulpit Streamu): czy rzutnik się odzywa, co pokazuje
// i na jakim etapie jest ten materiał — rzutnik wysyła na Dysk, pobieram, czeka na decyzję, gotowe, błąd.
// cls: ok / warn / bad / muted; file — plik do przycisku „Pobierz”/„Ponów”.
export interface ProjGroup { key: string, label: string, deck: boolean, files: ProjFile[] }
export const projGroups = computed<ProjGroup[]>(() => {
  const out: ProjGroup[] = [], by = new Map<string, ProjGroup>()
  for (const f of projFiles.list) {
    const key = f.group ? 'g:' + f.group : 'f:' + f.name
    let g = by.get(key)
    if (!g) { g = { key, label: f.group || f.label, deck: !!f.group, files: [] }; by.set(key, g); out.push(g) }
    g.files.push(f)
  }
  for (const g of out) if (g.deck) g.files.sort((a, b) => (a.no || 0) - (b.no || 0))
  return out
})
const tick = ref(Date.now())
setInterval(() => { tick.value = Date.now() }, 5000)
const pctOf = (f: ProjFile) => { const t = f.total || f.size; return t ? Math.min(100, Math.round((f.got / t) * 100)) : 0 }
export const projLink = computed<null | { cls: string, text: string, hint: string, file?: string, act?: string }>(() => {
  if (settings.streamLyrics !== 'remote') return null // rzutnik na tym komputerze — nie ma czego przesyłać
  const quiet = tick.value - projFiles.seenAt > 75000
  if (!lyricsKey.value) return { cls: 'bad', text: 'Nie wybrano rzutnika', hint: 'Ustawienia nadawania → Rzutnik jest: Inny laptop → wybierz komputer z rzutnikiem.' }
  if (quiet) return { cls: 'bad', text: projFiles.seenAt ? 'Rzutnik przestał się odzywać' : 'Brak połączenia z rzutnikiem', hint: 'Na komputerze z rzutnikiem: aplikacja włączona, internet, Ustawienia aplikacji → Dla streamu → „Materiały dla Streamu” włączone. Adres (klucz) musi być ten sam co tutaj.' }
  const sh = projFiles.show
  // błąd Dysku po stronie rzutnika liczy się tylko przy plikach, których tu jeszcze nie ma — z nazwą i przyczyną
  const stuck = projFiles.list.filter(f => f.upError && f.state !== 'done')
  const stuckTxt = stuck.length ? ' Nie dotarło przez Dysk: ' + projGroups.value.filter(g => g.files.some(f => stuck.includes(f))).map(g => '„' + g.label + '”').slice(0, 4).join(', ') + (stuck.length > 4 ? '…' : '') + ' — ' + stuck[0].upError : ''
  const bg = stuckTxt + (projFiles.sending ? ' W tle rzutnik wysyła bibliotekę (' + projFiles.sending.left + ' plików).' : '') + (projFiles.blocked ? ' Rzutnik wyłączył przesyłanie bezpośrednie do tego komputera.' : projFiles.directOn ? (projFiles.direct ? ' Połączenie bezpośrednie z rzutnikiem działa.' : ' Połączenie bezpośrednie nie przeszło — pliki przez Dysk.') : '')
  if (!sh || sh.kind === 'none') return { cls: 'muted', text: sh?.hidden ? 'Rzutnik ukryty (czarny ekran)' : 'Rzutnik nic nie pokazuje', hint: 'Połączenie jest.' + bg }
  if (sh.kind === 'other') return projFiles.screen
    ? { cls: 'warn', text: 'Rzutnik: „' + sh.label + '” — przez obraz ekranu', hint: 'Tego nie da się przesłać jako materiał (np. film z linku) — Stream pokazuje obraz ekranu rzutnika.' }
    : { cls: 'bad', text: 'Rzutnik: „' + sh.label + '” — nie da się przesłać', hint: 'To nie jest plik z biblioteki (np. film z linku). Na komputerze z rzutnikiem włącz „Obraz rzutnika” albo dodaj plik do biblioteki.' }
  if (sh.kind === 'qa') return { cls: 'ok', text: 'Na streamie: ' + (sh.label || 'pytania (Q&A)'), hint: 'Ekran pytań rysuje się na Streamie sam — pytanie wybrane przez moderatora, z kodem QR.' + bg }
  if (sh.kind === 'text') return { cls: 'ok', text: 'Na streamie: ' + (sh.label || 'tekst'), hint: 'Teksty i pieśni idą od razu.' + bg }
  if (sh.url) return { cls: 'ok', text: 'Na streamie: ' + (sh.label || 'grafika'), hint: 'Grafika z internetu (np. ogłoszenie) — Stream wczytuje ją sam z tego samego adresu.' + bg }
  const f = projFiles.list.find(x => x.name === sh.file)
  const name = f?.group ? f.group + ' — slajd ' + f.no : sh.label || 'materiał'
  const up = projFiles.up.find(u => u.name === sh.file)
  if (f?.state === 'done') return { cls: 'ok', text: 'Na streamie: ' + name, hint: 'Własna kopia w pełnej jakości' + (f.via === 'direct' ? ' (przesłana bezpośrednio).' : '.') + bg }
  if (up) return { cls: 'warn', text: 'Rzutnik wysyła na Dysk Google: ' + name + ' — ' + up.pct + '%', hint: 'Gdy skończy, Stream pobierze plik i pokaże go sam.' }
  if (f?.state === 'loading' && f.via === 'direct') return { cls: 'warn', text: 'Pobieram bezpośrednio z rzutnika: ' + name + ' — ' + pctOf(f) + '%', hint: 'Prosto z komputera z rzutnikiem, bez Dysku Google.' }
  if (f?.state === 'loading') return { cls: 'warn', text: 'Pobieram z Dysku: ' + name + ' — ' + pctOf(f) + '%', hint: studio.live ? 'W trakcie transmisji pobieranie jest przycięte do 2 MB/s.' : '' }
  if (f?.state === 'queued') return { cls: 'warn', text: 'W kolejce do pobrania: ' + name, hint: '' }
  if (f?.upError) return { cls: 'bad', text: 'Rzutnik nie może wysłać: ' + name, hint: f.upError + (projFiles.directOn && !projFiles.direct ? ' Połączenie bezpośrednie też nie działa.' : ''), file: f.name, act: 'Ponów' }
  if (f?.state === 'error' && f.missing) return { cls: 'warn', text: 'Rzutnik jeszcze nie wysłał: ' + name, hint: 'Plik czeka po stronie rzutnika w kolejce na Dysk Google.', file: f.name, act: 'Ponów' }
  if (f?.state === 'error') return { cls: 'bad', text: 'Nie pobrano: ' + name, hint: f.error, file: f.name, act: 'Ponów' }
  if (f?.state === 'new') return { cls: 'warn', text: 'Czeka na Twoją decyzję: ' + name, hint: 'Trwa transmisja — nowe pliki pobierasz ręcznie (albo włącz „Pobieraj sam także w trakcie transmisji” w zakładce „Z rzutnika”).', file: f.name, act: 'Pobierz' }
  return { cls: 'warn', text: 'Czekam na plik: ' + name, hint: '' }
})

function startDirect() {
  direct?.close(); direct = null; mirrorOut.peers = []
  if (!outKey || !directOn()) return
  let was = 0
  direct = serveDirect({
    send: m => out?.send(m), pathOf: pathOfName, labelOf: n => about.get(n)?.label || n,
    // przy nadającym Streamie łagodniej — Wi-Fi w kościele niesie też transmisję
    cap: () => (mirrorOut.streamLive ? 3e6 : 0),
    blocked: id => (settings.mirrorBlock || []).includes(id),
    onState: ps => { mirrorOut.peers = ps; const c = direct?.connected() || 0; if (c !== was) { was = c; pump() } },
  })
}

let started = false
export function startProjectorMirror() {
  if (started) return
  started = true
  // rzutnik: kanał i nadawanie tego, co widać (zdjęcie, film — start/pauza/przewinięcie, tekst, pieśń)
  watch(() => (sending() ? settings.lyricsKey : ''), key => {
    if (key === outKey) return
    out?.close(); out = null; outKey = key
    if (key) { out = liveChannel('rzutnik', key, onOut); sendShow(); pump() }
    startDirect()
  }, { immediate: true })
  watch(() => settings.mirrorDirect, () => { startDirect(); sendFiles(); pump() })
  watch(() => settings.mirrorDrive, () => { sendFiles(); pump() })
  watch(() => [...(settings.mirrorBlock || [])].join(), () => { direct?.reblock(); sendFiles() })
  watch([() => liveSlide.value, hidden, () => video.value.paused, () => Math.floor((video.value.time || 0) / 5)], () => { sendShow(); pump() })
  watch(() => items.value.length, () => setTimeout(pump, 2000))
  setInterval(() => { if (!out && outKey) out = liveChannel('rzutnik', outKey, onOut); pump() }, 60000) // baza gotowa później, ponowienia
  setTimeout(() => { if (sending()) api.mirrorClean?.().catch(() => {}) }, 120000) // stare pliki z Dysku (> 7 dni)

  // Stream: po wejściu — załączniki najbliższego nabożeństwa do Biblioteki Streamu (raz na nabożeństwo), potem porównanie
  // z plikami rzutnika: to, co już mamy, nie pobiera się drugi raz
  const loadedSvc = new Set<string>()
  watch(() => (role.value === 'stream' && settings.streamAutoFiles !== false ? nearestService.value?.id || '' : ''), async id => {
    const svc = id && nearestService.value
    if (svc && !loadedSvc.has(id) && (svc.files || []).length) { loadedSvc.add(id); await loadServiceFiles(svc, 'stream').catch(() => null) }
    if (role.value === 'stream') scanOwnCopies()
  }, { immediate: true })
  watch(() => items.value.filter(i => i.lib === 'stream').length, () => { if (role.value === 'stream') scanOwnCopies() })
  // Stream: rzutnik na innym laptopie (ten sam klucz co napisy)
  watch([() => settings.streamLyrics, lyricsKey], ([mode, key]) => {
    const want = mode === 'remote' && key && key !== settings.lyricsKey ? key : ''
    if (want === innKey) return
    inn?.close(); inn = null; innKey = want
    if (!want && studio.projector?.remote) studio.projector = { kind: 'none' }
    if (want) { inn = liveChannel('rzutnik', want, onShow); inn?.send({ t: 'hello', live: studio.live }) }
    startClient()
  }, { immediate: true })
  setInterval(() => { if (!inn && innKey) { inn = liveChannel('rzutnik', innKey, onShow); inn?.send({ t: 'hello', live: studio.live }) } else inn?.send({ t: 'hello', live: studio.live }); if (projFiles.directOn && !projFiles.blocked) client?.hello() }, 30000)
  // start i koniec transmisji — rzutnik od razu wie, jak szybko może wysyłać
  watch(() => studio.live, l => inn?.send({ t: 'hello', live: l }))
  // postęp pobierania; po transmisji albo po włączeniu automatu — to, co czekało na decyzję
  api.onMirrorUpProgress?.(p => {
    if (!inFlight.has(p.name)) return
    const pct = p.size ? Math.round((p.sent / p.size) * 100) : 0
    upPct.set(p.name, pct)
    if (mirrorOut.live && names.get(liveSlide.value?.path) === p.name) mirrorOut.live.pct = pct
    else if (mirrorOut.sending) mirrorOut.sending.pct = pct
    sendFiles()
  })
  api.onMirrorProgress?.(p => { const f = projFiles.list.find(x => x.name === p.name); if (f) { f.got = p.got; f.total = p.total } })
  // po ponownym zalogowaniu do Google: od razu ponów to, co Dysk odrzucił (rzutnik: wysyłanie; Stream: pobieranie)
  watch(googleExpired, exp => {
    if (exp) return
    failed.clear(); failWhy.clear(); mirrorOut.error = ''; mirrorOut.errorHint = ''; sendFiles(); pump()
    for (const f of projFiles.list) if (f.state === 'error') fetchProjFile(f.name)
  })
  watch(holdBack, on => { if (!on) for (const f of projFiles.list) if (f.state === 'new') fetchProjFile(f.name) })
  // po nabożeństwie: 15 min po końcu transmisji (gdy nie ruszyła ponownie) — pliki z rzutnika usunięte, lista pusta
  let wipeT = 0
  watch(() => studio.live, (on, was) => {
    clearTimeout(wipeT)
    if (on || !was || settings.mirrorAutoWipe === false) return
    wipeT = window.setTimeout(async () => {
      if (studio.live || !projFiles.list.length) return
      const r = await wipeProjFiles().catch(e => ({ error: e?.message }))
      projFiles.wipedAt = r?.error ? 0 : Date.now()
    }, AUTO_WIPE_MS)
  })
}
