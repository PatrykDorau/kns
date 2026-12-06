// Obraz z okna rzutnika w panelu: gdy rzutnik gra film, podgląd (i okienko „na żywo”) pokazuje mały zrzut okna rzutnika
// ok. 5 razy na sekundę zamiast drugiego odtwarzania tego samego filmu — komputer dekoduje film tylko raz (płynność na sali).
// url: '' — jeszcze bez pierwszej klatki; failed — zrzuty się nie udają (np. okno rzutnika zamknięte), panel gra film sam.
import { onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { api } from '@/stores/state'

const EVERY_MS = 200

export function useOutputFrame(on: Ref<boolean>, width = 640) {
  const url = ref('')
  const failed = ref(false)
  let run = 0
  const drop = (u: string) => { if (u) setTimeout(() => URL.revokeObjectURL(u), 1000) }
  async function loop(id: number) {
    let miss = 0
    while (id === run) {
      const t = performance.now()
      const buf = await api.outputFrame?.(width).catch(() => null)
      if (id !== run) break
      if (buf && buf.byteLength) {
        miss = 0
        const old = url.value
        url.value = URL.createObjectURL(new Blob([buf], { type: 'image/jpeg' }))
        drop(old)
      } else if (++miss >= 5) { failed.value = true; break } // dalej panel gra film sam (do następnego włączenia)
      await new Promise(r => setTimeout(r, Math.max(30, EVERY_MS - (performance.now() - t))))
    }
  }
  watch(on, v => {
    run++
    drop(url.value)
    url.value = ''
    failed.value = !api.outputFrame
    if (v && !failed.value) loop(run)
  }, { immediate: true })
  onBeforeUnmount(() => { run++; drop(url.value) })
  return { url, failed }
}
