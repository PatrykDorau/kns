// Zużycie komputera (procesor, pamięć, karta graficzna) — pulpit Streamu pyta proces główny co 2 s, póki ktoś patrzy
// (nagłówek pulpitu, telemetria transmisji). Liczy src/main/sysmon.ts.
import { reactive } from 'vue'
import { api } from '@/stores'

export const sys = reactive({ cpu: 0, appCpu: 0, ram: 0, ramUsed: 0, ramTotal: 0, appMem: 0, gpu: null as number | null, gpuEnc: null as number | null, gpuMem: null as number | null, top: [] as { n: string, v: number }[], obs: false, at: 0, hot: 0 })
let users = 0, timer = 0
async function poll() {
  try { const u = await api.sysUsage?.(); if (u) Object.assign(sys, u, { at: Date.now(), hot: u.cpu >= 90 ? sys.hot + 1 : 0 }) } catch { /* starsza wersja procesu głównego */ }
}
export function watchSys() {
  if (users++ === 0) { poll(); timer = window.setInterval(poll, 2000) }
  return () => { if (--users === 0) { clearInterval(timer); timer = 0 } }
}
// procesor zajęty ≥ 90% od ~10 s (5 odczytów) — wykrzyknik przy CPU w nagłówku (bez paska ostrzeżeń: przesuwał układ)
export const hotCpu = () => sys.at > 0 && sys.hot >= 5
