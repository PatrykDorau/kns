// Próba przed nabożeństwem: kolejność pieśni i kolejność zwrotek w każdej z nich. Sama logika — bez dźwięku i okna.
// Tu liczy się dokładność, a nie pośpiech: pieśń wybieramy z całej bazy po dowodach z ostatnich 30 s, a kolejność zwrotek
// liczymy za każdym razem od nowa z całego podejścia, więc chwilowa pomyłka sama się poprawia.
// Zespół przerywa i zaczyna od nowa, dlatego pieśń ma podejścia; zostaje najpełniejsze (z równych — ostatnie).
import { cleanHeard } from './match.ts'
import { align, sounds, type QuickIndex } from './quick.ts'

export interface Rehearsed { id: string, order: number[], times: number, fixed?: boolean } // order — numery zwrotek w tekście (od 0); times — ile razy śpiewano; fixed — kolejność poprawiona ręcznie, zostaje

/* ---------- która pieśń ---------- */
const SPAN_MS = 30000 // z tylu ostatnich sekund zbieramy dowody
const APART_MS = 9000 // fragmenty mają 10 s i zachodzą na siebie — te same słowa liczymy raz
const LEAD = 9 // o tyle zgodnych głosek pieśń musi wygrać z każdą inną
const LISTED = 5 // pieśni z listy na nabożeństwo wystarczy tyle: zwykle to właśnie je ćwiczą
const TRY = 60 // dokładnie porównujemy tylko tyle pieśni, resztę odsiewają wspólne trójki głosek

const triples = (s: string) => { const r = new Set<string>(); for (let i = 0; i + 3 <= s.length; i++) r.add(s.slice(i, i + 3)); return r }

export class SongFinder {
  private grams: Set<string>[]
  private seen: { at: number, score: Map<number, number> }[] = []
  private twins = new Map<string, boolean>()
  private last: string | null = null
  private ix: QuickIndex
  constructor(ix: QuickIndex) { this.ix = ix; this.grams = ix.map(v => triples(v.text)) }

  // Pewnie rozpoznana pieśń albo null. prefer — pieśni z listy: wystarcza im mniejsza przewaga i rozstrzygają, gdy ta sama pieśń jest w bazie dwa razy.
  push(text: string, at: number, prefer: string[] = []): string | null {
    const h = sounds(cleanHeard(text)), score = new Map<number, number>()
    if (h.length >= 8) {
      const g = [...triples(h)]
      const near = this.grams.map((s, i) => ({ i, n: g.reduce((a, x) => a + (s.has(x) ? 1 : 0), 0) })).sort((a, b) => b.n - a.n).slice(0, TRY)
      const r = near.map(({ i }) => ({ i, s: align(h, this.ix[i].text).score }))
      const noise = r.map(x => x.s).sort((a, b) => a - b)[r.length >> 1] // tyle pasuje przypadkiem
      for (const x of r) if (r.length < 8 || x.s > noise + 2) score.set(x.i, r.length < 8 ? x.s - 6 : x.s - noise - 2)
    }
    this.seen.push({ at, score })
    this.seen = this.seen.filter(s => at - s.at < SPAN_MS)
    const sum = new Map<number, number>()
    let next = Infinity
    for (const s of [...this.seen].reverse()) {
      if (s.at > next) continue
      next = s.at - APART_MS
      for (const [i, v] of s.score) sum.set(i, (sum.get(i) || 0) + v)
    }
    const all = [...sum].sort((a, b) => b[1] - a[1])
    if (!all.length) return null
    const lead = prefer.includes(this.ix[all[0][0]].id) ? LISTED : LEAD
    if (all[0][1] < lead) return null
    const [best, top] = all[0], same = [best]
    for (const [i, v] of all.slice(1)) {
      if (top - v >= lead) break
      if (!this.twin(best, i)) return null
      same.push(i)
    }
    // ta, która już trwa, potem ta z listy
    const ids = same.map(i => this.ix[i].id)
    return this.last = ids.find(id => id === this.last) ?? ids.find(id => prefer.includes(id)) ?? ids[0]
  }
  // ta sama pieśń zapisana w bazie dwa razy: większość zwrotek krótszej jest w dłuższej
  private twin(a: number, b: number) {
    const key = Math.min(a, b) + '-' + Math.max(a, b)
    if (!this.twins.has(key)) {
      const [x, y] = [this.ix[a], this.ix[b]].sort((p, q) => p.text.length - q.text.length)
      const parts = x.starts.map((s, i) => x.text.slice(s, x.starts[i + 1]))
      const shared = parts.reduce((n, p) => n + (align(p, y.text).score >= p.length * 0.6 ? p.length : 0), 0)
      this.twins.set(key, shared >= x.text.length * 0.6)
    }
    return this.twins.get(key)!
  }
}

