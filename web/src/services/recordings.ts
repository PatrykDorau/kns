// @ts-nocheck
// Nagrania kazań na YouTube: link wpisany w nabożeństwie (sermonVideo) albo — gdy go nie ma — film z kanału kościoła
// dopasowany po tytule kazania (potem po mówcy / fragmencie i dacie). Kanał RSS daje tylko ostatnie ok. 15 filmów,
// więc starsze nabożeństwa mają nagranie tylko wtedy, gdy ktoś wpisze link.
import { videoInfo } from './church'

const cache = new Map<string, Promise<any[]>>()
export function channelVideos(url: string): Promise<any[]> {
  if (!url || !/youtube\.com\/(@|c\/|user\/|channel\/)/.test(url)) return Promise.resolve([])
  if (!cache.has(url)) {
    cache.set(url, fetch('/api/najnowsze?all=1&yt=' + encodeURIComponent(url)).then(r => r.json()).then(d => d.items || [])
      .catch(() => { cache.delete(url); return [] }))
  }
  return cache.get(url)
}

export const norm = x => String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, ' ').trim()

// film z kanału dla nabożeństwa (svc: { date, sermonTitle, speaker, passage }) → adres albo ''
export function matchRecording(svc, vids) {
  if (!svc?.date || !vids?.length) return ''
  const done = vids.filter(v => v.views > 0)
  const title = norm(svc.sermonTitle)
  let hit = title.length >= 4 && done.find(v => norm(v.title).includes(title))
  if (!hit) {
    // transmisję zakłada się przed niedzielą (data publikacji w YouTube = założenie): od 7 dni przed do dnia po
    const day = new Date(svc.date + 'T12:00').getTime(), near = v => { const t = new Date(v.published).getTime(); return t >= day - 7 * 864e5 && t <= day + 1.5 * 864e5 }
    const keys = [norm(svc.speaker).split(' ').pop(), norm(svc.passage)].filter(k => k && k.length >= 3)
    hit = done.find(v => near(v) && keys.some(k => norm(v.title).includes(k)))
  }
  return hit ? 'https://www.youtube.com/watch?v=' + hit.video : ''
}

// nagranie kazania: wpisany link ma pierwszeństwo
export const sermonRecording = (svc, vids) => (svc?.sermonVideo && (videoInfo(svc.sermonVideo)?.link || (/^https:\/\//.test(svc.sermonVideo) ? svc.sermonVideo : ''))) || matchRecording(svc, vids)

// wyszukiwarka YouTube z tytułem kazania (do znalezienia linku ręcznie)
export const ytSearch = (svc, channel = '') => 'https://www.youtube.com/' + (/youtube\.com\/@[\w.-]+/.test(channel) ? channel.match(/youtube\.com\/(@[\w.-]+)/)[1] + '/search?query=' : 'results?search_query=') + encodeURIComponent([svc?.sermonTitle, svc?.speaker].filter(Boolean).join(' '))
