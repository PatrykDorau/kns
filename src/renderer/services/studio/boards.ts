// Sceny z treścią: kazanie z punktami, slajd i kaznodzieja, odpowiedź po kazaniu, wieczerza, tytuł części, przerwa techniczna.
import { settings } from '@/stores'
import { CAM_SRC, H, W } from './state'
import { S, background, fitLine, g, shadowBox, text, wrap } from './paint'
import { cdBackground, qr, qrText } from './cards'
import { cleanInk } from './clean'
import { LIGHT_BG } from './backgrounds'
import { drawCamera } from './camera'
import { sourceBox } from './media'
import { shade } from './rough'
import { autoText, sceneText } from './sceneText'

const PANEL = 660, INK = '#fbf3e6', ACCENT = '#f6a836', SOFT = '#cfc4b4'
// Wycinek kamery: pełna wysokość, środek przesunięty o shift (−100…100) — kaznodzieja nie zawsze stoi pośrodku kadru.
function camCrop(x: number, y: number, w: number, h: number, shift = 0) {
  const cw = Math.max(w, h * W / H), free = (cw - w) / 2
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip()
  drawCamera(x - free - free * Math.max(-100, Math.min(100, +shift || 0)) / 100, y, cw, h)
  g.restore()
}
function panel() {
  const x = W - PANEL
  g.fillStyle = '#17120e'; g.fillRect(x, 0, PANEL, H)
  g.fillStyle = ACCENT; g.fillRect(x, 0, 6, H)
  return { x: x + 62, w: PANEL - 124 }
}
// napis zawinięty; zwraca y pod ostatnią linią
function block(str: string, x: number, y: number, w: number, size: number, max: number, o: { font?: 'display' | 'sans' | 'serif', weight?: number, color?: string, lh?: number, alpha?: number } = {}) {
  const font = o.font || 'sans', weight = o.weight ?? 700, lh = size * (o.lh || 1.24)
  const lines = wrap(str, w, size, weight, max, font)
  lines.forEach((l, i) => text(l, x, y + size * 0.86 + i * lh, { size, weight, font, color: o.color || INK, alpha: o.alpha ?? 1 }))
  return y + lines.length * lh
}
export function drawPoints() {
  const P = sceneText('points', S), a = autoText(), title = P.title || a.title, list = P.list.slice(0, Math.max(0, Math.min(P.list.length, P.n)))
  camCrop(0, 0, W - PANEL, H, P.shift)
  const p = panel()
  let y = 84
  if (title) y = block(title, p.x, y, p.w, 56, 3, { font: 'display', weight: 400, lh: 1.12 }) + 12
  if (a.passage && !P.title) { const f = fitLine(a.passage, p.w, 30, 22, 700, 'sans'); text(f.str, p.x, y + 28, { size: f.size, weight: 700, font: 'sans', color: ACCENT }); y += 44 }
  if (!list.length) return
  y += 40
  // wszystkie pokazane punkty muszą się zmieścić: mniejsze litery, a gdy i to za mało — najstarsze znikają
  const room = H - y - 70, GAP = 30, tall = (l: string[], s: number) => l.reduce((n, t) => n + wrap(t, p.w - 30, s, 700, 4, 'sans').length * s * 1.24 + GAP, 0)
  let size = 46, shown = list
  while (tall(shown, size) > room && size > 34) size -= 2
  while (shown.length > 1 && tall(shown, size) > room) shown = shown.slice(1)
  shown.forEach((t, i) => {
    const now = i === shown.length - 1, end = block(t, p.x + 30, y, p.w - 30, size, 4, { color: now ? '#fff' : SOFT, alpha: now ? 1 : 0.62 })
    if (now) { g.fillStyle = ACCENT; g.fillRect(p.x, y + 4, 7, end - y - 10) }
    y = end + GAP
  })
}
export function drawReply() {
  const R = sceneText('reply', S), link = qrText(R.link || settings.prayerLink || '')
  camCrop(0, 0, W - PANEL, H, R.shift)
  const p = panel(), q = 400
  // całość wyśrodkowana w pionie: tytuł, zdanie, kod, podpis
  const hl = wrap(R.head, p.w, 68, 400, 3, 'display').length, tl = wrap(R.text, p.w, 36, 700, 4, 'sans').length
  let y = Math.max(60, (H - (hl * 76 + 22 + tl * 48 + (link ? 44 + q + 40 + 60 : 0))) / 2)
  if (R.head) y = block(R.head, p.x, y, p.w, 68, 3, { font: 'display', weight: 400, lh: 1.12 }) + 22
  if (R.text) y = block(R.text, p.x, y, p.w, 36, 4, { color: SOFT, lh: 1.34 }) + 44
  if (!link) return
  shadowBox(p.x, y, q + 40, q + 40, 20, '#fff', 0); qr(link, p.x + 20, y + 20, q)
  if (R.label) { const f = fitLine(R.label, p.w, 32, 22, 700, 'sans'); text(f.str, p.x, y + q + 40 + 48, { size: f.size, weight: 700, font: 'sans', color: ACCENT }) }
}
// Slajd duży (ok. 70% szerokości), obok wysoki wycinek kamery.
export function drawDuo() {
  const D = sceneText('duo', S), m = 36, gap = 24, bw = 1328, h = bw * 9 / 16, cw = W - 2 * m - gap - bw, y = (H - h) / 2, left = D.side === 'left'
  sourceBox(D.src, left ? m + cw + gap : m, y, bw, h, 18)
  const x = left ? m : m + bw + gap
  if (D.src === CAM_SRC) return // kamera już w dużym oknie
  shadowBox(x, y, cw, h, 18, '#000', 40, 0, 'rgba(0,0,0,0.7)')
  g.save(); g.beginPath(); g.roundRect(x, y, cw, h, 18); g.clip(); camCrop(x, y, cw, h, D.shift); g.restore()
}
// Plansze „Wieczerza” i „Tytuł części”: wspólne tło (settings.boardLook).
export const BOARD_LOOK = { bg: 'krem', draw: true, c1: '#1d2a44', c2: '#4a3524', image: '', dim: 0, ink: '', accent: '' }
function board(t: number) {
  const L = { ...BOARD_LOOK, ...(settings.boardLook || {}) }, light = LIGHT_BG.includes(L.bg), c = cleanInk(L.bg) as { ink: string, accent?: string }
  cdBackground(L, t, false)
  if (!light) shade(0.6, 0.9)
  return { ink: L.ink || c.ink, accent: L.accent || (light ? c.accent || '#b5653a' : ACCENT) }
}
export function drawTitle(t: number) {
  const T = sceneText('title', S), a = /kazanie/i.test(T.head) ? autoText() : { title: '', sub: '' }, title = T.title || a.title || T.head, head = title === T.head ? '' : T.head, sub = T.sub || a.sub, { ink, accent } = board(t), lw = 1300, x = 130
  let size = 150, lines = wrap(title, lw, size, 400, 4, 'display')
  while (lines.length > 2 && size > 92) { size -= 8; lines = wrap(title, lw, size, 400, 4, 'display') }
  // jedno słowo w drugiej linii — lepiej trochę mniejsze litery w jednej
  if (lines.length === 2) for (let k = size - 6; k >= 112; k -= 6) if (wrap(title, lw, k, 400, 2, 'display').length === 1) { size = k; lines = [title]; break }
  const lh = size * 1.06, all = (head ? 74 : 0) + lines.length * lh + (sub ? 84 : 0)
  let y = (H - all) / 2
  if (head) { text(head, x + 4, y + 36, { size: 42, weight: 700, font: 'sans', color: accent }); y += 74 }
  lines.forEach((l, i) => text(l, x, y + (i + 0.82) * lh, { size, weight: 400, font: 'display', color: ink })); y += lines.length * lh
  if (sub) { const f = fitLine(sub, lw, 42, 26, 700, 'sans'); text(f.str, x + 4, y + 66, { size: f.size, weight: 700, font: 'sans', color: ink }) }
}
export function drawSupper(t: number) {
  const P = sceneText('supper', S), { ink, accent } = board(t), lw = 1300, x = 130
  let size = 84, lines = wrap(P.text, lw, size, 400, 12, 'serif')
  while (lines.length * size * 1.3 > 560 && size > 40) { size -= 4; lines = wrap(P.text, lw, size, 400, 12, 'serif') }
  const lh = size * 1.3, all = (P.title ? 90 : 0) + lines.length * lh + (P.ref ? 80 : 0)
  let y = (H - all) / 2
  if (P.title) { text(P.title, x + 2, y + 44, { size: 52, weight: 400, font: 'display', color: accent }); y += 90 }
  lines.forEach((l, i) => text(l, x, y + (i + 0.78) * lh, { size, weight: 400, font: 'serif', color: ink })); y += lines.length * lh
  if (P.ref) text(P.ref, x + 2, y + 56, { size: 36, weight: 700, font: 'sans', color: ink })
}
export function drawBreak(t: number) {
  const B = sceneText('break', S)
  background(t)
  const f = fitLine(B.title, W - 300, 130, 60, 400, 'display'), s = fitLine(B.sub, W - 300, 44, 26, 700, 'sans')
  text(f.str, W / 2, H / 2 + (s.str ? 10 : 40), { size: f.size, weight: 400, font: 'display', color: INK, align: 'center' })
  if (s.str) text(s.str, W / 2, H / 2 + 96, { size: s.size, weight: 700, font: 'sans', color: SOFT, align: 'center' })
}
