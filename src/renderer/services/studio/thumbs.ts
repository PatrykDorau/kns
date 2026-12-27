// Miniatura transmisji na YouTube (1280×720 JPEG) z planu nabożeństwa: duży fragment albo tytuł na jednym kolorze, albo własny
// gotowy obraz. Na liście YouTube miniatura ma szerokość kciuka, więc napisy są duże i jest ich mało, a prawy dolny róg
// (czas trwania, „NA ŻYWO”) zostaje pusty.
import { settings } from '@/stores'
import type { Service, ThumbLook } from '@/types'
import { H, W, studio } from './state'
import { fit, fitLine, fontStr, g, img, paintOn, text, withOutline, withTextScale, wrap, type Font } from './paint'
import { mediaSlide, mediaUrl } from './media'

// [id, nazwa, podpowiedź]
export const THUMB_LAYOUTS: [ThumbLook['layout'], string, string][] = [
  ['fragment', 'Fragment', 'Duży fragment Biblii, tytuł pod nim'],
  ['srodek', 'Tytuł', 'Tytuł na środku, reszta pod nim'],
]
// [id, nazwa, tło, napis, akcent]
export const THUMB_COLORS: [string, string, string, string, string][] = [
  ['krem', 'Krem', '#fbf3e6', '#2a1a12', '#a8551a'],
  ['bialy', 'Biały', '#ffffff', '#16181d', '#c8531d'],
  ['pomarancz', 'Pomarańcz', '#f6a836', '#2a1a10', '#2a1a10'],
  ['granat', 'Granat', '#1d2a44', '#ffffff', '#f6a836'],
  ['zielen', 'Zieleń', '#2f4436', '#f7f3e8', '#e9c46a'],
  ['czern', 'Czerń', '#101114', '#ffffff', '#f6a836'],
]
export const THUMB_DEFAULT: ThumbLook = { layout: 'srodek', color: 'krem', passage: true, speaker: true, date: true, brand: true }
export function thumbLook(): ThumbLook {
  const L = { ...THUMB_DEFAULT, ...(settings.ytThumbLook || {}) }
  return THUMB_LAYOUTS.some(x => x[0] === L.layout) ? L : { ...L, layout: THUMB_DEFAULT.layout }
}
// Własny napis i obraz należą do jednego nabożeństwa — za tydzień miniatura sama wraca do planu.
export const thumbOwn = (svc?: Service | null) => (svc && settings.ytThumbOwn?.svc === svc.id ? settings.ytThumbOwn : null)
export function setThumbOwn(svc: Service, patch: { text?: string, pic?: string, on?: boolean }) { settings.ytThumbOwn = { ...(thumbOwn(svc) || {}), ...patch, svc: svc.id } }
export const thumbImage = (id?: string) => { const it = id ? mediaSlide(id) : null; return it?.type === 'image' ? mediaUrl(it.path) : '' }
const ownImage = (svc: Service) => { const o = thumbOwn(svc); return o?.on ? thumbImage(o.pic) : '' }
// Co w miniaturze nie pochodzi z planu: dopisek do klucza „z czego ją ustawiono”.
export function thumbTag(svc: Service): string {
  const o = thumbOwn(svc)
  if (ownImage(svc)) return '|obraz:' + o.pic
  const L = thumbLook()
  return '|' + [L.layout, L.color, L.passage, L.speaker, L.date, L.brand, o?.text?.trim() || ''].join(',')
}

