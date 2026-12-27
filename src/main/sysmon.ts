// Zużycie komputera dla pulpitu Streamu: procesor i pamięć (Node, co odczyt), karta graficzna — liczniki wydajności
// Windows („GPU Engine”: 3D i koder wideo, suma po procesach) z jednego PowerShella w tle, co ~2 s. Działa tylko, gdy
// ktoś patrzy (pulpit pyta co 2 s) — 15 s bez pytania zamyka PowerShella.
import os from 'node:os'
import path from 'node:path'
import { spawn, type ChildProcess } from 'node:child_process'
import { app } from 'electron'

type Gpu = { d3: number, enc: number, mem: number, app?: number, top?: { n: string, v: number }[], obs?: number }
let prev = os.cpus().map(c => c.times), ps: ChildProcess | null = null, gpu: Gpu | null = null, askedAt = 0, idle: NodeJS.Timeout | null = null
let cumPrev: { v: number, t: number } | null = null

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

// PowerShell: co ~5 s jedna linia JSON — najbardziej zajęty silnik 3D, koder wideo i pamięć karty (dedykowana, MB),
// a do tego procesor wg programów (jak Menedżer zadań): ta aplikacja razem z FFmpeg (wysyłka) i 3 programy, które
// zajmują najwięcej (żeby było widać, co poza nami zjada procesor). Obieg co ~5 s, liczniki karty co trzeci — sam pomiar też obciąża słabszy laptop.
const SCRIPT = `$ErrorActionPreference='SilentlyContinue'
$me = $env:KNS_EXE; $cores = [Environment]::ProcessorCount; $prev = @{}; $at = [DateTime]::UtcNow; $i = 0; $d3 = 0; $enc = 0; $mem = 0
while ($true) {
  if ($i % 3 -eq 0) {
    $s = (Get-Counter -Counter '\\GPU Engine(*)\\Utilization Percentage','\\GPU Adapter Memory(*)\\Dedicated Usage' -SampleInterval 1 -MaxSamples 1).CounterSamples
    $by = @{}
    foreach ($x in $s) { if ($x.Path -like '*gpu engine*') { $k = ($x.InstanceName -replace '^pid_\\d+_','') -replace '_engtype_','|'; $by[$k] = [double]$by[$k] + $x.CookedValue } }
    $d3 = 0; $enc = 0
    foreach ($k in $by.Keys) { $v = $by[$k]; if ($k -like '*|3D') { if ($v -gt $d3) { $d3 = $v } } elseif ($k -like '*|VideoEncode*') { if ($v -gt $enc) { $enc = $v } } }
    $mem = ($s | Where-Object { $_.Path -like '*adapter memory*' } | Measure-Object CookedValue -Maximum).Maximum
  } else { Start-Sleep -Milliseconds 1000 }
  $i++
  $now = [DateTime]::UtcNow; $sec = ($now - $at).TotalSeconds; $at = $now
  $cur = @{}; foreach ($p in Get-Process) { if ($p.Id -ne 0 -and $p.Id -ne 4) { $cur[$p.Id] = @($p.ProcessName, [double]$p.CPU) } }
  $use = @{}
  foreach ($id in $cur.Keys) { $o = $prev[$id]; if ($o -and $o[0] -eq $cur[$id][0]) { $d = $cur[$id][1] - $o[1]; if ($d -gt 0) { $n = $cur[$id][0]; $use[$n] = [double]$use[$n] + $d } } }
  $first = $prev.Count -eq 0; $prev = $cur; $obs = @($cur.Values | Where-Object { $_[0] -like 'obs64*' -or $_[0] -like 'obs32*' }).Count
  $app = -1; $top = @()
  if (-not $first -and $sec -gt 0) {
    $app = 0
    foreach ($n in @($use.Keys)) { $use[$n] = 100 * $use[$n] / $sec / $cores; if ($n -eq $me -or $n -eq 'ffmpeg') { $app += $use[$n]; $use.Remove($n) } }
    $top = $use.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 3 | ForEach-Object { '{"n":"' + ($_.Key -replace '[^\\w .-]','') + '","v":' + [math]::Round($_.Value) + '}' }
  }
  Write-Output ('{"d3":' + [math]::Round([math]::Min(100,$d3)) + ',"enc":' + [math]::Round([math]::Min(100,$enc)) + ',"mem":' + [math]::Round($mem / 1MB) + ',"app":' + [math]::Round($app) + ',"top":[' + ($top -join ',') + '],"obs":' + $obs + '}')
  Start-Sleep -Milliseconds $(if ($i -lt 3) { 800 } else { 3500 })
}`

function startGpu() {
  if (ps || process.platform !== 'win32') return
  try {
    ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, KNS_EXE: path.basename(process.execPath, '.exe') } })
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
  // ta aplikacja: procesor wszystkich jej procesów. Electron podaje już % całego komputera — dawniej dzieliliśmy to jeszcze raz
  // przez liczbę rdzeni (stąd „5%” przy dużo większym zużyciu w Menedżerze zadań). Z czasu procesora od poprzedniego odczytu;
  // dokładniej z PowerShella — procesy aplikacji + FFmpeg (wysyłka), jak w Menedżerze zadań.
  const metrics = app.getAppMetrics(), t = Date.now(), cores = os.cpus().length || 1
  const cum = metrics.reduce((a, m) => a + (m.cpu?.cumulativeCPUUsage || 0), 0)
  let own = Math.round(metrics.reduce((a, m) => a + (m.cpu?.percentCPUUsage || 0), 0))
  if (cumPrev && cum >= cumPrev.v && t - cumPrev.t > 300) own = Math.round(((cum - cumPrev.v) / ((t - cumPrev.t) / 1000)) / cores * 100)
  cumPrev = { v: cum, t }
  const appCpu = Math.min(100, gpu?.app != null && gpu.app >= 0 ? Math.max(gpu.app, own) : own)
  const appMem = Math.round(metrics.reduce((a, m) => a + (m.memory?.workingSetSize || 0), 0) / 1024) // MB
  const total = os.totalmem(), free = os.freemem()
  return { cpu: cpuNow(), appCpu, ram: Math.round(((total - free) / total) * 100), ramUsed: Math.round((total - free) / 2 ** 20), ramTotal: Math.round(total / 2 ** 20), appMem, gpu: gpu?.d3 ?? null, gpuEnc: gpu?.enc ?? null, gpuMem: gpu?.mem ?? null, top: gpu?.top || [], obs: !!gpu?.obs }
}
