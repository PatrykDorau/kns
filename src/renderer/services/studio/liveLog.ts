// Dziennik transmisji: kiedy zaczął się który punkt nabożeństwa (rozdziały na YouTube) i co się psuło (raport po transmisji).
// Czas liczony w nadanych sekundach — po wznowieniu (zamknięta aplikacja, zerwane łącze) idzie dalej, bez przerwy.
import { reactive } from 'vue'
import { settings } from '@/stores'

export interface Trouble { id: string, text: string, cls: string, from: number, to: number }
export const liveLog = reactive({ broadcast: '', title: '', sec: 0, troubles: [] as Trouble[], restarts: 0, lostPct: 0, lowered: 0 })
let base = 0, last = 0

export function logStart(broadcast: string, title: string, sent = 0) {
  if (liveLog.broadcast !== broadcast) Object.assign(liveLog, { broadcast, title, troubles: [], restarts: 0, lostPct: 0, lowered: 0 })
  base = sent; last = 0; liveLog.sec = sent
  if (settings.runLog?.broadcast !== broadcast) settings.runLog = { broadcast, marks: [] }
}
export function logTime(sec: number) {
  if (sec < last - 5) base += last // FFmpeg liczy od nowa po zerwanym łączu
  last = sec; liveLog.sec = Math.round(base + sec)
}
// zaczął się punkt przebiegu; szybka poprawka (inny punkt w ciągu 15 s) zastępuje poprzedni
export function logMark(name: string) {
  const l = settings.runLog
  if (!l || !liveLog.broadcast || l.broadcast !== liveLog.broadcast || !liveLog.sec) return
  const marks = [...l.marks], z = marks[marks.length - 1]
  if (z?.name === name) return
  if (z && liveLog.sec - z.t < 15) marks.pop()
  settings.runLog = { ...l, marks: [...marks, { t: liveLog.sec, name }] }
}
export function logTrouble(id: string, text: string, cls: string) {
  const z = liveLog.troubles[liveLog.troubles.length - 1]
  if (z && z.id === id && liveLog.sec - z.to <= 15) { z.to = liveLog.sec; return }
  liveLog.troubles.push({ id, text, cls, from: liveLog.sec, to: liveLog.sec })
  if (liveLog.troubles.length > 200) liveLog.troubles.shift()
}
export const clock = (s: number) => { const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = Math.floor(s % 60), p = (n: number) => String(n).padStart(2, '0'); return h ? h + ':' + p(m) + ':' + p(x) : m + ':' + p(x) }
// Rozdziały wymagane przez YouTube: pierwszy w 0:00, co najmniej trzy, każdy od 10 s
export function chapters(marks = settings.runLog?.marks || []): string {
  const list: { t: number, name: string }[] = [{ t: 0, name: 'Początek' }]
  for (const m of marks) {
    const z = list[list.length - 1]
    if (m.t - z.t < 10) { if (list.length === 1) z.name = m.name; else list[list.length - 1] = { t: z.t, name: m.name }; continue }
    if (m.name !== z.name) list.push({ t: m.t, name: m.name })
  }
  return list.length >= 3 ? list.map(m => clock(m.t) + ' ' + m.name).join('\n') : ''
}
// opis z rozdziałami: poprzedni blok (gdy był) zastąpiony
const HEAD = 'Rozdziały:'
export const withChapters = (desc: string, ch: string) => (desc.replace(/\n*Rozdziały:\n(?:\d+:[\d:]+ .*(?:\n|$))+/, '').trimEnd() + '\n\n' + HEAD + '\n' + ch).trim().slice(0, 5000)
