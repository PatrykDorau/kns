// Rozpoznawanie śpiewu na tym komputerze (wykrywanie pieśni): whisper.cpp jako osobny program o niższym priorytecie — nie zacina
// rzutnika ani transmisji, a jego awaria nie dotyka aplikacji. Dźwięk idzie do niego z pamięci (127.0.0.1), nie jest nigdzie
// zapisywany ani wysyłany do internetu. Program i model pobierane raz, na życzenie, z sumą kontrolną.
// KNS_WHISPER_DIR — gotowy folder w testach.
import { app } from 'electron'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

const HF = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/'
const PROGRAM = { url: 'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip', sha: 'ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b', mb: 9 }
const MODELS = {
  turbo: { file: 'ggml-large-v3-turbo-q5_0.bin', sha: '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2', mb: 574 },
  small: { file: 'ggml-small-q5_1.bin', sha: 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb', mb: 190 },
}
export type WhisperModel = keyof typeof MODELS
const modelOf = (m: unknown): WhisperModel => (m === 'turbo' ? 'turbo' : 'small')

const dir = () => process.env.KNS_WHISPER_DIR || path.join(app.getPath('userData'), 'whisper')
const exe = () => path.join(dir(), 'Release', 'whisper-server.exe')
const modelFile = (m: WhisperModel) => path.join(dir(), MODELS[m].file)

export const whisperInfo = () => ({
  program: fs.existsSync(exe()),
  models: Object.fromEntries((Object.keys(MODELS) as WhisperModel[]).map(m => [m, fs.existsSync(modelFile(m))])),
  running: !!ready,
})

/* ---------- pobieranie ---------- */
let abort: AbortController | null = null
async function fetchFile(url: string, sha: string, to: string, step: (bytes: number) => void) {
  const part = to + '.part'
  await fs.promises.mkdir(path.dirname(to), { recursive: true })
  const res = await fetch(url, { signal: abort!.signal })
  if (!res.ok || !res.body) throw new Error('serwer odpowiedział ' + res.status)
  const hash = crypto.createHash('sha256'), out = await fs.promises.open(part, 'w')
  try {
    for await (const chunk of res.body as any) { hash.update(chunk); await out.write(chunk); step(chunk.length) }
  } finally { await out.close() }
  if (hash.digest('hex') !== sha) { await fs.promises.rm(part, { force: true }); throw new Error('plik nie zgadza się z sumą kontrolną') }
  await fs.promises.rename(part, to)
}
export async function whisperDownload(which: unknown, progress: (pct: number) => void) {
  if (abort) return { error: 'Pobieranie już trwa.' }
  const m = modelOf(which)
  abort = new AbortController()
  try {
    const total = ((fs.existsSync(exe()) ? 0 : PROGRAM.mb) + (fs.existsSync(modelFile(m)) ? 0 : MODELS[m].mb)) * 1e6
    let got = 0, last = -1
    const step = (n: number) => { got += n; const pct = Math.min(99, Math.floor(got / total * 100)); if (pct !== last) progress(last = pct) }
    if (!fs.existsSync(exe())) {
      const zip = path.join(dir(), 'whisper.zip')
      await fetchFile(PROGRAM.url, PROGRAM.sha, zip, step)
      // tar z Windows rozpakowuje też .zip
      const r = spawnSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', dir()], { windowsHide: true })
      await fs.promises.rm(zip, { force: true })
      if (r.status !== 0 || !fs.existsSync(exe())) throw new Error('nie udało się rozpakować programu')
    }
    if (!fs.existsSync(modelFile(m))) await fetchFile(HF + MODELS[m].file, MODELS[m].sha, modelFile(m), step)
    return { ok: true }
  } catch (e) {
    return { error: (e as Error).name === 'AbortError' ? 'Pobieranie przerwane.' : 'Nie udało się pobrać: ' + (e as Error).message }
  } finally { abort = null }
}
export const whisperCancel = () => abort?.abort()

/* ---------- program w tle ---------- */
let proc: ChildProcess | null = null, port = 0, ready = '', starting: Promise<string> | null = null, turn = 0
const freePort = () => new Promise<number>((res, rej) => {
  const s = net.createServer()
  s.on('error', rej)
  s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => res(p)) })
})
// Połowa rdzeni, najwyżej 6 — reszta zostaje dla rzutnika i transmisji.
const threads = () => Math.max(2, Math.min(6, Math.floor(os.cpus().length / 2)))

// Po nagłym zamknięciu aplikacji (zawieszenie, Menedżer zadań) program zostałby w tle — następny start go kończy.
// Numer procesu mógł dostać już kto inny, więc najpierw sprawdzamy, że to nadal whisper-server.
const pidFile = () => path.join(dir(), 'serwer.pid')
function sweep() {
  try {
    const pid = parseInt(fs.readFileSync(pidFile(), 'utf8'), 10)
    fs.rmSync(pidFile(), { force: true })
    if (!pid) return
    const r = spawnSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tasklist.exe'), ['/FI', 'PID eq ' + pid, '/FI', 'IMAGENAME eq whisper-server.exe', '/NH', '/FO', 'CSV'], { windowsHide: true, encoding: 'utf8' })
    if (r.stdout?.includes('whisper-server.exe')) process.kill(pid)
  } catch { /* nie ma po czym sprzątać */ }
}

