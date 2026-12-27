// Dźwięk: ATEM + filmy ze scen → PCM 48 kHz do FFmpeg; miernik poziomu i wykrywanie ciszy.
import { watch } from 'vue'
import { api, settings } from '@/stores'
import { studio } from './state'

let meter: AnalyserNode = null
let voice: AnalyserNode = null
let micGain: GainNode = null, micDelay: DelayNode = null, limiters: { node: DynamicsCompressorNode, trim: GainNode }[] = [], out: AudioNode = null
let ac: AudioContext = null, mix: GainNode = null, worklet: AudioWorkletNode = null, micSource: MediaStreamAudioSourceNode = null, micStream: MediaStream = null, mediaSources = new WeakSet()
const WORKLET = `class Pcm extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Int16Array(2048 * 2); this.n = 0 }
  process(inputs) {
    const ch = inputs[0], l = ch[0], r = ch[1] || ch[0]
    if (!l) return true
    for (let i = 0; i < l.length; i++) {
      this.buf[this.n++] = Math.max(-32768, Math.min(32767, l[i] * 32767))
      this.buf[this.n++] = Math.max(-32768, Math.min(32767, r[i] * 32767))
      if (this.n >= this.buf.length) { this.port.postMessage(this.buf.buffer, [this.buf.buffer]); this.buf = new Int16Array(2048 * 2); this.n = 0 }
    }
    return true
  }
}
registerProcessor('pcm', Pcm)`
// Ogranicznik na wyjściu: szczyty powyżej −3 dB są ściskane, więc nagły krzyk albo oklaski nie trzeszczą u widzów. Cichszych
// miejsc nie zmienia (węzeł sam podgłaśnia wynik — trim to cofa). Wyłączony — próg 0 dB i stosunek 1:1.
const LIMIT = { threshold: -3, ratio: 20 }
const makeup = () => Math.pow(1 / Math.pow(10, (LIMIT.threshold - LIMIT.threshold / LIMIT.ratio) / 20), 0.6)
function tuneLimiter({ node, trim }: { node: DynamicsCompressorNode, trim: GainNode }) {
  const on = settings.audioLimit !== false
  node.threshold.value = on ? LIMIT.threshold : 0; node.ratio.value = on ? LIMIT.ratio : 1
  trim.gain.value = on ? 1 / makeup() : 1
}
function limiter(from: AudioNode) {
  const node = ac.createDynamicsCompressor(), trim = ac.createGain()
  node.knee.value = 0; node.attack.value = 0.002; node.release.value = 0.12
  const l = { node, trim }
  tuneLimiter(l); limiters.push(l)
  from.connect(node); node.connect(trim)
  return trim
}
export function setLimit(on: boolean) { settings.audioLimit = on; limiters.forEach(tuneLimiter) }
// ile dB ogranicznik teraz ścisza (0 — nic)
export const limitNow = () => (limiters[0] ? -limiters[0].node.reduction : 0)
// Dźwięk z miksera względem obrazu, w ms. Na plus: później (kamera i ATEM oddają obraz z opóźnieniem — usta spóźniają się za głosem).
// Na minus: wcześniej (dźwięk przychodzi spóźniony) — przesuwa go dopiero wysyłka (avsync.ts), razem z całym miksem, dlatego filmy
// i muzyka dostają tu takie samo opóźnienie i zostają na swoim miejscu.
export const DELAY_MAX = 500
export function setDelay(ms: number) {
  settings.audioDelay = Math.max(-DELAY_MAX, Math.min(DELAY_MAX, Math.round(+ms || 0)))
  if (micDelay && ac) micDelay.delayTime.setTargetAtTime(micLate(), ac.currentTime, 0.03)
  clearTimeout(aheadTimer); aheadTimer = window.setTimeout(sendAhead, 300) // w czasie przesuwania suwaka — dopiero na końcu
}
let mediaDelay: DelayNode = null, media: GainNode = null, aheadTimer = 0
const micLate = () => Math.max(0, settings.audioDelay || 0) / 1000, ahead = () => Math.max(0, -(settings.audioDelay || 0))
export function sendAhead() { api.streamAhead?.(ahead()); if (mediaDelay && ac) mediaDelay.delayTime.setTargetAtTime(ahead() / 1000, ac.currentTime, 0.03) }
// podsłuch mikrofonu przed opóźnieniem — pomiar synchronizacji (avSync.ts)
export async function micTap(code: string, name: string, got: (m: any) => void) {
  await audioGraph(); await ac.resume().catch(() => {})
  if (!tapped) { await ac.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'application/javascript' }))); tapped = true }
  const n = new AudioWorkletNode(ac, name, { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit' })
  n.port.onmessage = e => got(e.data); micGain.connect(n)
  return () => { micGain.disconnect(n); n.port.onmessage = null }
}
let tapped = false
export async function audioGraph() {
  if (ac) return
  ac = new AudioContext({ sampleRate: 48000 })
  mix = ac.createGain()
  // cisza jako stałe źródło — dźwięk płynie także bez mikrofonu
  const silence = ac.createConstantSource(); silence.offset.value = 0; silence.connect(mix); silence.start()
  await ac.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' })))
  worklet = new AudioWorkletNode(ac, 'pcm', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit' })
  worklet.port.onmessage = e => { if (studio.live) api.studioAudio(new Uint8Array(e.data)) }
  // wyjście na transmisję (i odsłuch): wyciszone na scenie „Przerwa”; miernik i nagranie kamery — bez zmian
  const air = ac.createGain(); limiter(mix).connect(air); air.connect(worklet); out = air
  watch(() => studio.program.scene === 'break', off => air.gain.setTargetAtTime(off ? 0 : 1, ac.currentTime, 0.05), { immediate: true })
  // poziom dźwięku (miernik na pulpicie i ostrzeżenie o ciszy)
  meter = ac.createAnalyser(); meter.fftSize = 1024; mix.connect(meter)
  // stereo: osobno lewy i prawy kanał (miernik L/P na pulpicie)
  const split = ac.createChannelSplitter(2); mix.connect(split)
  const chans = [0, 1].map(i => { const a = ac.createAnalyser(); a.fftSize = 1024; split.connect(a, i); return a })
  const chHold = [-100, -100], chAt = [0, 0]
  voice = ac.createAnalyser(); voice.fftSize = 2048
  // wzmocnienie wejścia (suwak przy mierniku): mikser → wzmocnienie → miks
  micGain = ac.createGain(); micGain.gain.value = dbToGain(settings.studioGain || 0); micGain.connect(voice)
  micDelay = ac.createDelay(1); micDelay.delayTime.value = micLate(); micGain.connect(micDelay); micDelay.connect(mix)
  media = ac.createGain(); mediaDelay = ac.createDelay(1); mediaDelay.delayTime.value = ahead() / 1000; media.connect(mediaDelay); mediaDelay.connect(mix); sendAhead()
  const buf = new Float32Array(meter.fftSize)
  let quietSince = performance.now(), holdAt = 0
  // co 80 ms: szczyt (miernik), szczyt zapamiętany na 1,5 s, przester (≥ −1 dBFS — zostaje zapalony 3 s)
  setInterval(() => {
    meter.getFloatTimeDomainData(buf)
    let peak = 0
    for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i]))
    const db = peak > 0 ? Math.max(-100, Math.round(20 * Math.log10(peak) * 10) / 10) : -100
    const now = performance.now()
    studio.audioDb = db
    if (db >= studio.audioPeak || now - holdAt > 1500) { studio.audioPeak = db; holdAt = now }
    if (db >= -1) studio.clipAt = Date.now()
    if (db > -55) quietSince = now
    studio.silentFor = Math.floor((now - quietSince) / 1000)
    const ch = chans.map((a, i) => {
      a.getFloatTimeDomainData(buf)
      let pk = 0
      for (let j = 0; j < buf.length; j++) pk = Math.max(pk, Math.abs(buf[j]))
      const d = pk > 0 ? Math.max(-100, Math.round(20 * Math.log10(pk) * 10) / 10) : -100
      if (d >= chHold[i] || now - chAt[i] > 1500) { chHold[i] = d; chAt[i] = now }
      return d
    })
    studio.audioCh = [ch[0], ch[1], chHold[0], chHold[1]]
  }, 80)
}
// okno „wizja” (koder natywny): filmy tylko dla obrazu — dźwięk transmisji składa pulpit
let silent = false
export const setSilent = (v: boolean) => { silent = v }
export function connectMedia(el) {
  if (silent) { el.muted = true; return }
  audioGraph().then(() => { if (mediaSources.has(el)) return; mediaSources.add(el); ac.createMediaElementSource(el).connect(media) })
}
// podkład muzyczny (music.ts): element <audio> → własna głośność → miks transmisji
export async function musicNode(el: HTMLMediaElement) {
  await audioGraph()
  const gain = ac.createGain(); gain.gain.value = 0
  ac.createMediaElementSource(el).connect(gain); gain.connect(media)
  return { gain, ctx: ac }
}
// podkład z YouTube: przechwycony dźwięk odtwarzacza → własna głośność → miks transmisji
export async function musicStreamNode(stream: MediaStream) {
  await audioGraph()
  const gain = ac.createGain(); gain.gain.value = 0
  ac.createMediaStreamSource(stream).connect(gain); gain.connect(media)
  return { gain, ctx: ac }
}
// Mikrofon zniknął w trakcie (kabel USB, reset ATEM po zawieszeniu): co 3 s szukamy tego samego urządzenia i podłączamy je
// z powrotem. Nigdy innego — sam z siebie nie wejdzie mikrofon laptopa.
let opening = 0, micTimer = 0
const isAtem = (l: string) => /blackmagic|atem/i.test(l)
const micLive = () => !!micStream?.getAudioTracks().some(t => t.readyState === 'live')
async function findMic() {
  const want = settings.studioAudio
  if (opening) return
  if (!want || micLive() || settings.streamEngine === 'simple' || studio.hardware === false) { studio.micLost = false; return }
  studio.micLost = true
  try {
    const list = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications')
    const d = list.find(x => x.label === want) || (isAtem(want) ? list.find(x => isAtem(x.label)) : null)
    if (d && !opening && !micLive() && settings.studioAudio === want) await setAudio(d.deviceId)
  } catch { /* następna próba za 3 s */ }
}
export function startMicHold() { if (!micTimer) micTimer = window.setInterval(findMic, 3000) }
// mikrofon wbudowany w laptop — w transmisji prawie zawsze pomyłka (zbiera pogłos sali zamiast konsolety)
export const builtInMic = (label: string) => /microphone array|mic(rophone)? array|zestaw mikrofon|macierz mikrofon|wbudowan|built-?in|internal mic/i.test(label || '')
export async function setAudio(deviceId) {
  studio.audio = deviceId || ''
  await audioGraph()
  // Także w trakcie transmisji: nowe źródło otwierane, zanim odepniemy stare — dźwięk płynie bez przerwy
  // (mikser ma stałe źródło ciszy, więc nawet chwila bez mikrofonu nie zrywa strumienia do YouTube).
  const oldSource = micSource, oldStream = micStream
  const drop = () => { oldSource?.disconnect(); oldStream?.getTracks().forEach(tr => tr.stop()) }
  micSource = null; micStream = null
  if (!deviceId) { drop(); return }
  opening++
  try {
    // dźwięk z miksera bez „poprawiania” (bez tłumienia echa i szumów)
    const st = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: deviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2, sampleRate: 48000 }, video: false })
    if (studio.audio !== deviceId) { st.getTracks().forEach(tr => tr.stop()); return } // w międzyczasie wybrano inne
    micStream = st; studio.micLost = false
    micSource = ac.createMediaStreamSource(st)
    micSource.connect(micGain)
    if (studio.error.startsWith('Nie mogę otworzyć dźwięku')) studio.error = ''
  } catch (e) { studio.error = 'Nie mogę otworzyć dźwięku: ' + (e?.message || e) } finally { opening-- }
  drop()
}
const dbToGain = (db: number) => Math.pow(10, (Math.max(-24, Math.min(24, +db || 0))) / 20)
// Wzmocnienie wejścia w dB (−24…+24) — także w trakcie transmisji, płynnie.
export function setGain(db: number) {
  settings.studioGain = Math.max(-24, Math.min(24, Math.round(+db || 0)))
  if (micGain && ac) micGain.gain.setTargetAtTime(dbToGain(settings.studioGain), ac.currentTime, 0.05)
}
// Poziom samego mikrofonu w dB (bez podkładu) — do ściszania muzyki pod mową.
export function voiceDb() {
  if (!micSource || !voice) return -100
  const buf = new Float32Array(voice.fftSize)
  voice.getFloatTimeDomainData(buf)
  let sum = 0
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i]
  const rms = Math.sqrt(sum / buf.length)
  return rms > 0 ? 20 * Math.log10(rms) : -100
}
// przed nadawaniem: graf dźwięku gotowy i działający
export async function resumeAudio() {
  await audioGraph()
  if (ac.state === 'suspended') await ac.resume()
}
// stan dźwięku (konsola i testy)
export const audioInfo = () => ({ state: ac?.state || 'brak', rate: ac?.sampleRate, mic: micStream?.getAudioTracks().map(t => t.label + ' · ' + t.readyState + (t.muted ? ' · wyciszony' : '')) || [], settings: micStream?.getAudioTracks()[0]?.getSettings() })
// dźwięk z miksera (po wzmocnieniu, bez muzyki i filmów) — nagrywanie samej kamery (record.ts)
let recDest: MediaStreamAudioDestinationNode = null
export async function mixerTrack(): Promise<MediaStreamTrack> {
  await audioGraph()
  if (ac.state === 'suspended') await ac.resume().catch(() => {})
  if (!recDest) { recDest = ac.createMediaStreamDestination(); recDest.channelCount = 2; limiter(micDelay).connect(recDest) }
  return recDest.stream.getAudioTracks()[0]
}
// Odsłuch: dokładnie to, co idzie na stream (mikser po wzmocnieniu + muzyka + filmy) → wybrane wyjście (słuchawki),
// z własną głośnością — nie zmienia dźwięku transmisji. Osobny element <audio> z setSinkId (wybór wyjścia bez ruszania
// reszty dźwięków komputera). Po uruchomieniu aplikacji zawsze wyłączony (głośniki w sali + mikrofon = sprzężenie).
let monGain: GainNode = null, monEl: HTMLAudioElement = null
const monVol = () => Math.max(0, Math.min(1, settings.monitorVol ?? 0.8))
async function monSink() {
  if (!monEl?.setSinkId) return
  let id = ''
  if (settings.monitorOut) id = (await navigator.mediaDevices.enumerateDevices()).find(d => d.kind === 'audiooutput' && d.label === settings.monitorOut)?.deviceId || ''
  if (monEl.sinkId !== id) await monEl.setSinkId(id).catch(() => monEl.setSinkId(''))
}
export async function setMonitor(on: boolean) {
  studio.monitor = !!on
  await audioGraph()
  if (!monGain) {
    monGain = ac.createGain(); monGain.gain.value = 0
    const dest = ac.createMediaStreamDestination(); dest.channelCount = 2
    out.connect(monGain); monGain.connect(dest)
    monEl = new Audio(); monEl.srcObject = dest.stream
  }
  if (on) {
    if (ac.state === 'suspended') await ac.resume().catch(() => {})
    await monSink()
    monGain.gain.setTargetAtTime(monVol(), ac.currentTime, 0.03)
    await monEl.play().catch(e => { studio.monitor = false; studio.error = 'Odsłuch nie ruszył: ' + (e?.message || e) })
  } else { monGain.gain.setTargetAtTime(0, ac.currentTime, 0.03); setTimeout(() => { if (!studio.monitor) monEl.pause() }, 150) }
}
export const monitorInfo = () => ({ on: studio.monitor, playing: !!monEl && !monEl.paused, gain: monGain?.gain.value ?? 0, sink: monEl?.sinkId ?? '' })
export async function setMonitorOut(label: string) { settings.monitorOut = label || ''; await monSink() }
export function setMonitorVol(v: number) {
  settings.monitorVol = Math.max(0, Math.min(1, +v || 0))
  if (monGain && studio.monitor) monGain.gain.setTargetAtTime(monVol(), ac.currentTime, 0.03)
}
