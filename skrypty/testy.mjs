// Wszystkie testy bez urządzeń i bez prawdziwych usług: baza (supabase/test-*.mjs na PGlite), ATEM, gimbal, YouTube, nadawanie.
// Najpierw npm run build:main, potem npm test. Poza listą: test-e2e-stream (okno Electrona), test-napisy (prawdziwa baza),
// test-stream-outage (na Linuksie nie wraca udawany serwer RTMP).
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'

const E = 'tests/electron/'
const list = [
  'tests/test-meta.mjs', ...['atem.cjs', 'gimbal.cjs', 'gimbal-drive.mjs', 'wznowienie.cjs', 'youtube.cjs', 'stream.cjs', 'stream-audio.cjs', 'studio-stream.cjs'].map(n => E + 'test-' + n),
  ...fs.readdirSync('supabase').filter(n => /^test-.*\.mjs$/.test(n)).map(n => 'supabase/' + n),
]
const bad = []
for (const file of list) {
  const r = spawnSync(process.execPath, [file], { encoding: 'utf8', timeout: 120000 })
  const ok = r.status === 0
  console.log((ok ? 'OK    ' : 'BŁĄD  ') + file)
  if (!ok) { bad.push(file); console.log((r.stdout + r.stderr).split('\n').slice(-40).join('\n')) }
}
console.log(`\n${list.length - bad.length} z ${list.length} testów przeszło.`)
if (bad.length) { console.log('Nie przeszły: ' + bad.join(', ')); process.exit(1) }
