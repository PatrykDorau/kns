import { app, BrowserWindow, ipcMain, screen, dialog, protocol, powerMonitor, powerSaveBlocker, shell, clipboard, safeStorage, session, desktopCapturer, webContents } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import crypto from 'node:crypto'
import http from 'node:http'
import { Readable } from 'node:stream'
import { execFile } from 'node:child_process'
import { readBible } from './bibleFile'
import { loginAgain, loginCancel, loginUrl, type LoginState } from './oauth'
import createGoogleDrive from './gdrive'
import { Atem } from './atem'
import { AtemUsb } from './atemUsb'
import createYouTube from './youtube'
import createYtPlayer from './ytPlayer'
import { createKidsOverlay } from './kidsOverlay'
import { Streamer, listDevices } from './streamer'
import { stopSysmon, sysUsage } from './sysmon'
import { recClose, recCloseAll, recDrives, recLocalDir, recOpen, recWrite } from './recorder'
import { createSession } from './liveSession'
import { createDebug } from './debug'
import { nativeAvailable, startWizja, stopWizja, wizjaKbps, wizjaKey, wizjaLive, wizjaOwe, wizjaReady, wizjaState } from './wizja'
import { checkProjector, openIProjection } from './projectorLink'
import { whisperCancel, whisperDownload, whisperHear, whisperInfo, whisperStart, whisperStop } from './whisper'
import CONFIG from './google-config'

const DEV_URL = process.env.VITE_DEV_SERVER_URL
// Dane zostają w dotychczasowym folderze niezależnie od nazwy programu — zmiana nazwy
// nie może „zgubić” pieśni, materiałów ani ustawień. (Testy podają własny folder przełącznikiem.)
if (!process.argv.some(arg => arg.startsWith('--user-data-dir'))) app.setPath('userData', path.join(app.getPath('appData'), 'rzutnik'))
const MEDIA = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif',
  '.webp': 'image/webp', '.bmp': 'image/bmp', '.svg': 'image/svg+xml', '.avif': 'image/avif',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska', '.ogv': 'video/ogg',
}
// podkład muzyczny na transmisji — tylko odtwarzanie (nie trafiają do Biblioteki)
const AUDIO = { '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.flac': 'audio/flac', '.opus': 'audio/ogg' }
const STORES = ['library', 'songs', 'settings', 'services', 'bible', 'bible2']
const SONG_EXT = new Set(['', '.txt', '.xml', '.json', '.pro', '.cho', '.chopro', '.crd'])
const REMOTE_PORT = 8765

let control = null
let output = null
let live = null // to, co aktualnie ma być na rzutniku
let kidsOverlay: ReturnType<typeof createKidsOverlay> | null = null // wezwania z Kids Club nad obrazem rzutnika (nie na streamie)
let waiting = false // rzutnik został odłączony — czekamy, aż wróci
let sleepBlock = null

