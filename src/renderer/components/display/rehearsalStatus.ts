// Co dzieje się teraz na próbie — wspólne dla dużego ekranu i małego okienka.
import { computed } from 'vue'
import { sounds } from '@/services/songDetect/quick'
import { listen, rehearsal } from '@/stores/songListen'

export const level = computed(() => Math.max(0, Math.min(100, (listen.db + 60) / 60 * 100)) + '%')
export const nowSong = computed(() => rehearsal.value.find(r => r.id === listen.now?.id) || null)
export const nowVerse = computed(() => nowSong.value?.all.find(v => v.i === listen.now?.verse) || null)
// „R” to refren, „B” bridge, liczby to zwrotki; inne skróty zostają takie, jak w tekście pieśni
export const part = (key: string) => (/^r/i.test(key) ? 'refren' + key.slice(1).replace(/^(?=.)/, ' ') : /^b$/i.test(key) ? 'bridge' : /^\d+$/.test(key) ? 'zwrotka ' + key : key)
export const status = computed(() => {
  if (listen.error && (listen.rehearsing || rehearsal.value.length)) return { kind: 'bad', title: 'Nie słyszę zespołu', text: listen.error }
  if (!listen.rehearsing) return null
  if (listen.state === 'starting') return { kind: 'wait', title: 'Włączam nasłuch…', text: 'Wczytuję model rozpoznawania, to kilka sekund.' }
  if (listen.hears === 'song' && nowSong.value) return { kind: 'song', title: nowSong.value.song.title, text: 'Śpiewają teraz: ' + part(nowVerse.value?.key || '') }
  if (listen.hears === 'words') return { kind: 'wait', title: 'Słyszę słowa, szukam pieśni', text: 'Jeśli to rozmowa, nic się nie zapisze.' }
  if (listen.hears === 'music') return { kind: 'wait', title: 'Grają, czekam na śpiew', text: 'Pieśń pojawi się na liście po kilkunastu sekundach śpiewu.' }
  return { kind: 'wait', title: 'Cisza', text: 'Czekam, aż zespół zacznie.' }
})
// Pierwsze słowa zwrotki (najwyżej pierwsza linijka); wielokropek, gdy to nie wszystko
export function opening(text: string, count = 5) {
  const all = text.trim(), start = all.split('\n')[0].split(/\s+/).slice(0, count).join(' ')
  return start.length < all.length ? start.replace(/[,.;:!?–-]+$/, '') + '…' : start
}
// Zwrotka linijka po linijce; hit — to słowo (choćby zniekształcone) słychać w ostatnich 10 s
export function markWords(verse: string, mark: boolean) {
  const heard = mark ? listen.text.split(/\s+/).map(sounds).filter(Boolean) : [], all = heard.join('')
  const hit = (w: string) => { const s = sounds(w); return s.length >= 4 ? all.includes(s) : !!s && heard.includes(s) }
  return verse.split('\n').map(l => l.split(/\s+/).filter(Boolean).map(text => ({ text, hit: hit(text) })))
}
