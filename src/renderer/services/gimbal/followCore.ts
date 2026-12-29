// Podążanie gimbala za osobą — same obliczenia (bez gimbala, obrazu i zegara): kto na obrazie jest „naszą” osobą (Target)
// i z jaką prędkością ma jechać kamera (Pilot). Czas zawsze podaje wywołujący, więc testy liczą to bez urządzeń.
// Współrzędne osoby: ułamki kadru kamery (0–1), x w prawo, y w dół. Prędkości i kąty: stopnie, w prawo i w górę dodatnie.

export interface Person { x: number, y: number, w: number, h: number, score: number, look: ArrayLike<number> } // x, y — lewy górny róg; look — barwy ubrania (rozkład, suma 1)
export interface Box { x: number, y: number, w: number, h: number }

// podobieństwo ubrania 0–1 (współczynnik Bhattacharyya)
export function alike(a: ArrayLike<number>, b: ArrayLike<number>) { let s = 0; for (let i = 0; i < a.length; i++) s += Math.sqrt(a[i] * b[i]); return s }
const cx = (b: Box) => b.x + b.w / 2

/* ---------- kto jest naszą osobą ---------- */
// Osoba musi być blisko miejsca, w którym ją ostatnio widzieliśmy, podobnej wielkości i w podobnym ubraniu. Gdy pasują dwie
// osoby naraz (mijają się) i nie da się ich odróżnić — nie zgadujemy: kamera czeka, a potem podążanie się kończy.
export const LOST_MS = 2500 // tyle bez osoby — koniec
const LOOK_MIN = 0.72, SIZE_MAX = 1.8, MARGIN = 0.12
export class Target {
  box: Box
  look: Float32Array
  seen: number // kiedy ostatnio widziana (ms)
  constructor(p: Person, at: number) { this.box = { x: p.x, y: p.y, w: p.w, h: p.h }; this.look = Float32Array.from(p.look); this.seen = at }
  // shift — o ile kadru obraz przesunął się od ostatniej klatki przez ruch kamery
  find(people: Person[], at: number, shift = { x: 0, y: 0 }): Person | null {
    const b = this.box, x0 = cx(b) + shift.x, y0 = b.y + shift.y
    // ile osoba mogła przejść: pół swojej szerokości i dalej z każdą chwilą, gdy jej nie widać (najwyżej 0,3 kadru)
    const reach = Math.min(0.3, 0.05 + b.w * 0.5 + (at - this.seen) / 1000 * 0.15)
    const fits = people.map(p => {
      const like = alike(p.look, this.look), size = Math.max(p.h / b.h, b.h / p.h)
      const d = Math.hypot(cx(p) - x0, (p.y - y0) * 0.6) / reach
      return { p, ok: d <= 1 && size <= SIZE_MAX && like >= LOOK_MIN, cost: d * 0.5 + (1 - like) * 1.5 + (size - 1) * 0.3 }
    }).filter(f => f.ok).sort((a, c) => a.cost - c.cost)
    if (!fits.length || (fits.length > 1 && fits[1].cost - fits[0].cost < MARGIN)) return null
    const p = fits[0].p
    this.box = { x: p.x, y: p.y, w: p.w, h: p.h }; this.seen = at
    // wygląd uczy się powoli (zmiana światła, obrót) i tylko z pewnego dopasowania, gdy obok nikogo nie ma
    if (fits.length === 1 && alike(p.look, this.look) > 0.85) for (let i = 0; i < this.look.length; i++) this.look[i] += (p.look[i] - this.look[i]) * 0.05
    return p
  }
}
// kogo kliknięto: najmniejsza ramka pod kursorem, a bez trafienia — najbliższa osoba tuż obok
export function personAt(people: Person[], x: number, y: number): Person | null {
  const hit = people.filter(p => x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h).sort((a, b) => a.w * a.h - b.w * b.h)[0]
  if (hit) return hit
  const near = people.map(p => ({ p, d: Math.hypot(Math.max(p.x - x, 0, x - p.x - p.w), Math.max(p.y - y, 0, y - p.y - p.h)) })).sort((a, b) => a.d - b.d)[0]
  return near && near.d < 0.04 ? near.p : null
}

