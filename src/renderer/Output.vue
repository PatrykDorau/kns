<script setup lang="ts">
import { onMounted, ref } from 'vue'
import Stage from '@/components/display/Stage.vue'

const item = ref(null)
const stage = ref(null)
const frozen = ref(false)
const blank = ref(false)
let volume = 1
// wezwania z Kids Club (stores/kidsCalls.ts → main/kidsOverlay.ts): numery do odbioru dziecka nad obrazem rzutnika
const kids = ref<{ calls: { num: string }[], pos: string }>({ calls: [], pos: 'top' })
const kidsShown = ref<{ num: string }[]>([]) // ostatnie numery — zostają na czas znikania
const ping = ref(0)
// Stan odsyłany do panelu sterowania: pozycja filmu i numer slajdu sceny.
const state = { time: 0, duration: 0, paused: true, step: 0, lost: 0 }
const send = () => window.api.videoState({ ...state })

function onVideo(v) {
  if (v.volume !== volume) v.volume = volume
  Object.assign(state, { time: v.currentTime, duration: isFinite(v.duration) ? v.duration : 0, paused: v.paused })
  send()
}
function onStep(n) {
  state.step = n
  send()
}

// Zgubione klatki filmu (tylko w trakcie równego grania — start, przewinięcie i zapętlenie się nie liczą). Panel pilnuje
// po tym liczniku, czy podgląd nie zabiera płynności filmowi na sali (services/outputFrame.ts).
let seen: HTMLVideoElement | null = null, dropped = 0, at = 0, settle = 0
function watchFrames() {
  const v: HTMLVideoElement | null = stage.value?.video || null
  if (!v || v.paused || v.seeking) { seen = null; return }
  const q = v.getVideoPlaybackQuality(), jump = v.currentTime < at || v.currentTime - at > 3
  if (v !== seen || jump) { seen = v; settle = 2 }
  else if (settle) settle--
  else if (q.droppedVideoFrames > dropped) { state.lost += q.droppedVideoFrames - dropped; send() }
  dropped = q.droppedVideoFrames; at = v.currentTime
}

onMounted(() => {
  setInterval(watchFrames, 1000)
  document.title = 'Kościół Na Skale — obraz na rzutnik'
  document.body.classList.add('output')
  let painted = false
  window.api.onShow(payload => {
    if (payload?.volume != null) volume = payload.volume
    item.value = payload
    // pierwszy obraz gotowy — dopiero wtedy okno rzutnika się pokazuje
    if (!painted) { painted = true; setTimeout(() => window.api.outputPainted?.(), 90) } // ukryte okno nie dostaje klatek (requestAnimationFrame) — zwykły czas
  })
  window.api.onVideoCmd(cmd => {
    if (cmd.type === 'volume') volume = cmd.value
    else if (cmd.type === 'freeze') frozen.value = cmd.value
    else if (cmd.type === 'blank') blank.value = cmd.value
    else if (cmd.type === 'step' && !frozen.value) stage.value?.setStep(cmd.value)
    const v = stage.value?.video
    if (!v) return
    if (cmd.type === 'toggle') v.paused ? v.play() : v.pause()
    else if (cmd.type === 'play') v.play()
    else if (cmd.type === 'seek') v.currentTime = cmd.value
    else if (cmd.type === 'volume') v.volume = volume
  })
  window.api.onKids?.(s => {
    const calls = Array.isArray(s?.calls) ? s.calls : []
    const before = kidsShown.value.map(c => c.num)
    if (calls.length) { if (calls.some(c => !before.includes(c.num))) ping.value++; kidsShown.value = calls }
    kids.value = { calls, pos: s?.pos || 'top' }
  })
  window.api.outputReady()
})
</script>

<template>
  <Stage ref="stage" :item="item" live :frozen="frozen || blank" :class="{ blank }" @video="onVideo" @step="onStep" />
  <div class="kids" :class="[kids.pos, { on: kids.calls.length }]" aria-live="assertive">
    <div class="kids-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="6" r="3" /><path d="M8 21v-6l-2-3 3-2h6l3 2-2 3v6" /></svg></div>
    <div class="kids-t"><small>Prosimy o odbiór dziecka</small><span>{{ kidsShown.length > 1 ? 'Rodzice — zapraszamy do sali' : 'Rodzic — zapraszamy do sali' }}</span></div>
    <div :key="ping" class="kids-n"><b v-for="c in kidsShown" :key="c.num">{{ c.num }}</b></div>
  </div>
</template>

<style scoped>
.kids { position: fixed; z-index: 50; display: flex; align-items: center; gap: 1.6vw; max-width: 88vw; padding: 1.3vw 1.8vw 1.3vw 1.4vw; border-radius: 1.6vw;
  background: rgba(22, 15, 11, .92); color: #fff8ee; box-shadow: 0 1.2vw 3.5vw rgba(0, 0, 0, .45), inset 0 0 0 .12vw rgba(246, 168, 54, .55);
  font-family: "Bricolage Grotesque", "Segoe UI", system-ui, sans-serif; transition: opacity .45s ease, transform .55s cubic-bezier(.2, .8, .2, 1); opacity: 0; pointer-events: none; }
.kids.on { opacity: 1; transform: none !important; }
.kids.top { top: 3vh; left: 50%; translate: -50% 0; transform: translateY(-3vh); }
.kids.bottom { bottom: 4vh; left: 50%; translate: -50% 0; transform: translateY(3vh); }
.kids.top-left { top: 3vh; left: 2.5vw; transform: translateY(-3vh); }
.kids.top-right { top: 3vh; right: 2.5vw; transform: translateY(-3vh); }
.kids.bottom-left { bottom: 4vh; left: 2.5vw; transform: translateY(3vh); }
.kids.bottom-right { bottom: 4vh; right: 2.5vw; transform: translateY(3vh); }
.kids-ic { flex: none; display: grid; place-items: center; width: 4.2vw; height: 4.2vw; border-radius: 1.1vw; background: #f6a836; color: #241505; }
.kids-ic svg { width: 2.6vw; height: 2.6vw; }
.kids-t { display: flex; flex-direction: column; gap: .25vw; min-width: 0; white-space: nowrap; }
.kids-t small { font-size: 1.15vw; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; color: #f6a836; }
.kids-t span { font-size: 1.5vw; font-weight: 600; color: #f3d7ae; }
.kids-n { flex: none; display: flex; flex-wrap: wrap; gap: .7vw; max-width: 58vw; margin-left: .4vw; }
.kids-n b { display: grid; place-items: center; min-width: 5.4vw; height: 5.4vw; padding: 0 1vw; box-sizing: border-box; border-radius: 1.1vw; background: #fff8ee; color: #1b120c;
  font-size: 3.4vw; font-weight: 800; letter-spacing: -.02em; font-variant-numeric: tabular-nums; animation: kpop .6s cubic-bezier(.2, .8, .2, 1); }
@keyframes kpop { from { transform: scale(.6); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .kids, .kids-n b { transition: none; animation: none; } }
</style>