protocol.registerSchemesAsPrivileged([
  { scheme: 'media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
])
// Film na rzutniku ma ruszyć z dźwiękiem bez klikania w tamto okno.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
// okno wizji (koder natywny) jest ukryte — bez tego Windows dostawałby je jako proces w tle (niższy priorytet procesora)
app.commandLine.appendSwitch('disable-renderer-backgrounding')

const userFile = name => path.join(app.getPath('userData'), name)
const debug = createDebug({ dir: () => app.getPath('userData') }) // dziennik i „Eksport debug” (Stream)
const mediaDir = () => userFile('media')
const inMediaDir = p => typeof p === 'string' && path.resolve(p).startsWith(mediaDir() + path.sep)

/* ---------- pliki z dysku: media://local/<ścieżka> ---------- */
// Obsługujemy nagłówek Range ręcznie — bez tego nie działa przewijanie filmów.
async function serveMedia(request) {
  const file = decodeURIComponent(new URL(request.url).pathname.slice(1))
  const type = MEDIA[path.extname(file).toLowerCase()] || AUDIO[path.extname(file).toLowerCase()]
  if (!type) return new Response(null, { status: 403 })
  let size
  try { size = (await fs.promises.stat(file)).size } catch { return new Response(null, { status: 404 }) }
  if (!size) return new Response(null, { status: 200, headers: { 'Content-Type': type, 'Access-Control-Allow-Origin': '*' } })

  let start = 0, end = size - 1, status = 200
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '')
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = +range[1]
      if (range[2]) end = Math.min(+range[2], size - 1)
    } else {
      start = Math.max(0, size - +range[2])
    }
    if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
    status = 206
  }
  // CORS: obraz i film z dysku trafiają na płótno studia (transmisja) — bez tego płótno jest „brudne” i nie da się go zakodować.
  // (media:// działa tylko w oknach aplikacji — strona kościoła w środku ma osobną sesję bez tego protokołu)
  const headers = { 'Content-Type': type, 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*' }
  if (status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${size}`
  return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })) as any, { status, headers })
}

async function uniquePath(dir, name) {
  await fs.promises.mkdir(dir, { recursive: true })
  const { name: base, ext } = path.parse(name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_'))
  for (let i = 1; ; i++) {
    const p = path.join(dir, (i === 1 ? base : `${base}-${i}`) + ext)
    if (!fs.existsSync(p)) return p
  }
}

// Zamienia wskazane ścieżki na elementy biblioteki. Z opcją „copy” plik trafia do folderu
// aplikacji, więc materiał nie znika po wyjęciu pendrive'a. PDF-y renderuje okno (strona = zdjęcie).
async function importFiles(paths, copy) {
  const result = []
  for (const p of Array.isArray(paths) ? paths : []) {
    if (typeof p !== 'string') continue
    const ext = path.extname(p).toLowerCase()
    const name = path.parse(p).name
    if (ext === '.pdf' || ext === '.pptx' || ext === '.ppt') {
      // Załącznik nabożeństwa (copy === 'all') kopiujemy w całości; zwykle PDF jest tylko źródłem stron.
      let file = p
      if (copy === 'all' && !inMediaDir(p)) { file = await uniquePath(mediaDir(), path.basename(p)); await fs.promises.copyFile(p, file) }
      result.push({ type: ext === '.pdf' ? 'pdf' : 'pptx', path: file, name })
      continue
    }
    const mime = MEDIA[ext]
    if (!mime) continue
    let file = p
    if (copy && !inMediaDir(p)) {
      file = await uniquePath(mediaDir(), path.basename(p))
      await fs.promises.copyFile(p, file)
    }
    result.push({ type: mime.split('/')[0], path: file, name })
  }
  return result
}

// Plik z „Materiałów” (baza kościoła) do folderu mediów — tylko adresy naszego projektu Supabase, do 500 MB.
const FETCH_HOST = 'igkjlgdpvgdeqfqctnnf.supabase.co'
async function fetchToMedia(url, name) {
  try {
    const u = new URL(String(url))
    if (u.protocol !== 'https:' || u.hostname !== FETCH_HOST) return { error: 'Niedozwolony adres pliku.' }
    const res = await fetch(u)
    if (!res.ok) return { error: 'Nie udało się pobrać pliku (' + res.status + ').' }
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length > 500 * 1048576) return { error: 'Plik jest za duży (ponad 500 MB).' }
    const file = await uniquePath(mediaDir(), path.basename(String(name || 'plik')))
    await fs.promises.writeFile(file, buf)
    return { path: file }
  } catch (err) { return { error: 'Nie udało się pobrać pliku: ' + err.message } }
}

async function saveImage(name, bytes) {
  const file = await uniquePath(mediaDir(), String(name) + '.png')
  await fs.promises.writeFile(file, Buffer.from(bytes))
  return { type: 'image', path: file, name: String(name) }
}

/* ---------- prezentacje PowerPoint (.pptx) → obrazy ---------- */
// Slajdy rysuje niewidoczne okno aplikacji (bez PowerPointa na komputerze); tutaj robimy każdemu
// zrzut i zapisujemy go jako zdjęcie w bibliotece.
let pptxJob = null
function convertPptx(file) {
  if (pptxJob) return Promise.resolve({ error: 'Inna prezentacja jest właśnie przetwarzana.' })
  return new Promise<any>(resolve => {
    const win = new BrowserWindow({ show: false, width: 960, height: 540, webPreferences: { ...webPreferences, offscreen: true } })
    const job: any = pptxJob = { file, name: path.parse(file).name, win, slides: [] }
    const timer = setTimeout(() => job.finish('Przetwarzanie prezentacji trwało zbyt długo.'), 300000)
    job.finish = error => {
      if (pptxJob !== job) return
      pptxJob = null
      clearTimeout(timer)
      if (!win.isDestroyed()) win.destroy()
      resolve(error ? { error, slides: job.slides } : { slides: job.slides })
    }
    win.webContents.on('render-process-gone', () => job.finish('Nie udało się przetworzyć prezentacji.'))
    // Samo okno jest małe (system przyciąłby większe do rozmiaru ekranu), ale strona w środku
    // „widzi” pełne 1920×1080 — tak jak w przeglądarce uruchomionej bez ekranu.
    // (ustawiane w preparePptxWindow, gdy strona jest już wczytana)
    load(win, 'pptx')
  })
}
async function preparePptxWindow() {
  const job = pptxJob
  if (!job) return null
  const dbg = job.win.webContents.debugger
  if (!dbg.isAttached()) dbg.attach('1.3')
  await dbg.sendCommand('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
  return fs.promises.readFile(job.file)
}
async function capturePptxSlide(index, count, rect) {
  const job = pptxJob
  if (!job) return
  const shot = await job.win.webContents.debugger.sendCommand('Page.captureScreenshot', { format: 'png', clip: { ...rect, scale: 1 }, captureBeyondViewport: true })
  job.slides.push(await saveImage(count > 1 ? `${job.name} – slajd ${index + 1}` : job.name, Buffer.from(shot.data, 'base64')))
  toControl('pptx:progress', { name: job.name, done: index + 1, count })
}

/* Prezentację najwierniej odtworzy program, w którym powstała. Kolejność prób:
   1. PowerPoint zainstalowany na komputerze — sam eksportuje slajdy do obrazów (dokładna kopia),
   2. LibreOffice — zamienia prezentację na PDF, a ten rozkładamy na strony jak każdy PDF,
   3. wbudowany czytnik (powyżej) — działa wszędzie, ale układ i kolory bywają przybliżone. */
const run = (cmd, args, timeout = 180000) => new Promise((resolve, reject) =>
  execFile(cmd, args, { windowsHide: true, timeout }, (err, stdout) => (err ? reject(err) : resolve(String(stdout)))))

const POWERPOINT_SCRIPT = `
param($src, $out)
$ErrorActionPreference = 'Stop'
$wasRunning = [bool](Get-Process POWERPNT -ErrorAction SilentlyContinue)
$app = New-Object -ComObject PowerPoint.Application
try {
  # ReadOnly = tak, Untitled = nie, WithWindow = nie (wartości MsoTriState: -1 / 0)
  $pres = $app.Presentations.Open($src, -1, 0, 0)
  $height = [int](1920 * $pres.PageSetup.SlideHeight / $pres.PageSetup.SlideWidth)
  $pres.Export($out, 'PNG', 1920, $height)
  $pres.Close()
} finally {
  # Nie zamykamy PowerPointa, jeśli użytkownik miał go otwartego przed importem.
  if (-not $wasRunning) { $app.Quit() }
  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($app) | Out-Null
}
`

async function pptxViaPowerPoint(file, name) {
  if (!(await regQuery('HKCR\\PowerPoint.Application'))) return null
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'kns-pptx-'))
  try {
    const script = path.join(dir, 'export.ps1')
    await fs.promises.writeFile(script, '\ufeff' + POWERPOINT_SCRIPT)
    const out = path.join(dir, 'slajdy')
    await run('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, file, out])
    // PowerPoint nazywa pliki w języku programu („Slajd1.PNG”, „Slide1.PNG”) — porządkujemy po numerze.
    const number = n => +(/(\d+)\.png$/i.exec(n)?.[1] || 0)
    const names = (await fs.promises.readdir(out)).filter(n => /\.png$/i.test(n)).sort((a, b) => number(a) - number(b))
    if (!names.length) return null
    const slides = []
    for (const [i, n] of names.entries()) {
      slides.push(await saveImage(names.length > 1 ? `${name} – slajd ${i + 1}` : name, await fs.promises.readFile(path.join(out, n))))
      toControl('pptx:progress', { name, done: i + 1, count: names.length })
    }
    return slides
  } finally {
    fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

async function pptxViaLibreOffice(file) {
  const soffice = [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean)
    .map(base => path.join(base, 'LibreOffice', 'program', 'soffice.exe')).find(p => fs.existsSync(p))
  if (!soffice) return null
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'kns-pptx-'))
  await run(soffice, ['--headless', '--convert-to', 'pdf', '--outdir', dir, file])
  const pdf = (await fs.promises.readdir(dir)).find(n => n.toLowerCase().endsWith('.pdf'))
  // Plik tymczasowy sprzątamy po czasie wystarczającym na rozłożenie PDF-a na strony.
  setTimeout(() => fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {}), 15 * 60000)
  return pdf ? path.join(dir, pdf) : null
}

async function convertPresentation(file) {
  const name = path.parse(file).name
  const slides = await pptxViaPowerPoint(file, name).catch(() => null)
  if (slides) return { slides, method: 'powerpoint' }
  const pdf = await pptxViaLibreOffice(file).catch(() => null)
  if (pdf) return { pdf, name, method: 'libreoffice' }
  if (!file.toLowerCase().endsWith('.pptx')) return { error: 'Starszy format .ppt da się wczytać tylko na komputerze z PowerPointem lub LibreOffice. Zapisz prezentację jako .pptx albo PDF.' }
  return { ...(await convertPptx(file)), method: 'builtin' }
}

/* ---------- dane aplikacji ---------- */
function loadStore(name) {
  if (!STORES.includes(name)) return null
  try {
    const data = JSON.parse(fs.readFileSync(userFile(name + '.json'), 'utf8'))
    if (name !== 'library') return data
    return data.map(it => (it.path && !/^https:\/\//.test(it.path) ? { ...it, missing: !fs.existsSync(it.path) } : it))
  } catch { return null }
}

// Zapis przez plik tymczasowy — przerwany zapis nie zostawi uszkodzonej biblioteki.
async function saveStore(name, data, dir = app.getPath('userData')) {
  if (!STORES.includes(name)) return
  const file = path.join(dir, name + '.json')
  await fs.promises.writeFile(file + '.tmp', JSON.stringify(data, null, 1))
  await fs.promises.rename(file + '.tmp', file)
}

/* ---------- import pieśni ---------- */
function decodeText(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf)
  // Stare polskie pliki tekstowe bywają w Windows-1250 zamiast UTF-8.
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf) } catch { return new TextDecoder('windows-1250').decode(buf) }
}

async function walk(dir, out) {
  for (const entry of await fs.promises.readdir(dir, { withFileTypes: true })) {
    if (out.length >= 20000) return
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) await walk(p, out)
    else if (entry.isFile()) out.push(p)
  }
}

async function pickSongFiles(folder) {
  const res = await dialog.showOpenDialog(control, folder
    ? { title: 'Wybierz folder z pieśniami', properties: ['openDirectory'] }
    : { title: 'Wybierz pliki z pieśniami', properties: ['openFile', 'multiSelections'] })
  if (res.canceled) return []
  let paths = res.filePaths
  if (folder) { paths = []; await walk(res.filePaths[0], paths) }
  const files = []
  for (const p of paths) {
    const ext = path.extname(p).toLowerCase()
    if (!SONG_EXT.has(ext)) continue
    try {
      const stat = await fs.promises.stat(p)
      if (stat.size > (ext === '.json' ? 100 : 3) * 1024 * 1024) continue
      files.push({ name: path.basename(p), content: decodeText(await fs.promises.readFile(p)) })
    } catch { /* plik nie do odczytania — pomijamy */ }
  }
  return files
}

/* ---------- kopia zapasowa ---------- */
async function mapPaths(library, settings, fn, services = []) {
  for (const s of services) for (const f of s.files || []) f.path = await fn(f.path)
  for (const it of library) {
    delete it.missing
    if (it.path) it.path = await fn(it.path)
    if (it.bgImage) it.bgImage = await fn(it.bgImage)
  }
  if (settings.songStyle?.bgImage) settings.songStyle.bgImage = await fn(settings.songStyle.bgImage)
}

async function exportBackup() {
  const res = await dialog.showOpenDialog(control, { title: 'Wybierz miejsce na kopię', properties: ['openDirectory', 'createDirectory'] })
  if (res.canceled) return {}
  const dir = await uniquePath(res.filePaths[0], 'NaSkale-kopia-' + new Date().toISOString().slice(0, 10))
  await fs.promises.mkdir(dir, { recursive: true })
  const library = loadStore('library') || []
  const settings = loadStore('settings') || {}
  const services = loadStore('services') || []
  const copied = new Map()
  await mapPaths(library, settings, async p => {
    if (!fs.existsSync(p)) return p
    if (!copied.has(p)) {
      const dest = await uniquePath(path.join(dir, 'media'), path.basename(p))
      await fs.promises.copyFile(p, dest)
      copied.set(p, 'media/' + path.basename(dest))
    }
    return copied.get(p)
  }, services)
  await saveStore('services', services, dir)
  await saveStore('library', library, dir)
  await saveStore('settings', settings, dir)
  await saveStore('songs', loadStore('songs') || [], dir)
  return { dir }
}

async function importBackup() {
  const res = await dialog.showOpenDialog(control, { title: 'Wybierz folder z kopią (NaSkale-kopia-… lub Rzutnik-kopia-…)', properties: ['openDirectory'] })
  if (res.canceled) return {}
  const dir = res.filePaths[0]
  const read = name => JSON.parse(fs.readFileSync(path.join(dir, name + '.json'), 'utf8'))
  let library, settings, songs
  try { library = read('library'); settings = read('settings'); songs = read('songs') } catch { return { error: 'W tym folderze nie ma kopii biblioteki aplikacji.' } }
  let services = []
  try { services = read('services') } catch { /* starsza kopia bez nabożeństw */ }
  const answer = await dialog.showMessageBox(control, {
    type: 'warning', buttons: ['Wczytaj kopię', 'Anuluj'], defaultId: 1, cancelId: 1,
    message: 'Wczytać kopię?', detail: 'Obecne materiały, pieśni i ustawienia zostaną zastąpione zawartością kopii.',
  })
  if (answer.response !== 0) return {}
  await mapPaths(library, settings, async p => {
    if (!p.startsWith('media/')) return p
    const dest = await uniquePath(mediaDir(), path.basename(p))
    await fs.promises.copyFile(path.join(dir, p), dest)
    return dest
  }, services)
  await saveStore('services', services)
  await saveStore('library', library)
  await saveStore('settings', settings)
  await saveStore('songs', songs)
  return { ok: true }
}

/* ---------- nabożeństwo jako folder (przenoszenie między komputerami) ---------- */
async function exportService(payload) {
  const res = await dialog.showOpenDialog(control, { title: 'Wybierz miejsce na folder nabożeństwa', properties: ['openDirectory', 'createDirectory'] })
  if (res.canceled) return {}
  const dir = await uniquePath(res.filePaths[0], 'Nabozenstwo-' + (payload.service.date || 'bez-daty'))
  await fs.promises.mkdir(dir, { recursive: true })
  for (const f of payload.service.files || []) {
    if (!fs.existsSync(f.path)) continue
    const dest = await uniquePath(path.join(dir, 'pliki'), path.basename(f.path))
    await fs.promises.copyFile(f.path, dest)
    f.path = 'pliki/' + path.basename(dest)
  }
  await fs.promises.writeFile(path.join(dir, 'nabozenstwo.json'), JSON.stringify(payload, null, 1))
  return { dir }
}

async function importService() {
  const res = await dialog.showOpenDialog(control, { title: 'Wybierz folder nabożeństwa (Nabozenstwo-…)', properties: ['openDirectory'] })
  if (res.canceled) return {}
  const dir = res.filePaths[0]
  let payload
  try { payload = JSON.parse(fs.readFileSync(path.join(dir, 'nabozenstwo.json'), 'utf8')) } catch { return { error: 'W tym folderze nie ma nabożeństwa.' } }
  const files = []
  for (const f of payload.service?.files || []) {
    if (typeof f.path !== 'string' || !f.path.startsWith('pliki/')) continue
    const src = path.join(dir, 'pliki', path.basename(f.path))
    if (!fs.existsSync(src)) continue
    const dest = await uniquePath(mediaDir(), path.basename(src))
    await fs.promises.copyFile(src, dest)
    files.push({ ...f, path: dest })
  }
  payload.service = { ...payload.service, files }
  return { payload }
}

/* ---------- folder wspólny z nabożeństwami ---------- */
// Folder aplikacji (np. „Aplikacja KNS Nabo” na Dysku Google):
//   nabozenstwa/<data> <tytuł kazania> (<id>)/nabozenstwo.json + pliki/
//   piesni/baza-piesni.json
// — jeden podfolder na nabożeństwo, nazwany datą, żeby dało się go rozpoznać także w Eksploratorze.
const sharedBase = dir => path.join(dir, 'nabozenstwa')
const safeId = id => typeof id === 'string' && /^[a-z0-9]{4,20}$/i.test(id)
const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
function serviceFolderName(svc) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(svc.date || '') ? svc.date : 'bez-daty'
  const title = String(svc.sermonTitle || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 50).replace(/[. ]+$/, '')
  return date + (title ? ' ' + title : '') + ' (' + svc.id + ')'
}
// Folder nabożeństwa rozpoznajemy po identyfikatorze na końcu nazwy (sama nazwa zmienia się z datą i tytułem).
async function findServiceFolder(base, id) {
  let names = []
  try { names = await fs.promises.readdir(base) } catch { /* brak folderu bazowego */ }
  const name = names.find(n => n === id || n.endsWith('(' + id + ')'))
  return name ? path.join(base, name) : null
}

async function sharedRead(dir) {
  if (typeof dir !== 'string' || !fs.existsSync(dir)) return { error: 'Folder wspólny jest teraz niedostępny.' }
  const list = []
  let names = []
  try { names = await fs.promises.readdir(sharedBase(dir)) } catch { /* jeszcze nic tu nie zapisano */ }
  for (const name of names) {
    try {
      const folder = path.join(sharedBase(dir), name)
      const payload = JSON.parse(await fs.promises.readFile(path.join(folder, 'nabozenstwo.json'), 'utf8'))
      if (!safeId(payload.service?.id)) continue
      payload.service.files = (payload.service.files || [])
        .filter(f => typeof f.path === 'string' && f.path.startsWith('pliki/'))
        .map(f => ({ ...f, path: path.join(folder, 'pliki', path.basename(f.path)) }))
      list.push(payload)
    } catch { /* folder w trakcie synchronizacji albo nie nasz — pomijamy */ }
  }
  return { list }
}

async function sharedWrite(dir, payload) {
  const svc = payload?.service
  if (typeof dir !== 'string' || !fs.existsSync(dir)) return { error: 'Folder wspólny jest teraz niedostępny — zmiany zostaną wysłane później.' }
  if (!safeId(svc?.id)) return { error: 'Nieprawidłowe nabożeństwo.' }
  const base = sharedBase(dir)
  await fs.promises.mkdir(base, { recursive: true })
  const wanted = path.join(base, serviceFolderName(svc))
  let folder = await findServiceFolder(base, svc.id)
  const oldFilesDir = folder ? path.join(folder, 'pliki') : null
  // Zmiana daty lub tytułu = zmiana nazwy folderu. Gdy jest akurat zajęty, zostaje stara nazwa do następnego zapisu.
  if (folder && !samePath(folder, wanted)) { try { await fs.promises.rename(folder, wanted); folder = wanted } catch { /* spróbujemy przy kolejnym zapisie */ } }
  folder = folder || wanted
  const filesDir = path.join(folder, 'pliki')
  await fs.promises.mkdir(filesDir, { recursive: true })
  const files = []
  const kept = []
  for (const f of svc.files || []) {
    let p = f.path
    if (typeof p !== 'string') continue
    // Załącznik znany pod ścieżką sprzed zmiany nazwy folderu leży teraz w nowym.
    if (oldFilesDir && samePath(path.dirname(p), oldFilesDir)) p = path.join(filesDir, path.basename(p))
    // Załącznik spoza folderu nabożeństwa jest do niego kopiowany.
    if (!samePath(path.dirname(p), filesDir)) {
      if (!fs.existsSync(p)) continue
      const dest = await uniquePath(filesDir, path.basename(p))
      await fs.promises.copyFile(p, dest)
      p = dest
    }
    files.push({ key: f.key, path: p })
    kept.push({ ...f, path: 'pliki/' + path.basename(p) })
  }
  for (const name of await fs.promises.readdir(filesDir)) {
    if (!files.some(f => path.basename(f.path).toLowerCase() === name.toLowerCase())) await fs.promises.rm(path.join(filesDir, name), { force: true })
  }
  const file = path.join(folder, 'nabozenstwo.json')
  await fs.promises.writeFile(file + '.tmp', JSON.stringify({ ...payload, service: { ...svc, files: kept } }, null, 1))
  await fs.promises.rename(file + '.tmp', file)
  return { files }
}

// Wspólna baza pieśni: jeden plik obok folderów nabożeństw.
const songsFile = dir => path.join(dir, 'piesni', 'baza-piesni.json')
async function sharedSongsRead(dir, knownMtime) {
  if (typeof dir !== 'string' || !fs.existsSync(dir)) return { error: 'Folder wspólny jest teraz niedostępny.' }
  try {
    const mtime = (await fs.promises.stat(songsFile(dir))).mtimeMs
    // Plik nietknięty od ostatniego razu — nie ma po co czytać kilku megabajtów.
    if (knownMtime && mtime === knownMtime) return { unchanged: true, mtime }
    return { ...JSON.parse(await fs.promises.readFile(songsFile(dir), 'utf8')), mtime }
  } catch (e) {
    return e.code === 'ENOENT' ? { songs: [], deleted: {}, mtime: 0 } : { error: 'Nie udało się odczytać wspólnej bazy pieśni.' }
  }
}
async function sharedSongsWrite(dir, data) {
  if (typeof dir !== 'string' || !fs.existsSync(dir)) return { error: 'Folder wspólny jest teraz niedostępny.' }
  await fs.promises.mkdir(path.dirname(songsFile(dir)), { recursive: true })
  const file = songsFile(dir)
  await fs.promises.writeFile(file + '.tmp', JSON.stringify(data))
  await fs.promises.rename(file + '.tmp', file)
  return { mtime: (await fs.promises.stat(file)).mtimeMs }
}

// Folder aplikacji to ten, który ma podfoldery „nabozenstwa” i „piesni” (albo nazywa się „Aplikacja KNS Nabo”).
const APP_FOLDER = 'Aplikacja KNS Nabo'
const hasAppData = dir => ['nabozenstwa', 'piesni'].every(sub => fs.existsSync(path.join(dir, sub)))

// Podpowiedź na start: szuka folderu „Aplikacja KNS Nabo” na dyskach Google Drive zamontowanych
// w systemie (także skrótu do udostępnionego folderu). Tylko po nazwie — same podfoldery
// „nabozenstwa” i „piesni” nie wystarczą, bo mają je też stare foldery testowe.
async function suggestShared() {
  const roots = []
  for (const letter of 'DEFGHIJKLMNOPQRSTUVWXYZ') {
    const drive = letter + ':\\'
    if (fs.existsSync(path.join(drive, '.shortcut-targets-by-id'))) roots.push(path.join(drive, 'Mój dysk'), path.join(drive, 'My Drive'))
  }
  const home = os.homedir()
  roots.push(path.join(home, 'Mój dysk'), path.join(home, 'My Drive'), path.join(home, 'Google Drive'), path.join(home, 'Google Drive', 'My Drive'))
  const found = []
  for (const root of roots) {
    let names = []
    try { names = (await fs.promises.readdir(root, { withFileTypes: true })).filter(e => e.isDirectory()).map(e => e.name).slice(0, 500) } catch { continue }
    for (const name of names) {
      const dir = path.join(root, name)
      if (name.toLowerCase() === APP_FOLDER.toLowerCase() && !found.includes(dir)) found.push(dir)
    }
  }
  return found
}

async function sharedRemove(dir, id) {
  if (typeof dir !== 'string' || !safeId(id)) return
  const folder = await findServiceFolder(sharedBase(dir), id)
  if (folder) await fs.promises.rm(folder, { recursive: true, force: true })
}

/* ---------- czyje to konto: Dysk Google / OneDrive ---------- */
// Dysk Google na komputer zapisuje zalogowane konto w swojej lokalnej bazie (wpis „driveway_account”).
// Czytamy plik wprost, bez otwierania bazy, więc nie wchodzimy w drogę działającemu programowi.
async function googleDriveEmails() {
  const base = path.join(process.env.LOCALAPPDATA || '', 'Google', 'DriveFS')
  const emails = []
  let accounts = []
  try { accounts = (await fs.promises.readdir(base)).filter(name => /^\d{6,}$/.test(name)) } catch { return emails }
  for (const account of accounts) {
    for (const name of ['metadata_sqlite_db-wal', 'metadata_sqlite_db']) {
      let text
      try { text = (await fs.promises.readFile(path.join(base, account, name))).toString('latin1') } catch { continue }
      const m = /driveway_account[^@]{0,600}?([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,})/.exec(text)
      if (!m) continue
      // W zapisie adres poprzedzają znacznik „B” i bajt z długością — bierzemy dokładnie tyle znaków,
      // bo sąsiednie bajty potrafią wyglądać jak litery i przyklejać się do adresu.
      const at = m.index + m[0].length - m[1].length
      let email = m[1]
      if (text[at - 2] === 'B' && text.charCodeAt(at - 1) >= 6) email = text.substr(at, text.charCodeAt(at - 1))
      else if (text[at - 1] === 'B' && m[1].charCodeAt(0) >= 6) email = text.substr(at + 1, m[1].charCodeAt(0))
      if (!/^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/.test(email)) email = m[1]
      if (!emails.includes(email)) emails.push(email)
      break
    }
  }
  return emails
}

const regQuery = key => new Promise<string>(resolve => execFile('reg', ['query', key], { windowsHide: true }, (err, out) => resolve(err ? '' : out)))
async function oneDriveAccount(dir) {
  for (const kind of ['Personal', 'Business1', 'Business2']) {
    const out = await regQuery('HKCU\\Software\\Microsoft\\OneDrive\\Accounts\\' + kind)
    const folder = /UserFolder\s+REG_SZ\s+(.+)/.exec(out)?.[1].trim()
    const email = /UserEmail\s+REG_SZ\s+(.+)/.exec(out)?.[1].trim()
    if (folder && email && (path.resolve(dir) + path.sep).toLowerCase().startsWith((path.resolve(folder) + path.sep).toLowerCase())) return email
  }
  return null
}

async function sharedAccount(dir) {
  if (typeof dir !== 'string' || !dir) return null
  try {
    // Dysk Google montowany jako litera dysku ma w korzeniu ukryty folder skrótów.
    if (fs.existsSync(path.join(path.parse(path.resolve(dir)).root, '.shortcut-targets-by-id'))) {
      const emails = await googleDriveEmails()
      if (emails.length) return { provider: 'Dysk Google', email: emails.join(' / ') }
    }
    const email = await oneDriveAccount(dir)
    if (email) return { provider: 'OneDrive', email }
  } catch { /* nie udało się ustalić — trudno, to tylko informacja */ }
  return null
}

/* ---------- sygnały dla kamerzysty (stream) ---------- */
// Telefon kamerzysty otwiera stronę z tego komputera (ta sama sieć Wi-Fi) i ze słuchawką w uchu
// dostaje sygnał dźwiękowy, gdy operator streamu oznaczy go jako „na wizji”, „przygotuj się” lub „poza wizją”.
const CUE_PORT = 8766
const LYRICS_PORT = 8767
let cue = null
const CUE_PAGE = "<!doctype html><html lang=\"pl\"><head><meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width,initial-scale=1,user-scalable=no\"><title>Sygnał dla kamery</title><style>\nhtml,body{margin:0;height:100%}\nbody{font:600 20px system-ui,sans-serif;color:#fff;background:#14161a;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;text-align:center;padding:20px;box-sizing:border-box;transition:background .15s}\nbody.live{background:#d92c22}body.ready{background:#c98a00}body.off{background:#14161a}\n#big{font-size:13vw;font-weight:900;letter-spacing:.02em;line-height:1.05}\n#net{font-size:15px;opacity:.75;min-height:1.3em}\nbutton{font:inherit;font-size:22px;padding:18px 26px;border:0;border-radius:16px;background:#fff;color:#14161a}\n</style></head><body class=\"off\">\n<div id=\"big\">POZA WIZJĄ</div>\n<button id=\"start\">Dotknij, aby włączyć dźwięk</button>\n<div id=\"net\">Łączenie…</div>\n<script>\nconst TEXT = { live: 'NA WIZJI', ready: 'PRZYGOTUJ SIĘ', off: 'POZA WIZJĄ' }\n// Sygnały: na wizji — dwa wysokie krótkie; przygotuj się — jeden średni; poza wizją — jeden niski długi.\nconst TONES = { live: [[880, 0, .14], [880, .22, .14]], ready: [[660, 0, .28]], off: [[330, 0, .55]] }\nconst BUZZ = { live: [120, 80, 120], ready: [250], off: [500] }\nlet audio = null, first = true\nfunction beep(freq, at, len) {\n  const osc = audio.createOscillator(), gain = audio.createGain()\n  osc.frequency.value = freq\n  gain.gain.setValueAtTime(.0001, audio.currentTime + at)\n  gain.gain.exponentialRampToValueAtTime(.6, audio.currentTime + at + .02)\n  gain.gain.exponentialRampToValueAtTime(.0001, audio.currentTime + at + len)\n  osc.connect(gain).connect(audio.destination)\n  osc.start(audio.currentTime + at); osc.stop(audio.currentTime + at + len + .05)\n}\nfunction signal(state) {\n  if (audio) { audio.resume(); for (const t of TONES[state] || []) beep(...t) }\n  if (navigator.vibrate) navigator.vibrate(BUZZ[state] || 0)\n}\nfunction show(state) { document.body.className = state; big.textContent = TEXT[state] || '' }\nasync function keepAwake() { try { await navigator.wakeLock?.request('screen') } catch {} }\nstart.onclick = () => {\n  audio = new (window.AudioContext || window.webkitAudioContext)()\n  beep(660, 0, .12)\n  start.remove()\n  keepAwake()\n}\ndocument.addEventListener('visibilitychange', () => { if (!document.hidden) keepAwake() })\nconst base = location.pathname.replace(/\\/$/, '')\nconst es = new EventSource(base + '/events')\nes.onopen = () => { net.textContent = 'Połączono z komputerem'; first = true }\nes.onerror = () => { net.textContent = 'Brak połączenia — próbuję ponownie…' }\nes.onmessage = e => {\n  const s = JSON.parse(e.data)\n  show(s.state)\n  // Pierwsza wiadomość po połączeniu to tylko bieżący stan — bez sygnału.\n  if (!first) signal(s.state)\n  first = false\n}\n</script></body></html>"
const cueNotify = () => toControl('cue:clients', cue ? cue.clients.size : 0)

// Ten sam sygnał idzie też przez internet (ntfy.sh) do ekranu „Kamera” w aplikacji na telefon —
// działa w każdej sieci. Telefon potwierdza odebrany sygnał na temacie „…-ok”, więc widać, ile telefonów go ma.
// KNS_CUE_BASE: tylko do testów automatycznych (podstawiony serwer zamiast ntfy.sh).
const CUE_TOPIC = CONFIG.cueTopic || ''
const CUE_RELAY = (process.env.KNS_CUE_BASE || 'https://ntfy.sh') + '/' + CUE_TOPIC
let relay = null // { ctrl, last: id ostatniego sygnału, phones: Map telefon → id ostatnio potwierdzonego sygnału }
// phones — telefony z otwartym ekranem „Kamera”, got — ile z nich potwierdziło ostatni sygnał.
const relayNotify = (error = '') => toControl('cue:remote', {
  phones: relay ? relay.phones.size : 0,
  got: relay ? [...relay.phones.values()].filter(id => id === relay.last).length : 0,
  error,
})
async function relayCue(state, quiet = false) {
  if (!CUE_TOPIC) return
  try {
    // Treść czytelna dla człowieka, stan w tagach — aplikacja ntfy na telefonie (działa też przy zablokowanym
    // ekranie) pokazuje ją jako powiadomienie o priorytecie zależnym od stanu; ciche zmiany — bez dźwięku.
    const text = { live: 'NA WIZJI', ready: 'PRZYGOTUJ SIĘ', off: 'POZA WIZJĄ' }[state]
    const priority = quiet ? '1' : { live: '5', ready: '4', off: '3' }[state]
    const res = await fetch(CUE_RELAY, { method: 'POST', headers: { Title: 'Kamera', Priority: priority, Tags: quiet ? state + ',quiet' : state }, body: text })
    if (!res.ok) throw new Error(String(res.status))
    const { id } = await res.json()
    if (relay) relay.last = id
    relayNotify()
    relayQuota()
  } catch {
    relayNotify('Sygnał nie poszedł przez internet — sprawdź połączenie komputera.')
  }
}
// Ile wiadomości wysłano dziś przez ntfy z tego łącza internetowego i jaki jest limit (darmowe konto: 250 dziennie).
// Liczą się sygnały z komputera i potwierdzenia z telefonów w tej samej sieci.
let quotaTimer = null
function relayQuota() {
  clearTimeout(quotaTimer)
  quotaTimer = setTimeout(async () => {
    try {
      const res = await (await fetch((process.env.KNS_CUE_BASE || 'https://ntfy.sh') + '/v1/account')).json()
      toControl('cue:quota', { used: res.stats?.messages ?? null, limit: res.limits?.messages ?? null, left: res.stats?.messages_remaining ?? null })
    } catch { /* bez internetu — zostaje poprzednia wartość */ }
  }, 1500)
}
function watchRelay(on) {
  relay?.ctrl.abort()
  relay = null
  if (!on || !CUE_TOPIC) return
  const ctrl = new AbortController()
  relay = { ctrl, last: '', phones: new Map() }
  relayQuota()
  const take = line => {
    try {
      const msg = JSON.parse(line)
      if (msg.event !== 'message' || !relay) return
      const ack = JSON.parse(msg.message)
      if (!ack.phone) return
      if (ack.bye) relay.phones.delete(ack.phone)
      else relay.phones.set(ack.phone, ack.id)
      relayNotify()
    } catch { /* nie nasza wiadomość */ }
  }
  ;(async () => {
    while (!ctrl.signal.aborted) {
      try {
        const res = await fetch(CUE_RELAY + '-ok/json', { signal: ctrl.signal })
        let buf = ''
        for await (const chunk of res.body as any) {
          buf += Buffer.from(chunk).toString()
          let at
          while ((at = buf.indexOf('\n')) >= 0) { take(buf.slice(0, at)); buf = buf.slice(at + 1) }
        }
      } catch { /* zerwane połączenie — ponawiamy */ }
      if (!ctrl.signal.aborted) await new Promise(r => setTimeout(r, 3000))
    }
  })()
}
function cueHandler(req, res) {
  const [, token, part] = req.url.split('?')[0].split('/')
  if (!cue || token !== cue.token) { res.writeHead(404).end(); return }
  if (req.method === 'GET' && !part) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(CUE_PAGE); return }
  if (req.method === 'GET' && part === 'events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })
    res.write('data: ' + JSON.stringify({ state: cue.state }) + '\n\n')
    const clients = cue.clients
    clients.add(res)
    cueNotify()
    req.on('close', () => { clients.delete(res); cueNotify() })
    return
  }
  res.writeHead(404).end()
}
// way: 'all' — klawisz operatora; samoczynne z ATEM osobno: 'local' (telefony w tej sieci) i 'net' (ntfy, ma dzienny limit)
function sendCue(state, way = 'all') {
  if (!['live', 'ready', 'off'].includes(state)) return 0
  if (way !== 'local') relayCue(state)
  if (way === 'net') return 0
  if (!cue) return 0
  cue.state = state
  for (const res of cue.clients) res.write('data: ' + JSON.stringify({ state }) + '\n\n')
  return cue.clients.size
}
function setCue(on, token, announce = true) {
  // Włączenie i wyłączenie przez operatora ustawia telefony na „poza wizją” bez sygnału dźwiękowego.
  // announce=false — samo otwarcie Streamu (sygnały już były włączone): nic nie wysyłamy, żeby w ntfy
  // nie pojawiały się „poza wizją” bez powodu.
  const wasOn = !!relay
  watchRelay(on && !!token)
  if (announce && on && token) relayCue('off', true)
  else if (announce && wasOn) relayCue('off', true)
  return new Promise(resolve => {
    if (cue) {
      clearInterval(cue.beat)
      for (const res of cue.clients) res.end()
      cue.server.close()
      cue.server.closeAllConnections?.()
      cue = null
      cueNotify()
    }
    if (!on || typeof token !== 'string' || !token) return resolve({})
    const server = http.createServer(cueHandler)
    // Bez lokalnej strony (zajęty port) sygnały i tak idą przez internet.
    server.once('error', (e: any) => resolve({ error: e.code === 'EADDRINUSE' ? `Strona w sieci lokalnej nie działa: port ${CUE_PORT} jest zajęty przez inny program.` : e.message }))
    server.listen(CUE_PORT, () => {
      // Co kilkanaście sekund pusty znak, żeby sieć nie uznała połączenia za martwe.
      const beat = setInterval(() => { for (const res of cue?.clients || []) res.write(': \n\n') }, 15000)
      cue = { server, token, clients: new Set(), state: 'off', beat }
      resolve({ url: `http://${lanAddress()}:${CUE_PORT}/${token}` })
    })
  })
}

