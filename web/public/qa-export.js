// Eksport pytań (Q&A) do pliku: Word (.docx), tekst (.txt) albo arkusz (.csv). Wspólny dla strony pytań (pytania.html)
// i aplikacji (EventQa.vue — import w czasie działania). Dane z qa_public: { title, date, endDate, place, questions[] }.
// Podział: bez odpowiedzi (także „na ekranie”), odpowiedziane, ukryte (widzą je tylko moderatorzy).
const STATUS = { open: 'Bez odpowiedzi', now: 'Bez odpowiedzi (na ekranie)', answered: 'Odpowiedziane', hidden: 'Ukryte' }
const day = d => { try { return new Date(d + 'T12:00').toLocaleDateString('pl', { day: 'numeric', month: 'long', year: 'numeric' }) } catch { return d || '' } }
const when = d => [d.date && day(d.date), d.endDate && d.endDate > d.date ? '– ' + day(d.endDate) : ''].filter(Boolean).join(' ')
const byVotes = (a, b) => (b.votes - a.votes) || (new Date(a.created || 0) - new Date(b.created || 0))

export function qaGroups(d) {
  const qs = d.questions || []
  return [
    ['Bez odpowiedzi', qs.filter(q => q.status === 'open' || q.status === 'now').sort(byVotes)],
    ['Odpowiedziane', qs.filter(q => q.status === 'answered').sort(byVotes)],
    ['Ukryte', qs.filter(q => q.status === 'hidden').sort(byVotes)],
  ].filter(([, l]) => l.length)
}
const meta = q => [q.name ? q.name : 'anonimowo', 'łapki: ' + (q.votes || 0), q.created ? new Date(q.created).toLocaleString('pl', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '', q.status === 'now' ? 'na ekranie' : ''].filter(Boolean).join(' · ')
const fileName = (d, ext) => ('Pytania - ' + (d.title || 'wydarzenie')).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) + '.' + ext

export function qaText(d) {
  const all = d.questions || [], answered = all.filter(q => q.status === 'answered').length
  let out = 'Pytania: ' + (d.title || '') + '\n' + [when(d), d.place].filter(Boolean).join(' · ') + '\n'
  out += 'Wszystkich: ' + all.length + ' · odpowiedziane: ' + answered + ' · bez odpowiedzi: ' + all.filter(q => q.status === 'open' || q.status === 'now').length + '\n'
  for (const [name, list] of qaGroups(d)) {
    out += '\n' + name.toUpperCase() + ' (' + list.length + ')\n' + '-'.repeat(name.length + 4 + String(list.length).length) + '\n'
    list.forEach((q, i) => { out += (i + 1) + '. ' + q.body + '\n   ' + meta(q) + '\n' })
  }
  return out
}
export function qaCsv(d) {
  const c = v => '"' + String(v ?? '').replace(/"/g, '""') + '"'
  const rows = [['Stan', 'Pytanie', 'Imię', 'Łapki', 'Zadane']]
  for (const q of (d.questions || []).slice().sort(byVotes)) rows.push([STATUS[q.status] || q.status, q.body, q.name || 'anonimowo', q.votes || 0, q.created ? new Date(q.created).toLocaleString('pl') : ''])
  return '﻿' + rows.map(r => r.map(c).join(';')).join('\r\n')
}

/* ---------- .docx: najprostszy dokument Worda spakowany w ZIP (bez kompresji) ---------- */
const xe = s => String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
const run = (t, o = {}) => '<w:r><w:rPr>' + (o.b ? '<w:b/>' : '') + (o.color ? '<w:color w:val="' + o.color + '"/>' : '') + (o.sz ? '<w:sz w:val="' + o.sz + '"/>' : '') + '</w:rPr><w:t xml:space="preserve">' + xe(t) + '</w:t></w:r>'
const par = (runs, o = {}) => '<w:p><w:pPr>' + (o.style ? '<w:pStyle w:val="' + o.style + '"/>' : '') + '<w:spacing w:before="' + (o.before || 0) + '" w:after="' + (o.after ?? 80) + '"/>' + (o.ind ? '<w:ind w:left="' + o.ind + '"/>' : '') + '</w:pPr>' + runs + '</w:p>'
function docXml(d) {
  const all = d.questions || []
  let body = par(run('Pytania: ' + (d.title || ''), { b: true, sz: 40 }), { after: 60 })
  body += par(run([when(d), d.place].filter(Boolean).join(' · '), { color: '666666' }), { after: 60 })
  body += par(run('Wszystkich: ' + all.length + ' · odpowiedziane: ' + all.filter(q => q.status === 'answered').length + ' · bez odpowiedzi: ' + all.filter(q => q.status === 'open' || q.status === 'now').length, { color: '666666' }), { after: 240 })
  for (const [name, list] of qaGroups(d)) {
    body += par(run(name + ' (' + list.length + ')', { b: true, sz: 30, color: name === 'Odpowiedziane' ? '2E7D4F' : name === 'Ukryte' ? '888888' : 'B5651D' }), { before: 240, after: 120 })
    list.forEach((q, i) => {
      body += par(run((i + 1) + '. ', { b: true }) + run(q.body), { after: 20 })
      body += par(run(meta(q), { color: '777777', sz: 18 }), { ind: 300, after: 140 })
    })
  }
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + body
    + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>'
}
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } return t })()
const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0 }
function zip(files) {
  const enc = new TextEncoder(), parts = [], dir = []
  let off = 0
  for (const [name, text] of files) {
    const n = enc.encode(name), data = enc.encode(text), crc = crc32(data)
    const h = new DataView(new ArrayBuffer(30))
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true)
    h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, n.length, true)
    parts.push(new Uint8Array(h.buffer), n, data)
    const c = new DataView(new ArrayBuffer(46))
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true)
    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, n.length, true); c.setUint32(42, off, true)
    dir.push(new Uint8Array(c.buffer), n)
    off += 30 + n.length + data.length
  }
  const size = dir.reduce((s, x) => s + x.length, 0), e = new DataView(new ArrayBuffer(22))
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true)
  return new Blob([...parts, ...dir, new Uint8Array(e.buffer)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
}
export function qaDocx(d) {
  return zip([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
    ['word/document.xml', docXml(d)],
  ])
}
function save(blob, name) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}
// kind: 'docx' | 'txt' | 'csv'
export function qaDownload(d, kind = 'docx') {
  if (kind === 'txt') return save(new Blob([qaText(d)], { type: 'text/plain;charset=utf-8' }), fileName(d, 'txt'))
  if (kind === 'csv') return save(new Blob([qaCsv(d)], { type: 'text/csv;charset=utf-8' }), fileName(d, 'csv'))
  return save(qaDocx(d), fileName(d, 'docx'))
}
if (typeof window !== 'undefined') window.qaExport = { qaDownload, qaText, qaCsv, qaDocx, qaGroups }
