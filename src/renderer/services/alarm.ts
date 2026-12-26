// Alarm na telefon realizatora (ntfy): transmisja ma poważny problem dłużej niż kilka sekund. Przychodzi też przy zablokowanym
// ekranie. Gdy wszystko wróci — krótkie „już dobrze”. Bez internetu w komputerze alarm nie wyjdzie, więc o tej przerwie
// telefon dowiaduje się dopiero po powrocie łącza.
import { reactive } from 'vue'
import { api, settings, uid } from '@/stores'

const WHAT: Record<string, string> = { closed: 'YouTube zakończył transmisję', battery: 'Laptop na baterii', net: 'Brakowało internetu', error: 'Transmisja przerwana', stalled: 'Nic nie wychodzi do YouTube', backlog: 'Internet nie nadąża', silence: 'Nie ma dźwięku', camera: 'Nie ma obrazu z kamery' }
const HOLD = 8, HOLD_SILENCE = 20, AGAIN = 300, CALM = 10 // s
export const alarm = reactive({ sent: '', error: '', at: 0 })
export const alarmTopic = () => (settings.alarmTopic ||= 'kns-alarm-' + uid().replace(/[^\w-]/g, '') + Math.random().toString(36).slice(2, 10))
export const newAlarmTopic = () => { settings.alarmTopic = ''; return alarmTopic() }
export async function sendAlarm(title: string, text: string, urgent = true) {
  const r = await api.alarmSend?.(alarmTopic(), title, text, urgent).catch(() => null)
  alarm.error = r?.error || ''; if (r?.ok) { alarm.sent = title; alarm.at = Date.now() }
  return !!r?.ok
}
let id = '', since = 0, open = '', calm = 0, queued: [string, string] | null = null
const sentAt: Record<string, number> = {}
// raz na sekundę w trakcie transmisji
export function alarmStep(a: { id: string, text: string } | null, t = Date.now() / 1000) {
  if (!settings.alarm) { id = open = ''; queued = null; return }
  const bad = a && WHAT[a.id] ? a : null
  if (bad?.id !== id) { id = bad?.id || ''; since = t }
  if (bad) {
    calm = 0
    if (bad.id !== open && t - since >= (id === 'silence' ? HOLD_SILENCE : HOLD) && t - (sentAt[id] || -1e9) > AGAIN) {
      open = id; sentAt[id] = t
      if (id === 'net') queued = [WHAT.net, bad.text] // teraz nie wyjdzie — po powrocie łącza
      else sendAlarm(WHAT[id], bad.text)
    }
  } else if (open && (calm ||= t) && t - calm >= CALM) {
    const was = open
    open = ''; calm = 0
    if (queued) { sendAlarm(queued[0], 'Łącze wróciło, transmisja działa dalej.', false); queued = null }
    else sendAlarm('Już dobrze', 'Minęło: ' + WHAT[was].toLowerCase() + '.', false)
  }
}
