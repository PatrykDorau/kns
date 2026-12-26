// Werset na dolnym pasie: najwyżej trzy linie. Dłuższy tekst dzielony na równe części, najchętniej po znaku przestankowym.
import { W } from './state'
import { fontStr } from './paint'

const WIDTH = W - 360, SIZE = 48, LINES = 3
let c: CanvasRenderingContext2D | null = null
export function splitVerse(str: string, scale = 100): string[] {
  c = c || document.createElement('canvas').getContext('2d')!
  c.font = fontStr(400, SIZE * (scale || 100) / 100, 'serif')
  const words = str.split(/\s+/).filter(Boolean)
  const lines = (from: number, to: number) => { let n = 1, line = ''; for (let i = from; i < to; i++) { const t = line ? line + ' ' + words[i] : words[i]; if (line && c!.measureText(t).width > WIDTH) { n++; line = words[i] } else line = t } return n }
  const parts = Math.ceil(lines(0, words.length) / LINES)
  if (parts < 2) return [str]
  const out: string[] = []
  let at = 0
  while (at < words.length) {
    const left = Math.max(1, parts - out.length), goal = at + Math.ceil((words.length - at) / left)
    let end = Math.min(words.length, goal)
    while (end > at + 1 && lines(at, end) > LINES) end--
    // w pobliżu — koniec zdania albo przecinek (nie gdy to już ostatnia część)
    if (end < words.length) for (let d = 0; d < 6; d++) {
      const near = [end - d, end + d].find(k => k > at + 3 && k < words.length - 2 && /[.,;:!?]["”»)]*$/.test(words[k - 1]) && lines(at, k) <= LINES)
      if (near) { end = near; break }
    }
    out.push(words.slice(at, end).join(' ')); at = end
  }
  return out
}
