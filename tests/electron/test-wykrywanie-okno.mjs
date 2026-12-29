// Wykrywanie pieśni w ukrytej aplikacji: podpowiedź, „Pokaż”, samodzielne włączanie, pierwszeństwo ręcznego sterowania, kolejność z próby.
// Usłyszany tekst jest podstawiony (bez modelu mowy i mikrofonu), profil świeży, sieć okna odcięta.
// Uruchom (po npm run build): node tests/electron/test-wykrywanie-okno.mjs [plik.png — zrzut okienka]
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { app } from './aplikacja.mjs'

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'kns-piesni-'))
const songs = JSON.parse(fs.readFileSync(new URL('../../przyklady/baza-piesni.json', import.meta.url), 'utf8')).songs.map(s => ({ ...s, type: 'song' }))
const [RODZI, ZORZE, LULAJ] = ['Bóg się rodzi', 'Kiedy ranne', 'Lulajże'].map(t => songs.find(s => s.title.startsWith(t)).id)
const SONG = {
  [RODZI]: 'podnieś rękę Boże dziecię błogosław ojczyznę miłą w dobrych radach w dobrym bycie wspieraj jej siłę swą siłą',
  [ZORZE]: 'kiedy rany wstają zorze tobie ziemia tobie może tobie śpiewa żywioł wszelki bądź pochwalon boże wielki',
  [LULAJ]: 'zamknijże znużone płaczem powieczki utulże zemdlone łkaniem usteczki',
}
const a = await app({ profile, port: 9361, args: ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'], env: { KNS_WHISPER_DIR: path.join(profile, 'brak') } })
try {
  assert.ok(await a.until('return !!s && s.loaded.value'))
  await a.ev(`s.role.value='display'; s.songs.value=${JSON.stringify(songs)}; s.settings.service=[{key:'a',songId:'${ZORZE}'},{key:'b',songId:'${RODZI}',order:[4,0]},{key:'c',songId:'${LULAJ}'}]; await w(400)`)
  const hear = (id, at) => a.ev(`u.songListen.heard(${JSON.stringify(SONG[id])}, ${at}); u.songListen.heard(${JSON.stringify(SONG[id])}, ${at} + 6000); await w(500)`)
  const live = () => a.ev('return s.liveId.value')
  const now = Date.now()

  assert.equal(await a.ev('return u.songListen.listen.on || !!s.settings.listenAuto'), false, 'domyślnie wyłączone')
  // podpowiedź: nic nie zmienia na rzutniku, „Pokaż” otwiera śpiewaną zwrotkę (kolejność z próby: 5. zwrotka jest pierwsza)
  await hear(RODZI, now)
  assert.equal(await live(), null)
  assert.match(await a.ev(`return document.querySelector('.lh')?.innerText || ''`), /Bóg się rodzi/)
  if (process.argv[2]) await a.shot(process.argv[2])
  await a.ev(`await clk('Pokaż','.lh button'); await w(900)`)
  assert.equal(await live(), RODZI)
  assert.equal(await a.ev('return s.songIndex.value'), 0)
  assert.equal(await a.ev(`return !!document.querySelector('.lh')`), false)

  // automat wyłączony: tylko podpowiedź; świeża ręczna zmiana: automat czeka; potem włącza sam
  await hear(LULAJ, now + 60000)
  assert.equal(await live(), RODZI)
  await a.ev('s.settings.listenAuto=true')
  await hear(LULAJ, now + 5000)
  assert.equal(await live(), RODZI, 'chwilę po ręcznej zmianie automat nic nie rusza')
  await hear(LULAJ, now + 90000)
  assert.equal(await live(), LULAJ)
  // ukryty rzutnik zostaje ukryty
  await a.ev('s.toggleHidden(true); await w(200)')
  await hear(ZORZE, now + 180000)
  assert.equal(await live(), LULAJ)
  await a.ev('s.toggleHidden(false); await w(200)')
  await hear(ZORZE, now + 240000)
  assert.equal(await live(), ZORZE)
  // ręcznie zdjęta pieśń nie wraca, choć zespół dalej ją śpiewa
  await a.ev(`s.selectedId.value='${LULAJ}'; await w(200); await s.goLive(); await w(300)`)
  await hear(ZORZE, Date.now() + 60000)
  assert.equal(await live(), LULAJ)

  // próba: zapisuje kolejność, nic nie włącza; ustawienie listy zachowuje kolejność zwrotek
  await a.ev(`u.songListen.clearRehearsal(); u.songListen.listen.rehearsing=true; u.songListen.listen.rehearsalOpen=true; u.songListen.listen.state='on'; u.songListen.listen.sound=true`)
  for (const [i, id] of [RODZI, LULAJ, RODZI].entries()) await hear(id, now + 1e6 + i * 60000)
  assert.equal(await live(), LULAJ)
  assert.deepEqual(await a.ev('return s.settings.rehearsal.songs.map(r=>r.id)'), [RODZI, LULAJ])
  assert.match(await a.ev(`return document.querySelector('.rh-now').innerText + document.querySelector('.rh-list').innerText`), /Śpiewają teraz: zwrotka[^]*TERAZ/)
  // słowa śpiewanej zwrotki do sprawdzenia; chip pokazuje słowa, a nie usuwa
  assert.ok(await a.ev(`u.songListen.listen.text='bóg się rodzi'; await w(100); return document.querySelector('.rh-now .rw-verse').innerText.includes('…') && document.querySelector('.rh-now .rw-heard').innerText.includes('bóg się rodzi')`))
  const chips = await a.ev(`return $$('.rh-list .now .rh-chip').length`)
  await a.ev(`$$('.rh-list .now .rh-chip')[0].click(); await w(100)`)
  assert.deepEqual(await a.ev(`return [$$('.rh-list .now .rh-chip').length, $$('.rh-verse p').length]`), [chips, 1])
  // cała zwrotka po najechaniu
  const tip = await a.ev(`const c=$$('.rh-list .now .vt')[0]; c.dispatchEvent(new PointerEvent('pointerenter')); await w(50); const n=$$('.vt-box span').length; c.dispatchEvent(new PointerEvent('pointerleave')); await w(50); return [n > 1, $$('.vt-box').length]`)
  assert.deepEqual(tip, [true, 0])
  // pieśń zaśpiewana przed włączeniem zapisu: przycisk i przeciąganie
  const order = () => a.ev('return s.settings.rehearsal.songs.map(r=>r.id)')
  await a.ev(`$$('button').find(b=>b.ariaLabel?.startsWith('Na początek')).click(); await w(100)`)
  assert.deepEqual(await order(), [ZORZE, RODZI, LULAJ])
  await a.ev(`const L=()=>$$('.rh-list li[draggable]'), dt=new DataTransfer(), r=L()[2].getBoundingClientRect(), f=(t,n)=>t.dispatchEvent(new DragEvent(n,{bubbles:true,cancelable:true,dataTransfer:dt,clientX:r.x+9,clientY:r.bottom-3})); f(L()[0],'dragstart'); await w(50); f(L()[2],'dragover'); await w(50); f(L()[2],'drop'); await w(100)`)
  assert.deepEqual(await order(), [RODZI, LULAJ, ZORZE])
  await a.ev(`u.songListen.dropRehearsed('${ZORZE}'); await w(50)`)
  // małe okienko: przeciąganie, granice ekranu, powiększenie; zapis trwa dalej
  await a.ev(`$$('.iconbtn').find(b=>b.ariaLabel==='Zmniejsz do okienka').click(); await w(200)`)
  const box = () => a.ev(`const r=document.querySelector('.rm').getBoundingClientRect(); return { x: r.x, y: r.y, inside: r.x >= 0 && r.y >= 0 && r.right <= innerWidth && r.bottom <= innerHeight }`)
  const mouse = (type, x, y) => a.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 })
  const drag = async (x, y) => { const b = await box(); await mouse('mousePressed', b.x + 50, b.y + 14); await mouse('mouseMoved', x + 50, y + 14); await mouse('mouseReleased', x + 50, y + 14); await a.ev('await w(150)'); return box() }
  const moved = await drag(200, 100)
  assert.ok(Math.abs(moved.x - 200) < 2 && Math.abs(moved.y - 100) < 2, JSON.stringify(moved))
  assert.ok((await drag(-900, 5000)).inside)
  assert.equal(await a.ev('return u.songListen.listen.rehearsing'), true)
  await a.ev(`$$('.iconbtn').find(b=>b.ariaLabel==='Powiększ ekran próby').click(); await w(200)`)
  // ręczne poprawki: zwrotki i kolejność pieśni
  await a.ev(`u.songListen.setRehearsedOrder('${RODZI}',[4,0]); u.songListen.setRehearsedOrder('${LULAJ}',[]); u.songListen.moveRehearsed('${LULAJ}',-1); u.songListen.moveRehearsed('${LULAJ}',1); await clk('Zakończ próbę'); await w(300)`)
  assert.equal(await a.ev('return u.songListen.listen.on'), false)
  if (process.argv[2]) await a.shot(process.argv[2].replace(/\.png$/, '-okienko.png'))
  await a.ev(`await clk('Ustaw na nabożeństwo')`)
  assert.deepEqual(await a.ev('return JSON.stringify(s.settings.service.map(e=>[e.songId,e.order||null]))').then(JSON.parse), [[RODZI, [4, 0]], [LULAJ, null], [ZORZE, null]])
  await a.ev(`$$('.iconbtn').find(b=>b.ariaLabel==='Pieśń po śpiewie').click(); await w(500)`)
  assert.match(await a.ev(`return document.querySelector('.ln-dl')?.innerText || ''`), /199 MB/)
  const errors = a.errors.filter(e => !/ERR_NAME_NOT_RESOLVED|Failed to fetch|Failed to load/.test(e))
  assert.deepEqual(errors, [])
  console.log('Wykrywanie pieśni w oknie: przeszło.')
} finally { await a.close(); fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }) }
