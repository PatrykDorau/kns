// Rysowanie na płótnie: bieżący kontekst (g) i wygląd, który właśnie rysujemy (S — wizja albo podgląd),
// obrazy z pamięci podręcznej i pomocnicze (dopasowanie, tekst, zawijanie, tło).
import type { Look } from '@/types'
import { H, W } from './state'

export let g: CanvasRenderingContext2D = null
export let S: Look = null
// Rysuj na tym płótnie ten wygląd; zwraca poprzednie, żeby je przywrócić.
export function paintOn(ctx: CanvasRenderingContext2D, look: Look) {
  const prev = { ctx: g, look: S }
  g = ctx; S = look
  return prev
}
const images = new Map() // adres → obraz (grafiki ogłoszeń, logo, rzutnik)

/* ---------- pomocnicze ---------- */
// Grafiki dekodowane poza rysowaniem: createImageBitmap rozpakowuje (i duże zmniejsza do wielkości kadru) w tle,
// a płótno dostaje gotową bitmapę. Rysowanie wprost z <img> dekodowało grafikę przy pierwszym narysowaniu — w takcie klatki:
// każde nowe ogłoszenie wjeżdżające w „Życiu kościoła” zatrzymywało obraz na 1–2 klatki (w oknie wizji od razu widać).
// Duże zdjęcie z telefonu (4000×3000 = ~48 MB w karcie) rysowane co klatkę z oryginału przepełniało też pamięć obrazów Chromium.
// Bitmapa dostaje pola naturalWidth/naturalHeight/complete jak obraz, więc reszta kodu jej nie odróżnia.
// Dopóki grafika się nie zdekoduje, img() zwraca null (jak przy wczytywaniu).
const BIG = 2560 * 1440
const asImage = (o: any, w: number, h: number) => { try { Object.defineProperties(o, { naturalWidth: { value: w }, naturalHeight: { value: h }, complete: { value: true } }) } catch { /* już ma */ } return o }
async function decoded(raw: HTMLImageElement, url: string) {
  const nw = raw.naturalWidth, nh = raw.naturalHeight
  // animowane GIF-y i SVG zostają obrazem (bitmapa to jedna klatka / SVG bez stałego rozmiaru)
  if (/\.(gif|svg)(\?|$)/i.test(url) || /^data:image\/(gif|svg)/i.test(url)) { await raw.decode().catch(() => {}); return raw }
  const s = nw * nh > BIG ? Math.max(W / nw, H / nh) : 1 // dalej pokrywa cały kadr (tryb „wypełnij”)
  const w = Math.max(1, Math.round(nw * s)), h = Math.max(1, Math.round(nh * s))
  const bm = await createImageBitmap(raw, s < 1 ? { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' } : {})
  return asImage(bm, bm.width, bm.height)
}
const ready = new WeakSet<object>()
// świeżo zdekodowane — okno wizji wgrywa je do karty zawczasu (loop.ts, warmStep)
const fresh: any[] = []
export const takeFresh = () => fresh.shift()
export function img(url) {
  if (!url) return null
  let im = images.get(url)
  if (!im) {
    const raw = new Image()
    if (/^(https?|media):/.test(url)) raw.crossOrigin = 'anonymous' // bez tego płótno „brudzi się” i karta nie zakoduje klatki
    raw.onload = () => {
      decoded(raw, url).catch(async () => { await raw.decode().catch(() => {}); return raw })
        .then(out => { if (images.get(url) === raw) { ready.add(out); images.set(url, out); if (fresh.length < 50) fresh.push(out) } })
    }
    raw.src = url
    images.set(url, raw)
    im = raw
  }
  return ready.has(im) ? im : null
}
// Wczytaj (i zdekoduj) z wyprzedzeniem — np. wszystkie ogłoszenia, zanim któreś wjedzie na wizję.
export function preload(urls: (string | undefined)[]) { for (const u of urls) if (u) img(u) }
// Grafika rysowana wyraźnie mniejsza niż jest (ogłoszenie 1600 px w ramce Życia kościoła, okienko PIP): domyślne
// skalowanie płótna gubi szczegóły (rozmyte, poszarpane litery). Pomniejszamy raz, wysoką jakością, w tle — na wielkość
// w kadrze (po przekształceniu płótna) — i rysujemy gotową kopię. Filmy i kamera — bez zmian (klatka co chwilę inna).
// Kopia powstaje od razu (w tej samej klatce) — pomniejszanie po połowie (jak mipmapy), każdy krok wysoką jakością.
// Dawniej kopię robiło w tle createImageBitmap, a do tego czasu grafika szła z oryginału zwykłym skalowaniem płótna —
// każdy slajd ogłoszeń przez pierwsze chwile był rozmyty/poszarpany i dopiero potem się wyostrzał.
// Szerokości zaokrąglone w górę do 64 px: animacja wjazdu (zmienny rozmiar) korzysta z kilku kopii, nie z nowej co klatkę.
const scaled = new WeakMap<object, { w: number, h: number, c: HTMLCanvasElement, at: number }[]>()
function halve(src: CanvasImageSource, sw: number, sh: number, w: number, h: number) {
  let cur = src, cw = sw, ch = sh
  while (cw / 2 >= w * 1.05) {
    const nw = Math.round(cw / 2), nh = Math.round(ch / 2)
    const c = document.createElement('canvas'); c.width = nw; c.height = nh
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(cur, 0, 0, nw, nh)
    cur = c; cw = nw; ch = nh
  }
  const c = document.createElement('canvas'); c.width = w; c.height = h
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(cur, 0, 0, w, h)
  return c
}
function sharp(src, dw: number, dh: number) {
  // tylko zdekodowane grafiki (bitmapy) — GIF/SVG zostają obrazem, płótna zmieniają treść
  if (typeof ImageBitmap === 'undefined' || !(src instanceof ImageBitmap)) return src
  const m = g.getTransform(), k = Math.hypot(m.a, m.b) || 1
  const sw = (src as any).naturalWidth || src.width, sh = (src as any).naturalHeight || src.height
  const want = Math.round(dw * k)
  if (!want || want > sw * 0.8 || want < 16) return src // prawie w pełnym rozmiarze (albo powiększenie) — oryginał
  const w = Math.min(sw, Math.ceil(want / 64) * 64), h = Math.max(1, Math.round(w * sh / sw))
  let list = scaled.get(src)
  if (!list) { list = []; scaled.set(src, list) }
  let c = list.find(x => x.w === w)
  if (!c) {
    if (list.length >= 4) list.sort((p, q) => p.at - q.at).shift()
    c = { w, h, c: halve(src, sw, sh, w, h), at: 0 }
    list.push(c)
  }
  c.at = performance.now()
  g.imageSmoothingQuality = 'high' // kopia ciut większa niż w kadrze — ostatnie pomniejszenie też wysoką jakością
  return c.c
}
export function fit(src, sw, sh, x, y, w, h, mode = 'contain') {
  const s = mode === 'cover' ? Math.max(w / sw, h / sh) : Math.min(w / sw, h / sh)
  const dw = sw * s, dh = sh * s
  const q = g.imageSmoothingQuality, use = sharp(src, dw, dh)
  g.drawImage(use, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh)
  g.imageSmoothingQuality = q
}
export function rounded(x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r) }
// Zaokrąglony prostokąt (albo koło: r = połowa boku) z rozmytym cieniem — rysowany raz do obrazka, potem tylko kopiowany.
// Cień z rozmyciem co klatkę (wizja i podgląd) to jedna z najdroższych operacji płótna na słabszej karcie.
// Kształt zmieniający rozmiar co klatkę (przejście) — rysowany wprost, żeby nie tworzyć obrazków na każdą klatkę.
const shadowCache = new Map<string, HTMLCanvasElement>()
let shadowMiss = 0, shadowMissAt = 0
export function shadowBox(x: number, y: number, w: number, h: number, r: number, fill: string, blur: number, offY = 0, color = 'rgba(0,0,0,0.5)') {
  const rw = Math.round(w), rh = Math.round(h), rb = Math.round(blur)
  if (rw < 1 || rh < 1) return
  const key = rw + '|' + rh + '|' + Math.round(r) + '|' + fill + '|' + rb + '|' + Math.round(offY) + '|' + color
  let c = shadowCache.get(key)
  if (!c) {
    const now = performance.now()
    if (now - shadowMissAt > 500) { shadowMiss = 0; shadowMissAt = now }
    if (++shadowMiss > 4 || rb === 0) {
      g.save(); g.shadowColor = color; g.shadowBlur = blur; g.shadowOffsetY = offY; rounded(x, y, w, h, r); g.fillStyle = fill; g.fill(); g.restore()
      return
    }
    const pad = Math.ceil(rb * 1.6 + Math.abs(offY))
    c = document.createElement('canvas'); c.width = rw + pad * 2; c.height = rh + pad * 2
    const q = c.getContext('2d')
    q.shadowColor = color; q.shadowBlur = rb; q.shadowOffsetY = Math.round(offY)
    q.beginPath(); q.roundRect(pad, pad, rw, rh, Math.min(r, rw / 2, rh / 2)); q.fillStyle = fill; q.fill()
    if (shadowCache.size >= 24) shadowCache.delete(shadowCache.keys().next().value)
  } else shadowCache.delete(key)
  shadowCache.set(key, c)
  const pad = (c.width - rw) / 2
  g.drawImage(c, x - pad + (w - rw) / 2, y - pad + (h - rh) / 2)
}
// Grafika na cały kadr: rozmyte tło z tej samej grafiki + grafika w całości.
// Prostokąt obrazu bez przezroczystych marginesów: wycięta postać stoi dokładnie tam, gdzie ją postawimy.
const trims = new WeakMap<object, { x: number, y: number, w: number, h: number }>()
export function trimmed(im) {
  let box = trims.get(im)
  if (box) return box
  const nw = im.naturalWidth, nh = im.naturalHeight, k = Math.min(1, 300 / Math.max(nw, nh)), w = Math.max(1, Math.round(nw * k)), h = Math.max(1, Math.round(nh * k))
  box = { x: 0, y: 0, w: nw, h: nh }
  try {
    const c = document.createElement('canvas'); c.width = w; c.height = h
    const p = c.getContext('2d', { willReadFrequently: true }); p.drawImage(im, 0, 0, w, h)
    const d = p.getImageData(0, 0, w, h).data
    let l = w, r = -1, t = h, b = -1
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 16) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y) }
    if (r >= 0) { const sx = nw / w, sy = nh / h; box = { x: l * sx, y: t * sy, w: (r - l + 1) * sx, h: (b - t + 1) * sy } }
  } catch { /* bez przycięcia */ }
  trims.set(im, box)
  return box
}
// Rozmyte tło liczone raz na grafikę (w 1/4 rozdzielczości — rozmycie i tak nie ma szczegółów) i potem tylko
// kopiowane: rozmycie całego kadru 1920×1080 w każdej klatce zjadało słabszą kartę graficzną.
const blurred = new WeakMap<object, HTMLCanvasElement>()
const BQ = 4
function blurredOf(im) {
  let c = blurred.get(im)
  if (c) return c
  c = document.createElement('canvas'); c.width = (W + 120) / BQ; c.height = (H + 120) / BQ
  const p = c.getContext('2d', { alpha: false })
  p.filter = 'blur(' + 40 / BQ + 'px) brightness(0.45)'
  const s = Math.max(c.width / im.naturalWidth, c.height / im.naturalHeight), dw = im.naturalWidth * s, dh = im.naturalHeight * s
  p.drawImage(im, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh)
  blurred.set(im, c)
  return c
}
export function fullImage(im) {
  // grafika na cały kadr (16:9) — tła nie widać, nie ma co rozmywać
  if (Math.abs(im.naturalWidth / im.naturalHeight - W / H) > 0.01) g.drawImage(blurredOf(im), -60, -60, W + 120, H + 120)
  fit(im, im.naturalWidth, im.naturalHeight, 0, 0, W, H, 'contain')
}
// Tło planszy: ciemne, z wolno płynącymi plamami w kolorach kościoła.
export function background(t) {
  g.fillStyle = '#0f1013'; g.fillRect(0, 0, W, H)
  const blob = (cx, cy, r, color) => { const gr = g.createRadialGradient(cx, cy, 0, cx, cy, r); gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(15,16,19,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, H) }
  blob(W * (0.25 + 0.08 * Math.sin(t / 7000)), H * (0.3 + 0.1 * Math.cos(t / 9000)), 900, 'rgba(232,163,61,0.32)')
  blob(W * (0.8 + 0.06 * Math.cos(t / 8000)), H * (0.75 + 0.08 * Math.sin(t / 6000)), 800, 'rgba(224,122,95,0.26)')
  blob(W * (0.6 + 0.1 * Math.sin(t / 11000)), H * 0.1, 600, 'rgba(169,139,255,0.12)')
}
// Czcionki: zwykła (Segoe UI), wąska plakatowa (Bahnschrift Condensed — jest w Windows 10/11) i szeryfowa (Georgia).
export const FAMILY = { ui: '"Segoe UI", system-ui, sans-serif', display: '"DM Serif Display", Georgia, serif', sans: 'Manrope, "Segoe UI", sans-serif', poster: 'Impact, "Bahnschrift Condensed", sans-serif', cond: '"Bahnschrift Condensed", Bahnschrift, Impact, sans-serif', serif: 'Georgia, "Palatino Linotype", serif' }
export type Font = keyof typeof FAMILY
// Czcionki czystych plansz: z plików aplikacji, zwykłe znaki i polskie osobno.
const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'
const LATIN_EXT = 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2113,U+2C60-2C7F,U+A720-A7FF'
for (const [family, file, descriptors] of [['DM Serif Display', 'dm-serif-display', { weight: '400' }], ['DM Serif Display', 'dm-serif-display', { weight: '400', style: 'italic' }], ['Manrope', 'manrope', { weight: '700' }]] as [string, string, FontFaceDescriptors][]) {
  const shape = (descriptors.weight === '700' ? '700' : '400') + '-' + (descriptors.style || 'normal')
  for (const [part, unicodeRange] of [['latin', LATIN], ['latin-ext', LATIN_EXT]]) new FontFace(family, `url(./fonts/${file}-${part}-${shape}.woff2)`, { ...descriptors, unicodeRange }).load().then(f => document.fonts.add(f)).catch(() => {})
}
// Rozmiar napisów z presetu (80–130%): mnoży każdy rozmiar czcionki w czasie rysowania planszy albo nakładki — pomiary
// (zawijanie, dopasowanie do szerokości) liczą się w tym samym rozmiarze, więc dłuższe napisy same się zawijają albo zmniejszają.
let tscale = 1
export const tk = () => tscale
// Zmiany pojedynczych napisów z Przygotowania (przesunięcie, rozmiar, kolor) — obowiązują razem z rozmiarem napisów presetu.
// dx/dy — przesunięcie, s — rozmiar %, c — kolor, ls — odstęp liter (% wielkości), f — czcionka, b — pogrubienie,
// i — kursywa, u — wielkie litery, o — krycie %, sh — cień
export type TextEdit = { dx?: number, dy?: number, s?: number, c?: string, ls?: number, f?: string, b?: boolean, i?: boolean, u?: boolean, o?: number, sh?: boolean }
// Własne pola tekstowe dodane w Przygotowaniu (prawy przycisk na podglądzie); wygląd — w zmianach napisów (klucz „u:id”).
export type UserText = { id: string, str: string, x: number, y: number }
let edits: Record<string, TextEdit> | null = null
export function withTextScale<R>(pct: number | undefined, draw: () => R, ed?: Record<string, TextEdit> | null, user?: UserText[] | null) {
  const p = tscale, pe = edits; tscale = Math.max(0.8, Math.min(1.3, (+pct || 100) / 100)); if (ed !== undefined) edits = ed // bez trzeciego argumentu — zmiany zostają (np. zegar w dymku)
  try { const r = draw(); if (user?.length) for (const u of user) text(u.str, u.x, u.y, { size: 56, weight: 700, font: 'sans', color: '#ffffff', align: 'center', id: 'u:' + u.id }); return r } finally { tscale = p; edits = pe }
}
// Napis rozpoznajemy po wyglądzie i miejscu (czcionka, kolor, wyrównanie, kolumna) — nie po treści, bo ta się zmienia
// (zegar, wydarzenia, dłuższy tytuł). Linie zawiniętego napisu i cyfry zegara mają ten sam klucz — ruszają się razem.
let keyX: number | null = null, keyShift = 0
export function textKey(x: number, color: string, font: string, weight: number, italic: boolean, align: string) {
  return [font, weight, italic ? 'i' : '', align, String(color).toLowerCase(), Math.round(((keyX ?? x) - keyShift) / 20)].join('|')
}
export function keyAnchor<R>(x: number, draw: () => R) { const p = keyX; keyX = x; try { return draw() } finally { keyX = p } }
// wjeżdżający pasek: klucz liczony od miejsca, w którym pasek stanie
export function withKeyShift<R>(v: number, draw: () => R) { const p = keyShift; keyShift = v; try { return draw() } finally { keyShift = p } }
export const editOf = (key: string) => edits?.[key]
// Przygotowanie: gdzie stoją napisy (w pikselach płótna) — do klikania i przeciągania
export let textBoxes: { key: string, x: number, y: number, w: number, h: number }[] | null = null
export const recordText = (on: boolean) => { const b = textBoxes; textBoxes = on ? [] : null; return b }
export function noteText(key: string, x: number, y: number, w: number, size: number, align: string) {
  if (!textBoxes) return
  const left = align === 'center' ? x - w / 2 : align === 'right' || align === 'end' ? x - w : x, m = g.getTransform()
  const a = m.transformPoint(new DOMPoint(left, y - size * 0.82)), b = m.transformPoint(new DOMPoint(left + w, y + size * 0.22))
  textBoxes.push({ key, x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) })
}
export const fontStr = (weight, size, font: Font = 'ui', italic = false) => `${italic ? 'italic ' : ''}${weight} ${Math.round(size * tscale * 10) / 10}px ${FAMILY[font] || FAMILY.ui}`
// Obwódka ciemnych napisów na jasnych planszach (ustawiana na czas rysowania planszy).
let halo = ''
export function setHalo(c: string) { const p = halo; halo = c; return p }
// Obwódka napisów wybrana w presecie: obowiązuje na czas rysowania planszy, napisy na własnych panelach ją wyłączają.
let outline = ''
export const outlineNow = () => outline
export const outlineWidth = (size: number) => Math.min(14, Math.max(3, size * 0.09))
export function setOutline(c?: string) { const p = outline; outline = c || ''; return p }
export function withOutline<R>(c: string | undefined, draw: () => R) { const p = setOutline(c); try { return draw() } finally { setOutline(p) } }
export const luminance = (hex: string) => { const n = parseInt(String(hex || '#f6a836').slice(1), 16); return (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255 }
const darkHex = (c: string) => { const m = /^#([0-9a-f]{6})$/i.exec(c); if (!m) return false; const n = parseInt(m[1], 16); return ((n >> 16) * 0.3 + (n >> 8 & 255) * 0.59 + (n & 255) * 0.11) < 120 }
// Napisy z cieniem albo obwódką (napisy pieśni, werset, plansze): cień rozmywany przez kartę graficzną w każdej
// klatce był drogi — taki napis rysujemy raz na osobnym płótnie i potem tylko go kopiujemy (setki razy taniej).
const sprites = new Map<string, { c: HTMLCanvasElement, ox: number, oy: number }>()
if (typeof document !== 'undefined') document.fonts?.addEventListener?.('loadingdone', () => sprites.clear()) // doczytana czcionka — narysuj od nowa
function sprite(str: string, o: { size: number, weight: number, color: string, align: string, shadow: number, font: Font, italic: boolean, spacing: number }, stroke: string, strokeW: number) {
  const key = [str, o.size, o.weight, o.color, o.align, o.shadow, o.font, o.italic, o.spacing, stroke, strokeW, tscale].join('|')
  let sp = sprites.get(key)
  if (sp) { sprites.delete(key); sprites.set(key, sp); return sp } // ostatnio używane na koniec
  const c = document.createElement('canvas'), p = c.getContext('2d')
  p.font = fontStr(o.weight, o.size, o.font, o.italic)
  if (o.spacing) p.letterSpacing = o.spacing + 'px'
  const m = p.measureText(str)
  const asc = m.fontBoundingBoxAscent || o.size, desc = m.fontBoundingBoxDescent || o.size * 0.3
  const pad = Math.ceil(o.shadow * 2 + strokeW + o.size * 0.3)
  const left = Math.ceil(m.actualBoundingBoxLeft || 0), right = Math.ceil(Math.max(m.width, m.actualBoundingBoxRight || 0))
  c.width = Math.max(1, left + right + pad * 2); c.height = Math.ceil(asc + desc + pad * 2 + o.shadow / 6)
  p.font = fontStr(o.weight, o.size, o.font, o.italic) // po zmianie rozmiaru płótna ustawienia się zerują
  if (o.spacing) p.letterSpacing = o.spacing + 'px'
  p.textAlign = 'left'; p.textBaseline = 'alphabetic'; p.fillStyle = o.color
  const bx = pad + left, by = pad + asc
  if (o.shadow) { p.shadowColor = 'rgba(0,0,0,0.85)'; p.shadowBlur = o.shadow; p.shadowOffsetY = o.shadow / 6 }
  if (stroke) { p.lineJoin = 'round'; p.lineWidth = strokeW; p.strokeStyle = stroke; p.strokeText(str, bx, by); if (outline) p.shadowColor = 'transparent' }
  p.fillText(str, bx, by)
  const shift = o.align === 'center' ? m.width / 2 : o.align === 'right' || o.align === 'end' ? m.width : 0
  sp = { c, ox: bx + shift, oy: by }
  sprites.set(key, sp)
  if (sprites.size > 120) sprites.delete(sprites.keys().next().value)
  return sp
}
export function text(str, x, y, { size = 48, weight = 600, color = '#fff', align = 'left', alpha = 1, shadow = 0, font = 'ui' as Font, italic = false, spacing = 0, id = '' } = {}) {
  str = String(str ?? '')
  if (!str) return
  const key = id || (edits || textBoxes ? textKey(x, color, font, weight, italic, align) : ''), ed = key ? editOf(key) : null
  if (ed) {
    x += ed.dx || 0; y += ed.dy || 0
    if (ed.s) { size *= ed.s / 100; spacing *= ed.s / 100 }
    if (ed.c) color = ed.c
    if (ed.ls) spacing += size * ed.ls / 100
    if (ed.f && FAMILY[ed.f]) font = ed.f as Font
    if (ed.b != null) weight = ed.b ? 800 : 400
    if (ed.i != null) italic = ed.i
    if (ed.u) str = str.toLocaleUpperCase('pl')
    if (ed.o != null) alpha *= Math.max(0, Math.min(100, ed.o)) / 100
    if (ed.sh != null) shadow = ed.sh ? Math.max(shadow, Math.round(size * 0.22)) : 0
  }
  spacing *= tscale // odstęp między literami rośnie razem z napisem
  if (textBoxes) { g.save(); g.font = fontStr(weight, size, font, italic); if (spacing) g.letterSpacing = spacing + 'px'; const w = g.measureText(str).width; g.restore(); noteText(key, x, y, w, size * tscale, align) }
  const halo1 = !shadow && halo && !outline && darkHex(color)
  if ((shadow || outline || halo1) && typeof color === 'string') {
    const stroke = outline || (halo1 ? halo : ''), strokeW = outline ? outlineWidth(size) : halo1 ? Math.min(16, Math.max(5, size * 0.16)) : 0
    const sp = sprite(str, { size, weight, color, align, shadow, font, italic, spacing }, stroke, strokeW)
    const a = g.globalAlpha
    g.globalAlpha = a * alpha
    g.drawImage(sp.c, x - sp.ox, y - sp.oy)
    g.globalAlpha = a
    return
  }
  g.save()
  g.globalAlpha *= alpha
  g.font = fontStr(weight, size, font, italic)
  if (spacing) g.letterSpacing = spacing + 'px'
  g.fillStyle = color; g.textAlign = align as CanvasTextAlign; g.textBaseline = 'alphabetic'
  if (shadow) { g.shadowColor = 'rgba(0,0,0,0.85)'; g.shadowBlur = shadow; g.shadowOffsetY = shadow / 6 }
  else if (halo && !outline && darkHex(color)) { g.lineJoin = 'round'; g.lineWidth = Math.min(16, Math.max(5, size * 0.16)); g.strokeStyle = halo; g.strokeText(str, x, y) }
  if (outline) { g.lineJoin = 'round'; g.lineWidth = outlineWidth(size); g.strokeStyle = outline; g.strokeText(str, x, y); g.shadowColor = 'transparent' }
  g.fillText(str, x, y)
  g.restore()
}
// Tekst w kilku liniach (zawijanie po słowach), najwyżej max linii.
export function wrap(str, width, size, weight, max, font: Font = 'ui') {
  g.save(); g.font = fontStr(weight, size, font)
  const out = []
  for (const para of String(str).split('\n')) {
    let line = ''
    for (const w of para.split(/[^\S\u00a0]+/).filter(Boolean)) { // twarda spacja skleja wyrazy
      const tryLine = line ? line + ' ' + w : w
      if (g.measureText(tryLine).width > width && line) { out.push(line); line = w } else line = tryLine
    }
    if (line) out.push(line)
  }
  g.restore()
  if (out.length > max) { out.length = max; out[max - 1] = out[max - 1].replace(/\s*\S*$/, '') + '…' }
  return out
}
// Jedna linia, która musi się zmieścić: najpierw mniejsza czcionka (do min), potem skrót z „…”.
export function fitLine(str, maxW, size, min, weight, font: Font = 'ui', italic = false) {
  g.save()
  const width = sz => { g.font = fontStr(weight, sz, font, italic); return g.measureText(str).width }
  while (size > min && width(size) > maxW) size -= 2
  let out = String(str)
  if (width(size) > maxW) {
    g.font = fontStr(weight, size, font, italic)
    while (out.length > 1 && g.measureText(out + '…').width > maxW) out = out.slice(0, -1)
    out = out.replace(/[\s·,.-]+$/, '') + '…'
  }
  g.restore()
  return { str: out, size }
}
