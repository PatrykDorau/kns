// Skróty klawiszowe pulpitu (Studio): realizator nie musi celować myszką w czasie nabożeństwa.
//   F1–F10  — sceny w kolejności z paska (tylko na podgląd)
//   P       — następny punkt kazania, Shift + P — cofnij (scena „Kazanie z punktami”; na wizji od razu)
//   N       — napisy pieśni wł./wył. (od razu na wizji)
//   1, 2, 3 — sygnały dla kamerzysty (osobno, w StreamPanel)
// „Na wizję” celowo bez skrótu — tylko przyciskiem (przypadkowe naciśnięcie klawisza nie zmieni obrazu u widzów).
// Nie działają przy pisaniu w polach ani z Ctrl/Alt (te zostają dla systemu).
import { onBeforeUnmount, onMounted } from 'vue'
import { sceneBar, stepPoint, studio, toggleLyrics } from '@/services/studio'
import { pickScene } from './useScenes'

export const SCENE_KEYS = ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10']
export const KEY_HELP: [string, string][] = [['F1–F10', 'sceny na podgląd'], ['N', 'napisy pieśni'], ['P', 'następny punkt kazania'], ['1 2 3', 'sygnały dla kamerzysty']]

export function useDeskKeys(enabled: () => boolean) {
  function onKey(e: KeyboardEvent) {
    if (!enabled() || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return
    const t = e.target as HTMLElement
    if (t?.closest?.('input, textarea, select, [contenteditable=true]')) return
    const scene = SCENE_KEYS.indexOf(e.key)
    if (scene >= 0) { const id = sceneBar()[scene]; if (id) { e.preventDefault(); pickScene(id) } return }
    if (e.key === 'n' || e.key === 'N') { e.preventDefault(); toggleLyrics() }
    if ((e.key === 'p' || e.key === 'P') && [studio.preview.scene, studio.program.scene].includes('points')) { e.preventDefault(); stepPoint(e.shiftKey ? -1 : 1) }
  }
  onMounted(() => addEventListener('keydown', onKey))
  onBeforeUnmount(() => removeEventListener('keydown', onKey))
}
