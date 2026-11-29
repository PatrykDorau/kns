// Przesyłanie bezpośrednie: pliki rzutnika do Streamu prosto między komputerami (WebRTC, kanał danych — jak „Obraz
// rzutnika”, tylko pliki zamiast obrazu ekranu). Bez Dysku Google: jedno przesłanie zamiast wysłania i pobrania,
// w tej samej sieci (zwykle w kościele) w kilkanaście sekund, bez zajmowania łącza do internetu.
// Zestawienie połączenia idzie kanałem na żywo rzutnika (ten sam klucz co napisy); same pliki — już nie przez serwer.
// Stream prosi o plik ({ get }), rzutnik odsyła { meta, size }, kawałki binarne i { end } — po jednym pliku naraz.
import { api } from '@/stores'

export const DIRECT_ICE: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }]
const CHUNK = 64 * 1024, READ = 1 << 20, HIGH = 8 << 20

/* ---------- rzutnik: udostępnianie ---------- */
export interface DirectPeer { id: string, name: string, state: string, file: string, pct: number, blocked: boolean }
export function serveDirect(o: {
  send: (m: any) => void, pathOf: (name: string) => string | null, labelOf: (name: string) => string,
  cap: () => number, blocked: (id: string) => boolean, onState: (peers: DirectPeer[]) => void, ice?: RTCIceServer[],
}) {
  const peers = new Map<string, { pc: RTCPeerConnection, dc: RTCDataChannel, info: DirectPeer, queue: any[], busy: boolean }>()
  const report = () => o.onState([...peers.values()].map(p => ({ ...p.info })))
  function drop(id: string) { const p = peers.get(id); if (!p) return; try { p.pc.close() } catch { /* */ } peers.delete(id); report() }
  async function serve(p, req) {
    const { dc, info } = p
    const path = o.pathOf(req.get)
    if (!path) { dc.send(JSON.stringify({ err: req.rid, missing: true })); return }
    info.file = o.labelOf(req.get); info.pct = 0; report()
    let off = 0, size = 0, t0 = performance.now(), sent = 0
    try {
      do {
        const r = await api.mirrorRead(path, off, READ)
        if (!r || r.error || !r.data) throw new Error(r?.error || 'odczyt')
        size = r.size
        if (off === 0) dc.send(JSON.stringify({ meta: req.rid, size }))
        const u8 = r.data
        for (let i = 0; i < u8.length; i += CHUNK) {
          if (dc.readyState !== 'open') throw new Error('zamknięte')
          if (dc.bufferedAmount > HIGH) await new Promise(res => dc.addEventListener('bufferedamountlow', res, { once: true }))
          dc.send(u8.subarray(i, i + CHUNK))
          sent += Math.min(CHUNK, u8.length - i)
          const cap = o.cap() // tempo: przy nadającym Streamie łagodniej (Wi-Fi wspólne z transmisją)
          if (cap) { const wait = (sent / cap) * 1000 - (performance.now() - t0); if (wait > 0) await new Promise(res => setTimeout(res, wait)) }
        }
        off += u8.length
        const pct = size ? Math.round((off / size) * 100) : 100
        if (pct !== info.pct) { info.pct = pct; report() }
      } while (off < size)
      dc.send(JSON.stringify({ end: req.rid }))
    } catch (e) { try { dc.send(JSON.stringify({ err: req.rid, error: String(e?.message || e) })) } catch { /* zamknięte */ } }
    info.file = ''; info.pct = 0; report()
  }
  async function pumpPeer(p) {
    if (p.busy) return
    p.busy = true
    try { while (p.queue.length) await serve(p, p.queue.shift()) } finally { p.busy = false }
  }
  async function hello(m) {
    const id = String(m.id || '')
    if (!id) return
    const known = peers.get(id)
    if (known) { known.info.name = m.name || known.info.name; known.info.blocked = o.blocked(id) }
    if (o.blocked(id)) {
      // komputer wyłączony z wysyłania: zostaje na liście (żeby dało się go włączyć), bez połączenia
      if (known) { try { known.pc.close() } catch { /* */ } known.info.state = 'off'; report() }
      else { peers.set(id, { pc: null, dc: null, info: { id, name: m.name || 'Stream', state: 'off', file: '', pct: 0, blocked: true }, queue: [], busy: false }); report() }
      return
    }
    if (known?.dc?.readyState === 'open') return
    if (known) { try { known.pc?.close() } catch { /* */ } }
    const pc = new RTCPeerConnection({ iceServers: o.ice ?? DIRECT_ICE })
    const dc = pc.createDataChannel('pliki', { ordered: true })
    dc.binaryType = 'arraybuffer'; dc.bufferedAmountLowThreshold = 1 << 20
    const p = { pc, dc, info: { id, name: m.name || 'Stream', state: 'łączę', file: '', pct: 0, blocked: false }, queue: [], busy: false }
    peers.set(id, p); report()
    pc.onicecandidate = e => { if (e.candidate) o.send({ t: 'dc-ice', to: id, c: e.candidate.toJSON() }) }
    pc.onconnectionstatechange = () => { if (peers.get(id) !== p) return; if (pc.connectionState === 'failed') { p.info.state = 'nie przeszło przez sieć'; report() } }
    dc.onopen = () => { p.info.state = 'połączony'; report() }
    dc.onclose = () => { if (peers.get(id) === p) { p.info.state = 'rozłączony'; report() } }
    dc.onmessage = e => { if (typeof e.data !== 'string') return; try { const r = JSON.parse(e.data); if (r.get) { p.queue.push(r); pumpPeer(p) } } catch { /* */ } }
    await pc.setLocalDescription(await pc.createOffer())
    o.send({ t: 'dc-offer', to: id, sdp: pc.localDescription.sdp })
  }
  return {
    onMsg(m) {
      if (m?.t === 'dc-hello') hello(m).catch(() => {})
      else if (m?.t === 'dc-answer') peers.get(m.id)?.pc?.setRemoteDescription({ type: 'answer', sdp: m.sdp }).catch(() => {})
      else if (m?.t === 'dc-ice' && m.from) peers.get(m.from)?.pc?.addIceCandidate(m.c).catch(() => {})
    },
    // ile komputerów ze Streamem ma otwarte połączenie bezpośrednie
    connected: () => [...peers.values()].filter(p => p.dc?.readyState === 'open').length,
    reblock() { for (const [id, p] of peers) if (o.blocked(id) && p.dc) { try { p.pc.close() } catch { /* */ } p.dc = null; p.info.state = 'off'; p.info.blocked = true } else if (!o.blocked(id)) p.info.blocked = false; report() },
    close() { for (const id of [...peers.keys()]) drop(id) },
  }
}

