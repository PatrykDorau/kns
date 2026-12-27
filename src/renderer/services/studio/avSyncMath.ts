// Różnica między obrazem a dźwiękiem z błysków i pików telefonu (strona /synchro). Bez zależności — test: tests/electron/test-pomiar-synchro.mjs
// Piki wyznacza dźwięk, błysków szukamy osobno w każdym polu kadru (telefon zajmuje kawałek obrazu): liczą się tylko pola,
// które rozjaśniają się w tym samym, nierównym rytmie co piki. Ruszający się ludzie i światła tego rytmu nie mają.
export interface VideoSample { t: number, px: Uint8Array } // t — ms; px — jasność pól kadru
export interface SyncResult { ms: number, pairs: number, spread: number } // ms > 0: dźwięk spóźnia się za obrazem

export const MAX_MS = 800, MIN_PAIRS = 6
const NEAR = 45, CONTRAST = 35

const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }

// chwile rozjaśnienia jednego pola: przejście przez środek między ciemno a jasno, najwyżej jedno na 400 ms
export function rises(v: VideoSample[], c: number): number[] {
  const all = v.map(s => s.px[c]).sort((a, b) => a - b)
  const lo = all[Math.floor(all.length * 0.3)], hi = all[Math.floor(all.length * 0.97)]
  if (hi - lo < CONTRAST) return []
  const up = lo + (hi - lo) * 0.5, down = lo + (hi - lo) * 0.3, out: number[] = []
  let on = v[0].px[c] > up
  for (let i = 1; i < v.length; i++) {
    const x = v[i].px[c]
    if (!on && x > up) { on = true; if (!out.length || v[i].t - out[out.length - 1] > 400) out.push(v[i].t) } else if (on && x < down) on = false
  }
  return out
}

// przesunięcie, przy którym najwięcej błysków trafia w piki
export function pair(flash: number[], beep: number[]): number[] {
  const all: number[] = []
  for (const f of flash) for (const b of beep) if (Math.abs(b - f) <= MAX_MS) all.push(b - f)
  let best: number[] = []
  for (const d of all) { const hit = all.filter(x => Math.abs(x - d) <= NEAR); if (hit.length > best.length) best = hit }
  return best
}

export function measure(video: VideoSample[], beep: number[]): SyncResult | null {
  if (video.length < 30 || beep.length < MIN_PAIRS) return null
  const first = video[0].t + MAX_MS, last = video[video.length - 1].t - MAX_MS
  const inside = beep.filter(b => b > first && b < last).length // piki, które powinny mieć błysk w nagranym kawałku
  if (inside < MIN_PAIRS - 1) return null
  const cells: { flash: number, hit: number[] }[] = []
  for (let c = 0; c < video[0].px.length; c++) {
    const flash = rises(video, c)
    if (flash.length < MIN_PAIRS || flash.length > beep.length * 1.6) continue
    const hit = pair(flash, beep)
    if (hit.length >= MIN_PAIRS && hit.length >= inside * 0.7 && hit.length >= flash.length * 0.7) cells.push({ flash: flash.length, hit })
  }
  if (!cells.length) return null
  const top = Math.max(...cells.map(c => c.hit.length)), good = cells.filter(c => c.hit.length >= top - 1)
  const mid = good.map(c => median(c.hit)), ms = median(mid)
  const one = good.reduce((a, b) => (Math.abs(median(b.hit) - ms) < Math.abs(median(a.hit) - ms) ? b : a)).hit
  return { ms: Math.round(ms), pairs: top, spread: Math.round(median(one.map(x => Math.abs(x - ms)))) }
}

// Piki: okienka po 10 ms z mocą tonu 2 kHz (tone) i całego dźwięku (all). Mowa i muzyka nie mają samego 2 kHz.
export class BeepFinder {
  readonly beeps: number[] = []
  private floor = 0; private run = 0; private off = 99
  push(t: number, tone: number, all: number) {
    const loud = tone > 1e-7 && tone > all * 0.5 && tone > this.floor * 12
    if (loud) { this.run++; if (this.run === 3 && this.off >= 25) { this.beeps.push(t - 20); this.off = 0 } } else { this.run = 0; this.off++; this.floor += (tone - this.floor) * 0.02 }
    if (this.beeps.length > 60) this.beeps.shift()
  }
}
