import { reactive } from 'vue'
import { api, settings } from '@/stores'
import { diag, diagLog } from './diagLog'
import { cameraChange, cameraSharpness, cameraSignal, signalStats } from './studio/camera'
import { FOCUS, afBlock, afMethod, atemInput, autofocus, autofocusAny, camSignal, focusCal, gimbals, lensFocus, setLensFocus, type Gimbal } from './gimbal'

// Testy kamery Blackmagic przez ATEM na miejscu: czy polecenia dochodzą (autofocus, ostrość) i czy obraz na wizji się zmienia.
// Wynik każdego testu i surowe dane idą do dziennika (diagLog); „raport” zbiera wszystko w jeden JSON do skopiowania.
export const diagRun = reactive({ busy: '', step: '' })
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const r1 = (v: number) => Math.round(v * 10) / 10

// próbki ostrości (Tenengrad, środek kadru) i jasności przez ms; zmiana obrazu względem pierwszej klatki
async function sample(ms: number) {
  const sharp: number[] = [], luma: number[] = [], diff: number[] = []
  await cameraChange(true)
  const end = Date.now() + ms
  while (Date.now() < end) {
    cameraSignal(); luma.push(signalStats.mean)
    const s = await cameraSharpness(); if (s != null) sharp.push(r1(s))
    const d = await cameraChange(); if (d != null) diff.push(r1(d))
    await sleep(150)
  }
  const avg = (a: number[]) => a.length ? r1(a.reduce((x, y) => x + y, 0) / a.length) : null
  return { ostrosc: avg(sharp), jasnosc: avg(luma), zmianaObrazu: avg(diff), probek: sharp.length, surowe: { sharp, diff } }
}
const pct = (a: number | null, b: number | null) => a && b != null ? Math.round((b - a) / a * 100) : null

async function precheck(g: Gimbal, what: string) {
  const input = atemInput(g)
  const st: any = await api.atemState?.().catch(() => null)
  const s = cameraSignal()
  diagLog('test', `— ${what} — gimbal ${g.name}, wejście ATEM ${input || 'nie wybrane'}`, {
    atem: st ? { polaczony: st.connected, przez: st.via || (st.connected ? 'sieć' : ''), model: st.model, wizja: st.program, podglad: st.preview } : null,
    obraz: { stan: s, ...signalStats }, kameraNaWizji: !!input && st?.program === input,
  })
  if (!input) { diagLog('test', 'PRZERWANE: nie wybrano wejścia ATEM dla kamery'); return null }
  if (s === 'none') diagLog('test', 'UWAGA: obraz z ATEM nie płynie — nie da się ocenić, czy kamera zareagowała')
  else if (st?.connected && st.program !== input) diagLog('test', 'UWAGA: kamera (wejście ' + input + ') nie jest na wizji — obraz pokazuje wejście ' + st.program + ', więc reakcji nie zobaczę')
  return input
}

// 1. autofocus przez ATEM: ostrość obrazu przed i po
export async function testAtemAf(g: Gimbal) {
  if (diagRun.busy) return
  diagRun.busy = 'af'
  try {
    if (!await precheck(g, 'TEST: autofocus przez ATEM')) return
    diagRun.step = 'Mierzę obraz przed…'
    const before = await sample(1500)
    diagRun.step = 'Wysyłam autofocus…'
    const t0 = Date.now(), ok = await autofocus(g)
    diagLog('test', 'polecenie autofocus: ' + (ok ? 'wysłane' : 'BŁĄD — ' + (g.error || '?')) + ' (' + (Date.now() - t0) + ' ms)')
    diagRun.step = 'Mierzę obraz po (4 s)…'
    const after = await sample(4000)
    const d = pct(before.ostrosc, after.ostrosc), moved = (after.zmianaObrazu ?? 0) > Math.max(1, (before.zmianaObrazu ?? 0) * 2)
    diagLog('wynik', `autofocus ATEM: ostrość ${before.ostrosc} → ${after.ostrosc} (${d != null ? (d > 0 ? '+' : '') + d + '%' : '?'}), obraz ${moved ? 'SIĘ ZMIENIAŁ' : 'się nie zmieniał'} → ${moved || Math.abs(d ?? 0) > 15 ? 'KAMERA ZAREAGOWAŁA' : 'BRAK REAKCJI (już było ostro, albo polecenie nie dociera do kamery)'}`, { przed: before, po: after })
  } finally { diagRun.busy = ''; diagRun.step = '' }
}

