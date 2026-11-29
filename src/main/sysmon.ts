// Zużycie komputera dla pulpitu Streamu: procesor i pamięć (Node, co odczyt), karta graficzna — liczniki wydajności
// Windows („GPU Engine”: 3D i koder wideo, suma po procesach) z jednego PowerShella w tle, co ~2 s. Działa tylko, gdy
// ktoś patrzy (pulpit pyta co 2 s) — 15 s bez pytania zamyka PowerShella.
import os from 'node:os'
import { spawn, type ChildProcess } from 'node:child_process'
import { app } from 'electron'

let prev = os.cpus().map(c => c.times), ps: ChildProcess | null = null, gpu: { d3: number, enc: number, mem: number } | null = null, askedAt = 0, idle: NodeJS.Timeout | null = null

function cpuNow() {
  const cur = os.cpus().map(c => c.times)
  let busy = 0, all = 0
  cur.forEach((t, i) => {
    const p = prev[i] || t
    const total = (t.user - p.user) + (t.nice - p.nice) + (t.sys - p.sys) + (t.irq - p.irq) + (t.idle - p.idle)
    all += total; busy += total - (t.idle - p.idle)
  })
  prev = cur
  return all > 0 ? Math.round((busy / all) * 100) : 0
}

// PowerShell: co ~2 s jedna linia JSON — najbardziej zajęty silnik 3D, koder wideo i pamięć karty (dedykowana, MB)
const SCRIPT = `$ErrorActionPreference='SilentlyContinue'
while ($true) {
  $s = (Get-Counter -Counter '\\GPU Engine(*)\\Utilization Percentage','\\GPU Adapter Memory(*)\\Dedicated Usage' -SampleInterval 1 -MaxSamples 1).CounterSamples
  $by = @{}
  foreach ($x in $s) { if ($x.Path -like '*gpu engine*') { $k = ($x.InstanceName -replace '^pid_\\d+_','') -replace '_engtype_','|'; $by[$k] = [double]$by[$k] + $x.CookedValue } }
  $d3 = 0; $enc = 0
  foreach ($k in $by.Keys) { $v = $by[$k]; if ($k -like '*|3D') { if ($v -gt $d3) { $d3 = $v } } elseif ($k -like '*|VideoEncode*') { if ($v -gt $enc) { $enc = $v } } }
  $mem = ($s | Where-Object { $_.Path -like '*adapter memory*' } | Measure-Object CookedValue -Maximum).Maximum
  Write-Output ('{"d3":' + [math]::Round([math]::Min(100,$d3)) + ',"enc":' + [math]::Round([math]::Min(100,$enc)) + ',"mem":' + [math]::Round($mem / 1MB) + '}')
  Start-Sleep -Milliseconds 800
}`

function startGpu() {
  if (ps || process.platform !== 'win32') return
  try {
    ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    let buf = ''
    ps.stdout?.on('data', d => {
      buf += d.toString()
      let i
      while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); try { if (line.startsWith('{')) gpu = JSON.parse(line) } catch { /* niepełna linia */ } }
    })
    ps.on('exit', () => { ps = null })
    ps.on('error', () => { ps = null })
  } catch { ps = null }
}
export function stopSysmon() { try { ps?.kill() } catch { /* już zamknięty */ } ps = null; gpu = null }

export function sysUsage() {
  askedAt = Date.now()
  startGpu()
  if (!idle) idle = setInterval(() => { if (Date.now() - askedAt > 15000) { stopSysmon(); clearInterval(idle!); idle = null } }, 5000)
  // ta aplikacja: procesor (% jednego rdzenia → % całości) i pamięć wszystkich jej procesów
  const metrics = app.getAppMetrics(), cores = os.cpus().length || 1
  const appCpu = Math.round(metrics.reduce((a, m) => a + (m.cpu?.percentCPUUsage || 0), 0) / cores)
  const appMem = Math.round(metrics.reduce((a, m) => a + (m.memory?.workingSetSize || 0), 0) / 1024) // MB
  const total = os.totalmem(), free = os.freemem()
  return { cpu: cpuNow(), appCpu, ram: Math.round(((total - free) / total) * 100), ramUsed: Math.round((total - free) / 2 ** 20), ramTotal: Math.round(total / 2 ** 20), appMem, gpu: gpu?.d3 ?? null, gpuEnc: gpu?.enc ?? null, gpuMem: gpu?.mem ?? null }
}
