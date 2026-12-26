// Worker transmisji: wysyłka klatek do procesu głównego (MessagePort, poza wątkiem rysowania) i — w trybie „Karta
// graficzna” — koder WebCodecs. Koder tutaj, nie na stronie: gotowe kawałki obrazu i zwalnianie kolejki kodera nie czekają,
// aż strona skończy inne zadania (zacięcia interfejsu 100–700 ms zatrzymywały odbiór i kolejka stała na pełnej).
// Strona oddaje najwyżej jeden obraz na takt razem z liczbą terminów, które ma pokryć (slots). Worker trzyma ostatni obraz
// i „dług” terminów: koduje go tyle razy, ile terminów zostało, gdy koder ma miejsce (kolejka < MAXQ). Powtórzenia to
// klony tej samej klatki — bez kopiowania płótna. Dawniej każde powtórzenie było nową kopią płótna 1080p, a gdy koder
// nie nadążał (film na scenie Media), strona robiła ich 180/s zamiast 60 — dodatkowa praca karty, przez którą koder
// zwalniał jeszcze bardziej (w transmisji 20–40 kl./s zamiast 60).
let port: MessagePort | null = null
let enc: VideoEncoder | null = null, fps = 30, maxQ = 3, needKey = true, encoded = 0, warm = false
// przed pierwszym kawałkiem koder się rozgrzewa (~0,3 s) — wtedy większy zapas kolejki
const lim = () => (warm ? maxQ : Math.max(8, fps / 2))
let latest: VideoFrame | null = null, debt = 0, fresh = false
let delay = 0 // test: sztuczne opóźnienie kodera (jak Media Foundation na NVIDIA ~300 ms) — w transmisji zawsze 0
// telemetria (zerowana co raport)
let chunks = 0, qMax = 0, latSum = 0, latMax = 0, latN = 0, replaced = 0
const sentAt = new Map<number, number>()
const post = (m: any) => (self as any).postMessage(m)

function encodeNow(frame: VideoFrame) {
  const ts = Math.round(encoded * 1e6 / fps) // czas w strumieniu = numer klatki (FFmpeg liczy tak samo)
  const vf = new VideoFrame(frame, { timestamp: ts }) // klon — źródło zostaje na kolejne powtórzenia
  const k = needKey || encoded % (fps * 2) === 0
  needKey = false
  sentAt.set(ts, performance.now())
  enc!.encode(vf, { keyFrame: k })
  vf.close()
  encoded++
  qMax = Math.max(qMax, enc!.encodeQueueSize)
}
function pump() {
  while (latest && debt > 0 && enc && enc.state === 'configured' && enc.encodeQueueSize < lim()) { encodeNow(latest); debt--; fresh = false }
}
function stop() {
  if (latest) { latest.close(); latest = null }
  debt = 0; fresh = false
  try { enc?.close() } catch { /* zamknięty */ }
  enc = null; sentAt.clear()
}

self.onmessage = (e: MessageEvent) => {
  const d = e.data
  if (d?.port) { port = d.port; return }
  if (d instanceof Uint8Array) { // surowa klatka do FFmpeg — dalej i z powrotem do puli strony
    try { port?.postMessage(d) } catch { /* zamknięty */ }
    post(d)
    return
  }
  if (d?.cmd === 'start') {
    stop()
    fps = d.fps; maxQ = d.maxQ || 3; needKey = true; encoded = 0; warm = false; delay = +d.delay || 0; debt = 0; fresh = false
    enc = new VideoEncoder({
      output: chunk => {
        const b = new Uint8Array(chunk.byteLength); chunk.copyTo(b)
        const ts = chunk.timestamp
        const done = () => {
          try { port?.postMessage(b) } catch { /* zamknięty */ }
          chunks++; warm = true; post({ chunk: 1 })
          const at = sentAt.get(ts)
          if (at != null) { const l = performance.now() - at; latSum += l; latN++; latMax = Math.max(latMax, l); sentAt.delete(ts) }
          if (sentAt.size > 300) sentAt.clear()
        }
        if (delay) setTimeout(done, delay); else done()
      },
      error: err => post({ error: String((err as any)?.message || err) }),
    })
    enc.addEventListener('dequeue', pump)
    try { enc.configure(d.config) } catch (err) { post({ error: String((err as any)?.message || err) }) }
    return
  }
  if (d?.cmd === 'frame') {
    const frame = d.frame as VideoFrame, k = Math.max(1, d.slots | 0)
    if (!enc || enc.state !== 'configured') { frame.close(); post({ owe: k }); return }
    // nowszy obraz zastępuje poprzedni; terminy się sumują (poprzedni, jeszcze niezakodowany ani razu — „podmieniony”)
    if (latest) { if (fresh) replaced++; latest.close() }
    latest = frame; fresh = true; debt += k
    pump()
    return
  }
  if (d?.cmd === 'config') { try { enc?.configure(d.config); needKey = true } catch (err) { post({ error: String((err as any)?.message || err) }) } return }
  if (d?.cmd === 'key') { needKey = true; return }
  if (d?.cmd === 'stop') { stop(); return }
  if (d?.cmd === 'stats') {
    post({ stats: { chunks, qMax, q: (enc?.encodeQueueSize || 0) + debt, lat: latN ? latSum / latN : 0, latMax, replaced } })
    chunks = 0; qMax = enc?.encodeQueueSize || 0; latSum = 0; latN = 0; latMax = 0; replaced = 0
  }
}
