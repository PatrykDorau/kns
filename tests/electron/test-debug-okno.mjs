// Eksport debug w prawdziwej (ukrytej) aplikacji: FFmpeg na martwy adres lokalny, ubicie aplikacji w trakcie, ponowne otwarcie i klik.
// Po npm run build: node tests/electron/test-debug-okno.mjs [folder na zrzuty]   (ok. pół minuty, bez prawdziwych usług)
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { app, wait } from './aplikacja.mjs'

const dir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'kns-debug-')); fs.mkdirSync(dir, { recursive: true })
const profile = path.join(dir, 'profil-' + Date.now()), KEY = 'tajny-klucz-12345', results = []
const ok = (name, cond, extra = '') => { results.push(!!cond); console.log((cond ? 'OK   ' : 'BŁĄD ') + name + (extra !== '' ? ' — ' + extra : '')) }
const desk = `setInterval(()=>{$$('button').find(b=>b.innerText.trim()==='Później')?.click()},200); s.settings.streamEngine='studio'; s.settings.streamLyricsKey='${KEY}-ustawienia'; s.settings.donateAccount='11112222333344445555'; s.applyAccess({status:'active',roles:['admin'],edit:true,manage:true}); s.role.value='stream'; await w(1500);`
let a = await app({ profile, port: 9396, env: { KNS_STREAM_TEST: '1' } })
try {
  await wait(1000)
  await a.ev(desk + `s.api.streamStart({url:'rtmp://127.0.0.1:9/live2',key:'${KEY}',video:'x',quality:'720'}); s.api.telemetry(JSON.stringify({t:new Date().toISOString(),start:'native',fps:30})); console.error('próbny błąd okna'); return 1`)
  const live = path.join(profile, 'stream-dziennik.txt'); for (let i = 0; i < 40 && !(fs.existsSync(live) && /# koniec[^]*Przerwa/.test(fs.readFileSync(live, 'utf8'))); i++) await wait(500)
  execFileSync('taskkill', ['/PID', String(a.proc.pid), '/T', '/F'], { stdio: 'ignore' }); await wait(1500) // awaria: tylko proces uruchomiony przez ten test
  a = await app({ profile, port: 9397 })
  await wait(1000); await a.ev(desk + 'return 1')
  ok('przycisk jest na pulpicie', await a.until(`return !!document.querySelector('.dbg:not(:disabled)')`)); await a.shot(path.join(dir, 'debug-przycisk.png'))
  await a.ev(`s.settings.railFolded=true; await w(700); return 1`); ok('zwinięta kolumna: sama ikona', await a.ev(`return $$('.dbg').length===1&&!!document.querySelector('.desk-rail .dbg')`)); await a.shot(path.join(dir, 'debug-zwinieta.png'))
  await a.ev(`s.settings.railFolded=false; await w(700); document.querySelector('.dbg').scrollIntoView(); return 1`)
  const t = Date.now(); await a.ev(`document.querySelector('.dbg').click(); return 1`)
  ok('eksport kończy się komunikatem', await a.until(`return !!document.querySelector('.dbg-note:not(.bad)')`, 20000), (await a.ev(`return document.querySelector('.dbg-note')?.innerText`) + ', ' + (Date.now() - t) + ' ms').replace(/\n/g, ' ')); await a.shot(path.join(dir, 'debug-gotowe.png'))
  const zip = fs.readdirSync(profile).find(n => /^KNS-debug-.*\.zip$/.test(n)), out = path.join(dir, 'zip-' + Date.now()); fs.mkdirSync(out)
  execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', path.join(profile, zip), '-C', out])
  const read = n => fs.readFileSync(path.join(out, n), 'utf8'), names = fs.readdirSync(out)
  const log = read('stream-dziennik.txt').trim().split('\n').map(l => JSON.parse(l)), app2 = log.filter(x => x.k === 'aplikacja').map(x => x.m)
  ok('pliki w paczce', ['komputer.json', 'pulpit.json', 'transmisje.json', 'stream-dziennik.txt', 'stream-telemetria.txt'].every(n => names.includes(n)), names.join(', '))
  ok('po awarii widać start bez końca', app2.join() === 'start,start', app2.join())
  ok('są komunikaty FFmpeg i przerwa w nadawaniu', log.some(x => x.k === 'ffmpeg' && /# start/.test(x.m)) && log.some(x => x.k === 'ffmpeg' && /# koniec/.test(x.m)) && log.some(x => x.k === 'nadawanie' && /Przerwa|połączenia/.test(x.m)))
  ok('jest błąd z okna', log.some(x => x.k === 'konsola' && x.m.includes('próbny błąd okna')))
  const all = names.map(read).join('\n'); ok('bez kluczy i konta', !all.includes(KEY) && !all.includes('11112222333344445555') && !all.includes(os.homedir()) && !all.includes('Users/' + os.userInfo().username))
  const p = JSON.parse(read('pulpit.json')), bad = Object.entries(p).filter(([, v]) => /^(błąd|brak odpowiedzi)/.test(String(v)))
  ok('cały stan pulpitu zebrany', !bad.length && p.studio?.wizja?.scena && Object.keys(p.ustawienia).length > 10, bad.map(b => b.join(' ')).join('; ') || Object.keys(p).join(', '))
  const k = JSON.parse(read('komputer.json')); ok('dane komputera', k.wersja && k.karta?.gpuDevice?.length && k.wolnyDyskGB > 0, k.procesor)
  ok('bez błędów w oknie', !a.errors.length, a.errors.join(' | '))
} finally { await a.close() }
console.log(`\n${results.filter(Boolean).length}/${results.length}`); process.exit(results.every(Boolean) ? 0 : 1)
