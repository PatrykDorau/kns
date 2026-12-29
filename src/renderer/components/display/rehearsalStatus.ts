// Co dzieje się teraz na próbie — wspólne dla dużego ekranu i małego okienka.
import { computed } from 'vue'
import { sounds } from '@/services/songDetect/quick'
import { find } from '@/stores'
import { listen, rehearsal } from '@/stores/songListen'

export const level = computed(() => Math.max(0, Math.min(100, (listen.db + 60) / 60 * 100)) + '%')
export const nowSong = computed(() => rehearsal.value.find(r => r.id === listen.now?.id) || null)
export const nowVerse = computed(() => nowSong.value?.all.find(v => v.i === listen.now?.verse) || null)
// miejsce śpiewanej zwrotki w zapisanej kolejności (−1, gdy jeszcze jej tam nie ma)
export const nowAt = (order: { i: number }[]) => order.findLastIndex(v => v.i === listen.now?.verse)
// „R” to refren, „B” bridge, liczby to zwrotki; inne skróty zostają takie, jak w tekście pieśni
export const part = (key: string) => (/^r/i.test(key) ? 'refren' + key.slice(1).replace(/^(?=.)/, ' ') : /^b$/i.test(key) ? 'bridge' : /^\d+$/.test(key) ? 'zwrotka ' + key : key)
export const status = computed(() => {
  if (listen.error && (listen.rehearsing || rehearsal.value.length)) return { kind: 'bad', title: 'Nie słyszę zespołu', text: listen.error }
  if (!listen.rehearsing) return null
  if (listen.state === 'starting') return { kind: 'wait', title: 'Włączam nasłuch…', text: 'Wczytuję model rozpoznawania, to kilka sekund.' }
  const last = nowVerse.value ? part(nowVerse.value.key) : ''
  if (!listen.sound && listen.faint) return { kind: 'wait', title: 'Bardzo cicho', text: 'Jeśli zespół gra, podgłośnij to wejście w mikserze.' }
  if (!listen.sound) return { kind: 'wait', title: 'Cisza', text: rehearsal.value.length ? 'Czekam na dalszy śpiew.' : 'Czekam, aż zespół zacznie.' }
  if (nowSong.value && listen.hears === 'song') return { kind: 'song', title: nowSong.value.song.title, text: last ? 'Śpiewają teraz: ' + last : 'Śpiewają teraz' }
  if (nowSong.value && listen.hears === 'pause') return { kind: 'wait', title: nowSong.value.song.title, text: 'Teraz bez wyraźnych słów.' + (last ? ' Ostatnio: ' + last : '') }
  const maybe = listen.hears === 'words' && listen.guess ? find(listen.guess) : null
  if (maybe) return { kind: 'wait', title: 'Chyba „' + maybe.title + '”', text: 'Jeszcze sprawdzam, zapiszę ją za chwilę.' }
  if (listen.hears === 'words') return { kind: 'wait', title: 'Słyszę słowa, szukam pieśni', text: 'Jeśli to rozmowa, nic się nie zapisze.' }
  if (listen.hears === 'music') return { kind: 'wait', title: 'Słyszę dźwięk, czekam na słowa', text: 'Sama gra albo niewyraźny śpiew.' }
  return { kind: 'wait', title: 'Słyszę dźwięk', text: 'Rozpoznaję słowa, to potrwa kilka sekund.' }
})
// Pierwsze słowa zwrotki (najwyżej pierwsza linijka); wielokropek, gdy to nie wszystko
export function opening(text: string, count = 5) {
  const all = text.trim(), start = all.split('\n')[0].split(/\s+/).slice(0, count).join(' ')
  return start.length < all.length ? start.replace(/[,.;:!?–-]+$/, '') + '…' : start
}
// Zwrotka linijka po linijce; hit — to słowo (choćby zniekształcone) słychać w ostatnich 10 s
export function markWords(verse: string, mark: boolean) {
  const heard = mark ? (listen.recent + ' ' + listen.text).split(/\s+/).map(sounds).filter(Boolean) : [], all = heard.join('')
  const hit = (w: string) => { const s = sounds(w); return s.length >= 4 ? all.includes(s) : !!s && heard.includes(s) }
  return verse.split('\n').map(l => l.split(/\s+/).filter(Boolean).map(text => ({ text, hit: hit(text) })))
}