/* ---------- pilot w telefonie ---------- */
let remote = null
let remoteState = { title: '' }
const REMOTE_PAGE = `<!doctype html><html lang="pl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no"><title>Kościół Na Skale — pilot</title><style>
body{margin:0;background:#1a1a1a;color:#f4eee6;font:17px system-ui,sans-serif;display:flex;flex-direction:column;height:100dvh;padding:16px;box-sizing:border-box;gap:12px}
#t{min-height:3em;text-align:center;color:#8f98a8;display:grid;place-items:center}
.row{flex:1;display:grid;grid-template-columns:1fr 1fr;gap:12px}
button{font:inherit;font-size:22px;font-weight:700;border:0;border-radius:18px;color:#fff;background:#262220;touch-action:manipulation}
button:active{filter:brightness(1.4)}#n{background:#e8a33d}#h{flex:none;padding:18px}
</style></head><body><div id="t">Łączenie…</div>
<div class="row"><button id="p">‹ Wstecz</button><button id="n">Dalej ›</button></div><button id="h">Ukryj obraz</button>
<script>
const base = location.pathname.replace(/\\/$/, '')
const cmd = c => fetch(base + '/cmd/' + c, { method: 'POST' }).then(tick)
const tick = () => fetch(base + '/state').then(r => r.json()).then(s => { t.textContent = s.title }).catch(() => { t.textContent = 'Brak połączenia z komputerem' })
p.onclick = () => cmd('prev'); n.onclick = () => cmd('next'); h.onclick = () => cmd('hide')
setInterval(tick, 1500); tick()
</script></body></html>`

