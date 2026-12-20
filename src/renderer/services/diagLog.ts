import { reactive } from 'vue'

// Dziennik diagnostyczny kamery, ATEM i ostrości (do testów na miejscu). Trzyma ostatnie 400 wpisów, także po restarcie.
export interface DiagEntry { t: number, kind: string, msg: string, data?: unknown }
const KEY = 'kns.camDiag'
const load = (): DiagEntry[] => { try { return JSON.parse(localStorage.getItem(KEY) || '[]') } catch { return [] } }
export const diag = reactive({ log: load() })
let saveT = 0
export function diagLog(kind: string, msg: string, data?: unknown) {
  diag.log.push({ t: Date.now(), kind, msg, ...(data === undefined ? {} : { data }) })
  if (diag.log.length > 400) diag.log.splice(0, diag.log.length - 400)
  clearTimeout(saveT); saveT = window.setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(diag.log)) } catch {} }, 500)
}
export function diagClear() { diag.log.splice(0); localStorage.removeItem(KEY) }
