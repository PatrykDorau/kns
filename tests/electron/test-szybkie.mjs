// Szybkie akcje nad scenami: klik, edycja, usuwanie na dwa kliknięcia, włączanie i wyłączanie pasków.
// Ukryta aplikacja na świeżym profilu, po `npm run build`: node tests/electron/test-szybkie.mjs [folder na zrzuty]
import { app, wait } from './aplikacja.mjs'
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'
const out = process.argv[2], a = await app({ profile: fs.mkdtempSync(path.join(os.tmpdir(), 'kns-e2e-')), port: 9487, w: 1366, h: 768 })
let good = 0, all = 0
const ok = (n, v, info) => { all++; if (v) good++; console.log((v ? 'OK   ' : 'ŹLE  ') + n + (v ? '' : '  → ' + JSON.stringify(info ?? v))) }
const shot = n => out && a.shot(path.join(out, 'sz-' + n + '.png'))
const names = "$$('.run.quick .run-chip b').map(b=>b.innerText)", chip = n => "$$('.run.quick .run-chip').find(c=>c.querySelector('b').innerText==='" + n + "')"
try {
  await wait(1500)
  await a.ev(`s.applyAccess({status:'active',roles:['admin'],edit:true,manage:true}); s.settings.streamEngine='studio'; s.settings.deskLayout='cols'; s.settings.runCustom={'*':{hide:['kazanie#1']}}; s.role.value='stream'; await w(2500); byText('Później')?.click(); await w(300); return 1`)
  let r = await a.ev(`return ${names}`); ok('akcje na start, przebiegu nie widać', r.length === 6 && await a.ev("return !document.querySelector('.run:not(.quick)')"), r)
  await shot('pasek')
  r = await a.ev(`${chip('Kazanie')}.click(); await w(400); return [st.preview.scene, st.preview.lowerThird, st.program.lowerThird, ${chip('Kazanie')}.classList.contains('rdy')]`); ok('klik ustawia podgląd, wizja bez zmian', r[0] === 'camera' && r[1] && !r[2] && r[3], r)
  r = await a.ev(`byText('Na wizję','.desk-take button').click(); await w(700); return [st.program.lowerThird, ${chip('Kazanie')}.classList.contains('cur')]`); ok('po „Na wizję” akcja jest zaznaczona na czerwono', r[0] && r[1], r)
  r = await a.ev(`${chip('Koniec')}.click(); await w(300); const x=${chip('Koniec')}.classList.contains('rdy'); $$('.desk-scenes .sc')[0].click(); await w(300); return [x, ${chip('Koniec')}.classList.contains('rdy')]`); ok('wybór innej sceny gasi akcję na podglądzie', r[0] && !r[1], r)
  await a.ev("document.querySelector('.run.quick .run-edit').click(); await w(500); byText('Dodaj akcję').click(); await w(300); const i=document.querySelector('.re-names input'); i.value='Chrzest'; i.dispatchEvent(new Event('change',{bubbles:true})); await w(300); return 1")
  r = await a.ev(`return ${names}`); ok('dodana akcja jest na pasku', r.length === 7 && r.includes('Chrzest'), r)
  await wait(1500); await shot('edytor')
  r = await a.ev(`const q='[aria-label="Usuń punkt"]'; document.querySelector(q).click(); await w(200); const n=${names}.length; document.querySelector(q).click(); await w(300); return [n, ${names}.length]`); ok('usuwanie dopiero po drugim kliknięciu', r[0] === 7 && r[1] === 6, r)
  ok('przebieg nabożeństwa zostaje nietknięty', await a.ev("return JSON.stringify(s.settings.runCustom['*'])==='{\"hide\":[\"kazanie#1\"]}'"))
  await a.ev("document.querySelector('.re [aria-label=Zamknij]').click(); document.querySelector('[aria-label=\"Paski nad scenami\"]').click(); await w(300); $$('.bars-pop input')[1].click(); await w(400); return 1")
  ok('przebieg włączony obok akcji', await a.ev("return $$('.run').length===2")); await shot('oba')
  await a.ev("$$('.bars-pop input')[0].click(); await w(300); return 1"); ok('szybkie akcje wyłączone', await a.ev("return $$('.run').length===1&&!document.querySelector('.run.quick')"))
  await a.ev("$$('.bars-pop input')[1].click(); await w(300); return 1"); ok('oba wyłączone', await a.ev("return $$('.run').length===0"))
  await a.ev("$$('.bars-pop input')[0].click(); await w(300); return 1"); ok('szybkie akcje wracają', await a.ev("return $$('.run.quick .run-chip').length===6"))
  ok('bez błędów w konsoli', !a.errors.length, a.errors.slice(0, 3))
} finally { await a.close() }
console.log(good + '/' + all); process.exitCode = good === all ? 0 : 1
