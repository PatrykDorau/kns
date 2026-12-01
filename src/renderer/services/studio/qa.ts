// Ekran pytań (Q&A) w scenie „Rzutnik”: rzutnik pokazuje stronę pytań (materiał „Strona internetowa”), której Stream
// nie przechwyci jako materiału — więc Stream sam pobiera z bazy pytanie „na ekranie” (to samo co strona, co 2 s)
// i rysuje je w tym samym stylu (Minimal, Jasne, Bez tła — wybór moderatora), z kodem QR do zadawania pytań.
import { cloud } from '@/stores'
import { H, W } from './state'
import { fontStr, g, img, text, wrap } from './paint'
import { qr } from './cards'

const WEB = 'https://kns-nabo.netlify.app'
// token pytań z adresu strony ekranu pytań (…/pytania?t=TOKEN&ekran=1); inna strona — pusty
export function qaToken(url: string | undefined): string {
  const m = /\/pytania(?:\.html)?\?(?:[^#]*&)?t=([^&#]+)/.exec(String(url || ''))
  return m ? decodeURIComponent(m[1]) : ''
}
type QaData = { title: string, open: boolean, bg: string, idle: string, off: boolean, now: { body: string, name: string } | null }
const cache = new Map<string, { data: QaData | null, at: number, busy: boolean }>()
async function load(token: string) {
  const c = cache.get(token)!
  c.busy = true
  try {
    const r: any = await (cloud as any)?.qaPublic?.(token)
    if (r && !r.error) {
      const now = (r.questions || []).find(q => q.status === 'now')
      c.data = { title: r.title || 'Pytania', open: !!r.open, bg: r.bg || 'minimal', idle: r.idle || 'ask', off: !!r.off, now: now ? { body: String(now.body || ''), name: String(now.name || '') } : null }
    }
  } catch { /* zostaje poprzednie */ } finally { c.at = Date.now(); c.busy = false }
}
function qaData(token: string): QaData | null {
  let c = cache.get(token)
  if (!c) { c = { data: null, at: 0, busy: false }; cache.set(token, c) }
  if (!c.busy && Date.now() - c.at > 2000) load(token)
  return c.data
}
const PAL = {
  minimal: { bg: '#0f0f0e', ink: '#f4f1ea', muted: '#b9b3a7', accent: '#f2a53c', line: 'rgba(255,255,255,0.28)' },
  jasne: { bg: '#f3f1ec', ink: '#171512', muted: '#6a655b', accent: '#b5651d', line: 'rgba(23,21,18,0.25)' },
  brak: { bg: '#000000', ink: '#ffffff', muted: '#cfcfcf', accent: '#f2a53c', line: '' },
}
let lay: { key: string, size: number, lines: string[] } | null = null
export function drawQa(token: string) {
  const d = qaData(token)
  // ekran ukryty przez moderatora — czerń
  if (d?.off) { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); return }
  const bg = d && PAL[d.bg] ? d.bg : 'minimal', P = PAL[bg]
  g.fillStyle = P.bg; g.fillRect(0, 0, W, H)
  if (P.line) { g.save(); g.strokeStyle = P.line; g.lineWidth = 3; g.strokeRect(W * 0.026, H * 0.032, W * 0.948, H * 0.936); g.restore() }
  if (!d) { text('Wczytuję pytania…', W / 2, H / 2, { size: 44, color: P.muted, align: 'center' }); return }
  if (!d.now && d.idle === 'empty') return // bez pytania, wybrane „Nic” — samo tło
  if (bg !== 'brak') text(d.title.toLocaleUpperCase('pl'), W / 2, 150, { size: 30, weight: 700, color: P.muted, align: 'center', spacing: 9 })
  if (d.now) {
    const key = d.now.body
    if (lay?.key !== key) {
      let size = d.now.body.length > 160 ? 64 : 88, lines = wrap(d.now.body, W * 0.78, size, 700, 9)
      for (let n = 0; n < 20 && lines.length * size * 1.14 > H * 0.5 && size > 34; n++) { size *= 0.92; lines = wrap(d.now.body, W * 0.78, size, 700, 9) }
      lay = { key, size, lines }
    }
    const { size, lines } = lay, lh = size * 1.14, total = lines.length * lh, top = H / 2 - total / 2 + size * 0.4
    if (bg !== 'brak') text('PYTANIE', W / 2, top - size * 0.9, { size: 26, weight: 700, color: P.accent, align: 'center', spacing: 8 })
    lines.forEach((l, i) => text(l, W / 2, top + i * lh + size * 0.5, { size, weight: 700, color: P.ink, align: 'center' }))
    if (d.now.name) text('— ' + d.now.name, W / 2, top + total + size * 0.35 + 24, { size: 34, weight: 500, color: P.muted, align: 'center' })
  } else if (bg !== 'brak') {
    text(d.open ? 'Masz pytanie?' : 'Dziękujemy za pytania', W / 2, H / 2 - 10, { size: 96, weight: 800, color: P.ink, align: 'center' })
    text(d.open ? 'Zeskanuj kod i napisz — prowadzący wybierze pytania do odpowiedzi.' : 'Zadawanie pytań jest zamknięte.', W / 2, H / 2 + 70, { size: 36, weight: 500, color: P.muted, align: 'center' })
  }
  // kod QR do zadawania pytań (prawy dolny róg) i znak (lewy dolny)
  if (d.open) {
    const s = d.now ? 170 : 220, x = W - 140 - s - 330, y = H - 110 - s
    if (bg !== 'brak') { g.save(); g.fillStyle = bg === 'jasne' ? 'rgba(23,21,18,0.06)' : 'rgba(244,241,234,0.08)'; g.beginPath(); g.roundRect(x - 20, y - 20, s + 370, s + 40, 22); g.fill(); g.restore() }
    qr(WEB + '/pytania?t=' + encodeURIComponent(token), x, y, s)
    g.save(); g.font = fontStr(700, 34); g.restore()
    text('Zadaj pytanie', x + s + 28, y + s / 2 - 10, { size: 34, weight: 700, color: P.accent })
    text('zeskanuj kod telefonem', x + s + 28, y + s / 2 + 30, { size: 25, color: P.muted })
    text('bez logowania', x + s + 28, y + s / 2 + 62, { size: 25, color: P.muted })
  }
  if (bg !== 'brak') { const lg = img('./znak.png'); if (lg) { g.save(); g.globalAlpha = 0.85; g.drawImage(lg, 130, H - 130 - 64, 64, 64 * lg.naturalHeight / lg.naturalWidth); g.restore() } }
}
