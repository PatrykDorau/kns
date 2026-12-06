// Co widać: element biblioteki → to, co rysuje rzutnik; zaznaczenie, „na żywo”, pętle.
import { computed, ref } from 'vue'
import type { Shown } from '@/types'
import { COUNTDOWN } from './library'
import { nextServiceStart } from './services'
import { KIND, api, clamp, hidden, items, liveFrozen, liveId, previewIndex, selectedId, settings, songIndex, songs, video } from './state'

export const itemById = id => items.value.find(i => i.id === id)
export const find = (id: string | null): Shown | null => (id == null ? null : (itemById(id) || songs.value.find(s => s.id === id) || null) as Shown | null)
export const selected = computed(() => find(selectedId.value))
export const liveItem = computed(() => find(liveId.value))

// Pusta linia w tekście pieśni rozdziela zwrotki (slajdy). Slajd może zaczynać się skrótem
// w nawiasie kwadratowym, np. „[2]” albo „[R]” — ten klawisz przenosi wtedy prosto do niego.
export const SHORTCUT = /^\[([^\]\s]{1,3})\][ \t]*/
export const parsedSongs = new WeakMap()
export function parseSong(song) {
  let cached = parsedSongs.get(song)
  if (!cached || cached.text !== song.text) {
    const list = song.text.split(/\n[ \t]*\n/).map(v => v.trim()).filter(Boolean).map(v => {
      const m = SHORTCUT.exec(v)
      return { key: m ? m[1] : '', text: m ? v.slice(m[0].length).trim() : v }
    }).filter(v => v.text)
    parsedSongs.set(song, cached = { text: song.text, list })
  }
  return cached.list
}
// Kolejność na to nabożeństwo (z próby: np. 1, R, 2, R, R) — gdy ustawiona, rzutnik, strzałki, ekran sceny i napisy idą po niej.
// Zapisana kolejność zostaje, gdy wrócisz do zwykłego widoku („Jak w tekście”) — przełącznik orderOff.
const entryOf = song => (song?.type === 'song' ? settings.service.find(e => e.songId === song.id) : null)
export function savedOrder(song): number[] | null { const o = entryOf(song)?.order; return o?.length ? o : null }
export function songOrder(song): number[] | null { const e = entryOf(song); return e?.order?.length && !e.orderOff ? e.order : null }
export function setSongOrder(song, order: number[] | null) {
  const e = entryOf(song)
  if (!e) return
  keepPlace(song, () => {
    if (order?.length) { e.order = order; delete e.orderOff } else { delete e.order; delete e.orderOff }
  })
}
// Przełączenie: kolejność z próby ↔ zwykły widok (każda zwrotka raz). Pieśń na rzutniku zostaje na tej samej zwrotce.
export function useSongOrder(song, on: boolean) {
  const e = entryOf(song)
  if (!e?.order?.length) return
  keepPlace(song, () => { if (on) delete e.orderOff; else e.orderOff = true })
}
function keepPlace(song, change: () => void) {
  const live = song.id === liveId.value
  const idx = live ? songIndex.value : previewIndex.value
  const before = slidesOf(song), raw = before[idx]?.raw
  change()
  if (raw == null) return
  const after = slidesOf(song)
  // to samo miejsce w tekście; przy powtórzeniach (refren) — wystąpienie najbliższe dotychczasowej pozycji
  let best = -1
  after.forEach((v, i) => { if (v.raw === raw && (best < 0 || Math.abs(i - idx) < Math.abs(best - idx))) best = i })
  const to = best >= 0 ? best : Math.min(idx, after.length - 1)
  if (live) songIndex.value = to
  else previewIndex.value = to
}
// Slajdy pieśni po kolei: { key (skrót z [..] albo ''), num (numer w tekście), raw (indeks w tekście), text }
export function slidesOf(song) {
  const list = parseSong(song).map((v, i) => ({ key: v.key, num: String(i + 1), raw: i, text: v.text }))
  const o = songOrder(song)
  if (!o) return list
  const out = o.map(i => list[i]).filter(Boolean)
  return out.length ? out : list
}
export const verses = (song): string[] => slidesOf(song).map(v => v.text)
// Slajdy tak, jak są w tekście (edycja pieśni) — bez kolejności z nabożeństwa.
export const rawVerses = (song): string[] => parseSong(song).map(v => v.text)
export const rawVerseKey = (song, i) => parseSong(song)[i]?.key || String(i + 1)
// Początek tekstu — pomaga upewnić się, że to ta pieśń, a nie inna o podobnym tytule.
export const firstLine = song => (parseSong(song)[0]?.text.split('\n').slice(0, 2).join(' / ') || '')
// To, co widać przy slajdzie na liście: jego skrót albo kolejny numer.
export const verseKey = (song, i) => { const v = slidesOf(song)[i]; return v ? v.key || v.num : String(i + 1) }

export const label = it => {
  if (!it) return 'Usunięty element'
  if (it.type === 'song') return (it.number ? it.number + '. ' : '') + (it.title.trim() || 'Bez tytułu')
  if (it.name?.trim()) return it.name.trim()
  if (it.type === 'text') return it.text.trim().split('\n')[0] || 'Pusty tekst'
  return KIND[it.type]
}
export const kindLabel = it => (it.missing ? 'Nie znaleziono pliku' : it.builtin === 'ann' ? (it.entries.length ? `Ogłoszenia · grafik: ${it.entries.length}` : 'Ogłoszenia · brak grafik „Pokaż na nabożeństwie”') : it.type === 'scene' ? `Pętla · slajdów: ${it.entries.length}` : KIND[it.type])

