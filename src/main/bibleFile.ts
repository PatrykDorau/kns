// Plik Biblii wybrany przez użytkownika: OpenSong / Zefania XML (tekst rozbiera panel) albo moduł w bazie SQLite —
// MySword (.mybible), e-Sword (.bblx, .bbli), MyBible (.SQLite3). Pobrany .zip rozpakowuje się sam.
// Wydawca przekładu SNP (Ewangeliczny Instytut Biblijny) udostępnia go bezpłatnie właśnie jako moduł MySword.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { DatabaseSync } from 'node:sqlite'

export interface BibleData { name: string, note?: string, books: { name: string, index: number, chapters: string[][] }[] }
const MAX = 300e6, SQLITE = 'SQLite format 3'
const EXT = /\.(mybible|bblx|bbli|sqlite3|xml|xmm)$/i

// Najprostsze czytanie .zip: spis treści na końcu pliku, wpisy bez kompresji albo „deflate”.
export function unzip(buf: Buffer): { name: string, data: () => Buffer }[] {
  let e = buf.length - 22
  while (e >= 0 && e > buf.length - 66000 && buf.readUInt32LE(e) !== 0x06054b50) e--
  if (e < 0 || buf.readUInt32LE(e) !== 0x06054b50) throw new Error('Nie da się otworzyć tego pliku .zip.')
  const out: { name: string, data: () => Buffer }[] = []
  for (let i = 0, p = buf.readUInt32LE(e + 16); i < buf.readUInt16LE(e + 10) && buf.readUInt32LE(p) === 0x02014b50; i++) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), full = buf.readUInt32LE(p + 24), nl = buf.readUInt16LE(p + 28), at = buf.readUInt32LE(p + 42)
    const name = buf.toString('utf8', p + 46, p + 46 + nl)
    out.push({ name, data: () => {
      const from = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28), raw = buf.subarray(from, from + size)
      if (full > MAX) throw new Error('Ten plik jest za duży na Biblię.')
      if (method === 0) return raw
      if (method === 8) return zlib.inflateRawSync(raw, { maxOutputLength: MAX })
      throw new Error('Nie da się rozpakować tego pliku .zip.')
    } })
    p += 46 + nl + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32)
  }
  return out
}

const cp1250 = new TextDecoder('windows-1250')
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
// Sam tekst wersetu: bez nagłówków, przypisów i odsyłaczy, bez znaczników formatowania. Słowa zostają dokładnie takie, jak w module.
export function plainVerse(s: string) {
  let t = String(s || '')
  if (/\\[a-z]+-?\d* ?|\\'[0-9a-f]{2}/i.test(t)) { // RTF ze starszych modułów e-Sword
    t = t.replace(/\{\\super[^{}]*\}/g, '').replace(/((?:\\'[0-9a-f]{2})+)/gi, m => cp1250.decode(Buffer.from(m.replace(/\\'/g, ''), 'hex')))
      .replace(/\\u(-?\d+) ?\??/g, (_, n) => String.fromCharCode((+n + 65536) % 65536)).replace(/\\(par|line|tab)\b ?/g, ' ').replace(/\\[a-z]+-?\d* ?/gi, '').replace(/[{}]/g, '')
  }
  return t.replace(/<TS\d*>[\s\S]*?<Ts>/g, ' ').replace(/<RF[^>]*>[\s\S]*?<Rf>/g, '').replace(/<(h\d|sup|f|n)\b[^>]*>[\s\S]*?<\/\1>/gi, '').replace(/<(S|m)>[^<]*<\/\1>/g, '')
    .replace(/<(br|p|CM|CL|PI\d*|PF\d*)\b[^>]*>/gi, ' ').replace(/<[^>]*>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&(\w+);/g, (m, n) => ENT[n] ?? m).replace(/¶/g, '').replace(/\s+/g, ' ').trim()
}

