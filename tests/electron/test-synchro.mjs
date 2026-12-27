// Zgodność obrazu z dźwiękiem w tym, co wychodzi na YouTube: ukryta aplikacja dostaje kamerę i mikrofon, które błyskają i pikają
// w tej samej chwili (rytm strony /synchro, według zegara komputera), a test liczy różnicę w pliku odebranym przez lokalny serwer RTMP.
// Po npm run build: node tests/electron/test-synchro.mjs [native|gpu|x264] [ile startów] [o ile ms spóźniony mikrofon]
// Mikrofon spóźniony (minus — za wczesny): test klika „Zmierz” i „Ustaw”, a transmisja ma wyjść zgrana.
// Koder „native” — po npm run build:native. Wynik dodatni: dźwięk spóźnia się za obrazem.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pair } from '../../src/renderer/services/studio/avSyncMath.ts'

const mode = process.argv[2] || 'native', starts = +process.argv[3] || 2, micLate = +process.argv[4] || 0
const CDP = +process.env.KNS_CDP || 9354, PORT = CDP + 10100
const project = process.cwd(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kns-synchro-'))
const ffmpeg = path.join(project, 'node_modules/ffmpeg-static/ffmpeg.exe')
const wait = ms => new Promise(r => setTimeout(r, ms))

const env = { ...process.env, RZUTNIK_HIDDEN: '1', KNS_CUE_BASE: 'http://127.0.0.1:9', KNS_YT_BASE: 'http://127.0.0.1:9' }
delete env.ELECTRON_RUN_AS_NODE
const proc = spawn(path.join(project, 'node_modules/electron/dist/electron.exe'), ['.', '--user-data-dir=' + path.join(dir, 'profil'), '--remote-debugging-port=' + CDP, '--autoplay-policy=no-user-gesture-required'], { cwd: project, env, stdio: 'ignore' })

// Podstawione urządzenia: w każdym oknie (pulpit i „wizja”) ta sama chwila błysku — z zegara komputera.
const FAKE = `(() => {
  if (window.__synchro) return; window.__synchro = true
  const real = Date.now.bind(Date), AT = [0, 900, 2200, 3250, 4800, 5950, 7350, 8300], CYCLE = 9950, late = ${micLate}
  const md = navigator.mediaDevices
  if (!md) return
  const devs = [{ kind: 'videoinput', deviceId: 'cam', label: 'Blackmagic Design', groupId: 'a' }, { kind: 'audioinput', deviceId: 'mic', label: 'Audio (Blackmagic Design)', groupId: 'a' }]
  md.enumerateDevices = async () => devs.map(d => ({ ...d, toJSON() { return d } }))
  md.getUserMedia = async c => {
    if (c.video) {
      const cv = document.createElement('canvas'); cv.width = 640; cv.height = 360
      const x = cv.getContext('2d'), s = cv.captureStream(30); let k = 0
      const t = setInterval(() => { const now = (real() + Math.min(0, late)) % CYCLE, on = AT.some(a => now >= a && now < a + 160); x.fillStyle = on ? '#fff' : '#222'; x.fillRect(0, 0, 640, 360); x.fillStyle = '#555'; x.fillRect(k++ % 600, 340, 40, 20) }, 16)
      s.getVideoTracks()[0].addEventListener('ended', () => clearInterval(t))
      return s
    }
    const ac = new AudioContext({ sampleRate: 48000 }), o = ac.createOscillator(), g = ac.createGain(), d = ac.createMediaStreamDestination()
    o.frequency.value = 2000; g.gain.value = 0; o.connect(g); g.connect(d); o.start(); await ac.resume()
    let last = real() + 100
    setInterval(() => { const now = real(), base = Math.floor(now / CYCLE) * CYCLE; for (const c of [base, base + CYCLE]) for (const a of AT) { const t = c + a + Math.max(0, late); if (t <= last || t > now + 700) continue; last = t; const at = ac.currentTime + (t - now) / 1000; g.gain.setValueAtTime(0.5, at); g.gain.setValueAtTime(0, at + 0.16) } }, 200)
    return d.stream
  }
})()`

let browser, n = 0
const waiting = new Map(), sessions = new Map(), errors = []
const send = (method, params = {}, sessionId) => new Promise(r => { const id = ++n; waiting.set(id, r); browser.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })) })
for (let i = 0; i < 60 && !browser; i++) { await wait(250); try { const v = await (await fetch(`http://127.0.0.1:${CDP}/json/version`)).json(); browser = new WebSocket(v.webSocketDebuggerUrl) } catch { /* startuje */ } }
if (!browser) { proc.kill(); throw new Error('Aplikacja nie wystartowała') }
await new Promise(r => browser.addEventListener('open', r))
browser.addEventListener('message', e => {
  const m = JSON.parse(e.data)
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id) }
  if (m.method === 'Target.attachedToTarget') {
    const { sessionId, targetInfo, waitingForDebugger } = m.params
    if (targetInfo.type === 'page') {
      sessions.set(sessionId, targetInfo)
      send('Page.enable', {}, sessionId); send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE }, sessionId); send('Runtime.evaluate', { expression: FAKE }, sessionId)
    }
    if (waitingForDebugger) send('Runtime.runIfWaitingForDebugger', {}, sessionId)
  }
})
await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true })
const run = async (id, x) => { const r = await send('Runtime.evaluate', { expression: `(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms)); const s=window.rzutnik, u=window.rzutnikStream, st=u?.studio; ${x}})()`, awaitPromise: true, returnByValue: true }, id); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'błąd'); return r.result?.result?.value }
let main = ''
for (let i = 0; i < 60 && !main; i++) { await wait(250); for (const id of sessions.keys()) if (await Promise.race([run(id, 'return !!u?.studio'), wait(1500)]).catch(() => false)) { main = id; break } }