function remoteHandler(req, res) {
  const [, token, a, b] = req.url.split('?')[0].split('/')
  if (!remote || token !== remote.token) { res.writeHead(404).end(); return }
  if (req.method === 'GET' && !a) res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(REMOTE_PAGE)
  else if (req.method === 'GET' && a === 'state') res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(remoteState))
  else if (req.method === 'POST' && a === 'cmd' && ['next', 'prev', 'hide'].includes(b)) { toControl('remote:cmd', b); res.writeHead(204).end() }
  else res.writeHead(404).end()
}

function lanAddress() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list) if (a.family === 'IPv4' && !a.internal) return a.address
  }
  return 'localhost'
}

function setRemote(on, token) {
  return new Promise(resolve => {
    if (remote) { remote.server.close(); remote = null }
    if (!on || typeof token !== 'string' || !token) return resolve({})
    const server = http.createServer(remoteHandler)
    server.once('error', (e: any) => resolve({ error: e.code === 'EADDRINUSE' ? `Port ${REMOTE_PORT} jest zajęty przez inny program.` : e.message }))
    server.listen(REMOTE_PORT, () => {
      remote = { server, token }
      resolve({ url: `http://${lanAddress()}:${REMOTE_PORT}/${token}` })
    })
  })
}

/* ---------- napisy pieśni dla OBS (przezroczyste tło) ---------- */
// Strona http://localhost:8767/napisy — w OBS źródło „Przeglądarka” (1920×1080) nałożone na kamerę. Pokazuje bieżącą
// zwrotkę pieśni z rzutnika (bez tła), znika przy „Ukryj” i gdy na rzutniku nie ma pieśni.
// Parametry adresu: ?pozycja=dol|srodek|gora&rozmiar=6 (wysokość liter w % ekranu)&pasek=1 (półprzezroczysty pasek pod tekstem).
let lyrics = null
let lyricsBlank = false
const LYRICS_PAGE = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Napisy — Kościół Na Skale</title><style>
html,body{margin:0;height:100%;background:transparent;overflow:hidden}
body{display:flex;flex-direction:column;align-items:center;justify-content:var(--v,flex-end);padding:4vh 5vw 7vh;box-sizing:border-box}
#t{max-width:90vw;color:#fff;font:700 var(--s,6vh)/1.25 "Segoe UI",system-ui,sans-serif;text-align:center;white-space:pre-line;
  text-shadow:0 0 .12em rgba(0,0,0,.9),0 .05em .3em rgba(0,0,0,.85),0 .1em .6em rgba(0,0,0,.6);transition:opacity .35s;opacity:0}
#t.bar{background:rgba(0,0,0,.55);padding:.25em .6em;border-radius:.25em}
#t.on{opacity:1}
</style></head><body><div id="t"></div><script>
const q = new URLSearchParams(location.search), t = document.getElementById('t')
document.body.style.setProperty('--v', { gora: 'flex-start', srodek: 'center' }[q.get('pozycja')] || 'flex-end')
document.body.style.setProperty('--s', (parseFloat(q.get('rozmiar')) || 6) + 'vh')
if (q.get('pasek') === '1') t.classList.add('bar')
let last = ''
function set(text) {
  if (text === last) return
  last = text
  t.classList.remove('on')
  setTimeout(() => { t.textContent = text; if (text) t.classList.add('on') }, text && t.textContent ? 200 : 0)
}
const es = new EventSource('/napisy/events')
es.onmessage = e => set(JSON.parse(e.data).text || '')
es.onerror = () => set('')
</script></body></html>`
const lyricsText = () => (!lyricsBlank && live?.type === 'text' && live.song ? String(live.text || '') : '')
function lyricsPush() {
  if (!lyrics) return
  const data = 'data: ' + JSON.stringify({ text: lyricsText() }) + '\n\n'
  for (const res of lyrics.clients) res.write(data)
}
function lyricsHandler(req, res) {
  const url = req.url.split('?')[0]
  if (req.method === 'GET' && (url === '/napisy' || url === '/napisy/')) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(LYRICS_PAGE); return }
  if (req.method === 'GET' && url === '/napisy/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })
    res.write('data: ' + JSON.stringify({ text: lyricsText() }) + '\n\n')
    lyrics.clients.add(res)
    req.on('close', () => lyrics?.clients.delete(res))
    return
  }
  res.writeHead(404).end()
}
function setLyrics(on) {
  return new Promise(resolve => {
    if (lyrics) { clearInterval(lyrics.beat); for (const r of lyrics.clients) r.end(); lyrics.server.close(); lyrics.server.closeAllConnections?.(); lyrics = null }
    if (!on) return resolve({})
    const server = http.createServer(lyricsHandler)
    server.once('error', (e: any) => resolve({ error: e.code === 'EADDRINUSE' ? `port ${LYRICS_PORT} jest zajęty przez inny program.` : e.message }))
    server.listen(LYRICS_PORT, () => {
      const beat = setInterval(() => { for (const r of lyrics?.clients || []) r.write(': \n\n') }, 15000)
      lyrics = { server, clients: new Set(), beat }
      resolve({ url: `http://localhost:${LYRICS_PORT}/napisy`, lan: `http://${lanAddress()}:${LYRICS_PORT}/napisy` })
    })
  })
}

/* ---------- okna ---------- */
function load(win, hash?) {
  if (DEV_URL) win.loadURL(DEV_URL + (hash ? '#' + hash : ''))
  else win.loadFile(path.join(__dirname, '..', '..', 'dist', 'index.html'), hash ? { hash } : undefined)
}

