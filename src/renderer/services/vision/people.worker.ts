// Wykrywanie osób w osobnym wątku: ONNX Runtime (MIT) na procesorze, jeden wątek — karta graficzna zostaje dla transmisji.
// Obraz nie opuszcza komputera: model i biblioteka są w aplikacji, wątek niczego nie wysyła.
import * as ort from 'onnxruntime-web/wasm'
import type { Person } from '../gimbal/followCore'
import { SIDE, SIDE2, TALL, TALL2, around, covers, people, same, sketch, toInput, type Win } from './yolox'

let session: Promise<ort.InferenceSession> | null = null
const canvas = new OffscreenCanvas(SIDE, TALL), ctx = canvas.getContext('2d', { willReadFrequently: true })!
const small = new OffscreenCanvas(SIDE2, TALL2), ctx2 = small.getContext('2d', { willReadFrequently: true })!
const input = new Float32Array(3 * SIDE * TALL), input2 = new Float32Array(3 * SIDE2 * TALL2)
// ostatni wynik każdej kamery: gdy obraz stoi, nie ma czego liczyć drugi raz (najwyżej przez 1,5 s).
// Szukanie wokół miejsca korzysta z niego tylko wtedy, gdy ktoś tam jest — inaczej liczy, bo z bliska model może osobę zobaczyć.
const last = new Map<string, { at: number, sketch: Float32Array, people: Person[], win: Win | null }>()
const bytes = async (url: string) => { const r = await fetch(url); if (!r.ok && r.status) throw new Error('brak pliku ' + url); return r.arrayBuffer() }
async function start(wasm: string, model: string) {
  ort.env.wasm.numThreads = 1; ort.env.wasm.proxy = false; ort.env.logLevel = 'error'
  const [w, m] = await Promise.all([bytes(wasm), bytes(model)])
  ort.env.wasm.wasmBinary = w
  return ort.InferenceSession.create(new Uint8Array(m), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' })
}
self.onmessage = async (e: MessageEvent) => {
  const d = e.data
  if (d.wasm) { session = start(d.wasm, d.model); session.then(() => postMessage({ ready: true }), err => postMessage({ failed: String(err?.message || err) })); return }
  const pic: ImageBitmap = d.pic
  try {
    const s = await session!, t = performance.now(), w = pic.width, h = pic.height
    ctx.drawImage(pic, 0, 0)
    const px = ctx.getImageData(0, 0, w, h).data
    const now = sketch(px, w, h), old = last.get(d.key), rel = (v: Win | null) => (v ? { x: v.x / w, y: v.y / h, w: v.w / w, h: v.h / h } : null)
    if (old && t - old.at < 1500 && (d.near ? covers(old.people, d.near) : !old.win) && same(old.sketch, now)) { postMessage({ id: d.id, people: old.people, win: rel(old.win), sketch: now, ms: performance.now() - t }); return }
    const win = d.near ? around(d.near, w, h) : null
    let feed: ort.Tensor
    if (win) {
      const th = Math.min(TALL2, Math.round(SIDE2 * h / w))
      ctx2.drawImage(canvas, win.x, win.y, win.w, win.h, 0, 0, SIDE2, th)
      feed = new ort.Tensor('float32', toInput(ctx2.getImageData(0, 0, SIDE2, th).data, SIDE2, th, SIDE2, TALL2, input2), [1, 3, TALL2, SIDE2])
    } else feed = new ort.Tensor('float32', toInput(px, w, h, SIDE, TALL, input), [1, 3, TALL, SIDE])
    const out = await s.run({ [s.inputNames[0]]: feed }), found = people(out[s.outputNames[0]].data as Float32Array, px, w, h, win)
    last.set(d.key, { at: t, sketch: now, people: found, win })
    postMessage({ id: d.id, people: found, win: rel(win), sketch: now, ms: performance.now() - t })
  } catch (err: any) { postMessage({ id: d.id, error: String(err?.message || err) }) } finally { pic.close() }
}
