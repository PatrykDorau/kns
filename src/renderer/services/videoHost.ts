// Obraz z ATEM po USB na telefony (WebRTC, bezpośrednio): pilot kamer i ekran kamerzysty. Kanał bazy służy tylko do zestawienia
// połączenia. Mały obraz — ok. 640 px szerokości, do 0,8 Mb/s, do 20 klatek — żeby nie zabierał internetu transmisji.
//   telefon → komputer: { t: 'want', id } | { t: 'answer', id, sdp } | { t: 'ice', from: id, c } | { t: 'bye', id }
//   komputer → telefon: { t: 'offer', to, sdp } | { t: 'ice', to, c }
import { cameraTrack } from '@/services/studio/camera'

const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }]

async function tune(sender: RTCRtpSender, track: MediaStreamTrack) {
  const w = track.getSettings().width || 1920
  const p = sender.getParameters()
  p.encodings = [{ ...(p.encodings?.[0] || {}), maxBitrate: 800_000, maxFramerate: 20, scaleResolutionDownBy: Math.max(1, w / 640) }]
  await sender.setParameters(p).catch(() => {})
}

export function videoHost(send: (m: unknown) => void, onCount: (n: number) => void, max = 6) {
  const peers = new Map<string, { pc: RTCPeerConnection, sender: RTCRtpSender | null }>()
  const count = () => onCount([...peers.values()].filter(p => p.pc.connectionState === 'connected').length)
  function drop(id: string) { const p = peers.get(id); if (p) { p.pc.close(); peers.delete(id); count() } }
  async function onMsg(m: any) {
    const id = String(m.id || m.from || '').slice(0, 40)
    if (!id) return
    if (m.t === 'bye') { drop(id); return }
    if (m.t === 'answer') { await peers.get(id)?.pc.setRemoteDescription({ type: 'answer', sdp: String(m.sdp) }); return }
    if (m.t === 'ice') { await peers.get(id)?.pc.addIceCandidate(m.c); return }
    if (m.t !== 'want') return
    // want: nowe połączenie (telefon wszedł albo odświeżył)
    drop(id)
    if (peers.size >= max) return
    const pc = new RTCPeerConnection({ iceServers: ICE })
    const entry = { pc, sender: null as RTCRtpSender | null }
    peers.set(id, entry)
    const tr = cameraTrack()
    if (tr) { entry.sender = pc.addTrack(tr); await tune(entry.sender, tr) }
    else entry.sender = pc.addTransceiver('video', { direction: 'sendonly' }).sender // obraz dojdzie, gdy kamera ruszy (sync)
    pc.onicecandidate = e => { if (e.candidate) send({ t: 'ice', to: id, c: e.candidate.toJSON() }) }
    pc.onconnectionstatechange = () => { count(); if (['failed', 'closed'].includes(pc.connectionState) && peers.get(id)?.pc === pc) drop(id) }
    await pc.setLocalDescription(await pc.createOffer())
    send({ t: 'offer', to: id, sdp: pc.localDescription!.sdp })
  }
  return {
    onMsg,
    close: () => { for (const id of [...peers.keys()]) drop(id) },
    // kamera otwarta od nowa (np. po odłączeniu kabla) — nowy obraz podmieniany w trwających połączeniach
    sync() {
      const tr = cameraTrack()
      for (const p of peers.values()) if (p.sender && p.sender.track !== tr) p.sender.replaceTrack(tr).then(() => tr && tune(p.sender!, tr)).catch(() => {})
    },
  }
}