const ff = args => execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', ...args], { maxBuffer: 1 << 28, windowsHide: true })
// chwile, w których sygnał przechodzi z cichego/ciemnego na głośny/jasny
const rises = (v, at, off, gap) => { const out = []; let last = -9; v.forEach((x, i) => { const t = at(i); if (x > off && t - last > gap) out.push(t); if (x > off) last = t }); return out }
function measure(file) {
  const FPS = 120, RATE = 16000, W = RATE / 1000
  const img = ff(['-i', file, '-map', '0:v', '-vf', `fps=${FPS}:start_time=0,scale=16:9:flags=area,format=gray`, '-f', 'rawvideo', '-'])
  const lum = []; for (let i = 0; i + 144 <= img.length; i += 144) lum.push(img.subarray(i, i + 96).reduce((a, b) => a + b, 0) / 96)
  const raw = ff(['-i', file, '-map', '0:a', '-af', `aresample=${RATE}:async=1:first_pts=0`, '-ac', '1', '-f', 's16le', '-'])
  const pcm = new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length - raw.length % 2)), env2 = []
  for (let i = 0; i + W <= pcm.length; i += W) { let p = 0; for (let j = 0; j < W; j++) p = Math.max(p, Math.abs(pcm[i + j])); env2.push(p) }
  const flash = rises(lum, i => i / FPS, 130, 0.4), beep = rises(env2, i => i / 1000, 3000, 0.4)
  // nierówny rytm — pary są jednoznaczne; początek pliku pominięty
  const d = pair(flash.filter(t => t > 1).map(t => t * 1000), beep.map(t => t * 1000)).map(Math.round)
  return { flash: flash.length, beep: beep.length, d }
}
const med = a => [...a].sort((x, y) => x - y)[a.length >> 1]

