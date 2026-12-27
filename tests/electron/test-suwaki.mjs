// Suwaki (wypełnienie), przełączniki i dymki „i”. Uruchom: node tests/electron/test-suwaki.mjs [folder na zrzuty]
import { app, wait } from './aplikacja.mjs'
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'
const a = await app({ profile: fs.mkdtempSync(path.join(os.tmpdir(), 'kns-pilot-')), port: 9482, w: 1366, h: 768 })
let ok = 0, all = 0
const t = (name, pass, got) => { all++; if (pass) ok++; console.log(pass ? 'OK  ' : 'ŹLE ', name, pass ? '' : JSON.stringify(got)) }
try {
  await wait(1500)
  await a.ev(`s.applyAccess({status:'active',roles:['admin'],edit:true,manage:true}); s.settings.audioFolded=false; s.settings.streamEngine='studio'; s.settings.deskLayout='cols'; s.role.value='display'; await w(1500); byText('Później')?.click(); return 1`)
  const fill = sel => `(() => { const r = document.querySelector('${sel}'); return [parseFloat(r.style.getPropertyValue('--od')), parseFloat(r.style.getPropertyValue('--do'))] })()`
  let r = await a.ev(`return ${fill('#lVol')}`); t('suwak wypełniony od razu do wartości', r[0] === 0 && r[1] === 25, r)
  r = await a.ev(`const v = document.querySelector('#lVol'); v.value = 0.8; v.dispatchEvent(new Event('input', { bubbles: true })); await w(200); return [${fill('#lVol')}[1], v.closest('.props').innerText.includes('80%')]`); t('przesunięcie zmienia wypełnienie i liczbę', Math.round(r[0]) === 80 && r[1], r)
  r = await a.ev(`const b = document.querySelectorAll('.props button.info-tip')[1], c = document.querySelector('.props .check .sw'), was = c.checked; b.click(); await w(200); const box = document.querySelector('.info-tip-box'); return [was === c.checked, box?.innerText.length]`); t('dymek „i” otwiera się i nie przestawia przełącznika', r[0] && r[1] > 20 && r[1] < 160, r)
  r = await a.ev(`const c = document.querySelector('.props .check .sw'), was = c.checked; c.closest('label').click(); await w(200); return [was, c.checked]`); t('klik w wiersz przestawia przełącznik', r[0] !== r[1], r)
  r = await a.ev(`s.role.value='stream'; await w(2200); s.settings.audioGain = -12; const g = document.querySelector('.am-gain input'); g.value = -12; g.dispatchEvent(new Event('input', { bubbles: true })); await w(200); return [${fill('.am-gain input')}, +g.min, +g.max]`); t('wzmocnienie poniżej zera wypełnia się od środka w lewo', r[0][1] === 50 && r[0][0] < 50, r)
  await a.ev(`s.role.value='display'; await w(1200); document.querySelector('[title*="Zaznacz"],[aria-label*="Zaznacz"]')?.click(); await w(400); return 1`)
  if (process.argv[2]) await a.shot(path.join(process.argv[2], 'su-pola.png'))
  t('brak błędów w konsoli', !a.errors.length, a.errors.slice(0, 3))
} finally { await a.close() }
console.log(`${ok}/${all}`); process.exitCode = ok === all ? 0 : 1
