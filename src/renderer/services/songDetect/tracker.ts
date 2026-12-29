// Z kolejnych odsłuchów robi jedną spokojną podpowiedź: skleja ostatnie fragmenty, czeka na potwierdzenie, nie powtarza odrzuconych.
// Niczego nie włącza — decyzja należy do osoby przy rzutniku.
import { matchSong, type Match, type SongIndex } from './match.ts'
import { quickMatch, sounds, type QuickIndex } from './quick.ts'

// quick — pieśni z listy (i ta na rzutniku) do szybkiego rozpoznania po pierwszych słowach
export interface TrackerContext { service: string[], liveId: string | null, next?: string | null, quick?: QuickIndex }
export interface Hint { id: string, verse: number, other?: string, soft?: boolean } // soft — po jednym krótkim fragmencie: można podpowiedzieć, ale jeszcze nie włączać
const WINDOW_MS = 30000 // tyle ostatnich sekund śpiewu dopasowujemy naraz
const PIECE_MS = 4000 // fragmenty zachodzą na siebie; do sklejenia bierzemy co któryś, żeby słowa się nie powtarzały
const CONFIRM_MS = 2500 // ta sama pieśń musi pasować przez tyle czasu (bardzo pewna — od razu)
const FORGET_MS = 25000 // bez kolejnego potwierdzenia podpowiedź znika
const SOFT_MS = 6000 // a niepotwierdzona — szybciej
const TALK = 20 // tyle głosek w 4-sekundowym fragmencie to już mowa albo śpiew; przy samej grze model słyszy ich najwyżej kilkanaście
const TALK_MS = 7000 // z tylu ostatnich sekund to oceniamy
const LIVE_MS = 5000 // tak długo po ostatnim rozpoznaniu uznajemy, że nadal śpiewają pieśń z rzutnika
const DISMISS_MS = 5 * 60000 // odrzucona pieśń nie wraca przez 5 minut

export class SongTracker {
  hint: Hint | null = null
  private heard: { text: string, at: number, n: number }[] = []
  private last = ''; private since = 0; private seenAt = 0; private quick = ''; private liveAt = -Infinity
  private dismissed = new Map<string, number>()

