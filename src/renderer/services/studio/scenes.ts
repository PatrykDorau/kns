// Sceny: co rysujemy na płótnie dla każdej sceny, napisy pieśni i pasek z mówcą.
import { ANN_MEDIA, H, W, studio } from './state'
import { S, background, fitLine, fontStr, fullImage, g, img, luminance, tk, withTextScale, withKeyShift, type TextEdit, type UserText, paintOn, rounded, setHalo, setOutline, text, trimmed, withOutline, wrap, shadowBox } from './paint'
import { CARD, armed, bankQr, bannerNow, fill, lowerLookOf, lowerPic, prayerLook, presetBanners, setDemo, carousel, cdBackground, cdLook, drawCarousel, endLook, isDemo, paper, qr, qrLook, qrText, setArmed, zeroAt } from './cards'
import { bottomBand, glassPanel, hairline, roughFit, roughText, shade } from './rough'
import { cleanInk, pill } from './clean'
import { settings } from '@/stores'
import { drawVerseWindow, drawLife } from './life'
import { music, trackInfo } from './music'
import { caps, drawCountdown } from './countdown'
import { LIGHT_BG } from './backgrounds'
import { drawCamera } from './camera'
import { drawMedia, drawSlideOf, drawSplit, mediaOverlay, mediaSlide, mediaUrl } from './media'
import { projectorFrame } from './projector'
import { toProgram } from './look'
import type { Look } from '@/types'

