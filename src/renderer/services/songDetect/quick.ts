// Szybkie rozpoznanie pieśni z listy na nabożeństwo: po jednym–kilku pierwszych słowach, z krótkiego fragmentu (4 s).
// Pieśni do wyboru jest kilka, a nie cała baza, więc wystarcza mniej — ale porównujemy głoski, a nie słowa: w krótkim fragmencie
// śpiewu słowa są ucięte albo sklejone („mocą swą” = „mocą swojego”, „zemnało jest to” = „ze mną jest On”).
import { cleanHeard, lines, type SongLike } from './match.ts'

export interface Quick { id: string, verse: number, score: number, start: boolean, sure: boolean, first?: boolean } // first — pierwsze głoski następnej z listy
interface Voice { id: string, text: string, verse: number[], starts: number[] } // starts — gdzie w text zaczynają się zwrotki
export type QuickIndex = Voice[]

// Zapis „ze słuchu”: bez odstępów i znaków, głoski dźwięczne i bezdźwięczne razem (śpiew je zaciera: „bók”, „prak”).
const PAIR: Record<string, string> = { b: 'p', d: 't', g: 'k', w: 'f', z: 's', y: 'i' }
export const sounds = (s: string) => s.toLowerCase().replace(/ó/g, 'u').replace(/rz|ż/g, 'z').replace(/ch/g, 'h').replace(/ł/g, 'l')
  .normalize('NFD').replace(/[^a-z]/g, '').replace(/[bdgwzy]/g, c => PAIR[c]).replace(/nm/g, 'm').replace(/(.)\1+/g, '$1')

export function quickIndex(songs: SongLike[]): QuickIndex {
  return songs.map(s => {
    let text = ''
    const verse: number[] = []
    for (const l of lines(s.text)) { const t = sounds(l.text); text += t; for (const _ of t) verse.push(l.verse) }
    return { id: s.id, text, verse, starts: verse.map((v, i) => (i && verse[i - 1] === v ? -1 : i)).filter(i => i >= 0) }
  }).filter(v => v.text.length >= 12)
}

// Najdłuższy zgodny odcinek (dopasowanie lokalne): zgodna głoska +1, pomyłka i dziura −1.
export function align(h: string, t: string) {
  const m = t.length
  let prev = new Int16Array(m + 1), row = new Int16Array(m + 1), from = new Int32Array(m + 1), prevFrom = new Int32Array(m + 1)
  let score = 0, a = 0, b = 0
  for (let i = 1; i <= h.length; i++) {
    for (let j = 1; j <= m; j++) {
      const d = prev[j - 1] + (h[i - 1] === t[j - 1] ? 1 : -1), u = prev[j] - 1, l = row[j - 1] - 1
      const v = Math.max(0, d, u, l)
      row[j] = v
      from[j] = !v ? j : v === d ? (prev[j - 1] ? prevFrom[j - 1] : j - 1) : v === u ? prevFrom[j] : from[j - 1]
      if (v > score) { score = v; a = from[j]; b = j }
    }
    [prev, row] = [row, prev]; [prevFrom, from] = [from, prevFrom]
  }
  return { score, from: a, to: b }
}

// To model „słyszy” przy samej grze — kilka takich słów nie może włączyć pieśni, która się od nich zaczyna.
const EMPTY = new Set(['muzyka', 'to jest', 'dziekuje', 'dzieki', 'dziekuje bardzo', 'dzien dobry', 'koniec', 'panie', 'tak', 'jest', 'nie', 'o', 'to', 'dzien', 'dobra', 'tak tak', 'nie ma', 'jestem', 'jestem sam'].map(sounds))
// „Bądź moja, bądź moja” — z bardzo krótkiego fragmentu model potrafi powtórzyć to samo dwa razy
const once = (h: string) => h.replace(/^(.{4,}?)\1+/, '$1')

// Ile pomyłek dzieli całe usłyszane h od początku tekstu t (koniec t dowolny), i ile głosek t to objęło.
function opening(h: string, t: string) {
  let prev = Array.from({ length: t.length + 1 }, (_, j) => j)
  for (let i = 1; i <= h.length; i++) {
    const row = [i]
    for (let j = 1; j <= t.length; j++) row[j] = Math.min(prev[j - 1] + (h[i - 1] === t[j - 1] ? 0 : 1), prev[j] + 1, row[j - 1] + 1)
    prev = row
  }
  const errors = Math.min(...prev)
  return { errors, to: prev.lastIndexOf(errors) }
}
export const QUICK = { first: 4, firstErr: 0.25, verse: 9, part: 12, partCover: 0.6, next: 9, start: 11, any: 16, sure: 15, lead: 4, cover: 0.45 }
// next — następna według kolejności; live — pieśń na rzutniku (wspólne słowa: nadal ją śpiewają)
export function quickMatch(ix: QuickIndex, text: string, { next = null, live = null }: { next?: string | null, live?: string | null } = {}, Q = QUICK): Quick | null {
  const h = once(sounds(cleanHeard(text))).slice(-90)
  // następna z listy właśnie się zaczyna: usłyszano tylko jej pierwsze głoski i nic poza nimi
  const n = ix.find(v => v.id === next && v.id !== live)
  if (n && h.length >= Q.first && !EMPTY.has(h)) {
    // zespół może zacząć od refrenu albo innej zwrotki — wtedy trzeba usłyszeć trochę więcej
    for (const at of n.starts) {
      const r = opening(h, n.text.slice(at, at + h.length + 4)), score = h.length - 2 * r.errors
      if (h.length - r.errors >= (at ? Q.verse : Q.first) && r.errors <= h.length * Q.firstErr) return { id: n.id, verse: n.verse[at + Math.max(0, r.to - 1)] ?? 0, score, start: true, first: true, sure: score >= Q.sure }
    }
  }
  if (h.length < Q.next) return null
  const all = ix.map(v => {
    const r = align(h, v.text)
    return { v, ...r, start: r.from <= 3 && r.score > 0 }
  }).sort((x, y) => y.score - x.score)
  const best = all[0]
  if (!best) return null
  const cover = best.score / h.length, ahead = best.v.id === next && best.score >= Q.part && cover >= Q.partCover
  if (cover < Q.cover) return null
  if (all[1] && all[1].score > best.score - Q.lead) return null
  const need = best.start ? (best.v.id === next ? Q.next : Q.start) : Q.any
  if (best.score < need && !ahead) return null
  return { id: best.v.id, verse: best.v.verse[Math.max(0, best.to - 1)] ?? 0, score: best.score, start: best.start, sure: best.start && best.score >= Q.sure }
}
