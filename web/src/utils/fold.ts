// Długi formularz na telefonie: sekcje „opcjonalnie” są zwinięte do nagłówka, dopóki nic w nich nie ma. Stuknięcie rozwija.
// v-fold na <section class="form-sec">; na szerokim ekranie bez zmian. Stan w data-folded (klasy należą do Vue).
import type { Directive } from 'vue'

const filled = (el: HTMLElement) => !!el.querySelector('img, video, .ann-tag, [data-full]') ||
  [...el.querySelectorAll<HTMLInputElement>('input, textarea, select')].some(x => x.type === 'checkbox' || x.type === 'radio' ? x.checked && x.type === 'checkbox' : x.type !== 'file' && !x.matches('select') && !!x.value.trim())
export const fold: Directive<HTMLElement> = {
  mounted(el) {
    const h = el.querySelector<HTMLElement>(':scope > h3')
    if (!h || !matchMedia('(max-width: 767px)').matches) return
    const set = (closed: boolean) => { el.dataset.folded = closed ? '1' : '0'; h.setAttribute('aria-expanded', String(!closed)) }
    h.setAttribute('role', 'button'); h.tabIndex = 0
    h.addEventListener('click', () => set(el.dataset.folded !== '1'))
    h.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); h.click() } })
    set(!filled(el))
  },
}
