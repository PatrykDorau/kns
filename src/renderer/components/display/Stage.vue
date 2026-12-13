<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

// Scena — ten sam komponent rysuje podgląd i obraz na rzutniku.
// mirror: podgląd tylko odwzorowuje film grający na rzutniku, bez własnych przycisków.
// followStep: podgląd pętli idzie za rzutnikiem zamiast liczyć slajdy samodzielnie.
// frozen: wszystko staje w miejscu — film pauzuje, pętla nie przechodzi dalej.
// instant: zmiana na inny materiał bez przenikania (podgląd w panelu) — przejścia między slajdami pętli zostają.
// interact: strona internetowa w podglądzie da się klikać — każde kliknięcie idzie też na rzutnik (ta sama strona)
// frame: zamiast filmu obraz z okna rzutnika (strumień na żywo albo adres zrzutu; '' — czarno do pierwszej klatki); null — film gra tu sam
const props = defineProps({ item: Object, live: Boolean, mirror: Boolean, frozen: Boolean, instant: Boolean, interact: Boolean, followStep: { type: Number, default: null }, frame: { type: [String, Object], default: null } })
const emit = defineEmits(['video', 'step', 'webmax'])
const root = ref(null)
const video = ref(null)
// setStep: ręczne przejście do wskazanego slajdu pętli.
defineExpose({ video, setStep: n => { ownStep.value = n } })

/* Element typu „scene” to pętla po slajdach: zdjęcia i teksty na czas, filmy do końca. */
const ownStep = ref(0)
const step = computed(() => props.followStep ?? ownStep.value)
const slides = computed(() => (props.item?.type === 'scene' ? props.item.slides || [] : null))
const current = computed(() => {
  if (!slides.value) return props.item || null
  return slides.value.length ? slides.value[step.value % slides.value.length] : null
})
// Zmiana klucza = nowa warstwa = przejście. Edycja tekstu klucza nie zmienia, więc nie miga.
const layerKey = computed(() => {
  const c = current.value
  return c ? [c.id, props.item.nonce || 0, slides.value ? step.value : 0, c.slideKey ?? ''].join(':') : ''
})

// Gdy podgląd przestaje być prowadzony z zewnątrz (start odtwarzania), rusza od bieżącego slajdu.
watch(() => props.followStep, (now, before) => { if (now == null && before != null) ownStep.value = before })

let timer = null
// Nowo wyświetlona pętla rusza od slajdu wybranego w podglądzie (startStep), a nie zawsze od pierwszego.
watch(() => [props.item?.id, props.item?.nonce], () => { ownStep.value = props.item?.startStep || 0 }, { immediate: true })
watch(ownStep, n => emit('step', n))
watch([() => current.value?.id, step, () => current.value?.seconds, () => slides.value?.length, () => props.frozen, () => props.followStep, () => props.item?.auto], () => {
  clearTimeout(timer)
  if (!slides.value || slides.value.length < 2 || props.followStep != null || props.frozen || props.item.auto === false) return
  if (!current.value || current.value.type === 'video') return
  timer = window.setTimeout(() => ownStep.value++, Math.max(1, +current.value.seconds || 5) * 1000)
}, { immediate: true })

// Czas przejścia zapamiętujemy, żeby ukrycie obrazu też wygasało płynnie.
const fadeMs = ref(0)
let switching = null
watch(() => props.item?.fadeMs, ms => { if (props.item && !switching) fadeMs.value = ms ?? 0 }, { immediate: true })
watch(() => props.item?.id, (id, old) => {
  if (!props.instant || old === undefined || id === old) return
  fadeMs.value = 0
  clearTimeout(switching)
  switching = window.setTimeout(() => { switching = null; fadeMs.value = props.item?.fadeMs ?? 0 }, 60)
})

