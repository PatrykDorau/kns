// Wykrywanie pieśni po śpiewie: dopasowanie zniekształconych transkrypcji do bazy. Bez dźwięku, modelu mowy, bazy i okna —
// transkrypcje są wymyślone (typowe błędy rozpoznawania), więc test nie mówi nic o jakości samego rozpoznawania śpiewu.
// Uruchom: node tests/test-wykrywanie-piesni.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { buildIndex, matchSong, words } from '../src/renderer/services/songDetect/match.ts'
import { quickIndex, quickMatch } from '../src/renderer/services/songDetect/quick.ts'
import { SongTracker, applyRehearsal, mayShow, nextOnList } from '../src/renderer/services/songDetect/tracker.ts'

const base = JSON.parse(fs.readFileSync(new URL('../przyklady/baza-piesni.json', import.meta.url), 'utf8')).songs
const byTitle = t => base.find(s => s.title.startsWith(t)).id
const RODZI = byTitle('Bóg się rodzi'), ZORZE = byTitle('Kiedy ranne'), LULAJ = byTitle('Lulajże')
// pieśni wymyślone na potrzeby testu: wspólny refren i podobne słownictwo
const REF = 'Chwała Tobie, Panie mój,\nTy prowadzisz mnie przez noc,\nw Twoich dłoniach życie mam'
const songs = [...base,
  { id: 'brzeg', title: 'Nad brzegiem', text: `[1] Stoję dziś nad brzegiem rzeki\ni wyglądam światła dnia,\nwoda niesie dawne lęki,\na Twój pokój we mnie trwa\n\n[R] ${REF}\n\n[2] Kiedy wiatr rozwiewa ślady\ni zasypia cały świat,\nTy odnajdziesz mnie w ciemności,\npoliczyłeś każdy ślad\n\n[R] ${REF}` },
  { id: 'gora', title: 'Na górze', text: `Wchodzę dziś na stromą górę,\nkamień rani stopy me,\nlecz Twe słowo jest jak skrzydło,\nponad chmury niesie mnie\n\n${REF}\n\nGdy na szczycie stanę cicho,\nzobaczę dolin złoty blask` },
  { id: 'krotka', title: 'Alleluja', text: 'Alleluja, alleluja,\nalleluja, amen' },
  { id: 'blizniak', title: 'Lulajże (kopia)', text: base.find(s => s.id === LULAJ).text },
]
const ix = buildIndex(songs)
const id = (text, service) => matchSong(ix, text, service)?.id ?? null
let n = 0
const test = (name, f) => { f(); n++; console.log('OK  ' + name) }

