// Widok mapy gimbala (stopnie): przybliżanie w miejscu kursora i przesuwanie. Bez Vue — test: tests/electron/test-mapa-gimbala.mjs.
export interface MapView { x0: number, x1: number, y0: number, y1: number }
export const FULL: MapView = { x0: -180, x1: 180, y0: -90, y1: 90 }
export const MIN_SPAN = 8 // ° w poziomie — bliżej punkty i tak nie są dokładniejsze niż gimbal

// odcinek [a, b] przesunięty tak, żeby mieścił się w ±lim
const inside = (a: number, b: number, lim: number): [number, number] => {
  if (b - a >= 2 * lim) return [-lim, lim]
  const d = a < -lim ? -lim - a : b > lim ? lim - b : 0
  return [a + d, b + d]
}
const fit = (x0: number, x1: number, y0: number, y1: number): MapView => {
  const [a, b] = inside(x0, x1, 180), [c, d] = inside(y0, y1, 90)
  return { x0: a, x1: b, y0: c, y1: d }
}
// k > 1 przybliża; punkt „at” zostaje pod kursorem
export function zoomView(v: MapView, k: number, at = { yaw: (v.x0 + v.x1) / 2, pitch: (v.y0 + v.y1) / 2 }): MapView {
  const f = Math.max(1 / k, MIN_SPAN / (v.x1 - v.x0))
  return fit(at.yaw - (at.yaw - v.x0) * f, at.yaw + (v.x1 - at.yaw) * f, at.pitch - (at.pitch - v.y0) * f, at.pitch + (v.y1 - at.pitch) * f)
}
export const panView = (v: MapView, dYaw: number, dPitch: number) => fit(v.x0 + dYaw, v.x1 + dYaw, v.y0 + dPitch, v.y1 + dPitch)
export const sameView = (a: MapView, b: MapView) => Math.abs(a.x0 - b.x0) + Math.abs(a.x1 - b.x1) + Math.abs(a.y0 - b.y0) + Math.abs(a.y1 - b.y1) < 0.01
export const inView = (v: MapView, p: { yaw: number, pitch: number }) => p.yaw >= v.x0 && p.yaw <= v.x1 && p.pitch >= v.y0 && p.pitch <= v.y1
// podziałka: tyle stopni, żeby na mapie było kilka linii
export function gridOf(a: number, b: number) {
  const span = b - a, s = [1, 2, 5, 10, 15, 30, 45].find(n => span / n <= 7) || 45, out: number[] = []
  for (let n = Math.ceil((a + span * 0.01) / s) * s; n < b; n += s) out.push(n || 0)
  return out
}
