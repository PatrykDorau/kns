import { reactive } from 'vue'

// Start transmisji o zaplanowanej godzinie (okno „Rozpocznij transmisję”). Stan jest poza komponentami,
// żeby odliczanie trwało także po zamknięciu okna i zwinięciu nagłówka.
export const planned = reactive({ at: 0, now: Date.now() })
let timer = 0, tick = 0

export function planStart(at: number, run: () => void) {
  cancelStart()
  planned.at = at; planned.now = Date.now()
  tick = window.setInterval(() => { planned.now = Date.now() }, 1000)
  timer = window.setTimeout(() => { cancelStart(); run() }, Math.max(0, at - Date.now()))
}
export function cancelStart() {
  clearTimeout(timer); clearInterval(tick)
  planned.at = 0
}
export function leftText() {
  const s = Math.max(0, Math.round((planned.at - planned.now) / 1000))
  const m = Math.floor(s / 60)
  return m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : m + ':' + String(s % 60).padStart(2, '0')
}
