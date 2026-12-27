// Lista „Do sprawdzenia” przed startem: na stałe tylko najważniejsze punkty, reszta przy problemie.
// Uruchom: node tests/electron/test-gotowosc.mjs [folder na zrzuty]
import { app, wait } from './aplikacja.mjs'
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'
const a = await app({ profile: fs.mkdtempSync(path.join(os.tmpdir(), 'kns-pilot-')), port: 9484, w: 1366, h: 768 })
let ok = 0, all = 0
const t = (name, pass, got) => { all++; if (pass) ok++; console.log(pass ? 'OK  ' : 'ŹLE ', name, pass ? '' : JSON.stringify(got)) }
const rows = `[...document.querySelectorAll('.rpop-panel .rl-row')].map(r => r.querySelector('b').innerText + ':' + r.querySelector('i').className)`
try {
  await wait(1500)
  await a.ev(`s.applyAccess({status:'active',roles:['admin'],edit:true,manage:true}); s.settings.streamEngine='studio'; s.settings.deskLayout='cols'; s.settings.streamLyrics='remote'; s.settings.recAuto=false; s.role.value='stream'; await w(2500); byText('Później')?.click(); await w(200); document.querySelector('.rpop-btn').click(); await w(400); return 1`)
  let r = await a.ev(`return ${rows}`); const names = r.map(x => x.split(':')[0]); console.log('     ', r.join(', '))
  t('są cztery stałe punkty', ['YouTube', 'Kamera', 'Dźwięk', 'Rzutnik'].every(n => names.includes(n)), r)
  t('nie ma zbędnych punktów', !names.some(n => ['Nagrywanie', 'Zdjęcia', 'Miniatura', 'Napisy'].includes(n)), r)
  t('poza stałymi widać tylko problemy', r.filter(x => x.endsWith(':ok')).every(x => /^(YouTube|Kamera|Dźwięk|Rzutnik):/.test(x)), r)
  r = await a.ev(`return [document.querySelector('.rpop-btn b').innerText, document.querySelectorAll('.rpop-panel i.bad, .rpop-panel i.wait').length]`)
  t('liczba w nagłówku to liczba problemów', +r[0] === r[1], r)
  if (process.argv[2]) await a.shot(path.join(process.argv[2], 'gotowosc.png'))
  r = await a.ev(`s.settings.streamLyrics='local'; await w(300); return ${rows}`); t('rzutnik na tym komputerze — bez punktu „Rzutnik”', !r.some(x => x.startsWith('Rzutnik')), r)
  r = await a.ev(`const n = +document.querySelector('.rpop-btn b').innerText; document.querySelector('.rl-new').click(); await w(150); const i = document.querySelector('.rl-add input'); i.value = 'Bateria'; i.dispatchEvent(new Event('input')); await w(50); document.querySelector('.rl-add button').click(); await w(200); const m = +document.querySelector('.rpop-btn b').innerText; document.querySelector('.rl-own input').click(); await w(200); return [n, m, +document.querySelector('.rpop-btn b').innerText]`)
  t('własny punkt liczy się do odhaczenia', r[1] === r[0] + 1 && r[2] === r[0], r)
  t('brak błędów w konsoli', !a.errors.length, a.errors.slice(0, 3))
} finally { await a.close() }
console.log(`${ok}/${all}`); process.exitCode = ok === all ? 0 : 1