/* ---------- Stream: odbiór ---------- */
export function clientDirect(o: { id: string, name: () => string, send: (m: any) => void, onState: () => void, ice?: RTCIceServer[] }) {
  let pc: RTCPeerConnection | null = null, dc: RTCDataChannel | null = null, rid = 0
  let cur: null | { rid: number, name: string, size: number, got: number, flushed: number, parts: Uint8Array[], pend: number, writes: Promise<any>, onProgress: (got: number, total: number) => void, done: (r: any) => void, timer: any } = null
  const waiting: (() => void)[] = []
  const fail = (error: string) => { if (!cur) return; const c = cur; cur = null; clearTimeout(c.timer); c.done({ error }); waiting.shift()?.() }
  function flush(c, force = false) {
    if (!c.pend || (!force && c.pend < READ)) return
    const buf = new Uint8Array(c.pend); let at = 0
    for (const p of c.parts) { buf.set(p, at); at += p.length }
    const off = c.flushed; c.flushed += c.pend; c.parts = []; c.pend = 0
    c.writes = c.writes.then(r => (r?.error ? r : api.mirrorWrite(c.name, off, buf)))
  }
  function onData(e: MessageEvent) {
    const c = cur
    if (!c) return
    if (typeof e.data === 'string') {
      let m: any = {}
      try { m = JSON.parse(e.data) } catch { return }
      if (m.meta === c.rid) { c.size = m.size; clearTimeout(c.timer); c.onProgress(0, c.size); if (!c.size) { /* pusty plik */ } }
      else if (m.err === c.rid) fail(m.missing ? 'missing' : m.error || 'błąd rzutnika')
      else if (m.end === c.rid) {
        flush(c, true)
        cur = null
        c.writes.then(async r => (r?.error ? r : api.mirrorCommit(c.name, c.size))).then(r => c.done(r?.path ? { path: r.path } : { error: r?.error || 'zapis' }), err => c.done({ error: String(err?.message || err) })).finally(() => waiting.shift()?.())
      }
      return
    }
    const u8 = new Uint8Array(e.data as ArrayBuffer)
    c.parts.push(u8); c.pend += u8.length; c.got += u8.length
    c.onProgress(c.got, c.size)
    flush(c)
  }
  async function onOffer(m) {
    try { pc?.close() } catch { /* */ }
    const p = new RTCPeerConnection({ iceServers: o.ice ?? DIRECT_ICE })
    pc = p; dc = null
    p.onicecandidate = e => { if (e.candidate) o.send({ t: 'dc-ice', from: o.id, c: e.candidate.toJSON() }) }
    p.ondatachannel = e => {
      if (pc !== p) return
      dc = e.channel; dc.binaryType = 'arraybuffer'
      dc.onmessage = onData
      dc.onopen = () => o.onState()
      dc.onclose = () => { if (pc === p) { dc = null; fail('połączenie zerwane'); o.onState() } }
      if (dc.readyState === 'open') o.onState()
    }
    p.onconnectionstatechange = () => { if (pc === p && ['failed', 'closed'].includes(p.connectionState)) { dc = null; fail('połączenie zerwane'); o.onState() } }
    await p.setRemoteDescription({ type: 'offer', sdp: m.sdp })
    await p.setLocalDescription(await p.createAnswer())
    o.send({ t: 'dc-answer', id: o.id, sdp: p.localDescription.sdp })
  }
  return {
    // prośba o połączenie (do skutku — rzutnik mógł włączyć się później)
    hello() { if (dc?.readyState !== 'open') o.send({ t: 'dc-hello', id: o.id, name: o.name() }) },
    onMsg(m) {
      if (m?.t === 'dc-offer' && m.to === o.id) onOffer(m).catch(() => {})
      else if (m?.t === 'dc-ice' && m.to === o.id) pc?.addIceCandidate(m.c).catch(() => {})
    },
    connected: () => dc?.readyState === 'open',
    // pobranie pliku; { path } albo { error } (error === 'missing' — rzutnik nie ma takiego pliku)
    async get(name: string, onProgress: (got: number, total: number) => void = () => {}): Promise<{ path?: string, error?: string }> {
      while (cur) await new Promise<void>(res => waiting.push(res))
      if (dc?.readyState !== 'open') { waiting.shift()?.(); return { error: 'brak połączenia bezpośredniego' } }
      return new Promise(done => {
        const r = ++rid
        cur = { rid: r, name, size: 0, got: 0, flushed: 0, parts: [], pend: 0, writes: Promise.resolve(), onProgress, done, timer: setTimeout(() => { if (cur?.rid === r) fail('rzutnik nie odpowiada') }, 15000) }
        dc.send(JSON.stringify({ get: name, rid: r }))
      })
    },
    close() { fail('zamknięte'); try { pc?.close() } catch { /* */ } pc = null; dc = null },
  }
}
