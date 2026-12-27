// Obraz na telefony (WebRTC, bezpośrednio): pilot kamer i ekran kamerzysty. Kanał bazy służy tylko do zestawienia
// połączenia. Mały obraz — ok. 640 px szerokości, do 0,8 Mb/s, do 20 klatek — żeby nie zabierał internetu transmisji.
//   telefon → komputer: { t: 'want', id, v } | { t: 'src', id, v } | { t: 'answer', id, sdp } | { t: 'ice', from: id, c } | { t: 'bye', id }
//   komputer → telefon: { t: 'offer', to, sdp } | { t: 'ice', to, c }
// v — który obraz (track): domyślnie kamera z ATEM po USB. onData włącza kanał danych w tym samym połączeniu (polecenia pilota
// idą wtedy prosto do komputera, bez serwera). Ekran kamerzysty go nie ma — ten link niczym nie steruje.
import { cameraTrack } from '@/services/studio/camera'

const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }]

async function tune(sender: RTCRtpSender, track: MediaStreamTrack, big = false) { // big — multiview: małe okienka muszą być czytelne
  const w = track.getSettings().width || 1920
  const p = sender.getParameters()
  p.encodings = [{ ...(p.encodings?.[0] || {}), maxBitrate: big ? 1_500_000 : 800_000, maxFramerate: 20, scaleResolutionDownBy: Math.max(1, w / (big ? 1280 : 640)) }]
  await sender.setParameters(p).catch(() => {})
}

interface Options { max?: number, track?: (v: string) => MediaStreamTrack | null, onData?: (m: any) => void, onUse?: (views: string[]) => void }
interface Peer { pc: RTCPeerConnection, sender: RTCRtpSender | null, dc: RTCDataChannel | null, v: string }

export function videoHost(send: (m: unknown) => void, onCount: (n: number) => void, { max = 6, track = () => cameraTrack(), onData, onUse }: Options = {}) {
  const peers = new Map<string, Peer>()
  const count = () => { onCount([...peers.values()].filter(p => p.pc.connectionState === 'connected').length); onUse?.([...peers.values()].map(p => p.v)) }
  function drop(id: string) { const p = peers.get(id); if (p) { peers.delete(id); p.pc.close(); count() } }
  function show(p: Peer) {
    const tr = track(p.v)
    if (p.sender && p.sender.track !== tr) p.sender.replaceTrack(tr).then(() => tr && tune(p.sender!, tr, p.v === 'multi')).catch(() => {})
  }
  async function onMsg(m: any) {
    const id = String(m.id || m.from || '').slice(0, 40)
    if (!id) return
    if (m.t === 'bye') { drop(id); return }
    if (m.t === 'src') { const p = peers.get(id); if (p) { p.v = String(m.v || ''); count(); show(p) } return }
    if (m.t === 'answer') { await peers.get(id)?.pc.setRemoteDescription({ type: 'answer', sdp: String(m.sdp) }); return }
    if (m.t === 'ice') { await peers.get(id)?.pc.addIceCandidate(m.c); return }
    if (m.t !== 'want') return
    // want: nowe połączenie (telefon wszedł albo odświeżył)
    drop(id)
    if (peers.size >= max) return
    const pc = new RTCPeerConnection({ iceServers: ICE })
    const entry: Peer = { pc, sender: null, dc: null, v: String(m.v || '') }
    peers.set(id, entry); count()
    if (onData) {
      const dc = entry.dc = pc.createDataChannel('pilot')
      dc.onmessage = e => { try { onData({ ...JSON.parse(e.data), id }) } catch { /* nie nasze */ } }
    }
    const tr = track(entry.v)
    if (tr) { entry.sender = pc.addTrack(tr); await tune(entry.sender, tr, entry.v === 'multi') }
    else entry.sender = pc.addTransceiver('video', { direction: 'sendonly' }).sender // obraz dojdzie, gdy kamera ruszy (sync)
    pc.onicecandidate = e => { if (e.candidate) send({ t: 'ice', to: id, c: e.candidate.toJSON() }) }
    pc.onconnectionstatechange = () => { count(); if (['failed', 'closed'].includes(pc.connectionState) && peers.get(id)?.pc === pc) drop(id) }
    await pc.setLocalDescription(await pc.createOffer())
    send({ t: 'offer', to: id, sdp: pc.localDescription!.sdp })
  }
  return {
    onMsg,
    // do jednego telefonu kanałem danych; false — nie ma go (wtedy zostaje kanał bazy)
    data(id: string, m: unknown) { const dc = peers.get(id)?.dc; if (dc?.readyState !== 'open') return false; try { dc.send(JSON.stringify(m)); return true } catch { return false } },
    // telefon zamilkł: porzucamy, chyba że obraz do niego nadal idzie
    idle(id: string) { if (peers.get(id)?.pc.connectionState !== 'connected') drop(id) },
    close: () => { for (const id of [...peers.keys()]) drop(id) },
    // kamera otwarta od nowa (np. po odłączeniu kabla) — nowy obraz podmieniany w trwających połączeniach
    sync() { for (const p of peers.values()) show(p) },
  }
}
