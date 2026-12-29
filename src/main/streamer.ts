// Nadawanie na YouTube prosto z aplikacji (bez OBS): FFmpeg bierze obraz i dźwięk z miksera ATEM po USB (urządzenie
// „Blackmagic Design” w Windows), nakłada napisy pieśni (tekst z pliku, odświeżany co klatkę, z miękkim cieniem),
// koduje kartą graficzną NVIDIA (NVENC; bez niej — procesorem w 720p) i wysyła po RTMP. Do tego mały podgląd MJPEG
// (http://127.0.0.1:<port>/podglad) i statystyki (kl./s, przepływność, zgubione klatki). Zerwane łącze → wznowienie.
import { spawn, execFile } from 'node:child_process'
import { EventEmitter } from 'node:events'
import http from 'node:http'
import net from 'node:net'
import fs from 'node:fs'
import path from 'node:path'
import { AvSync } from './avsync'

// FFmpeg z paczki ffmpeg-static (w instalatorze rozpakowany obok app.asar).
function ffmpegPath() {
  if (process.env.KNS_FFMPEG) return process.env.KNS_FFMPEG
  return require('ffmpeg-static').replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep)
}

// Urządzenia DirectShow: [{ name, kind: 'video' | 'audio' }].
function listDevices() {
  return new Promise(resolve => {
    execFile(ffmpegPath(), ['-hide_banner', '-list_devices', 'true', '-f', 'dshow', '-i', 'dummy'], { windowsHide: true }, (err, stdout, stderr) => {
      const out = { video: [], audio: [] }
      for (const m of String(stderr).matchAll(/"([^"]+)" \((video|audio|none)\)/g)) if (out[m[2]]) out[m[2]].push(m[1])
      resolve(out)
    })
  })
}

const QUALITY = {
  // przepływność wg zaleceń YouTube; przy 50/60 kl./s wyższa
  '1080': { w: 1920, h: 1080, nvenc: '6800k', x264: '4500k', nvenc60: '9000k', x264_60: '6000k' },
  '720': { w: 1280, h: 720, nvenc: '3500k', x264: '3000k', nvenc60: '5000k', x264_60: '4000k' },
}
// Napisy: trzy warstwy tego samego tekstu — dwie przezroczyste obwódki (miękki cień) i biały tekst z obrysem.
function lyricsFilter(file, h) {
  const k = h / 1080
  const esc = s => s.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'")
  const font = fs.existsSync('C:/Windows/Fonts/segoeuib.ttf') ? `fontfile='${esc('C:/Windows/Fonts/segoeuib.ttf')}':` : ''
  const base = `${font}textfile='${esc(file)}':reload=1:expansion=none:text_align=C:fontsize=${Math.round(64 * k)}:line_spacing=${Math.round(14 * k)}:x=(w-text_w)/2:y=h-text_h-${Math.round(80 * k)}`
  return [
    `drawtext=${base}:fontcolor=black@0:borderw=${Math.round(14 * k)}:bordercolor=black@0.14`,
    `drawtext=${base}:fontcolor=black@0:borderw=${Math.round(8 * k)}:bordercolor=black@0.22`,
    `drawtext=${base}:fontcolor=white:borderw=${Math.max(2, Math.round(3 * k))}:bordercolor=black@0.5:shadowx=0:shadowy=${Math.round(3 * k)}:shadowcolor=black@0.55`,
  ].join(',')
}

