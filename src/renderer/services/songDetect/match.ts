// Wykrywanie pieśni: usłyszane słowa (transkrypcja z błędami) → pieśń z bazy. Sama logika — bez dźwięku, okna i stanu aplikacji.
// Test: node tests/test-wykrywanie-piesni.mjs
//
// Liczą się ciągi słów w tej samej kolejności co w tekście pieśni, a nie pojedyncze słowa: modlitwa i kazanie używają tych samych
// słów co pieśni („Pan”, „łaska”, „chwała”), ale nie układają ich w te same zdania. Słowa rzadkie w bazie ważą więcej niż częste.

export interface SongLike { id: string, title: string, text: string }
export interface Match {
  id: string
  verse: number // zwrotka w tekście pieśni (od 0), w której kończy się to, co usłyszano
  cover: number // jaka część usłyszanych słów pasuje do pieśni (0…1, ważona)
  words: number // ile różnych słów pieśni rozpoznano
  sure: boolean // pewne — wystarczy jeden odsłuch
  other?: string // prawie ten sam tekst jest w bazie drugi raz (inny tytuł, wersja krótka) — wybiera człowiek
}

interface Entry { id: string, words: string[], verse: number[], set: Set<string> }
export interface SongIndex { songs: Entry[], weight: Map<string, number>, byWord: Map<string, number[]>, byLen: Map<number, string[]>, unknown: number }

const MIN_WORDS = 5 // tyle różnych słów pieśni trzeba usłyszeć
const RUN = 3 // krótsze ciągi zgodnych słów to przypadek
const COVER = { next: 0.34, service: 0.42, base: 0.55 } // najmniejsza zgodność: następna na liście / z listy nabożeństwa / z całej bazy
const RIVAL = 0.8 // druga pieśń musi być wyraźnie słabsza (jej wynik najwyżej tyle części wyniku pierwszej)
const TWIN = 0.8 // tyle wspólnych słów (krótszej z dwóch) — ta sama pieśń zapisana dwa razy
const SHORTLIST = 25

// „Rz” i „ż”, „ch” i „h” brzmią tak samo — rozpoznawanie myli je najczęściej.
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/g, 'l').replace(/rz/g, 'z').replace(/ch/g, 'h')
export const words = (s: string): string[] => fold(s).match(/[a-z]+/g) || []

// Bez śpiewu modele typu Whisper „słyszą” podpisy z filmów, na których się uczyły, i opisy dźwięków w nawiasach.
const GHOST = /napisy (stworzone|wykonane|przez|by)[^.\n]*|amara\.?\s?org|dzi[eę]kuj[eę] (bardzo )?za (uwag[eę]|ogl[aą]danie|obejrzenie)[^.\n]*|zapraszam na kolejn[^.\n]*|(sub|za)skrybuj[^.\n]*/gi
export const cleanHeard = (s: string) => s.replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|♪/g, ' ').replace(GHOST, ' ')

// Linijki do śpiewania z numerem zwrotki — tak samo jak parseSong w stores/live.ts: pusta linia rozdziela zwrotki, na początku bywa
// skrót „[R]”. Bez „x2”, „Ref.” i powtórzonych linijek (refren liczy się raz).
export function lines(text: string): { text: string, verse: number }[] {
  const seen = new Set<string>(), out: { text: string, verse: number }[] = []
  const list = (text || '').split(/\n[ \t]*\n/).map(v => v.trim().replace(/^\[([^\]\s]{1,3})\][ \t]*/, '').trim()).filter(Boolean)
  list.forEach((v, verse) => {
    for (const line of v.split('\n')) {
      const text = line.replace(/\(?\b(x\s?\d+|\d+\s?x)\b\)?|^\s*ref(ren)?\s*[.:]/gi, ' '), key = words(text).join(' ')
      if (!key || seen.has(key)) continue
      seen.add(key); out.push({ text, verse })
    }
  })
  return out
}
function entry(song: SongLike): Entry {
  const out: string[] = [], verse: number[] = []
  for (const l of lines(song.text)) for (const x of words(l.text)) { out.push(x); verse.push(l.verse) }
  return { id: song.id, words: out, verse, set: new Set(out) }
}

