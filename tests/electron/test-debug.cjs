// Eksport debug: dziennik na dysku, ukrywanie kluczy, ograniczanie powtórzeń, skrót transmisji i poprawny ZIP (rozpakowuje go Windows).
// node tests/electron/test-debug.cjs (po npm run build:main)
const assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const { execFileSync } = require('node:child_process')
const { createDebug } = require('../../dist-electron/main/debug.js')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kns-debug-')), KEY = 'abcd-1234-efgh-5678'
const rows = () => fs.readFileSync(path.join(dir, 'stream-dziennik.txt'), 'utf8').trim().split('\n').map(l => JSON.parse(l))
;(async () => {
  let t = Date.now()
  const d = createDebug({ dir: () => dir, home: 'C:\\Users\\jan', now: () => t })
  d.secret(KEY)
  // FFmpeg: wiersz w kawałkach, statystyki pominięte, klucz ukryty (znany i nieznany)
  d.ffmpeg("Output #0, flv, to 'rtmp://a.rtmp.youtube.com/live2/" + KEY.slice(0, 6)); d.ffmpeg(KEY.slice(6) + "':\nframe= 10 fps=30 time=00:00:01\r")
  d.ffmpeg('rtmps://b.example/live2/zupelnie-inny-klucz: I/O error\n')
  assert.equal(d.clean("textfile='C\\:/Users/jan/x.txt'"), "textfile='C\\:/Users/~/x.txt'")
  // stan: zmiana od razu, liczby najwyżej co 5 s
  const st = { running: true, starting: false, error: '', restarts: 0, encoder: 'x', time: '00:00:01', bitrate: '6000k' }
  d.stream(st); for (let i = 0; i < 11; i++) { t += 1000; d.stream(st) }
  // powtórki i zalew komunikatów
  for (let i = 0; i < 50; i++) d.log('konsola', 'to samo')
  t += 60000; for (let i = 0; i < 1000; i++) d.log('konsola', 'inny ' + i)
  t += 60000; d.log('konsola', 'C:\\Users\\jan\\plik', { token: 'tajne', remoteKey: 'x', ok: 1, pic: 'data:image/png;base64,AAAA' })
  d.flushSync()
  const r = rows(), of = k => r.filter(x => x.k === k)
  assert.equal(of('ffmpeg').length, 2); assert.equal(of('nadawanie').length, 1); assert.equal(of('wysyłka').length, 2)
  assert.equal(of('konsola').filter(x => x.m === 'to samo').length, 1); assert.match(of('powtórzone')[0].m, /49/)
  assert.ok(of('konsola').length <= 302); assert.equal(of('pominięte').length, 1)
  const end = r.at(-1); assert.equal(end.m, '~\\plik'); assert.deepEqual([end.d.token, end.d.remoteKey, end.d.ok, end.d.pic], ['[ukryte]', '[ukryte]', 1, '[dane 26 zn.]'])
  // telemetria dwóch transmisji, większa niż kawałek odczytu
  const pad = 'x'.repeat(300), row = (s, o) => JSON.stringify({ t: new Date(1.8e12 + s * 1000).toISOString(), fps: 30, dup: 0, skip: 0, lt: 0, ltMax: 0, cpu: 20, scene: 'ąę' + pad, ...o })
  const tele = [JSON.stringify({ t: 'a', start: 'native', fps: 30 }), ...Array.from({ length: 2000 }, (_, i) => row(i, i === 900 ? { fps: 12, dup: 18, cpu: 99, ltMax: 700 } : {})), 'zepsuty wiersz', JSON.stringify({ t: 'b', start: 'gpu', fps: 30 }), ...Array.from({ length: 10 }, (_, i) => row(i))].join('\n') + '\n'
  fs.writeFileSync(path.join(dir, 'stream-telemetria.txt'), tele)
  const zip = path.join(dir, 'x.zip')
  await d.exportTo(zip, { komputer: { wersja: '1', streamKey: KEY, opis: 'klucz ' + KEY }, pulpit: null })
  assert.ok(!fs.existsSync(zip + '.part'))
  const out = path.join(dir, 'out'); fs.mkdirSync(out)
  if (process.platform === 'win32') execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', zip, '-C', out]); else execFileSync('unzip', ['-q', zip, '-d', out])
  const read = n => fs.readFileSync(path.join(out, n), 'utf8')
  assert.equal(read('stream-telemetria.txt'), tele)
  const runs = JSON.parse(read('transmisje.json'))
  assert.equal(runs.length, 2); assert.equal(runs[0].sekund, 2000); assert.equal(runs[0].najmniejFps, 12); assert.equal(runs[0].sekundZaWolno, 1); assert.equal(runs[0].powtorzone, 18); assert.equal(runs[1].sekund, 10)
  for (const n of fs.readdirSync(out)) assert.ok(!read(n).includes(KEY) && !read(n).includes('zupelnie-inny'), 'klucz w ' + n)
  // źródło zostaje, a drugi eksport się nie wywraca
  assert.ok(fs.existsSync(path.join(dir, 'stream-telemetria.txt'))); await d.exportTo(zip, {})
  await assert.rejects(d.exportTo(path.join(dir, 'nie-ma', 'x.zip'), {}))
  console.log('debug: OK'); process.exit(0)
})().catch(e => { console.error(e); process.exit(1) })