/* ---------- co widać ---------- */
// Zamienia element biblioteki na to, co rysuje Stage. Pętla i pieśń dostają gotowe slajdy,
// żeby okno rzutnika nie musiało znać biblioteki.
export function view(it, index = 0) {
  if (!it) return null
  if (it.type === 'scene') {
    const slides = it.entries.map(e => {
      const s = itemById(e.ref)
      return s && !s.missing ? { ...s, seconds: e.seconds || it.seconds } : null
    }).filter(Boolean)
    return { id: it.id, type: 'scene', fadeMs: it.transition === 'none' ? 0 : it.fadeMs, auto: it.auto !== false, slides }
  }
  if (it.type === 'song') {
    const all = verses(it)
    const i = clamp(index, 0, Math.max(0, all.length - 1))
    return { ...settings.songStyle, id: it.id, type: 'text', song: true, text: all[i] || '', slideKey: i, fadeMs: settings.fadeMs }
  }
  if (it.type === 'text' && it.text?.includes(COUNTDOWN)) {
    return { ...it, fadeMs: settings.fadeMs, target: it.countMode === 'minutes' ? it.target || 0 : nextServiceStart.value || 0 }
  }
  return { ...it, fadeMs: settings.fadeMs }
}

export const selectedIndex = computed(() => (selected.value?.id === liveId.value ? songIndex.value : previewIndex.value))
export const selectedView = computed(() => view(selected.value, selectedIndex.value))
// Bieżąca zwrotka pieśni na rzutniku (pusto przy „Ukryj” i gdy nie ma pieśni) — napisy dla OBS i nadawania.
// Napisy pieśni (stream, OBS, przez internet): bieżąca zwrotka, a gdy ustawiono limit linijek — jej część.
// Podział równy: 5 linijek przy limicie 3 → 3 + 2 (nie 3 + 2 + 0, nie 4 + 1). Rzutnik zawsze pokazuje całą zwrotkę.
export function splitLyrics(text: string, max: number): string[] {
  const lines = String(text || '').split('\n').filter(l => l.trim())
  if (!lines.length) return []
  if (!max || lines.length <= max) return [lines.join('\n')]
  const n = Math.ceil(lines.length / max), base = Math.floor(lines.length / n), extra = lines.length % n
  const out: string[] = []
  for (let i = 0, at = 0; i < n; i++) { const k = base + (i < extra ? 1 : 0); out.push(lines.slice(at, at + k).join('\n')); at += k }
  return out
}
export const streamPart = ref(0) // która część zwrotki idzie teraz na stream
export const lyricsVerse = computed(() => { const v = liveView.value; return !hidden.value && v?.type === 'text' && v.song ? v.text : '' })
export const lyricsParts = computed(() => splitLyrics(lyricsVerse.value, +settings.streamLines || 0))
export const lyricsNow = computed(() => lyricsParts.value[Math.min(streamPart.value, Math.max(0, lyricsParts.value.length - 1))] || '')
export const liveView = computed(() => {
  const it = liveItem.value
  if (it?.type === 'text' && liveFrozen.value) return JSON.parse(liveFrozen.value)
  return view(it, songIndex.value)
})
// Edytowany tekst trafia na rzutnik dopiero po zatwierdzeniu — literówek nie widzi cała sala.
export const textDirty = computed(() => liveItem.value?.type === 'text' && JSON.stringify(view(liveItem.value)) !== liveFrozen.value)
export function sendText() { liveFrozen.value = JSON.stringify(view(liveItem.value)) }

// To, co faktycznie widać teraz na rzutniku (dla pętli — jej bieżący slajd).
export const liveSlide = computed(() => {
  const v = liveView.value
  if (v?.type !== 'scene') return v
  return v.slides.length ? v.slides[(video.value.step || 0) % v.slides.length] : null
})
export const liveIsVideo = computed(() => liveSlide.value?.type === 'video')
/* Pętla w podglądzie stoi na wybranym slajdzie, dopóki nie włączy się jej odtwarzania.
   Pętla na rzutniku prowadzi podgląd sama. */
export const loopStep = ref(0)
export const loopPlaying = ref(false)
export const slideCount = it => view(it).slides.length
export const selectedStep = computed(() => {
  const it = selected.value
  if (it?.type !== 'scene') return 0
  return (it.id === liveId.value ? video.value.step || 0 : loopStep.value) % (slideCount(it) || 1)
})
export const followStep = computed(() => {
  const it = selected.value
  if (it?.type !== 'scene') return null
  if (it.id === liveId.value) return video.value.step || 0
  return loopPlaying.value ? null : loopStep.value
})
// Numer slajdu, któremu odpowiada pozycja na liście pętli (-1, gdy plik zaginął).
export function entrySlide(loop, i) {
  let n = -1
  for (let k = 0; k <= i; k++) {
    const s = itemById(loop.entries[k].ref)
    if (s && !s.missing) n++
    else if (k === i) return -1
  }
  return n
}
// Ręczne sterowanie: wybrana pętla na rzutniku przeskakuje od razu, inaczej zmienia się podgląd.
export function setLoopStep(i) {
  if (selected.value.id === liveId.value) api.videoCmd({ type: 'step', value: i })
  else { loopPlaying.value = false; loopStep.value = i }
}
export function stepLoop(d) {
  const n = slideCount(selected.value)
  if (n) setLoopStep((selectedStep.value + d + n) % n)
}
export const mirroring = computed(() => !!selected.value && selected.value.id === liveId.value && liveIsVideo.value)
export const canGo = computed(() => {
  const it = selected.value
  if (!it || it.missing) return false
  if (it.type === 'scene') return view(it).slides.length > 0
  if (it.type === 'song') return verses(it).length > 0
  if (it.type === 'web') return /^https?:\/\/\S+\.\S+/.test(it.url || '')
  return true
})
