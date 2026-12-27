// Czytanie plików Biblii (bibleFile.ts) na małych, zrobionych tu modułach z wymyślonym tekstem. Po `npm run build`:
// npx electron tests/electron/test-biblia-plik.cjs  (albo node, gdy ma node:sqlite)
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), zlib = require('node:zlib')
const { DatabaseSync } = require('node:sqlite')
const { readBible, plainVerse } = require('../../dist-electron/main/bibleFile.js')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kns-biblia-test-'))
function make(file, sql, rows, insert) { const f = path.join(dir, file), db = new DatabaseSync(f); db.exec(sql); const st = db.prepare(insert); for (const r of rows) st.run(...r); db.close(); return fs.readFileSync(f) }
function zip(name, data) {
  const n = Buffer.from(name), c = zlib.deflateRawSync(data), l = Buffer.alloc(30), h = Buffer.alloc(46), e = Buffer.alloc(22)
  l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt32LE(c.length, 18); l.writeUInt32LE(data.length, 22); l.writeUInt16LE(n.length, 26)
  h.writeUInt32LE(0x02014b50, 0); h.writeUInt16LE(8, 10); h.writeUInt32LE(c.length, 20); h.writeUInt32LE(data.length, 24); h.writeUInt16LE(n.length, 28)
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(1, 8); e.writeUInt16LE(1, 10); e.writeUInt32LE(46 + n.length, 12); e.writeUInt32LE(30 + n.length + c.length, 16)
  return Buffer.concat([l, n, c, h, n, e])
}
let ok = 0
const t = (name, fn) => { try { fn(); ok++; console.log('ok   ' + name) } catch (e) { console.log('ŹLE  ' + name + ': ' + e.message); process.exitCode = 1 } }
const BIBLE = 'create table Bible(Book int, Chapter int, Verse int, Scripture text); create table Details(Title text, Abbreviation text);'
const my = make('snp.bbl.mybible', BIBLE + "insert into Details values('Stare i Nowe Przymierze','SNP')", [[1, 1, 1, '<TS>Nagłówek<Ts>Próba <FR>żółta<Fr> łódka<RF q=a>przypis<Rf>.<CM>'], [1, 1, 3, 'trzeci'], [43, 3, 16, 'Tekst próbny'], [1, 0, 0, 'wstęp']], 'insert into Bible values(?,?,?,?)')
t('MySword: nazwa, źródło, tekst bez nagłówków i przypisów', () => { const d = readBible(my, 'C:/x/snp.bbl.mybible').data; assert.equal(d.name, 'Stare i Nowe Przymierze (SNP)'); assert.match(d.note, /Ewangeliczny Instytut/); assert.deepEqual(d.books[0].chapters[0], ['Próba żółta łódka.', '', 'trzeci']); assert.equal(d.books[1].index, 42); assert.equal(d.books[1].chapters[2][15], 'Tekst próbny') })
t('ten sam moduł w .zip', () => assert.equal(readBible(zip('snp.bbl.mybible', my), 'a.zip').data.books.length, 2))
t('zip bez Biblii mówi, co jest nie tak', () => assert.throws(() => readBible(zip('a.txt', Buffer.from('x')), 'a.zip'), /nie ma Biblii/))
t('dosłowny ma inną nazwę', () => { const b = make('d.bbl.mybible', BIBLE + "insert into Details values('Przekład dosłowny','SNPD')", [[1, 1, 1, 'a']], 'insert into Bible values(?,?,?,?)'); assert.match(readBible(b, 'd.bbl.mybible').data.name, /SNPD/) })
t('e-Sword: RTF z polskimi znakami', () => assert.equal(plainVerse("{\\cf6 Za\\'bf\\'f3\\'b3\\'e6} g\\u281?\\u347?l\\u261? ja\\'9f\\'f1\\par"), 'Zażółć gęślą jaźń'))
t('zaszyfrowany moduł: jasny komunikat', () => { const b = make('z.bblx', BIBLE, [[1, 1, 1, Buffer.from([1, 2])]], 'insert into Bible values(?,?,?,?)'); assert.throws(() => readBible(b, 'z.bblx'), /zaszyfrowany/) })
t('MyBible: numery co 10 przy 66 księgach', () => { const rows = Array.from({ length: 66 }, (_, i) => [(i + 1) * 10, 1, 1, 'w<S>12</S> ' + i]); const b = make('m.SQLite3', "create table verses(book_number,chapter,verse,text); create table info(name,value); insert into info values('description','Próbna')", rows, 'insert into verses values(?,?,?,?)'); const d = readBible(b, 'm.SQLite3').data; assert.equal(d.name, 'Próbna'); assert.equal(d.books[65].index, 65); assert.equal(d.books[65].chapters[0][0], 'w 65') })
t('XML zostaje dla panelu', () => assert.match(readBible(Buffer.from('<?xml version="1.0"?><bible/>'), 'a.xml').text, /<bible/))
fs.rmSync(dir, { recursive: true, force: true })
console.log(ok + '/8'); process.exit(process.exitCode || 0)