export function buildIndex(songs: SongLike[]): SongIndex {
  const list = songs.map(entry).filter(e => e.words.length >= MIN_WORDS)
  const byWord = new Map<string, number[]>()
  list.forEach((e, i) => { for (const w of new Set(e.words)) byWord.has(w) ? byWord.get(w)!.push(i) : byWord.set(w, [i]) })
  const n = list.length, weight = new Map<string, number>(), byLen = new Map<number, string[]>()
  for (const [w, at] of byWord) {
    weight.set(w, Math.log(1 + n / at.length) * (w.length <= 2 ? 0.25 : w.length === 3 ? 0.6 : 1))
    byLen.has(w.length) ? byLen.get(w.length)!.push(w) : byLen.set(w.length, [w])
  }
  return { songs: list, weight, byWord, byLen, unknown: Math.log(1 + n) * 0.6 }
}

// Odległość edycyjna z progiem (więcej niż max — zwraca max + 1).
function distance(a: string, b: string, max: number) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    let low = i
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (row[j] < low) low = row[j]
    }
    if (low > max) return max + 1
    prev = row
  }
  return prev[b.length]
}
// Ile liter może się różnić, żeby to nadal było to samo słowo.
const slack = (len: number) => (len < 4 ? 0 : len < 7 ? 1 : len < 10 ? 2 : 3)

// Słowa z bazy podobne do usłyszanego: słowo → podobieństwo (0…1).
function similar(ix: SongIndex, w: string) {
  const out = new Map<string, number>()
  if (ix.weight.has(w)) out.set(w, 1)
  const s = slack(w.length)
  for (let len = w.length - s; s && len <= w.length + s; len++) {
    for (const x of ix.byLen.get(len) || []) {
      if (x === w) continue
      const max = Math.min(s, slack(len)), d = max ? distance(w, x, max) : 1
      if (d <= max) out.set(x, (1 - d / Math.max(len, w.length)) ** 2)
    }
  }
  return out
}

interface Run { score: number, pairs: [number, number][] }
// Najlepszy wspólny ciąg słów (dopasowanie lokalne): wolno zgubić albo dołożyć słowo, ale każda dziura kosztuje.
function bestRun(heard: string[], sim: Map<string, number>[], used: boolean[], e: Entry, ix: SongIndex): Run {
  const n = heard.length, m = e.words.length, gap = ix.unknown * 0.4
  const H = new Float64Array((n + 1) * (m + 1)), from = new Uint8Array((n + 1) * (m + 1))
  let top = 0, at = 0
  for (let i = 1; i <= n; i++) {
    if (used[i - 1]) continue // to już wyjaśnił poprzedni ciąg
    for (let j = 1; j <= m; j++) {
      const k = i * (m + 1) + j, s = sim[i - 1].get(e.words[j - 1])
      const diag = H[k - m - 2] + (s ? s * ix.weight.get(e.words[j - 1])! : -gap)
      const up = H[k - m - 1] - gap, left = H[k - 1] - gap
      const v = Math.max(0, diag, up, left)
      H[k] = v
      from[k] = !v ? 0 : v === diag ? 1 : v === up ? 2 : 3
      if (v > top) { top = v; at = k }
    }
  }
  const pairs: [number, number][] = []
  for (let k = at; H[k] > 0 && from[k];) {
    const i = Math.floor(k / (m + 1)), j = k % (m + 1)
    if (from[k] === 1) { if (sim[i - 1].has(e.words[j - 1])) pairs.push([i - 1, j - 1]); k -= m + 2 } else k -= from[k] === 2 ? m + 1 : 1
  }
  return { score: top, pairs: pairs.reverse() }
}

function twins(a: Entry, b: Entry) {
  let n = 0
  for (const w of a.set) if (b.set.has(w)) n++
  return n >= TWIN * Math.min(a.set.size, b.set.size)
}
interface Scored { e: Entry, value: number, cover: number, words: number, verse: number }
function score(e: Entry, heard: string[], sim: Map<string, number>[], heavy: number[], total: number, ix: SongIndex): Scored {
  const used = heard.map(() => false), hit = new Set<string>()
  let value = 0, last = -1, verse = 0
  // zwrotka, potem refren, potem znowu zwrotka: kilka osobnych ciągów
  for (let r = 0; r < 6; r++) {
    const run = bestRun(heard, sim, used, e, ix)
    if (run.pairs.filter(([, j]) => e.words[j].length > 2).length < RUN) break
    for (const [i, j] of run.pairs) {
      used[i] = true
      value += heavy[i] * sim[i].get(e.words[j])!
      if (e.words[j].length > 2) hit.add(e.words[j])
      if (i > last) { last = i; verse = e.verse[j] }
    }
  }
  return { e, value, cover: total ? value / total : 0, words: hit.size, verse }
}