// Klatka kluczowa H.264 (Annex B): NAL typu 5 (IDR) albo 7 (SPS, idzie przed IDR).
function isKeyFrame(b) {
  for (let i = 0; i + 3 < b.length && i < 4096; i++) {
    if (b[i] === 0 && b[i + 1] === 0 && (b[i + 2] === 1 || (b[i + 2] === 0 && b[i + 3] === 1))) {
      const t = b[i + (b[i + 2] === 1 ? 3 : 4)] & 0x1f
      if (t === 5 || t === 7) return true
    }
  }
  return false
}
// Studio z koderem FFmpeg (wybór w „Jakości”): aplikacja oddaje gotowe klatki obrazu (BGRA/RGBA), FFmpeg koduje.
// NVENC dostaje RGB wprost (kolory zamienia karta NVIDIA), pozostałe — po zamianie na NV12 / YUV 4:2:0 procesorem.
const RAW_FMT = { I420: 'yuv420p', BGRX: 'bgr0', BGRA: 'bgra', RGBX: 'rgb0', RGBA: 'rgba' }
// I420 przeliczone na karcie w aplikacji: BT.709, zakres TV — tak oznaczamy wyjście, żeby YouTube nie przesunął kolorów
const BT709 = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv']
function studioEncoder(enc, kbps, fps) {
  const rate = ['-b:v', kbps + 'k', '-maxrate', kbps + 'k', '-bufsize', kbps * 2 + 'k', '-g', String(fps * 2)]
  if (enc === 'nvenc') return { args: ['-c:v', 'h264_nvenc', '-preset', 'p4', '-tune', 'hq', '-rc', 'cbr', ...rate, '-bf', '2', '-spatial-aq', '1', '-profile:v', 'high'], name: 'NVIDIA NVENC (FFmpeg)' }
  if (enc === 'qsv') return { args: ['-vf', 'format=nv12', '-c:v', 'h264_qsv', '-preset', 'medium', ...rate, '-bf', '2', '-profile:v', 'high'], name: 'Intel QuickSync (FFmpeg)' }
  if (enc === 'amf') return { args: ['-vf', 'format=nv12', '-c:v', 'h264_amf', '-usage', 'lowlatency', '-quality', 'balanced', '-rc', 'cbr', ...rate, '-profile:v', 'high'], name: 'AMD AMF (FFmpeg)' }
  return { args: ['-vf', 'format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', ...rate, '-bf', '2', '-profile:v', 'high', '-x264-params', 'nal-hrd=cbr'], name: 'procesor x264 (FFmpeg)' }
}
// Czytelny powód, gdy koder FFmpeg nie ruszył (np. stary sterownik NVIDIA).
function encoderTrouble(log, enc) {
  if (/Driver does not support the required nvenc API version|minimum required Nvidia driver/i.test(log)) return 'Sterownik NVIDIA jest za stary dla kodera NVENC. Zaktualizuj go (nvidia.com → Sterowniki) albo wybierz inny koder.'
  if (/No NVENC capable devices|Cannot load nvcuda|nvenc.*(not|unsupported)|OpenEncodeSessionEx failed/i.test(log)) return 'Karta NVIDIA nie jest dostępna dla kodera NVENC. Wybierz inny koder.'
  if (enc === 'qsv' && /qsv|MFX|Error initializing an internal MFX session/i.test(log)) return 'Intel QuickSync nie działa na tym komputerze. Wybierz inny koder.'
  if (enc === 'amf' && /amf|AMF/i.test(log)) return 'Koder AMD AMF nie działa na tym komputerze. Wybierz inny koder.'
  return ''
}
// Bez postępu (czas transmisji stoi) tyle ms = łącze zerwane. Przy starcie dłużej — łączenie i otwieranie kamery trwa.
const STALL_MS = 12000, START_MS = 25000
class Streamer extends EventEmitter {
  // proces FFmpeg, podgląd, napisy i stan nadawania
  dir: () => string; proc: any; want: any; state: any; preview: any; audio: any
  lastText: string; lastStats: number; lastTime: string; statsTimer: any; skipped: number; choked: boolean; owe = 0; switching: any; frameBytes = 0; ahead = 0
  constructor({ dir }) {
    super()
    this.dir = dir
    this.proc = null
    this.want = null // ustawienia bieżącej transmisji (null = nie nadajemy)
    this.state = { running: false, starting: false, encoder: '', fps: 0, bitrate: '', time: '', drop: 0, speed: '', error: '', restarts: 0, previewUrl: '', backlog: 0, stalled: false, skipped: 0, target: 0 }
    this.lastText = null
    this.preview = { clients: new Set(), server: null, port: 0 }
  }
  textFile() { return path.join(this.dir(), 'napisy-stream.txt') }
  emitState(patch = {}) { Object.assign(this.state, patch); this.emit('state', { ...this.state }) }

