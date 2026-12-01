// Media na transmisji: materiały z Biblioteki Streamu (osobnej od Rzutnika) — na cały ekran (scena „Media”)
// albo jako nakładka na kamerze/rzutniku; co jest w podglądzie i na wizji.
import { computed, ref } from 'vue'
import { TEXT_STYLE, items, label, pickFiles, uid } from '@/stores'
import { ANN_MEDIA, CAM_SRC, PROJ_MEDIA, airMedia, mediaSlide, ovlShown, showMediaFull, studio } from '@/services/studio'
import { overlayItem } from './ovlAsk'
import type { LibraryItem } from '@/types'

export const mediaKind = (it: LibraryItem) => ({ image: 'Zdjęcie', video: 'Film', text: 'Napis', scene: 'Prezentacja' })[it.type] || ''
export const mmss = (sec: number) => Math.floor(sec / 60) + ':' + String(Math.floor(sec % 60)).padStart(2, '0')
// „Rzutnik” i „Ogłoszenia” w okienku to nie materiały z Biblioteki — do pulpitu jako zastępcze elementy (nazwa, wyłączanie)
const SPECIAL = { [PROJ_MEDIA]: { id: PROJ_MEDIA, type: 'projector', name: 'Rzutnik' }, [ANN_MEDIA]: { id: ANN_MEDIA, type: 'announcements', name: 'Ogłoszenia w pętli' } } as unknown as Record<string, LibraryItem>
const itemOf = (id: string) => SPECIAL[id] || (id ? items.value.find(x => x.id === id) || null : null)

export function useStudioMedia() {
  const mediaList = computed(() => items.value.filter(it => it.lib === 'stream' && !it.hidden && !it.missing && ['image', 'video', 'text', 'scene'].includes(it.type)))
  const pvFull = computed(() => (studio.preview.scene === 'media' ? itemOf(studio.preview.media) : null)) // na ekran (podgląd)
  const pvOver = computed(() => (ovlShown(studio.preview) ? itemOf(studio.preview.omedia) : null)) // nakładka (podgląd)
  const pgOver = computed(() => (ovlShown(studio.program) ? itemOf(studio.program.omedia) : null))
  const onAirIds = computed(() => airMedia())
  // sterowanie tym, co na wizji (film, prezentacja) — dla każdego materiału na wizji
  const airCtl = computed(() => onAirIds.value.map(id => ({ item: itemOf(id), slide: mediaSlide(id) })).filter(x => x.item && x.slide && (x.slide.type === 'video' || x.slide.deckOf)))
  const pickMedia = (it: LibraryItem) => (it.type === 'text' ? overlayItem(it) : showMediaFull(it.id))

  // dodawanie: pliki (zwraca, czy coś przybyło) albo napis — od razu jako nakładka
  async function addMediaFiles() {
    const before = new Set(items.value.map(x => x.id))
    await pickFiles(null, 'stream')
    return items.value.some(x => !before.has(x.id) && !x.hidden)
  }
  const newText = ref('') // napis w trakcie pisania (zostaje przy zmianie zakładki)
  function addMediaText() {
    const text = newText.value.trim()
    if (!text) return
    const it: LibraryItem = { ...TEXT_STYLE, id: uid(), type: 'text', name: text.split('\n')[0].slice(0, 40), text, fs: 9, valign: 'bottom', shadow: true, lib: 'stream' }
    items.value.push(it); newText.value = ''
    overlayItem(it)
  }

  // źródła okienek (PIP, „Dwa okna”): kamera, rzutnik, ogłoszenia w pętli i materiały z Biblioteki
  const pipSources = computed<[string, string][]>(() => [[CAM_SRC, 'Kamera (ATEM)'], [PROJ_MEDIA, 'Rzutnik (to, co teraz pokazuje)'], [ANN_MEDIA, 'Ogłoszenia w pętli'], ...mediaList.value.map(it => [it.id, label(it) + ' (' + mediaKind(it).toLowerCase() + ')'] as [string, string])])
  return { pipSources, mediaList, pvFull, pvOver, pgOver, onAirIds, airCtl, pickMedia, addMediaFiles, newText, addMediaText }
}
