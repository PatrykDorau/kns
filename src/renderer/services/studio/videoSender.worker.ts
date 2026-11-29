// Worker transmisji: wysyłka klatek do procesu głównego (MessagePort, poza wątkiem rysowania) i — w trybie „Karta
// graficzna” — koder WebCodecs. Koder tutaj, nie na stronie: gotowe kawałki obrazu i zwalnianie kolejki kodera nie czekają,
// aż strona skończy inne zadania (zacięcia interfejsu 100–700 ms zatrzymywały odbiór i kolejka stała na pełnej).
// Gdy koder ma w kolejce MAXQ klatek, nie dokładamy: czeka tylko najnowsza (starsza odpada — „do nadrobienia” powtórzeniem
// w pętli studia, żeby liczba klatek dalej zgadzała się z czasem).
let port: MessagePort | null = null
let enc: VideoEncoder | null = null, fps = 30, maxQ = 3, needKey = true, encoded = 0, warm = false
// przed pierwszym kawałkiem koder się rozgrzewa (~0,3 s) — wtedy większy zapas kolejki
const lim = () => (warm ? maxQ : Math.max(8, fps / 2))
let pending: { frame: VideoFrame, key: boolean } | null = null
let delay = 0 // test: sztuczne opóźnienie kodera (jak Media Foundation na NVIDIA ~300 ms) — w transmisji zawsze 0
// telemetria (zerowana co raport)
let chunks = 0, qMax = 0, latSum = 0, latMax = 0, latN = 0, replaced = 0
const sentAt = new Map<number, number>()
const post = (m: any) => (self as any).postMessage(m)

function encodeNow(frame: VideoFrame, key: boolean) {
  const ts = Math.round(encoded * 1e6 / fps) // czas w strumieniu = numer klatki (FFmpeg liczy tak samo)
  const vf = new VideoFrame(frame, { timestamp: ts })
  frame.close()
  const k = key || needKey || encoded % (fps * 2) === 0
  needKey = false
  sentAt.set(ts, performance.now())
  enc!.encode(vf, { keyFrame: k })
  vf.close()
  encoded++
  qMax = Math.max(qMax, enc!.encodeQueueSize)
}
function pump() {
  if (pending && enc && enc.state === 'configured' && enc.encodeQueueSize < lim()) { const p = pending; pending = null; encodeNow(p.frame, p.key) }
}
function stop() {
  if (pending) { pending.frame.close(); pending = null }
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
    fps = d.fps; maxQ = d.maxQ || 3; needKey = true; encoded = 0; warm = false; delay = +d.delay || 0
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
    const frame = d.frame as VideoFrame
    if (!enc || enc.state !== 'configured') { frame.close(); post({ owe: 1 }); return }
    if (enc.encodeQueueSize >= lim()) {
      // kolejka pełna: czeka tylko najnowsza klatka
      if (pending) { pending.frame.close(); replaced++; post({ owe: 1 }) }
      pending = { frame, key: d.key || !!pending?.key }
      return
    }
    pump()
    encodeNow(frame, !!d.key)
    return
  }
  if (d?.cmd === 'key') { needKey = true; return }
  if (d?.cmd === 'stop') { stop(); return }
  if (d?.cmd === 'stats') {
    post({ stats: { chunks, qMax, q: (enc?.encodeQueueSize || 0) + (pending ? 1 : 0), lat: latN ? latSum / latN : 0, latMax, replaced } })
    chunks = 0; qMax = enc?.encodeQueueSize || 0; latSum = 0; latN = 0; latMax = 0; replaced = 0
  }
}
