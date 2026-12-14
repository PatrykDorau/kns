// Osiedla Poznania i gminy wokół (z danych Mapy KNS) — do wyboru miejsca na mapie i w grupkach.
import MAP from '@/data/mapa-kns.json'

const sorted = (l: { id: string }[]) => l.map(a => a.id).sort((x, y) => x.localeCompare(y, 'pl'))
export const AREA_OPTIONS = [
  { group: 'Poznań — osiedla', items: sorted(MAP.poznan.areas) },
  { group: 'Okolice Poznania — gminy', items: sorted(MAP.okolice.areas) },
]
export const areaName = (id: string) => id.slice(3)
