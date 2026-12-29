// Wykrywanie osób w osobnym wątku: ONNX Runtime (MIT) na procesorze, jeden wątek — karta graficzna zostaje dla transmisji.
// Obraz nie opuszcza komputera: model i biblioteka są w aplikacji, wątek niczego nie wysyła.
import * as ort from 'onnxruntime-web/wasm'
import { SIDE, TALL, people, sketch, toInput } from './yolox'

let session: Promise<ort.InferenceSession> | null = null
const canvas = new OffscreenCanvas(SIDE, TALL), ctx = canvas.getContext('2d', { willReadFrequently: true })!
const input = new Float32Array(3 * SIDE * TALL)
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
    const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', toInput(px, w, h, input), [1, 3, TALL, SIDE]) })
    const o = out[s.outputNames[0]].data as Float32Array
    postMessage({ id: d.id, people: people(o, px, w, h), sketch: sketch(px, w, h), ms: performance.now() - t })
  } catch (err: any) { postMessage({ id: d.id, error: String(err?.message || err) }) } finally { pic.close() }
}
