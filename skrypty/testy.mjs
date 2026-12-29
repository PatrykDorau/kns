// Wszystkie testy bez urządzeń i bez prawdziwych usług: baza (supabase/test-*.mjs na PGlite), ATEM, gimbal, YouTube, wznowienie.
// Najpierw npm run build:main, potem npm test. „npm test -- nadawanie” dokłada testy wysyłki przez FFmpeg — uruchamiać na komputerze
// z aplikacją: na GitHubie udawany serwer RTMP nie przyjmuje połączenia. Zawsze poza listą (okno Electrona): test-e2e-stream, test-wykrywanie-okno, test-pilot-telefon, test-podazanie-okno, test-debug-okno, test-synchro, test-miniatura, test-obciazenie;
// test-napisy (prawdziwa baza).
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'

const E = 'tests/electron/'
const list = [
  'tests/test-meta.mjs', 'tests/test-wykrywanie-piesni.mjs', ...['atem.cjs', 'gimbal.cjs', 'gimbal-drive.mjs', 'mapa-gimbala.mjs', 'wznowienie.cjs', 'zawieszenie.cjs', 'debug.cjs', 'avsync.cjs', 'pomiar-synchro.mjs', 'gimbal-powrot.mjs', 'podazanie.mjs', 'youtube.cjs', ...(process.argv.includes('nadawanie') ? ['stream.cjs', 'stream-audio.cjs', 'stream-outage.cjs', 'studio-stream.cjs'] : [])].map(n => E + 'test-' + n),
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
