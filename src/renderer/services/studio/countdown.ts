// Odliczanie: układy planszy i style zegara (wybierane w Studio → Odliczanie). Każdy układ rysuje tło,
// treść (ogłoszenia w pętli albo własny napis) i zegar w wybranym stylu; zwraca, ile sekund zostało.
import { H, W, studio } from './state'
import { fit, fitLine, fontStr, g, img, luminance, paintOn, rounded, setHalo, setOutline, text, tk, withOutline, withTextScale, wrap, shadowBox } from './paint'
import { carousel, cdBackground, countdownLeft, drawCarousel, fill, paper, setDemo, sketchLine, topWave } from './cards'
import { clockFor, clockWidth, glassPanel, hairline, roughClock, roughFit, roughText, shade, steady, textWidth, titleFit } from './rough'
import { CLEAN, cleanBackground, cleanInk, isClean, pill } from './clean'
import { drawCamera } from './camera'
import { mediaSlide, mediaUrl } from './media'
import { BACKGROUNDS, LIGHT_BG } from './backgrounds'

export const LAYOUTS = [
  ['rock', 'Mocny napis', 'Wielki plakatowy napis i zegar z lewej, ogłoszenia w panelu'],
  ['edit', 'Elegancki', 'Elegancka typografia, data i nabożeństwo, ogłoszenie w ramce'],
  ['chat', 'Dymek', 'Logo mówi: duży dymek z napisem i zegarem, ogłoszenie jak druga wiadomość'],
  ['top', 'Klasyczny', 'Zegar u góry, w środku ogłoszenia w pętli'],
  ['center', 'Duży zegar', 'Duży zegar na środku, pod nim podpis'],
  ['split', 'Dzielony', 'Zdjęcie z lewej z zegarem w dymku, po prawej ogłoszenia albo napis — w kolorowej ramce'],
  ['poster', 'Plakat', 'Duży napis i zegar z lewej, ogłoszenie z prawej (przechylone)'],
  ['bar', 'Pasek', 'Ogłoszenia na cały ekran, zegar w pasku u dołu'],
  ['minimal', 'Minimal', 'Cienka ramka, napis rozstrzelony u góry, sam zegar'],
  ['arch', 'Łuk', 'Okno w kształcie łuku (góry, zdjęcie albo kamera), obok spokojny zegar'],
  ['line', 'Oś czasu', 'Duży zegar, pod nim linia z kropką, która dochodzi do startu'],
] as const
export const TIMERS = [
  ['blob', 'Plakietka'], ['bubble', 'Dymek'], ['pill', 'Pigułka'], ['flip', 'Klapki'], ['plain', 'Same cyfry'],
] as const