// Usłyszany tekst (ostatnie kilkadziesiąt sekund) → pieśń albo null, gdy nie ma pewności.
// service — id pieśni z listy nabożeństwa: mają pierwszeństwo i niższy próg. next — następna według kolejności (np. z próby): ma je
// przed resztą listy. live — pieśń na rzutniku: dopóki pasuje podobnie dobrze (wspólny refren), nadal ją śpiewają.
export function matchSong(ix: SongIndex, text: string, service: Iterable<string> = [], { next = null, live = null }: { next?: string | null, live?: string | null } = {}): Match | null {
  const heard = words(cleanHeard(text)).slice(-120)
  if (heard.filter(w => w.length > 2).length < MIN_WORDS) return null
  const known = new Map<string, Map<string, number>>()
  for (const w of heard) if (!known.has(w)) known.set(w, similar(ix, w))
  const sim = heard.map(w => known.get(w)!)
  // waga usłyszanego słowa: jak najbliższego słowa z bazy; nieznane słowo też waży — inaczej kazanie z jednym cytatem pasowałoby w całości
  const heavy = heard.map((w, i) => {
    let best = 0, out = w.length <= 2 ? ix.unknown * 0.25 : ix.unknown
    for (const [x, s] of sim[i]) if (s > best) { best = s; out = ix.weight.get(x)! }
    return out
  })
  const total = heavy.reduce((a, b) => a + b, 0)

  // wstępny wybór: suma wag wspólnych słów
  const on = new Set(service)
  if (next) on.add(next)
  const rough = new Float64Array(ix.songs.length)
  for (const [, list] of known) {
    const got = new Map<number, number>()
    for (const [x, s] of list) for (const i of ix.byWord.get(x)!) got.set(i, Math.max(got.get(i) || 0, s * ix.weight.get(x)!))
    for (const [i, v] of got) rough[i] += v
  }
  const order = [...rough.keys()].filter(i => rough[i] > 0).sort((a, b) => rough[b] - rough[a])
  const pick = [...new Set([...order.slice(0, SHORTLIST), ...order.filter(i => on.has(ix.songs[i].id) || ix.songs[i].id === live)])]
  const all = pick.map(i => score(ix.songs[i], heard, sim, heavy, total, ix)).sort((a, b) => b.value - a.value || +on.has(b.e.id) - +on.has(a.e.id))
  if (!all[0]?.value) return null

  // pieśń z listy wygrywa z niewiele lepszą spoza listy (podobne teksty, dwie wersje tej samej pieśni)
  const near = (s?: Scored) => (s && s.value >= all[0].value * RIVAL ? s : undefined)
  const now = near(all.find(s => s.e.id === live)), after = near(all.find(s => s.e.id === next))
  const best = now || after || near(all.find(s => on.has(s.e.id))) || all[0]
  const mine = on.has(best.e.id)
  if (best.words < MIN_WORDS || best.cover < (best === after ? COVER.next : mine ? COVER.service : COVER.base)) return null
  // rywale: prawie ta sama treść pod innym tytułem to nie rywal, tylko druga propozycja; dla pieśni z listy liczą się tylko inne z listy
  const rivals = best === now || best === after ? [] : all.filter(s => s !== best && s.value > best.value * RIVAL && (!mine || on.has(s.e.id)))
  if (rivals.some(s => !twins(s.e, best.e))) return null
  const need = mine ? { words: 6, cover: 0.55 } : { words: 10, cover: 0.7 }
  // dwie wersje zawsze w tej samej kolejności — podpowiedź nie przeskakuje między nimi
  const [first, second] = [best, ...rivals.slice(0, 1)].sort((a, b) => ix.songs.indexOf(a.e) - ix.songs.indexOf(b.e))
  return { id: first.e.id, verse: first.verse, cover: best.cover, words: best.words, sure: best.words >= need.words && best.cover >= need.cover, ...(second && { other: second.e.id }) }
}
