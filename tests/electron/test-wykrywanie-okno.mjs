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
  await a.ev(`u.songListen.clearRehearsal(); u.songListen.listen.rehearsing=true; u.songListen.listen.rehearsalOpen=true`)
  for (const [i, id] of [RODZI, LULAJ, RODZI].entries()) await hear(id, now + 1e6 + i * 60000)
  assert.equal(await live(), LULAJ)
  assert.deepEqual(await a.ev('return s.settings.rehearsal.songs.map(r=>r.id)'), [RODZI, LULAJ])
  assert.match(await a.ev(`return document.querySelector('.rh-now').innerText + document.querySelector('.rh-list').innerText`), /Śpiewają teraz: zwrotka[^]*TERAZ/)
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
