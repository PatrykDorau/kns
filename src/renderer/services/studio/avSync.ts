// Pomiar rozjazdu obrazu z dźwiękiem: telefon z otwartą stroną /synchro błyska i pika, kamera to widzi, mikrofon słyszy.
// Mierzymy przed suwakiem „Dźwięk względem obrazu”, więc wynik mówi wprost, jak go ustawić.
import { reactive } from 'vue'
import { settings } from '@/stores'
import { cameraVideo } from './camera'
import { DELAY_MAX, micTap, setDelay } from './audio'
import { BeepFinder, measure, type VideoSample } from './avSyncMath'

export const SYNC_PAGE = 'https://kns-nabo.netlify.app/synchro'
// stała różnica dróg w aplikacji między miejscem pomiaru a gotową transmisją (sprawdza ją tests/electron/test-synchro.mjs)
const PATH_MS = 0
const GX = 48, GY = 27, KEEP_MS = 16000

export const avSync = reactive({ on: false, beeps: 0, picture: false, ms: null as number | null, spread: 0, done: false })
let stop: (() => void) | null = null

const TAP = `class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.n = 0; this.re = 0; this.im = 0; this.p = 0; this.i = 0 }
  process(inputs) {
    const ch = inputs[0]; if (!ch.length) return true
    const l = ch[0], r = ch[1] || l
    for (let i = 0; i < l.length; i++) {
      const x = (l[i] + r[i]) / 2, a = 2 * Math.PI * (this.i++ % 24) / 24
      this.re += x * Math.cos(a); this.im += x * Math.sin(a); this.p += x * x
      if (++this.n === 480) { this.port.postMessage([(currentFrame + i - 480) / sampleRate * 1000, 2 * (this.re * this.re + this.im * this.im) / 480 / 480, this.p / 480]); this.n = 0; this.re = this.im = this.p = 0 }
    }
    return true
  }
}
registerProcessor('kns-tap', Tap)`

export async function startSync() {
  stopSync()
  Object.assign(avSync, { on: true, beeps: 0, picture: false, ms: null, spread: 0, done: false })
  let live = true
  const video: VideoSample[] = [], finder = new BeepFinder()
  const c = document.createElement('canvas'); c.width = GX; c.height = GY
  const x = c.getContext('2d', { willReadFrequently: true })!
  let seen: HTMLVideoElement | null = null, req = 0
  const frame = () => {
    if (!live || !seen) return
    x.drawImage(seen, 0, 0, GX, GY)
    const d = x.getImageData(0, 0, GX, GY).data, px = new Uint8Array(GX * GY), t = performance.now()
    for (let i = 0, p = 0; i < px.length; i++, p += 4) px[i] = d[p] * 0.299 + d[p + 1] * 0.587 + d[p + 2] * 0.114
    video.push({ t, px })
    while (video.length && t - video[0].t > KEEP_MS) video.shift()
    req = seen.requestVideoFrameCallback(frame)
  }
  // zegar dźwięku → zegar okna: paczki bywają spóźnione, nigdy za wczesne, więc prawdę mówi najmniejsza różnica
  let shift = Infinity
  const raw: [number, number, number][] = []
  const untap = await micTap(TAP, 'kns-tap', (m: [number, number, number]) => { shift = Math.min(shift, performance.now() - m[0]); raw.push(m) })
  if (!live || !avSync.on) { untap(); return }
  const timer = window.setInterval(() => {
    const v = cameraVideo()
    if (v !== seen) { if (seen) seen.cancelVideoFrameCallback(req); seen = v; video.length = 0; if (v) req = v.requestVideoFrameCallback(frame) } // kamera otwarta od nowa
    for (const m of raw.splice(0)) finder.push(m[0], m[1], m[2])
    const now = performance.now(), beeps = finder.beeps.map(b => b + shift).filter(b => now - b < KEEP_MS)
    avSync.beeps = beeps.length
    avSync.picture = !!video.length && now - video[video.length - 1].t < 1000
    const r = measure(video, beeps)
    if (r && r.spread <= 30) { avSync.ms = r.ms + PATH_MS; avSync.spread = r.spread }
    else if (!avSync.done) avSync.ms = null
  }, 1000)
  stop = () => { live = false; clearInterval(timer); untap(); if (seen) seen.cancelVideoFrameCallback(req) }
}
export function stopSync() { stop?.(); stop = null; avSync.on = false }

// zmierzony rozjazd → ustawienie suwaka (dodatni pomiar: dźwięk spóźniony, więc trzeba go przyspieszyć)
export const syncTarget = () => (avSync.ms == null ? null : Math.max(-DELAY_MAX, Math.min(DELAY_MAX, -Math.round(avSync.ms / 10) * 10)))
export function applySync() { const t = syncTarget(); if (t == null) return; setDelay(t); avSync.done = true }
export const syncNow = () => settings.audioDelay || 0