function named(title: string, abbr: string, file: string) {
  const all = title + ' ' + abbr + ' ' + file, eib = { note: '© Ewangeliczny Instytut Biblijny, feib.pl' }
  if (/SNPD|dosłown/i.test(all)) return { name: 'Stare i Nowe Przymierze, dosłowny (SNPD)', ...eib }
  if (/\bSNP\b|snp[\W_]|Stare i Nowe Przymierze/i.test(all)) return { name: 'Stare i Nowe Przymierze (SNP)', ...eib }
  return { name: title.trim() || path.basename(file).replace(/\.(bbl\.)?\w+$/, '') }
}

function fromSqlite(buf: Buffer, file: string): BibleData {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kns-biblia-')), tmp = path.join(dir, 'biblia.db')
  let db: DatabaseSync | null = null
  try {
    fs.writeFileSync(tmp, buf)
    db = new DatabaseSync(tmp, { readOnly: true })
    const all = (q: string) => db!.prepare(q).all() as Record<string, unknown>[]
    const tables = all("select name from sqlite_master where type in ('table','view')").map(x => String(x.name)), has = (n: string) => tables.find(t => t.toLowerCase() === n)
    let rows: { b: number, c: number, v: number, t: string }[], title = '', abbr = ''
    if (has('bible')) {
      rows = all('select Book as b, Chapter as c, Verse as v, Scripture as t from Bible order by Book, Chapter, Verse') as never
      if (has('details')) { const d = Object.fromEntries(Object.entries(all('select * from Details limit 1')[0] || {}).map(([k, v]) => [k.toLowerCase(), v])); title = String(d.title || d.description || ''); abbr = String(d.abbreviation || '') }
    } else if (has('verses')) {
      rows = all('select book_number as b, chapter as c, verse as v, text as t from verses order by book_number, chapter, verse') as never
      if (has('info')) title = String(all("select value from info where name = 'description'")[0]?.value || '')
    } else throw new Error('W tym module nie ma tekstu Biblii.')
    if (rows.some(r => typeof r.t !== 'string')) throw new Error('Tekst w tym module jest zaszyfrowany i działa tylko w swoim programie. Użyj wersji dla MySword.')
    // e-Sword i MySword numerują 1–66; MyBible 10, 20, 30… — przy pełnych 66 księgach liczy się kolejność
    const nums = [...new Set(rows.map(r => r.b))].sort((a, b) => a - b), direct = nums.every(n => n >= 1 && n <= 66)
    if (!direct && nums.length !== 66) throw new Error('Nie rozpoznaję układu ksiąg w tym module.')
    const books = nums.map(n => ({ name: '', index: direct ? n - 1 : nums.indexOf(n), chapters: [] as string[][] })), at = new Map(nums.map((n, i) => [n, books[i]]))
    for (const r of rows) {
      if (r.c < 1 || r.v < 1) continue
      const ch = at.get(r.b)!.chapters
      while (ch.length < r.c) ch.push([])
      const vs = ch[r.c - 1]
      while (vs.length < r.v) vs.push('')
      vs[r.v - 1] = plainVerse(r.t)
    }
    return { ...named(title, abbr, file), books }
  } finally { db?.close(); fs.rmSync(dir, { recursive: true, force: true }) }
}

export function readBible(buf: Buffer, file: string): { name: string, text?: string, data?: BibleData } {
  const name = path.basename(file)
  if (buf.subarray(0, 4).toString('latin1') === 'PK\x03\x04') {
    const hit = unzip(buf).find(x => EXT.test(x.name))
    if (!hit) throw new Error('W tym pliku .zip nie ma Biblii (OpenSong, Zefania, MySword ani e-Sword).')
    return readBible(hit.data(), hit.name)
  }
  if (buf.subarray(0, 15).toString('latin1') === SQLITE) return { name, data: fromSqlite(buf, name) }
  // Starsze pliki XML bywają w kodowaniu Windows-1250 / ISO-8859-2 — wtedy deklarują to w nagłówku.
  const enc = /encoding=["']([\w-]+)["']/i.exec(buf.subarray(0, 200).toString('latin1'))?.[1]?.toLowerCase() || 'utf-8'
  try { return { name, text: new TextDecoder(enc).decode(buf) } } catch { return { name, text: buf.toString('utf8') } }
}
