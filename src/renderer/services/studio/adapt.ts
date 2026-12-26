// Słaby internet w trakcie transmisji: gdy obraz czeka na wysłanie, przepływność spada (lepiej trochę mniej ostro niż z przerwami),
// a gdy łącze przez dwie minuty nadąża — wraca krokami do ustawionej. Działa z koderem natywnym i kartą przez przeglądarkę.
import { reactive } from 'vue'
import { api } from '@/stores'
import { setBitrate } from './encoder'
import { liveLog } from './liveLog'

const LOW_S = 3, OK_S = 0.7, BAD_FOR = 4, PAUSE = 20, GOOD_FOR = 120
export const FLOOR = 1500
let bad = 0, good = 0, changedAt = -1e9, last = 0
export const adapt = reactive({
  now: 0,
  reset(kbps: number) { adapt.now = kbps; bad = good = 0; changedAt = -1e9; last = 0 },
  // raz na sekundę: ile sekund obrazu czeka na wysłanie
  step(backlog: number, target: number, encoder: string, t = performance.now() / 1000) {
    if (!['native', 'gpu'].includes(encoder) || t - last < 0.8) return
    last = t
    bad = backlog > LOW_S ? bad + 1 : 0
    good = backlog < OK_S ? good + 1 : 0
    if (t - changedAt < PAUSE) return
    let next = adapt.now || target
    if (bad >= BAD_FOR) next = Math.max(FLOOR, Math.round(next * 0.65 / 100) * 100)
    else if (good >= GOOD_FOR && next < target) next = Math.min(target, Math.round(next * 1.25 / 100) * 100)
    if (next === adapt.now) return
    if (next < adapt.now) liveLog.lowered++
    adapt.now = next; changedAt = t; bad = good = 0
    setBitrate(next); api.streamKbps?.(next)
  },
})