const dayOf = (svc: Service) => new Date(svc.date + 'T12:00').toLocaleDateString('pl', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, c => c.toUpperCase())
// „w”, „i”, „na” nie zostają same na końcu wiersza
const glue = (s: string) => s.trim().replace(/(^|\s)(\p{L}{1,2})\s+(?=\S)/gu, '$1$2\u00a0')
// Największy rozmiar, w którym napis mieści się w całości (także pojedyncze długie słowo).
function title(str: string, w: number, from: number, to: number, font: Font, max: number) {
  const s = glue(str)
  for (let size = from; size >= to; size -= 10) {
    const lines = wrap(s, w, size, 400, max, font)
    g.font = fontStr(400, size, font)
    if (!lines.at(-1)?.endsWith('…') && lines.every(l => g.measureText(l).width <= w)) return { size, lines }
  }
  return { size: to, lines: wrap(s, w, to, 400, max, font).map(l => fitLine(l, w, to, to, 400, font).str) }
}
function brand(x: number, y: number, color: string, center = false) {
  const lg = img('./znak-obrys.png'), r = 68, gap = 28, name = 'KOŚCIÓŁ NA SKALE', size = 64, sp = 4
  g.save(); g.font = fontStr(700, size, 'cond'); g.letterSpacing = sp + 'px'; const w = r * 2 + gap + g.measureText(name).width - sp; g.restore()
  if (center) x -= w / 2
  g.fillStyle = '#fff'; g.beginPath(); g.arc(x + r, y + r, r, 0, Math.PI * 2); g.fill()
  if (lg) g.drawImage(lg, x + r - r * 0.8, y + r - r * 0.8, r * 1.6, r * 1.6)
  text(name, x + r * 2 + gap, y + r + 23, { size, weight: 700, font: 'cond', color, spacing: sp })
}
function paint(svc: Service, L: ThumbLook) {
  const [, , bg, ink, accent] = THUMB_COLORS.find(c => c[0] === L.color) || THUMB_COLORS[0]
  const what = thumbOwn(svc)?.text?.trim() || svc.sermonTitle?.trim() || '', passage = svc.passage?.trim() || '', speaker = svc.speaker?.trim() || '', date = dayOf(svc)
  const small = (str: string, x: number, y: number, align = 'left') => { const s = fitLine(str, W - 500, 58, 40, 700, 'sans'); text(s.str, x, y, { size: s.size, weight: 700, font: 'sans', color: accent, align }) }
  const M = 120, join = (list: (string | false)[], main: string) => list.filter(v => v && v !== main).join('  ·  ') // tytuł nie powtarza się pod sobą
  g.fillStyle = bg; g.fillRect(0, 0, W, H)
  if (L.layout === 'fragment') {
    if (L.brand) brand(M, 84, ink)
    const main = passage || what || speaker || 'Nabożeństwo', rows = [join([what, L.speaker && speaker], main), L.date && date].filter(Boolean) as string[]
    const t = title(main, W - M * 2, 330, 110, 'display', 2), lh = t.size * 1.04, base = H - 110 - rows.length * 78 - (rows.length ? 50 : 0) - (t.lines.length - 1) * lh
    t.lines.forEach((l, i) => text(l, M - 6, base + i * lh, { size: t.size, weight: 400, font: 'display', color: ink }))
    rows.forEach((r, i) => small(r, M, H - 110 - (rows.length - 1 - i) * 78))
    return
  }
  if (L.brand) brand(W / 2, 138, ink, true)
  const main = what || passage || speaker || 'Nabożeństwo', foot = join([L.passage && passage, L.speaker && speaker, L.date && date], main)
  const t = title(main, W - 280, 190, 90, 'display', 3), lh = t.size * 1.1, h = t.lines.length * lh + (foot ? 110 : 0), up = L.brand ? 275 : 70, top = up + (H - up - 90 - h) / 2
  t.lines.forEach((l, i) => text(l, W / 2, top + (i + 0.8) * lh, { size: t.size, weight: 400, font: 'display', color: ink, align: 'center' }))
  if (foot) small(foot, W / 2, top + t.lines.length * lh + 84, 'center')
}
// Miniatura jako obrazek. L — inny wygląd niż zapisany (kafelki do wyboru; bez własnego obrazu); czeka chwilę na obrazy
// (dekodowanie w tle). Własny obraz, którego nie da się wczytać, to błąd — zamiast niego nie wysyłamy czegoś innego.
export async function sermonThumb(svc: Service, L?: ThumbLook, width = 1280): Promise<string> {
  const look = L || thumbLook(), own = L ? '' : ownImage(svc), need = own || './znak-obrys.png'
  for (let i = 0; i < 30 && !img(need); i++) await new Promise(r => setTimeout(r, 100))
  if (own && !img(own)) throw new Error('nie udało się wczytać wybranego obrazu.')
  await document.fonts.ready
  const big = document.createElement('canvas'); big.width = W; big.height = H
  const prev = paintOn(big.getContext('2d'), studio.preview)
  try {
    if (own) { const im = img(own); g.fillStyle = '#000'; g.fillRect(0, 0, W, H); fit(im, im.naturalWidth, im.naturalHeight, 0, 0, W, H, 'cover') }
    else withOutline('', () => withTextScale(100, () => paint(svc, look), null))
  } finally { paintOn(prev.ctx, prev.look) }
  const c = document.createElement('canvas'); c.width = width; c.height = Math.round(width * 9 / 16)
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(big, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.9)
}
