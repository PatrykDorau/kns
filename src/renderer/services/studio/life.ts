// Scena „Życie kościoła”, trzy układy, w każdym baner można wyłączyć. Pływający: kamera w oknie na tle, ogłoszenie nachodzi
// na nią z prawej, baner w jej rogu. Boczny: kamera na całą wysokość, z prawej pas ogłoszeń jadących jedno za drugim, lekko
// nachodzących na obraz, a na kamerze mała plakietka z napisem, wydarzeniami i kodem QR. Ramka: kamera w dużym oknie,
// ogłoszenia obok, u dołu pas. Po wejściu w scenę kamera płynnie zmniejsza się z pełnego kadru, a reszta się pojawia.
import { churchEvents, settings, today } from '@/stores'
import { H, W, studio } from './state'
import { S, fitLine, g, rounded, text, tk, withOutline, withTextScale, wrap, shadowBox } from './paint'
import { carousel, carouselStack, cdBackground, drawCarousel, drawSlide, lifeLook, presetSwitched, slides } from './cards'
import { drawCamera } from './camera'
import { LIGHT_BG } from './backgrounds'
import { cleanBackground, cleanInk, isClean } from './clean'
import { glassPanel, shade } from './rough'

const M = 36, FRAME = { x: M, y: M, w: 1370, h: 770 }, ENTER = 900
const lastDraw = new WeakMap<object, number>(), enteredAt = new WeakMap<object, number>()
const ease = (k: number) => 1 - Math.pow(1 - k, 3)
const mix = (a: number, b: number, k: number) => a + (b - a) * k

// tylko to, co można pokazać publicznie: zaznaczone „Pokaż na nabożeństwie” i dla wszystkich (jak ogłoszenia)
export function publicEvents(max = 3) {
  return churchEvents.value
    .filter(e => e.projector && (e.audience || 'public') === 'public' && e.date && e.date >= today())
    .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')))
    .slice(0, max)
}
// Układ boczny: stałe wymiary (kamera, karty ogłoszeń i ile nachodzą na obraz)
const CAM_W = 1500, CARD_W = 500, CARD_H = CARD_W * 9 / 16, CARD_GAP = 28, OVERLAP = 116
// Układ pływający: proporcje ze szkicu
const FLOAT = { cam: { x: 116, y: 96, w: 1360, h: 888 }, ann: { x: 1050, y: 340, w: 800, h: 450 } }
const short = (date: string) => new Date(date + 'T12:00').toLocaleDateString('pl', { day: 'numeric', month: 'short' })