test('właściwa pieśń mimo błędów rozpoznania', () => {
  assert.equal(id('bóg się rodzi mocno chleje pan niebiosów obnarzony ogień krzepnie blask ciemnieje ma granicę nieskończony'), RODZI)
  assert.equal(id('Kiedy rany wstają zorze, tobie ziemie, tobie może, tobie śpiewa żywioł szelki, bądź pochwalą Boże wielki'), ZORZE)
  assert.equal(id('stoje dzis nat brzegiem żeki i wyglondam światła nia woda nie sie dawne lenki a twój pokuj we mnie trwa'), 'brzeg')
})
test('bez polskich znaków i interpunkcji', () => assert.equal(id('bog sie rodzi moc truchleje pan niebiosow obnazony ogien krzepnie blask ciemnieje'), RODZI))
test('od środka pieśni, zgubione słowa', () => {
  assert.equal(id('rękę Boże dziecię błogosław ojczyznę w dobrych radach bycie wspieraj siłę swą siłą'), RODZI)
  assert.equal(matchSong(ix, 'podnieś rękę Boże Dziecię błogosław ojczyznę miłą w dobrych radach w dobrym bycie').verse, 4)
})
test('powtórzony refren i zwrotka w innej kolejności niż w tekście', () => {
  const ref = 'a słowo ciałem się stało i mieszkało między nami '
  assert.equal(id(ref + ref + 'cóż masz niebo nad ziemiany bóg porzucił szczęście swoje ' + ref), RODZI)
})
test('sam wspólny refren dwóch pieśni: bez zgadywania', () => assert.equal(id(REF + ' ' + REF), null))
test('wspólny refren: rozstrzyga zwrotka', () => {
  assert.equal(id('kamień rani stopy me lecz twe słowo jest jak skrzydło ponad chmury niesie mnie ' + REF), 'gora')
  assert.equal(id('ty odnajdziesz mnie w ciemności policzyłeś każdy ślad ' + REF), 'brzeg')
})
test('wspólny refren: rozstrzyga lista na nabożeństwo', () => {
  assert.equal(id(REF, ['gora', ZORZE]), 'gora')
  assert.equal(id(REF, ['gora', 'brzeg']), null)
})
test('lista ma pierwszeństwo, ale nie zasłania pieśni spoza listy', () => assert.equal(id('stoję dziś nad brzegiem rzeki i wyglądam światła dnia woda niesie dawne lęki', ['gora', ZORZE]), 'brzeg'))
test('prawie ta sama pieśń pod innym tytułem: obie do wyboru, a z listy tylko ta z listy', () => {
  const twice = buildIndex([...songs, { id: 'inaczej', title: 'Wchodzę na górę', text: songs.find(s => s.id === 'gora').text.replace('blask', 'świt') }])
  const t = 'wchodzę dziś na stromą górę kamień rani stopy me lecz twe słowo jest jak skrzydło'
  const m = matchSong(twice, t)
  assert.deepEqual([m.id, m.other].sort(), ['gora', 'inaczej'])
  assert.deepEqual([matchSong(twice, t, ['inaczej', ZORZE])].map(x => [x.id, x.other]), [['inaczej', undefined]])
  const k = new SongTracker()
  for (let i = 0; i < 3; i++) assert.equal(k.push(t, i * 3000, twice, { service: [], liveId: m.other }), null, 'na rzutniku jest już jej druga wersja')
})
test('ta sama pieśń dwa razy w bazie: ta z listy', () => {
  const t = 'lulajże jezuniu moja perełko lulaj ulubione me pieścidełko zamknijże znużone płaczem powieczki'
  assert.ok([LULAJ, 'blizniak'].includes(id(t)))
  assert.equal(id(t, ['blizniak']), 'blizniak')
})

const SPEECH = [
  'Panie Jezu dziękujemy Ci za ten dzień za Twoją łaskę i za to że możemy być tutaj razem prosimy Cię prowadź nas przez ten tydzień dotykaj serc chorych i daj nam pokój w Twoje imię amen',
  'Dzisiaj chciałbym mówić o tym jak Bóg szuka człowieka otwórzmy ewangelię Łukasza rozdział piętnasty jest tam historia o synu który odszedł z domu i zmarnował cały majątek ojca',
  'Pamiętam kiedy byłem młody stałem kiedyś nad rzeką i myślałem o tym co dalej mój przyjaciel powiedział wtedy że życie to nie jest tylko praca i pieniądze ale relacje które budujemy',
  'Chwała Tobie Panie mój Boże bo jesteś dobry i wierny dziękuję za moją rodzinę za dzieci za zdrowie za wszystko co nam dajesz każdego dnia błogosław naszym domom i naszej wspólnocie',
  'W ogłoszeniach we wtorek o osiemnastej spotkanie grupki domowej w piątek próba zespołu a w niedzielę po nabożeństwie zapraszamy wszystkich na kawę i ciasto',
  // kazanie z cytatem z kolędy
  'Śpiewamy w święta bóg się rodzi moc truchleje i rzadko myślimy co to znaczy otóż autor chciał powiedzieć że cała potęga tego świata drży kiedy przychodzi na świat małe dziecko w ubogiej stajni gdzieś na końcu imperium',
]
test('modlitwa, kazanie i ogłoszenia: nic', () => { for (const s of SPEECH) for (const list of [[], songs.map(x => x.id)]) assert.equal(id(s, list), null, s) })
test('gra bez śpiewu (zmyślenia modelu): nic', () => {
  for (const s of ['', '[Muzyka]', '♪ ♪', '(muzyka) (oklaski)', 'Dziękuję za uwagę.', 'Napisy stworzone przez społeczność Amara.org', 'tak tak tak tak tak tak tak tak', 'la la la la la la la la la']) assert.equal(id(s, songs.map(x => x.id)), null, s)
})
test('niska pewność: kilka słów albo same strzępy', () => {
  assert.equal(id('bóg się rodzi'), null)
  assert.equal(id('alleluja alleluja alleluja amen'), null)
  assert.equal(id('pan ogień szum matka blask drzewo okno wielki ziemia cały droga między'), null)
})

