// Wykrywanie osób na klatce (people.worker.ts). Model wczytuje się przy pierwszym użyciu, a po minucie bez pracy wątek
// się zamyka i oddaje pamięć. Klatki idą po kolei — przy kilku gimbalach wykrywanie jest rzadsze, a nie cięższe.
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import modelUrl from '@/assets/model/yolox_nano.onnx?url'
import type { Box, Person } from '../gimbal/followCore'
import { SIDE, TALL } from './yolox'

export interface Seen { people: Person[], win: Box | null, sketch: Float32Array, ms: number } // win — przeszukany wycinek (null — cały obraz)
let worker: Worker | null = null, idle = 0, next = 1
const waiting = new Map<number, { ok: (s: Seen) => void, no: (e: Error) => void }>()
function close(why = 'wykrywanie zamknięte') {
  worker?.terminate(); worker = null; clearTimeout(idle)
  for (const w of waiting.values()) w.no(new Error(why))
  waiting.clear()
}
function open() {
  if (worker) return worker
  worker = new Worker(new URL('./people.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data: d }) => {
    if (d.failed) return close(d.failed)
    const w = waiting.get(d.id); if (!w) return
    waiting.delete(d.id)
    if (d.error) w.no(new Error(d.error)); else w.ok(d)
  }
  worker.onerror = e => close(e.message || 'wątek wykrywania nie działa')
  const abs = (u: string) => new URL(u, location.href).href
  worker.postMessage({ wasm: abs(wasmUrl), model: abs(modelUrl) })
  return worker
}
// tile — część obrazu z tą kamerą (cały kadr albo okienko multiview); key — która kamera; near — gdzie jest śledzona osoba (szuka tylko wokół niej)
export async function findPeople(v: HTMLVideoElement, tile = { x: 0, y: 0, s: 1 }, key = '', near: Box | null = null): Promise<Seen> {
  const w = v.videoWidth, h = v.videoHeight
  const pic = await createImageBitmap(v, Math.round(tile.x * w), Math.round(tile.y * h), Math.round(tile.s * w), Math.round(tile.s * h), { resizeWidth: SIDE, resizeHeight: Math.min(TALL, Math.round(SIDE * h / w)), resizeQuality: 'medium' })
  const to = open(), id = next++
  clearTimeout(idle); idle = window.setTimeout(() => close(), 60000)
  return new Promise((ok, no) => { waiting.set(id, { ok, no }); to.postMessage({ id, pic, key, near }, [pic]) })
}
