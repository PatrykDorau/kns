// Model wykrywania osób (YOLOX-nano, Megvii, Apache 2.0) z wejścia 416 × 416 na 416 × 256: obraz kamery jest 16:9, więc kwadrat
// liczyłby w 40% szary margines. Wagi bez zmian; zmienia się rozmiar wejścia i wyjścia, a zapisane rozmiary pośrednie znikają.
// node skrypty/model-osoby.mjs yolox_nano.onnx src/renderer/assets/model/yolox_nano_416x256.onnx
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
const swap = (b, from, to) => { const a = Buffer.concat([Buffer.from([8]), enc(from)]), i = b.indexOf(a); if (i < 0) throw new Error('nie ma rozmiaru ' + from); const c = Buffer.from(b); Buffer.concat([Buffer.from([8]), enc(to)]).copy(c, i); return c }
const graph = b => Buffer.concat([...fields(b)].flatMap(([no, raw, body]) => no === 13 ? [] : no === 11 ? [put(11, swap(body, 416, 256))] : no === 12 ? [put(12, swap(body, 3549, 2184))] : [raw]))
const [, , src, dst] = process.argv
fs.writeFileSync(dst, Buffer.concat([...fields(fs.readFileSync(src))].map(([no, raw, body]) => no === 7 ? put(7, graph(body)) : raw)))
