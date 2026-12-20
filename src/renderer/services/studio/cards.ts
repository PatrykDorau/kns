// Plansze: ogłoszenia w pętli (grafiki, karty z tekstem, karta najbliższego nabożeństwa), odliczanie
// w stylu grafik ogłoszeń (papier, fala, timer), plansza końcowa z kodami QR.
import qrcode from 'qrcode-generator'
import { currentAnnouncements, nearestService, projectorGraphics, servicePlace, serviceTime, sortedServices, today } from '@/stores'
import type { Look, StudioSlide } from '@/types'
import { H, W, studio } from './state'
import { S, background, fit, fitLine, g, img, paintOn, rounded, text, tk, trimmed, withOutline, withTextScale, wrap } from './paint'
import { drawMedia, drawSlideOf, mediaSlide, mediaUrl } from './media'
import { BACKGROUNDS, BG_IDS } from './backgrounds'
import { drawCamera } from './camera'
import { MOODS, drawPeak, isMood } from './peak'
import { drawSketch, dust } from './rough'
import { CLEAN, cleanBackground, hasBlock, isClean } from './clean'
import { settings } from '@/stores'

let slideBase = 0
export const svcWhen = svc => (svc ? new Date(svc.date + 'T12:00').toLocaleDateString('pl', { weekday: 'long', day: 'numeric', month: 'long' }) + ', ' + serviceTime(svc) : '')
// Slajdy ogłoszeń (zaznaczone „Pokaż na nabożeństwie”, tylko „dla wszystkich” — transmisja jest publiczna):
// najpierw grafiki, potem ogłoszenia bez grafiki jako karty z tekstem, na końcu (jeśli włączona) karta nabożeństwa.
// Własne ogłoszenia dokłada się na pulpicie, a kolejność ustawia przeciąganiem (settings.studioOrder).
export function slideCandidates(): StudioSlide[] {
  const pub = currentAnnouncements.value.filter(a => a.projector && (a.audience || 'public') === 'public')
  const own = (settings.studioExtra || []).map(x => { const it = x.pic ? mediaSlide(x.pic) : null; return { id: x.id, title: x.title, own: true, ...(it?.type === 'image' ? { image: mediaUrl(it.path) } : { text: x.text || '' }) } })
  const list: StudioSlide[] = [
    { id: 'sermon', title: 'Kazanie i kaznodzieja', sermon: true },
    ...pub.filter(a => a.image).map(a => ({ id: 'a' + a.id, title: a.title, image: a.image })),
    ...projectorGraphics.value.filter(x => x.key.startsWith('e')).map(x => ({ id: x.key, title: x.name, image: x.image })),
    ...pub.filter(a => !a.image).map(a => ({ id: 'a' + a.id, title: a.title, text: a.text || '' })),
    ...own,
    { id: 'svc', title: 'Najbliższe nabożeństwo', service: true },
  ]
  const order = settings.studioOrder || [], rank = (c: StudioSlide) => { const i = order.indexOf(c.id); return i < 0 ? order.length : i }
  return list.map((c, i) => ({ c, i })).sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i).map(x => x.c)
}
// Przenosi ogłoszenie na miejsce innego (przeciąganie, strzałki).
export function moveSlide(id: string, to: string) {
  const ids = slideCandidates().map(c => c.id), from = ids.indexOf(id), at = ids.indexOf(to)
  if (from < 0 || at < 0 || from === at) return
  ids.splice(from, 1); ids.splice(at, 0, id)
  settings.studioOrder = ids
}
// kilka ogłoszeń naraz, zaczynając od bieżącego (ramka „Życie kościoła”)
export function carouselStack(t, count) {
  const list = slides()
  if (!list.length) return []
  const every = Math.max(3, +studio.slideEvery || 8) * 1000, i = Math.floor(Math.max(0, t - slideBase) / every)
  return Array.from({ length: Math.min(count, list.length) }, (_, n) => list[(i + n) % list.length])
}
// karta kazania: gdy w planie jest co pokazać; nie w Życiu kościoła — to czas po nabożeństwie
export const hasSermon = () => { const n = nearestService.value; return !!(n?.sermonTitle || n?.passage || n?.speaker) }
// Zamiast ogłoszeń z aplikacji — materiał z Biblioteki Streamu (prezentacja, film, zdjęcie, napis), wybrany w Bibliotece.
// Wszystkie sceny, które pokazują ogłoszenia (Odliczanie, Życie kościoła, „Ogłoszenia w pętli”), biorą wtedy jego.
// Osobno dla każdej sceny z ogłoszeniami: Odliczanie, Życie kościoła i pętla ogłoszeń (scena Materiał / okienko).
export const ANN_SCENES: [string, string][] = [['countdown', 'Odliczanie'], ['life', 'Życie kościoła'], ['loop', 'Ogłoszenia w pętli']]
export const annKey = (scene?: string) => (scene === 'countdown' || scene === 'life' ? scene : 'loop')
// Odliczanie i Życie kościoła: najpierw preset (annSrc: id materiału, „app” — ogłoszenia z aplikacji, puste — jak ogólne),
// potem ustawienie ogólne (zakładka „Ogłoszenia”). Pętla ogłoszeń: wybór w Bibliotece, potem ogólne.
// L — wygląd, którego dotyczy (wizja, podgląd, preset w Przygotowaniu); bez niego — bieżące ustawienia planszy.
export function annSource(scene = S?.scene, L: Look | null = S) {
  const k = annKey(scene)
  let id: string
  if (k === 'loop') { const by = settings.annSourceBy; id = by && 'loop' in by ? by.loop : settings.annSource }
  else {
    const st = L?.styles ? (k === 'countdown' ? L.styles.cd : L.styles.life) : null, look = st || (k === 'countdown' ? settings.cdLook : settings.lifeLook)
    const own = look?.annSrc
    id = own === 'app' ? '' : own || settings.annSource
  }
  return id && mediaSlide(id) ? id : ''
}
export function slides(life = S?.scene === 'life') {
  const src = annSource(S?.scene, S)
  if (src) return [{ id: '@src:' + src, title: '', media: src }]
  return slideCandidates().filter(c => !studio.hidden.includes(c.id) && (!c.sermon || (!life && hasSermon())))
    .map(c => (c.image ? (img(c.image) ? { ...c, im: img(c.image) } : null) : c)).filter(Boolean)
}
export function carousel(t) {
  const list = slides()
  if (!list.length) return null
  const every = Math.max(3, +studio.slideEvery || 8) * 1000, d = Math.max(0, t - slideBase)
  const i = Math.floor(d / every) % list.length, k = (d % every) / 600
  if (S === studio.program && studio.slideId !== list[i].id) studio.slideId = list[i].id
  return { cur: list[i], prev: list[(i - 1 + list.length) % list.length], mix: list.length > 1 ? Math.min(1, k) : 1 }
}
// Kliknięcie ogłoszenia na pulpicie: od razu ono, potem dalej po kolei.
export function showSlide(id) {
  const list = slides(false), idx = list.findIndex(x => x.id === id) // kliknięcie przychodzi spoza rysowania
  if (idx < 0) return
  const every = Math.max(3, +studio.slideEvery || 8) * 1000
  slideBase = performance.now() - idx * every - 600
}
// Ogłoszenie bez grafiki: pomarańczowa karta jak grafiki ogłoszeń — tytuł i treść.
export function textSlide(sl, x, y, w, h) {
  const gr = g.createLinearGradient(x, y, x + w, y + h); gr.addColorStop(0, '#f0a24f'); gr.addColorStop(1, '#dc7a3c')
  g.fillStyle = gr; g.fillRect(x, y, w, h)
  const k = w / 1240, pad = 90 * k
  const tl = wrap(sl.title, w - pad * 2, Math.round(84 * k), 800, 2)
  const bl = wrap(sl.text, w - pad * 2, Math.round(42 * k), 500, 5)
  const th = tl.length * 96 * k, bh = bl.length * 56 * k, gap = bl.length ? 40 * k : 0
  let cy = y + (h - th - gap - bh) / 2 + 76 * k
  tl.forEach(l => { text(l, x + w / 2, cy, { size: Math.round(84 * k), weight: 800, color: '#2a1a10', align: 'center' }); cy += 96 * k })
  cy += gap - 20 * k
  bl.forEach(l => { text(l, x + w / 2, cy + 20 * k, { size: Math.round(42 * k), weight: 500, color: '#2a1a10', align: 'center' }); cy += 56 * k })
}
// ogłoszenia mają swoje grafiki — obwódka napisów planszy ich nie dotyczy
export const drawSlide = (sl, x, y, w, h) => withOutline('', () => withTextScale(100, () => slideOn(sl, x, y, w, h), null))
function slideOn(sl, x, y, w, h) {
  if (sl.media) { g.save(); g.fillStyle = '#000'; g.fillRect(x, y, w, h); g.translate(x, y); g.scale(w / W, h / H); drawSlideOf(sl.media, it => drawMedia(it, true)); g.restore(); return }
  if (sl.im) fit(sl.im, sl.im.naturalWidth, sl.im.naturalHeight, x, y, w, h, 'cover')
  else if (sl.sermon) sermonCard(x, y, w, h)
  else if (sl.service) serviceCard(x, y, w, h)
  else textSlide(sl, x, y, w, h)
}
// Następne nabożeństwo, które się jeszcze NIE zaczęło (dzisiejsze po godzinie rozpoczęcia już nie).
export function upcomingService() {
  const now = Date.now()
  return [...sortedServices.value].reverse().find(s => s.date && new Date(`${s.date}T${serviceTime(s)}`).getTime() > now) || null
}
// Nakładka Werset: miejsce (dół, bok, okienko); okienko ma tło jak plansze i opcjonalnie kamerę w dużym oknie.
export const VERSE_DEFAULT = { place: 'bottom', camera: true, ink: '', accent: '', bg: 'krem', draw: false, c1: '#1d2a44', c2: '#e8952f', image: '', dim: 0 } as const
// Karty nabożeństwa i kazania: krem z delikatną linią gór (jak plansza odliczania), cienka ramka, spokojny szeryf.
const PAGE = { ink: '#2a1a12', soft: '#5f4a3c', accent: '#a8551a', line: 'rgba(58,38,26,0.3)' }
function paperCard(x, y, w, h) {
  const k = w / 1240, zoom = Math.max(w / W, h / H), m = 30 * k
  g.save(); g.translate(x + (w - W * zoom) / 2, y + (h - H * zoom) / 2); g.scale(zoom, zoom); cleanBackground('krem', 'frame'); g.globalAlpha *= CLEAN.krem.alpha; drawSketch(0, true, CLEAN.krem.ink, CLEAN.krem.at); g.restore()
  g.save(); g.strokeStyle = PAGE.line; g.lineWidth = Math.max(1, 2 * k); g.strokeRect(x + m, y + m, w - m * 2, h - m * 2); g.restore()
  return k
}
// Kaznodzieja stoi na dolnej krawędzi ramki po prawej; bez zdjęcia zostaje małe logo.
function pagePerson(name, x, y, w, h, k) {
  const it = mediaSlide(cardPic(name)), pic = it?.type === 'image' && img(mediaUrl(it.path)), m = 30 * k
  if (!pic) {
    const r = 46 * k, lg = img('./znak-obrys.png'), lx = x + w - r - 76 * k, ly = y + h - r - 70 * k
    g.fillStyle = '#fff'; g.beginPath(); g.arc(lx, ly, r, 0, Math.PI * 2); g.fill()
    if (lg) g.drawImage(lg, lx - r * 0.8, ly - r * 0.8, r * 1.6, r * 1.6)
    return false
  }
  const box = trimmed(pic), s = Math.min(w * 0.42 / box.w, (h - m * 2 - 30 * k) / box.h), pw = box.w * s, ph = box.h * s
  g.save(); g.beginPath(); g.rect(x, y + m, w, h - m * 2); g.clip()
  g.drawImage(pic, box.x, box.y, box.w, box.h, x + w * 0.76 - pw / 2, y + h - m - ph, pw, ph)
  g.restore()
  return true
}
const pageRule = (x, y, k) => { g.fillStyle = PAGE.accent; g.fillRect(x, y, 64 * k, 3 * k) }
export function serviceCard(x, y, w, h) {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip()
  const k = paperCard(x, y, w, h), svc = upcomingService(), speaker = svc?.speaker || ''
  const photo = pagePerson(speaker, x, y, w, h, k), tx = x + 92 * k, tw = w * (photo ? 0.5 : 0.62)
  const day = svc ? new Date(svc.date + 'T12:00').toLocaleDateString('pl', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, c => c.toUpperCase()) : 'Termin wkrótce'
  const size = Math.round(78 * k), lines = wrap(day.replace(', ', ',\n'), tw, size, 400, 2, 'serif'), lh = size * 1.18
  const where = svc ? 'godz. ' + serviceTime(svc) + ' · ' + servicePlace(svc) : 'Szczegóły na kns-nabo.netlify.app'
  const sermon = svc?.sermonTitle || '', more = svc ? [svc.passage, speaker].filter(Boolean).join(' · ') : ''
  const blockH = 58 * k + lines.length * lh + 62 * k + (sermon || more ? 46 * k + (sermon ? 66 * k : 0) + (more ? 48 * k : 0) : 0)
  let ty = y + (h - blockH) / 2 + 26 * k
  const eye = fitLine('NAJBLIŻSZE NABOŻEŃSTWO', tw, Math.round(32 * k), Math.round(24 * k), 700, 'cond')
  text(eye.str, tx, ty, { size: eye.size, weight: 700, font: 'cond', color: PAGE.accent, spacing: 6 * k })
  ty += 34 * k
  lines.forEach((l, i) => text(l, tx, ty + (i * tk() + 0.82) * lh, { size, weight: 400, font: 'serif', color: PAGE.ink }))
  ty += lines.length * lh
  const wf = fitLine(where, tw, Math.round(36 * k), Math.round(24 * k), 500, 'sans')
  text(wf.str, tx, ty + 44 * k, { size: wf.size, weight: 500, font: 'sans', color: PAGE.soft })
  ty += 62 * k
  if (sermon || more) {
    pageRule(tx, ty + 18 * k, k); ty += 34 * k
    if (sermon) { const t = fitLine('„' + sermon + '”', tw, Math.round(44 * k), Math.round(26 * k), 400, 'serif', true); text(t.str, tx, ty + 46 * k, { size: t.size, weight: 400, font: 'serif', italic: true, color: PAGE.ink }); ty += 62 * k }
    if (more) { const m = fitLine(more, tw, Math.round(32 * k), Math.round(22 * k), 500, 'sans'); text(m.str, tx, ty + 36 * k, { size: m.size, weight: 500, font: 'sans', color: PAGE.soft }) }
  }
  g.restore()
}
// Karta kazania jak plakat: kaznodzieja duży, na tle słońca, tytuł wielki u dołu i nachodzi na postać.
function sermonCard(x, y, w, h, n = nearestService.value, thumb = false) {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip()
  const k = paperCard(x, y, w, h), m = 30 * k, it = mediaSlide(cardPic(n?.speaker)), pic = it?.type === 'image' && img(mediaUrl(it.path))
  const main = n.sermonTitle || n.passage || n.speaker || 'Nabożeństwo', verse = n.sermonTitle ? n.passage : '', who = main === n.speaker ? '' : n.speaker
  const tx = x + 76 * k, tw = w - 152 * k
  if (pic) {
    const cx = x + w * 0.66, box = trimmed(pic), s = Math.max(h * 1.16 / box.h, w * 0.5 / box.w), pw = box.w * s, ph = box.h * s
    g.fillStyle = 'rgba(244,190,120,0.5)'; g.beginPath(); g.arc(cx, y + h * 0.4, h * 0.38, 0, Math.PI * 2); g.fill()
    g.save(); g.beginPath(); g.rect(x + m, y + m, w - m * 2, h - m * 2); g.clip()
    g.drawImage(pic, box.x, box.y, box.w, box.h, cx - pw / 2, y + h * 0.06, pw, ph)
    g.restore()
    // lewa strona i dół wtapiają się w papier, żeby tytuł na postaci dał się czytać
    const side = g.createLinearGradient(x + w * 0.34, 0, x + w * 0.6, 0); side.addColorStop(0, 'rgba(251,243,230,0.96)'); side.addColorStop(1, 'rgba(251,243,230,0)')
    g.fillStyle = side; g.fillRect(x + m, y + m, w * 0.6 - m, h - m * 2)
    const veil = g.createLinearGradient(0, y + h * 0.56, 0, y + h * 0.86); veil.addColorStop(0, 'rgba(251,243,230,0)'); veil.addColorStop(1, 'rgba(251,243,230,0.97)')
    g.fillStyle = veil; g.fillRect(x + m, y + h * 0.56, w - m * 2, h * 0.44 - m)
  } else if (!thumb) pagePerson('', x, y, w, h, k) // miniatura: logo już jest u góry
  // logo u góry, reszta jedną kolumną przy lewym dolnym rogu: etykieta, tytuł, fragment i kaznodzieja
  const r = 38 * k, lx = tx + r, ly = y + 58 * k + r, lg = img('./znak-obrys.png')
  g.fillStyle = '#fff'; g.beginPath(); g.arc(lx, ly, r, 0, Math.PI * 2); g.fill()
  if (lg) g.drawImage(lg, lx - r * 0.8, ly - r * 0.8, r * 1.6, r * 1.6)
  text('KOŚCIÓŁ NA SKALE', tx + r * 2 + 16 * k, ly + 11 * k, { size: Math.round(32 * k), weight: 700, font: 'cond', color: PAGE.ink, spacing: 3 * k })
  const col = pic ? w * 0.6 : tw, sizes = [124, 108, 94, 80, 66].map(v => Math.round(v * k))
  const size = sizes.find(v => !wrap(main, col, v, 400, 3, 'serif').at(-1).endsWith('…')) || sizes[4], lines = wrap(main, col, size, 400, 3, 'serif'), lh = size * 1.06
  const foot = [verse, who].filter(Boolean).join('  ·  '), base = y + h - (foot ? 122 : 76) * k, top = base - (lines.length - 1) * lh
  const when = n?.date === today() && !thumb ? 'DZIŚ KAZANIE' : 'KAZANIE · ' + new Date(n.date + 'T12:00').toLocaleDateString('pl', { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase()
  const eye = fitLine(when, col, Math.round(34 * k), Math.round(24 * k), 700, 'cond')
  text(eye.str, tx, top - size * 0.86 - 14 * k, { size: eye.size, weight: 700, font: 'cond', color: PAGE.accent, spacing: 5 * k })
  lines.forEach((l, i) => text(l, tx, top + i * lh * tk(), { size, weight: 400, font: 'serif', color: PAGE.ink }))
  if (foot) { const f = fitLine(foot, tw, Math.round(36 * k), Math.round(26 * k), 600, 'sans'); text(f.str, tx, y + h - 66 * k, { size: f.size, weight: 600, font: 'sans', color: PAGE.soft }) }
  g.restore()
}
// Miniatura transmisji na YouTube: karta kazania tego nabożeństwa (kaznodzieja ze zdjęcia na karcie ogłoszeń, tytuł,
// fragment, data) — 1280×720 JPEG. Czeka chwilę na zdjęcie i logo (dekodowanie w tle).
export async function sermonThumb(svc): Promise<string> {
  const it = mediaSlide(cardPic(svc?.speaker)), url = it?.type === 'image' ? mediaUrl(it.path) : ''
  for (let i = 0; i < 30 && !((!url || img(url)) && img('./znak-obrys.png')); i++) await new Promise(r => setTimeout(r, 100))
  const big = document.createElement('canvas'); big.width = W; big.height = H
  const prev = paintOn(big.getContext('2d'), studio.preview)
  try { withOutline('', () => withTextScale(100, () => sermonCard(0, 0, W, H, svc, true), null)) } finally { paintOn(prev.ctx, prev.look) }
  const c = document.createElement('canvas'); c.width = 1280; c.height = 720
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(big, 0, 0, 1280, 720)
  return c.toDataURL('image/jpeg', 0.9)
}
// ogłoszenia mają własne grafiki i karty — rozmiar napisów planszy ich nie dotyczy
export const drawCarousel = (c, x, y, w, h) => withOutline('', () => withTextScale(100, () => carouselOn(c, x, y, w, h), null))
function carouselOn(c, x, y, w, h) {
  if (c.cur === c.prev) { drawSlide(c.cur, x, y, w, h); return } // jedno (np. materiał z Biblioteki) — raz, nie dwa razy
  drawSlide(c.prev, x, y, w, h)
  if (c.mix < 1) { g.save(); g.globalAlpha = c.mix; drawSlide(c.cur, x, y, w, h); g.restore() } else drawSlide(c.cur, x, y, w, h)
}
// Kod QR rysowany na płótnie (macierz liczona raz dla danego tekstu).
export const qrCache = new Map()
export function qr(str, x, y, size) {
  let m = qrCache.get(str)
  if (!m) {
    qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8']
    const c = qrcode(0, 'M'); c.addData(str); c.make()
    const n = c.getModuleCount()
    m = { n, dark: Array.from({ length: n * n }, (_, i) => c.isDark(Math.floor(i / n), i % n)) }
    qrCache.set(str, m)
  }
  x = Math.round(x); y = Math.round(y); size = Math.round(size) // całe piksele — bez jasnych kresek między kratkami
  const cell = Math.floor(size / (m.n + 2)), off = Math.floor((size - cell * m.n) / 2)
  g.fillStyle = '#fff'; g.fillRect(x, y, size, size)
  g.fillStyle = '#2b2b2b'
  for (let i = 0; i < m.dark.length; i++) if (m.dark[i]) g.fillRect(x + off + (i % m.n) * cell, y + off + Math.floor(i / m.n) * cell, cell, cell)
}
// Kod QR przelewu (standard banków w Polsce: aplikacja banku po zeskanowaniu wypełnia przelew).
export function bankQr(e) {
  const acct = String(e.account || '').replace(/\D/g, '')
  if (acct.length !== 26) return ''
  const clean = v => String(v || '').replace(/\|/g, ' ').trim()
  return `|PL|${acct}|000000|${clean(e.name).slice(0, 20)}|${clean(e.title).slice(0, 32)}|||`
}

/* ---------- styl grafik ogłoszeń: pogniecony papier, karta, logo u dołu ---------- */
export const CARD = { x: 80, y: 80, w: W - 160, h: H - 175 }
let paperCanvas: HTMLCanvasElement = null
export function paper() {
  if (!paperCanvas) {
    // raz: jasny papier z delikatnymi „zagnieceniami” i ziarnem
    paperCanvas = document.createElement('canvas'); paperCanvas.width = W; paperCanvas.height = H
    const p = paperCanvas.getContext('2d')
    p.fillStyle = '#efece6'; p.fillRect(0, 0, W, H)
    let seed = 7
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let i = 0; i < 70; i++) {
      p.beginPath()
      const x = rnd() * W, y = rnd() * H
      p.moveTo(x, y)
      for (let k = 0; k < 3; k++) p.lineTo(x + (rnd() - 0.5) * 900, y + (rnd() - 0.5) * 700)
      p.closePath()
      p.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(120,110,95,0.045)'
      p.fill()
    }
    const im = p.getImageData(0, 0, W, H), d = im.data
    for (let i = 0; i < d.length; i += 4) { const n = (rnd() - 0.5) * 10; d[i] += n; d[i + 1] += n; d[i + 2] += n }
    p.putImageData(im, 0, 0)
  }
  g.drawImage(paperCanvas, 0, 0)
}
// Fala u góry: dwie warstwy (ciemniejsza pod spodem) z falującą dolną krawędzią.
export function topWave() {
  const wave = (base, amp, len, phase, color) => {
    g.beginPath(); g.moveTo(0, 0); g.lineTo(W, 0)
    for (let x = W; x >= 0; x -= 20) g.lineTo(x, base + amp * Math.sin((x / len) * Math.PI * 2 + phase))
    g.closePath(); g.fillStyle = color; g.fill()
  }
  wave(250, 26, 760, 1.2, '#e8952f')
  wave(222, 22, 640, 0, '#f6a836')
}
export function countdownLeft() {
  const svc = nearestService.value
  const start = studio.countdownTo || (svc ? new Date(`${svc.date}T${serviceTime(svc)}`).getTime() : 0)
  return Math.max(0, Math.ceil((start - Date.now()) / 1000))
}
// Odliczanie: minuty od teraz (np. 10) albo 0 — do godziny nabożeństwa.
export function setCountdown(minutes) { studio.countdownTo = minutes ? Date.now() + minutes * 60000 : 0; armed = false }
export function addCountdown(minutes) { studio.countdownTo = Math.max(Date.now(), studio.countdownTo || Date.now()) + minutes * 60000 }
export let armed = false, zeroAt = 0
export function setArmed(v: boolean, at = 0) { armed = v; zeroAt = at }
// Wygląd „Odliczania” (Studio → Scena): domyślnie papier z falą i ogłoszeniami w środku.
export const CD_DEFAULT = { bg: 'krem', draw: true, c1: '#1d2a44', c2: '#e8952f', image: '', dim: 0, title: 'ZACZYNAMY ZA', done: 'ZARAZ ZACZYNAMY', sub: '', brand: 'KOŚCIÓŁ NA SKALE', foot: '{nabożeństwo}', layout: 'edit', timer: 'plain', accent: '#1a2a9a', ink: '#1a2a9a', show: 'ann', photo: '' } as const
// tło spoza listy (np. dawna „Góra” z motywami) — Krem
const safeBg = L => (BG_IDS.includes(L.bg) ? L : { ...L, bg: 'krem' })
// wizja rysuje wygląd z chwili „Na wizję” (S.styles), podgląd — bieżące ustawienia
export const styleOf = (k: 'cd' | 'end' | 'life', live) => (S?.styles ? S.styles[k] : live)
export const cdLook = () => safeBg({ ...CD_DEFAULT, ...(styleOf('cd', settings.cdLook) || {}) })
// Wygląd „Końca”: tło jak w odliczaniu, układ (karta z kafelkami, obok siebie, duży napis), napis i podpis.
export const END_DEFAULT = { bg: 'krem', draw: true, c1: '#1d2a44', c2: '#e8952f', image: '', dim: 0, title: 'DZIĘKUJEMY, ŻE BYLIŚCIE Z NAMI', sub: 'Do zobaczenia: {nabożeństwo}', brand: 'KOŚCIÓŁ NA SKALE', layout: 'edit', pic: '', link: '', linkLabel: 'Wszystkie nasze linki' } as const
export const endLook = () => safeBg({ ...END_DEFAULT, ...(styleOf('end', settings.endLook) || {}) })
// Ramka sceny „Życie kościoła”: tło jak w planszach, napisy, ogłoszenia, wydarzenia i kod QR.
export const LIFE_DEFAULT = { bg: 'krem', draw: false, c1: '#1d2a44', c2: '#e8952f', image: '', dim: 0, layout: 'side', banner: true, title: 'Życie kościoła', brand: 'KOŚCIÓŁ NA SKALE', ann: true, events: true, qr: 'youtube', link: '' } as const
export const lifeLook = () => safeBg({ ...LIFE_DEFAULT, ...(styleOf('life', settings.lifeLook) || {}) })
// Pasek mówcy: {mówca} i {kazanie} — z najbliższego nabożeństwa; puste pole — nic.
export const LOWER_DEFAULT = { style: 'rock', name: '{mówca}', sub: '{kazanie}', color: '#f6a836', logo: true, photo: '@speaker', photoSize: 'm' } as const
// Zdjęcia mówców: imię w planie bywa krótsze niż przy zdjęciu („Piotr” i „Piotr Gruchała” to ta sama osoba).
const nameKey = n => String(n || '').toLowerCase().replace(/\s+/g, ' ').trim()
const sameName = (a, b) => { const x = nameKey(a), y = nameKey(b); return !!x && !!y && (x === y || x.startsWith(y + ' ') || y.startsWith(x + ' ')) }
export const photosOf = name => (settings.speakerPhotos || []).filter(p => sameName(p.name, name))
export const currentSpeaker = () => nearestService.value?.speaker || ''
export function speakerPic(name) { const own = photosOf(name), list = !own.length && demo ? settings.speakerPhotos || [] : own; return (list.find(p => p.on) || list[0])?.pic || '' }
// Zdjęcie na kartach ogłoszeń: osobne od paska mówcy, ustawiane w zakładce Ogłoszenia.
export function cardPic(name) { const list = settings.cardPhotos || []; return (list.find(p => sameName(p.name, name)) || (demo ? list[0] : null))?.pic || '' }
export function setCardPic(name, pic) { settings.cardPhotos = [...(settings.cardPhotos || []).filter(p => !sameName(p.name, name)), ...(pic ? [{ name, pic }] : [])] }
export function choosePhoto(entry) { for (const p of photosOf(entry.name)) p.on = p.id === entry.id }
// zdjęcie na pasku: stałe z presetu, wybrane zdjęcie mówcy z nabożeństwa albo żadne
const photoFor = L => (L.photo === '' ? '' : L.photo && L.photo !== '@speaker' ? L.photo : speakerPic(fill(L.name)))
export const lowerPic = L => L.pic ?? photoFor(L)
export const lowerNow = () => { const L = { ...LOWER_DEFAULT, ...(settings.lowerLook || {}) }; return { ...L, pic: photoFor(L) } }
export const lowerLookOf = () => S?.lowerLook || lowerNow()
// Kod QR (nakładka): własny link w rogu albo na środku obrazu, z napisem.
export const QR_DEFAULT = { style: 'card', place: 'br', size: 'm', link: '', title: 'Zeskanuj telefonem', sub: '', ink: '', outline: '' } as const
export const qrLook = () => S?.qrLook || { ...QR_DEFAULT, ...(settings.qrLook || {}) }
// „kns.pl/zapisy” bez https:// telefon pokazałby jako zwykły tekst — dopisujemy
export function qrText(v) { const s = String(v || '').trim(); return /^[\p{L}\d-]+(\.[\p{L}\d-]+)+([/?#:].*)?$/u.test(s) ? 'https://' + s : s }
// Baner (nakładka na Kamerze i Rzutniku): styl, kolor, napis, podpis, dopisek i kod QR.
export const BANNER_DEFAULT = { style: 'band', color: '#f6a836', title: 'Dziękujemy, że byliście z nami!', sub: 'Do zobaczenia: {nabożeństwo}', note: '', qr: 'all', link: '', pic: '', place: 'bottom' } as const
// Banery: jeden albo kolejka kilku (slajdy w kółko co „sec” sekund). Podgląd — bieżące ustawienia; wizja — kopia z chwili
// wysłania (S.banner), więc zmiany na pulpicie widać najpierw na podglądzie, a na wizję idą po potwierdzeniu.
export const bannerSet = () => ({
  list: (settings.bannerCycle && settings.bannerQueue?.length ? settings.bannerQueue : [settings.banner || {}]).map(b => ({ ...BANNER_DEFAULT, ...b })),
  sec: Math.max(4, Math.min(120, +settings.bannerSec || 10)),
})
// podgląd: jeden baner, bez przełączania — z kolejki ten wskazany strzałkami (kolejka rusza dopiero na wizji)
export const bannerNow = () => {
  if (S?.banner) return S.banner
  const { list } = bannerSet(), i = studio.bannerPv % list.length
  return { list: [list[i < 0 ? i + list.length : i]], sec: 10, at: 0 }
}
// wizja: kopia z chwili wysłania; podgląd (i miniatury presetów przez S.prayerLook) — jak banery
export const prayerLook = () => S?.prayerLook || ({ textSize: settings.prayerTextSize, tx: settings.prayerTx, texts: settings.prayerTexts, ink: settings.prayerInk, outline: settings.prayerOutline, style: settings.prayerStyle, head: settings.prayerHead, text: settings.prayerText, sub: settings.prayerSub, link: settings.prayerLink, label: settings.prayerLinkLabel })
// banery presetu: edycja i miniatura pokazują jeden, kolejka rusza dopiero na wizji
export const presetBanners = (d, edit = false) => ((!edit && d.cycle && d.queue?.length) ? d.queue : [d.banner]).map(b => ({ ...BANNER_DEFAULT, ...b }))
const dimmed = L => { g.fillStyle = 'rgba(0,0,0,' + Math.max(0, Math.min(0.8, (L.dim ?? 45) / 100)) + ')'; g.fillRect(0, 0, W, H) }
// Pola w napisach: wstawione z nabożeństwa; gdy nie ma czego wstawić, cały napis znika. Miniatury pokazują przykład.
let demo = false
export const setDemo = (v: boolean) => { demo = v }
export const isDemo = () => demo
export function fill(str) {
  let s = String(str || ''), empty = false
  const svc = upcomingService(), near = nearestService.value
  const put = (token, value, sample) => { if (s.includes(token)) { const v = value || (demo ? sample : ''); if (!v) empty = true; s = s.split(token).join(v) } }
  put('{nabożeństwo}', svc ? svcWhen(svc) + ' · ' + servicePlace(svc) : '', 'niedziela, 10:00')
  put('{mówca}', near?.speaker, 'Imię mówcy')
  put('{kazanie}', [near?.sermonTitle, near?.passage].filter(Boolean).join(' · '), 'Tytuł kazania')
  return empty ? '' : s
}
// Rysowanie gór zaczyna się, gdy plansza wchodzi na ekran: osobny zegar dla podglądu i wizji; kopia przy przenikaniu
// i miniatury pokazują gotowy rysunek, a podgląd w Przygotowaniu (S.loop) rysuje w kółko.
const sketchSeen = new WeakMap<object, { start: number, last: number }>()
// Inny preset tej samej sceny poszedł na wizję (np. Życie kościoła: „Kolumna” → „Ramka”) — animacja wejścia od nowa,
// jak przy wejściu sceny (wcześniej scena się nie zmieniała, więc był tylko fade). Porównanie treści presetu, nie obiektu
// (okno wizji dostaje nowe obiekty przy każdej zmianie stanu); JSON tylko, gdy obiekt się zmienił.
const presetSeen = new WeakMap<object, Record<string, { obj: unknown, json: string }>>()
export function presetSwitched(kind: string, cur: unknown): boolean {
  let m = presetSeen.get(S)
  if (!m) { m = {}; presetSeen.set(S, m) }
  const e = m[kind]
  if (e && e.obj === cur) return false
  const json = JSON.stringify(cur ?? null)
  m[kind] = { obj: cur, json }
  return !!e && e.json !== json
}
const styleKey = () => (S.scene === 'countdown' ? 'cd' : S.scene === 'end' ? 'end' : 'life')
export function sketchLine(L, t, color, at, cross = undefined) {
  const onAir = S === studio.program || S === studio.preview
  if (S?.loop) { drawSketch(t, false, color, at, cross, 'x'); return }
  if (demo || L.draw === false || !onAir) { drawSketch(t, true, color, at, cross); return }
  let c = sketchSeen.get(S)
  const k = styleKey(), sw = presetSwitched('sketch-' + k, S.styles?.[k] ?? settings[k === 'cd' ? 'cdLook' : k + 'Look'])
  if (!c || t - c.last > 400 || sw) { c = { start: t, last: t }; sketchSeen.set(S, c) }
  c.last = t
  drawSketch(t - c.start, false, color, at, cross, S === studio.program ? 'p' : 'v')
}
// Tło planszy: namalowana góra (Szczyt, Świt, Noc, Żar), papier, szkic, góry, dwa kolory, grafika z Biblioteki albo kamera.
export function cdBackground(L, t, side = true) {
  if (isMood(L.bg)) { drawPeak(L.bg); sketchLine(L, t, MOODS[L.bg].line, MOODS[L.bg].at, MOODS[L.bg].cross); dust(t); dimmed(L); return }
  if (isClean(L.bg)) {
    const c = CLEAN[L.bg]
    const block = hasBlock(L.bg, L.layout)
    cleanBackground(L.bg, L.layout, L.ink)
    g.save(); g.globalAlpha = c.alpha // linia ma być tłem, nie treścią
    if (block) { g.beginPath(); g.rect(c.clip[0], 0, c.clip[1], H); g.clip() }
    sketchLine(L, t, c.clip && !block ? c.ink : c.line, c.at); g.restore()
    return
  }
  if (BACKGROUNDS[L.bg]) return BACKGROUNDS[L.bg](t)
  if (L.bg === 'camera') { drawCamera(); dimmed(L); return }
  if (L.bg === 'colors') {
    const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, L.c1 || CD_DEFAULT.c1); gr.addColorStop(1, L.c2 || CD_DEFAULT.c2)
    g.fillStyle = gr; g.fillRect(0, 0, W, H); return
  }
  if (L.bg === 'image') {
    const it = mediaSlide(L.image), im = it?.type === 'image' && img(mediaUrl(it.path))
    if (!im) { paper(); return }
    fit(im, im.naturalWidth, im.naturalHeight, 0, 0, W, H, 'cover')
    dimmed(L); return
  }
  paper(); if (side) sideArt()
}
// Miniatura tła do wyboru (raz, 320×180).
export function bgThumb(id: string) {
  const c = document.createElement('canvas'); c.width = 320; c.height = 180
  const ctx = c.getContext('2d'); ctx.scale(320 / W, 180 / H)
  const prev = paintOn(ctx, studio.preview)
  setDemo(true)
  try { cdBackground({ ...CD_DEFAULT, bg: id, dim: 0 }, 4000) } finally { setDemo(false); paintOn(prev.ctx, prev.look) }
  return c.toDataURL('image/jpeg', 0.8)
}
// Proste grafiki po bokach: lewy — okrąg z kropkami, prawy — szczyty jak w logo.
export function sideArt() {
  g.save()
  g.lineWidth = 16; g.strokeStyle = '#f6a836'
  g.beginPath(); g.arc(150, 760, 150, 0, Math.PI * 2); g.stroke()
  g.fillStyle = 'rgba(43,43,43,0.55)'
  for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(60 + k * 46, 470 + r * 46, 7, 0, Math.PI * 2); g.fill() }
  g.lineWidth = 14; g.strokeStyle = '#2b2b2b'; g.lineJoin = 'round'
  g.beginPath(); g.moveTo(1630, 1000); g.lineTo(1715, 870); g.lineTo(1765, 930); g.lineTo(1830, 820); g.lineTo(1910, 960); g.stroke()
  g.fillStyle = '#f6a836'; g.beginPath(); g.arc(1800, 520, 44, 0, Math.PI * 2); g.fill()
  g.lineWidth = 6; g.strokeStyle = 'rgba(43,43,43,0.5)'
  g.beginPath(); for (let k = 0; k < 4; k++) { g.moveTo(1660, 610 + k * 34); g.quadraticCurveTo(1720, 590 + k * 34, 1780, 610 + k * 34); g.quadraticCurveTo(1840, 630 + k * 34, 1900, 610 + k * 34) } g.stroke()
  g.restore()
}
