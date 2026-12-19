// Ramki DJI (DUML v1), którymi gimbal DJI RS rozmawia przez Bluetooth (kanał 0xfff0: fff5 — zapis, fff4 — odpowiedzi).
// Układ: 55 | długość (10 bitów) + wersja | CRC8 nagłówka | nadawca | odbiorca | numer (2) | rodzaj | zestaw | polecenie | dane | CRC16.
// Sumy kontrolne: CRC8 (wielomian odwrócony 0x8C, start 0x77) i CRC16 (odwrócony 0x8408, start 0x3692) — sprawdzone na ramkach z RS 4.
// Bez zależności — test: node tests/electron/test-gimbal.cjs

export const APP = 0x02, GIMBAL = 0x04 // nadawca „aplikacja” i odbiorca „gimbal”

export interface Frame { src: number, dst: number, seq: number, attr: number, set: number, id: number, data: Uint8Array }

export function crc8(b: Uint8Array, n = b.length) {
  let c = 0x77
  for (let i = 0; i < n; i++) { c ^= b[i]; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0x8c : c >>> 1 }
  return c
}
export function crc16(b: Uint8Array, n = b.length) {
  let c = 0x3692
  for (let i = 0; i < n; i++) { c ^= b[i]; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0x8408 : c >>> 1 }
  return c
}

// attr 0x40 — prośba o potwierdzenie po wykonaniu
export function build(set: number, id: number, data: ArrayLike<number> = [], seq = 0, attr = 0x40, src = APP, dst = GIMBAL) {
  const len = 13 + data.length
  const f = new Uint8Array(len)
  f[0] = 0x55; f[1] = len & 0xff; f[2] = ((len >> 8) & 0x03) | (1 << 2)
  f[3] = crc8(f, 3)
  f[4] = src; f[5] = dst; f[6] = seq & 0xff; f[7] = (seq >> 8) & 0xff
  f[8] = attr; f[9] = set; f[10] = id
  f.set(Array.from(data), 11)
  const c = crc16(f, len - 2)
  f[len - 2] = c & 0xff; f[len - 1] = c >> 8
  return f
}

// Powiadomienia Bluetooth sklejają kilka ramek albo tną jedną na części — parser zbiera bajty i oddaje całe, poprawne ramki.
export function createParser(onFrame: (f: Frame) => void) {
  let buf = new Uint8Array(0)
  return (chunk: Uint8Array) => {
    const next = new Uint8Array(buf.length + chunk.length); next.set(buf); next.set(chunk, buf.length); buf = next
    for (;;) {
      const start = buf.indexOf(0x55)
      if (start < 0) { buf = new Uint8Array(0); return }
      if (start) buf = buf.slice(start)
      if (buf.length < 4) return
      if (crc8(buf, 3) !== buf[3]) { buf = buf.slice(1); continue }
      const len = (buf[1] | (buf[2] << 8)) & 0x3ff
      if (len < 13) { buf = buf.slice(1); continue }
      if (buf.length < len) return
      const f = buf.slice(0, len)
      if (crc16(f, len - 2) !== (f[len - 2] | (f[len - 1] << 8))) { buf = buf.slice(1); continue }
      buf = buf.slice(len)
      onFrame({ src: f[4], dst: f[5], seq: f[6] | (f[7] << 8), attr: f[8], set: f[9], id: f[10], data: f.slice(11, len - 2) })
    }
  }
}

const i16 = (b: Uint8Array, o: number) => { const v = b[o] | (b[o + 1] << 8); return v & 0x8000 ? v - 0x10000 : v }
const le16 = (v: number) => { const x = Math.round(v) & 0xffff; return [x & 0xff, x >> 8] }
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

// Polecenia (zestaw 0x04 — gimbal). Opisy z projektów, które sprawdziły je na RS 3 / RS 4 mini / RS 4 Pro:
// github.com/aronesztergomi/DJI-Ronin-Bluetooth-Connector, github.com/jonaskroedel/rs4-remote, github.com/tlacassi/ronin-c6.
export const CMD = { speed: 0x0c, goto: 0x14, center: 0x4c, focus: 0x2f, status: 0x27, pose: 0x05 }
export const FOCUS_MOTORS = [0xbf, 0xdf] // silnik ostrości/zoomu: 0xBF (RS 4 / RS 4 Pro), 0xDF (RS 3)

// Ruch z prędkością (bez potwierdzenia, wysyłać co ~100 ms, póki trzymany przycisk): obrót, przechył, pochylenie
// w jednostkach gimbala (ok. 0,1°/s; ± do ~600), flaga 0x80 — sterowanie, 0x00 — oddanie sterowania.
export function speedData(yaw: number, roll: number, pitch: number, active = true) {
  return [...le16(clamp(yaw, -1000, 1000)), ...le16(clamp(roll, -1000, 1000)), ...le16(clamp(pitch, -1000, 1000)), active ? 0x80 : 0x00]
}

// Ustawienie kąta (bezwzględnie, w stopniach od położenia „na wprost”) w podanym czasie: 0,1° i 0,1 s, bajt sterujący 0x05.
export function gotoData(yaw: number, roll: number, pitch: number, seconds = 1) {
  return [...le16(clamp(yaw, -180, 180) * 10), ...le16(clamp(roll, -180, 180) * 10), ...le16(clamp(pitch, -180, 180) * 10), 0x05, clamp(Math.round(seconds * 10), 1, 100)]
}

// 0x4C: [tryb, polecenie] — 0xFE = bez zmiany. Tryb: 0x00 Lock (trzyma kierunek, gdy rusza się rączka), 0x02 Follow (pan podąża
// za rączką, jak domyślnie). Polecenie 0x01 — powrót na środek.
export const centerData = () => [0xfe, 0x01]
export const modeData = (lock: boolean) => [lock ? 0x00 : 0x02, 0xfe]

// Silnik ostrości/zoomu: pozycja 0–4095 (silnik musi być skalibrowany na ekranie gimbala).
export function focusData(pos: number) { return [0x01, 0x00, 0x02, ...le16(clamp(Math.round(pos), 0, 4095))] }

// Stan (0x27 — gimbal wysyła sam kilka razy na sekundę): blokada osi, ochrona silników, uśpienie.
export function readStatus(d: Uint8Array) {
  if (d.length < 5) return null
  return { locked: (d[0] & 0x07) !== 0, protect: (d[1] & 0x04) !== 0, asleep: (d[4] & 0x01) !== 0 }
}

// Położenie (0x05, ok. raz na sekundę): trzy liczby w 0,1° — obrót = 3., przechył = 2., pochylenie = 1800 − 1. (jak w rs4-remote).
export function readPose(d: Uint8Array) {
  if (d.length < 6) return null
  let tilt = 1800 - i16(d, 0); if (tilt > 1800) tilt -= 3600; if (tilt < -1800) tilt += 3600
  return { yaw: i16(d, 4) / 10, roll: i16(d, 2) / 10, pitch: tilt / 10 }
}

// Stan silnika ostrości (0x2F z danymi 09 00 …): stan (3 — skalibrowany) i pozycja (int32; 0x7fffffff — nieznana).
export function readFocus(d: Uint8Array) {
  if (d.length < 7 || d[0] !== 0x09) return null
  const pos = (d[3] | (d[4] << 8) | (d[5] << 16) | (d[6] << 24)) | 0
  // stan 3 — skalibrowany; w innym stanie pozycja bywa przypadkowa
  return { mode: d[1], calibrated: d[2] === 3, pos: d[2] !== 3 || pos === 0x7fffffff ? null : pos }
}

export const hex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, '0')).join('')