/* ---------- kolejność zwrotek ---------- */
const MIN = 8, COVER = 0.45 // najmniejsza zgodność fragmentu ze zwrotką
const NEXT = 4, JUMP = 9 // „koszt” przejścia do następnej zwrotki w tekście i do dowolnej innej

interface Heard { at: number, fit: { score: number, to: number }[] } // zgodność z każdą zwrotką i miejsce, do którego doszli

export class VerseLog {
  heard: Heard[] = []
  order: number[] = []
  private verses: string[]
  constructor(verses: string[]) { this.verses = verses }
  get now() { return this.order.at(-1) ?? null }

  // Zwraca true, gdy fragment należy do tej pieśni.
  push(h: string, at: number): boolean {
    if (h.length < MIN) return false
    const fit = this.verses.map(t => {
      const r = t ? align(h, t) : { score: 0, to: 0 }
      return r.score >= MIN && r.score / h.length >= COVER ? { score: r.score, to: r.to } : { score: 0, to: 0 }
    })
    if (!fit.some(f => f.score)) return false
    this.heard.push({ at, fit })
    this.order = this.solve()
    return true
  }
  // Najlepsza droga przez całe podejście: zgodność ze zwrotkami minus koszt przejść.
  private solve(): number[] {
    const n = this.verses.length, back: number[][] = []
    let best = this.heard[0].fit.map(f => f.score)
    for (const { fit } of this.heard.slice(1)) {
      const from: number[] = []
      best = fit.map((f, v) => {
        let top = -Infinity
        for (let u = 0; u < n; u++) {
          const s = best[u] - (u === v ? 0 : u + 1 === v ? NEXT : JUMP)
          if (s > top) { top = s; from[v] = u }
        }
        return top + f.score
      })
      back.push(from)
    }
    let v = best.indexOf(Math.max(...best))
    const path = [v]
    for (const from of back.reverse()) path.unshift(v = from[v])
    const order: number[] = []
    let pos = 0, low = 0
    path.forEach((v, i) => {
      const { score, to } = this.heard[i].fit[v], len = this.verses[v].length
      if (!i || v !== path[i - 1]) { order.push(v); pos = to; low = 0; return }
      if (!score) return
      // ta sama zwrotka jeszcze raz: doszli prawie do końca, a teraz (dwa razy) są znowu na początku
      if (len >= 24 && pos > len * 0.65 && to < (low ? pos - 5 : len * 0.5)) { if (++low === 2) { order.push(v); pos = to; low = 0 } } else { pos = Math.max(pos, to); low = 0 }
    })
    return order
  }
}

/* ---------- zapis próby ---------- */
const KEEP_MS = 40000 // tyle wstecz szukamy pierwszej zwrotki, gdy pieśń dopiero co rozpoznano
const PAUSE_MS = 20000 // po takiej przerwie początek pieśni to nowe podejście, a nie powtórzona zwrotka
const SILENT_MS = 10000 // tyle bez pasujących słów i pieśń nie jest już pokazywana jako śpiewana
const SURE_HITS = 2 // tyle pasujących fragmentów, zanim pieśń trafi do zapisu

interface Take { log: VerseLog, hitAt: number, hits: number, counted: boolean } // jedno podejście do pieśni

export class RehearsalLog {
  songs: Rehearsed[] = []
  current: string | null = null // śpiewana teraz pieśń
  private recent: { h: string, at: number }[] = []
  private takes = new Map<string, Take>()
  readonly verses: (id: string) => string[]