// 2. ostrość przez ATEM (ręczna, wartość 0–1): blisko, daleko i z powrotem — czy obraz się zmienia
export async function testAtemLens(g: Gimbal) {
  if (diagRun.busy) return
  diagRun.busy = 'lens'
  const back = lensFocus(g) ?? 0.5
  try {
    if (!await precheck(g, 'TEST: ostrość przez ATEM (0,15 → 0,85 → z powrotem)')) return
    const res: Record<string, unknown> = {}
    for (const v of [0.15, 0.85]) {
      diagRun.step = 'Ostrość ' + v + '…'
      setLensFocus(g, v, true)
      await sleep(1200)
      res[String(v)] = await sample(1500)
    }
    const a = (res['0.15'] as any)?.ostrosc, b = (res['0.85'] as any)?.ostrosc, d = pct(a, b)
    diagLog('wynik', `ostrość ATEM: przy 0,15 → ${a}, przy 0,85 → ${b} (${d != null ? (d > 0 ? '+' : '') + d + '%' : '?'}) → ${Math.abs(d ?? 0) > 15 ? 'OBIEKTYW REAGUJE' : 'BRAK REAKCJI (obiektyw bez sterowania ostrością, AF/MF, numer kamery, albo kamera nie na wizji)'}`, res)
  } finally {
    setLensFocus(g, back, true); diagLog('test', 'ostrość ATEM przywrócona na ' + back)
    diagRun.busy = ''; diagRun.step = ''
  }
}

// 3. autofocus wybraną metodą (tak jak przycisk na pulpicie) — z pomiarem
export async function testAfAny(g: Gimbal) {
  if (diagRun.busy) return
  diagRun.busy = 'any'
  try {
    diagLog('test', `— TEST: autofocus jak z pulpitu — metoda ${afMethod(g) || 'brak'}, blokada: ${afBlock(g) || 'brak'}`)
    diagRun.step = 'Mierzę obraz przed…'
    const before = await sample(1200)
    diagRun.step = 'Autofocus…'
    const ok = await autofocusAny(g)
    diagRun.step = 'Mierzę obraz po…'
    await sleep(afMethod(g) === 'atem' ? 2500 : 300)
    const after = await sample(1500)
    diagLog('wynik', `autofocus (${afMethod(g)}): ${ok ? 'zrobiony' : 'nie zrobiony — ' + (g.error || afBlock(g) || '?')}; ostrość ${before.ostrosc} → ${after.ostrosc}`, { przed: before, po: after })
  } finally { diagRun.busy = ''; diagRun.step = '' }
}

// raport: stan ATEM (z danymi, które kamera odsyła przez ATEM), obraz, ustawienia, gimbale i cały dziennik
export async function diagReport() {
  const st: any = await api.atemState?.().catch(() => null)
  cameraSignal()
  const cc = st?.cc ? Object.fromEntries(Object.entries(st.cc).map(([k, v]: any) => [k, { hex: v.hex, sekundTemu: Math.round((Date.now() - v.at) / 1000) }])) : null
  return {
    czas: new Date().toLocaleString('pl'),
    atem: st ? { ...st, cc: undefined, inputs: st.inputs } : null,
    kameraOdsylaPrzezAtem: cc && Object.keys(cc).length ? cc : 'brak danych (ATEM po USB tego nie pokazuje albo kamera nic nie odsyła)',
    obraz: { stan: camSignal.state, wizja: camSignal.program, widziane: camSignal.seen, ...signalStats },
    ustawienia: { wejscia: settings.gimbalAtem, metoda: settings.gimbalAfMethod, poUjeciu: settings.gimbalAutoFocus, ostroscAtem: settings.gimbalLens },
    gimbale: gimbals.map(g => ({ nazwa: g.name, metoda: afMethod(g), blokada: afBlock(g), wejscie: atemInput(g), silnikF: g.motors[FOCUS] ? { ...g.motors[FOCUS] } : null, kalibracja: focusCal(g) })),
    dziennik: diag.log.map(e => ({ ...e, t: new Date(e.t).toLocaleTimeString('pl') })),
  }
}