const mediaUrl = p => (/^https:\/\//.test(p) ? p : 'media://local/' + encodeURIComponent(p)) // grafiki ogłoszeń są w internecie
const layerStyle = computed(() => {
  const c = current.value
  // Zdjęcie i film: pasy obok obrazu w kolorze z ustawień, domyślnie czarne — na rzutniku czerń to brak
  // światła, więc na ścianie widać tylko sam obraz (przezroczystość pokazałaby pulpit Windows pod oknem).
  if (c.type !== 'text') return { backgroundColor: c.bg || '#000' }
  if (!c.bgImage) return { backgroundColor: c.bg }
  const dim = `rgba(0,0,0,${c.dim ?? 0.45})`
  return { backgroundColor: '#000', backgroundImage: `linear-gradient(${dim},${dim}),url("${mediaUrl(c.bgImage)}")` }
})

// Cień pod literami: im wyższy poziom (0–1), tym ciemniejszy i szerszy.
function textShadow(c) {
  if (!c.shadow) return 'none'
  const s = c.shadowLevel ?? 0.6
  return `0 0 ${0.04 + 0.16 * s}em rgba(0,0,0,${0.35 + 0.65 * s}), 0 0.04em ${0.08 + 0.4 * s}em rgba(0,0,0,${s}), 0 0 ${0.6 * s}em rgba(0,0,0,${0.8 * s})`
}

// Tekst, który się nie mieści, jest zmniejszany, aż wejdzie w całości.
function fit() {
  for (const box of root.value?.querySelectorAll('.txt') || []) {
    if (!box.clientHeight) continue
    const inner = box.firstElementChild
    const cs = getComputedStyle(box)
    const room = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)
    let fs = +box.dataset.fs || 12
    box.style.fontSize = fs + 'cqh'
    for (let n = 0; n < 40 && fs > 2 && (inner.scrollHeight > room + 1 || inner.scrollWidth > inner.clientWidth + 1); n++) {
      fs *= 0.93
      box.style.fontSize = fs + 'cqh'
    }
  }
}
// Strona internetowa: osobna, zamknięta sesja (partition „rzutnik-strona” — bez preloadu, bez Node), stały
// rozmiar 1920×1080 przeskalowany do sceny, żeby przewinięcie i powiększenie wyglądały tak samo w podglądzie i na rzutniku.
const WEB_W = 1920
const webScale = ref(1)
const webEl = ref(null)
const webReady = ref(false)
function webApply() {
  const el = webEl.value, c = current.value
  if (!el || !webReady.value || c?.type !== 'web') return
  try {
    el.setZoomFactor(+c.zoom || 1)
    el.setAudioMuted(!props.live)
    el.executeJavaScript(`window.scrollTo({ top: ${+c.scroll || 0}, behavior: 'smooth' }); Math.max(0, document.documentElement.scrollHeight - innerHeight)`).then(m => emit('webmax', m)).catch(() => {})
  } catch { /* strona jeszcze się ładuje */ }
}
// Film na stronie (YouTube i inne): „na cały ekran” — odtwarzacz na całe okienko strony (bez pełnego ekranu przeglądarki,
// który w okienku na rzutniku bywa zawodny); odtwórz/pauza — na każdym okienku z tą stroną (podgląd bez dźwięku).
const FILL_CSS = 'html.kns-fill, html.kns-fill body { overflow: hidden !important; background: #000 !important } html.kns-fill #movie_player, html.kns-fill .html5-video-player { position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; z-index: 2147483646 !important; background: #000 !important } html.kns-fill video.kns-solo { position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; object-fit: contain !important; z-index: 2147483647 !important; background: #000 !important } html.kns-fill .ytp-chrome-top, html.kns-fill .ytp-chrome-bottom, html.kns-fill .ytp-gradient-top, html.kns-fill .ytp-gradient-bottom, html.kns-fill .ytp-pause-overlay, html.kns-fill .ytp-ce-element { opacity: 0 !important; pointer-events: none !important }'
let cssOn = null
function webFill() {
  const el = webEl.value, c = current.value
  if (!el || !webReady.value || c?.type !== 'web') return
  if (cssOn !== el) { cssOn = el; el.insertCSS(FILL_CSS).catch(() => {}) }
  // poza YouTube: sam element <video> największy na stronie
  // pełny ekran włącza teraz przycisk odtwarzacza na stronie (NO_FS) — tu tylko oznaczenie filmu poza YouTube
  el.executeJavaScript(`(() => { if (!document.querySelector('#movie_player')) { const v = [...document.querySelectorAll('video')].sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0]; document.querySelectorAll('video.kns-solo').forEach(x => x.classList.remove('kns-solo')); if (v) v.classList.add('kns-solo') } })()`).catch(() => {})
}
function webCmd() {
  const el = webEl.value, c = current.value, cmd = c?.webCmd
  if (!el || !webReady.value || c?.type !== 'web' || !cmd || Date.now() - cmd.at > 10000) return
  const js = cmd.c === 'play' ? 'v.play()' : cmd.c === 'pause' ? 'v.pause()' : '(v.currentTime = 0, v.play())'
  el.executeJavaScript(`(() => { const v = [...document.querySelectorAll('video')].sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0]; if (v) { ${js} } })()`, true).catch(() => {})
}
watch(() => current.value?.fill, webFill)
watch(() => current.value?.webCmd?.at, webCmd)
// Klikanie w podglądzie: przezroczysta warstwa nad stroną łapie mysz i klawisze, przelicza na współrzędne strony (1920×1080)
// i oddaje procesowi głównemu — ten wysyła je do wszystkich okienek z tą stroną (podgląd i rzutnik robią to samo).
const KEYS = { ' ': 'Space', ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Enter: 'Enter', Backspace: 'Backspace', Escape: 'Escape', Tab: 'Tab', Delete: 'Delete', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown' }
let moveAt = 0
function webSend(ev) { const el = webEl.value; if (!el || !webReady.value) return; try { window.api?.webInput?.(el.getWebContentsId(), ev) } catch { /* strona się ładuje */ } }
function webPos(e) { const r = e.currentTarget.getBoundingClientRect(); return { x: Math.round((e.clientX - r.left) / webScale.value), y: Math.round((e.clientY - r.top) / webScale.value) } }
function webMouse(e, type) {
  if (type === 'mouseMove') { const now = performance.now(); if (now - moveAt < 30) return; moveAt = now }
  if (type === 'mouseDown') e.currentTarget.focus()
  webSend({ type, ...webPos(e), button: ['left', 'middle', 'right'][e.button] || 'left', clickCount: type === 'mouseMove' ? 0 : e.detail || 1 })
}
function webWheel(e) { webSend({ type: 'mouseWheel', ...webPos(e), deltaX: -e.deltaX, deltaY: -e.deltaY, canScroll: true }) }
function webKey(e, down) {
  const k = KEYS[e.key] || (e.key.length === 1 ? e.key : '')
  if (!k) return
  e.preventDefault()
  const modifiers = [e.ctrlKey && 'control', e.shiftKey && 'shift', e.altKey && 'alt'].filter(Boolean)
  webSend({ type: down ? 'keyDown' : 'keyUp', keyCode: k, modifiers })
  if (down && e.key.length === 1 && !e.ctrlKey && !e.altKey) webSend({ type: 'char', keyCode: e.key, modifiers })
}
function webRef(el) { if (el !== webEl.value) { webEl.value = el; webReady.value = false } }
// „Pełny ekran” na stronie (np. przycisk w YouTube): prawdziwy pełny ekran przejąłby całe okno aplikacji (panel z podglądem
// albo rzutnik) i nie dałoby się z niego wyjść — zamiast tego film wypełnia okienko strony (jak „na cały ekran” w Rzutniku).
const NO_FS = `(() => { if (window.__knsFs) return; window.__knsFs = 1; const root = document.documentElement, D = document, P = Element.prototype
  let el = null; const set = on => { root.classList.toggle('kns-fill', on); el = on ? el : null; try { Object.defineProperty(D, 'fullscreenElement', { configurable: true, get: () => el }); Object.defineProperty(D, 'webkitFullscreenElement', { configurable: true, get: () => el }) } catch {} D.dispatchEvent(new Event('fullscreenchange')); D.dispatchEvent(new Event('webkitfullscreenchange')); window.dispatchEvent(new Event('resize')) }
  P.requestFullscreen = P.webkitRequestFullscreen = P.webkitRequestFullScreen = function () { el = this; set(true); return Promise.resolve() }
  D.exitFullscreen = D.webkitExitFullscreen = D.webkitCancelFullScreen = function () { set(false); return Promise.resolve() } })()`
function onWebReady() { webReady.value = true; cssOn = null; try { webEl.value?.executeJavaScript(NO_FS).catch(() => {}) } catch { /* strona się ładuje */ } webApply(); webFill(); setTimeout(() => { webApply(); webFill() }, 1500) } // drugi raz — po doczytaniu obrazków
watch(() => [current.value?.scroll, current.value?.zoom, props.live], webApply)
const resize = new ResizeObserver(() => { fit(); if (root.value) webScale.value = root.value.clientWidth / WEB_W })
onMounted(() => { resize.observe(root.value); fit(); webScale.value = root.value.clientWidth / WEB_W })
watch(() => [layerKey.value, current.value?.text, current.value?.fs], () => nextTick(fit), { flush: 'post' })
onBeforeUnmount(() => { clearTimeout(timer); resize.disconnect() })

// Szybkie przełączanie przerywa przejście: starsze warstwy znikają od razu, żeby nie nakładały się trzy teksty naraz.
function beforeLeave(el) {
  el.querySelector('video')?.pause()
  for (const old of root.value?.querySelectorAll('.layer.fade-leave-active') || []) if (old !== el) (old as HTMLElement).style.display = 'none'
}
const VALIGN = { top: 'flex-start', center: 'center', bottom: 'flex-end' }

// Odliczanie: {odliczanie} w tekście to pozostały czas; po zerze — tekst końcowy (gdy jest).
const TOKEN = '{odliczanie}'
const tick = ref(Date.now())
const ticker = window.setInterval(() => { if (current.value?.text?.includes(TOKEN)) tick.value = Date.now() }, 250)
onBeforeUnmount(() => clearInterval(ticker))
const two = n => String(n).padStart(2, '0')
function left(ms) {
  const s = Math.ceil(ms / 1000), d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60
  if (d) return `${d} ${d === 1 ? 'dzień' : 'dni'} ${two(h)}:${two(m)}:${two(s % 60)}`
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`
}
const shown = computed(() => {
  const c = current.value
  if (!c?.text?.includes(TOKEN)) return c?.text
  if (!c.target) return c.text.replaceAll(TOKEN, '–:––')
  const ms = c.target - tick.value
  if (ms <= 0) return c.endText?.trim() ? c.endText : c.text.replaceAll(TOKEN, '0:00')
  return c.text.replaceAll(TOKEN, left(ms))
})
// Tekst dopasowuje się od nowa tylko, gdy zmieni się jego długość (nie co sekundę).
watch(() => shown.value?.length, () => nextTick(fit), { flush: 'post' })
let resume = false
watch(() => props.frozen, on => {
  const v = video.value
  if (!v) return
  if (on) { resume = !v.paused; v.pause() } else if (resume) v.play().catch(() => {})
})

function onVideo(e) {
  // Film na rzutniku zaczyna od miejsca wybranego w podglądzie.
  if (e.type === 'loadedmetadata' && props.live && !slides.value && props.item.startAt > 0) e.target.currentTime = props.item.startAt
  emit('video', e.target)
}
function onEnded(e) {
  onVideo(e)
  if (slides.value && props.followStep == null && props.item.auto !== false) ownStep.value++
}
</script>

<template>
  <div ref="root" class="stage" :class="{ has: !!current }" :style="{ '--fade': fadeMs + 'ms' }">
    <Transition name="fade" @before-leave="beforeLeave">
      <div v-if="current" :key="layerKey" class="layer" :style="layerStyle">
        <img v-if="current.type === 'image'" :src="mediaUrl(current.path)" :style="{ objectFit: current.fit }" alt="">
        <video v-else-if="current.type === 'video' && frame && typeof frame !== 'string'" class="frame" :srcObject="frame" autoplay muted playsinline></video>
        <img v-else-if="current.type === 'video' && frame !== null" v-show="frame" class="frame" :src="(frame as string) || undefined" alt="">
        <video
          v-else-if="current.type === 'video'"
          ref="video"
          :src="mediaUrl(current.path)"
          :loop="slides ? false : current.loop"
          :autoplay="live || !!slides"
          :muted="!live"
          :style="{ objectFit: current.fit }"
          @loadstart="onVideo" @loadedmetadata="onVideo" @timeupdate="onVideo"
          @play="onVideo" @pause="onVideo" @ended="onEnded"
        />
        <div v-else-if="current.type === 'web'" class="webbox">
          <webview :ref="webRef" :src="current.url" partition="rzutnik-strona" class="webpage" :style="{ transform: 'scale(' + webScale + ')' }" @dom-ready="onWebReady"></webview>
          <div v-if="interact" class="webhit" tabindex="0" title="Klikaj jak w przeglądarce — to samo dzieje się na rzutniku" @mousedown.prevent="webMouse($event, 'mouseDown')" @mouseup="webMouse($event, 'mouseUp')" @mousemove="webMouse($event, 'mouseMove')" @contextmenu.prevent @wheel.prevent="webWheel" @keydown="webKey($event, true)" @keyup="webKey($event, false)"></div>
        </div>
        <div v-else class="txt" :class="{ shadow: current.shadow }" :data-fs="current.fs" :style="{ color: current.color, textShadow: textShadow(current), alignItems: VALIGN[current.valign] || 'center' }">
          <div :style="{ textAlign: current.align }">{{ shown }}</div>
        </div>
      </div>
    </Transition>
  </div>
</template>