  // Napisy: zapis przez plik tymczasowy i podmianę (FFmpeg nie przeczyta połowy tekstu).
  setLyrics(text) {
    text = String(text || '').replace(/\r/g, '').trim()
    if (text === this.lastText) return
    this.lastText = text
    const file = this.textFile(), tmp = file + '.tmp'
    try {
      fs.writeFileSync(tmp, text)
      for (let i = 0; i < 5; i++) { try { fs.renameSync(tmp, file); return } catch { /* FFmpeg właśnie czyta — za chwilę */ } }
      fs.writeFileSync(file, text)
    } catch { /* napisy nie mogą zatrzymać transmisji */ }
  }

  async startPreviewServer() {
    if (this.preview.server) return
    this.preview.server = http.createServer((req, res) => {
      if (!req.url.startsWith('/podglad')) { res.writeHead(404).end(); return }
      res.writeHead(200, { 'Content-Type': 'multipart/x-mixed-replace; boundary=ffmpeg', 'Cache-Control': 'no-store' })
      this.preview.clients.add(res)
      req.on('close', () => this.preview.clients.delete(res))
    })
    await new Promise(r => this.preview.server.listen(0, '127.0.0.1', r))
    this.preview.port = this.preview.server.address().port
  }

  // Odcięty internet nie zawsze kończy FFmpeg: proces żyje, czas stoi i wysyłanie wisi bez końca. Co sekundę sprawdzamy
  // postęp; bez niego ubijamy proces, a wznowienie robi obsługa „exit”. W studiu do tego stan wysyłania.
  watch(proc, kbps = 0) {
    this.lastStats = Date.now(); this.lastTime = ''
    clearInterval(this.statsTimer)
    this.statsTimer = setInterval(() => {
      if (this.proc !== proc) { clearInterval(this.statsTimer); return }
      const idle = Date.now() - this.lastStats
      const raw = this.want?.raw ? (proc.stdin.writableLength || 0) / (this.frameBytes || 1) / (+this.want.fps || 30) : null
      const studio = kbps ? { backlog: Math.round((raw ?? ((proc.stdin.writableLength || 0) * 8) / (kbps * 1000)) * 10) / 10, skipped: this.skipped } : {}
      this.emitState({ ...studio, stalled: this.state.running && idle > 5000 })
      if (idle > (this.state.running ? STALL_MS : START_MS)) { proc.cut = true; proc.kill() }
    }, 1000)
  }
  // dla dziennika (debug.ts): polecenie, komunikaty i kod wyjścia FFmpeg
  note(proc) {
    this.emit('ffmpeg', '\n# start: ' + proc.spawnargs.slice(1).join(' ') + '\n')
    proc.stderr.on('data', b => this.emit('ffmpeg', b.toString()))
    proc.on('exit', (code, sig) => this.emit('ffmpeg', '\n# koniec: kod ' + code + (sig ? ', sygnał ' + sig : '') + (proc.cut ? ', ubity przez strażnika' : '') + '\n'))
  }
  // postęp to dopiero zmiana czasu — FFmpeg wypisuje statystyki także wtedy, gdy wysyłanie stoi
  progress(time) { if (time !== this.lastTime) { this.lastTime = time; this.lastStats = Date.now() } }
  // Strażnik ubił zawieszony FFmpeg — ponawiamy, dopóki transmisja ma trwać.
  lostLink(again, frozen = false) {
    this.emitState({ running: false, starting: true, restarts: this.state.restarts + 1, error: frozen ? 'Komputer stanął na kilkanaście sekund. Łączę z YouTube od nowa, żeby dźwięk zgadzał się z obrazem.' : 'Nie ma połączenia z YouTube. Ponawiam, aż wróci internet.' })
    setTimeout(() => { if (this.want && !this.proc) again() }, frozen ? 500 : 3000)
  }

