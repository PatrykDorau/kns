// Test ramek gimbala DJI (src/renderer/services/gimbal/duml.ts) — bez urządzenia: node tests/electron/test-gimbal.cjs
// Ramki wzorcowe nagrane z DJI RS 4 przez Bluetooth (sumy kontrolne policzone przez gimbal).
const assert = require('node:assert/strict')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const bytes = h => Uint8Array.from(Buffer.from(h.replace(/\s/g, ''), 'hex'))
const STATUS = '55 12 04 C7 04 02 7D A0 00 04 27 00 80 00 01 01 71 BF'
const BATTERY = '55 22 04 EA E5 02 21 10 00 0D 02 00 A9 1E 00 00 30 00 00 00 79 0B 00 00 80 09 00 00 C2 00 04 53 5F 26'
const TYPE_ACK = '550e04660402003080041c0187c7'

import(pathToFileURL(path.join(__dirname, '../../src/renderer/services/gimbal/duml.ts')).href).then(d => {
  for (const h of [STATUS, BATTERY, TYPE_ACK]) {
    const b = bytes(h)
    assert.equal(d.crc8(b, 3), b[3], 'CRC8 nagłówka ' + h)
    assert.equal(d.crc16(b, b.length - 2), b[b.length - 2] | (b[b.length - 1] << 8), 'CRC16 ' + h)
  }
  // zapytanie o typ gimbala (RS 4 na nie odpowiedział): 13 bajtów, poprawny nagłówek
  const q = d.build(0x04, 0x1c, [], 0x3000)
  assert.equal(q.length, 13); assert.equal(d.crc8(q, 3), q[3])

  // parser: sklejone ramki, śmieci między nimi i ramka pocięta na dwie części
  const got = []
  const feed = d.createParser(f => got.push(f))
  const all = Buffer.concat([Buffer.from([0x00, 0x13]), Buffer.from(bytes(STATUS)), Buffer.from(bytes(BATTERY)), Buffer.from(bytes(TYPE_ACK))])
  feed(Uint8Array.from(all.subarray(0, 25))); feed(Uint8Array.from(all.subarray(25)))
  assert.deepEqual(got.map(f => [f.src, f.set, f.id, f.seq]), [[0x04, 0x04, 0x27, 0xa07d], [0xe5, 0x0d, 0x02, 0x1021], [0x04, 0x04, 0x1c, 0x3000]])
  assert.equal(got[2].attr & 0x80, 0x80, 'odpowiedź ma bit potwierdzenia')
  assert.deepEqual(Array.from(got[2].data), [1])
  // zepsuta suma kontrolna — ramka odrzucona
  const bad = bytes(STATUS); bad[12] ^= 1
  const none = []; d.createParser(f => none.push(f))(bad); assert.equal(none.length, 0)

  // stan: uśpiony (bajt 4, bit 0), ochrona silników (bajt 1, bit 2)
  assert.deepEqual(d.readStatus(bytes('0084000021')), { locked: false, protect: true, asleep: true })
  assert.deepEqual(d.readStatus(bytes('0080000020')), { locked: false, protect: false, asleep: false })
  // prędkość: jak zweryfikowana ramka z RS 3 (obrót 200, flaga 0x80) — cała ramka 1:1
  assert.equal(d.hex(d.build(0x04, d.CMD.speed, d.speedData(200, 0, 0), 0x0400, 0x03)), '5514046d0204000403040cc80000000000808794')
  assert.equal(d.hex(Uint8Array.from(d.speedData(-5000, 0, 10, false))), '18fc0000' + '0a00' + '00')
  // kąt: obrót 20°, pochylenie −10°, 1,5 s → c8 00 | 00 00 | 9c ff | 05 | 0f
  assert.equal(d.hex(Uint8Array.from(d.gotoData(20, 0, -10, 1.5))), 'c80000009cff050f')
  assert.deepEqual(d.centerData(), [0xfe, 0x01])
  assert.equal(d.hex(Uint8Array.from(d.focusData(4095))), '010002ff0f')
  assert.equal(d.hex(Uint8Array.from(d.focusData(-3))), '0100020000')
  // położenie z RS 4 (złożony): 1711 / −598 / −883
  assert.deepEqual(d.readPose(bytes('af06aafd8dfc')), { yaw: -88.3, roll: -59.8, pitch: 8.9 })
  assert.deepEqual(d.readFocus(bytes('09000394000000')), { mode: 0, calibrated: true, pos: 148 })
  assert.deepEqual(d.readFocus(bytes('090203ff0f0000')), { mode: 2, calibrated: true, pos: 4095 }) // tryb Z (dioda Z na silniku)
  assert.deepEqual(d.readFocus(bytes('090000ffffff7f')), { mode: 0, calibrated: false, pos: null })
  console.log('gimbal: wszystkie testy OK')
}).catch(e => { console.error(e); process.exitCode = 1 })
