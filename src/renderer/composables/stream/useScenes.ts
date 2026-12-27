// Pasek scen: wybór sceny (wbudowanej albo własnej). Własna scena może mieć ujęcie gimbala — kamera jedzie od razu, gdy widzowie
// jej nie widzą, a gdy jest na wizji — dopiero razem z „Na wizję”.
import { computed, ref } from 'vue'
import { goScene, myScene, setScene, showsCamera, studio, takeHooks } from '@/services/studio'
import { toShot } from './useRun'
import { dropStepBoard } from '@/services/studio/presets'

const wait = ref<{ id: string, shot: string } | null>(null)
takeHooks.add(() => { const w = wait.value; wait.value = null; if (w && studio.program.my === w.id) toShot(w.shot) })
export const waitingShot = computed(() => (wait.value && studio.preview.my === wait.value.id ? wait.value.shot : ''))

export function pickScene(id: string, withDefault = false) {
  const air = showsCamera(studio.program), shot = myScene(id)?.shot || ''
  wait.value = null
  dropStepBoard(myScene(id)?.scene || id) // wybrana ręcznie: zwykła zawartość, bez ogłoszeń z punktu przebiegu
  if (withDefault) goScene(id); else setScene(id)
  if (!shot) return
  if (air && !studio.direct) wait.value = { id, shot }; else toShot(shot)
}
