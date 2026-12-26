import { reactive } from 'vue'
import { settings } from '@/stores'

// Samoczynny start transmisji: za kilka minut albo o godzinie zaplanowanej transmisji. Stan jest poza komponentami, żeby
// odliczanie trwało także po zamknięciu okna i zwinięciu nagłówka. Start zaplanowanej (id) przetrwa ponowne uruchomienie aplikacji.
export const planned = reactive({ at: 0, id: '', now: Date.now() })
let timer = 0, tick = 0
const MAX = 2 ** 31 - 1 // dłuższy setTimeout strzela od razu

export function planStart(at: number, run: () => void, id = '') {
  cancelStart()
  Object.assign(planned, { at, id, now: Date.now() })
  if (id) settings.ytPlan = { id, at }
  tick = window.setInterval(() => { planned.now = Date.now() }, 1000)
  const arm = () => { const left = at - Date.now(); timer = left > MAX ? window.setTimeout(arm, MAX) : window.setTimeout(() => { cancelStart(); run() }, Math.max(0, left)) }
  arm()
}
export function cancelStart() {
  clearTimeout(timer); clearInterval(tick)
  planned.at = 0; planned.id = ''
  if (settings.ytPlan) settings.ytPlan = null
}
export function leftText() {
  const s = Math.max(0, Math.round((planned.at - planned.now) / 1000))
  const m = Math.floor(s / 60), h = Math.floor(m / 60)
  return h >= 24 ? Math.floor(h / 24) + ' d ' + (h % 24) + ' h' : m >= 60 ? h + ' h ' + (m % 60) + ' min' : m + ':' + String(s % 60).padStart(2, '0')
}
const pad = (n: number) => String(n).padStart(2, '0')
export const hhmm = (t: number) => { const d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()) }
export const ymd = (t: number) => { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) }
// „dziś 12:00”, „jutro 12:00”, „nd. 3 sty 12:00”
export function dayTime(t: number) {
  const day = ymd(t), now = Date.now()
  return (day === ymd(now) ? 'dziś' : day === ymd(now + 86400000) ? 'jutro' : new Date(t).toLocaleDateString('pl', { weekday: 'short', day: 'numeric', month: 'short' })) + ' ' + hhmm(t)
}