/* ---------- z jaką prędkością jechać ---------- */
// Obraz jest spóźniony (latency), więc widać osobę tam, gdzie była, i kamerę sprzed ułamka sekundy. Pilot pamięta własne
// prędkości, liczy z nich, gdzie kamera patrzyła w chwili klatki, i dodaje ruch, który już zleciła — inaczej przejeżdżałby cel.
// fov — kąt widzenia kadru w poziomie; aplikacja go nie zna (zoom), wybiera go operator. Gdy jest wyraźnie za duży, kamera
// zaczyna się kołysać — Pilot to widzi i sam łagodnieje (calm).
export const LATENCY = 250 // ms: kamera → ATEM → USB → okno (szacunek, bez prawdziwej kamery niezmierzone)
const START = 0.09, STOP = 0.03 // martwa strefa: rusza, gdy osoba odejdzie od środka o 9% kadru, staje przy 3%
const HOLD_MS = 450 // tyle bez nowego pomiaru jedzie dalej, potem hamuje
export class Pilot {
  fov: number; latency: number; head: number
  calm = 1
  v = { yaw: 0, pitch: 0 } // zlecona prędkość °/s
  private log: { t: number, yaw: number, pitch: number }[] = [] // kąt kamery z naszych poleceń (°) w czasie
  private aim = { yaw: 0, pitch: 0 }
  private last = 0
  private goal: { t: number, yaw: number, pitch: number, vy: number, vp: number } | null = null // gdzie jest osoba (° w tym samym układzie)
  private go = { yaw: false, pitch: false }
  private side = 0; private flips: number[] = []
  private at = -1e9
  // head — wysokość czubka głowy w kadrze, którą trzyma (z chwili wskazania; kadr nie skacze po kliknięciu)
  constructor(fov: number, head = 0.2, latency = LATENCY) { this.fov = fov; this.latency = latency; this.head = Math.max(0.1, Math.min(0.45, head)) }
  get vfov() { return this.fov * 9 / 16 }
  get vmax() { return Math.max(4, Math.min(25, this.fov * 0.6)) }
  get travel() { return { ...this.aim } } // ile kamera przejechała od początku (°)
  private aimAt(t: number) {
    const l = this.log
    if (!l.length || t >= l[l.length - 1].t) return { ...this.aim }
    for (let i = l.length - 1; i > 0; i--) if (l[i - 1].t <= t) { const k = (t - l[i - 1].t) / (l[i].t - l[i - 1].t || 1); return { yaw: l[i - 1].yaw + (l[i].yaw - l[i - 1].yaw) * k, pitch: l[i - 1].pitch + (l[i].pitch - l[i - 1].pitch) * k } }
    return { yaw: l[0].yaw, pitch: l[0].pitch }
  }
  // o ile kadru przesunął się obraz między dwiema klatkami przez ruch kamery
  shift(from: number, to: number) { const a = this.aimAt(from - this.latency), b = this.aimAt(to - this.latency); return { x: -(b.yaw - a.yaw) / this.fov, y: (b.pitch - a.pitch) / this.vfov } }
  // t — kiedy klatka dotarła do okna
  measure(t: number, b: Box) {
    const ex = cx(b) - 0.5, ey = b.y - this.head, shot = t - this.latency, c = this.aimAt(shot)
    const yaw = c.yaw + ex * this.fov, pitch = c.pitch - ey * this.vfov, g = this.goal, dt = g ? (shot - g.t) / 1000 : 0
    if (!g || dt > 1.5) this.goal = { t: shot, yaw, pitch, vy: 0, vp: 0 }
    else if (dt > 0) {
      const lim = this.vmax, cap = (v: number) => Math.max(-lim, Math.min(lim, v)), k = Math.min(1, dt / 0.6)
      const py = g.yaw + g.vy * dt, pp = g.pitch + g.vp * dt
      this.goal = { t: shot, yaw: py + (yaw - py) * 0.6, pitch: pp + (pitch - pp) * 0.5, vy: cap(g.vy + (yaw - py) / dt * 0.35 * k), vp: cap(g.vp + (pitch - pp) / dt * 0.2 * k) }
    }
    this.at = t
    // kołysanie: osoba na zmianę po lewej i po prawej, za każdym razem poza martwą strefą
    const s = Math.abs(ex) > START ? Math.sign(ex) : 0
    if (s && s !== this.side) { if (this.side) this.flips.push(t); this.side = s }
    this.flips = this.flips.filter(x => t - x < 6000)
    if (this.flips.length >= 3) { this.calm = Math.max(0.15, this.calm * 0.55); this.flips = [] }
  }
  // co 100 ms: następna prędkość; bez świeżego pomiaru hamuje do zera
  step(now: number) {
    const dt = this.last ? Math.min(0.3, (now - this.last) / 1000) : 0.1
    this.last = now
    this.aim.yaw += this.v.yaw * dt; this.aim.pitch += this.v.pitch * dt
    this.log.push({ t: now, ...this.aim }); if (this.log.length > 30) this.log.shift()
    const g = this.goal, fresh = !!g && now - this.at < HOLD_MS
    const axis = (key: 'yaw' | 'pitch', pos: number, gv: number, span: number) => {
      const err = fresh ? pos + gv * Math.min(0.6, (now - g!.t) / 1000) * 0.7 - this.aim[key] : 0, off = Math.abs(err) / span
      if (off > START) this.go[key] = true
      else if (off < STOP && Math.abs(gv) < span * 0.05) this.go[key] = false
      const lim = key === 'yaw' ? this.vmax : this.vmax * 0.6
      const want = fresh && this.go[key] ? Math.max(-lim, Math.min(lim, (err * 1.3 + gv * 0.7) * this.calm)) : 0
      const most = this.fov * 0.8 * dt // największa zmiana prędkości w kroku — bez szarpnięć
      let v = this.v[key] + Math.max(-most, Math.min(most, want - this.v[key]))
      if (!want && Math.abs(v) < 0.3) v = 0
      this.v[key] = v
    }
    axis('yaw', g?.yaw ?? 0, g?.vy ?? 0, this.fov); axis('pitch', g?.pitch ?? 0, g?.vp ?? 0, this.vfov)
    return { ...this.v }
  }
}

