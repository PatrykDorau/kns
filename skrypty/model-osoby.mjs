// Model wykrywania osób (YOLOX-nano, Megvii, Apache 2.0) z wejścia 416 × 416 na dowolne: cały kadr 416 × 256 (obraz jest 16:9, kwadrat
// liczyłby w 40% szary margines) i wycinek wokół osoby 256 × 160. Wagi bez zmian; rozmiary wejścia i wyjścia stają się nazwami, a zapisane pośrednie znikają.
// node skrypty/model-osoby.mjs yolox_nano.onnx src/renderer/assets/model/yolox_nano.onnx
// Oryginał: github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_nano.onnx (sha256 c789161e…8a0b7d)
import fs from 'node:fs'

const varint = (b, i) => { let v = 0, m = 1; for (;;) { const x = b[i++]; v += (x & 127) * m; m *= 128; if (x < 128) return [v, i] } }
const enc = v => { const o = []; do { o.push((v % 128) | (v >= 128 ? 128 : 0)); v = Math.floor(v / 128) } while (v); return Buffer.from(o) }
// pola wiadomości protobuf: [numer, surowe bajty całego pola, treść (dla pól z długością)]
function* fields(b) {
  for (let i = 0; i < b.length;) {
    const from = i; let tag, n; [tag, i] = varint(b, i)
    const kind = tag & 7; let body = null
    if (kind === 0) [, i] = varint(b, i)
    else if (kind === 2) { [n, i] = varint(b, i); body = b.subarray(i, i + n); i += n } else i += kind === 5 ? 4 : 8
    yield [tag >> 3, b.subarray(from, i), body]
  }
}
const put = (no, body) => Buffer.concat([enc(no * 8 + 2), enc(body.length), body])
// liczba (08 …) → jednoliterowa nazwa (12 01 x): tyle samo bajtów, więc długości wokół się nie zmieniają
const swap = (b, from, name) => { const a = Buffer.concat([Buffer.from([8]), enc(from)]), i = b.indexOf(a); if (i < 0 || a.length !== 3) throw new Error('nie ma rozmiaru ' + from); const c = Buffer.from(b); c.set([0x12, 1, name.charCodeAt(0)], i); return c }
const graph = b => Buffer.concat([...fields(b)].flatMap(([no, raw, body]) => no === 13 ? [] : no === 11 ? [put(11, swap(swap(body, 416, 'h'), 416, 'w'))] : no === 12 ? [put(12, swap(body, 3549, 'n'))] : [raw]))
const [, , src, dst] = process.argv
fs.writeFileSync(dst, Buffer.concat([...fields(fs.readFileSync(src))].map(([no, raw, body]) => no === 7 ? put(7, graph(body)) : raw)))
