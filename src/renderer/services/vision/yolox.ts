// Wynik modelu YOLOX-nano (Megvii, Apache 2.0) → osoby na obrazie. Same obliczenia, bez biblioteki — test: tests/electron/test-podazanie.mjs
import type { Person } from '../gimbal/followCore'

export const SIDE = 416, TALL = 256 // wejście modelu (skrypty/model-osoby.mjs): obraz 416 × 234 w lewym górnym rogu, reszta szara (114)
const CLASSES = 80, ROW = 5 + CLASSES, PERSON = 0

// piksele RGBA (w × h) → wejście modelu: trzy płaszczyzny B, G, R w zakresie 0–255
export function toInput(px: Uint8ClampedArray, w: number, h: number, out = new Float32Array(3 * SIDE * TALL)) {
  const n = SIDE * TALL
  out.fill(114)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const s = (y * w + x) * 4, d = y * SIDE + x; out[d] = px[s + 2]; out[n + d] = px[s + 1]; out[2 * n + d] = px[s] }
  return out
}
// ramki osób w pikselach wejścia (siatki co 8, 16 i 32 piksele), bez powtórzeń
export function decode(o: Float32Array, min = 0.35) {
  const found: { x: number, y: number, w: number, h: number, score: number }[] = []
  let i = 0
  for (const st of [8, 16, 32]) for (let gy = 0; gy < TALL / st; gy++) for (let gx = 0; gx < SIDE / st; gx++, i += ROW) {
    const score = o[i + 4] * o[i + 5 + PERSON]
    if (!(score >= min)) continue
    const w = Math.exp(o[i + 2]) * st, h = Math.exp(o[i + 3]) * st
    found.push({ x: (o[i] + gx) * st - w / 2, y: (o[i + 1] + gy) * st - h / 2, w, h, score })
  }
  found.sort((a, b) => b.score - a.score)
  const keep: typeof found = []
  for (const f of found) if (keep.length < 20 && !keep.some(k => overlap(k, f) > 0.5)) keep.push(f)
  return keep
}
function overlap(a: { x: number, y: number, w: number, h: number }, b: typeof a) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return w <= 0 || h <= 0 ? 0 : w * h / (a.w * a.h + b.w * b.h - w * h)
}
// barwy ubrania: tułów (środek ramki), rozkład 4 × 4 × 4 odcieni RGB. Kolor dzieli się między sąsiednie odcienie, więc trochę
// inne światło albo inne źródło obrazu (USB, multiview) nie robi z tego samego ubrania innego.
const near = (v: number) => { const p = Math.max(0, Math.min(3, (v - 32) / 64)), i = Math.min(2, Math.floor(p)); return [i, p - i] }
const NEAR = Array.from({ length: 256 }, (_, v) => near(v))
export function look(px: Uint8ClampedArray, w: number, h: number, b: { x: number, y: number, w: number, h: number }) {
  const out = new Float32Array(64)
  const x0 = Math.max(0, Math.round(b.x + b.w * 0.25)), x1 = Math.min(w, Math.max(x0 + 1, Math.round(b.x + b.w * 0.75)))
  const y0 = Math.max(0, Math.round(b.y + b.h * 0.2)), y1 = Math.min(h, Math.max(y0 + 1, Math.round(b.y + b.h * 0.6)))
  let n = 0
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const s = (y * w + x) * 4, [r, a] = NEAR[px[s]], [g, c] = NEAR[px[s + 1]], [l, e] = NEAR[px[s + 2]]
    for (let k = 0; k < 8; k++) out[(r + (k >> 2)) * 16 + (g + (k >> 1 & 1)) * 4 + l + (k & 1)] += (k & 4 ? a : 1 - a) * (k & 2 ? c : 1 - c) * (k & 1 ? e : 1 - e)
    n++
  }
  if (n) for (let i = 0; i < 64; i++) out[i] /= n
  return out
}
export function people(o: Float32Array, px: Uint8ClampedArray, w: number, h: number): Person[] {
  return decode(o).map(b => {
    const x = Math.max(0, b.x), y = Math.max(0, b.y), r = Math.min(w, b.x + b.w), d = Math.min(h, b.y + b.h)
    return { x: x / w, y: y / h, w: (r - x) / w, h: (d - y) / h, score: b.score, look: look(px, w, h, b) }
  }).filter(p => p.w > 0.01 && p.h > 0.04)
}
// jasność w 16 × 9 polach — nagła zmiana całego obrazu to przełączona kamera
export function sketch(px: Uint8ClampedArray, w: number, h: number) {
  const out = new Float32Array(144), n = new Float32Array(144)
  for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) { const s = (y * w + x) * 4, c = Math.floor(y * 9 / h) * 16 + Math.floor(x * 16 / w); out[c] += px[s] * 0.3 + px[s + 1] * 0.59 + px[s + 2] * 0.11; n[c]++ }
  for (let i = 0; i < 144; i++) out[i] /= n[i] || 1
  return out
}
export function sketchDiff(a: Float32Array, b: Float32Array) { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length }
