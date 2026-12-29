// Co pokazać na ekranie próby w tej chwili — osobno od zapisu kolejności (rehearsal.ts), który liczy się dokładniej i wolniej.
// Przy samej grze model zmyśla zdania („W tym odcinku…”), a jego własna ocena pewności tego nie zdradza (zmierzone). Dlatego słowa
// pokazujemy dopiero, gdy pasują do pieśni albo powtarzają się w następnym, zachodzącym fragmencie.
import { cleanHeard } from './match.ts'
import { align, sounds, type QuickIndex } from './quick.ts'

// sound — coś słychać, jeszcze nie wiadomo co; song — śpiewają; pause — ta sama pieśń, ale teraz bez słów; music — dźwięk bez słów; words — inne słowa
export type Hears = 'sound' | 'song' | 'pause' | 'music' | 'words'
const MIN = 8, COVER = 0.45
const HOLD_MS = 5000 // tyle zostają ostatnie słowa (i „śpiewają teraz”), gdy kolejny fragment jest niewyraźny
const SONG_MS = 40000 // tyle bez słów (przygrywka) i nie zakładamy już, że to nadal ta sama pieśń
const LEAD = 6 // o tyle lepiej musi pasować inna zwrotka, żeby zmienić pokazywaną
const FILLER = /\b(w tym odcinku|to jest to|w porządku|zobacz, jak to|wydaje się, że)(?![\p{L}])[^.\n]*/giu

export class Ear {
  hears: Hears = 'sound'
  verse: number | null = null
  text = ''
  guess: string | null = null // pieśń z listy, której słowa właśnie słychać
  private id: string | null = null
  private songAt = -Infinity
  private textAt = -Infinity
  private past: string[] = []
  private wokeAt = -Infinity

  // song — pieśń, która jest już w zapisie, i jej zwrotki; known — pieśni z listy: ich słowa są wiarygodne od razu
  // old — tekst z długiego fragmentu: starszy niż z krótkich, więc nie zastępuje świeżych słów
  push(heard: string, at: number, song: { id: string, verses: string[], verse: number | null } | null, known: QuickIndex = [], old = false) {
    if (song?.id !== this.id) { this.id = song?.id ?? null; this.verse = song?.verse ?? null; this.songAt = song ? at : -Infinity }
    const text = cleanHeard(heard).replace(FILLER, ' ').replace(/\s+/g, ' ').trim(), h = sounds(text)
    const fits = (score: number) => score >= MIN && score >= h.length * COVER
    const fit = song && h.length >= MIN ? song.verses.map(v => (v ? align(h, v).score : 0)) : []
    const top = Math.max(0, ...fit), ours = fits(top)
    const again = h.length >= 12 && this.past.some(p => align(h, p).score >= Math.max(MIN, Math.min(h.length, p.length) * 0.5))
    const near = known.map(v => ({ id: v.id, score: h.length >= MIN ? align(h, v.text).score : 0 })).sort((a, b) => b.score - a.score)[0]
    const listed = !!near && fits(near.score), real = ours || again || listed
    this.past = [h, ...this.past].slice(0, 2)
    if (ours) {
      if (!old || at - this.wokeAt > 10000) this.songAt = at // długi fragment tuż po ciszy pamięta jeszcze słowa sprzed niej
      if (this.verse === null || top >= (fit[this.verse] || 0) + LEAD) this.verse = fit.indexOf(top)
    }
    if (real) {
      if (!old || at - this.textAt >= HOLD_MS / 2) { this.text = tail(text); this.textAt = at }
      if (!old) this.guess = listed ? near.id : null
    } else if (at - this.textAt >= HOLD_MS) { this.text = ''; this.guess = null }
    const quiet = at - this.songAt // ile czasu bez słów tej pieśni
    if (song && quiet < HOLD_MS) this.hears = 'song'
    else if (this.text) this.hears = 'words'
    else if (song && quiet < SONG_MS && this.hears !== 'words') this.hears = 'pause'
    else this.hears = 'music'
  }
  // dźwięk po ciszy: jeszcze nic nie rozpoznano
  wake(at: number) { this.wokeAt = at; this.text = ''; this.guess = null; this.past = []; this.hears = this.id && at - this.songAt < SONG_MS ? 'pause' : 'sound' }
}
// Najnowsze słowa; dłuższy tekst obcinamy od przodu, bo liczy się to, co słychać teraz.
export function tail(text: string, max = 80) {
  if (text.length <= max) return text
  const cut = text.slice(-max)
  return '…' + cut.slice(cut.indexOf(' ') + 1)
}

// Czy w ogóle coś słychać — z poziomu co 0,1 s, więc od razu, bez czekania na rozpoznanie.
export class Sound {
  on = false
  private loud = 0
  private at = -Infinity
  // Zwraca true w chwili, gdy po ciszy pojawia się dźwięk. Pojedynczy stuk się nie liczy, krótka przerwa to jeszcze nie cisza.
  push(db: number, limit: number, at: number): boolean {
    this.loud = db > limit ? this.loud + 1 : 0
    if (this.on && db > limit - 8) this.at = at // cichszy fragment pieśni to nadal nie cisza
    else if (this.loud >= 3) { this.at = at; return this.on = true } else if (at - this.at > 2500) this.on = false
    return false
  }
  reset() { this.on = false; this.loud = 0; this.at = -Infinity }
}
