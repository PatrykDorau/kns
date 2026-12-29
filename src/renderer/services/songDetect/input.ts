// Wejście dźwięku dla wykrywania pieśni: wybrane urządzenie → 16 kHz mono → ostatnie sekundy w pamięci (nigdzie niezapisywane).
// Osobno od dźwięku transmisji (services/studio/audio.ts) — Windows pozwala obu słuchać tego samego urządzenia.
const RATE = 16000
const WORKLET = `class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Int16Array(1600); this.n = 0 }
  process(inputs) {
    const ch = inputs[0]
    if (!ch.length) return true
    for (let i = 0; i < ch[0].length; i++) {
      let v = 0
      for (const c of ch) v += c[i]
      this.buf[this.n++] = Math.max(-1, Math.min(1, v / ch.length)) * 32767
      if (this.n === this.buf.length) { this.port.postMessage(this.buf.buffer, [this.buf.buffer]); this.buf = new Int16Array(1600); this.n = 0 }
    }
    return true
  }
}
registerProcessor('tap', Tap)`

export const inputs = async () => (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications')

export const dbOf = (pcm: Int16Array) => {
  let sum = 0
  for (let i = 0; i < pcm.length; i++) sum += (pcm[i] / 32768) ** 2
  return sum ? 10 * Math.log10(sum / pcm.length) : -100
}

export interface Tap { last: (sec: number) => Int16Array | null, stop: () => void }
// level — poziom co 0,1 s; ended — urządzenie zniknęło (wyjęty kabel)
export async function openInput(label: string, keepSec: number, level: (db: number) => void, ended: () => void): Promise<Tap> {
  const dev = (await inputs()).find(d => d.label === label)
  if (!dev) throw new Error('nie ma teraz wejścia „' + label + '”')
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: dev.deviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false })
  const ac = new AudioContext({ sampleRate: RATE })
  let blocks: Int16Array[] = []
  const stop = () => { blocks = []; stream.getTracks().forEach(t => { t.onended = null; t.stop() }); ac.close().catch(() => {}) }
  try {
    await ac.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' })))
    const tap = new AudioWorkletNode(ac, 'tap', { numberOfInputs: 1, numberOfOutputs: 0 })
    tap.port.onmessage = e => {
      const b = new Int16Array(e.data)
      blocks.push(b)
      if (blocks.length > keepSec * 10) blocks.shift()
      level(dbOf(b))
    }
    ac.createMediaStreamSource(stream).connect(tap)
    stream.getAudioTracks()[0].onended = () => { stop(); ended() }
    if (ac.state === 'suspended') await ac.resume()
  } catch (e) { stop(); throw e }
  return {
    stop,
    last(sec) {
      const n = Math.round(sec * 10)
      if (blocks.length < n) return null
      const out = new Int16Array(n * 1600)
      blocks.slice(-n).forEach((b, i) => out.set(b, i * 1600))
      return out
    },
  }
}
