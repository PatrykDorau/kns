// Wspólna oś czasu obrazu i dźwięku dla FFmpeg (tryb studia). FFmpeg liczy każde wejście od zera, od jego pierwszej paczki,
// a dźwięk otwiera dopiero po rozpoznaniu obrazu (0,5 MB) — dźwięk wychodził przez to o 0,6–0,7 s za wcześnie, za każdym razem
// o inną wartość (zmierzone: tests/electron/test-synchro.mjs). Tutaj:
//   początek obrazu — z chwil przyjścia klatek (najmniejsze opóźnienie z pierwszej sekundy: koder na starcie się rozgrzewa);
//   dźwięk — od tej samej chwili; czas liczą próbki, a nie zegar przyjścia paczki;
//   potem — zegar karty dźwiękowej idzie odrobinę inaczej niż komputera: różnica znika po kilka próbek na paczkę (niesłyszalne),
//   a dziura po zatkaniu albo zmiana przesunięcia przez operatora — od razu ciszą albo pominięciem.
// Bez zależności — test: node tests/electron/test-avsync.cjs
export const RATE = 48000, FRAME = 4 // stereo, 16 bitów
const START_MS = 800 // tyle patrzymy na klatki przed ustaleniem początku
const SOFT = 12, HARD = 150, BEND = 4 // ms: od ilu łagodnie, od ilu od razu; próbki na paczkę
const WIN_MS = 2000
// stała różnica dróg w aplikacji: obraz (rysowanie, koder) dociera tu o tyle później niż dźwięk z tej samej chwili
export const PATH_MS = 32 // zmierzone test-synchro.mjs; po tym oba kodery wychodzą w granicy jednej-dwóch klatek

const msOf = (b: Buffer) => b.length / FRAME / RATE * 1000
const bytesOf = (ms: number) => Math.max(0, Math.round(ms / 1000 * RATE)) * FRAME

export class AvSync {
  origin: number | null = null // chwila (ms) odpowiadająca zeru na osi FFmpeg
  sent = 0 // ms dźwięku oddane do FFmpeg
  private first = 0; private frames = 0; private lead = Infinity
  private queue: { b: Buffer, at: number }[] = []
  private win = -Infinity; private winAt = 0; private bend = 0; private exact = true
  // ahead — o ile ms przyspieszyć cały dźwięk względem obrazu (gdy sam przychodzi spóźniony)
  constructor(private fps: number, private out: (b: Buffer) => void, private ahead = 0) {}

  setAhead(ms: number) { ms = Math.max(0, +ms || 0); if (ms !== this.ahead) { this.ahead = ms; this.exact = true } }

  video(now: number) {
    if (this.origin != null) return
    this.first ||= now
    this.lead = Math.min(this.lead, now - this.frames * 1000 / this.fps)
    this.frames++
    if (now - this.first < START_MS) return
    this.origin = Math.max(this.lead, this.first - 1000) - PATH_MS
    // kolejka jest ciągła: jej prawdziwy początek wyznacza paczka, która przyszła najmniej spóźniona
    let len = 0, start = Infinity
    for (const p of this.queue) { len += msOf(p.b); start = Math.min(start, p.at - len) }
    for (const p of this.queue) { start += msOf(p.b); this.feed(p.b, start) }
    this.queue = []
  }
  audio(b: Buffer, now: number) {
    if (this.origin != null) { this.feed(b, now); return }
    this.queue.push({ b, at: now })
    if (this.queue.length > 400) this.queue.shift()
  }
  private feed(b: Buffer, at: number) {
    const err = this.sent - (at - msOf(b) - this.origin! - this.ahead) // > 0: na osi jest już o tyle za dużo dźwięku
    if (this.exact) { this.exact = false; this.bend = 0; this.reset(at); this.fix(b, err); return }
    // paczki bywają spóźnione (zajęty komputer), nigdy za wczesne — prawdę mówi największa różnica z ostatnich 2 s
    this.win = Math.max(this.win, err); this.winAt ||= at
    if (at - this.winAt >= WIN_MS) {
      const e = this.win
      this.reset(at)
      if (Math.abs(e) > HARD) { this.bend = 0; this.fix(b, e); return }
      this.bend = e > SOFT ? -BEND : e < -SOFT ? BEND : 0
    }
    this.push(this.bend ? stretch(b, this.bend) : b)
  }
  private reset(at: number) { this.win = -Infinity; this.winAt = at }
  private fix(b: Buffer, err: number) {
    if (err < 0) { this.push(Buffer.alloc(bytesOf(Math.min(-err, 20000)))); this.push(b); return }
    const cut = bytesOf(err)
    if (cut >= b.length) { this.exact = true; return } // za dużo — ta paczka przepada, następna sprawdza dalej
    this.push(cut ? b.subarray(cut) : b)
  }
  private push(b: Buffer) { if (b.length) { this.sent += msOf(b); this.out(b) } }
}

// paczka dłuższa albo krótsza o kilka próbek (interpolacja) — bez trzasku na łączeniu
export function stretch(b: Buffer, by: number) {
  const n = b.length / FRAME, m = n + by
  if (n < 64) return b
  const o = Buffer.allocUnsafe(m * FRAME)
  for (let i = 0; i < m; i++) {
    const p = i * (n - 1) / (m - 1), k = Math.min(n - 2, Math.floor(p)), f = p - k
    for (let c = 0; c < 2; c++) { const x = b.readInt16LE((k * 2 + c) * 2), y = b.readInt16LE(((k + 1) * 2 + c) * 2); o.writeInt16LE(Math.round(x + (y - x) * f), (i * 2 + c) * 2) }
  }
  return o
}