  // Nowy fragment transkrypcji (pusty, gdy nikt nie śpiewa). Zwraca aktualną podpowiedź albo null.
  push(text: string, at: number, ix: SongIndex, ctx: TrackerContext): Hint | null {
    const intro = this.intro(at)
    this.heard.push({ text, at, n: sounds(text).length })
    this.heard = this.heard.filter(h => at - h.at < WINDOW_MS)
    const more = { next: ctx.next, live: ctx.liveId }
    // najpierw pieśni z listy po pierwszych słowach, potem cała baza po dłuższym kawałku
    const q = ctx.quick?.length ? quickMatch(ctx.quick, text, more) : null
    if (q) {
      const again = this.quick === q.id
      this.quick = q.id
      // po samej grze pierwsze głoski następnej pieśni wystarczą od razu; gdy ktoś mówił albo śpiewał — dopiero drugi raz z rzędu
      this.take({ id: q.id, verse: q.verse, soft: !(q.sure || again || (q.first && intro)) }, at, ctx)
    } else this.quick = ''
    // koniec jednej pieśni i początek drugiej: gdy ostatni fragment sam wystarcza, starsze nie przeszkadzają
    const m: Match | null = matchSong(ix, text, ctx.service, more) || (text.trim() ? matchSong(ix, this.joined(), ctx.service, more) : null)
    if (m) {
      if (m.id !== this.last) { this.last = m.id; this.since = at }
      if ((m.sure || at - this.since >= CONFIRM_MS) && !(q && q.id !== m.id)) this.take({ id: m.id, verse: m.verse, other: m.other }, at, ctx)
    } else this.last = ''
    if (this.hint && (this.hint.id === ctx.liveId || at - this.seenAt > (this.hint.soft ? SOFT_MS : FORGET_MS))) this.hint = null
    return this.hint
  }
  // Czy przed chwilą była tylko gra (wstęp), a nie mowa ani śpiew.
  intro(at: number) { return this.sparse(at) && !this.singing(at) }
  // Czy słuchać bez przerw: przy samej grze (zaraz mogą zacząć) i gdy pierwsze trafienie czeka na potwierdzenie.
  eager(at: number) { return !!this.quick && !!this.hint?.soft || this.sparse(at) }
  private sparse(at: number) {
    const n = this.heard.filter(h => at - h.at < TALK_MS).map(h => h.n).sort((a, b) => a - b)
    return n.length >= 3 && n[n.length >> 1] < TALK
  }
  singing(at: number) { return at - this.liveAt < LIVE_MS }
  private joined() {
    const out: string[] = []
    let next = Infinity
    for (const h of [...this.heard].reverse()) if (h.at <= next) { out.unshift(h.text); next = h.at - PIECE_MS }
    return out.join('\n')
  }
  private take(h: Hint, at: number, ctx: TrackerContext) {
    if (h.id === ctx.liveId) this.liveAt = at
    const waits = at - (this.dismissed.get(h.id) ?? -Infinity) < DISMISS_MS
    if (h.id === ctx.liveId || (h.other && h.other === ctx.liveId) || waits) this.hint = null
    else { this.hint = h.soft && this.hint?.id === h.id ? { ...h, soft: this.hint.soft } : h; this.seenAt = at }
  }
  dismiss(at: number, id = this.hint?.id) { if (id) this.dismissed.set(id, at); this.hint = null }
  // Ręczna zmiana na rzutniku albo wyłączenie nasłuchu: to, co usłyszano wcześniej, przestaje się liczyć.
  reset() { this.hint = null; this.heard = []; this.last = ''; this.quick = ''; this.liveAt = -Infinity }
}

/* ---------- samodzielne włączanie ---------- */
export interface AutoState {
  on: boolean // włącznik „Włączaj sama”
  listed: boolean // pieśń jest na liście na to nabożeństwo, tylko ona pasuje i jest potwierdzona
  output: boolean // rzutnik wyświetla
  hidden: boolean, frozen: boolean, editing: boolean
  liveType: string | null // co jest na rzutniku
  sinceManual: number // ms od ostatniej ręcznej zmiany
}
export const HANDS_OFF_MS = 20000 // po ręcznej zmianie automat tyle nic nie rusza
// Ręczne sterowanie ma pierwszeństwo: ukryty albo zamrożony rzutnik, film i strona zostają, a chwilę po ręcznej zmianie jest tylko podpowiedź.
export const mayShow = (s: AutoState) => s.on && s.listed && s.output && !s.hidden && !s.frozen && !s.editing
  && !['video', 'web'].includes(s.liveType || '') && s.sinceManual >= HANDS_OFF_MS

/* ---------- kolejność z próby ---------- */
// Na próbie pieśni się powtarza i przerywa, więc liczy się pierwsze wystąpienie. Wynik: lista na nabożeństwo w kolejności z próby;
// pieśni, których na próbie nie było, zostają na końcu, a wpisy zachowują swoje ustawienia (kolejność zwrotek).
export function applyRehearsal<T extends { key: string, songId: string }>(service: T[], heard: string[], make: (songId: string) => T): T[] {
  const left = [...service], out: T[] = []
  for (const id of new Set(heard)) {
    const i = left.findIndex(e => e.songId === id)
    out.push(i >= 0 ? left.splice(i, 1)[0] : make(id))
  }
  return [...out, ...left]
}
// Następna po pieśni na rzutniku; gdy żadna z listy jeszcze nie była pokazana — pierwsza.
export function nextOnList(service: string[], last: string | null): string | null {
  const i = last ? service.lastIndexOf(last) : -1
  return service[i + 1] ?? null
}
