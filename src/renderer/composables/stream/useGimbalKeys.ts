// Strzałki na klawiaturze jako joystick gimbala (przełącznik „Strzałki” przy joysticku): działają w całym Studiu,
// póki klawisz jest wciśnięty. Shift — wolniej. Nie przeszkadzają polom, suwakom, listom ani zakładkom; joystick
// zaznaczony klawiaturą obsługuje strzałki sam. Utrata okna albo wyłączenie przełącznika zawsze zatrzymuje kamerę.
import { computed, onBeforeUnmount, onMounted, watch } from 'vue'
import { settings } from '@/stores'
import { drive, fine, gimbals, stopMove, type Gimbal } from '@/services/gimbal'

const DIR: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }
const OWN = 'input, textarea, select, [contenteditable=true], [role=tablist], [role=menu], [role=radiogroup], .gstick'

export const arrowGimbal = computed<Gimbal | null>(() => gimbals.find(g => g.name === settings.gimbalArrowsFor) || gimbals[0] || null)

export function useGimbalKeys() {
  const held = new Set<string>()
  let on: Gimbal | null = null
  function stop() { held.clear(); fine.on = false; if (on) stopMove(on); on = null }
  function go() {
    let x = 0, y = 0
    for (const k of held) { x += DIR[k][0]; y += DIR[k][1] }
    if (!on) return
    if (x || y) drive(on, x * 0.6, y * 0.6); else stopMove(on)
  }
  function down(e: KeyboardEvent) {
    if (e.key === 'Shift' && held.size) { fine.on = true; go(); return }
    if (!DIR[e.key] || !settings.gimbalArrows || e.ctrlKey || e.altKey || e.metaKey) return
    if ((e.target as HTMLElement)?.closest?.(OWN)) return
    const g = on || arrowGimbal.value
    if (!g || g.state !== 'on' || g.asleep) return
    e.preventDefault() // bez przewijania pulpitu
    if (e.repeat || held.has(e.key)) return
    on = g; held.add(e.key); fine.on = e.shiftKey; go()
  }
  function up(e: KeyboardEvent) {
    if (e.key === 'Shift' && held.size) { fine.on = false; go(); return }
    if (!held.delete(e.key)) return
    if (held.size) go(); else stop()
  }
  const hide = () => { if (document.hidden) stop() }
  onMounted(() => { addEventListener('keydown', down); addEventListener('keyup', up); addEventListener('blur', stop); document.addEventListener('visibilitychange', hide) })
  onBeforeUnmount(() => { stop(); removeEventListener('keydown', down); removeEventListener('keyup', up); removeEventListener('blur', stop); document.removeEventListener('visibilitychange', hide) })
  watch(() => settings.gimbalArrows, v => { if (!v) stop() })
}