function cameraIn(x: number, y: number, w: number, h: number, r: number, sample: boolean) {
  if (!sample) { g.save(); rounded(x, y, w, h, r); g.clip(); drawCamera(x, y, w, h); g.restore(); return }
  rounded(x, y, w, h, r); g.fillStyle = 'rgba(12,10,8,0.82)'; g.fill() // miniatura presetu: miejsce na kamerę
  withOutline('', () => text('Kamera', x + w / 2, y + h / 2, { size: 72, weight: 400, font: 'display', color: '#f4ecdf', align: 'center' }))
}
// Ogłoszenia jadą w górę jednym ciągiem, w kółko; tempo z „Zmiana co”: jedna karta na tyle sekund.
function drawFeed(t: number, x: number) {
  const list = slides(), pitch = CARD_H + CARD_GAP
  const card = (sl, y) => {
    shadowBox(x, y, CARD_W, CARD_H, 14, '#000', 26, 8, 'rgba(0,0,0,0.5)')
    g.save(); rounded(x, y, CARD_W, CARD_H, 14); g.clip(); drawSlide(sl, x, y, CARD_W, CARD_H); g.restore()
  }
  if (list.length === 1) { card(list[0], (H - CARD_H) / 2); return } // jedno ogłoszenie stoi
  const every = Math.max(3, +studio.slideEvery || 8) * 1000, moved = (t / every) * pitch, base = Math.floor(moved / pitch), shift = moved - base * pitch
  for (let i = 0; i * pitch - shift < H; i++) card(list[(base + i) % list.length], i * pitch - shift + 20)
}
function drawSide(L, t: number, k: number, qrs, tile, logo, sample: boolean) {
  cdBackground(L, t, false)
  const onLight = LIGHT_BG.includes(L.bg), hasFeed = L.ann !== false && slides().length > 0
  // bez ogłoszeń kamera bierze cały kadr
  const camW = hasFeed ? mix(W, CAM_W, k) : W
  cameraIn(0, 0, camW, H, 0, sample)
  if (hasFeed) {
    g.save(); g.globalAlpha *= k
    const edge = g.createLinearGradient(camW - 150, 0, camW, 0); edge.addColorStop(0, 'rgba(0,0,0,0)'); edge.addColorStop(1, 'rgba(0,0,0,0.42)')
    g.fillStyle = edge; g.fillRect(camW - 150, 0, 150, H)
    g.restore()
    drawFeed(t, mix(W + 40, CAM_W - OVERLAP, k))
  }
  if (L.banner !== false) plaque(L, 32, H - 168, k, qrs, tile, logo, 2)
}
// Plakietka na kamerze: logo, napis, wydarzenia, kod QR; pusta — nie ma jej wcale.
function plaque(L, x: number, y: number, k: number, qrs, tile, logo, showEvents: number) {
  const onLight = LIGHT_BG.includes(L.bg)
  const events = L.events === false ? [] : publicEvents(showEvents), q = qrs(L)[0]
  if (!L.title && !L.brand && !events.length && !q) return
  const h = 136, ew = 270, tw = L.title || L.brand ? 470 : 0, w = 124 + tw + events.length * ew + (q ? h : 0)
  g.save(); g.globalAlpha *= k
  glassPanel(x, y, w, h, onLight ? 'rgba(255,250,240,0.9)' : 'rgba(16,10,6,0.8)')
  const ink = L.ink || (onLight ? '#2b2b2b' : '#f4ecdf'), soft = L.ink || (onLight ? ink : '#fbe3bd')
  logo(x + 20, y + 26, 84, !onLight)
  if (L.brand) text(L.brand.toUpperCase(), x + 124, y + (L.title ? 50 : 78), { size: 24, weight: 700, font: 'sans', color: soft })
  if (L.title) { const f = fitLine(L.title, tw - 20, 44, 26, 400, 'display'); text(f.str, x + 122, y + (L.brand ? 102 : 84), { size: f.size, weight: 400, font: 'display', color: ink }) }
  events.forEach((e, i) => {
    const ax = x + 124 + tw + i * ew
    g.fillStyle = onLight ? ink : 'rgba(255,240,220,0.3)'; g.fillRect(ax - 14, y + 26, 2, h - 52)
    text(short(e.date) + (e.time ? ' · ' + e.time : ''), ax, y + 50, { size: 23, weight: 700, font: 'sans', color: soft })
    wrap(String(e.title || ''), ew - 30, 26, 700, 2, 'sans').forEach((l, n) => text(l, ax, y + 86 + n * 32 * tk(), { size: 26, weight: 700, font: 'sans', color: ink }))
  })
  if (q) tile(q, x + w - h + 12, y + 12, h - 24, '')
  g.restore()
}
// Układ pływający: kamera w dużym oknie na tle, ogłoszenie nachodzi na nią z prawej, mały baner w jej lewym dolnym rogu.
function drawFloat(L, t: number, k: number, qrs, tile, logo, sample: boolean) {
  cdBackground(L, t, false)
  const c = L.ann === false ? null : carousel(t), box = FLOAT.cam
  const x = mix(0, box.x, k), y = mix(0, box.y, k), w = mix(W, box.w, k), h = mix(H, box.h, k), r = 18 * k
  if (!sample) { shadowBox(x, y, w, h, r, '#000', 36 * k, 0, 'rgba(0,0,0,0.5)') }
  cameraIn(x, y, w, h, r, sample)
  if (L.banner !== false) plaque(L, box.x + 36, box.y + box.h - 136 - 36, k, qrs, tile, logo, 0)
  if (c) {
    const a = FLOAT.ann, cx = mix(W + 40, a.x, k)
    shadowBox(cx, a.y, a.w, a.h, 16, '#000', 40, 12, 'rgba(0,0,0,0.55)')
    g.save(); rounded(cx, a.y, a.w, a.h, 16); g.clip(); drawCarousel(c, cx, a.y, a.w, a.h); g.restore()
  }
}

