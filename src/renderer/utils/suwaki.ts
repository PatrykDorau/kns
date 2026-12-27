// Suwaki: wypełniona część ścieżki. CSS w Chromium nie zna jej długości, więc każdy <input type="range"> dostaje --od i --do
// (w procentach). Zakres przechodzący przez zero (np. wzmocnienie −24…24) wypełnia się od zera, a nie od lewej.
// Wartość ustawiana z kodu (Vue) nie wywołuje zdarzenia „input”, dlatego przechwytujemy też samo przypisanie .value.
const paint = (el: HTMLInputElement) => {
  const min = +(el.min || 0), max = +(el.max || 100), span = max - min || 1
  const at = (v: number) => Math.max(0, Math.min(100, (v - min) / span * 100)), zero = min < 0 && max > 0 ? at(0) : 0, now = at(+el.value)
  el.style.setProperty('--od', Math.min(zero, now) + '%'); el.style.setProperty('--do', Math.max(zero, now) + '%')
}
export function initRanges() {
  const own = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!
  Object.defineProperty(HTMLInputElement.prototype, 'value', { ...own, set(v) { own.set!.call(this, v); if (this.type === 'range') paint(this) } })
  addEventListener('input', e => { const t = e.target as HTMLInputElement; if (t?.type === 'range') paint(t) }, true)
}