  // verses — teksty zwrotek pieśni (tak jak w bazie); songs — zapis, do którego dopisujemy
  constructor(verses: (id: string) => string[], songs: Rehearsed[] = []) {
    // refren wpisany w tekście kilka razy to ten sam slajd — liczy się pierwszy
    this.verses = id => verses(id).map(sounds).map((v, i, all) => (all.indexOf(v) < i ? '' : v))
    this.songs = songs
  }
  // trwająca pieśń, jeśli jest już w zapisie, i jej ostatnia zwrotka
  get recorded() {
    const t = this.current ? this.takes.get(this.current) : null
    return t?.counted ? { id: this.current!, verse: t.log.now } : null
  }
  // zwrotka śpiewana teraz; null — przerwa albo pieśni jeszcze nie ma w zapisie
  verse(at: number) {
    const t = this.current ? this.takes.get(this.current) : null
    return t?.counted && at - t.hitAt < SILENT_MS ? t.log.now : null
  }

  // text — ostatnie 10 s; id — pieśń rozpoznana teraz (pewna) albo null. Zwraca true, gdy zapis się zmienił.
  push(text: string, at: number, id: string | null): boolean {
    // druga połowa fragmentu mówi, gdzie są teraz (pierwsza była już w poprzednim)
    const all = sounds(cleanHeard(text)), h = all.length >= 4 * MIN ? all.slice(all.length >> 1) : all
    this.recent.push({ h, at })
    this.recent = this.recent.filter(r => at - r.at <= KEEP_MS)
    const before = JSON.stringify(this.songs)
    if (id && id !== this.current) {
      const was = this.current ? this.verses(this.current) : []
      this.current = id
      const old = this.takes.get(id), now = this.verses(id), fit = (vs: string[], x: string) => Math.max(0, ...vs.map(v => (v ? align(x, v).score : 0)))
      if (!old || at - old.hitAt >= PAUSE_MS) {
        const t = this.begin(id)
        // nowa pieśń zaczęła się przed rozpoznaniem: jej są ostatnie fragmenty, do których poprzednia nie pasuje lepiej
        const from = this.recent.findLastIndex(r => r.h.length >= MIN && fit(was, r.h) >= Math.max(MIN, fit(now, r.h)))
        for (const r of this.recent.slice(from + 1)) this.hear(t, r.h, r.at)
      } else this.hear(old, h, at) // krótka pomyłka i powrót do tej samej pieśni
    } else if (this.current) {
      let t = this.takes.get(this.current)!
      if (at - t.hitAt >= PAUSE_MS) {
        // po przerwie: jeśli to znowu początek pieśni — nowe podejście, inaczej śpiewają dalej
        const fresh = new VerseLog(this.verses(this.current))
        if (fresh.push(h, at) && fresh.now === t.log.order[0]) t = this.begin(this.current)
      }
      this.hear(t, h, at)
    }
    return JSON.stringify(this.songs) !== before
  }
  private begin(id: string) {
    const t = { log: new VerseLog(this.verses(id)), hitAt: -Infinity, hits: 0, counted: false }
    this.takes.set(id, t)
    return t
  }
  private hear(t: Take, h: string, at: number) {
    if (!t.log.push(h, at)) return
    t.hitAt = at
    if (++t.hits < SURE_HITS) return
    let s = this.songs.find(x => x.id === this.current)
    if (!s) this.songs.push(s = { id: this.current!, order: [], times: 0 })
    if (!t.counted) { t.counted = true; s.times++ }
    // to podejście poprawia własny zapis; zapis z innego podejścia zastępuje dopiero równie pełne
    if (!s.fixed && (this.owner.get(s.id) === t || t.log.order.length >= s.order.length)) { s.order = [...t.log.order]; this.owner.set(s.id, t) }
  }
  private owner = new Map<string, Take>()
  // Pieśń usunięta z zapisu: dalszy śpiew to nowe podejście.
  settle() { if (this.current) this.takes.delete(this.current); this.current = null; this.recent = [] }
}
// Kolejność z próby nadaje się na nabożeństwo, gdy usłyszano większość zwrotek — inaczej zostaje układ z tekstu.
export const usable = (order: number[], verses: number) => order.length > 0 && new Set(order).size >= Math.max(1, Math.ceil(verses / 2))
