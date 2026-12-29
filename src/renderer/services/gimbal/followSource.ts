// Skąd podążanie za osobą bierze obraz. Kamera na wizji ATEM: obraz z USB. Kamera poza wizją: jej okienko z multiview
// (przejściówka HDMI–USB, studio/multiview.ts), jeśli jest wskazane. Zmiana źródła = zmiana wizji, podążanie wtedy staje.
import { ref, shallowRef } from 'vue'
import { api } from '@/stores'
import { cameraFrame, cameraTrack, isBm } from '@/services/studio/camera'
import { multiviewFrame, multiviewTrack, needMultiview, tileOf, type Tile } from '@/services/studio/multiview'
import { studio } from '@/services/studio/state'
import { sys, watchSys } from '@/services/studio/sys'
import { findPeople } from '@/services/vision/people'
import { sketchDiff } from '@/services/vision/yolox'
import { atemInput, gimbals, type Gimbal } from './index'
import { followIO, type View } from './follow'
import type { AtemState } from '@/types'

const atem = shallowRef<AtemState | null>(null)
const FULL: Tile = { x: 0, y: 0, s: 1 }
const CUT = 45 // średnia zmiana jasności całego obrazu między klatkami (0–255)
// zwykła kamera USB, bez miksera, i jeden gimbal — nie ma czego przełączać
const alone = () => !atem.value?.connected && gimbals.length === 1 && !!studio.cameraLabel && !isBm(studio.cameraLabel)
const aired = (g: Gimbal) => alone() || (!!atem.value?.connected && !!atemInput(g) && atem.value.program === atemInput(g))

// przejściówka otwarta tylko wtedy, gdy kamery nie ma na wizji (druga klatka wideo to praca dla laptopa)
const used = new Set<number>(), opened = new Set<number>()
function multi(g: Gimbal, on: boolean) {
  on &&= used.has(g.key)
  if (on === opened.has(g.key)) return
  if (on) opened.add(g.key); else opened.delete(g.key)
  needMultiview('podążanie ' + g.key, on)
}
export function followView(g: Gimbal): (View & { video: HTMLVideoElement, tile: Tile }) | string {
  if (aired(g)) { multi(g, false); const c = cameraFrame(); return c ? { key: 'wizja', ...c, tile: FULL } : 'Brak obrazu z ATEM po USB' }
  const tile = tileOf(g.name)
  if (tile) { multi(g, true); const m = multiviewFrame(); return m ? { key: 'multiview ' + [tile.x, tile.y, tile.s].join(), ...m, tile } : 'Czekam na obraz z przejściówki multiview' }
  if (!atemInput(g)) return 'Wybierz, która to kamera w ATEM (zębatka przy gimbalu)'
  if (!atem.value?.connected) return 'Brak połączenia z ATEM, nie wiem, która kamera jest na wizji'
  return 'Kamera nie jest na wizji. Daj ją na wizję albo ustaw multiview'
}
// Gdzie na pulpicie widać już tę kamerę w całym kadrze — tam idą ramki do klikania; '' — panel pokazuje własny obraz.
export const monitorsOn = ref(false) // podgląd i wizja są na ekranie (DeskMonitors.vue)
export const followPlace = (g: Gimbal): 'preview' | 'program' | '' => !monitorsOn.value || !aired(g) ? '' : !studio.direct && studio.preview.scene === 'camera' ? 'preview' : studio.program.scene === 'camera' ? 'program' : ''
// obraz do pokazania w panelu
export function followPicture(g: Gimbal): { track: MediaStreamTrack | null, tile: Tile } {
  if (aired(g)) return { track: cameraTrack(), tile: FULL }
  const tile = tileOf(g.name)
  return { track: tile ? multiviewTrack() : null, tile: tile || FULL }
}
const last = new Map<number, { key: string, at: number, sketch: Float32Array }>()
const cpu = new Map<number, () => void>() // pomiar procesora tylko na czas podążania
let started = false
export function startFollowSource() {
  if (started) return
  started = true
  const take = (s: AtemState | null) => { if (s) atem.value = s }
  api.onAtemState?.(take); api.atemState?.().then(take).catch(() => {})
  followIO.view = followView
  followIO.cpu = () => (sys.at ? { at: sys.at, v: sys.cpu } : null)
  followIO.need = (g, on) => { if (on) { used.add(g.key); if (!cpu.has(g.key)) cpu.set(g.key, watchSys()) } else { cpu.get(g.key)?.(); cpu.delete(g.key); used.delete(g.key); last.delete(g.key); multi(g, false) } }
  followIO.find = async (g, _v, near) => {
    const v = followView(g)
    if (typeof v === 'string') throw new Error(v)
    const s = await findPeople(v.video, v.tile, g.key + v.key, near), p = last.get(g.key)
    last.set(g.key, { key: v.key, at: v.at, sketch: s.sketch })
    return { people: s.people, win: s.win, at: v.at, cut: !!p && p.key === v.key && v.at - p.at < 1500 && sketchDiff(p.sketch, s.sketch) > CUT }
  }
}
