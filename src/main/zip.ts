// Mały zapis ZIP (bez dodatkowej biblioteki). Kompresja idzie poza głównym wątkiem, a treść przychodzi kawałkami —
// eksport w trakcie transmisji nie może zatrzymać procesu, który podaje klatki do kodera.
import fs from 'node:fs'
import zlib from 'node:zlib'
import { once } from 'node:events'

export interface ZipItem { name: string, data: string | (() => AsyncIterable<string>) }
const crc = (b: Buffer, from: number): number => (zlib as any).crc32(b, from)

export async function writeZip(file: string, items: ZipItem[]) {
  const out = await fs.promises.open(file, 'w'), dir: Buffer[] = [], d = new Date()
  const time = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, date = (d.getFullYear() - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate()
  let at = 0, n = 0
  try {
    for (const it of items) {
      const z = zlib.createDeflateRaw({ level: 6 }), parts: Buffer[] = []
      let sum = 0, size = 0
      z.on('data', (b: Buffer) => parts.push(b))
      const done = once(z, 'end')
      const put = async (s: string) => { const b = Buffer.from(s, 'utf8'); if (!b.length) return; sum = crc(b, sum); size += b.length; if (!z.write(b)) await once(z, 'drain') }
      if (typeof it.data === 'string') await put(it.data)
      else for await (const s of it.data()) await put(s)
      z.end(); await done
      const body = Buffer.concat(parts), name = Buffer.from(it.name, 'utf8'), h = Buffer.alloc(26)
      h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(8, 4); h.writeUInt16LE(time, 6); h.writeUInt16LE(date, 8)
      h.writeUInt32LE(sum >>> 0, 10); h.writeUInt32LE(body.length, 14); h.writeUInt32LE(size, 18); h.writeUInt16LE(name.length, 22)
      const local = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), h, name, body])
      const tail = Buffer.alloc(14); tail.writeUInt32LE(at, 10) // bez komentarza i atrybutów, miejsce pliku w archiwum
      dir.push(Buffer.concat([Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), h, tail, name]))
      await out.write(local); at += local.length; n++
    }
    const cd = Buffer.concat(dir), end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(n, 8); end.writeUInt16LE(n, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(at, 16)
    await out.write(cd); await out.write(end)
  } finally { await out.close() }
}