// backgroundThrottling: false — okno zasłonięte lub zminimalizowane ma pracować normalnie
// (pętla na rzutniku nie może zwalniać, a import prezentacji trwać minutami).
const webPreferences = { preload: path.join(__dirname, '..', 'preload', 'preload.js'), backgroundThrottling: false, webviewTag: true }
// Strona kns-nabo wbudowana jako ekran startowy (to samo co w przeglądarce). W testach bez okna — tylko gdy podano adres.
const WEB_URL = (process.env.KNS_WEB_URL || (process.env.RZUTNIK_HIDDEN ? '' : 'https://kns-nabo.netlify.app')).replace(/\/+$/, '')
const WEB_ORIGIN = WEB_URL ? new URL(WEB_URL).origin : ''
const isWeb = url => { try { return !!WEB_ORIGIN && new URL(url).origin === WEB_ORIGIN } catch { return false } }
// Strona internetowa jako materiał Rzutnika (webview w podglądzie i na rzutniku): osobna sesja, bez preloadu.
const PAGE_PARTITION = 'rzutnik-strona'
// YouTube i Google na stronie w Rzutniku: okno zgody na pliki cookie zasłania film, a w okienku rzutnika trudno je kliknąć —
// zapisana odpowiedź „Odrzuć wszystko” (SOCS=CAI, tylko niezbędne pliki), więc okno się nie pokazuje.
function skipConsent() {
  const jar = session.fromPartition(PAGE_PARTITION).cookies
  const expirationDate = Math.floor(Date.now() / 1000) + 365 * 86400
  for (const domain of ['.youtube.com', '.google.com', '.youtube-nocookie.com'])
    jar.set({ url: 'https://www' + domain, domain, path: '/', name: 'SOCS', value: 'CAI', secure: true, sameSite: 'lax', expirationDate }).catch(() => {})
}
// Wbudowana strona: tylko adres kns-nabo, bez dostępu do Node, z małym preloadem (logowanie, Rzutnik/Stream);
// linki na zewnątrz otwierają się w przeglądarce.
app.on('web-contents-created', (_e, contents) => {
  contents.on('will-attach-webview', (e, prefs, params) => {
    delete (prefs as any).preloadURL
    if (params.partition === PAGE_PARTITION) {
      delete (prefs as any).preload
      Object.assign(prefs, { nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true })
      if (!/^https?:\/\//i.test(params.src || '')) e.preventDefault()
      return
    }
    Object.assign(prefs, { preload: path.join(__dirname, '..', 'preload', 'web-preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true })
    if (!isWeb(params.src)) e.preventDefault()
  })
  if (contents.getType() !== 'webview') return
  if (contents.session === session.fromPartition(PAGE_PARTITION)) {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    // strona nie może przełączyć okna aplikacji na pełny ekran (zasłoniłaby panel i nie dałoby się wyjść) — od razu z powrotem
    contents.on('enter-html-full-screen', () => {
      contents.executeJavaScript('document.exitFullscreen && document.exitFullscreen().catch(() => {})', true).catch(() => {})
      const host = contents.hostWebContents && BrowserWindow.fromWebContents(contents.hostWebContents)
      setTimeout(() => { if (host && !host.isDestroyed() && host.isFullScreen()) host.setFullScreen(false) }, 50)
    })
    contents.on('will-navigate', (e, url) => { if (!/^https?:\/\//i.test(url)) e.preventDefault() })
    return
  }
  // okno Google (dostęp do Dysku dla załączników) — w aplikacji, bo strona czeka na odpowiedź z tego okna; reszta w przeglądarce
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\/accounts\.google\.com\//.test(url)) return { action: 'allow', overrideBrowserWindowOptions: { width: 500, height: 650, autoHideMenuBar: true, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true } } }
    if (/^https:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  contents.on('will-navigate', (e, url) => { if (!isWeb(url)) { e.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url) } })
})
const iconFile = path.join(__dirname, '..', '..', 'build', 'icon.png')
const icon = fs.existsSync(iconFile) ? { icon: iconFile } : {}
const toControl = (channel, data?) => { if (channel === 'wizja:error') debug.log('wizja', data); if (control && !control.isDestroyed()) control.webContents.send(channel, data) }
const toOutput = (channel, data) => { if (output && !output.isDestroyed()) output.webContents.send(channel, data) }

// Bluetooth (gimbale DJI RS): zamiast okna wyboru bierze pierwsze urządzenie o nazwie „DJI RS…”, którego nie ma
// na liście już połączonych (bt:skip — strona podaje ją przed szukaniem); gdy przez 15 s żadne się nie pojawi,
// przerywa szukanie (strona dostaje NotFoundError).
let btSkip: string[] = []
function pickBluetooth(wc) {
  const seen = new WeakMap() // wywołanie zwrotne → 'wait' | 'done' (zdarzenie przychodzi przy każdym nowym urządzeniu)
  wc.on('select-bluetooth-device', (e, list, pick) => {
    e.preventDefault()
    if (seen.get(pick) === 'done') return
    if (!seen.has(pick)) { seen.set(pick, 'wait'); setTimeout(() => { if (seen.get(pick) === 'wait') { seen.set(pick, 'done'); pick('') } }, 15000) }
    const d = list.find(x => /^DJI RS/.test(x.deviceName || '') && !btSkip.includes(x.deviceName))
    if (d) { seen.set(pick, 'done'); pick(d.deviceId) }
  })
}

// ustawiane przy starcie nadajnika (niżej): pytanie przy zamykaniu w trakcie transmisji i podniesienie okna po awarii
let closeLive: () => Promise<boolean> = async () => true
let onControlGone: (reason: string) => void = () => {}

// Alarm na telefon (ntfy): działa też przy zablokowanym ekranie. Adres (temat) losowy, znany tylko z kodu QR.
async function sendAlarm(topic, title, text, urgent) {
  if (!/^kns-alarm-[\w-]{8,60}$/.test(String(topic || ''))) return { error: 'Zły adres alarmu.' }
  try {
    const res = await fetch(process.env.KNS_CUE_BASE || 'https://ntfy.sh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ topic, title: String(title || '').slice(0, 100), message: String(text || '').slice(0, 400), priority: urgent ? 5 : 3, tags: [urgent ? 'rotating_light' : 'white_check_mark'] }) })
    return res.ok ? { ok: true } : { error: res.status === 429 ? 'Dzienny limit alarmów wyczerpany.' : 'Alarm nie wyszedł (' + res.status + ').' }
  } catch { return { error: 'Alarm nie wyszedł — sprawdź internet.' } }
}
// Ile naprawdę da się wysłać (kb/s): przez ok. 6 s paczki po 1 MB. Tylko przed transmisją — w trakcie zabrałoby jej łącze.
async function uploadSpeed() {
  const url = process.env.KNS_UPLOAD_URL || 'https://speed.cloudflare.com/__up', part = Buffer.alloc(1e6, 'k')
  const t0 = performance.now()
  let sent = 0
  try {
    while (performance.now() - t0 < 6000) { const r = await fetch(url, { method: 'POST', body: part, signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error(String(r.status)); sent += part.length }
  } catch (e) { if (!sent) return { error: 'Nie udało się zmierzyć internetu.' } }
  return { kbps: Math.round(sent * 8 / (performance.now() - t0)) }
}

function createControl() {
  control = new BrowserWindow({
    width: 1360, height: 840, minWidth: 1000, minHeight: 640,
    backgroundColor: '#1a1a1a', title: 'Kościół Na Skale', autoHideMenuBar: true, ...icon,
    // Testy automatyczne: okno renderowane poza ekranem (da się robić zrzuty, nic się nie pokazuje).
    webPreferences: process.env.RZUTNIK_HIDDEN ? { ...webPreferences, offscreen: true } : webPreferences,
    show: !process.env.RZUTNIK_HIDDEN, // testy automatyczne działają bez pokazywania okna
  })
  load(control)
  control.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' } })
  pickBluetooth(control.webContents)
  control.on('moved', sendDisplays)
  let sure = false
  control.on('close', e => { if (sure) return; e.preventDefault(); closeLive().then(ok => { if (ok && control && !control.isDestroyed()) { sure = true; control.close() } }) })
  control.webContents.on('render-process-gone', (_e, d) => onControlGone(d.reason))
  control.on('closed', () => { control = null; app.quit() })
}

/* ---------- aktualizacje ---------- */
// Instalator: nowa wersja z GitHub Releases pobiera się w tle, a po „Uruchom ponownie” od razu instaluje.
// Wersja przenośna (portable) nie umie się podmienić — dostaje tylko wiadomość z linkiem do pobrania.
const RELEASES = 'https://api.github.com/repos/PatrykDorau/kns/releases/latest'
let update = null // { version, ready } albo { version, url }
let updater = null
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false }
function setUpdate(next) { update = next; toControl('update:state', update) }
async function checkPortable() {
  try {
    const res = await (await fetch(RELEASES, { headers: { 'User-Agent': 'KosciolNaSkale' } })).json()
    const version = String(res.tag_name || '').replace(/^v/, '')
    if (version && newer(version, app.getVersion())) setUpdate({ version, url: res.html_url })
  } catch { /* bez internetu — spróbujemy później */ }
}
function setupUpdates() {
  if (!app.isPackaged || process.env.RZUTNIK_HIDDEN) return
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    checkPortable()
    setInterval(checkPortable, 6 * 3600e3)
    return
  }
  updater = require('electron-updater').autoUpdater
  updater.autoDownload = true
  updater.autoInstallOnAppQuit = true
  updater.on('update-downloaded', info => setUpdate({ version: info.version, ready: true }))
  updater.on('error', () => { /* bez internetu albo brak wydania — spróbujemy później */ })
  const check = () => updater.checkForUpdates().catch(() => {})
  check()
  setInterval(check, 6 * 3600e3)
}

function displays() {
  const all = screen.getAllDisplays()
  const current = control ? screen.getDisplayMatching(control.getBounds()).id : null
  return all.map((d, i) => ({
    id: d.id,
    label: `Ekran ${i + 1}` + (d.label ? ` (${d.label})` : ''),
    width: Math.round(d.size.width * d.scaleFactor),
    height: Math.round(d.size.height * d.scaleFactor),
    current: d.id === current,
  }))
}
const sendDisplays = () => toControl('displays:changed', displays())

function openOutput(displayId) {
  waiting = false
  if (output) output.close()
  const list = displays()
  const target = screen.getAllDisplays().find(d => d.id === displayId)
  // Pełny ekran tylko na innym ekranie niż panel sterowania — inaczej zasłoniłby przyciski.
  // testy automatyczne: okno rzutnika niewidoczne (nie zasłania ekranu ani nie trafia na prawdziwy rzutnik)
  const hidden = !!process.env.RZUTNIK_HIDDEN
  const fullscreen = !hidden && !!target && !list.find(d => d.id === displayId).current

  // Na rzutniku okno jest przezroczyste i zakrywa cały ekran: gdy nic nie jest wyświetlane,
  // widać przez nie pulpit. Nie łapie myszy ani klawiatury, więc nie przeszkadza w pracy.
  const win = new BrowserWindow({
    ...(fullscreen
      ? { ...target.bounds, frame: false, transparent: true, resizable: false, focusable: false, skipTaskbar: true, hasShadow: false }
      : { width: 960, height: 540, backgroundColor: '#000000' }),
    title: 'Kościół Na Skale — obraz na rzutnik', autoHideMenuBar: true, ...icon,
    // pokazane dopiero po pierwszym narysowanym obrazie (output:painted) — bez mignięcia pustego/przezroczystego okna
    webPreferences: hidden ? { ...webPreferences, offscreen: true } : webPreferences, show: false,
  })
  output = win
  ;(win as any).displayId = fullscreen ? displayId : null
  if (fullscreen) {
    win.setBounds(target.bounds)
    win.setAlwaysOnTop(true, 'screen-saver')
    win.setIgnoreMouseEvents(true)
  }
  win.setMenuBarVisibility(false)
  load(win, 'output')
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape') win.close()
  })
  // Windows nie może wygasić ekranu ani uśpić komputera w trakcie wyświetlania.
  if (sleepBlock === null) sleepBlock = powerSaveBlocker.start('prevent-display-sleep')
  win.on('closed', () => {
    if (output !== win) return
    output = null
    if (sleepBlock !== null) { powerSaveBlocker.stop(sleepBlock); sleepBlock = null }
    if (!waiting) live = null
    toControl('output:state', { open: false, fullscreen: false, waiting })
  })
  toControl('output:state', { open: true, fullscreen, waiting: false })
  if (control) control.focus()
  win.webContents.once('did-finish-load', () => kidsOverlay?.sync())
  // zapas: gdyby okno nie dało znać (np. błąd strony) — pokaż po 2 s
  if (!hidden) setTimeout(() => { if (!win.isDestroyed() && !win.isVisible()) { win.showInactive(); control?.focus() } }, 2000)
}

/* ---------- ekran sceny (kaznodzieja, zespół) na monitorze tego komputera ---------- */
// Strona /scena z kluczem (ta sama co na telewizorze czy tablecie) w oknie na wybranym monitorze — pełny ekran, gdy to
// inny monitor niż panel sterowania. Esc zamyka. KNS_STAGE_BASE — inny adres strony (testy: lokalny serwer).
let stageWin = null
function openStage(url, displayId) {
  if (typeof url !== 'string' || !/^https:\/\/kns-nabo\.netlify\.app\/scena\?k=[\w-]+$/.test(url)) return { error: 'Zły adres ekranu sceny.' }
  if (process.env.KNS_STAGE_BASE) url = url.replace('https://kns-nabo.netlify.app/scena', process.env.KNS_STAGE_BASE)
  if (stageWin && !stageWin.isDestroyed()) stageWin.close()
  const list = displays()
  const target = screen.getAllDisplays().find(d => d.id === displayId)
  const hidden = !!process.env.RZUTNIK_HIDDEN
  const full = !hidden && !!target && !list.find(d => d.id === displayId)?.current
  const win = new BrowserWindow({
    ...(full ? { ...target.bounds, frame: false, skipTaskbar: true } : { width: 1280, height: 720 }),
    backgroundColor: '#0e0e0e', title: 'Kościół Na Skale — ekran sceny', autoHideMenuBar: true, ...icon,
    show: !hidden, webPreferences: { backgroundThrottling: false, ...(hidden ? { offscreen: true } : {}) },
  })
  stageWin = win
  if (full) { win.setBounds(target.bounds); win.setFullScreen(true) }
  win.setMenuBarVisibility(false)
  win.loadURL(url)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', e => e.preventDefault())
  win.webContents.on('before-input-event', (e, input) => { if (input.type === 'keyDown' && input.key === 'Escape') win.close() })
  win.on('closed', () => { if (stageWin === win) { stageWin = null; toControl('stage:state', { open: false }) } })
  if (control) control.focus()
  toControl('stage:state', { open: true, full })
  return { ok: true, full }
}

function closeOutput() {
  waiting = false
  if (output) output.close()
  else { live = null; toControl('output:state', { open: false, fullscreen: false, waiting: false }) }
}

// Odłączony rzutnik: zamykamy okno (Windows przeniósłby je na ekran operatora),
// zapamiętujemy obraz i wracamy z nim, gdy tylko ekran pojawi się ponownie.
function onDisplayRemoved(e, display) {
  if (output && output.displayId === display.id) { waiting = true; output.close() }
  sendDisplays()
}
function onDisplayAdded(e, display) {
  sendDisplays()
  if (waiting) setTimeout(() => { if (waiting && !output) openOutput(display.id) }, 1500)
}

/* ---------- start ---------- */
// Dziennik błędów: awarie procesów i błędy w oknach aplikacji (bez stron z internetu — webview)
process.on('uncaughtExceptionMonitor', e => { debug.log('błąd', 'proces główny: ' + (e?.stack || e)); debug.flushSync() })
process.on('warning', e => { if (/Unhandled/i.test(e.name)) debug.log('błąd', 'proces główny: ' + (e.stack || e.message)) })
app.on('child-process-gone', (_e, d) => debug.log('awaria', 'proces ' + d.type + ' (' + (d.name || d.serviceName || '') + '): ' + d.reason + ', kod ' + d.exitCode))
app.on('web-contents-created', (_e, w) => {
  if (w.getType() === 'webview') return
  const name = () => { const h = w.isDestroyed() ? '' : w.getURL().split('#')[1]; return 'okno ' + (h || 'pulpit') }
  w.on('console-message', (e: any) => { if (e.level === 'error' || e.level === 'warning') debug.log('konsola', name() + ', ' + e.level + ': ' + e.message + ' (' + String(e.sourceId || '').split('/').pop() + ':' + e.lineNumber + ')') })
  w.on('render-process-gone', (_e2, d) => { if (d.reason !== 'clean-exit') debug.log('awaria', name() + ': ' + d.reason + ', kod ' + d.exitCode); debug.flushSync() })
  w.on('unresponsive', () => debug.log('zacięcie', name() + ' nie odpowiada'))
  w.on('responsive', () => debug.log('zacięcie', name() + ' znowu odpowiada'))
  w.on('preload-error', (_e2, f, err) => debug.log('błąd', 'preload: ' + err.message))
})

app.whenReady().then(() => {
  debug.log('aplikacja', 'start', { wersja: app.getVersion(), system: os.release(), procesor: os.cpus()[0]?.model, ramMB: Math.round(os.totalmem() / 2 ** 20) })
  skipConsent()
  protocol.handle('media', serveMedia)

  ipcMain.handle('displays:get', () => displays())
  ipcMain.handle('output:open', (e, displayId) => openOutput(displayId))
  // Obraz rzutnika przez sieć: getDisplayMedia w oknie aplikacji dostaje ekran z rzutnikiem (bez dźwięku — idzie przez konsolę).
  let captureDisplay = null
  ipcMain.handle('app:hostname', () => os.hostname())
  // połączenie z rzutnikiem Epson: diagnoza sieci i szybkie połączenie ręczne w iProjection
  ipcMain.handle('proj:check', (e, ip) => checkProjector(ip))
  ipcMain.handle('proj:iprojection', (e, ip) => openIProjection(ip))
  // Karta graficzna: laptop z Intel + NVIDIA — Windows domyślnie daje aplikacjom zintegrowanego Intela, a Stream potrzebuje
  // NVIDIA (rysowanie i kodowanie obrazu; OBS też jej używa). To samo co Ustawienia → System → Ekran → Grafika →
  // „Wysoka wydajność”, tylko dla tej aplikacji; działa po ponownym uruchomieniu.
  const GPU_KEY = 'HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences'
  ipcMain.handle('gpu:info', async () => {
    const info: any = await app.getGPUInfo('basic').catch(() => ({}))
    const VENDOR = { 0x10de: 'NVIDIA', 0x1002: 'AMD', 0x8086: 'Intel' }
    const gpus = (info.gpuDevice || []).map(d => ({ vendor: VENDOR[d.vendorId] || 'inna' }))
    const pref = process.platform === 'win32' ? await run('reg', ['query', GPU_KEY, '/v', process.execPath], 10000).catch(() => '') : ''
    return { gpus, high: /GpuPreference=2/.test(String(pref)) }
  })
  ipcMain.handle('gpu:high', async () => {
    if (process.platform !== 'win32') return { error: 'Tylko w Windows.' }
    try { await run('reg', ['add', GPU_KEY, '/v', process.execPath, '/t', 'REG_SZ', '/d', 'GpuPreference=2;', '/f'], 10000); return { ok: true } }
    catch (e) { return { error: e.message } }
  })
  ipcMain.handle('app:restart', () => { app.relaunch(); app.exit(0) })
  ipcMain.handle('capture:target', (e, id) => { captureDisplay = id == null ? null : String(id); return true })
  const ytPlayer = createYtPlayer(() => control)
  kidsOverlay = createKidsOverlay(() => output, s => toOutput('kids', s))
  ipcMain.on('kids:overlay', (e, s) => kidsOverlay?.set(s))
  session.defaultSession.setDisplayMediaRequestHandler(async (req, done) => {
    // podkład z YouTube: dźwięk ukrytego odtwarzacza (obraz rzutnika niżej zostaje bez zmian)
    const frame = ytPlayer.frame()
    if (frame) { done({ video: frame, audio: frame }); return }
    try {
      const list = await desktopCapturer.getSources({ types: ['screen'] })
      const pick = list.find(s => s.display_id === captureDisplay) || list.find(s => s.display_id === String(screen.getAllDisplays().find(d => d.id !== screen.getPrimaryDisplay().id)?.id)) || list[0]
      done(pick ? { video: pick } : {})
    } catch { done({}) }
  })
  ipcMain.handle('bt:skip', (e, names) => { btSkip = Array.isArray(names) ? names.map(String) : [] })
  ipcMain.handle('ytp:arm', () => ytPlayer.arm())
  ipcMain.handle('ytp:play', (e, id) => ytPlayer.play(id))
  ipcMain.handle('ytp:pause', () => ytPlayer.pause())
  ipcMain.handle('ytp:resume', () => ytPlayer.resume())
  ipcMain.handle('ytp:seek', (e, sec) => ytPlayer.seek(sec))
  ipcMain.handle('ytp:state', () => ytPlayer.state())
  ipcMain.handle('output:close', () => closeOutput())
  // Obraz okna rzutnika na żywo dla podglądu w panelu (płynnie, bez dekodowania filmu drugi raz): jednorazowy identyfikator do getUserMedia.
  ipcMain.handle('output:source', e => {
    if (!output || output.isDestroyed() || (!output.isVisible() && !process.env.RZUTNIK_HIDDEN)) return null
    if (!/^enabled/.test(app.getGPUFeatureStatus().gpu_compositing)) return null // bez karty graficznej kosztowałby klatki filmu
    try {
      // proporcje okna rzutnika (16:9, 16:10, 4:3) — bez tego obraz przychodzi w kwadracie z pasami
      const { width, height } = output.getContentBounds(), k = Math.min(1, 960 / width)
      return { id: output.webContents.getMediaSourceId(e.sender), width: Math.round(width * k / 2) * 2, height: Math.round(height * k / 2) * 2 }
    } catch { return null }
  })
  // Zrzuty: zanim ruszy obraz na żywo i zawsze wtedy, gdy nie może (services/outputFrame.ts). Podgląd filmu w panelu: zamiast drugi raz dekodować ten sam film (1080p60 — gubione klatki na rzutniku) panel pokazuje
  // kilka razy na sekundę mały zrzut tego, co rysuje okno rzutnika. null — okna nie ma albo zrzut się nie udał (panel gra film sam).
  ipcMain.handle('output:frame', async (e, width = 640) => {
    if (!output || output.isDestroyed() || (!output.isVisible() && !process.env.RZUTNIK_HIDDEN)) return null
    try {
      const img = await output.webContents.capturePage()
      if (img.isEmpty()) return null
      return img.resize({ width: Math.max(160, Math.min(960, +width || 640)), quality: 'good' }).toJPEG(75)
    } catch { return null }
  })
  ipcMain.handle('stage:open', (e, url, displayId) => openStage(url, displayId))
  ipcMain.handle('stage:close', () => { if (stageWin && !stageWin.isDestroyed()) stageWin.close(); return true })
  ipcMain.handle('files:pick', async (e, kind) => {
    const images = Object.keys(MEDIA).filter(x => MEDIA[x].startsWith('image/')).map(x => x.slice(1))
    const res = await dialog.showOpenDialog(control, kind === 'deck'
      ? { title: 'Wybierz prezentację', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Prezentacje (PowerPoint, PDF)', extensions: ['pptx', 'ppt', 'pdf'] }] }
      : kind === 'image'
      ? { title: 'Wybierz zdjęcie', properties: ['openFile'], filters: [{ name: 'Zdjęcia', extensions: images }] }
      : { title: 'Dodaj zdjęcia, filmy, PDF lub prezentację', properties: ['openFile', 'multiSelections'],
          filters: [{ name: 'Zdjęcia, filmy, PDF, PowerPoint', extensions: [...Object.keys(MEDIA).map(x => x.slice(1)), 'pdf', 'pptx', 'ppt'] }] })
    return res.canceled ? [] : res.filePaths
  })
  ipcMain.handle('files:import', (e, paths, copy) => importFiles(paths, copy))
  // podkład muzyczny: wybór plików (MP3, M4A, WAV… albo MP4 — sam dźwięk), kopia do folderu aplikacji
  ipcMain.handle('files:music', async () => {
    const res = await dialog.showOpenDialog(control, { title: 'Dodaj muzykę na transmisję', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Muzyka (MP3, M4A, WAV, MP4…)', extensions: [...Object.keys(AUDIO).map(x => x.slice(1)), 'mp4', 'm4v', 'webm'] }] })
    if (res.canceled) return []
    const out = []
    for (const p of res.filePaths) {
      const file = await uniquePath(path.join(mediaDir(), 'muzyka'), path.basename(p))
      await fs.promises.copyFile(p, file)
      out.push({ path: file, name: path.parse(p).name })
    }
    return out
  })
  ipcMain.handle('files:readPdf', (e, p) => (typeof p === 'string' && p.toLowerCase().endsWith('.pdf') ? fs.promises.readFile(p) : null))
  ipcMain.handle('files:saveImage', (e, name, bytes) => saveImage(name, bytes))
  ipcMain.handle('files:fetch', (e, url, name) => fetchToMedia(url, name))
  ipcMain.handle('files:pptx', (e, p) => (typeof p === 'string' && /\.pptx?$/i.test(p) ? convertPresentation(p) : { error: 'To nie jest prezentacja PowerPoint.' }))
  ipcMain.handle('pptx:data', () => preparePptxWindow())
  ipcMain.handle('pptx:slide', (e, index, count, rect) => capturePptxSlide(index, count, rect))
  ipcMain.on('pptx:done', (e, error) => pptxJob?.finish(error))
  // Usuwamy wyłącznie kopie z folderu aplikacji — nigdy oryginały użytkownika.
  ipcMain.handle('files:remove', (e, p) => (inMediaDir(p) ? fs.promises.rm(p, { force: true }) : null))
  ipcMain.handle('store:load', (e, name) => loadStore(name))
  ipcMain.handle('store:save', (e, name, data) => saveStore(name, data))
  ipcMain.handle('songs:pick', (e, folder) => pickSongFiles(!!folder))
  // Pieśni z folderu na Dysku Google (link albo identyfikator folderu) — przez logowanie Google aplikacji.
  ipcMain.handle('songs:fromDrive', (e, link) => viaGoogle(async () => {
    const id = /folders\/([\w-]+)/.exec(String(link))?.[1] || /[?&]id=([\w-]+)/.exec(String(link))?.[1] || (/^[\w-]{20,}$/.test(String(link).trim()) ? String(link).trim() : '')
    if (!id) throw new Error('To nie wygląda na link do folderu na Dysku Google.')
    if (!gdrive.status().loggedIn) throw Object.assign(new Error('Najpierw zaloguj się kontem Google na ekranie startowym aplikacji.'), { needLogin: true })
    const files = await gdrive.folderFiles(id, (done, total) => toControl('songs:driveProgress', { done, total }))
    return { files: files.map(f => ({ name: f.name, content: decodeText(f.data) })) }
  }))
  ipcMain.handle('songs:export', async (e, list) => {
    const res = await dialog.showSaveDialog(control, { title: 'Zapisz bazę pieśni', defaultPath: 'piesni.json', filters: [{ name: 'Baza pieśni', extensions: ['json'] }] })
    if (res.canceled) return {}
    await fs.promises.writeFile(res.filePath, JSON.stringify(list, null, 1))
    return { file: res.filePath }
  })
  ipcMain.handle('service:export', (e, payload) => exportService(payload))
  ipcMain.handle('service:import', () => importService())
  ipcMain.handle('shared:pick', async () => {
    const res = await dialog.showOpenDialog(control, { title: 'Wybierz folder aplikacji na Dysku Google (np. „Aplikacja KNS Nabo”)', properties: ['openDirectory', 'createDirectory'] })
    return res.canceled ? null : res.filePaths[0]
  })
  // „google” zamiast ścieżki = folder aplikacji obsługiwany przez logowanie do Dysku Google.
  const GOOGLE = 'google'
  // logowanie wygasło (Google w trybie testowym co 7 dni) — okno „Zaloguj ponownie” w aplikacji zamiast samego błędu
  // logowanie w przeglądarce: okno „Dokończ logowanie” w aplikacji, a po zalogowaniu aplikacja wraca na wierzch
  const loginUi = {
    onState: (s: LoginState) => toControl('login:state', s),
    onDone: () => { if (process.env.RZUTNIK_HIDDEN || !control || control.isDestroyed()) return; if (control.isMinimized()) control.restore(); control.show(); control.focus() },
  }
  ipcMain.handle('login:again', () => loginAgain())
  ipcMain.handle('login:cancel', () => loginCancel())
  ipcMain.handle('login:copy', () => { const u = loginUrl(); if (u) clipboard.writeText(u); return !!u })
  const gdrive = createGoogleDrive({ serviceFolderName, safeId, onExpired: () => toControl('google:expired'), ...loginUi })
  const viaGoogle = async job => { try { return await job() } catch (e) { return { error: e.message, needLogin: !!e.needLogin, cancelled: !!e.cancelled } } }
  ipcMain.handle('google:login', () => viaGoogle(() => gdrive.login()))
  ipcMain.handle('google:logout', () => gdrive.logout())
  ipcMain.handle('google:status', () => gdrive.status())
  // Baza danych (Supabase): logowanie tym samym kontem Google i załączniki na Dysku.
  ipcMain.handle('cloud:idToken', () => viaGoogle(() => gdrive.idToken()))
  // wbudowana strona: adres i token Google tylko dla ramki z adresu kns-nabo
  ipcMain.handle('web:url', () => WEB_URL)
  // wylogowanie: dane logowania wbudowanej strony (baza, Google) — bez nich strona nie zaloguje się sama z powrotem
  ipcMain.handle('web:clear', () => session.fromPartition('persist:kns-web').clearStorageData({ storages: ['localstorage', 'indexdb', 'cookies'] }).then(() => true))
  ipcMain.handle('web:idToken', async e => {
    if (!isWeb(e.senderFrame?.url || '')) return null
    const r = await viaGoogle(() => gdrive.idToken())
    return r?.idToken || null
  })
  ipcMain.handle('cloud:mapFiles', (e, list) => viaGoogle(() => gdrive.mapFiles(list)))
  ipcMain.handle('cloud:storeFiles', (e, svc) => viaGoogle(() => gdrive.storeFiles(svc)))
  ipcMain.handle('shared:ensure', (e, paths) => viaGoogle(() => gdrive.ensureFiles(paths)))
  // Materiały rzutnika dla Streamu na innym komputerze (folder „rzutnik-pliki” na Dysku): odcisk pliku (nazwa, rozmiar,
  // data zmiany) jako nazwa na Dysku, wysyłanie po kolei w tle, pobieranie do pamięci podręcznej Streamu.
  const MIRROR_NAME = /^[a-f0-9]{20}.[a-z0-9]{1,5}$/
  ipcMain.handle('mirror:names', async (e, paths) => {
    const out = {}
    for (const p of Array.isArray(paths) ? paths : []) {
      try {
        if (typeof p !== 'string' || /^https?:/.test(p)) continue
        const st = await fs.promises.stat(p)
        const ext = (path.extname(p).slice(1).toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin').slice(0, 5)
        out[p] = { name: crypto.createHash('sha1').update(path.basename(p) + '|' + st.size + '|' + Math.round(st.mtimeMs)).digest('hex').slice(0, 20) + '.' + ext, size: st.size }
      } catch { /* plik zniknął */ }
    }
    return out
  })
  // Dwa tory: „na rzutniku teraz” (bieżący slajd i reszta tej prezentacji) — od razu, obok reszty biblioteki; biblioteka
  // w tle, po jednym pliku. Dawniej jeden tor: duży film z biblioteki (przy 600 kB/s nawet kwadrans) blokował slajdy,
  // które właśnie szły na rzutnik — Stream ich nie dostawał.
  let mirrorQueue = Promise.resolve(), mirrorLiveQueue = Promise.resolve(), mirrorLiveBusy = 0
  const MIRROR_UP_LIMIT = 600e3 // B/s (~5 Mb/s) w trakcie wyświetlania
  ipcMain.handle('mirror:upload', (e, file, name, opt) => {
    if (typeof file !== 'string' || !MIRROR_NAME.test(String(name)) || !fs.existsSync(file)) return { error: 'Nieprawidłowy plik.' }
    const live = !!opt?.live, cap = Math.max(0, +opt?.cap || 0)
    // rzutnik wyświetla — wysyłanie przycięte: to samo Wi-Fi niesie obraz do rzutnika (np. Epson iProjection) i transmisję;
    // gdy idzie tor „teraz”, biblioteka prawie staje (oddaje mu łącze)
    // cap — od okna: tor „teraz” szybciej (mniej, gdy Stream właśnie nadaje — to samo łącze do internetu), biblioteka wolniej
    const limit = () => (live ? cap : mirrorLiveBusy ? 60e3 : cap || (output && !output.isDestroyed() ? MIRROR_UP_LIMIT : 0))
    let last = 0
    const onProgress = (sent, size) => { if (Date.now() - last > 1000 || sent === size) { last = Date.now(); toControl('mirror:upProgress', { name, sent, size }) } }
    const run = () => { if (live) mirrorLiveBusy++; return viaGoogle(() => gdrive.mirrorUpload(file, name, { limit, onProgress })).finally(() => { if (live) mirrorLiveBusy-- }) }
    const job = (live ? mirrorLiveQueue : mirrorQueue).then(run)
    if (live) mirrorLiveQueue = job.catch(() => {}); else mirrorQueue = job.catch(() => {})
    return job
  })
  // pobieranie: jeden plik — jedno pobieranie (rzutnik przypomina co 5 s, co pokazuje), postęp do okna
  const mirrorCopy = name => path.join(mediaDir(), 'rzutnik', name)
  const mirrorJobs = new Map()
  ipcMain.handle('mirror:fetch', (e, name, opt) => {
    if (!MIRROR_NAME.test(String(name))) return { error: 'Nieprawidłowa nazwa.' }
    if (mirrorJobs.has(name)) return mirrorJobs.get(name)
    let last = 0
    const onProgress = (got, total) => { if (Date.now() - last > 300) { last = Date.now(); toControl('mirror:progress', { name, got, total }) } }
    const job = viaGoogle(() => gdrive.mirrorFetch(name, mirrorCopy(name), { onProgress, limit: +opt?.limit || 0 })).finally(() => mirrorJobs.delete(name))
    mirrorJobs.set(name, job)
    return job
  })
  // które pliki są już na tym komputerze (nazwa → ścieżka)
  ipcMain.handle('mirror:have', (e, names) => Object.fromEntries((Array.isArray(names) ? names : []).filter(n => MIRROR_NAME.test(String(n)) && fs.existsSync(mirrorCopy(n))).map(n => [n, mirrorCopy(n)])))
  ipcMain.handle('mirror:clean', () => viaGoogle(() => gdrive.mirrorClean(7)))
  // Przesyłanie bezpośrednie (rzutnik → Stream, WebRTC między komputerami, bez Dysku): rzutnik czyta plik kawałkami,
  // Stream zapisuje je do „.part” w tej samej pamięci podręcznej co pobrane z Dysku i na końcu zmienia nazwę.
  ipcMain.handle('mirror:read', async (e, file, offset, len) => {
    if (typeof file !== 'string' || /^https?:/.test(file)) return { error: 'Nieprawidłowy plik.' }
    let fh = null
    try {
      fh = await fs.promises.open(file, 'r')
      const size = (await fh.stat()).size, at = Math.max(0, +offset || 0)
      const n = Math.max(0, Math.min(Math.min(+len || 1 << 20, 4 << 20), size - at))
      const data = Buffer.alloc(n)
      if (n) await fh.read(data, 0, n, at)
      return { data, size }
    } catch (err) { return { error: err.message } } finally { await fh?.close().catch(() => {}) }
  })
  ipcMain.handle('mirror:write', async (e, name, offset, data) => {
    if (!MIRROR_NAME.test(String(name)) || !(data instanceof Uint8Array)) return { error: 'Nieprawidłowe dane.' }
    const part = mirrorCopy(name) + '.part'
    await fs.promises.mkdir(path.dirname(part), { recursive: true })
    const fh = await fs.promises.open(part, +offset ? 'r+' : 'w')
    try { await fh.write(data, 0, data.length, +offset || 0) } finally { await fh.close() }
    return { ok: true }
  })
  ipcMain.handle('mirror:commit', async (e, name, size) => {
    if (!MIRROR_NAME.test(String(name))) return { error: 'Nieprawidłowa nazwa.' }
    const part = mirrorCopy(name) + '.part'
    const st = await fs.promises.stat(part).catch(() => null)
    if (!st || st.size !== +size) { await fs.promises.rm(part, { force: true }).catch(() => {}); return { error: 'Plik niekompletny.' } }
    await fs.promises.rename(part, mirrorCopy(name))
    return { path: mirrorCopy(name) }
  })
  // po nabożeństwie: wszystko z Dysku i kopie na tym komputerze (poza tym, co jest teraz na wizji)
  ipcMain.handle('mirror:wipe', async (e, keep) => {
    const res = await viaGoogle(() => gdrive.mirrorClean(0))
    const dir = path.join(mediaDir(), 'rzutnik')
    const local = await fs.promises.readdir(dir).catch(() => [])
    for (const f of local) if (!(Array.isArray(keep) && keep.includes(f))) await fs.promises.rm(path.join(dir, f), { force: true }).catch(() => {})
    return res
  })
  ipcMain.handle('shared:account', (e, dir) => {
    if (dir !== GOOGLE) return sharedAccount(dir)
    const { email } = gdrive.status()
    return email ? { provider: 'Dysk Google', email } : null
  })
  ipcMain.handle('shared:suggest', () => suggestShared())
  ipcMain.handle('shared:check', (e, dir) => ({ hasData: typeof dir === 'string' && hasAppData(dir), name: typeof dir === 'string' ? path.basename(dir) : '' }))
  ipcMain.handle('shared:read', (e, dir) => (dir === GOOGLE ? viaGoogle(() => gdrive.readServices()) : sharedRead(dir)))
  ipcMain.handle('shared:write', (e, dir, payload) => (dir === GOOGLE ? viaGoogle(() => gdrive.writeService(payload)) : sharedWrite(dir, payload)))
  ipcMain.handle('shared:remove', (e, dir, id) => (dir === GOOGLE ? viaGoogle(() => gdrive.removeService(id)) : sharedRemove(dir, id)))
  // wyglądy streamu przez Dysk Google (to samo konto na obu komputerach)
  ipcMain.handle('looks:write', (e, data) => viaGoogle(() => gdrive.writeLooks(data)))
  ipcMain.handle('looks:read', () => viaGoogle(() => gdrive.readLooks()))
  ipcMain.handle('shared:songsRead', (e, dir, known) => (dir === GOOGLE ? viaGoogle(() => gdrive.readSongs(known)) : sharedSongsRead(dir, known)))
  ipcMain.handle('shared:songsWrite', (e, dir, data) => (dir === GOOGLE ? viaGoogle(() => gdrive.writeSongs(data)) : sharedSongsWrite(dir, data)))
  ipcMain.handle('backup:export', () => exportBackup())
  ipcMain.handle('backup:import', () => importBackup())
  ipcMain.handle('remote:set', (e, on, token) => setRemote(on, token))

  /* ---------- pulpit streamu: ATEM (sieć) i YouTube ---------- */
  const atem = new Atem()
  // ATEM po USB (bez kabla sieciowego): pomocnik atem-usb.exe przez SDK Blackmagic (z ATEM Software Control) — stan miksera,
  // przełączanie, autofocus i ustawienia kamery. Gdy ATEM po sieci nie jest połączony, aplikacja widzi stan z USB
  // (address 'USB', via 'usb') i tam wysyła polecenia — dla reszty aplikacji to ten sam ATEM.
  const atemUsbExe = () => [path.join(process.resourcesPath || '', 'atem-usb.exe'), path.join(app.getAppPath(), 'native', 'atem-usb', 'atem-usb.exe')].find(f => fs.existsSync(f))
  const usb = new AtemUsb(atemUsbExe)
  const atemNow = () => {
    if (atem.state.connected || !usb.state.connected) return { ...atem.state, address: atem.address, usb: { connected: usb.state.connected, error: usb.state.error } }
    const u = usb.state
    return { connected: true, via: 'usb', address: 'USB', model: u.product, inputs: u.inputs, program: u.program, preview: u.preview, streaming: '', recording: '', service: null, usb: { connected: true, error: '' } }
  }
  // do dziennika tylko połączenie i zmiana wizji (stan przychodzi często)
  let atemSeen = ''
  const atemState = () => { const s: any = atemNow(), m = (s.connected ? 'połączony (' + (s.via || 'sieć') + '), wizja ' + s.program : 'rozłączony') + (s.error ? ' — ' + s.error : ''); if (m !== atemSeen) { atemSeen = m; debug.log('atem', m) } toControl('atem:state', s) }
  atem.on('state', atemState)
  usb.on('state', atemState)
  ipcMain.handle('atem:connect', (e, address) => { atem.connect(typeof address === 'string' ? address : ''); return atemNow() })
  ipcMain.handle('atem:disconnect', () => { atem.disconnect(); return atemNow() })
  ipcMain.handle('atem:state', () => { usb.start(); return atemNow() })
  ipcMain.handle('atem:run', async (e, name, arg) => {
    if (!atem.state.connected && usb.state.connected) { const r = await usb.run(name, arg); return r.ok ? { ok: true } : { error: r.error } }
    try { atem.run(name, arg); return { ok: true } } catch (err) { return { error: err.message } }
  })
  app.on('will-quit', () => usb.stop())
  const atemUsb = (args: string[]) => new Promise(res => {
    const exe = atemUsbExe()
    if (!exe) return res({ ok: false, error: 'Brak pomocnika ATEM USB w aplikacji.' })
    execFile(exe, args, { timeout: 15000, windowsHide: true }, (err, out) => {
      try { res(JSON.parse(String(out).trim().split(/\r?\n/).pop())) } catch { res({ ok: false, error: err?.message || 'Pomocnik ATEM USB nie odpowiedział.' }) }
    })
  })
  // diagnoza („Sprawdź połączenie”): jednorazowy pomocnik zajmuje USB, więc stały na chwilę się zatrzymuje i wraca
  ipcMain.handle('atem:usb', async (e, mode, input) => {
    if (mode === 'af' && usb.state.connected) return usb.run('autofocus', input)
    usb.stop()
    const r = await atemUsb(mode === 'af' ? ['af', String(Number(input) || 1)] : ['probe'])
    usb.start()
    return r
  })
  const secure = safeStorage.isEncryptionAvailable()
  const youtube = createYouTube({
    dir: () => app.getPath('userData'), open: url => shell.openExternal(url),
    encrypt: text => (secure ? safeStorage.encryptString(text) : Buffer.from(text)), decrypt: buf => (secure ? safeStorage.decryptString(buf) : buf.toString()), ...loginUi,
  })
  const yt = job => async (e, ...args) => { try { return await job(...args) } catch (err) { return { error: err.cancelled ? '' : err.message, needLogin: !!err.needLogin, cancelled: !!err.cancelled } } }
  ipcMain.handle('yt:status', yt(() => youtube.status()))
  ipcMain.handle('yt:login', yt(() => youtube.login()))
  ipcMain.handle('yt:logout', yt(() => { youtube.logout(); return youtube.status() }))
  ipcMain.handle('yt:overview', yt(() => youtube.overview()))
  ipcMain.handle('yt:create', yt(b => youtube.createBroadcast(b)))
  ipcMain.handle('yt:update', yt(b => youtube.updateBroadcast(b)))
  ipcMain.handle('yt:details', yt(id => youtube.details(id)))
  ipcMain.handle('yt:last', yt(() => youtube.lastBroadcast()))
  ipcMain.handle('yt:delete', yt(id => youtube.deleteBroadcast(id)))
  ipcMain.handle('yt:describe', yt(b => youtube.describe(b)))
  ipcMain.handle('yt:end', yt(id => youtube.endBroadcast(id)))
  ipcMain.handle('yt:thumb', yt(b => youtube.setThumbnail(b)))
  ipcMain.handle('yt:bind', yt(id => youtube.bindToKey(id)))
  ipcMain.handle('yt:keep', yt(id => youtube.keepAfterOutage(id)))
  ipcMain.handle('yt:golive', yt(id => youtube.goLive(id)))
  ipcMain.handle('yt:chat', yt(b => youtube.chat(b)))
  ipcMain.handle('yt:chatSend', yt(b => youtube.chatSend(b)))
  ipcMain.handle('yt:videos', yt(async () => ({ videos: await youtube.channelVideos() })))
  ipcMain.handle('yt:playlists', yt(async () => ({ playlists: await youtube.playlists() })))
  ipcMain.handle('yt:playlist', yt(async id => ({ videos: await youtube.playlistVideos(id) })))
  // nadawanie bez OBS: obraz i dźwięk z ATEM po USB → napisy → YouTube
  const streamer = new Streamer({ dir: () => app.getPath('userData') })
  const liveRun = createSession(() => path.join(app.getPath('userData'), 'transmisja.json'))
  streamer.on('state', st => { debug.stream(st); if (!st.dry && st.running) liveRun.beat(st.time); toControl('stream:state', st) })
  streamer.on('ffmpeg', text => debug.ffmpeg(text))
  const started = (o, res) => { if (o?.broadcast && !res?.error) liveRun.start(o.broadcast, o.title); return res }
  ipcMain.handle('stream:session', () => liveRun.pending())
  ipcMain.handle('stream:forget', () => liveRun.clear())
  // Zamknięcie okna w trakcie transmisji: najpierw pytanie. true — można zamykać.
  let closing = false
  closeLive = async () => {
    if (closing) return true
    const id = streamer.want && !streamer.want.dry ? streamer.want.broadcast : ''
    if (!id || process.env.RZUTNIK_HIDDEN) return true
    const { response } = await dialog.showMessageBox(control, {
      type: 'warning', title: 'Trwa transmisja', message: 'Trwa transmisja na YouTube', buttons: ['Zamknij i wznów później', 'Zakończ transmisję', 'Anuluj'], defaultId: 2, cancelId: 2, noLink: true,
      detail: 'Po zamknięciu obraz u widzów stanie, ale transmisja zostanie otwarta. Gdy otworzysz aplikację, wznowisz ją jednym przyciskiem.',
    })
    if (response === 2) return false
    closing = true
    if (response === 1) { await Promise.race([youtube.endBroadcast(id).catch(() => {}), new Promise(r => setTimeout(r, 4000))]); liveRun.clear() }
    else if (updater) updater.autoInstallOnAppQuit = false // aktualizacja poczeka — aplikacja ma się otworzyć od razu
    return true
  }
  // Okno pulpitu padło: nadawanie stoi, więc wczytujemy okno od nowa, a Stream sam wznawia transmisję.
  // Najwyżej 3 razy na 5 minut (gdyby padało od razu po wznowieniu).
  const crashes: number[] = []
  onControlGone = reason => {
    if (reason === 'clean-exit' || !control || control.isDestroyed()) return
    const t = Date.now()
    while (crashes.length && t - crashes[0] > 300e3) crashes.shift()
    crashes.push(t)
    const again = crashes.length <= 3
    liveRun.leave(again)
    stopWizja(); recCloseAll(); streamer.stop()
    if (again) control.webContents.reload()
  }
  // Urządzenia: ATEM i inne kamery (DirectShow) + ekrany (próba bez ATEM) w pikselach fizycznych.
  ipcMain.handle('stream:devices', async () => {
    const d: any = await listDevices()
    d.screens = screen.getAllDisplays().map((s, i) => {
      const r = screen.dipToScreenRect(null, s.bounds)
      return { value: `screen:${r.x},${r.y},${r.width},${r.height}`, label: `Ekran ${i + 1}${s.id === screen.getPrimaryDisplay().id ? ' (główny)' : ''} — ${r.width}×${r.height}` }
    })
    return d
  })
  ipcMain.handle('stream:state', () => streamer.state)
  ipcMain.handle('stream:start', yt(async o => (debug.secret(o?.key), started(o, await streamer.start({ ...o, ...(process.env.KNS_STREAM_TEST ? { testInput: true, encoder: 'x264' } : {}) })))))
  ipcMain.handle('stream:stop', () => { if (streamer.want && !streamer.want.dry) liveRun.clear(); return streamer.stop() })
  ipcMain.handle('stream:audio', (e, audio) => streamer.switchAudio(audio))
  ipcMain.on('stream:lyrics', (e, text) => streamer.setLyrics(text))
  // studio: obraz i dźwięk składa aplikacja (okno), tutaj tylko wysyłka
  ipcMain.handle('stream:startStudio', yt(async o => (debug.secret(o?.key), started(o, await streamer.startStudio(o)))))
  ipcMain.on('stream:kbps', (e, k) => { const v = Math.max(1000, Math.min(20000, +k || 0)); if (!streamer.want) return; streamer.want.kbps = v; if (wizjaLive()) wizjaKbps(v) })
  ipcMain.on('stream:ahead', (e, ms) => streamer.setAhead(ms)) // dźwięk wcześniej względem obrazu (avsync.ts)
  ipcMain.handle('net:upload', () => uploadSpeed())
  ipcMain.handle('alarm:send', (e, topic, title, text, urgent) => sendAlarm(topic, title, text, urgent))
  // próba kodera FFmpeg (test w „Jakości”): klatki jak w transmisji, ale bez wysyłania; zatrzymanie — stream:stop
  ipcMain.handle('stream:benchStudio', (e, o) => (streamer.want ? { error: 'Trwa transmisja.' } : streamer.startStudio({ ...o, dry: true }).catch(err => ({ error: err.message }))))
  ipcMain.on('studio:video', (e, buf) => streamer.writeVideo(buf))
  // surowe klatki z Workera okna (poza wątkiem rysowania) — kanał MessagePort
  ipcMain.on('studio:videoPort', e => { const port = e.ports[0]; if (!port) return; port.on('message', m => streamer.writeVideo(m.data)); port.start() })
  ipcMain.on('studio:gap', () => streamer.resync()) // pętla obrazu stała ponad 10 s
  ipcMain.on('studio:audio', (e, buf) => streamer.writeAudio(buf))
  streamer.on('needKey', () => (wizjaLive() ? wizjaKey() : toControl('studio:needKey')))
  streamer.on('owe', n => (wizjaLive() ? wizjaOwe(+n || 0) : toControl('studio:owe', n)))
  // koder „Natywny (jak OBS)”: ukryte okno wizji (poza ekranem) → tekstura → moduł natywny → H.264 do FFmpeg (src/main/wizja.ts).
  // dry — test w „Jakości”: kodowanie bez wysyłania
  ipcMain.handle('sys:usage', () => sysUsage())
  // nagrywanie samej kamery na pendrive (recorder.ts)
  ipcMain.handle('rec:drives', async () => ({ drives: await recDrives(), local: recLocalDir() }))
  ipcMain.handle('rec:open', (_e, dir, name, ext) => recOpen(String(dir || ''), String(name || ''), String(ext || '')))
  ipcMain.handle('rec:write', (_e, id, chunk) => recWrite(+id, chunk))
  ipcMain.handle('rec:close', (_e, id) => recClose(+id))
  ipcMain.handle('rec:show', (_e, file) => { if (typeof file === 'string' && file.includes('Nagrania KNS')) shell.showItemInFolder(file) })
  // Strona na rzutniku (np. YouTube): kliknięcia, kółko i klawisze z podglądu idą do każdego okienka z tą samą stroną —
  // podglądu i rzutnika — więc oba robią to samo (zgoda na cookies, odtwórz, pełny ekran filmu).
  const pageGuests = (id: number) => {
    const src = webContents.fromId(+id)
    if (!src || src.isDestroyed()) return []
    const url = src.getURL(), ses = session.fromPartition(PAGE_PARTITION)
    return webContents.getAllWebContents().filter(w => !w.isDestroyed() && w.getType() === 'webview' && w.session === ses && w.getURL() === url)
  }
  ipcMain.on('web:input', (_e, id, ev) => { if (ev && typeof ev.type === 'string') for (const w of pageGuests(id)) { try { w.sendInputEvent(ev) } catch { /* zamknięte */ } } })
  ipcMain.handle('wizja:available', () => nativeAvailable())
  ipcMain.handle('wizja:start', (e, o) => startWizja({ fps: +o.fps || 30, kbps: +o.kbps || 6000, w: o.quality === '720' ? 1280 : 1920, h: o.quality === '720' ? 720 : 1080 }, { load, webPreferences, toControl, video: b => { if (!o.dry) streamer.writeVideo(b) }, gap: () => streamer.resync() }) || '')
  ipcMain.on('wizja:stop', () => stopWizja())
  ipcMain.on('wizja:state', (e, patch) => wizjaState(patch))
  ipcMain.on('wizja:ready', () => wizjaReady())
  // telemetria transmisji (wiersz JSON na sekundę) — do szukania przyczyn zgubionych klatek; plik do ~20 MB, potem jeden zapasowy
  ipcMain.on('studio:telemetry', (e, line) => {
    if (typeof line !== 'string' || line.length > 4000) return
    const f = userFile('stream-telemetria.txt')
    try { if (line.includes('"start"') && fs.existsSync(f) && fs.statSync(f).size > 20e6) fs.renameSync(f, f + '.1') } catch { /* zostaje */ }
    fs.appendFile(f, line + '\n', () => {})
  })
  // „Eksport debug”: jeden ZIP w Pobranych (dziennik, telemetria, stan komputera i pulpitu). Zostaje na tym komputerze.
  let exporting: Promise<any> | null = null
  const debugExport = async (pulpit: any) => {
    const d = new Date(), p = (n: number) => String(n).padStart(2, '0')
    const name = `KNS-debug-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}.zip`
    const soon = (x: Promise<any>) => Promise.race([x, new Promise(r => setTimeout(r, 4000, 'brak odpowiedzi'))]).catch(e => 'błąd: ' + e.message)
    const disk: any = await soon(fs.promises.statfs(app.getPath('userData')))
    const komputer = {
      wersja: app.getVersion(), instalacja: app.isPackaged, eksport: d.toISOString(), strefa: Intl.DateTimeFormat().resolvedOptions().timeZone, dzialaSekund: Math.round(process.uptime()),
      system: os.version() + ' ' + os.release(), systemDzialaSekund: Math.round(os.uptime()), procesor: os.cpus()[0]?.model, watki: os.cpus().length, ramMB: Math.round(os.totalmem() / 2 ** 20), wolnyRamMB: Math.round(os.freemem() / 2 ** 20),
      wolnyDyskGB: disk?.bavail ? Math.round(disk.bavail * disk.bsize / 1e9) : disk, bateria: powerMonitor.isOnBatteryPower(), electron: process.versions.electron, chrome: process.versions.chrome,
      karta: await soon(app.getGPUInfo('basic')), kartaFunkcje: app.getGPUFeatureStatus(), koderNatywny: nativeAvailable(), koderNatywnyDziala: wizjaLive(),
      ekrany: screen.getAllDisplays().map(s => ({ size: s.size, skala: s.scaleFactor, hz: s.displayFrequency })), procesy: app.getAppMetrics().map(m => ({ typ: m.type, nazwa: m.name, cpu: Math.round(m.cpu.percentCPUUsage), ramMB: Math.round(m.memory.workingSetSize / 1024) })),
      nadawanie: streamer.state, atem: { ...atemNow(), cc: undefined }, zapisanaTransmisja: liveRun.active() || liveRun.pending(),
    }
    const hidden = !!process.env.RZUTNIK_HIDDEN, target = path.join(app.getPath(hidden ? 'userData' : 'downloads'), name)
    await debug.exportTo(target, { komputer, pulpit })
    if (!hidden) shell.showItemInFolder(target)
    return { file: target, size: (await fs.promises.stat(target)).size }
  }
  ipcMain.handle('debug:export', (_e, pulpit) => (exporting ??= debugExport(pulpit).catch(e => ({ error: 'Nie udało się zapisać pliku: ' + e.message })).finally(() => { exporting = null })))
  // Dziennik: zawieszenia procesu głównego, uśpienie, zamknięcie
  let tick = performance.now(), ticks = 0
  setInterval(() => {
    const t = performance.now(), late = Math.round(t - tick - 1000); tick = t
    if (late > 300) debug.log('zacięcie', 'proces główny stał ' + late + ' ms', { nadaje: !!streamer.want })
    if (++ticks % 60 === 0 && streamer.want) debug.log('pamięć', 'procesy aplikacji (MB)', Object.fromEntries(app.getAppMetrics().map(m => [(m.name || m.type) + ' ' + m.pid, Math.round(m.memory.workingSetSize / 1024)])))
  }, 1000).unref()
  powerMonitor.on('suspend', () => debug.log('zasilanie', 'komputer zasypia'))
  powerMonitor.on('resume', () => debug.log('zasilanie', 'komputer się obudził'))
  powerMonitor.on('on-battery', () => debug.log('zasilanie', 'na baterii'))
  powerMonitor.on('on-ac', () => debug.log('zasilanie', 'z sieci'))
  app.on('will-quit', () => { debug.log('aplikacja', 'koniec'); debug.flushSync() })
  // Zasilanie: na baterii Windows i Chromium zwalniają zegar (takt klatek zgrubny, karta usypia) — ostrzegamy w Streamie
  ipcMain.handle('power:battery', () => powerMonitor.isOnBatteryPower())
  powerMonitor.on('on-battery', () => toControl('power:battery', true))
  powerMonitor.on('on-ac', () => toControl('power:battery', false))
  // Zamknięcie w trakcie nadawania nie kończy transmisji na YouTube (chyba że wybrano to w pytaniu przy zamykaniu, closeLive):
  // zapis zostaje i po otwarciu można ją wznowić.
  app.on('before-quit', () => {
    liveRun.leave()
    stopWizja()
    stopSysmon()
    whisperStop()
    recCloseAll()
    streamer.stop()
  })
  // wykrywanie pieśni po śpiewie: rozpoznawanie słów na tym komputerze
  ipcMain.handle('whisper:info', () => whisperInfo())
  ipcMain.handle('whisper:download', (e, model) => whisperDownload(model, pct => toControl('whisper:progress', pct)))
  ipcMain.handle('whisper:cancel', () => whisperCancel())
  ipcMain.handle('whisper:start', (e, model) => whisperStart(model))
  ipcMain.handle('whisper:stop', () => whisperStop())
  ipcMain.handle('whisper:hear', (e, pcm) => whisperHear(pcm))
  ipcMain.handle('lyrics:set', (e, on) => setLyrics(!!on))
  // Podpis autora zmian w nabożeństwie, gdy komputer nie jest zalogowany do Google.
  // Plik Biblii: XML rozbiera panel, moduły SQLite (MySword, e-Sword, MyBible) i .zip — bibleFile.ts.
  ipcMain.handle('bible:pick', async () => {
    const res = await dialog.showOpenDialog(control, { title: 'Wybierz plik Biblii', filters: [{ name: 'Biblia', extensions: ['mybible', 'bblx', 'bbli', 'sqlite3', 'zip', 'xml', 'xmm', 'bible', 'zefania'] }, { name: 'Wszystkie pliki', extensions: ['*'] }], properties: ['openFile'] })
    if (res.canceled || !res.filePaths[0]) return null
    try { return readBible(await fs.promises.readFile(res.filePaths[0]), res.filePaths[0]) } catch (e) { return { error: (e as Error).message } }
  })
  ipcMain.handle('update:state', () => ({ current: app.getVersion(), ...(update || {}) }))
  ipcMain.handle('update:install', async () => {
    if (liveRun.active()) { await dialog.showMessageBox(control, { type: 'info', message: 'Trwa transmisja — zaktualizujesz po jej zakończeniu.', buttons: ['OK'] }); return }
    if (update?.ready && updater) updater.quitAndInstall(false, true)
    else if (update?.url) shell.openExternal(update.url)
  })
  setupUpdates()
  ipcMain.handle('app:user', () => { try { return os.userInfo().username + ' (' + os.hostname() + ')' } catch { return os.hostname() } })
  ipcMain.handle('cue:set', (e, on, token, announce) => setCue(on, token, announce !== false))
  ipcMain.handle('cue:send', (e, state, way) => sendCue(state, way))

  ipcMain.on('remote:state', (e, state) => { remoteState = state })
  ipcMain.on('output:show', (e, payload) => { live = payload; toOutput('show', live); lyricsPush() })
  ipcMain.on('output:video', (e, cmd) => { toOutput('video:cmd', cmd); if (cmd?.type === 'blank') { lyricsBlank = !!cmd.value; lyricsPush() } })
  ipcMain.on('output:ready', () => toOutput('show', live))
  ipcMain.on('output:painted', () => { if (output && !output.isDestroyed() && !output.isVisible() && !process.env.RZUTNIK_HIDDEN) { output.showInactive(); control?.focus() } })
  ipcMain.on('output:video-state', (e, state) => toControl('video:state', state))

  screen.on('display-added', onDisplayAdded)
  screen.on('display-removed', onDisplayRemoved)
  screen.on('display-metrics-changed', sendDisplays)

  createControl()
})

app.on('window-all-closed', () => app.quit())
