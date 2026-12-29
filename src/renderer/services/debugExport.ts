// „Eksport debug”: stan pulpitu w chwili kliknięcia. Resztę (dziennik, telemetrię, dane komputera) dokłada i pakuje proces główny
// (src/main/debug.ts). Tylko to, co potrzebne: bez treści nabożeństwa, zdjęć, danych do darowizn i kluczy.
import { api, settings } from '@/stores'
import type { Look } from '@/types'
import { diag } from './diagLog'
import { gimbals } from './gimbal'
import { follows } from './gimbal/follow'
import { gpuName, inFlight } from './studio/encoder'
import { frames, studio } from './studio/state'
import { cameraNote, cameraSignal, cameraTrack, signalStats } from './studio/camera'
import { mv } from './studio/multiview'
import { sys } from './studio/sys'

const SET = /^(stream|studio|gimbal|atem|multiview|cam|monitor|audio|rec|screen|mirror|desk|sceneBar|sceneThumbs|runBar|quickBar|launchMode|eco$|adaptKbps|encNative|gpuBench|smoothPreview|fadeMs|remote$|lyrics$|lyricsOnline|cue$|alarm$|musicDuck|musicVolume|ytPrivacy|ytAutoThumb|chatDock)/
const NOT = /Key$|Token$|Extra$|Presets$|Projector$|Order$/
const look = (l: Look) => ({ scena: l.scene, wlasna: l.my, napisy: l.lyricsOn, pasek: l.lowerThird, modlitwa: l.prayer, baner: l.endOvl, qr: l.qr, werset: !!l.verse, material: l.media, nakladka: l.ovl !== 'off' ? l.omedia : '', okienka: l.pips?.map(p => ({ src: p.src, corner: p.corner, size: p.size })), pip: l.pip })
const track = (t?: MediaStreamTrack | null) => (t ? { nazwa: t.label, stan: t.readyState, wyciszona: t.muted, ustawienia: { ...t.getSettings(), deviceId: undefined, groupId: undefined } } : null)

async function snapshot(health: unknown) {
  const part = async (f: () => unknown) => { try { return await Promise.race([Promise.resolve(f()), new Promise(r => setTimeout(r, 3000, 'brak odpowiedzi'))]) } catch (e) { return 'błąd: ' + ((e as Error)?.message || e) } }
  const parts: Record<string, () => unknown> = {
    ocena: () => health,
    studio: () => ({
      wizja: look(studio.program), podglad: look(studio.preview), nadaje: studio.live, blad: studio.error, koder: studio.encoder, sprzetowy: studio.hardware, kamera: studio.cameraLabel, dzwiek: studio.audio, dzwiekDb: studio.audioDb, cisza: studio.silentFor, mikrofonZniknal: studio.micLost,
      fps: studio.fps, wyszloFps: studio.outFps, bitrate: studio.bitrate, rysowanieMs: studio.paintMs, koderMs: studio.encLat, pominiete: studio.skipped, spoznione: studio.late, rzutnik: { rodzaj: studio.projector.kind, zdalny: studio.projector.remote, brakPliku: studio.projector.missing }, obrazRzutnikaPrzezSiec: studio.remoteScreen,
    }),
    klatki: () => ({ ...frames, wKoderze: inFlight() }),
    kamera: () => ({ stan: cameraSignal(), obraz: { ...signalStats }, uwaga: cameraNote(), zrodlo: track(cameraTrack()) }),
    multiview: () => ({ blad: mv.error, zrodlo: track(mv.stream?.getVideoTracks()[0]) }),
    urzadzenia: async () => (await navigator.mediaDevices.enumerateDevices()).map(d => d.kind + ': ' + (d.label || '(bez nazwy)')),
    gimbale: () => gimbals.map(g => ({ ...g, podazanie: follows[g.key] ? { ...follows[g.key], people: follows[g.key].people.length } : null })),
    zuzycie: () => ({ ...sys }),
    karta: () => gpuName(),
    okno: () => ({ rozmiar: innerWidth + '×' + innerHeight, skala: devicePixelRatio, widoczne: document.visibilityState, aktywne: document.hasFocus(), internet: navigator.onLine, otwarteSekund: Math.round(performance.now() / 1000), pamiecJsMB: Math.round(((performance as any).memory?.usedJSHeapSize || 0) / 2 ** 20) }),
    ustawienia: () => Object.fromEntries(Object.entries(settings).filter(([k]) => SET.test(k) && !NOT.test(k))),
    dziennikKamery: () => diag.log,
  }
  const names = Object.keys(parts), got = await Promise.all(names.map(n => part(parts[n])))
  return JSON.parse(JSON.stringify(Object.fromEntries(names.map((n, i) => [n, got[i]])), (_k, v) => (typeof v === 'string' && v.startsWith('data:') ? '[obraz]' : v)))
}
export async function exportDebug(health?: unknown): Promise<{ file?: string, size?: number, error?: string }> {
  if (!api.debugExport) return { error: 'Eksport działa tylko w aplikacji na komputer.' }
  // nawet gdy stanu pulpitu nie da się zebrać, dziennik i telemetria mają się zapisać
  const pulpit = await snapshot(health).catch(e => ({ blad: String(e?.message || e) }))
  return api.debugExport(pulpit).catch(e => ({ error: String(e?.message || e) }))
}
