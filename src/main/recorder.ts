// Nagrywanie samej kamery z dźwiękiem (bez nakładek) — zapis plików na pendrive. Obraz i dźwięk koduje pulpit
// (MediaRecorder, H.264 sprzętowo); tu tylko: lista pendrive'ów, zakładanie plików i dopisywanie kolejnych kawałków.
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { app } from 'electron'

export type Drive = { root: string, label: string, free: number, size: number, fs: string }

// Pendrive'y (dyski wymienne). Pytanie PowerShella trwa ~0,5 s, więc tylko gdy zmieni się zestaw liter dysków
// (sprawdzenie liter jest natychmiastowe) albo minęło 30 s (wolne miejsce).
let cache: Drive[] = [], letters = '', askedAt = 0
const LETTERS = 'DEFGHIJKLMNOPQRSTUVWXYZ'.split('')
const present = () => LETTERS.filter(l => { try { return fs.existsSync(l + ':\\') } catch { return false } }).join('')
function queryDrives(): Promise<Drive[]> {
  if (process.platform !== 'win32') return Promise.resolve([])
  const ps = "Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=2' | Where-Object { $_.Size -gt 0 } | Select-Object DeviceID,VolumeName,FreeSpace,Size,FileSystem | ConvertTo-Json -Compress"
  return new Promise(res => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 8000 }, (err, out) => {
    if (err) { res([]); return }
    try {
      const j = JSON.parse(String(out || '').trim() || '[]')
      res((Array.isArray(j) ? j : [j]).map((d: any) => ({ root: d.DeviceID + '\\', label: d.VolumeName || '', free: +d.FreeSpace || 0, size: +d.Size || 0, fs: d.FileSystem || '' })))
    } catch { res([]) }
  }))
}
export async function recDrives(): Promise<Drive[]> {
  const now = present()
  if (now !== letters || Date.now() - askedAt > 30000) { letters = now; askedAt = Date.now(); cache = await queryDrives() }
  // wolne miejsce na bieżąco (bez PowerShella)
  return cache.filter(d => fs.existsSync(d.root)).map(d => { try { const s = fs.statfsSync(d.root); return { ...d, free: s.bavail * s.bsize } } catch { return d } })
}

// Gdy nie ma pendrive'a — folder Wideo na komputerze.
export const recLocalDir = () => process.env.KNS_REC_DIR || path.join(app.getPath('videos'), 'Nagrania KNS') // testy: KNS_REC_DIR

// Zapis asynchroniczny (proces główny odbiera też klatki wizji — wolny pendrive nie może go zatrzymywać), kawałki po kolei.
type Rec = { h: fs.promises.FileHandle, file: string, bytes: number, chain: Promise<string> }
const files = new Map<number, Rec>()
let seq = 0
const safe = (s: string) => String(s || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'nagranie'
const errText = (e: any) => { const c = e?.code || ''; return c === 'ENOSPC' ? 'Pendrive jest pełny.' : ['ENOENT', 'EIO', 'EBADF', 'ENXIO', 'ENODEV'].includes(c) ? 'Pendrive został odłączony.' : 'Zapis nagrania nie działa: ' + (e?.message || e) }

// Nowy plik: dir — katalog główny pendrive'a („E:\”) albo '' (komputer); zwraca { id, file } albo { error }
export async function recOpen(dir: string, name: string, ext: string) {
  try {
    const base = dir && !process.env.KNS_REC_DIR ? path.join(dir, 'Nagrania KNS') : recLocalDir()
    await fs.promises.mkdir(base, { recursive: true })
    const e = ext === 'mkv' ? 'mkv' : 'mp4'
    let file = path.join(base, safe(name) + '.' + e), i = 2
    while (fs.existsSync(file)) file = path.join(base, safe(name) + ' (' + i++ + ').' + e)
    const h = await fs.promises.open(file, 'w')
    const id = ++seq
    files.set(id, { h, file, bytes: 0, chain: Promise.resolve('') })
    return { id, file }
  } catch (e) { return { error: 'Nie mogę założyć pliku nagrania: ' + errText(e) } }
}
// kolejny kawałek nagrania; błąd (pendrive wyjęty, pełny) — opis błędu
export function recWrite(id: number, chunk: Uint8Array): Promise<string> {
  const f = files.get(id)
  if (!f) return Promise.resolve('Plik nagrania jest już zamknięty.')
  const buf = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength)
  f.chain = f.chain.then(async prev => {
    if (prev) return prev
    try { await f.h.write(buf); f.bytes += buf.length; return '' } catch (e) { return errText(e) }
  })
  return f.chain
}
export async function recClose(id: number) {
  const f = files.get(id)
  files.delete(id)
  if (!f) return
  await f.chain
  try { await f.h.sync() } catch { /* odłączony */ }
  try { await f.h.close() } catch { /* już zamknięty */ }
}
export function recCloseAll() { for (const id of [...files.keys()]) recClose(id) }