let lyricShown = '', lyricPrev = '', lyricAt = 0, lyricSeen = 0
/* ---------- sceny ---------- */
// Nakładki na każdej scenie (bez wyjątków): materiał/PIP, modlitwa, werset, baner, pasek mówcy, napisy piosenki — zawsze nad sceną.
// tło „Dwa okna”: ciemne ruchome (domyślne) albo jedno z teł plansz (Krem, Piasek, Szałwia, Papier, Szkic, kolory, grafika, kamera)
function splitBackground(t) {
  const L = settings.splitLook
  if (!L?.bg || L.bg === 'dark') { background(t); return }
  cdBackground({ c1: '#1d2a44', c2: '#4a3524', image: '', dim: 0, ...L }, t, false)
}
function overlays(t) { mediaOverlay(); prayerOverlay(); verseOverlay(); endOverlay(); qrOverlay(); lowerThird(t); lyrics(t) }
export const SCENE_DRAW = {
  camera(t) { drawCamera(); overlays(t) },
  // „Zaraz zaczynamy”: układ, styl zegara, tło i treść — w Studio → Odliczanie (countdown.ts)
  countdown(t) {
    const left = drawCountdown(cdLook(), t)
    cameraPip(); overlays(t)
    // po zerze: 3 s „Zaraz zaczynamy”, potem sama Kamera (gdy zaznaczone)
    if (S !== studio.program) return
    if (left > 0) { setArmed(true) } else if (armed && studio.autoCamera) {
      if (!zeroAt) setArmed(true, t)
      if (t - zeroAt > 3000) { setArmed(false); studio.preview.scene = 'camera'; toProgram(p => { p.scene = 'camera' }) }
    }
  },
  // Koniec: tło (jak w odliczaniu), podziękowanie, najbliższe nabożeństwo i kody QR (wsparcie, YouTube, Spotify)
  // w jednym z układów: karta z kafelkami, napis obok kodów albo duży napis z kodami u dołu.
  end(t) { const L = endLook(); withOutline(L.layout === 'cards' || L.layout === 'image' ? '' : L.outline, () => withTextScale(L.textSize, () => endBoard(L, t), L.tx || null, L.texts)); overlays(t) }, // układ „karta” stoi na jasnej karcie
  // Życie kościoła: kamera w ramce z ogłoszeniami, wydarzeniami i kodem QR
  life(t) { drawLife(t, L => bannerQrs(L), (q, x, y, size, label) => qrTile(q, x, y, size, label), logo); overlays(t) },
  // Rzutnik — z kamerą w okienku, gdy włączona (wybrany róg, małe albo duże)
  projector(t) {
    projectorFrame(t)
    cameraPip()
    overlays(t)
  },
  // Dwa okna tej samej wielkości obok siebie (np. kamera i rzutnik) na spokojnym tle
  split(t) { splitBackground(t); drawSplit(); overlays(t) },
  media(t) {
    if (S.media === ANN_MEDIA) {
      const c = carousel(t)
      if (c) drawCarousel(c, 0, 0, W, H)
      else { paper(); text('Brak ogłoszeń — włącz je w zakładce „Ogłoszenia”', W / 2, H / 2, { size: 40, color: '#6b6258', align: 'center' }) }
      cameraPip(); overlays(t); return
    }
    const it = mediaSlide(S.media)
    if (!it) { background(t); text('Wybierz materiał w Bibliotece (pod podglądem)', W / 2, H / 2, { size: 40, color: '#8f98a8', align: 'center' }); overlays(t); return }
    drawSlideOf(S.media, x => drawMedia(x, true)); cameraPip(); overlays(t)
  },
}
// Preset na osobnym płótnie (miniatura, podgląd w Przygotowaniu): plansza z jego wyglądem, nakładka na neutralnym tle.
export function drawPreset(ctx, kind, data, t, edit = false) {
  const look = { ...studio.preview, loop: edit, pip: { ...studio.preview.pip, on: false }, ovl: 'off', lyricsOn: false, lowerOff: 0, styles: { cd: data, end: data, life: data },
    scene: kind === 'cd' ? 'countdown' : kind === 'end' ? 'end' : kind === 'life' ? 'life' : 'camera', prayer: kind === 'prayer', prayerLook: kind === 'prayer' ? data : null, qr: kind === 'qr', qrLook: kind === 'qr' ? data : null,
    lowerAt: 0, lowerThird: kind === 'lower', lowerLook: kind === 'lower' ? data : null,
    verse: kind === 'verse' ? { text: '¹⁶ Albowiem tak Bóg umiłował świat, że Syna swego jednorodzonego dał, aby każdy, kto w niego wierzy, nie zginął, ale miał życie wieczne.', ref: 'J 3,16', tr: 'Przekład', look: data, sample: true } : null,
    endOvl: kind === 'banner', banner: kind === 'banner' ? { list: presetBanners(data, edit).slice(0, 1), sec: 10, at: 0 } : null }
  const prev = paintOn(ctx, look as Look)
  setDemo(true)
  try {
    if (kind === 'cd') SCENE_DRAW.countdown(t); else if (kind === 'end') SCENE_DRAW.end(t)
    else if (kind === 'life') drawLife(t, L => bannerQrs(L), (q, x, y, size, label) => qrTile(q, x, y, size, label), logo, true)
    else { cdBackground({ bg: 'colors', c1: '#1d2a44', c2: '#4a3524', draw: false, dim: 0 }, t); endOverlay(); prayerOverlay(); verseOverlay(); qrOverlay(); lowerThird(t) }
  } finally { setDemo(false); paintOn(prev.ctx, prev.look) }
}
// Kamera w okienku (nakładka na każdej scenie poza Kamerą): wybrany róg, małe albo duże.
function cameraPip() {
  if (!S.pip.on || S.scene === 'camera') return
  const w = S.pip.size === 'large' ? 800 : 512, h = w * 9 / 16, m = 48
  const x = S.pip.corner.includes('l') ? m : W - w - m, y = S.pip.corner.includes('t') ? m : H - h - m
  shadowBox(x, y, w, h, 22, '#000', 40, 0, 'rgba(0,0,0,0.7)')
  g.save(); rounded(x, y, w, h, 22); g.clip(); drawCamera(x, y, w, h); g.restore()
  g.save(); g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 2; rounded(x, y, w, h, 22); g.stroke(); g.restore()
}
/* ---------- Koniec: kafelki i układy ---------- */
function endBoard(L, t) {
  const light = LIGHT_BG.includes(L.bg)
  // sama grafika z Biblioteki (rozmyte tło z tej samej grafiki + grafika w całości)
  if (L.layout === 'image') {
    const it = L.pic && mediaSlide(L.pic), im = it?.type === 'image' && img(mediaUrl(it.path))
    if (im) fullImage(im)
    else { paper(); text(it ? 'Wczytuję grafikę…' : 'Wybierz grafikę w ustawieniach sceny Koniec', W / 2, H / 2, { size: 40, color: '#6b6258', align: 'center' }) }
    cameraPip(); return
  }
  cdBackground(L, t, L.layout !== 'cards')
  if (L.layout === 'invite') { endInvite(L); cameraPip(); return }
  if (L.layout === 'panel') { endPanel(L); cameraPip(); return }
  if (L.layout === 'rock') { endRock(L); cameraPip(); return }
  if (L.layout === 'edit') { endClean(L); cameraPip(); return }
  const prev = setHalo(light && L.layout !== 'cards' ? 'rgba(244,237,227,0.92)' : '')
  try { if (L.layout === 'side') endSide(L, light); else if (L.layout === 'center') endCenter(L, light); else endCards(L) } finally { setHalo(prev) }
  cameraPip()
}
function endTiles() {
  const e = studio.end, bank = bankQr(e), phone = String(e.phone || '').replace(/[^\d+]/g, '').replace(/^(\+?48)?(\d{3})(\d{3})(\d{3})$/, '$2 $3 $4')
  const tiles = []
  if (bank || phone) tiles.push({ head: 'Wesprzyj kościół', qr: bank, phone, lines: [bank && 'Zeskanuj w aplikacji banku', phone && (bank ? 'albo BLIK na numer ' : 'BLIK na numer ') + phone].filter(Boolean) })
  if (e.youtube) tiles.push({ head: 'YouTube', qr: e.youtube, lines: ['Kazania i transmisje'] })
  if (e.spotify) tiles.push({ head: 'Spotify', qr: e.spotify, lines: ['Kazania jako podcast'] })
  return tiles
}
// Koniec „Czysty”: logo, elegancki napis, kody QR bez ramek.
function endClean(L) {
  const onLight = LIGHT_BG.includes(L.bg), { ink: autoInk, accent: autoAccent = '#f6a836' } = cleanInk(L.bg) as { ink: string, accent?: string }, ink = L.ink || autoInk, accent = L.accent || autoAccent, lx = 96, tiles = endTiles(), side = L.bg === 'krem' ? '#fbf3e6' : ink, lw = tiles.length ? 1000 : 1500
  if (!onLight && L.bg !== 'czern') shade(0.6, 0.8)
  logo(lx, 64, 92)
  if (L.brand) pill(L.brand, lx + 130, 74, ink)
  const lines = wrap(String(L.title || ''), tiles.length ? 960 : lw, 130, 400, 4, 'display')
  lines.forEach((l, i) => text(l, lx, 370 + i * 140 * tk(), { size: 130, weight: 400, font: 'display', color: ink }))
  const sub = fill(L.sub)
  if (sub) { const f = fitLine(sub, lw, 42, 26, 700, 'sans'); text(f.str, lx + 4, 980, { size: f.size, weight: 700, font: 'sans', color: onLight ? accent : ink }) }
  const q = 250, gap = 40, total = tiles.length * q + (tiles.length - 1) * gap, x = W - 110 - q
  let y = (H - total) / 2
  for (const tl of tiles) {
    if (tl.qr) { rounded(x, y, q, q, 10); g.fillStyle = '#fff'; g.fill(); qr(tl.qr, x + 14, y + 14, q - 28) }
    const note = L.bg === 'krem' ? side : accent
    if (tl.qr) {
      text(tl.head, x - 28, y + q / 2 - 24, { size: 40, weight: 400, font: 'display', color: side, align: 'right' })
      tl.lines.forEach((l, n) => { const f = fitLine(l, 400, 24, 18, 700, 'sans'); text(f.str, x - 28, y + q / 2 + 18 + n * 34 * tk(), { size: f.size, weight: 700, font: 'sans', color: note, align: 'right' }) })
    } else {
      // bez kodu QR: sam numer BLIK, duży, w miejscu kodu
      text(tl.head, x + q, y + q / 2 - 56, { size: 44, weight: 400, font: 'display', color: side, align: 'right' })
      text('BLIK', x + q, y + q / 2 - 4, { size: 30, weight: 700, font: 'sans', color: note, align: 'right' })
      text(tl.phone, x + q, y + q / 2 + 66, { size: 64, weight: 400, font: 'display', color: side, align: 'right' })
    }
    y += q + gap
  }
}
// Koniec „Skała”: wielki napis z lewej, kody QR w poszarpanym panelu z prawej.
function endRock(L) {
  const onLight = LIGHT_BG.includes(L.bg), ink = L.ink || (onLight ? cleanInk(L.bg).ink : '#f4ecdf')
  if (!onLight) shade()
  const lx = 104, lw = 900
  if (L.brand) {
    logo(lx + 6, 62, 78, true)
    roughText(L.brand.toUpperCase(), lx + 118, 124, { size: 50, spacing: 5, color: ink })
    hairline(lx, 176, lw, ink)
  }
  const head = String(L.title || '').toUpperCase(), lines = wrap(head, lw, 176, 400, 4, 'poster')
  lines.forEach((l, i) => roughText(l, lx, 360 + i * 182, { size: Math.min(176, roughFit(l, lw, 176)), color: ink }))
  const sub = fill(L.sub)
  if (sub) wrap(sub, lw, 44, 600, 2).forEach((l, i) => text(l, lx + 4, 360 + (lines.length - 1) * 182 * tk() + 86 + i * 56 * tk(), { size: 44, weight: 600, color: L.ink || (onLight ? ink : '#fbe3bd'), shadow: onLight ? 0 : 14 }))
  const tiles = endTiles()
  if (!tiles.length) return
  const tw = 700, th = 268, gap = 26, x = W - tw - 90, total = tiles.length * th + (tiles.length - 1) * gap
  let y = (H - total) / 2
  glassPanel(x - 36, y - 36, tw + 72, total + 72)
  const prevOutline = setOutline('')
  for (const tl of tiles) {
    if (tl.qr) { rounded(x, y, th, th, 10); g.fillStyle = '#fff'; g.fill(); qr(tl.qr, x + 14, y + 14, th - 28) }
    const tx = tl.qr ? x + th + 34 : x + 10, mid = y + th / 2
    roughText(tl.head.toUpperCase(), tx, mid - 18, { size: roughFit(tl.head.toUpperCase(), x + tw - tx, 64, 36), color: L.accent || '#f6a836' })
    if (tl.qr) tl.lines.forEach((l, k) => { const f = fitLine(l, x + tw - tx, 30, 20, 500); text(f.str, tx, mid + 32 + k * 40 * tk(), { size: f.size, weight: k ? 700 : 500, color: '#f4ecdf' }) })
    else { text('BLIK na numer', tx, mid + 26, { size: 32, weight: 600, color: '#f4ecdf' }); roughText(tl.phone, tx, mid + 100, { size: 70, color: L.accent || '#f6a836' }) }
    y += th + gap
  }
  setOutline(prevOutline)
}
function logo(x, y, size, ring = false) {
  if (ring) { const rr = size / 2 + 14; shadowBox(x + size / 2 - rr, y + size / 2 - rr, rr * 2, rr * 2, rr, '#fff', 30, 0, 'rgba(0,0,0,0.35)') }
  const lg = img('./znak-obrys.png'); if (lg) g.drawImage(lg, x, y, size, size)
}
function tileCard(x, y, tw, th) {
  shadowBox(x, y, tw, th, 22, '#f3eee6', 30, 8, 'rgba(20,15,10,0.25)')
  g.fillStyle = '#f6a836'; rounded(x, y, tw, 8, 4); g.fill()
}
// karta na środku (jak grafiki ogłoszeń), kafelki obok siebie
function endCards(L) {
  g.fillStyle = L.bg === 'paper' ? 'rgba(38, 30, 22, 0.55)' : 'rgba(0, 0, 0, 0.3)'; g.fillRect(0, 0, W, H) // przyciemnione tło
  shadowBox(CARD.x, CARD.y, CARD.w, CARD.h, 22, '#e6ddcf', 40, 12, 'rgba(0,0,0,0.35)')
  logo(W / 2 - 85, 110, 170)
  const t = fitLine(L.title || '', CARD.w - 120, 80, 50, 800)
  text(t.str, W / 2, 375, { size: t.size, weight: 800, color: L.ink || '#d9862a', align: 'center' })
  const nx = fill(L.sub)
  if (nx) { const n = fitLine(nx, CARD.w - 120, 38, 26, 600); text(n.str, W / 2, 445, { size: n.size, weight: 600, color: L.ink || '#2b2b2b', align: 'center' }) }
  const tiles = endTiles()
  if (!tiles.length) return
  const tw = 470, th = 440, gap = 60, x0 = (W - tiles.length * tw - (tiles.length - 1) * gap) / 2, y = 500
  tiles.forEach((tl, i) => {
    const x = x0 + i * (tw + gap)
    tileCard(x, y, tw, th)
    text(tl.head, x + tw / 2, y + 66, { size: 40, weight: 800, color: '#2b2b2b', align: 'center' })
    if (tl.qr) { qr(tl.qr, x + (tw - 250) / 2, y + 92, 250); tl.lines.forEach((l, k) => text(l, x + tw / 2, y + 385 + k * 38 * tk(), { size: k ? 30 : 27, weight: k ? 800 : 500, color: k ? '#2b2b2b' : '#6b6258', align: 'center' })) }
    else { text('Przelew BLIK na numer', x + tw / 2, y + 180, { size: 34, weight: 600, color: '#6b6258', align: 'center' }); text(tl.phone, x + tw / 2, y + 265, { size: 64, weight: 800, color: '#e8952f', align: 'center' }); text('Dziękujemy za każde wsparcie!', x + tw / 2, y + 360, { size: 28, weight: 500, color: '#6b6258', align: 'center' }) }
  })
}
// po lewej logo, podziękowanie i najbliższe nabożeństwo; po prawej kody QR jeden pod drugim
function endSide(L, light) {
  const soft = L.ink || (light ? '#5d5146' : '#efe6da'), sh = light ? 0 : 20
  logo(150, 150, 200, !light)
  const lines = wrap(L.title || '', 860, 92, 800, 3)
  lines.forEach((l, i) => text(l, 140, 500 + i * 108 * tk(), { size: 92, weight: 800, color: L.ink || (light ? '#d9862a' : '#f6a836'), shadow: sh }))
  let y = 500 + (lines.length - 1) * 108 + 90
  for (const l of [fill(L.sub)].filter(Boolean)) { wrap(l, 860, 40, 600, 2).forEach(x => { text(x, 140, y, { size: 40, weight: 600, color: soft, shadow: sh }); y += 54 }); y += 14 }
  const tiles = endTiles()
  if (!tiles.length) return
  const tw = 720, gap = 30, th = Math.min(290, (H - 160 - (tiles.length - 1) * gap) / tiles.length), x = W - tw - 110
  let ty = (H - (tiles.length * th + (tiles.length - 1) * gap)) / 2
  const prevOutline = setOutline('')
  for (const tl of tiles) {
    tileCard(x, ty, tw, th)
    const q = th - 56
    if (tl.qr) qr(tl.qr, x + 28, ty + 32, q)
    const tx = tl.qr ? x + q + 64 : x + 40, mid = ty + th / 2
    text(tl.head, tx, mid - 30, { size: 44, weight: 800, color: '#2b2b2b' })
    if (tl.qr) tl.lines.forEach((l, k) => { const f = fitLine(l, x + tw - tx - 30, k ? 32 : 30, 22, k ? 800 : 500); text(f.str, tx, mid + 26 + k * 46 * tk(), { size: f.size, weight: k ? 800 : 500, color: k ? '#e8952f' : '#6b6258' }) })
    else { text('BLIK na numer', tx, mid + 22, { size: 32, weight: 600, color: '#6b6258' }); text(tl.phone, tx, mid + 96, { size: 64, weight: 800, color: '#e8952f' }) }
    ty += th + gap
  }
  setOutline(prevOutline)
}
// Baner (nakładka na Kamerze i Rzutniku): obraz zostaje, u dołu napis i kod QR — w ramce, w pasku
// albo w karcie w rogu; kolor, napisy, dopisek i kod QR ustawia się w „Nakładkach”.
// Czas modlitwy: obraz zostaje, u dołu spokojny napis (rozstrzelone „CZAS MODLITWY”, napis kursywą, podpis).
function prayerOverlay() {
  if (!S.prayer) return
  const P = prayerLook()
  withOutline(P.outline, () => withTextScale(P.textSize, () => (P.style === 'glow' ? prayerGlow(P) : prayerBand(P)), P.tx || null, P.texts))
}
// Werset na dolnym pasie: im dłuższy tekst, tym mniejsze litery, do pięciu linii; niżej odnośnik i przekład.
const verseOverlay = () => withTextScale(S.verse?.look?.textSize, verseOn, S.verse?.look?.tx || null, S.verse?.look?.texts)
function verseOn() {
  const v = S.verse
  if (!v) return
  const place = v.look?.place || 'bottom'
  if (place === 'window') { drawVerseWindow(v, v.look, performance.now()); return }
  if (place === 'quote') { verseQuote(v); return }
  if (place !== 'bottom') { verseSide(v, place); return }
  const tw = W - 360
  let size = 56, lines = wrap(v.text, tw, size, 400, 9, 'serif')
  while (lines.length > (size > 40 ? 3 : 5) && size > 32) { size -= 4; lines = wrap(v.text, tw, size, 400, 9, 'serif') }
  lines = lines.slice(0, 5)
  const lh = Math.round(size * 1.3 * tk()), h = lines.length * lh + 124 * tk(), y = H - h
  bottomBand(y)
  lines.forEach((l, i) => text(l, W / 2, y + 44 + (i + 1) * lh - lh * 0.25, { size, weight: 400, font: 'serif', align: 'center', shadow: 24 }))
  const r = fitLine(v.ref + (v.tr ? '  ·  ' + v.tr : ''), tw, 30, 22, 700, 'cond')
  text(r.str, W / 2, H - 38, { size: r.size, weight: 700, font: 'cond', color: '#f6c27a', align: 'center', spacing: 2, shadow: 12 })
}
// Werset na boku: ciemny pas na całą wysokość, na kilka wersetów; litery dopasowane tak, żeby wszystko się zmieściło.
function verseSide(v, place) {
  const w = 680, x = place === 'left' ? 0 : W - w, tw = w - 130, top = 190, room = H - top - 70
  let size = 46, lines = wrap(v.text, tw, size, 400, 80, 'serif')
  while (lines.length * size * 1.34 * tk() > room && size > 24) { size -= 2; lines = wrap(v.text, tw, size, 400, 80, 'serif') }
  const lh = Math.round(size * 1.34), from = top + Math.max(0, (room - lines.length * lh) / 2)
  g.fillStyle = 'rgba(16,12,9,0.88)'; g.fillRect(x, 0, w, H)
  const r = fitLine(v.ref, tw, 56, 34, 700, 'cond')
  text(r.str, x + 65, 106, { size: r.size, weight: 700, font: 'cond', color: '#f6c27a', spacing: 2 })
  if (v.tr) { const t = fitLine(v.tr, tw, 26, 20, 500); text(t.str, x + 65, 146, { size: t.size, weight: 500, color: '#d8d0c4' }) }
  lines.forEach((l, i) => text(l, x + 65, from + (i * tk() + 1) * lh - lh * 0.25, { size, weight: 400, font: 'serif' }))
}
function prayerBand(P) {
  const txt = P.text || '', sub = P.sub || '', label = P.head || '', link = qrText(P.link), h = 300, y = H - h
  if (!txt && !sub && !label && !link) return
  const tw = link ? W - 640 : W - 300 // z kodem QR po prawej napisy węższe
  const clean = P.style === 'edit', ink = P.ink || (clean ? '#1a2a9a' : '#fff')
  if (clean) { g.fillStyle = '#fbf3e6'; g.fillRect(0, y, W, h); g.fillStyle = ink; g.fillRect(0, y, W, 4) }
  else bottomBand(y)
  const ly = y + (sub ? 92 : 112)
  g.save(); g.font = fontStr(700, 32, 'cond'); g.letterSpacing = '14px'; const lw = g.measureText(label).width; g.restore()
  text(label, W / 2 + 7, ly, { size: 32, weight: 700, font: 'cond', color: clean || P.ink ? ink : '#f6c27a', align: 'center', spacing: 14 })
  if (label) { g.fillStyle = clean || P.ink ? ink : 'rgba(246,194,122,0.7)'; g.fillRect(W / 2 - lw / 2 - 150, ly - 11, 110, 2); g.fillRect(W / 2 + lw / 2 + 40, ly - 11, 110, 2) }
  const f = fitLine(txt, tw, 78, 44, 400, 'serif', true)
  text(f.str, W / 2, ly + 96, { size: f.size, weight: 400, font: clean ? 'display' : 'serif', italic: true, align: 'center', shadow: clean ? 0 : 24, color: ink })
  if (sub) { const s = fitLine(sub, tw - 100, 34, 24, 500); text(s.str, W / 2, ly + 160, { size: s.size, weight: 500, color: clean || P.ink ? ink : '#e9e1d6', align: 'center', shadow: clean ? 0 : 16 }) }
  // kod QR do strony z prośbami modlitewnymi (gdy podany link)
  if (link) { const q = 190, qx = W - q - 90, qy = H - q - 74; qrTile({ qr: link, head: '' }, qx, qy, q, P.label) }
}
function bannerQrs(B) {
  const tiles = endTiles(), pick = h => tiles.filter(x => x.head === h)
  if (B.qr === 'youtube') return pick('YouTube')
  if (B.qr === 'spotify') return pick('Spotify')
  if (B.qr === 'link') return B.link ? [{ head: 'Link', qr: qrText(B.link), lines: [String(B.link).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')] }] : []
  return B.qr === 'all' ? [...pick('YouTube'), ...pick('Spotify')] : []
}
// Kod QR z własnym linkiem: biała karta w rogu, ciemna plakietka z napisem obok albo duży kod na środku.
const QR_SIZE = { s: 200, m: 280, l: 380 }
function qrOverlay() {
  if (!S.qr) return
  const L = qrLook()
  withOutline(L.style === 'card' ? '' : L.outline, () => withTextScale(L.textSize, () => qrOn(L), L.tx || null, L.texts))
}
function qrOn(L) {
  const link = qrText(L.link), title = String(L.title || '').trim(), sub = String(L.sub || '').trim()
  if (!link && S === studio.program) return // na wizji bez linku nic
  const draw = (x, y, s) => {
    if (link || isDemo()) { qr(link || 'https://kns-nabo.netlify.app', x, y, s); return }
    g.fillStyle = '#f1ece4'; g.fillRect(x, y, s, s); text('Wpisz link', x + s / 2, y + s / 2 + 10, { size: Math.round(s * 0.12), weight: 700, font: 'sans', color: '#8a7f70', align: 'center' })
  }
  if (L.style === 'full') {
    g.fillStyle = 'rgba(10,8,6,0.66)'; g.fillRect(0, 0, W, H)
    const s = 480, x = (W - s) / 2, h = s + (title ? 120 * tk() : 0) + (sub ? 60 * tk() : 0), y = (H - h) / 2, ink = L.ink || '#fff'
    shadowBox(x - 28, y - 28, s + 56, s + 56, 28, '#fff', 40, 0, 'rgba(0,0,0,0.5)'); draw(x, y, s)
    if (title) { const f = fitLine(title, W - 300, 76, 40, 800, 'sans'); text(f.str, W / 2, y + s + 120 * tk(), { size: f.size, weight: 800, font: 'sans', color: ink, align: 'center', shadow: 16 }) }
    if (sub) { const f = fitLine(sub, W - 300, 36, 24, 500, 'sans'); text(f.str, W / 2, y + s + (title ? 180 : 80) * tk(), { size: f.size, weight: 500, font: 'sans', color: ink, align: 'center', shadow: 12 }) }
    return
  }
  const s = QR_SIZE[L.size] || QR_SIZE.m, place = String(L.place || 'br'), m = 48
  if (L.style === 'plate') {
    const f = title ? fitLine(title, 760, Math.round(s * 0.2), 28, 800, 'sans') : null, e = sub ? fitLine(sub, 760, Math.round(s * 0.115), 22, 500, 'sans') : null
    const wide = (x, w) => { if (!x) return 0; g.save(); g.font = fontStr(w, x.size, 'sans'); const n = g.measureText(x.str).width * tk(); g.restore(); return n }
    const tw = Math.max(wide(f, 800), wide(e, 500)), pad = 22, w = pad * 2 + s + (tw ? tw + 64 : 0), h = s + pad * 2
    const x = place.includes('l') ? m : W - w - m, y = place.includes('t') ? m : H - h - m, tx = x + pad + s + 34, mid = y + h / 2, ink = L.ink || '#fbf3e6'
    shadowBox(x, y, w, h, 24, 'rgba(16,10,6,0.88)', 30, 0, 'rgba(0,0,0,0.5)')
    g.save(); rounded(x + pad, y + pad, s, s, 12); g.clip(); draw(x + pad, y + pad, s); g.restore()
    if (f) text(f.str, tx, mid + (e ? -f.size * 0.08 : f.size * 0.34), { size: f.size, weight: 800, font: 'sans', color: ink })
    if (e) text(e.str, tx, mid + (f ? e.size * 1.45 : e.size * 0.34), { size: e.size, weight: 500, font: 'sans', color: L.ink || '#f6c27a' })
    return
  }
  // karta: kod, pod nim napis (do dwóch linii) i podpis
  const pad = 18, size = Math.max(24, Math.round(s * 0.105)), lines = title ? wrap(title, s, size, 800, 2, 'sans') : [], e = sub ? fitLine(sub, s, Math.round(size * 0.78), 16, 500, 'sans') : null
  const lh = size * 1.2 * tk(), w = s + pad * 2, h = s + pad * 2 + (lines.length ? lines.length * lh + 10 : 0) + (e ? e.size * 1.5 * tk() : 0)
  const x = place.includes('l') ? m : W - w - m, y = place.includes('t') ? m : H - h - m, ink = onCard(L.ink, '#1f1a15')
  shadowBox(x, y, w, h, 22, '#fff', 34, 0, 'rgba(0,0,0,0.45)'); draw(x + pad, y + pad, s)
  lines.forEach((l, i) => text(l, x + w / 2, y + pad + s + (i + 1) * lh, { size, weight: 800, font: 'sans', color: ink, align: 'center' }))
  if (e) text(e.str, x + w / 2, y + pad + s + lines.length * lh + (e.size * 1.45) * tk(), { size: e.size, weight: 500, font: 'sans', color: ink, align: 'center' })
}
const autoNote = q => !q ? '' : q.head === 'Wesprzyj kościół' ? (q.qr ? 'Zeskanuj kod w aplikacji banku' + (q.phone ? ' · BLIK ' + q.phone : '') : '') : q.lines[0] || ''
function qrTile(q, x, y, size, label = '') {
  if (q.qr) { shadowBox(x, y, size, size, 12, '#fff', 18, 0, 'rgba(0,0,0,0.45)'); qr(q.qr, x + 7, y + 7, size - 14) }
  else { rounded(x, y, size, size, 12); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fill(); text('BLIK', x + size / 2, y + size * 0.42, { size: size * 0.18, weight: 700, font: 'cond', color: '#f3e3c8', align: 'center' }); const p = fitLine(q.phone, size - 16, size * 0.22, 18, 700, 'cond'); text(p.str, x + size / 2, y + size * 0.72, { size: p.size, weight: 700, font: 'cond', color: '#fff', align: 'center' }) }
  if (label) { const f = fitLine(label, size + 20, 26, 18, 700, 'cond'); text(f.str.toUpperCase(), x + size / 2, y + size + 34, { size: f.size, weight: 700, font: 'cond', color: '#fff', align: 'center', spacing: 2, shadow: 10 }) }
}
// baner albo kolejka banerów — kolejny wchodzi płynnie (0,6 s przenikania)
function endOverlay() {
  if (!S.endOvl) return
  const { list, sec, at = 0 } = bannerNow()
  if (list.length < 2) { drawBanner(list[0]); return }
  const t = performance.now() - at, slot = sec * 1000, i = Math.floor(t / slot) % list.length, k = t < slot ? 1 : Math.min(1, (t % slot) / 600)
  if (k < 1) drawBanner(list[(i - 1 + list.length) % list.length]) // poprzedni stoi pod spodem, nowy wchodzi na niego — pas nie prześwituje
  g.save(); g.globalAlpha = k; drawBanner(list[i]); g.restore()
}
const drawBanner = B => { if (B) withOutline(B.outline, () => withTextScale(B.textSize, () => bannerOn(B), B.tx || null, B.texts)) }
// Baner z gotowej grafiki (też PNG z przezroczystością): widać ją w całości, przy wybranym miejscu kadru.
const PIC_BOX = { bottom: { w: W - 80, h: 420 }, corner: { w: 680, h: 460 }, full: { w: W, h: H } }
function bannerPic(B) {
  const it = B.pic && mediaSlide(B.pic), im = it?.type === 'image' && img(mediaUrl(it.path))
  if (!im) { if (S !== studio.program) text('Wybierz grafikę banera', W / 2, H - 120, { size: 48, weight: 700, align: 'center', shadow: 16 }); return } // na wizji nic
  const full = B.place === 'full', box = PIC_BOX[B.place] || PIC_BOX.bottom, m = full ? 0 : 40, k = Math.min(box.w / im.naturalWidth, box.h / im.naturalHeight), w = im.naturalWidth * k, h = im.naturalHeight * k
  g.save()
  if (!full) { g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 30; g.shadowOffsetY = 8 }
  g.drawImage(im, B.place === 'corner' ? W - w - m : (W - w) / 2, full ? (H - h) / 2 : H - h - m, w, h)
  g.restore()
}
function bannerOn(B) {
  if (B.style === 'image') { bannerPic(B); return }
  const qs = bannerQrs(B), color = B.color || '#f6a836'
  const title = String(B.title || ''), sub = fill(B.sub), note = fill(String(B.note || '').split('{opis kodu}').join(qs.length === 1 && B.style !== 'card' ? autoNote(qs[0]) : ''))
  if (!title && !sub && !note && !qs.length) return
  if (B.style === 'ribbon') { bannerRibbon(B, qs, title, sub, note); return }
  if (B.style === 'edit') {
    // czysty pas u dołu: kremowy, elegancki napis, kody QR po prawej
    const bh = 250, y = H - bh, tw = 180, gap = 22, ink = B.ink || '#1a2a9a', qrW = qs.length * tw + Math.max(0, qs.length - 1) * gap, tx0 = W - 70 - qrW
    g.fillStyle = '#fbf3e6'; g.fillRect(0, y, W, bh); g.fillStyle = color; g.fillRect(0, y, W, 6)
    logo(70, y + 72, 110)
    const maxT = tx0 - 300, t = fitLine(title, maxT, 92, 48, 400, 'display')
    text(t.str, 220, y + (sub || note ? 118 : 144), { size: t.size, weight: 400, font: 'display', color: ink })
    let ly = y + 176
    for (const l of [sub, note].filter(Boolean)) { const f = fitLine(l, maxT, 30, 20, 700, 'sans'); text(f.str, 222, ly, { size: f.size, weight: 700, font: 'sans', color: ink }); ly += 40 }
    qs.forEach((q, i) => { if (q.qr) qr(q.qr, tx0 + i * (tw + gap), y + 34, tw); else { const cx = tx0 + i * (tw + gap) + tw / 2; text('BLIK', cx, y + 104, { size: 30, weight: 700, font: 'sans', color: color, align: 'center' }); text(q.phone, cx, y + 150, { size: 38, weight: 700, font: 'sans', color: ink, align: 'center' }) } })
    return
  }
  if (B.style === 'rock') {
    // poszarpany pas u dołu: logo, wielki napis, kody QR po prawej
    const bh = 280, y = H - bh, tw = 190, gap = 24, qrW = qs.length * tw + Math.max(0, qs.length - 1) * gap, tx0 = W - 70 - qrW
    bottomBand(y, 'rgba(16,10,6,0.92)', color)
    logo(70, y + 60, 130, true)
    // długi tytuł schodzi na dwie linie, żeby nie wejść pod kody QR
    const maxT = tx0 - 320, big = title.toUpperCase(), fits = roughFit(big, maxT, 104, 56), two = big && fits <= 56, heads = two ? wrap(big, maxT, 62, 400, 2, 'poster') : [big]
    heads.forEach((l, i) => roughText(l, 260, y + (two ? 92 + i * 66 * tk() : sub || note ? 124 : 164), { size: two ? Math.min(62, roughFit(l, maxT, 62, 30)) : fits, color: B.ink || color }))
    let ly = y + (two ? 92 + 120 * tk() : 186)
    for (const l of [sub, note].filter(Boolean)) { const f = fitLine(l, maxT, 36, 24, 600); text(f.str, 262, ly, { size: f.size, weight: 600, color: B.ink || '#f4ecdf', shadow: 10 }); ly += 46 }
    qs.forEach((q, i) => qrTile(q, tx0 + i * (tw + gap), y + 26, tw - 10, q.head === 'Wesprzyj kościół' ? 'Wsparcie' : q.head))
    return
  }
  if (B.style === 'card') {
    // karta w prawym dolnym rogu
    const w = 820, h = 300, x = W - w - 60, y = H - h - 60, q = qs[0], qw = q ? 230 : 0, tw = w - qw - (q ? 110 : 80)
    shadowBox(x, y, w, h, 24, '#f7f2ea', 40, 12, 'rgba(0,0,0,0.45)')
    g.save(); rounded(x, y, w, h, 24); g.clip(); g.fillStyle = color; g.fillRect(x, y, 14, h); g.restore()
    const tl = wrap(title.toUpperCase(), tw, 64, 700, 2, 'cond')
    tl.forEach((l, i) => text(l, x + 50, y + 92 + i * 64 * tk(), { size: 64, weight: 700, font: 'cond', color: B.ink || '#221c16' }))
    let ly = y + 92 + (tl.length - 1) * 64 + 54
    if (sub) { const f = fitLine(sub, tw, 32, 22, 600); text(f.str, x + 50, ly, { size: f.size, weight: 600, color: B.ink || '#6b5d50' }); ly += 44 }
    if (note) wrap(note, tw, 26, 500, 2).forEach(l => { text(l, x + 50, ly, { size: 26, weight: 500, color: '#8a7b6c' }); ly += 34 })
    if (q) { if (q.qr) qr(q.qr, x + w - qw - 35, y + (h - qw) / 2, qw); else { text('BLIK', x + w - 150, y + 130, { size: 40, weight: 700, font: 'cond', color: '#6b5d50', align: 'center' }); text(q.phone, x + w - 150, y + 190, { size: 46, weight: 700, font: 'cond', color, align: 'center' }) } }
    return
  }
  if (B.style === 'band') {
    // ciemny pasek przechodzący w przezroczystość, logo, napis, kody QR po prawej
    const bh = 330, y = H - bh
    const gr = g.createLinearGradient(0, y - 160, 0, H); gr.addColorStop(0, 'rgba(10,10,12,0)'); gr.addColorStop(0.35, 'rgba(10,10,12,0.72)'); gr.addColorStop(1, 'rgba(10,10,12,0.9)')
    g.fillStyle = gr; g.fillRect(0, y - 160, W, bh + 160)
    g.fillStyle = color; g.fillRect(0, H - 8, W, 8)
    const tw = 190, gap = 26, qrW = qs.length * tw + Math.max(0, qs.length - 1) * gap, tx0 = W - 80 - qrW
    logo(80, y + 60, 150, true)
    const maxT = tx0 - 330 - 60
    const t = fitLine(title, maxT, 72, 44, 800)
    text(t.str, 300, y + 128, { size: t.size, weight: 800, color: B.ink || '#fff', shadow: 20 })
    let ly = y + 190
    for (const l of [sub, note].filter(Boolean)) { const f = fitLine(l, maxT, 36, 24, 600); text(f.str, 300, ly, { size: f.size, weight: 600, color: B.ink || '#f3e3c8', shadow: 14 }); ly += 48 }
    qs.forEach((q, i) => qrTile(q, tx0 + i * (tw + gap), y + 40, tw, q.head === 'Wesprzyj kościół' ? 'Wsparcie' : q.head))
    return
  }
  // ramka: zaokrąglony baner w kolorze, duży napis wąską czcionką, z prawej dopisek i kod QR
  const m = 40, h = 240, x = m, y = H - h - m, w = W - 2 * m
  shadowBox(x, y, w, h, 30, 'rgba(16,14,12,0.84)', 30, 0, 'rgba(0,0,0,0.5)')
  g.save(); g.lineWidth = 8; g.strokeStyle = color; rounded(x + 4, y + 4, w - 8, h - 8, 27); g.stroke(); g.restore()
  const many = qs.length > 1, qsz = many ? 160 : 186, qgap = 34
  const qrW = qs.length ? qs.length * qsz + (qs.length - 1) * qgap : 0
  let rx = x + w - 44 - qrW
  if (many) qs.forEach((q, i) => qrTile(q, rx + i * (qsz + qgap), y + 22, qsz, q.head === 'Wesprzyj kościół' ? 'Wsparcie' : q.head))
  else if (qs[0]) qrTile(qs[0], rx, y + (h - qsz) / 2, qsz)
  let noteW = 0
  if (note && !many) {
    noteW = 420
    const nl = wrap(note.toUpperCase(), noteW, 30, 700, 4, 'cond')
    nl.forEach((l, i) => text(l, rx - 34, y + h / 2 - (nl.length - 1) * 17 * tk() + i * 34 * tk() + 10, { size: 30, weight: 700, font: 'cond', color: color, align: 'right' }))
  }
  const maxT = rx - (noteW ? noteW + 70 : 50) - (x + 60)
  const t = fitLine(title.toUpperCase(), maxT, 112, 56, 700, 'cond')
  text(t.str, x + 60, y + (sub ? 128 : 150), { size: t.size, weight: 700, font: 'cond', color: B.ink || color })
  if (sub) { const f = fitLine(sub.toUpperCase(), maxT, 54, 32, 700, 'cond'); text(f.str, x + 62, y + 196, { size: f.size, weight: 700, font: 'cond', color: B.ink || '#fff' }) }
}
// duży napis na środku, pod nim nabożeństwo; kody QR małe, w pasku u dołu
function endCenter(L, light) {
  const sh = light ? 0 : 24, tiles = endTiles(), top = tiles.length ? 90 : 200
  logo(W / 2 - 90, top, 180, !light)
  const lines = wrap(L.title || '', W - 300, 104, 800, 2)
  lines.forEach((l, i) => text(l, W / 2, top + 330 + i * 120 * tk(), { size: 104, weight: 800, color: L.ink || (light ? '#d9862a' : '#fff'), align: 'center', shadow: sh }))
  let y = top + 330 + (lines.length - 1) * 120 + 80
  for (const l of [fill(L.sub)].filter(Boolean)) { const f = fitLine(l, W - 300, 42, 28, 600); text(f.str, W / 2, y, { size: f.size, weight: 600, color: L.ink || (light ? '#5d5146' : '#f3e3c8'), align: 'center', shadow: sh }); y += 58 }
  if (!tiles.length) return
  const tw = 440, th = 230, gap = 40, x0 = (W - tiles.length * tw - (tiles.length - 1) * gap) / 2, ty = H - th - 60
  const prevOutline = setOutline('')
  tiles.forEach((tl, i) => {
    const x = x0 + i * (tw + gap)
    tileCard(x, ty, tw, th)
    if (tl.qr) { qr(tl.qr, x + 24, ty + 30, 176); const hd = fitLine(tl.head, tw - 244, 32, 22, 800); text(hd.str, x + 222, ty + 100, { size: hd.size, weight: 800, color: '#2b2b2b' }); wrap(tl.lines[0], tw - 244, 24, 500, 3).forEach((s2, j) => text(s2, x + 222, ty + 140 + j * 30 * tk(), { size: 24, weight: 500, color: '#6b6258' })) }
    else { text(tl.head, x + tw / 2, ty + 76, { size: 34, weight: 800, color: '#2b2b2b', align: 'center' }); text('BLIK na numer', x + tw / 2, ty + 124, { size: 28, weight: 600, color: '#6b6258', align: 'center' }); text(tl.phone, x + tw / 2, ty + 192, { size: 54, weight: 800, color: '#e8952f', align: 'center' }) }
  })
  setOutline(prevOutline)
}
// Napisy pieśni: biały tekst, miękki cień, przenikanie przy zmianie zwrotki.
function lyrics(t) {
  if (!S.lyricsOn) return
  // napisy dopiero wracają (były wyłączone, scena bez napisów) — bez przenikania ze starą zwrotką
  if (t - lyricSeen > 500) { lyricShown = studio.lyrics; lyricPrev = ''; lyricAt = 0 }
  lyricSeen = t
  if (studio.lyrics !== lyricShown) { lyricPrev = lyricShown; lyricShown = studio.lyrics; lyricAt = t }
  const k = Math.min(1, (t - lyricAt) / 300)
  const draw = (str, alpha) => {
    if (!str || alpha <= 0) return
    const lines = str.split('\n').filter(l => l.trim())
    const size = lines.length > 4 ? 54 : 64, lh = size * 1.25
    lines.forEach((l, i) => text(l.trim(), W / 2, H - 90 - (lines.length - 1 - i) * lh, { size, weight: 700, align: 'center', alpha, shadow: 22 }))
  }
  draw(lyricPrev, 1 - k); draw(lyricShown, k)
}
// Wycięte zdjęcie: widać popiersie (dół zdjęcia ucina dolna krawędź paska), głowa duża nad paskiem.
// „Teraz gra”: plakietka w prawym górnym rogu na każdej scenie: tytuł, wykonawca i kod QR do utworu na YouTube (gdy jest link);
// widać ją tylko, gdy muzyka naprawdę gra. Stan wejścia — na płótno (nie na wygląd): po „Na wizję” wizja dostaje nowy obiekt
// wyglądu i plakietka, która już była na wizji, odgrywała od nowa animację wejścia.
const tagState = new WeakMap<object, { k: number, at: number, title: string, artist: string, link: string }>()
export function musicTag(t: number) {
  const s = tagState.get(g) || { k: 0, at: t, title: '', artist: '', link: '' }, track = settings.musicList?.find(x => x.id === music.current), on = !!S.musicTag && music.playing && !!track
  s.k = Math.max(0, Math.min(1, s.k + ((on ? 1 : -1) * (t - s.at)) / 350)); s.at = t
  if (on) Object.assign(s, trackInfo(track))
  tagState.set(g, s)
  if (!s.k) return
  // tło z cieniem, tytuł, wykonawca i QR — raz do obrazka (cień i QR co klatkę obciążały kartę); co klatkę tylko słupki
  const e = 1 - Math.pow(1 - s.k, 3), sp = tagSprite(s)
  const x = W - sp.w - 48, y = 48 - (1 - e) * 24
  g.save(); g.globalAlpha *= e
  g.drawImage(sp.c, x - TAG_PAD, y - TAG_PAD)
  g.fillStyle = '#f6a836'
  for (let i = 0; i < 4; i++) { const b = 14 + 24 * (0.5 + 0.5 * Math.sin(t / (190 + i * 40) + i * 1.7)); rounded(x + 30 + i * 13, y + sp.h / 2 - b / 2, 8, b, 3); g.fill() }
  g.restore()
}
const TAG_PAD = 40
let tagCache: { key: string, c: HTMLCanvasElement, w: number, h: number } | null = null
function tagSprite(s: { title: string, artist: string, link: string }) {
  const key = s.title + '|' + s.artist + '|' + s.link
  if (tagCache?.key === key) return tagCache
  const f = fitLine(s.title, 620, 40, 26, 700, 'sans'), a = s.artist ? fitLine(s.artist, 620, 28, 20, 500, 'sans') : null
  const q = s.link ? 132 : 0, h = s.link ? 156 : 124
  g.save(); g.font = fontStr(700, f.size, 'sans'); let tw = Math.max(170, g.measureText(f.str).width)
  if (a) { g.font = fontStr(500, a.size, 'sans'); tw = Math.max(tw, g.measureText(a.str).width) }
  g.restore()
  const w = tw + 104 + 32 + (q ? q + 12 : 0), x = TAG_PAD, y = TAG_PAD
  const c = document.createElement('canvas'); c.width = Math.ceil(w + TAG_PAD * 2); c.height = Math.ceil(h + TAG_PAD * 2)
  const prev = paintOn(c.getContext('2d'), S)
  try {
  g.save()
  g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 26; glassPanel(x, y, w, h, 'rgba(16,10,6,0.86)'); g.shadowBlur = 0
  text(f.str, x + 104, y + h / 2 + (a ? -5 : 14), { size: f.size, weight: 700, font: 'sans', color: '#fbf3e6' })
  if (a) text(a.str, x + 104, y + h / 2 + 34, { size: a.size, weight: 500, font: 'sans', color: '#f6c27a' })
  if (q) qrTile({ qr: s.link, head: '' }, x + w - q - 12, y + 12, q)
  g.restore()
  } finally { paintOn(prev.ctx, prev.look) }
  tagCache = { key, c, w, h }
  return tagCache
}
const PHOTO = { x: 30, w: 400, h: { s: 340, m: 440, l: 540 }, bust: 0.78 }
// Pasek z mówcą i tytułem kazania (wjeżdża z lewej), z logo kościoła w białym kółku.
const lowerThird = (t: number) => { const L = lowerLookOf() as { textSize?: number, tx?: Record<string, TextEdit>, texts?: UserText[] }; withTextScale(L.textSize, () => lowerOn(t), L.tx || null, L.texts) }
function lowerOn(t: number) {
  const L = lowerLookOf(), who = fill(L.name), what = fill(L.sub)
  if (!who && !what) return
  // po wyłączeniu pasek wyjeżdża w lewo (pół sekundy)
  const off = !S.lowerThird
  if (off && !(S.lowerOff && t - S.lowerOff < 500)) return
  const k = off ? 1 - Math.min(1, (t - S.lowerOff) / 500) : Math.min(1, (t - S.lowerAt) / 500), e = 1 - Math.pow(1 - k, 3)
  // zdjęcie mówcy wycięte z tła (PNG) stoi na pasku i wychodzi nad niego — zajmuje miejsce logo
  const it = mediaSlide(lowerPic(L)), pic = it?.type === 'image' && img(mediaUrl(it.path)), box = pic && trimmed(pic), bust = box ? box.h * PHOTO.bust : 0, pk = box ? Math.min(PHOTO.w / box.w, (PHOTO.h[L.photoSize] || PHOTO.h.m) / bust) : 0, pw = box ? box.w * pk : 0, ph = bust * pk
  if (L.style === 'sign') { lowerSign(L, who, what, e, pic, box); return }
  const hasLogo = L.logo !== false && !box, sideLogo = !!box && L.logo !== false, tx = box ? PHOTO.x + pw + 30 : hasLogo ? 222 : 44, clean = L.style === 'edit' // napisy zaczynają się za logo
  const maxText = 1500 - tx - 60
  const name = fitLine(who, maxText, 46, 34, 800)
  const sub = fitLine(what, maxText, 32, 24, 500)
  g.save(); g.font = fontStr(800, name.size); const w1 = g.measureText(name.str).width
  g.font = fontStr(500, sub.size); const w2 = g.measureText(sub.str).width; g.restore()
  const w = Math.min(1500, Math.max(hasLogo ? 620 : 420, tx + Math.max(w1, w2) + 60 + (sideLogo ? 104 : 0))), bh = 150
  const x = -w + (w + 60) * e, y = H - 250
  g.save(); g.globalAlpha = e
  // panel z cieniem z pamięci (szerokość stała — zmienia się tylko położenie przy wjeździe)
  shadowBox(x, y, w, bh, clean ? 12 : 20, clean ? '#fbf3e6' : 'rgba(16,10,6,0.86)', 30, 0, 'rgba(0,0,0,0.5)')
  if (!clean) { rounded(x, y, w, bh, 20); g.lineWidth = 1.5; g.strokeStyle = 'rgba(255,240,220,0.26)'; g.stroke() }
  if (box) {
    // mówca wysuwa się zza dolnej krawędzi, gdy pasek już wjechał; przy wyjściu znika razem z nim
    const rise = off ? 1 : 1 - Math.pow(1 - Math.min(1, Math.max(0, (t - S.lowerAt - 300) / 450)), 3)
    g.save(); g.beginPath(); g.rect(x, 0, w, y + bh); g.clip(); g.shadowColor = 'rgba(0,0,0,0.4)'; g.shadowBlur = 20
    g.drawImage(pic, box.x, box.y, box.w, bust, x + PHOTO.x, y + bh - ph + (1 - rise) * ph, pw, ph); g.restore()
    const lg = img('./znak-obrys.png')
    if (sideLogo && lg) g.drawImage(lg, x + w - 96, y + (bh - 76) / 2, 76, 76)
  }
  g.fillStyle = L.color || '#f6a836'; g.fillRect(x + 18, y + bh - 6, w - 36, 6)
  // logo: białe kółko wystające nad pasek
  if (hasLogo) {
    const cx = x + 100, cy = y + bh / 2, r = 92
    shadowBox(cx - r, cy - r, r * 2, r * 2, r, '#fff', 24, 0, 'rgba(0,0,0,0.45)')
    const lg = img('./znak-obrys.png')
    if (lg) g.drawImage(lg, cx - 72, cy - 72, 144, 144)
  }
  g.restore()
  withKeyShift(x - 60, () => withOutline(L.outline, () => {
    text(name.str, x + tx, y + (what ? 66 : 88), { size: name.size, weight: clean ? 400 : 800, font: clean ? 'display' : 'ui', color: L.ink || (clean ? '#1a2a9a' : '#fff'), alpha: e })
    if (what) text(sub.str, x + tx, y + 116, { size: sub.size, weight: clean ? 700 : 500, font: clean ? 'sans' : 'ui', color: L.ink || (clean ? '#1a2a9a' : '#d6d8e0'), alpha: e })
  }))
}
/* ---------- nowe, lekkie układy: szeryf DM Serif, małe rozstrzelone napisy, cienkie linie ---------- */
// na jasnej karcie napis zawsze ciemny — kolor wybrany pod ciemne tło (biały, żółty) by zniknął
const onCard = (c: string, fallback: string) => (c && luminance(c) < 0.6 ? c : fallback)
const tileName = (h: string) => (h === 'Wesprzyj kościół' ? 'Wsparcie' : h === 'Spotify' ? 'Podcast' : h)
// Koniec „Zaproszenie”: karta jak drukowane zaproszenie — podwójna cienka ramka, kursywa, kody QR w rzędzie.
function endInvite(L) {
  if (!LIGHT_BG.includes(L.bg)) { g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(0, 0, W, H) }
  const ink = onCard(L.ink, '#2a1a12'), accent = onCard(L.accent, '#a8551a'), tiles = endTiles(), cw = 1120
  let size = 140, lines = wrap(String(L.title || ''), cw - 200, size, 400, 3, 'display')
  while (lines.length > 1 && size > 96) { size -= 8; lines = wrap(String(L.title || ''), cw - 200, size, 400, 3, 'display') }
  const sub = fill(L.sub), lh = size * 1.08 * tk(), q = 170
  const h = 120 + (L.brand ? 40 : 0) + lines.length * lh + (sub ? 64 : 0) + (tiles.length ? 80 + q + 44 : 0) + 96
  const x = (W - cw) / 2, y = Math.max(40, (H - h) / 2)
  shadowBox(x, y, cw, h, 4, '#fffcf6', 60, 24, 'rgba(60,40,20,0.25)')
  g.save(); g.strokeStyle = '#c9b79c'; g.lineWidth = 2; g.strokeRect(x + 24, y + 24, cw - 48, h - 48); g.lineWidth = 1; g.strokeRect(x + 34, y + 34, cw - 68, h - 68); g.restore()
  const prev = setOutline('')
  let ty = y + 120
  if (L.brand) { caps(L.brand, W / 2, ty, cw - 220, 22, accent, 'center', 0.32); ty += 40 }
  lines.forEach((l, i) => text(l, W / 2, ty + (i + 0.8) * lh, { size, weight: 400, font: 'display', italic: true, color: ink, align: 'center' }))
  ty += lines.length * lh
  if (sub) { const f = fitLine(sub, cw - 220, 32, 22, 700, 'sans'); text(f.str, W / 2, ty + 44, { size: f.size, weight: 700, font: 'sans', color: '#5f4a3c', align: 'center' }); ty += 64 }
  if (tiles.length) {
    const gap = 76, x0 = W / 2 - (tiles.length * q + (tiles.length - 1) * gap) / 2, qy = ty + 70
    tiles.forEach((tl, i) => {
      const qx = x0 + i * (q + gap)
      g.save(); g.strokeStyle = '#e4d9c8'; g.lineWidth = 2; g.strokeRect(qx - 1, qy - 1, q + 2, q + 2); g.restore()
      if (tl.qr) qr(tl.qr, qx, qy, q)
      else { g.fillStyle = '#fff'; g.fillRect(qx, qy, q, q); caps('BLIK', qx + q / 2, qy + 66, q - 20, 22, accent, 'center', 0.2); const p = fitLine(tl.phone, q - 16, 38, 22, 400, 'display'); text(p.str, qx + q / 2, qy + 122, { size: p.size, weight: 400, font: 'display', color: ink, align: 'center' }) }
      caps(tileName(tl.head), qx + q / 2, qy + q + 38, q + 60, 21, ink, 'center', 0.2)
    })
  }
  setOutline(prev)
}
// Koniec „Jasny panel”: z lewej podziękowanie w szeryfie, z prawej biały panel z kodami QR i numerem BLIK.
function endPanel(L) {
  const onLight = LIGHT_BG.includes(L.bg), ink = L.ink || cleanInk(L.bg).ink, accent = L.accent || (onLight ? '#b5653a' : '#e3b26b'), sh = onLight ? 0 : 20, tiles = endTiles()
  if (!onLight) shade(0.6, 0.8)
  logo(130, 110, 72, !onLight)
  if (L.brand) caps(L.brand, 226, 156, 700, 24, ink)
  const lw = tiles.length ? 980 : 1600
  let size = 150, lines = wrap(String(L.title || ''), lw, size, 400, 3, 'display')
  while (lines.length > 2 && size > 100) { size -= 10; lines = wrap(String(L.title || ''), lw, size, 400, 3, 'display') }
  const sub = wrap(fill(L.sub), lw, 34, 700, 2, 'sans'), lh = size * 1.05 * tk(), bh = lines.length * lh + (sub.length ? 30 + sub.length * 46 * tk() : 0)
  let ty = (H - bh) / 2 + 20
  lines.forEach((l, i) => text(l, 130, ty + (i + 0.82) * lh, { size, weight: 400, font: 'display', color: ink, shadow: sh }))
  ty += lines.length * lh + 30
  sub.forEach((l, i) => text(l, 134, ty + 34 + i * 46 * tk(), { size: 34, weight: 700, font: 'sans', color: ink, alpha: 0.82, shadow: sh }))
  if (!tiles.length) return
  const pw = 620, row = 190, gap = 34, ph = tiles.length * row + (tiles.length - 1) * gap + 104, px = W - 110 - pw, py = (H - ph) / 2
  const prev = setOutline('')
  shadowBox(px, py, pw, ph, 28, '#ffffff', 50, 18, 'rgba(26,42,154,0.14)')
  const pink = '#1f2b3a', soft = '#6a7480', pacc = onCard(accent, '#b5653a')
  let ry = py + 52
  tiles.forEach((tl, i) => {
    if (i) { g.fillStyle = 'rgba(31,43,58,0.12)'; g.fillRect(px + 52, ry - gap / 2, pw - 104, 1) }
    const tx = tl.qr ? px + 52 + row + 32 : px + 56, tw = px + pw - 52 - tx
    if (tl.qr) {
      qr(tl.qr, px + 52, ry, row)
      const hd = fitLine(tl.head, tw, 46, 30, 400, 'display'); text(hd.str, tx, ry + 76, { size: hd.size, weight: 400, font: 'display', color: pink })
      let ly = ry + 116
      for (const l of tl.lines) for (const s of wrap(l, tw, 26, 700, 2, 'sans')) { text(s, tx, ly, { size: 26, weight: 700, font: 'sans', color: soft }); ly += 34 * tk() }
    } else {
      caps(tl.head + ' · BLIK', tx, ry + 62, tw, 26, pacc, 'left', 0.16)
      const p = fitLine(tl.phone, tw, 76, 40, 700, 'sans'); text(p.str, tx, ry + 150, { size: p.size, weight: 700, font: 'sans', color: pink })
    }
    ry += row + gap
  })
  setOutline(prev)
}
// Baner „Wstążka”: jasna kapsuła na środku u dołu — kod w kółku, napis w szeryfie, logo; zasłania mało.
function bannerRibbon(B, qs, title: string, sub: string, note: string) {
  const q = qs[0], code = q?.qr ? q : null, ink = onCard(B.ink, '#1f2b3a'), soft = '#6a5a4a', h = 190, d = code ? 150 : 0
  const line = [sub, note, q && !code && q.phone ? 'BLIK ' + q.phone : ''].filter(Boolean).join(' · ')
  g.save(); g.font = fontStr(400, 56, 'display'); const t1 = g.measureText(title).width; g.font = fontStr(700, 26, 'sans'); const t2 = g.measureText(line).width; g.restore()
  const tw = Math.min(1180, Math.max(t1, t2, 360)), w = 44 + (d ? d + 36 : 0) + tw + 36 + 104 + 44, x = (W - w) / 2, y = H - h - 64
  shadowBox(x, y, w, h, h / 2, 'rgba(251,246,238,0.96)', 44, 14, 'rgba(0,0,0,0.42)')
  const prev = setOutline('')
  if (code) { const cx = x + 20 + d / 2 + 0, cy = y + h / 2, qs2 = Math.round(d * 0.64); g.fillStyle = '#fff'; g.beginPath(); g.arc(cx + 0, cy, d / 2, 0, Math.PI * 2); g.fill(); qr(code.qr, cx - qs2 / 2, cy - qs2 / 2, qs2) }
  const tx = x + 44 + (d ? d + 16 : 0)
  const t = fitLine(title, tw, 56, 36, 400, 'display'); text(t.str, tx, y + (line ? 98 : 118), { size: t.size, weight: 400, font: 'display', color: ink })
  if (line) { const f = fitLine(line, tw, 26, 18, 700, 'sans'); text(f.str, tx + 2, y + 140, { size: f.size, weight: 700, font: 'sans', color: soft }) }
  const lr = 52, lx = x + w - 44 - lr, ly = y + h / 2
  shadowBox(lx - lr, ly - lr, lr * 2, lr * 2, lr, '#fff', 14, 2, 'rgba(0,0,0,0.18)')
  const lg = img('./znak-obrys.png'); if (lg) g.drawImage(lg, lx - lr * 0.78, ly - lr * 0.78, lr * 1.56, lr * 1.56)
  setOutline(prev)
}
// Modlitwa „Światło”: obraz przygaszony z ciepłą poświatą, spokojny napis na środku.
function prayerGlow(P) {
  const txt = P.text || '', sub = P.sub || '', label = P.head || '', link = String(P.link || '').trim(), ink = P.ink || '#fbf3e6', acc = '#e3b26b'
  g.fillStyle = 'rgba(12,8,5,0.52)'; g.fillRect(0, 0, W, H)
  const v = g.createRadialGradient(W / 2, H / 2, 260, W / 2, H / 2, 1150); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.6)')
  g.fillStyle = v; g.fillRect(0, 0, W, H)
  const glow = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, 720); glow.addColorStop(0, 'rgba(243,201,139,0.2)'); glow.addColorStop(1, 'rgba(243,201,139,0)')
  g.fillStyle = glow; g.fillRect(0, 0, W, H)
  const cy = H / 2 + 20
  if (label) caps(label, W / 2, cy - 150, W - 500, 26, acc, 'center', 0.34)
  if (txt) { const f = fitLine(txt, W - 360, 104, 56, 400, 'display', true); text(f.str, W / 2, cy - 10, { size: f.size, weight: 400, font: 'display', italic: true, color: ink, align: 'center', shadow: 20 }) }
  g.fillStyle = acc; g.globalAlpha *= 0.8; g.fillRect(W / 2 - 40, cy + 54, 80, 2); g.globalAlpha /= 0.8
  if (sub) { const s = fitLine(sub, W - 500, 30, 22, 700, 'sans'); text(s.str, W / 2, cy + 124, { size: s.size, weight: 700, font: 'sans', color: ink, align: 'center', alpha: 0.85 }) }
  if (link) { const q = 170; qrTile({ qr: link, head: '' }, W - q - 90, H - q - 90, q, P.label) }
}
// Werset „Cytat”: tekst wprost na obrazie, miękki cień z lewej, duży cudzysłów — bez pudełka.
function verseQuote(v) {
  const L = v.look || {}, ink = L.ink || '#fbf3e6', acc = L.accent || '#e3b26b', tw = 920, room = H - 440
  const gr = g.createLinearGradient(0, 0, W * 0.78, 0); gr.addColorStop(0, 'rgba(18,14,11,0.86)'); gr.addColorStop(0.55, 'rgba(18,14,11,0.62)'); gr.addColorStop(1, 'rgba(18,14,11,0)')
  g.fillStyle = gr; g.fillRect(0, 0, W, H)
  let size = 60, lines = wrap(v.text, tw, size, 400, 40, 'display')
  while (lines.length * size * 1.3 * tk() > room && size > 28) { size -= 2; lines = wrap(v.text, tw, size, 400, 40, 'display') }
  const lh = Math.round(size * 1.3 * tk()), block = 150 + lines.length * lh + 80, top = (H - block) / 2, x = 140
  text('“', x - 6, top + 200, { size: 260, weight: 400, font: 'display', color: acc, alpha: 0.75 })
  lines.forEach((l, i) => text(l, x, top + 150 + (i + 0.8) * lh, { size, weight: 400, font: 'display', color: ink, shadow: 18 }))
  caps(v.ref + (v.tr ? '  ·  ' + v.tr : ''), x + 2, top + 150 + lines.length * lh + 70, tw, 24, acc, 'left', 0.3)
}
// Pasek mówcy „Podpis”: bez prostokąta — zdjęcie w kółku, imię w szeryfie, złota kreska, temat małymi literami.
function lowerSign(L, who: string, what: string, e: number, pic, box) {
  const dx = (1 - e) * -80, cy = H - 190, r = 76, color = L.color || '#e3b26b'
  g.save(); g.globalAlpha *= e
  const shadeG = g.createRadialGradient(0, H, 0, 0, H, 1200); shadeG.addColorStop(0, 'rgba(0,0,0,0.66)'); shadeG.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = shadeG; g.fillRect(0, H - 620, 1400, 620)
  let tx = 110 + dx
  if (box || L.logo !== false) {
    const cx = 110 + dx + r
    shadowBox(cx - r - 5, cy - r - 5, (r + 5) * 2, (r + 5) * 2, r + 5, '#fbf3e6', 20, 4, 'rgba(0,0,0,0.4)')
    g.save(); g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.clip()
    if (box) { const s = box.w * 0.82; g.fillStyle = '#8a9aa8'; g.fillRect(cx - r, cy - r, r * 2, r * 2); g.drawImage(pic, box.x + (box.w - s) / 2, box.y, s, s, cx - r, cy - r, r * 2, r * 2) }
    else { g.fillStyle = '#fff'; g.fillRect(cx - r, cy - r, r * 2, r * 2); const lg = img('./znak-obrys.png'); if (lg) g.drawImage(lg, cx - r * 0.8, cy - r * 0.8, r * 1.6, r * 1.6) }
    g.restore()
    tx = cx + r + 40
  }
  g.restore()
  const name = fitLine(who, 1300, 80, 48, 400, 'display')
  withKeyShift(dx, () => withOutline(L.outline, () => {
    text(name.str, tx, what ? cy - 4 : cy + 28, { size: name.size, weight: 400, font: 'display', color: L.ink || '#fff', alpha: e, shadow: 22 })
    if (what) {
      g.save(); g.globalAlpha *= e; g.fillStyle = color; g.fillRect(tx + 2, cy + 22, 90, 4); g.restore()
      const f = fitLine(what.toUpperCase(), 1300, 26, 18, 700, 'sans')
      text(f.str, tx + 2, cy + 74, { size: f.size, weight: 700, font: 'sans', color: L.ink || '#f4ecdf', alpha: e, shadow: 14, spacing: f.size * 0.24 })
    }
  }))
}
