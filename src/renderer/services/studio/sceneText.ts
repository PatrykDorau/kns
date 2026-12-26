// Treść nowych scen (punkty kazania, odpowiedź, wieczerza, tytuł części, przerwa, slajd z kaznodzieją).
// Podgląd bierze ją z ustawień (settings.sceneText — zostaje po ponownym uruchomieniu), własna scena ma swoją kopię (Look.sc),
// a wizja — kopię z chwili „Na wizję”. Punkty kazania są zawsze wspólne: jedna lista na nabożeństwo.
import { nearestService, settings } from '@/stores'
import type { Look, SceneText, TextScene } from '@/types'
import { PROJ_MEDIA } from './state'

export const TEXT_SCENES: string[] = ['points', 'duo', 'reply', 'supper', 'title', 'break']
export const hasText = (scene: string): scene is TextScene => TEXT_SCENES.includes(scene)
// puste pole = wartość z planu nabożeństwa (dopisek obok pola pokazuje jaka)
export const SC_DEFAULT: Required<SceneText> = {
  points: { title: '', list: [], n: 0, shift: 0 },
  duo: { src: PROJ_MEDIA, side: 'right', shift: 0 },
  reply: { head: 'Porozmawiajmy', text: 'Napisz do nas. Odpowiemy i pomodlimy się za Ciebie.', link: '', label: 'Zeskanuj telefonem', shift: 0 },
  supper: { title: 'Wieczerza Pańska', text: 'Czyńcie to na moją pamiątkę.', ref: '1 Kor 11,24' },
  title: { head: 'Kazanie', title: '', sub: '' },
  break: { title: 'Zaraz wracamy', sub: 'Mamy krótką przerwę techniczną' },
}
export const autoText = () => {
  const s = nearestService.value
  return { title: s?.sermonTitle || '', sub: [s?.speaker, s?.passage].filter(Boolean).join(' · '), passage: s?.passage || '' }
}
export function sceneText<K extends TextScene>(kind: K, L?: Look | null): Required<SceneText>[K] {
  return { ...SC_DEFAULT[kind], ...((settings.sceneText?.[kind] || {}) as object), ...((L?.sc?.[kind] || {}) as object) } as Required<SceneText>[K]
}
// pełna treść sceny do kopii (wizja, własna scena) — tylko tej, którą widać
export function textCopy(L: Look): SceneText | null { return hasText(L.scene) ? JSON.parse(JSON.stringify({ [L.scene]: sceneText(L.scene, L) })) : null }
export const sameText = (a: Look, b: Look) => a.scene !== b.scene || !hasText(a.scene) || JSON.stringify(sceneText(a.scene, a)) === JSON.stringify(sceneText(a.scene, b))
// linie z pola tekstowego: bez pustych i bez znaków listy z wklejki („1.”, „2)”, „-”, „•”)
export const toPoints = (raw: string) => String(raw || '').split('\n').map(l => l.replace(/^\s*(?:\d{1,2}[.)]\s+|[-–—•*]\s+)/, '').trim()).filter(Boolean)
