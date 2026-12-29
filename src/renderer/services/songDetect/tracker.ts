// Z kolejnych odsłuchów robi jedną spokojną podpowiedź: skleja ostatnie fragmenty, czeka na potwierdzenie, nie powtarza odrzuconych.
// Niczego nie włącza — decyzja należy do osoby przy rzutniku.
import { matchSong, type Match, type SongIndex } from './match.ts'

export interface TrackerContext { service: string[], liveId: string | null }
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
    const m = matchSong(ix, text, ctx.service) || (text.trim() ? matchSong(ix, this.heard.map(h => h.text).join('\n'), ctx.service) : null)
    if (m) {
      this.times = m.id === this.last ? this.times + 1 : 1
      this.last = m.id
      const waits = at - (this.dismissed.get(m.id) ?? -Infinity) < DISMISS_MS
      if (m.id === ctx.liveId || waits) this.hint = null
      else if (m.sure || this.times >= CONFIRM) { this.hint = m; this.seenAt = at }
    } else { this.last = ''; this.times = 0 }
    if (this.hint && (this.hint.id === ctx.liveId || at - this.seenAt > FORGET_MS)) this.hint = null
    return this.hint
  }
  dismiss(at: number) { if (this.hint) this.dismissed.set(this.hint.id, at); this.hint = null }
  // Ręczna zmiana na rzutniku albo wyłączenie nasłuchu: to, co usłyszano wcześniej, przestaje się liczyć.
  reset() { this.hint = null; this.heard = []; this.last = ''; this.times = 0 }
}