  args(o, encoder) {
    const q0 = QUALITY[o.quality] || QUALITY['1080']
    // klatki na sekundę — tyle, ile wysyła ATEM (Standard wideo w mikserze); 25, 30, 50 albo 60
    const fps = [25, 30, 50, 60].includes(+o.fps) ? +o.fps : 30
    let q = fps > 30 ? { ...q0, nvenc: q0.nvenc60, x264: q0.x264_60 } : q0
    // przepływność ustawiona ręcznie (kb/s) zamiast automatycznej
    if (+o.kbps >= 1000 && +o.kbps <= 20000) q = { ...q, nvenc: Math.round(+o.kbps) + 'k', x264: Math.round(+o.kbps) + 'k' }
    // Ekran (próba bez ATEM): „screen:x,y,w,h” w pikselach fizycznych pulpitu.
    const scr = String(o.video || '').match(/^screen:(-?\d+),(-?\d+),(\d+),(\d+)$/)
    const audioIn = o.audio ? ['-f', 'dshow', '-thread_queue_size', '1024', '-i', `audio=${o.audio}`] : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']
    const input = scr && !o.testInput
      ? ['-f', 'gdigrab', '-framerate', String(fps), '-offset_x', scr[1], '-offset_y', scr[2], '-video_size', scr[3] + 'x' + scr[4], '-draw_mouse', '0', '-thread_queue_size', '1024', '-i', 'desktop', ...audioIn]
      : o.testInput
      ? ['-re', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30', '-re', '-f', 'lavfi', '-i', 'sine=f=440:r=48000']
      : o.audio
        ? ['-f', 'dshow', '-rtbufsize', '256M', '-thread_queue_size', '1024', '-i', `video=${o.video}:audio=${o.audio}`]
        : ['-f', 'dshow', '-rtbufsize', '256M', '-thread_queue_size', '1024', '-i', `video=${o.video}`, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo'] // YouTube chce dźwięku — cisza
    const audioMap = o.testInput || !o.audio || scr ? '1:a' : '0:a'
    const scale = `scale=${q.w}:${q.h}:force_original_aspect_ratio=decrease,pad=${q.w}:${q.h}:(ow-iw)/2:(oh-ih)/2,fps=${fps},${lyricsFilter(this.textFile(), q.h)},format=yuv420p`
    const graph = `[0:v]${scale},split=2[out][pv];[pv]scale=960:-2,fps=15[pvo]`
    const rate = ['-b:v', q.nvenc, '-maxrate', q.nvenc, '-bufsize', String(parseInt(q.nvenc) * 2) + 'k', '-g', String(fps * 2)]
    const video = encoder === 'nvenc'
      ? ['-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'cbr', ...rate, '-bf', '2', '-profile:v', 'high']
      : encoder === 'amf'
      ? ['-c:v', 'h264_amf', '-usage', 'transcoding', '-quality', 'balanced', '-rc', 'cbr', '-filler_data', '1', '-enforce_hrd', '1', ...rate, '-profile:v', 'high'] // dopełnianie: stała przepływność także przy nieruchomym obrazie
      : ['-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency', '-b:v', q.x264, '-maxrate', q.x264, '-bufsize', String(parseInt(q.x264) * 2) + 'k', '-g', String(fps * 2), '-profile:v', 'main']
    return ['-hide_banner', '-loglevel', 'info', '-stats', '-stats_period', '1', ...input,
      '-filter_complex', graph,
      '-map', '[out]', '-map', audioMap, ...video, '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2', '-f', 'flv', o.url.replace(/\/$/, '') + '/' + o.key,
      '-map', '[pvo]', '-c:v', 'mjpeg', '-q:v', '4', '-f', 'mpjpeg', 'pipe:1'] // podgląd: 960 px, 15 kl./s — ostro, a lekko dla komputera
  }

  async start(o) {
    if (this.want) return this.state
    if (!o?.url || !o?.key) throw new Error('Brak adresu albo klucza transmisji YouTube.')
    if (!o.testInput && !o.video) throw new Error('Wybierz źródło obrazu (ATEM — „Blackmagic Design”).')
    this.want = { ...o }
    // bieżące napisy (mogły przyjść przed startem) — zapis od nowa
    const current = this.lastText || ''
    this.lastText = null
    this.setLyrics(current)
    await this.startPreviewServer()
    this.emitState({ dry: false, starting: true, running: false, error: '', restarts: 0, drop: 0, previewUrl: `http://127.0.0.1:${this.preview.port}/podglad` })
    this.launch(o.encoder === 'x264' ? 'x264' : 'nvenc')
    return this.state
  }

  launch(encoder) {
    const o = this.want
    if (!o) return
    const quality = encoder === 'x264' && !o.testInput && o.quality === '1080' ? '720' : o.quality // procesorem — lżej
    let log = ''
    const proc = spawn(ffmpegPath(), this.args({ ...o, quality }, encoder), { windowsHide: true })
    this.proc = proc
    this.note(proc)
    this.watch(proc)
    this.emitState({ encoder: { nvenc: 'karta graficzna NVIDIA', amf: 'karta graficzna AMD' }[encoder] || 'procesor (720p)' })
    // podgląd: strumień MJPEG prosto do okna aplikacji
    proc.stdout.on('data', chunk => { for (const c of this.preview.clients) c.write(chunk) })
    proc.stderr.on('data', chunk => {
      const text = chunk.toString()
      log = (log + text).slice(-4000)
      const m = text.match(/frame=\s*(\d+)\s+fps=\s*([\d.]+).*?time=(\S+)\s+bitrate=\s*(\S+).*?speed=\s*(\S+)/)
      if (m) {
        const drop = (text.match(/drop=\s*(\d+)/) || [])[1]
        const ok = v => (v && v !== 'N/A' ? v : '')
        // „na żywo” dopiero, gdy płynie obraz (na początku FFmpeg podaje „N/A”)
        if (ok(m[3])) { this.progress(m[3]); this.emitState({ running: true, starting: false, error: '', fps: Math.round(+m[2]), time: m[3].replace(/\.\d+$/, ''), bitrate: ok(m[4]), speed: ok(m[5]), ...(drop ? { drop: +drop } : {}) }) }
      }
    })
    proc.on('exit', code => {
      if (this.proc === proc) this.proc = null
      if (!this.want) { this.emitState({ running: false, starting: false }); return }
      if ((proc as any).cut) { this.lostLink(() => this.launch(encoder)); return }
      // zmiana źródła dźwięku w trakcie — od razu nowy FFmpeg z tym samym koderem (ok. 1–2 s przerwy)
      if (this.switching === proc) { this.switching = null; this.launch(encoder); return }
      // Koder karty niedostępny (inna karta, stary sterownik) → następny: NVIDIA → AMD → procesor (720p).
      if (encoder === 'nvenc' && /nvenc|nvcuda|CUDA|No capable devices|Driver does not support/i.test(log)) { this.launch('amf'); return }
      if (encoder === 'amf' && /amf|AMF|amfrt/i.test(log)) {
        this.emitState({ error: 'Karta graficzna nie przyjęła kodowania. Nadaję procesorem w 720p. Pomoże aktualizacja sterownika karty.' })
        this.launch('x264')
        return
      }
      const reason = (log.match(/(Could not find|I\/O error|Connection|Error opening|Invalid data|Device or resource busy|Could not run graph)[^\n]*/i) || [])[0] || 'FFmpeg zakończył pracę (kod ' + code + ').'
      const busy = /Could not run graph|busy|Could not set video options/i.test(log)
      this.emitState({ running: false, starting: true, restarts: this.state.restarts + 1,
        error: busy ? 'Obraz z ATEM jest zajęty przez inny program (np. Discord albo ATEM Software Control z podglądem). Zamknij go.' : 'Przerwa w nadawaniu: ' + reason.trim() + '. Wznawiam za 3 s.' })
      // zerwane łącze, chwilowy błąd — wznowienie, dopóki transmisja ma trwać
      setTimeout(() => { if (this.want && !this.proc) this.launch(encoder) }, 3000)
    })
  }

  // Tryb prosty: dźwięk otwiera FFmpeg (DirectShow), więc zmiana źródła = krótki restart z nowym wejściem.
  // W studiu dźwięk miksuje aplikacja — tam zmiana jest bez przerwy (studio.js → setAudio).
  switchAudio(audio) {
    if (!this.want || this.want.studio) return this.state
    audio = String(audio || '')
    if (audio === (this.want.audio || '')) return this.state
    this.want.audio = audio
    const proc = this.proc
    if (proc) {
      this.switching = proc
      this.emitState({ starting: true, running: false, error: '' })
      try { proc.stdin.write('q') } catch { /* już zamknięty */ }
      setTimeout(() => { if (proc.exitCode == null) proc.kill() }, 2500)
    }
    return this.state
  }

  /* ---------- tryb studia: obraz składa i koduje aplikacja (karta graficzna), dźwięk miksuje aplikacja ---------- */
  // Wejścia FFmpeg: H.264 (gotowe klatki) przez stdin i PCM 48 kHz przez lokalne gniazdo TCP; obraz bez przerabiania,
  // dźwięk → AAC. Wspólny początek i zgodność obu osi czasu pilnuje avsync.ts.
  // o.raw — { w, h, format } klatki od aplikacji (koder FFmpeg o.encoder); bez — gotowe H.264 z karty (WebCodecs).
  // o.dry — próba kodera bez wysyłania (test w „Jakości”): bez dźwięku, wynik do nikąd, bez wznawiania.
  async startStudio(o) {
    if (this.want) return this.state
    if (!o?.dry && (!o?.url || !o?.key)) throw new Error('Brak adresu albo klucza transmisji YouTube.')
    if (o.raw && !RAW_FMT[o.raw.format]) throw new Error('Nieznany format klatek: ' + o.raw.format)
    this.want = { ...o, studio: true }
    this.skipped = 0; this.choked = false; this.owe = 0
    this.emitState({ dry: !!o.dry, starting: true, running: false, error: '', restarts: 0, drop: 0, previewUrl: '', fps: 0, speed: '', time: '', encoder: o.raw ? studioEncoder(o.encoder, 0, 30).name : 'karta graficzna (studio)', backlog: 0, stalled: false, skipped: 0, target: +o.kbps || 0 })
    await this.launchStudio()
    return this.state
  }
  async launchStudio() {
    const o = this.want
    if (!o) return
    const port = await new Promise<number>(r => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as any).port; s.close(() => r(p)) }) })
    let log = ''
    const fps = [25, 30, 50, 60].includes(+o.fps) ? +o.fps : 30
    const kbps = +o.kbps || 6800
    // czas klatki obrazu = jej numer / kl./s (nie chwila przyjścia przez rurę — ta drga razem z IPC i zegarem Windows).
    // Aplikacja pilnuje, żeby klatek było dokładnie tyle, ile upłynęło czasu (spóźnienie → powtórzona klatka,
    // pominięcie tutaj → oddane do nadrobienia, „owe”), a dźwięk jest dokładany do tej samej osi (avsync.ts).
    const video = o.raw
      ? ['-thread_queue_size', '64', '-f', 'rawvideo', '-pix_fmt', RAW_FMT[o.raw.format], '-s', o.raw.w + 'x' + o.raw.h, '-framerate', String(fps), '-i', 'pipe:0']
      : ['-thread_queue_size', '512', '-fflags', '+genpts', '-probesize', '500000', '-analyzeduration', '0', '-framerate', String(fps), '-f', 'h264', '-i', 'pipe:0']
    const venc = o.raw ? [...studioEncoder(o.encoder, kbps, fps).args, ...(o.raw.format === 'I420' ? BT709 : [])] : ['-c:v', 'copy']
    const audio = o.dry ? [] : ['-thread_queue_size', '512', '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', `tcp://127.0.0.1:${port}?listen=1`]
    const aenc = o.dry ? ['-an'] : ['-map', '1:a', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2']
    const out = o.dry ? ['-f', 'null', '-'] : ['-f', 'flv', o.url.replace(/\/$/, '') + '/' + o.key]
    const proc = spawn(ffmpegPath(), ['-hide_banner', '-loglevel', 'info', '-stats', '-stats_period', '1', ...video, ...audio, '-map', '0:v', ...venc, ...aenc, ...out], { windowsHide: true })
    this.owe = 0 // nowy FFmpeg — nowa oś czasu, nic do nadrabiania
    if (o.raw) this.frameBytes = o.raw.format === 'I420' ? o.raw.w * o.raw.h * 3 / 2 : o.raw.w * o.raw.h * 4
    this.proc = proc
    this.note(proc)
    // FFmpeg nie odbiera (komputer albo internet stoi): ponad ~2 s zaległości pomijamy — avsync uzupełni dziurę ciszą
    const link = this.audio = { socket: null, queue: [], sync: null }
    link.sync = new AvSync(fps, b => { if (link.socket) link.socket.write(b); else if (link.queue.length < 1000) link.queue.push(b) }, this.ahead)
    proc.stdin.on('error', () => {})
    // dźwięk: łączymy się z FFmpeg, gdy otworzy gniazdo (po wczytaniu początku obrazu)
    const connect = (tries = 0) => {
      if (this.proc !== proc) return
      const sock = net.connect(port, '127.0.0.1')
      sock.on('connect', () => { if (this.proc !== proc || !this.audio) { sock.destroy(); return } this.audio.socket = sock; for (const b of this.audio.queue) sock.write(b); this.audio.queue = [] })
      sock.on('error', () => { if (this.audio && !this.audio.socket && tries < 100) setTimeout(() => connect(tries + 1), 200) })
    }
    if (!o.dry) connect()
    this.emit('needKey')
    // co sekundę: ile obrazu czeka na wysłanie (internet nie nadąża → rośnie) i czy FFmpeg w ogóle coś wysyła
    this.watch(proc, +o.kbps || 6800)
    proc.stderr.on('data', chunk => {
      const text = chunk.toString()
      log = (log + text).slice(-4000)
      const m = text.match(/frame=\s*(\d+)\s+fps=\s*([\d.]+).*?time=(\S+)\s+bitrate=\s*(\S+).*?speed=\s*(\S+)/)
      const ok = v => (v && v !== 'N/A' ? v : '')
      if (process.env.KNS_STREAM_DEBUG) process.stderr.write(text)
      // obraz bez przerabiania — FFmpeg nie podaje klatek, tylko czas i przepływność
      const tm = (text.match(/time=(\S+)/g) || []).pop()?.slice(5), br = (text.match(/bitrate=\s*(\S+)/g) || []).pop()?.replace(/bitrate=\s*/, '')
      if (ok(tm)) { this.progress(tm); encoded = true }
      if (m && ok(m[3])) this.emitState({ running: true, starting: false, error: '', fps: Math.round(+m[2]), time: m[3].replace(/\.\d+$/, ''), bitrate: ok(m[4]), speed: ok(m[5]) })
      else if (ok(tm)) this.emitState({ running: true, starting: false, error: '', fps, time: tm.replace(/\.\d+$/, ''), bitrate: ok(br) })
    })
    let encoded = false // koder dał choć jedną klatkę
    proc.on('exit', code => {
      // spóźniony koniec poprzedniego procesu (np. po teście kodera) nie rusza bieżącego
      if (this.proc !== proc) return
      this.proc = null
      try { this.audio?.socket?.destroy() } catch { /* zamknięte */ }
      this.audio = null
      if (!this.want) { this.emitState({ running: false, starting: false }); return }
      // koder nie ruszył (sterownik, brak karty) — wznawianie nic nie da
      const trouble = o.raw && !encoded ? encoderTrouble(log, o.encoder) : ''
      if (o.dry || trouble) { this.want = null; clearInterval(this.statsTimer); this.emitState({ running: false, starting: false, error: trouble || (code ? 'Koder zakończył pracę: ' + ((log.match(/\n([^\n]*(Error|error|Invalid|failed)[^\n]*)/) || [])[1] || 'kod ' + code).trim() : '') }); return }
      if ((proc as any).cut) { this.lostLink(() => this.launchStudio(), (proc as any).frozen); return }
      const reason = (log.match(/(I\/O error|Connection|Error opening|Invalid data|Broken pipe)[^\n]*/i) || [])[0] || 'FFmpeg zakończył pracę (kod ' + code + ').'
      this.emitState({ running: false, starting: true, restarts: this.state.restarts + 1, error: 'Przerwa w nadawaniu: ' + reason.trim() + '. Wznawiam za 3 s.' })
      setTimeout(() => { if (this.want && !this.proc) this.launchStudio() }, 3000)
    })
  }
  // Obraz z karty graficznej → FFmpeg. Gdy internet długo nie nadąża (zaległość > ~48 MB), zamiast zapychać pamięć
  // pomijamy klatki do następnej kluczowej (krótkie „zacięcie” u widzów, ale transmisja wraca na bieżąco).
  writeVideo(buf) {
    const stdin = this.proc?.stdin
    if (!this.want?.studio || !stdin?.writable) return
    const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength) // bez kopiowania (klatka 1080p to kilka MB)
    // surowe klatki (koder FFmpeg): każda jest pełnym obrazem — przy zatkaniu (ponad pół sekundy w kolejce) pomijamy pojedyncze
    // pominięte klatki oddajemy aplikacji do nadrobienia (powtórzeniami) dopiero, gdy rura znów przyjmuje — inaczej
    // nadrabianie dokładałoby klatki do zatkanej rury
    if (this.want.raw) {
      if (b.length !== this.frameBytes) return
      if (stdin.writableLength > this.frameBytes * Math.max(4, (+this.want.fps || 30) / 2)) { this.skipped = (this.skipped || 0) + 1; this.owe++; return }
      stdin.write(b); this.audio?.sync?.video(performance.now()); this.payBack(); return
    }
    const bps = (+this.want.kbps || 6800) * 125 // bajty na sekundę obrazu
    if (stdin.writableLength > Math.max(2e6, bps * 4)) { if (!this.choked) { this.choked = true; this.emit('needKey') } }
    if (this.choked) {
      if (stdin.writableLength > Math.max(5e5, bps) || !isKeyFrame(b)) { this.skipped = (this.skipped || 0) + 1; this.owe++; if (this.skipped % 30 === 1) this.emit('needKey'); return }
      this.choked = false
    }
    stdin.write(b); this.audio?.sync?.video(performance.now()); this.payBack()
  }
  // Komputer stał ponad 10 s: tych klatek obrazu nie nadrabiamy, a dźwięk idzie według zegara — bez nowego początku byłby
  // spóźniony o całą przerwę do końca transmisji. Nowy FFmpeg liczy obraz i dźwięk od zera; YouTube łączy dalszy ciąg sam.
  resync() {
    const proc = this.proc as any
    if (!this.want?.studio || this.want.dry || !proc || proc.cut) return
    proc.cut = true; proc.frozen = true
    proc.kill()
  }
  payBack() { if (this.owe) { this.emit('owe', this.owe); this.owe = 0 } }
  writeAudio(buf) {
    if (!this.want?.studio || !this.audio) return
    if (this.audio.socket?.writableLength >= 400000) return
    this.audio.sync.audio(Buffer.from(buf), performance.now())
  }
  // Dźwięk przychodzi spóźniony za obrazem: o tyle ms go przyspieszyć (także w trakcie — bez przerwy w obrazie).
  setAhead(ms) { this.ahead = Math.max(0, Math.min(1000, +ms || 0)); this.audio?.sync?.setAhead(this.ahead) }

  stop() {
    this.want = null
    clearInterval(this.statsTimer)
    const proc = this.proc
    if (proc) {
      try { proc.stdin.write('q') } catch { /* już zamknięty */ }
      setTimeout(() => { if (!proc.killed && proc.exitCode == null) proc.kill() }, 4000)
    }
    for (const c of this.preview.clients) c.end()
    this.preview.clients.clear()
    this.emitState({ dry: false, running: false, starting: false, fps: 0, bitrate: '', speed: '', error: '', backlog: 0, stalled: false })
    return this.state
  }
}

export { Streamer, listDevices, ffmpegPath, lyricsFilter, isKeyFrame }