// Zajętość całego procesora (%), średnia z ok. 10 s — transmisja ma pierwszeństwo przed podążaniem.
// slow: od 85% rozpoznaje dwa razy rzadziej (koniec poniżej 78%); over: mimo zwolnienia przez 8 s wciąż od 93% — kamera ma stanąć (koniec poniżej 88%).
export class Load {
  avg = 0; slow = false; over = false
  private log: { at: number, v: number }[] = []
  private since = 0
  // at — chwila odczytu; ten sam odczyt drugi raz się nie liczy
  add(at: number, v: number) {
    const last = this.log.at(-1)
    if (last && at <= last.at) return
    if (last && at - last.at > 15000) { this.log = []; this.slow = this.over = false } // dawno nie mierzone
    this.log.push({ at, v }); this.log = this.log.filter(x => at - x.at < 10000)
    this.avg = Math.round(this.log.reduce((n, x) => n + x.v, 0) / this.log.length)
    if (this.log.length < 3) return
    if (!this.slow && this.avg >= 85) { this.slow = true; this.since = at }
    if (this.slow && !this.over && at - this.since >= 8000 && this.avg >= 93) this.over = true
    if (this.over && this.avg < 88) { this.over = false; this.since = at }
    if (this.slow && this.avg < 78) this.slow = false
  }
}
