// „Eksport debug” w Streamie: jeden plik ZIP z tym, co potrzebne do znalezienia przyczyny awarii.
// Dziennik (stream-dziennik.txt, wiersz JSON na zdarzenie) zapisuje się stale, także bez eksportu: start i koniec aplikacji,
// komunikaty FFmpeg, stan wysyłania co 5 s, błędy okien, zawieszenia, ATEM, zasilanie — przetrwa więc awarię i ponowne otwarcie.
// Bez kluczy, haseł i tokenów: czyścimy przy zapisie i drugi raz przy eksporcie. Nic nie jest nigdzie wysyłane.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { writeZip, type ZipItem } from './zip'

const MAX = 5e6 // dziennik: do ~5 MB, potem jeden zapasowy
const CHUNK = 256 * 1024 // eksport czyta po kawałku — w trakcie transmisji nie zatrzymuje kodowania
const SECRET = /key|token|secret|account|phone|password|auth|topic|refresh|konto|telefon|streamProjector|broadcast/i
const HIDE = '[ukryte]'

export function createDebug({ dir, home = os.homedir(), now = () => Date.now() }: { dir: () => string, home?: string, now?: () => number }) {
  const file = () => path.join(dir(), 'stream-dziennik.txt')
  const secrets = new Set<string>()
  let queue: string[] = [], timer: NodeJS.Timeout | null = null, writing = false
  let last = '', same = 0, minute = 0, count = 0, lost = 0

  const secret = (v: any) => { if (typeof v === 'string' && v.length >= 6) secrets.add(v) }
  const homes = [home, home.replace(/\\/g, '\\\\'), home.replace(/\\/g, '/')].filter(h => h.length > 3)
  const who = home.split(/[\\/]/).pop() || '', user = who ? new RegExp('(Users[\\\\/]+)' + who.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=[\\\\/])', 'gi') : null
  function clean(text: string) {
    for (const s of secrets) text = text.split(s).join(HIDE)
    text = text.replace(/(rtmps?:\/\/[^\s"'\\/]+\/[^\s"'\\/]+\/)[^\s"'\\]+/gi, '$1' + HIDE)
      .replace(/ya29\.[\w-]+/g, HIDE).replace(/Bearer\s+[\w.~+/-]+=*/gi, 'Bearer ' + HIDE)
      .replace(/([?&](?:key|token|access_token|refresh_token|code|klucz|k)=)[^&\s"'\\]+/gi, '$1' + HIDE)
    for (const h of homes) text = text.split(h).join('~')
    if (user) text = text.replace(user, '$1~') // FFmpeg zapisuje ścieżkę inaczej: C\:/Users/…
    return text
  }
  // kopia do zapisu: bez pól z sekretami, długie napisy (grafiki) ucięte
  function safe(v: any, depth = 0): any {
    if (typeof v === 'string') return v.startsWith('data:') ? `[dane ${v.length} zn.]` : clean(v.length > 1500 ? v.slice(0, 1500) + '…' : v)
    if (!v || typeof v !== 'object') return typeof v === 'function' ? undefined : v
    if (depth > 7) return '…'
    if (Array.isArray(v)) return v.slice(0, 500).map(x => safe(x, depth + 1))
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SECRET.test(k) && x && typeof x !== 'number' && typeof x !== 'boolean' ? HIDE : safe(x, depth + 1)]))
  }

  function rotate() { try { const f = file(); if (fs.statSync(f).size > MAX) fs.renameSync(f, f + '.1') } catch { /* jeszcze go nie ma */ } }
  function flush() {
    if (timer) { clearTimeout(timer); timer = null }
    if (writing || !queue.length) return
    const text = queue.join(''); queue = []; writing = true
    fs.appendFile(file(), text, () => { writing = false; rotate(); if (queue.length) later() })
  }
  const later = () => { timer ??= setTimeout(flush, 500) }
  // zamykanie albo awaria: zapis od razu
  function flushSync() { if (timer) { clearTimeout(timer); timer = null } const text = queue.join(''); queue = []; if (text) try { fs.appendFileSync(file(), text) } catch { /* brak miejsca */ } }
  const push = (kind: string, msg: string, data?: any) => { queue.push(JSON.stringify({ t: new Date(now()).toISOString(), k: kind, m: clean(String(msg)).slice(0, 2000), ...(data === undefined ? {} : { d: safe(data) }) }) + '\n'); later() }
  // Ten sam komunikat w kółko zapisujemy raz z licznikiem, a więcej niż 300 na minutę pomijamy — dziennik nie może obciążać transmisji.
  function log(kind: string, msg: string, data?: any) {
    try {
      const id = kind + msg
      if (id === last && data === undefined) { same++; return }
      if (same) { push('powtórzone', 'poprzedni komunikat jeszcze ' + same + ' ×'); same = 0 }
      last = id
      const m = Math.floor(now() / 60000)
      if (m !== minute) { if (lost) push('pominięte', lost + ' komunikatów ponad limit'); minute = m; count = lost = 0 }
      if (++count > 300) { lost++; return }
      push(kind, msg, data)
    } catch { /* dziennik nie może przerwać transmisji */ }
  }

  // Wyjście FFmpeg: wiersze bez statystyk (te są w „wysyłka”); wiersz może przyjść w kawałkach
  let rest = ''
  function ffmpeg(text: string) {
    const lines = (rest + text).split(/[\r\n]+/); rest = (lines.pop() || '').slice(-2000)
    for (const l of lines) if (l.trim() && !/^\s*(frame|size)=/.test(l)) log('ffmpeg', l.trimEnd())
  }
  // Stan nadawania: każda zmiana od razu, liczby co 5 s
  let prev = '', stateAt = 0
  function stream(st: any) {
    const key = [st.running, st.starting, st.error, st.restarts, st.encoder, st.stalled, st.dry].join('|'), t = now()
    if (key !== prev) { prev = key; stateAt = t; log('nadawanie', st.error || (st.running ? 'na żywo' : st.starting ? 'łączy się' : 'nie nadaje'), { ...st, previewUrl: undefined }) }
    else if (st.running && t - stateAt >= 5000) { stateAt = t; log('wysyłka', st.time || '', { mbit: st.bitrate, speed: st.speed, fps: st.fps, zalega: st.backlog, pominiete: st.skipped, drop: st.drop, cel: st.target }) }
  }

  // Plik tekstowy kawałkami, cięty na końcach wierszy i czyszczony
  async function* read(f: string, line?: (l: string) => void): AsyncIterable<string> {
    let tail = ''
    try {
      for await (const c of fs.createReadStream(f, { encoding: 'utf8', highWaterMark: CHUNK })) {
        const text = tail + c, i = text.lastIndexOf('\n')
        if (i < 0) { tail = text; continue }
        const whole = text.slice(0, i + 1); tail = text.slice(i + 1)
        if (line) for (const l of whole.split('\n')) line(l)
        yield clean(whole)
        await new Promise(r => setImmediate(r))
      }
    } catch (e) { yield '\n[nie doczytano: ' + (e as Error).message + ']\n' }
    if (tail) { line?.(tail); yield clean(tail) }
  }

  // Telemetria to jeden wspólny plik — tu skrót każdej transmisji osobno, żeby od razu było widać, w której coś się działo
  function counter() {
    const runs: any[] = []
    let r: any = null
    const line = (l: string) => {
      if (!l) return
      let x: any; try { x = JSON.parse(l) } catch { return }
      if (x.start !== undefined) { runs.push(r = { od: x.t, do: x.t, koder: x.start, fps: x.fps, sekund: 0, najmniejFps: null, sekundZaWolno: 0, powtorzone: 0, pominiete: 0, najdluzszeZaciecieMs: 0, cpuMax: 0, bledy: 0 }); return }
      if (!r) return
      if (x.t === 'blad-rysowania' || x.t === 'petla-stoi') { r.bledy++; return }
      r.do = x.t; r.sekund++; r.powtorzone += x.dup || 0; r.pominiete += x.skip || 0
      r.najdluzszeZaciecieMs = Math.max(r.najdluzszeZaciecieMs, x.ltMax || 0); r.cpuMax = Math.max(r.cpuMax, x.cpu || 0)
      if (r.sekund > 5 && typeof x.fps === 'number') { r.najmniejFps = Math.min(r.najmniejFps ?? 999, x.fps); if (x.fps < r.fps * 0.9) r.sekundZaWolno++ }
    }
    return { runs, line }
  }

  async function exportTo(target: string, info: Record<string, any>) {
    if (same) { push('powtórzone', 'poprzedni komunikat jeszcze ' + same + ' ×'); same = 0 }
    flushSync()
    const d = dir(), sum = counter(), items: ZipItem[] = []
    items.push({ name: 'CZYTAJ.txt', data: README })
    for (const [name, data] of Object.entries(info)) items.push({ name: name + '.json', data: JSON.stringify(safe(data), null, 1) ?? 'null' })
    for (const n of ['stream-dziennik.txt.1', 'stream-dziennik.txt', 'stream-telemetria.txt.1', 'stream-telemetria.txt', 'youtube-bledy.txt']) {
      const f = path.join(d, n)
      if (fs.existsSync(f)) items.push({ name: n.endsWith('.1') ? n.replace('.txt.1', '-starszy.txt') : n, data: () => read(f, n.includes('telemetria') ? sum.line : undefined) })
    }
    // dopiero po przeczytaniu telemetrii
    items.push({ name: 'transmisje.json', data: async function* () { yield JSON.stringify(sum.runs, null, 1) } })
    try { await writeZip(target + '.part', items); await fs.promises.rename(target + '.part', target) } catch (e) { await fs.promises.rm(target + '.part', { force: true }).catch(() => {}); throw e }
    return target
  }
  return { log, ffmpeg, stream, secret, clean, safe, flushSync, exportTo }
}

const README = `Eksport debug: Stream (Kościół Na Skale)

transmisje.json          skrót każdej transmisji: klatki, zacięcia, procesor
stream-dziennik.txt      zdarzenia: start/koniec aplikacji, FFmpeg, stan wysyłania co 5 s, błędy okien, zawieszenia, ATEM, zasilanie
stream-telemetria.txt    co sekundę: klatki, kolejka kodera, czas kodowania, scena, dźwięk, procesor, karta
*-starszy.txt            poprzednia część tego samego pliku
youtube-bledy.txt        ostatnie błędy YouTube
komputer.json            wersja, system, procesor, pamięć, karta, ekrany, dysk, stan wysyłania i ATEM
pulpit.json              stan Streamu w chwili eksportu: sceny, urządzenia, gimbale, śledzenie, ustawienia

„start” w dzienniku bez wcześniejszego „koniec” oznacza, że aplikacja padła albo zgasł komputer.
Klucze, tokeny, konto i telefon są ukryte. Zostają nazwy urządzeń, scen i programów, które zajmowały procesor.
Czas w plikach jest w UTC.
`