const out = []
let fail = ''
try {
  if (!main) throw new Error('Brak okna pulpitu')
  await run(main, `s.applyAccess({status:'active',roles:['admin'],edit:true,manage:true}); s.settings.streamEngine='studio'; s.settings.studioAudio='Audio (Blackmagic Design)'; s.settings.studioCamera='Blackmagic Design'; s.settings.streamFps=30; s.settings.streamQuality='720'; s.settings.streamEncoder=${JSON.stringify(mode)}; s.settings.audioDelay=0; s.settings.audioFolded=false; s.settings.deskLayout='cols'; s.role.value='stream'; await w(2500); await u.setCamera('cam'); await u.setAudio('mic'); u.setScene('camera'); u.take(); await w(1500); return 1`)
  {
    // pomiar w aplikacji, tak jak robi to operator
    const got = await run(main, `const b=t=>[...document.querySelectorAll('button')].find(x=>x.innerText.trim().startsWith(t)); b('Później')?.click(); await w(300); b('Zmierz').click(); let r=''; for(let i=0;i<50;i++){ await w(500); r=document.querySelector('.sy-state')?.innerText||''; if(/przychodz/.test(r)) break } await w(3000); b('Później')?.click(); await w(400); r=document.querySelector('.sy-state').innerText; return r.replace(/\\n/g,' | ')`)
    const pic = await send('Page.captureScreenshot', { format: 'png' }, main); fs.writeFileSync(path.join(dir, 'pomiar.png'), Buffer.from(pic.result.data, 'base64'))
    const set = await run(main, `const b=t=>[...document.querySelectorAll('.sy button')].find(x=>x.innerText.trim().startsWith(t)); b('Ustaw')?.click(); await w(600); [...document.querySelectorAll('.sy button')].find(x=>x.innerText.trim()==='Zamknij')?.click(); await w(200); return s.settings.audioDelay`)
    console.log('pomiar w aplikacji: ' + got + ' → suwak ' + set + ' ms   (' + path.join(dir, 'pomiar.png') + ')')
    if (Math.abs(set + micLate) > 60) fail = `pomiar w aplikacji: suwak ${set} ms zamiast około ${-micLate}`
  }
  for (let i = 0; i < starts; i++) {
    const file = path.join(dir, 'start' + i + '.flv')
    const sink = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-listen', '1', '-i', `rtmp://127.0.0.1:${PORT}/live2/k`, '-c', 'copy', '-y', file], { windowsHide: true, stdio: 'ignore' })
    await wait(700)
    const raw = !['native', 'gpu'].includes(mode)
    const r = await run(main, `const r=await window.api.streamStartStudio({url:'rtmp://127.0.0.1:${PORT}/live2',key:'k',fps:30,kbps:3500,encoder:${JSON.stringify(mode)},raw:${raw ? "{w:1280,h:720,format:'I420'}" : 'null'}}); if(r?.error) return r.error; await u.startEncoding(${JSON.stringify(mode)}); return ''`)
    if (r) throw new Error(r)
    await wait(14000)
    await run(main, `u.stopEncoding(); await window.api.streamStop(); return 1`)
    await Promise.race([new Promise(res => sink.on('exit', res)), wait(6000)]); sink.kill()
    const m = measure(file); out.push(med(m.d))
    console.log(`${mode}, start ${i + 1}: dźwięk ${med(m.d) > 0 ? 'spóźniony' : 'za wcześnie'} o ${Math.abs(med(m.d))} ms   (pary: ${m.d.join(', ')}; błyski ${m.flash}, piki ${m.beep})`)
    await wait(800)
  }
} catch (e) { fail = e.message }
await run(main, 'window.close(); return 1').catch(() => {})
await wait(500); proc.kill(); browser.close()
const bad = fail || out.length < starts || out.some(x => !(Math.abs(x) <= 60))
console.log(fail ? 'BŁĄD: ' + fail : bad ? `BŁĄD: rozjazd większy niż 60 ms` : 'synchronizacja: OK')
await wait(500)
process.exit(bad ? 1 : 0)
