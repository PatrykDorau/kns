// Pytania (Q&A) na rzutniku: moderator na stronie pytań prosi o ekran pytań („Poproś o ekran pytań” albo „Na ekran” przy
// pytaniu). Komputer z rzutnikiem (widok Rzutnika albo włączony rzutnik) co 5 s pobiera prośby z bazy — tak jak wezwania
// z Kids Club nic nie trafia na ekran samo: w panelu pojawia się wyraźny pasek (z dźwiękiem), a osoba przy rzutniku
// decyduje „Pokaż na rzutniku” albo „Nie teraz”. Po przyjęciu na rzutniku jest strona ekranu pytań (materiał „Strona
// internetowa”), a moderator sam wybiera z telefonu, które pytanie widać. Zdjęcie strony z rzutnika — baza wie, że ekranu nie ma.
import { computed, reactive, ref, watch } from 'vue'
import { goLive } from './display'
import { cloud, items, liveId, output, role, selectedId, tab, uid } from './state'

export type QaRequest = { id: string, token: string, title: string, by: string, req: string, question?: string }
const WEB = 'https://kns-nabo.netlify.app'
export const qaRequests = ref<QaRequest[]>([])
const later = reactive(new Set<string>()) // „Nie teraz” — ta prośba (nowa prośba tego samego wydarzenia pokaże się znowu)
export const qaPending = computed(() => qaRequests.value.filter(r => !later.has(r.id + '|' + r.req)))
export const qaActive = computed(() => role.value === 'display' || output.value.open)
const onAir = ref<{ id: string, item: string } | null>(null) // pokazany ekran pytań (wydarzenie i materiał)
let timer: ReturnType<typeof setInterval> | 0 = 0

function chime() {
  try {
    const a = new AudioContext()
    ;[880, 660, 880].forEach((f, i) => {
      const o = a.createOscillator(), g = a.createGain(), t = a.currentTime + i * 0.14
      o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.2, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.26)
      o.connect(g).connect(a.destination); o.start(t); o.stop(t + 0.3)
    })
    setTimeout(() => a.close().catch(() => {}), 1400)
  } catch { /* bez dźwięku */ }
}
async function poll() {
  if (!cloud || !qaActive.value) return
  const r: any = await cloud.qaScreens().catch(() => null)
  if (!r || r.error) return
  const next: QaRequest[] = (r.list || []).map(x => ({ id: String(x.id), token: String(x.token), title: x.title || 'Pytania', by: x.by || '', req: String(x.req || ''), question: x.question || '' }))
  const known = new Set(qaRequests.value.map(x => x.id + '|' + x.req))
  const fresh = next.some(x => !known.has(x.id + '|' + x.req))
  if (JSON.stringify(next) !== JSON.stringify(qaRequests.value)) qaRequests.value = next
  if (fresh) chime()
}
export function startQaScreen() {
  if (timer) return
  timer = setInterval(poll, 5000)
  poll()
  watch(qaActive, on => { if (on) poll() })
  // ekran pytań zdjęty z rzutnika (inny materiał albo „Ukryj”) — moderator widzi, że trzeba poprosić od nowa
  watch(liveId, id => {
    const a = onAir.value
    if (a && id !== a.item) { onAir.value = null; cloud?.qaScreenAck(a.id, false).catch(() => {}) }
  })
}
export async function showQa(r: QaRequest) {
  const url = WEB + '/pytania?t=' + encodeURIComponent(r.token) + '&ekran=1'
  let it = items.value.find(i => i.type === 'web' && !i.lib && (i.url || '').includes('t=' + r.token))
  if (!it) {
    items.value.push({ id: uid(), type: 'web', name: 'Pytania: ' + r.title, url, zoom: 1, scroll: 0, bg: '#000000' })
    it = items.value.at(-1)
  }
  tab.value = 'materials'
  selectedId.value = it.id
  await goLive()
  if (liveId.value !== it.id) return
  qaRequests.value = qaRequests.value.filter(x => x.id !== r.id)
  onAir.value = { id: r.id, item: it.id }
  await cloud?.qaScreenAck(r.id, true).catch(() => {})
}
export function laterQa(r: QaRequest) { later.add(r.id + '|' + r.req) }