test('podpowiedź: dopiero po potwierdzeniu, znika po ciszy', () => {
  const t = new SongTracker(), ctx = { service: [], liveId: null }
  assert.equal(t.push('stoję dziś nad brzegiem żeki i wyglądam', 0, ix, ctx), null)
  assert.equal(t.push('świata dnia woda niesie dawne', 6000, ix, ctx)?.id, 'brzeg')
  assert.equal(t.push('', 12000, ix, ctx)?.id, 'brzeg')
  assert.equal(t.push('', 40000, ix, ctx), null)
})
test('podpowiedź: nie dla pieśni na rzutniku, odrzucona nie wraca', () => {
  const v = 'bóg się rodzi moc truchleje pan niebiosów obnażony ogień krzepnie blask ciemnieje ma granice nieskończony'
  const t = new SongTracker()
  assert.equal(t.push(v, 0, ix, { service: [], liveId: RODZI }), null)
  assert.equal(t.push(v, 6000, ix, { service: [], liveId: null })?.id, RODZI)
  t.dismiss(7000)
  assert.equal(t.push(v, 12000, ix, { service: [], liveId: null }), null)
})
test('podpowiedź: przejście do następnej pieśni', () => {
  const t = new SongTracker(), ctx = { service: [RODZI, ZORZE], liveId: RODZI }
  t.push('a słowo ciałem się stało i mieszkało między nami', 0, ix, ctx)
  t.push('kiedy ranne wstają zorze tobie ziemia tobie morze', 6000, ix, ctx)
  assert.equal(t.push('tobie śpiewa żywioł wszelki bądź pochwalon boże wielki', 12000, ix, ctx)?.id, ZORZE)
})

