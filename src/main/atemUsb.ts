// ATEM po USB (bez kabla sieciowego): pomocnik atem-usb.exe w trybie „serve” przez SDK Blackmagic
// (instaluje się z ATEM Software Control; sam program nie musi być uruchomiony).
// Pomocnik działa w tle: podaje stan miksera (co jest na wizji i w podglądzie, wejścia) i przyjmuje polecenia:
// wejście na wizję / do podglądu, Cut, Auto, autofocus i ustawienia kamery Blackmagic (jak CCmd w protokole sieciowym).
// Gdy SDK nie ma albo mikser nie jest podłączony — co minutę próba od nowa (np. po instalacji ATEM Software Control).
import { spawn, type ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'

export interface UsbState { connected: boolean, product: string, program: number | null, preview: number | null, inputs: { id: number, name: string, camera: boolean }[], error: string }
const RETRY = 60000

export class AtemUsb extends EventEmitter {
  state: UsbState = { connected: false, product: '', program: null, preview: null, inputs: [], error: '' }
  private proc: ChildProcess | null = null
  private waiting: { cmd: string, done: (r: any) => void, timer: any }[] = []
  private retry: any = null
  private stopped = false
  constructor(private exe: () => string | undefined) { super() }

  start() {
    this.stopped = false
    if (this.proc || this.retry || process.platform !== 'win32') return
    const exe = this.exe()
    if (!exe || !fs.existsSync(exe)) { this.set({ connected: false, error: 'Brak pomocnika ATEM USB w aplikacji.' }); return }
    const p = spawn(exe, ['serve'], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
    this.proc = p
    let buf = ''
    p.stdout!.setEncoding('utf8')
    p.stdout!.on('data', (d: string) => {
      buf += d
      let i
      while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line) this.line(line) }
    })
    p.on('error', e => this.set({ connected: false, error: e.message }))
    p.on('exit', () => {
      this.proc = null
      for (const w of this.waiting.splice(0)) { clearTimeout(w.timer); w.done({ ok: false, error: 'Pomocnik ATEM USB zakończył pracę.' }) }
      if (this.state.connected) this.set({ connected: false })
      if (!this.stopped) this.retry = setTimeout(() => { this.retry = null; this.start() }, RETRY)
    })
  }
  stop() {
    this.stopped = true
    clearTimeout(this.retry); this.retry = null
    try { this.proc?.stdin?.end(); this.proc?.kill() } catch {}
    this.proc = null
  }
  // od razu nowa próba (np. przycisk „Sprawdź połączenie” po instalacji ATEM Software Control)
  restart() { this.stop(); this.start() }

  private set(patch: Partial<UsbState>) {
    const next = { ...this.state, ...patch }
    if (JSON.stringify(next) === JSON.stringify(this.state)) return
    this.state = next
    this.emit('state', this.state)
  }
  private line(line: string) {
    let m: any
    try { m = JSON.parse(line) } catch { return }
    if (m.type === 'state') {
      this.set(m.connected
        ? { connected: true, error: '', product: m.product || '', program: m.program >= 0 ? m.program : null, preview: m.preview >= 0 ? m.preview : null, inputs: Array.isArray(m.inputs) ? m.inputs : this.state.inputs }
        : { connected: false, error: m.error || '' })
    } else if (m.type === 'reply') {
      const i = this.waiting.findIndex(w => w.cmd === m.cmd)
      if (i >= 0) { const [w] = this.waiting.splice(i, 1); clearTimeout(w.timer); w.done(m) }
    } else if (m.ok === false && m.error) this.set({ connected: false, error: m.error }) // bez SDK pomocnik kończy z jednym wynikiem
  }

  // polecenie do miksera; wynik {ok, error}
  send(cmd: string): Promise<{ ok: boolean, error?: string }> {
    if (!this.proc?.stdin?.writable) return Promise.resolve({ ok: false, error: this.state.error || 'ATEM po USB niepołączony.' })
    return new Promise(done => {
      const timer = setTimeout(() => { const i = this.waiting.findIndex(w => w.timer === timer); if (i >= 0) this.waiting.splice(i, 1); done({ ok: false, error: 'ATEM po USB nie odpowiedział.' }) }, 8000)
      this.waiting.push({ cmd, done, timer })
      this.proc!.stdin!.write(cmd + '\n')
    })
  }
  // te same nazwy co w ATEM po sieci (atem.ts COMMANDS); camera: { input, cat, param, type, values }
  run(name: string, arg?: any) {
    const n = (v: any) => String(Math.round(Number(v) || 0))
    if (name === 'program' || name === 'preview') return this.send(name + ' ' + n(arg))
    if (name === 'cut' || name === 'auto') return this.send(name)
    if (name === 'autofocus') return this.send('af ' + n(arg || 1))
    if (name === 'camera') return this.send(['cc', n(arg?.input || 1), n(arg?.cat), n(arg?.param), n(arg?.type), (arg?.values || []).map((v: number) => String(Number(v) || 0)).join(',')].join(' '))
    return Promise.resolve({ ok: false, error: 'Po USB nie da się: ' + name + ' (tylko po sieci).' })
  }
}
