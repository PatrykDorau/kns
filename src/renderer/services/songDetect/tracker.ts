// Z kolejnych odsłuchów robi jedną spokojną podpowiedź: skleja ostatnie fragmenty, czeka na potwierdzenie, nie powtarza odrzuconych.
// Niczego nie włącza — decyzja należy do osoby przy rzutniku.
import { matchSong, type Match, type SongIndex } from './match.ts'

export interface TrackerContext { service: string[], liveId: string | null, next?: string | null }
const WINDOW_MS = 30000 // tyle ostatnich sekund śpiewu dopasowujemy naraz
const CONFIRM = 2 // tyle razy z rzędu ta sama pieśń (bardzo pewna — od razu)
const FORGET_MS = 25000 // bez kolejnego potwierdzenia podpowiedź znika
const DISMISS_MS = 5 * 60000 // odrzucona pieśń nie wraca przez 5 minut

export class SongTracker {
  hint: Match | null = null
  private heard: { text: string, at: number }[] = []
  private last = ''; private times = 0; private seenAt = 0
  private dismissed = new Map<string, number>()

  // Nowy fragment transkrypcji (pusty, gdy nikt nie śpiewa). Zwraca aktualną podpowiedź albo null.
  push(text: string, at: number, ix: SongIndex, ctx: TrackerContext): Match | null {
    this.heard.push({ text, at })
    this.heard = this.heard.filter(h => at - h.at < WINDOW_MS)
    // koniec jednej pieśni i początek drugiej: gdy ostatni fragment sam wystarcza, starsze nie przeszkadzają
    const more = { next: ctx.next, live: ctx.liveId }
    const m = matchSong(ix, text, ctx.service, more) || (text.trim() ? matchSong(ix, this.heard.map(h => h.text).join('\n'), ctx.service, more) : null)
    if (m) {
      this.times = m.id === this.last ? this.times + 1 : 1
      this.last = m.id
      const waits = at - (this.dismissed.get(m.id) ?? -Infinity) < DISMISS_MS
      if (m.id === ctx.liveId || (m.other && m.other === ctx.liveId) || waits) this.hint = null
      else if (m.sure || this.times >= CONFIRM) { this.hint = m; this.seenAt = at }
    } else { this.last = ''; this.times = 0 }
    if (this.hint && (this.hint.id === ctx.liveId || at - this.seenAt > FORGET_MS)) this.hint = null
    return this.hint
  }
  dismiss(at: number, id = this.hint?.id) { if (id) this.dismissed.set(id, at); this.hint = null }
  // Ręczna zmiana na rzutniku albo wyłączenie nasłuchu: to, co usłyszano wcześniej, przestaje się liczyć.
  reset() { this.hint = null; this.heard = []; this.last = ''; this.times = 0 }
}

/* ---------- samodzielne włączanie ---------- */
export interface AutoState {
  on: boolean // włącznik „Włączaj sama”
  listed: boolean // pieśń jest na liście na to nabożeństwo (i tylko ona pasuje)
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