test('następna według kolejności: rozstrzyga wspólny refren, ale nie przy tej, którą jeszcze śpiewają', () => {
  const list = ['brzeg', 'gora']
  assert.equal(matchSong(ix, REF, list, { next: 'gora' })?.id, 'gora')
  assert.equal(matchSong(ix, REF, list, { next: 'gora', live: 'brzeg' })?.id, 'brzeg')
  const t = new SongTracker()
  for (let i = 0; i < 5; i++) assert.equal(t.push(REF, i * 6000, ix, { service: list, liveId: 'brzeg', next: 'gora' }), null)
  assert.equal(matchSong(ix, 'bóg się rodzi moc truchleje pan niebiosów obnażony ogień krzepnie', list, { next: 'gora', live: 'brzeg' })?.id, RODZI)
})
test('następna według kolejności: mowa nadal nic nie włącza', () => { for (const s of SPEECH) for (const x of songs) assert.equal(matchSong(ix, s, songs.map(y => y.id), { next: x.id }), null, s) })
test('automat: tylko z listy, przy włączonym rzutniku i bez niedawnej ręcznej zmiany', () => {
  const ok = { on: true, listed: true, output: true, hidden: false, frozen: false, editing: false, liveType: 'song', sinceManual: 60000 }
  assert.equal(mayShow(ok), true)
  for (const x of [{ on: false }, { listed: false }, { output: false }, { hidden: true }, { frozen: true }, { editing: true }, { liveType: 'video' }, { liveType: 'web' }, { sinceManual: 5000 }]) assert.equal(mayShow({ ...ok, ...x }), false, JSON.stringify(x))
})
const LIST = [ZORZE, RODZI, 'brzeg', 'gora'], qx = quickIndex(songs.filter(s => LIST.includes(s.id)))
const quick = (text, more) => quickMatch(qx, text, more)?.id ?? null
test('następna z listy: wystarczy jedno–dwa pierwsze słowa, także zniekształcone', () => {
  assert.equal(quick('Stoje dziś', { next: 'brzeg' }), 'brzeg')
  assert.equal(quick('wchodze dzi na', { next: 'gora' }), 'gora')
  assert.equal(quick('Buk się', { next: RODZI }), RODZI)
  assert.equal(quick('Stoje dziś', { next: 'gora' }), null, 'inna niż następna potrzebuje więcej')
  assert.equal(quick('stoję dziś nad brzegiem', { next: 'gora' }), 'brzeg', 'zmieniona kolejność')
})
test('następna z listy zaczęta od innej zwrotki', () => assert.equal(quickMatch(qx, 'kiedy wiatr rozwiewa', { next: 'brzeg' })?.verse, 2))
test('szybkie rozpoznanie: mowa i zmyślenia modelu nic nie dają', () => {
  for (const next of LIST) for (const s of [...SPEECH, '', 'Muzyka', 'To jest...', 'Dzień dobry.', 'W tym odcinku...', 'Dziękuję.', 'Bóg', 'O']) assert.equal(quick(s, { next }), null, s)
})
test('po wstępie od razu, po mowie albo w trakcie pieśni dopiero po potwierdzeniu', () => {
  const run = (before, liveId = null) => {
    const t = new SongTracker(), ctx = { service: LIST, liveId, next: 'brzeg', quick: qx }
    before.forEach((s, i) => t.push(s, i * 1000, ix, ctx))
    return [0, 1].map(i => t.push('stoję dziś', (before.length + i) * 1000, ix, ctx)).map(h => h && [h.id, !!h.soft])
  }
  assert.deepEqual(run(['', 'Muzyka', '', 'To jest...', '']), [['brzeg', false], ['brzeg', false]])
  assert.deepEqual(run(Array(6).fill('i dlatego chciałbym wam dzisiaj opowiedzieć o tym')), [['brzeg', true], ['brzeg', false]])
  assert.deepEqual(run(Array(4).fill('kiedy ranne wstają zorze'), ZORZE), [['brzeg', true], ['brzeg', false]])
})
test('kolejność z próby', () => {
  const list = [{ key: 'a', songId: '1', order: [0, 1, 0] }, { key: 'b', songId: '2' }, { key: 'c', songId: '3' }]
  const got = applyRehearsal(list, ['3', '9', '1', '3'], songId => ({ key: 'n', songId }))
  assert.deepEqual(got.map(e => e.songId), ['3', '9', '1', '2'])
  assert.deepEqual(got[2], list[0])
  assert.equal(nextOnList(['3', '9'], null), '3'); assert.equal(nextOnList(['3', '9'], '3'), '9'); assert.equal(nextOnList(['3', '9'], '9'), null)
})

test('duża baza: 2000 pieśni, trafienie i czas', () => {
  // pieśni z losowych słów wszystkich tekstów (stałe ziarno) — wspólne słownictwo, inne zdania
  let seed = 7
  const rnd = k => (seed = (seed * 1103515245 + 12345) % 2147483648) % k
  const vocab = [...new Set(songs.flatMap(s => words(s.text)))]
  for (const w of [...vocab]) for (const end of ['em', 'ami', 'ego', 'owi', 'any']) vocab.push(w.slice(0, 6) + end)
  const many = Array.from({ length: 2000 }, (_, i) => ({ id: 'x' + i, title: '', text: Array.from({ length: 24 }, () => Array.from({ length: 6 }, () => vocab[rnd(vocab.length)]).join(' ')).join('\n') }))
  let t0 = performance.now()
  const big = buildIndex([...songs, ...many]), built = performance.now() - t0
  t0 = performance.now()
  assert.equal(matchSong(big, 'bóg się rodzi mocno chleje pan niebiosów obnarzony ogień krzepnie blask ciemnieje ma granicę nieskończony wzgardzony okryty chwałą śmiertelny król nad wiekami')?.id, RODZI)
  const took = performance.now() - t0
  for (const s of SPEECH) assert.equal(matchSong(big, s), null, s)
  console.log(`    indeks ${Math.round(built)} ms, dopasowanie ${Math.round(took)} ms`)
  assert.ok(took < 1000)
})
console.log(`\n${n} sprawdzeń przeszło.`)