// Werset w okienku: tło jak na planszach, kamera w dużym oknie (albo bez niej) i kremowa karta z wersetem.
export function drawVerseWindow(v, L, t: number) {
  cdBackground({ ...L, draw: false }, t, false)
  const box = FLOAT.cam, cam = L.camera !== false, a = cam ? { x: 1010, y: 250, w: 840, h: 580 } : { x: 310, y: 170, w: 1300, h: 740 }
  if (cam) {
    if (!v.sample) { shadowBox(box.x, box.y, box.w, box.h, 18, '#000', 36, 0, 'rgba(0,0,0,0.5)') }
    cameraIn(box.x, box.y, box.w, box.h, 18, !!v.sample)
  }
  shadowBox(a.x, a.y, a.w, a.h, 18, '#fbf6ee', 40, 12, 'rgba(0,0,0,0.45)')
  const tx = a.x + 56, tw = a.w - 112, top = 150, room = a.h - top - 44
  const r = fitLine(v.ref, tw, 50, 32, 700, 'cond')
  text(r.str, tx, a.y + 84, { size: r.size, weight: 700, font: 'cond', color: '#a8551a', spacing: 2 })
  if (v.tr) { const f = fitLine(v.tr, tw, 26, 20, 500); text(f.str, tx, a.y + 122, { size: f.size, weight: 500, color: '#5f4a3c' }) }
  let size = cam ? 42 : 54, lines = wrap(v.text, tw, size, 400, 40, 'serif')
  while (lines.length * size * 1.34 * tk() > room && size > 22) { size -= 2; lines = wrap(v.text, tw, size, 400, 40, 'serif') }
  const lh = Math.round(size * 1.34)
  lines.forEach((l, i) => text(l, tx, a.y + top + (i * tk() + 1) * lh - lh * 0.25, { size, weight: 400, font: 'serif', color: '#2a1a12' }))
}
export function drawLife(t: number, qrs: (L) => { qr?: string, phone?: string }[], tile: (q, x: number, y: number, size: number, label: string) => void, logo: (x: number, y: number, size: number, ring: boolean) => void, sample = false) {
  const L = lifeLook()
  withOutline(L.outline, () => withTextScale(L.textSize, () => lifeBoard(L, t, qrs, tile, logo, sample), L.tx || null, L.texts))
}
function lifeBoard(L, t: number, qrs, tile, logo, sample: boolean) {
  const seen = lastDraw.get(S) ?? -1e9
  const sw = presetSwitched('life', S.styles?.life ?? settings.lifeLook)
  if (t - seen > 400 || sw) enteredAt.set(S, t)
  lastDraw.set(S, t)
  // animacja tylko na żywym podglądzie i wizji; przy wyjściu ze sceny przenikanie rysuje jej kopię, gotową, bez wejścia
  const live = S === studio.program || S === studio.preview
  const k = sample || !live ? 1 : ease(Math.min(1, (t - (enteredAt.get(S) ?? t)) / ENTER))

  if (L.layout === 'float') { drawFloat(L, t, k, qrs, tile, logo, sample); return }
  drawSide(L, t, k, qrs, tile, logo, sample)
}