const clockStr = (left: number) => {
  const h = Math.floor(left / 3600), m = Math.floor(left % 3600 / 60), s = left % 60
  return (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + String(s).padStart(2, '0')
}
const shadow = (blur = 30, y = 10, c = 'rgba(0,0,0,0.35)') => { g.shadowColor = c; g.shadowBlur = blur; g.shadowOffsetY = y }

/* ---------- zegary ---------- */
type TimerOpt = { ink?: string, cx: number, cy: number, scale?: number, title?: string, done?: string, accent: string, light: boolean }
// plakietki i dymki mają własne tło, obwódka dotyczy tylko napisów leżących wprost na planszy
// rozmiar napisów nie dotyczy plakietek i klapek (cyfry mają tam stałe miejsce); same cyfry rosną razem z napisami
export const drawTimer = (style: string, o: TimerOpt) => style === 'plain' ? timer(style, o) : withTextScale(100, () => (style === 'flip' ? timer(style, o) : withOutline('', () => timer(style, o))))
function timer(style: string, o: TimerOpt) {
  const left = countdownLeft(), s = o.scale || 1, after = String(o.done || '').toUpperCase().trim().split(/\s+/)
  const clock = left ? clockStr(left) : after.pop() // po zerze: ostatnie słowo jako główne, reszta nad nim
  const title = left ? String(o.title || '').toUpperCase() : after.join(' ')
  if (!clock) return left
  const ink = o.ink || (o.light ? '#2b2b2b' : '#fff')
  // czytelność: cyfry na ciemnej plakietce nie mogą być ciemne, a napisy na jasnym dymku — jasne
  const glow = luminance(o.accent), onPlate = glow < 0.22 ? '#f4ecdf' : o.accent, onBubble = glow > 0.55 ? '#1a1208' : '#fff'
  if (style === 'bubble') {
    // dymek w kolorze akcentu, cyfry szeryfową kursywą (jak w zapowiedziach na plakatach)
    const cw = clockWidth(clock, 170 * s, 'serif', 400, true) // szerokość z komórek cyfr — dymek nie zmienia się co sekundę
    const w = Math.max(460 * s, cw + 120 * s), h = 260 * s, x = o.cx - w / 2, y = o.cy - h / 2
    g.save(); g.translate(o.cx, o.cy); g.rotate(-0.025); g.translate(-o.cx, -o.cy)
    g.save(); shadow(34, 14); g.beginPath(); g.roundRect(x, y, w, h, 18 * s)
    g.moveTo(x + 130 * s, y + h - 24 * s); g.lineTo(x + 56 * s, y + h + 70 * s); g.lineTo(x + 60 * s, y + h - 24 * s); g.closePath()
    g.fillStyle = o.accent; g.fill(); g.restore()
    if (title) text(title, o.cx, y + 58 * s, { size: 30 * s, weight: 700, font: 'cond', align: 'center', color: onBubble, spacing: 6 * s })
    const f = { size: left ? 170 * s : fitLine(clock, w - 60 * s, 170 * s, 60 * s, 400, 'serif', true).size }
    steady((c, x2) => text(c, x2, y + h - 50 * s, { size: f.size, weight: 400, font: 'serif', italic: true, align: 'center', color: onBubble }), clock, o.cx, f.size, 'serif', 400, 'center', true)
    g.restore()
  } else if (style === 'pill') {
    // ciemna pigułka z obwódką: napis z lewej, cyfry z prawej
    const cw = clockWidth(clock, 120 * s, 'cond', 700)
    g.save(); g.font = fontStr(700, 34 * s, 'cond'); const tw = title ? Math.min(260 * s, g.measureText(title).width) : 0; g.restore()
    const h = 170 * s, w = cw + tw + (title ? 150 : 100) * s, x = o.cx - w / 2, y = o.cy - h / 2
    shadowBox(x, y, w, h, h / 2, 'rgba(17,17,20,0.9)', 30, 10, 'rgba(0,0,0,0.35)')
    g.save(); g.lineWidth = 5 * s; g.strokeStyle = onPlate; rounded(x + 8 * s, y + 8 * s, w - 16 * s, h - 16 * s, h / 2 - 8 * s); g.stroke(); g.restore()
    if (title) wrap(title, 260 * s, 34 * s, 700, 2, 'cond').forEach((l, i, a) => text(l, x + 60 * s, o.cy + (i - (a.length - 1) / 2) * 38 * s + 12 * s, { size: 34 * s, weight: 700, font: 'cond', color: '#f3e3c8', spacing: 2 * s }))
    steady((c, x2) => text(c, x2, o.cy + 42 * s, { size: 120 * s, weight: 700, font: 'cond', color: onPlate, align: 'center' }), clock, x + w - 50 * s, 120 * s, 'cond', 700, 'right')
  } else if (style === 'flip') {
    // każda cyfra na swojej klapce (jak tablica odlotów)
    const cw = 118 * s, ch = 168 * s, gap = 12 * s, colon = 44 * s
    const chars = [...clock], digits = chars.filter(c => c !== ':').length, colons = chars.length - digits
    const big = !left
    if (big) { const f = fitLine(clock, 1400 * s, 150 * s, 60, 700, 'cond'); text(f.str, o.cx, o.cy + 52 * s, { size: f.size, weight: 700, font: 'cond', align: 'center', color: ink, shadow: o.light ? 0 : 20 }) }
    else {
      let x = o.cx - (digits * cw + (digits - 1) * gap + colons * colon) / 2
      const y = o.cy - ch / 2 + 16 * s
      for (const c of chars) {
        if (c === ':') { text(':', x + colon / 2 - gap / 2, y + ch * 0.72, { size: 110 * s, weight: 700, font: 'cond', align: 'center', color: ink }); x += colon; continue }
        g.save(); shadow(18, 8, 'rgba(0,0,0,0.4)'); rounded(x, y, cw, ch, 14 * s)
        const gr = g.createLinearGradient(0, y, 0, y + ch); gr.addColorStop(0, '#2c2c30'); gr.addColorStop(0.5, '#1d1d20'); gr.addColorStop(0.5, '#151517'); gr.addColorStop(1, '#202024')
        g.fillStyle = gr; g.fill(); g.restore()
        withOutline('', () => text(c, x + cw / 2, y + ch * 0.77, { size: 140 * s, weight: 700, font: 'cond', align: 'center', color: onPlate }))
        g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(x, y + ch / 2 - 1.5 * s, cw, 3 * s)
        x += cw + gap
      }
    }
    if (title) text(title, o.cx, o.cy - ch / 2 - 18 * s, { size: 36 * s, weight: 700, font: 'cond', align: 'center', color: ink, spacing: 8 * s, shadow: o.light ? 0 : 14 })
  } else if (style === 'plain') {
    // same duże cyfry
    if (title) text(title, o.cx, o.cy - 168 * s, { size: 40 * s, weight: 700, font: 'cond', align: 'center', color: o.ink || (o.light ? '#2b2b2b' : '#f3e3c8'), spacing: 10 * s, shadow: o.light ? 0 : 14 })
    roughClock(clock, o.cx, o.cy + 90 * s, { size: left ? 250 * s : roughFit(clock, 1500 * s, 250 * s, 80), align: 'center', color: o.accent || o.ink || (o.light ? '#2b2b2b' : '#f4ecdf') }) // cyfry w kolorze akcentu (wybór „Kolor zegara”)
  } else {
    // plakietka z falowanym brzegiem (kolor obwódki logo), cyfry w kolorze akcentu
    const rx = (left >= 3600 ? 310 : 265) * s, ry = 130 * s
    g.save(); g.beginPath()
    for (let i = 0; i <= 120; i++) {
      const a = (i / 120) * Math.PI * 2, wob = 1 + 0.035 * Math.sin(a * 14)
      const x = o.cx + Math.cos(a) * rx * wob, y = o.cy + Math.sin(a) * ry * wob
      i ? g.lineTo(x, y) : g.moveTo(x, y)
    }
    g.closePath(); shadow(30, 8, 'rgba(0,0,0,0.3)'); g.fillStyle = '#2b2b2b'; g.fill(); g.restore()
    const label = fitLine(title, rx * 1.5, 30 * s, 18 * s, 800)
    if (title) text(label.str, o.cx, o.cy - 46 * s, { size: left ? label.size : 30 * s, weight: 800, color: '#f3e3c8', align: 'center' })
    // bez napisu cyfry dokładnie na środku plakietki
    const big = (left ? 112 : 64) * s, base = title ? o.cy + (left ? 64 : 46) * s : o.cy + big * 0.36
    steady((c, x2) => text(c, x2, base, { size: big, weight: 800, color: onPlate, align: 'center' }), clock, o.cx, big, 'ui', 800, 'center')
  }
  return left
}

/* ---------- treść: ogłoszenia w pętli (albo karta nabożeństwa) w ramce ---------- */
function annBox(t, x, y, w, h, r = 18) {
  const c = carousel(t)
  if (!c) return // bez ogłoszeń ramki nie ma
  const prevHalo = setHalo('')
  shadowBox(x, y, w, h, r, '#fff', 50, 18, 'rgba(40,30,20,0.35)')
  g.save(); rounded(x, y, w, h, r); g.clip()
  drawCarousel(c, x, y, w, h)
  g.restore(); setHalo(prevHalo)
}
// napis jako treść (gdy wybrane „Napis” albo w układach bez ogłoszeń): duży, wąską czcionką, do 3 linii
function bigText(str, x, y, w, { size = 130, color = '#2b2b2b', align = 'left', lines = 3, shadowPx = 0 } = {}) {
  const ls = wrap(String(str || '').toUpperCase(), w, size, 700, lines, 'cond')
  ls.forEach((l, i) => text(l, align === 'center' ? x + w / 2 : x, y + i * size * 0.98 * tk(), { size, weight: 700, font: 'cond', color, align, shadow: shadowPx }))
  return ls.length * size * 0.98
}
// lewa strona układu „Dzielony”: kolor akcentu (domyślnie), szkic, papier albo grafika z Biblioteki
function photo(L, x, y, w, h) {
  const id = L.photo || '', it = id && !id.startsWith('@') && mediaSlide(id), im = it?.type === 'image' && img(mediaUrl(it.path))
  const lightSide = id === '@sketch' || id === '@paper'
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip()
  if (im) fit(im, im.naturalWidth, im.naturalHeight, x, y, w, h, 'cover')
  else if (id === '@sketch') BACKGROUNDS.sketch()
  else if (id === '@paper') paper()
  else { const a = g.createLinearGradient(x, y, x + w, y + h); a.addColorStop(0, L.accent || '#f6a836'); a.addColorStop(1, '#2b2b2b'); g.fillStyle = a; g.fillRect(x, y, w, h) }
  // ciepłe przyciemnienie, żeby zegar się wyróżniał (na jasnych — delikatne)
  const gr = g.createLinearGradient(x, y, x, y + h); gr.addColorStop(0, lightSide ? 'rgba(30,18,10,0.04)' : 'rgba(30,18,10,0.15)'); gr.addColorStop(1, lightSide ? 'rgba(30,18,10,0.16)' : 'rgba(30,18,10,0.55)')
  g.fillStyle = gr; g.fillRect(x, y, w, h)
  g.restore()
}
function logoAt(x, y, size, ring = true) {
  if (ring) { const rr = size / 2 + size * 0.09; shadowBox(x + size / 2 - rr, y + size / 2 - rr, rr * 2, rr * 2, rr, '#fff', 20, 6, 'rgba(0,0,0,0.3)') }
  const lg = img('./znak-obrys.png'); if (lg) g.drawImage(lg, x, y, size, size)
}

/* ---------- układy ---------- */
export function drawCountdown(L, t) {
  const prev = setHalo(LIGHT_BG.includes(L.bg) && L.layout !== 'edit' && L.layout !== 'chat' ? 'rgba(244,237,227,0.92)' : '')
  try { return withOutline(L.outline, () => withTextScale(L.textSize, () => layout(L, t), L.tx || null, L.texts)) } finally { setHalo(prev) }
}
function layout(L, t) {
  const light = LIGHT_BG.includes(L.bg), accent = L.accent || '#f6a836', ink = L.ink || (light ? '#2b2b2b' : '#fff')
  const T = (cx, cy, scale = 1, light2 = light) => drawTimer(L.timer, { cx, cy, scale, title: L.title, done: L.done, accent, light: light2, ink: L.ink })
  const foot = fill(L.foot), subText = fill(L.sub)
  const showText = L.show === 'text' && L.sub
  switch (L.layout) {
    case 'rock': return rockLayout(L, t, accent, foot, subText)
    case 'edit': return cleanLayout(L, t, foot, subText)
    case 'chat': return chatLayout(L, t, foot, subText)
    case 'arch': return archLayout(L, t, foot, subText)
    case 'line': return lineLayout(L, t, foot, subText)
    case 'center': {
      cdBackground(L, t)
      const left = T(W / 2, H / 2 - 40, L.timer === 'blob' ? 1.7 : 1.5)
      if (subText) { const s = fitLine(subText, W - 240, 56, 34, 700); text(s.str, W / 2, H / 2 + 300, { size: s.size, weight: 700, align: 'center', color: ink, shadow: light ? 0 : 18 }) }
      return left
    }
    case 'split': {
      // kolorowa ramka z fakturą papieru, w niej zdjęcie z lewej i jasna strona z prawej
      g.fillStyle = accent; g.fillRect(0, 0, W, H)
      g.save(); g.globalCompositeOperation = 'multiply'; g.globalAlpha = 0.55; paper(); g.restore()
      const m = 56, x = m, y = m, w = W - 2 * m, h = H - 2 * m, lw = Math.round(w * 0.38)
      g.save(); rounded(x, y, w, h, 34); g.clip()
      g.save(); g.translate(0, 0); if (L.bg === 'image') paper(); else cdBackground(L, t, false); g.restore()
      photo(L, x, y, lw, h)
      g.restore()
      const rx = x + lw + 70, rw = w - lw - 140, lightR = L.bg === 'image' || light
      if (showText) {
        const hh = Math.min(3, wrap(L.sub.toUpperCase(), rw, 150, 700, 3, 'cond').length) * 147
        bigText(L.sub, rx, y + h / 2 - hh / 2 + 120, rw, { size: 150, color: lightR ? '#2b2b2b' : '#fff', align: 'center', shadowPx: lightR ? 0 : 20 })
      } else {
        const bw = rw, bh = bw * 9 / 16
        annBox(t, rx, y + (h - bh) / 2, bw, bh, 14)
      }
      const nx = foot
      if (nx) text(nx.toUpperCase(), rx + rw / 2, y + h - 46, { size: 42, weight: 700, font: 'cond', align: 'center', color: lightR ? '#5d5146' : '#f3e3c8', spacing: 4 })
      return L.timer === 'plain' || L.timer === 'flip' ? T(x + lw / 2, y + 250, 0.6, false) : T(x + lw * 0.72, y + 250, 0.95, false)
    }
    case 'poster': {
      cdBackground(L, t, false)
      if (!light) { const gr = g.createLinearGradient(0, 0, W * 0.6, 0); gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, H) }
      // ogłoszenie z prawej, lekko przechylone
      const bw = 900, bh = bw * 9 / 16, bx = W - bw - 130, by = (H - bh) / 2 - 10
      if (showText) bigText(L.sub, bx, by + 140, bw, { size: 120, color: ink, align: 'center', shadowPx: light ? 0 : 20 })
      else { g.save(); g.translate(bx + bw / 2, by + bh / 2); g.rotate(0.03); g.translate(-(bx + bw / 2), -(by + bh / 2)); annBox(t, bx, by, bw, bh, 12); g.restore() }
      // z lewej: logo, rozstrzelona nazwa, duży napis i zegar
      logoAt(120, 110, 96)
      if (L.brand) text(L.brand.toUpperCase(), 250, 172, { size: 34, weight: 700, font: 'cond', color: ink, spacing: 8, shadow: light ? 0 : 12 })
      g.fillStyle = accent; g.fillRect(120, 280, 120, 10)
      const left = countdownLeft()
      const head = left ? L.title : L.done
      const hl = wrap(String(head || '').toUpperCase(), 700, 120, 700, 2, 'cond')
      hl.forEach((l, i) => text(l, 116, 420 + i * 116 * tk(), { size: 120, weight: 700, font: 'cond', color: ink, shadow: light ? 0 : 20 }))
      const ty = 420 + hl.length * 116 + 110
      if (left) {
        // z godzinami cyfry mniejsze, żeby nie wejść pod ogłoszenie
        if (L.timer === 'plain') { const size = left >= 3600 ? 170 : 230; steady((c, x2) => text(c, x2, ty + 70, { size, weight: 700, font: 'cond', color: accent, align: 'center', shadow: light ? 0 : 24 }), clockStr(left), 112, size, 'cond', 700) }
        else if (L.timer === 'flip') drawTimer('flip', { cx: 450, cy: ty, scale: left >= 3600 ? 0.8 : 1, title: '', accent, light })
        else drawTimer(L.timer, { cx: L.timer === 'pill' ? 380 : 430, cy: ty, scale: L.timer === 'pill' ? 1.3 : left >= 3600 ? 0.82 : 0.95, title: '', accent, light })
      }
      const nx = foot
      if (nx) text(nx.toUpperCase(), 120, H - 86, { size: 44, weight: 700, font: 'cond', color: light ? '#5d5146' : '#f3e3c8', spacing: 5 })
      return left
    }
    case 'bar': {
      // tło, ogłoszenie (całe) nad paskiem; u dołu ciemny pasek z napisem, nabożeństwem i zegarem
      const bh = 170, y = H - bh
      cdBackground(L, t)
      if (showText) bigText(L.sub, 120, y / 2 - 60, W - 240, { size: 150, color: ink, align: 'center', lines: 3, shadowPx: light ? 0 : 20 })
      else { const ah = y - 80, aw = ah * 16 / 9; annBox(t, (W - aw) / 2, 40, aw, ah, 16) }
      const prevHalo = setHalo(''), prevOutline = setOutline('')
      g.fillStyle = '#121214'; g.fillRect(0, y, W, bh)
      g.fillStyle = accent; g.fillRect(0, y, W, 6)
      logoAt(60, y + 38, 94)
      const left = countdownLeft(), clk = left ? clockStr(left) : ''
      const head = String((left ? L.title : L.done) || '').toUpperCase()
      const cw = clk ? clockWidth(clk, 130, 'cond', 700) : 0
      g.save()
      g.font = fontStr(700, 54, 'cond'); g.letterSpacing = '6px'; const hw = g.measureText(head).width; g.restore()
      text(head, 200, y + 108, { size: 54, weight: 700, font: 'cond', color: L.ink || '#fff', spacing: 6 })
      const dotX = W - 70 - cw - 40
      if (clk) {
        steady((c, x2) => text(c, x2, y + 132, { size: 130, weight: 700, font: 'cond', color: accent, align: 'center' }), clk, W - 70, 130, 'cond', 700, 'right')
        // kropka „na żywo wkrótce” pulsuje
        g.save(); g.globalAlpha = 0.5 + 0.5 * Math.sin(t / 300); g.fillStyle = '#e5484d'; g.beginPath(); g.arc(dotX, y + 88, 12, 0, Math.PI * 2); g.fill(); g.restore()
      }
      const nx = foot, a0 = 200 + hw + 60, a1 = (clk ? dotX - 40 : W - 70)
      if (nx && a1 - a0 > 200) { const f = fitLine(nx.toUpperCase(), a1 - a0 - 40, 42, 22, 700, 'cond'); text(f.str, (a0 + a1) / 2, y + 104, { size: f.size, weight: 700, font: 'cond', color: L.ink || '#a9a39b', align: 'center' }) }
      setHalo(prevHalo); setOutline(prevOutline)
      return left
    }
    case 'minimal': {
      cdBackground(L, t, false)
      const line = light ? 'rgba(43,43,43,0.55)' : 'rgba(255,255,255,0.45)'
      g.save(); g.strokeStyle = line; g.lineWidth = 3; g.strokeRect(60, 60, W - 120, H - 120); g.restore()
      const left = countdownLeft()
      text(String((left ? L.title : L.done) || '').toUpperCase(), W / 2, 230, { size: 46, weight: 700, font: 'cond', align: 'center', color: light ? '#2b2b2b' : '#f3e3c8', spacing: 18, shadow: light ? 0 : 14 })
      if (left) drawTimer(L.timer, { cx: W / 2, cy: H / 2 + 10, scale: L.timer === 'plain' ? 1.6 : 1.4, title: '', accent, light })
      const bottom = foot
      if (bottom) { const f = fitLine(bottom.toUpperCase(), W - 400, 48, 28, 700, 'cond'); text(f.str, W / 2, H - 170, { size: f.size, weight: 700, font: 'cond', align: 'center', color: ink, spacing: 6, shadow: light ? 0 : 12 }) }
      logoAt(W / 2 - 34, H - 140, 68, !light)
      return left
    }
    default: {
      // klasyczny: tło, ogłoszenia w środku, zegar u góry (na papierze — z falą)
      cdBackground(L, t)
      const pw = 1240, ph = 698, px = (W - pw) / 2, py = 330
      if (showText) bigText(L.sub, px, py + 200, pw, { size: 140, color: ink, align: 'center', shadowPx: light ? 0 : 20 })
      else annBox(t, px, py, pw, ph)
      if (L.bg === 'paper') topWave()
      return L.timer === 'plain' ? T(W / 2, 196, 0.72, L.bg === 'paper' ? false : light) : T(W / 2, 165, 1, L.bg === 'paper' ? false : light)
    }
  }
}