async function launch(m: WhisperModel): Promise<string> {
  if (!fs.existsSync(exe()) || !fs.existsSync(modelFile(m))) return 'Brak modelu rozpoznawania — pobierz go w ustawieniach.'
  const mine = ++turn
  sweep()
  port = await freePort()
  if (mine !== turn) return 'Zatrzymano.'
  const p = spawn(exe(), ['-m', modelFile(m), '-l', 'pl', '-t', String(threads()), '--host', '127.0.0.1', '--port', String(port), '-ng', '-nt', '-sns', '-nf', '-mc', '0'], { cwd: path.dirname(exe()), windowsHide: true, stdio: 'ignore' })
  proc = p
  let dead = false
  const gone = () => { dead = true; if (proc === p) { proc = null; ready = '' } }
  p.on('error', gone); p.on('exit', gone)
  if (p.pid) fs.promises.writeFile(pidFile(), String(p.pid)).catch(() => {})
  if (p.pid) try { os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* zostaje zwykły */ }
  // wczytanie modelu z dysku trwa kilka sekund
  for (let i = 0; i < 240 && !dead && mine === turn; i++) {
    try { await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1000) }); ready = m; usual = [[], []]; return '' } catch { await new Promise(r => setTimeout(r, 250)) }
  }
  if (mine !== turn) return 'Zatrzymano.'
  if (!dead) p.kill()
  return 'Program rozpoznawania nie uruchomił się.'
}
// '' — działa; inaczej opis błędu
export async function whisperStart(which: unknown): Promise<string> {
  const m = modelOf(which)
  if (ready === m && proc) return ''
  if (starting) await starting
  if (ready === m && proc) return ''
  whisperStop()
  starting = launch(m).catch(e => 'Program rozpoznawania nie uruchomił się: ' + e.message)
  try { return await starting } finally { starting = null }
}
export function whisperStop() { turn++; ready = ''; proc?.kill(); proc = null }

function wav(pcm: Buffer) {
  const h = Buffer.alloc(44)
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22)
  h.writeUInt32LE(16000, 24); h.writeUInt32LE(32000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([h, pcm])
}
// Przy samej grze model potrafi „zmyślać” długie zdania kilka sekund i przegapić wejście wokalu. Takie liczenie przerywamy: limit to
// dwukrotność typowego czasu na tym komputerze (przerwane podnosi limit, więc na wolnym sprzęcie sam się dopasuje).
// Krótkie i długie fragmenty osobno: na próbie idą na zmianę, a krótkie zaniżałyby limit długim.
let usual: number[][] = [[], []]
const limit = (u: number[]) => (u.length < 3 ? 15000 : Math.min(15000, Math.max(500, 2 * [...u].sort((a, b) => a - b)[u.length >> 1])))

// Fragment dźwięku (16 kHz, mono, 16 bitów) → tekst (pusty, gdy liczenie przerwano).
export async function whisperHear(pcm: Uint8Array): Promise<{ text?: string, cut?: boolean, ms?: number, error?: string }> {
  if (!ready || !proc) return { error: 'Rozpoznawanie nie działa.' }
  const t0 = Date.now(), form = new FormData(), size = pcm.length > 5 * 32000 ? 1 : 0
  const took = () => { usual[size] = [...usual[size].slice(-14), Date.now() - t0] }
  form.append('file', new Blob([new Uint8Array(wav(Buffer.from(pcm)))]), 'dzwiek.wav')
  form.append('response_format', 'json'); form.append('language', 'pl'); form.append('temperature', '0')
  // koder liczy tylko tyle, ile trwa fragment (50 kroków na sekundę), a nie zawsze 30 s — kilka razy szybciej. Zapas 100 kroków
  // jest potrzebny: bez niego model zapętla się na powtórzeniach (zmierzone na nagraniach pieśni).
  form.append('audio_ctx', String(Math.min(1500, Math.ceil(pcm.length / 32000 * 50) + 100)))
  try {
    const res = await fetch(`http://127.0.0.1:${port}/inference`, { method: 'POST', body: form, signal: AbortSignal.timeout(limit(usual[size])) })
    const r: any = await res.json()
    took()
    if (typeof r.text !== 'string') return { error: 'Rozpoznawanie: ' + (r.error || res.status) }
    return { text: r.text, ms: Date.now() - t0 }
  } catch (e) {
    if ((e as Error).name === 'TimeoutError' && proc && Date.now() - t0 < 14000) { took(); return { text: '', cut: true, ms: Date.now() - t0 } }
    return { error: 'Rozpoznawanie przerwane: ' + (e as Error).message }
  }
}