// Skała: wielki napis z lewej, ogłoszenia w poszarpanym panelu, zegar z kreskami po bokach, stopka.
function rockLayout(L, t, accent, foot, subText) {
  cdBackground(L, t, false)
  const onLight = LIGHT_BG.includes(L.bg), ink = L.ink || (onLight ? cleanInk(L.bg).ink : '#f4ecdf'), soft = L.ink || (onLight ? ink : '#fbe3bd')
  if (!onLight) shade()
  const left = countdownLeft(), ann = L.show !== 'text' && !!carousel(t), lx = 104, lw = 900
  if (L.brand) {
    logoAt(lx + 6, 62, 78)
    roughText(L.brand.toUpperCase(), lx + 118, 124, { size: 50, spacing: 5, color: ink })
    hairline(lx, 176, lw, ink)
  }
  // napis i zegar to jeden blok, wyśrodkowany w pionie pod nazwą
  const head = String((left ? L.title : L.done) || '').toUpperCase(), box = showBig(L), note = !box ? subText : ''
  const fit = titleFit(head, lw, 232, 150, 'poster'), lineH = fit.size * 1.02, titleH = fit.lines.length * lineH
  // zegar tej samej szerokości co napis, blok na wysokości ogłoszenia
  const plain = L.timer === 'plain', clockSize = left && plain ? clockFor(clockStr(left), textWidth(fit.lines, fit.size, 'poster'), 'poster', 400, 170, 290) : 236
  const clockH = left ? clockSize * 0.85 : 0, noteH = note ? 66 : 0, gap = head && left ? 54 : 0
  const top = Math.max(200, (H - titleH - gap - clockH - noteH) / 2)
  fit.lines.forEach((l, i) => roughText(l, lx, top + i * lineH + fit.size * 0.86, { size: fit.size, color: ink }))
  const clockTop = top + titleH + gap, clockColor = accent // kolor zegara z presetu także na jasnym tle (dawniej tam zawsze kolor tekstu)
  if (left) { if (L.timer === 'plain') roughClock(clockStr(left), lx, clockTop + clockH, { size: clockSize, color: clockColor }); else drawTimer(L.timer, { cx: lx + 400, cy: clockTop + 100, scale: 0.95, accent: clockColor, light: onLight }) }
  if (note) { const f = fitLine(note, lw, 46, 28, 600); text(f.str, lx + 4, clockTop + clockH + 68, { size: f.size, weight: 600, color: soft, shadow: onLight ? 0 : 14 }) }
  // ogłoszenia wyśrodkowane po prawej
  if (ann) {
    glassPanel(1066, (H - 446) / 2, 758, 446)
    annBox(t, 1088, (H - 402) / 2, 714, 402, 10)
  } else if (box) {
    const words = wrap(subBig(L), 760, 96, 700, 5, 'cond')
    words.forEach((l, i) => text(l, 1445, (H - (words.length - 1) * 104 * tk()) / 2 + 30 + i * 104 * tk(), { size: 96, weight: 700, font: 'cond', align: 'center', color: ink, shadow: onLight ? 0 : 20 }))
  }
  if (foot) { const up = foot.toUpperCase(); roughText(up, W - 60, H - 44, { size: roughFit(up, 900, 52, 30, 'cond', 2), font: 'cond', weight: 700, align: 'right', color: soft, spacing: 2 }) }
  return left
}
// Dymek: logo kościoła „mówi” — duży dymek z napisem i zegarem, ogłoszenie obok jak druga wiadomość w rozmowie.
function bubbleShape(x, y, w, h, tipX, tipY, baseX) {
  g.beginPath(); g.roundRect(x, y, w, h, 34)
  g.moveTo(baseX + 90, y + h - 2); g.lineTo(tipX, tipY); g.lineTo(baseX, y + h - 2); g.closePath()
}
function chatLayout(L, t, foot, subText) {
  cdBackground(L, t, false)
  const onLight = LIGHT_BG.includes(L.bg), accent = L.accent || '#f6a836', ink = L.ink || cleanInk(L.bg).ink, left = countdownLeft()
  if (!onLight) shade(0.5, 0.6)
  const speech = luminance(accent) > 0.55 ? '#1a1208' : '#fff', ann = L.show !== 'text' && !!carousel(t), box = L.show === 'text' && subText
  const x = 104, y = 150, w = 900, h = 560, cx = x + w / 2
  // duży dymek przy logo
  g.save(); g.translate(cx, y + h / 2); g.rotate(-0.018); g.translate(-cx, -(y + h / 2))
  g.save(); shadow(44, 16); bubbleShape(x, y, w, h, 186, y + h + 92, 210); g.fillStyle = accent; g.fill(); g.restore()
  const head = String((left ? L.title : L.done) || ''), fit = titleFit(head.toUpperCase(), w - 130, 92, 54, 'cond', 700)
  const note = !box ? subText : '', clockStrNow = left ? clockStr(left) : ''
  const clock = left ? clockFor(clockStrNow, w - 130, 'serif', 400, 130, 270) : 0, lineH = fit.size * 1.06
  const inner = fit.lines.length * lineH + (left ? clock * 0.82 + 34 : 0) + (note ? 84 : 0)
  let py = y + (h - inner) / 2
  const prevOutline = setOutline('')
  fit.lines.forEach((l, i) => text(l, cx, py + (i * tk() + 0.82) * lineH, { size: fit.size, weight: 700, font: 'cond', align: 'center', color: speech, spacing: 3 }))
  py += fit.lines.length * lineH
  if (left) { py += 34 + clock * 0.82; steady((c, x2) => text(c, x2, py, { size: clock, weight: 400, font: 'serif', italic: true, align: 'center', color: speech }), clockStrNow, cx, clock, 'serif', 400, 'center', true) }
  if (note) { const f = fitLine(note, w - 130, 40, 26, 600); text(f.str, cx, py + 84, { size: f.size, weight: 600, align: 'center', color: speech }) }
  setOutline(prevOutline)
  g.restore()
  // pod dymkiem: kto mówi i kiedy
  logoAt(98, 838, 132)
  const up = String(L.brand || '').toUpperCase(), low = foot ? foot.toUpperCase() : ''
  if (up) text(up, 270, low ? 898 : 926, { size: 46, weight: 700, font: 'cond', color: ink, spacing: 4, shadow: onLight ? 0 : 14 })
  if (low) { const f = fitLine(low, 760, 40, 26, 700, 'cond'); text(f.str, 270, up ? 952 : 926, { size: f.size, weight: 700, font: 'cond', color: ink, spacing: 2, shadow: onLight ? 0 : 14 }) }
  // druga wiadomość: ogłoszenie albo napis
  if (!ann && !box) return left
  const mw = 730, mh = mw * 9 / 16 + 44, mx = 1100, my = (H - mh) / 2, mcx = mx + mw / 2
  g.save(); g.translate(mcx, my + mh / 2); g.rotate(0.014); g.translate(-mcx, -(my + mh / 2))
  g.save(); shadow(40, 14); bubbleShape(mx, my, mw, mh, mx + mw - 90, my + mh + 70, mx + mw - 230); g.fillStyle = '#fff'; g.fill(); g.restore()
  if (ann) { const prev = setHalo(''); g.save(); rounded(mx + 22, my + 22, mw - 44, mh - 44, 18); g.clip(); drawCarousel(carousel(t), mx + 22, my + 22, mw - 44, mh - 44); g.restore(); setHalo(prev) }
  else withOutline('', () => { const ls = wrap(box, mw - 90, 76, 400, 4, 'display'); ls.forEach((l, i) => text(l, mcx, my + mh / 2 + 26 + (i - (ls.length - 1) / 2) * 88 * tk(), { size: 76, weight: 400, font: 'display', color: '#2b2b2b', align: 'center' })) })
  g.restore()
  return left
}
// Czysty: każde tło ma swoją kompozycję (Krem — podział, Piasek — napis u dołu, Czerń — środek).
function cleanClock(L, x, y, size, color, align: 'left' | 'center' | 'right', onLight) {
  const left = countdownLeft()
  if (!left) return
  const clock = clockStr(left)
  if (L.timer === 'plain') { steady((c, cx) => text(c, cx, y, { size, weight: 400, font: 'display', color, align: 'center', shadow: onLight ? 0 : 26 }), clock, x, size, 'display', 400, align); return }
  const w = 360
  drawTimer(L.timer, { cx: align === 'left' ? x + w : align === 'right' ? x - w : x, cy: y - size * 0.34, scale: 0.9, accent: L.accent || color, light: onLight })
}
function cleanCard(t, x, y, w) { const h = w * 9 / 16, prev = setHalo(''); g.save(); rounded(x, y, w, h, 10); g.clip(); drawCarousel(carousel(t), x, y, w, h); g.restore(); setHalo(prev) }
function cleanLayout(L, t, foot, subText) {
  cdBackground(L, t, false)
  const ink = L.ink || cleanInk(L.bg).ink, accent = L.accent || '#f6a836', onLight = LIGHT_BG.includes(L.bg), left = countdownLeft(), ann = L.show !== 'text' && !!carousel(t)
  if (!onLight && L.bg !== 'czern') shade(0.74, 0.72)
  const head = String((left ? L.title : L.done) || ''), textBox = L.show === 'text' && subText
  // napis i zegar zawsze razem: jeden blok od góry do dołu
  // zegar tej samej szerokości co napis (Same cyfry); inne style zegara mają własny rozmiar
  const sized = (fit, fallback) => (left && L.timer === 'plain' ? clockFor(clockStr(left), textWidth(fit.lines, fit.size, 'display'), 'display', 400, 130, 280) : fallback)
  const block = (x, top, fit, clockSize, align: 'left' | 'center') => {
    fit.lines.forEach((l, i) => text(l, x, top + (i + 0.82) * fit.size * 1.05 * tk(), { size: fit.size, weight: 400, font: 'display', color: ink, align, shadow: onLight ? 0 : 20 }))
    const y = top + (fit.lines.length * fit.size * 1.05 + (left ? clockSize * 0.98 : 0)) * tk()
    if (left) cleanClock(L, x, y, clockSize, accent, align, onLight)
    return y
  }
  const height = (fit, clockSize) => (fit.lines.length * fit.size * 1.05 + (left ? clockSize * 0.98 : 0)) * tk()
  if (L.bg === 'czern') {
    logoAt(W / 2 - 46, 46, 92)
    const line = [foot, L.brand].filter(Boolean).join('   ·   ').toUpperCase()
    if (line) text(line, W / 2, 186, { size: 36, weight: 700, font: 'sans', color: ink, align: 'center' })
    const fit = titleFit(head, 1560, 170, 110, 'display'), clock = ann ? 120 : 250, top = ann ? 214 : 200 + (760 - height(fit, clock)) / 2, y = block(W / 2, top, fit, clock, 'center')
    if (ann) cleanCard(t, W / 2 - 310, Math.max(y + 34, 590), 620)
    else if (subText) text(subText, W / 2, y + 66, { size: 40, weight: 700, font: 'sans', color: ink, align: 'center' })
    return left
  }
  if (L.bg === 'piasek') {
    logoAt(84, 64, 92)
    // napis z zegarem na środku wolnego miejsca (obok ogłoszenia albo całego kadru), informacje na dole
    const lw = ann ? 960 : 1600, cx = ann ? 590 : W / 2, fit = titleFit(head, lw, 170, 110, 'display'), clock = sized(fit, 220), h = height(fit, clock), note = subText && !textBox, y = block(cx, (H - h - (note ? 60 : 0)) / 2 - 20, fit, clock, 'center')
    if (note) text(subText, cx, y + 58, { size: 36, weight: 700, font: 'sans', color: ink, align: 'center' })
    let x = 90
    const row = 1016
    if (foot) { text(foot.toUpperCase(), x, row, { size: 36, weight: 700, font: 'sans', color: accent }); g.save(); g.font = fontStr(700, 36, 'sans'); x += g.measureText(foot.toUpperCase()).width + 34; g.restore() }
    if (foot && L.brand) { g.fillStyle = ink; g.fillRect(x, row - 30, 2, 42); x += 34 }
    if (L.brand) text(L.brand.toUpperCase(), x, row, { size: 36, weight: 700, font: 'sans', color: ink })
    if (ann) cleanCard(t, 1130, (H - 400) / 2, 711)
    return left
  }
  // Krem (i inne tła): z lewej napis z zegarem, z prawej blok z wyśrodkowanym ogłoszeniem
  const lx = 96, lw = 960, block2 = L.bg === 'krem'
  logoAt(lx, 64, 92)
  let px = lx + 130
  if (foot) px += pill(foot, px, 80, ink) + 16
  if (L.brand && px < 760) pill(L.brand, px, 80, ink)
  const fit = titleFit(head, lw, 170, 110, 'display'), clock = sized(fit, 200), noteH = subText && !textBox ? 70 : 0, top = Math.max(180, (H - height(fit, clock) - noteH) / 2), y = block(lx, top, fit, clock, 'left')
  if (subText && !textBox) text(subText, lx + 4, y + 56 * tk(), { size: 38, weight: 700, font: 'sans', italic: true, color: ink })
  if (ann) cleanCard(t, 1180, (H - 382) / 2, 680)
  else if (textBox) { const ls = wrap(subText, 620, 84, 400, 4, 'display'); ls.forEach((l, i) => text(l, 1520, (H - (ls.length - 1) * 96 * tk()) / 2 + 28 + i * 96 * tk(), { size: 84, weight: 400, font: 'display', color: block2 ? '#fbf3e6' : ink, align: 'center' })) }
  return left
}
// Napis wpisany wielkimi literami (domyślne „ZACZYNAMY ZA”) w szeryfie wygląda lepiej zdaniem: „Zaczynamy za”.
const sentence = (s: string) => { s = String(s || '').trim(); return s && s === s.toUpperCase() ? s[0] + s.slice(1).toLowerCase() : s }
export const hexA = (hex: string, a: number) => { const n = parseInt(String(hex || '#2b2b2b').slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})` }
// tło bez linii gór (te dwa układy mają własne miejsce na rysunek albo potrzebują spokoju)
function calmBackground(L, t) {
  if (isClean(L.bg)) { cleanBackground(L.bg, L.layout); return }
  cdBackground(L, t, false)
  if (!LIGHT_BG.includes(L.bg)) shade(0.55, 0.75)
}
// mały napis rozstrzelony wielkimi literami (Manrope)
export const caps = (str: string, x: number, y: number, maxW: number, size: number, color: string, align: 'left' | 'center' | 'right' = 'left', spacing = 0.3, alpha = 1) => {
  const f = fitLine(String(str || '').toUpperCase(), maxW, size, Math.round(size * 0.7), 700, 'sans')
  text(f.str, x, y, { size: f.size, weight: 700, font: 'sans', color, align, spacing: f.size * spacing, alpha })
}
// Łuk: okno jak w kościele — w środku nasze góry rysowane kreską (albo zdjęcie, albo kamera); obok napis i zegar w szeryfie.
function archLayout(L, t, foot, subText) {
  calmBackground(L, t)
  const onLight = LIGHT_BG.includes(L.bg), ink = L.ink || cleanInk(L.bg).ink, accent = L.accent || '#b5653a', left = countdownLeft(), sh = onLight ? 0 : 20
  const ax = 150, ay = 110, aw = 620, ah = 860, r = aw / 2, br = 18
  const arch = () => { g.beginPath(); g.moveTo(ax, ay + ah - br); g.lineTo(ax, ay + r); g.arc(ax + r, ay + r, r, Math.PI, 0); g.lineTo(ax + aw, ay + ah - br); g.arcTo(ax + aw, ay + ah, ax + aw - br, ay + ah, br); g.lineTo(ax + br, ay + ah); g.arcTo(ax, ay + ah, ax, ay + ah - br, br); g.closePath() }
  const id = L.photo || '', it = id && !id.startsWith('@') && mediaSlide(id), im = it?.type === 'image' && img(mediaUrl(it.path))
  g.save(); arch(); g.clip()
  if (im) fit(im, im.naturalWidth, im.naturalHeight, ax, ay, aw, ah, 'cover')
  else if (id === '@camera') drawCamera(ax, ay, aw, ah)
  else {
    // kolor napisów rozjaśniony tłem: przy zielonym — szałwia, przy granatowym — gołębi
    g.fillStyle = CLEAN[L.bg]?.bg || '#fbf3e6'; g.fillRect(ax, ay, aw, ah)
    const gr = g.createLinearGradient(0, ay, 0, ay + ah); gr.addColorStop(0, hexA(ink, 0.16)); gr.addColorStop(1, hexA(ink, 0.58))
    g.fillStyle = gr; g.fillRect(ax, ay, aw, ah)
    sketchLine(L, t, '#fbf3e6', [ax + r + 40, 0.62, ay + ah + 40], '#f6c27a')
  }
  g.restore()
  // obok: kiedy, napis, zegar, kreska, podpis
  const tx = 900, tw = W - tx - 120
  // większe napisy — odstępy rosną razem z nimi (blok trochę wyżej, żeby się zmieścił)
  const vy = (y: number) => 250 + (y - 250) * tk() - (tk() - 1) * 120
  if (foot) caps(foot, tx + 4, vy(250), tw, 26, accent)
  if (left) {
    const title = sentence(L.title)
    if (title) { const f = fitLine(title, tw, 76, 48, 400, 'display', true); text(f.str, tx, vy(380), { size: f.size, weight: 400, font: 'display', italic: true, color: ink, shadow: sh }) }
    if (L.timer === 'plain') { const size = left >= 3600 ? 230 : 300; steady((c, x2) => text(c, x2, vy(650), { size, weight: 400, font: 'display', color: ink, align: 'center', shadow: sh }), clockStr(left), tx, size, 'display', 400) }
    else drawTimer(L.timer, { cx: tx + 330, cy: vy(560), scale: 1, title: '', accent, light: onLight, ink: L.ink })
  } else {
    const ls = wrap(sentence(L.done), tw, 150, 400, 2, 'display')
    ls.forEach((l, i) => text(l, tx, vy(520) + i * 160 * tk(), { size: 150, weight: 400, font: 'display', color: ink, shadow: sh }))
  }
  g.fillStyle = accent; g.fillRect(tx + 4, vy(742), 120, 4)
  if (subText) { const f = fitLine(subText, tw, 34, 24, 700, 'sans'); text(f.str, tx + 4, vy(816), { size: f.size, weight: 700, font: 'sans', color: ink, alpha: 0.85, shadow: sh }) }
  if (L.brand) caps(L.brand, W - 186, 118, 700, 24, ink, 'right')
  logoAt(W - 158, 72, 70)
  return left
}
// Oś czasu: duży zegar na środku, pod nim linia od kwadransa przed startem do startu; kropka idzie razem z czasem.
const SPAN = 15 * 60
const hm = (ms: number) => new Date(ms).toLocaleTimeString('pl', { hour: '2-digit', minute: '2-digit' })
function lineLayout(L, t, foot, subText) {
  calmBackground(L, t)
  const onLight = LIGHT_BG.includes(L.bg), ink = L.ink || cleanInk(L.bg).ink, accent = L.accent || ink, left = countdownLeft(), sh = onLight ? 0 : 20
  const ly = (y: number) => 560 + (y - 560) * tk() // odstępy rosną razem z napisami
  logoAt(90, 80, 70)
  if (L.brand) caps(L.brand, 190, 126, 800, 24, ink)
  if (foot) caps(foot, W - 90, 126, 820, 24, ink, 'right', 0.25)
  if (left) {
    const title = sentence(L.title)
    if (title) { const f = fitLine(title, W - 400, 70, 44, 400, 'display', true); text(f.str, W / 2, ly(340), { size: f.size, weight: 400, font: 'display', italic: true, color: ink, align: 'center', shadow: sh }) }
    if (L.timer === 'plain') { const size = left >= 3600 ? 280 : 350; steady((c, x2) => text(c, x2, ly(660), { size, weight: 400, font: 'display', color: accent, align: 'center', shadow: sh }), clockStr(left), W / 2, size, 'display', 400, 'center') }
    else drawTimer(L.timer, { cx: W / 2, cy: ly(560), scale: 1.3, title: '', accent, light: onLight, ink: L.ink })
  } else {
    const f = fitLine(sentence(L.done), W - 300, 200, 90, 400, 'display'); text(f.str, W / 2, ly(600), { size: f.size, weight: 400, font: 'display', color: ink, align: 'center', shadow: sh })
  }
  // linia: od (start − 15 min) do startu; wcześniej kropka czeka na początku
  const x0 = 260, x1 = W - 260, y = ly(850), start = Date.now() + left * 1000, p = Math.max(0, Math.min(1, 1 - left / SPAN)), dx = x0 + (x1 - x0) * p
  g.fillStyle = hexA(ink, 0.25); g.fillRect(x0, y - 1, x1 - x0, 2)
  g.fillStyle = accent; rounded(x0, y - 3, Math.max(6, dx - x0), 6, 3); g.fill()
  g.beginPath(); g.arc(dx, y, 13, 0, Math.PI * 2); g.fillStyle = CLEAN[L.bg]?.bg || '#fbf7ee'; g.fill(); g.lineWidth = 5; g.strokeStyle = accent; g.stroke()
  const lab = { size: 26, weight: 700, font: 'sans' as const, color: ink, alpha: 0.8, shadow: sh }
  // lewy koniec: „Teraz”; prawy — godzina startu (z dniem, gdy to nie dziś)
  const day = new Date(start).toDateString() === new Date().toDateString() ? '' : new Date(start).toLocaleDateString('pl', { weekday: 'short' }).replace('.', '') + ' '
  text('Teraz', x0, y + 58, lab)
  text(left ? 'start ' + day + hm(start) : 'start', x1, y + 58, { ...lab, align: 'right' })
  if (subText) { const f = fitLine(subText, x1 - x0 - 500, 26, 20, 700, 'sans'); text(f.str, W / 2, y + 58, { ...lab, size: f.size, align: 'center' }) }
  return left
}
const showBig = L => L.show === 'text' && !!L.sub
const subBig = L => fill(L.sub).toUpperCase()

// Miniatura układu z bieżącym wyglądem (do wyboru w Studio), 320×180.
export function layoutThumb(L, layout: string) {
  const c = document.createElement('canvas'); c.width = 320; c.height = 180
  const ctx = c.getContext('2d'); ctx.scale(320 / W, 180 / H)
  const prev = paintOn(ctx, { ...studio.preview, scene: 'countdown' })
  setDemo(true)
  try { drawCountdown({ ...L, layout }, 4000) } catch { /* bez miniatury */ } finally { setDemo(false); paintOn(prev.ctx, prev.look) }
  return c.toDataURL('image/jpeg', 0.82)
}
