<script setup lang="ts">
// Rzutnik → „Ekran sceny”: ekran dla kaznodziei i zespołu (telewizor przy scenie, tablet, drugi monitor). Adres z kodem QR,
// okno na monitorze tego komputera, czas kazania i wiadomości od technika (np. „Zostało 5 minut”).
import { computed, onBeforeUnmount, ref } from 'vue'
import qrcode from 'qrcode-generator'
import Icon from '@/components/common/Icon.vue'
import { displays, settings } from '@/stores'
import { closeStageWindow, enableStage, openStageWindow, renewStageKey, stage, stageLinked, stageMessage, stageTimer, stageTimerAdd, stageTimerPause, stageUrl } from '@/services/stageScreen'

const emit = defineEmits<{ close: [] }>()
const QUICK = ['Zostało 5 minut', 'Zostały 2 minuty', 'Czas kończyć', 'Wolniej', 'Mikrofon bliżej', 'Jeszcze raz refren', 'Ostatnia zwrotka', 'Teraz modlitwa']
const MINUTES = [20, 25, 30, 35, 40, 45]

const now = ref(Date.now())
const clock = setInterval(() => { now.value = Date.now() }, 500)
onBeforeUnmount(() => clearInterval(clock))

const qr = computed(() => { if (!stageUrl.value) return ''; const q = qrcode(0, 'M'); q.addData(stageUrl.value); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }) })
const showQr = ref(false)
const copied = ref(false)
function copy() { navigator.clipboard.writeText(stageUrl.value).then(() => { copied.value = true; setTimeout(() => { copied.value = false }, 2000) }).catch(() => {}) }
const linked = computed(() => { void now.value; return stageLinked.value })

// monitor: domyślnie ostatnio użyty albo pierwszy inny niż ten z panelem
const screenId = ref<number | null>(settings.stageDisplay ?? (displays.value.find(d => !d.current) || displays.value[0])?.id ?? null)
const winErr = ref('')
async function openWin() { winErr.value = await openStageWindow(screenId.value) }
const dlabel = d => `${d.label} — ${d.width}×${d.height}${d.current ? ' (ten ekran)' : ''}`

// czas kazania
const custom = ref<number | null>(null)
const left = computed(() => { const t = stage.timer; return t ? (t.paused != null ? t.paused : t.end - now.value) : 0 })
const mmss = ms => { const t = Math.round(Math.abs(ms) / 1000); return (ms < 0 ? '+' : '') + Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0') }
function startCustom() { if (custom.value && custom.value > 0) { stageTimer(Math.min(180, custom.value)); custom.value = null } }

// wiadomości
const text = ref('')
const own = computed(() => settings.stageMsgs || [])
function sendText() { if (!text.value.trim()) return; stageMessage(text.value); text.value = '' }
function save() {
  const t = text.value.trim().slice(0, 120)
  if (!t || QUICK.includes(t) || own.value.includes(t)) return
  settings.stageMsgs = [...own.value, t].slice(-12)
}
const drop = (t: string) => { settings.stageMsgs = own.value.filter(x => x !== t) }
</script>

<template>
  <div class="np sp" role="dialog" aria-label="Ekran sceny">
    <div class="np-head"><b>Ekran sceny</b><button class="iconbtn" aria-label="Zamknij" @click="emit('close')"><Icon name="x" /></button></div>

    <section v-if="!settings.stageOn">
      <p class="sp-intro">Dla kaznodziei i zespołu: telewizor przy scenie, tablet albo drugi monitor. Widać na nim, co jest teraz na rzutniku i co będzie dalej (tekst pieśni, slajd), kolejne pieśni z planu, zegar, czas kazania i Twoje wiadomości („Zostało 5 minut”).</p>
      <button class="primary" @click="enableStage(true)"><Icon name="stage" />Włącz ekran sceny</button>
    </section>

    <template v-else>
      <section>
        <h3><Icon name="link" />Gdzie otworzyć<span class="sp-st" :class="{ ok: linked || stage.win }">{{ linked || stage.win ? 'ekran połączony' : 'żaden ekran nie jest otwarty' }}</span></h3>
        <div class="sp-row">
          <label class="fld"><span>Monitor</span><select v-model="screenId"><option v-for="d in displays" :key="d.id" :value="d.id">{{ dlabel(d) }}</option></select></label>
          <button v-if="!stage.win" @click="openWin"><Icon name="monitor" />Otwórz na monitorze</button>
          <button v-else @click="closeStageWindow()"><Icon name="x" />Zamknij okno</button>
        </div>
        <p v-if="winErr" class="np-muted">{{ winErr }}</p>
        <p class="np-muted">Telewizor ze Smart TV, tablet albo telefon — otwórz w przeglądarce ten adres (działa przez internet, także z innej sieci):</p>
        <div class="sp-row">
          <label class="fld st-grow"><span>Adres</span><input :value="stageUrl" readonly @focus="($event.target as HTMLInputElement).select()"></label>
          <button class="small" @click="copy"><Icon :name="copied ? 'check' : 'copy'" />{{ copied ? 'Skopiowano' : 'Kopiuj' }}</button>
          <button class="small" :aria-expanded="showQr" @click="showQr = !showQr"><Icon name="qr" />Kod</button>
        </div>
        <div v-if="showQr" class="sp-qr" v-html="qr"></div>
      </section>

      <section>
        <h3><Icon name="timer" />Czas kazania</h3>
        <template v-if="stage.timer">
          <div class="sp-timer" :class="{ over: left < 0, warn: left >= 0 && left < 300000 }">
            <b>{{ mmss(left) }}</b><small>{{ left < 0 ? 'po czasie' : stage.timer.paused != null ? 'wstrzymane' : 'zostało z ' + stage.timer.len + ' min' }}</small>
          </div>
          <div class="sp-row">
            <button class="small" @click="stageTimerAdd(-1)">−1 min</button>
            <button class="small" @click="stageTimerAdd(1)">+1 min</button>
            <button class="small" @click="stageTimerAdd(5)">+5 min</button>
            <button class="small" @click="stageTimerPause()"><Icon :name="stage.timer.paused != null ? 'play' : 'pause'" />{{ stage.timer.paused != null ? 'Wznów' : 'Wstrzymaj' }}</button>
            <button class="small" @click="stageTimer(0)"><Icon name="x" />Zakończ</button>
          </div>
        </template>
        <div v-else class="sp-row">
          <button v-for="m in MINUTES" :key="m" class="small" @click="stageTimer(m)">{{ m }} min</button>
          <form class="sp-custom" @submit.prevent="startCustom"><label class="fld"><span>Minuty</span><input v-model.number="custom" type="number" min="1" max="180" placeholder="min"></label><button class="small" :disabled="!custom">Start</button></form>
        </div>
      </section>

      <section>
        <h3><Icon name="chat" />Wiadomość na ekran</h3>
        <p v-if="stage.msg" class="sp-now"><b>{{ stage.msg.text }}</b><button class="small" @click="stageMessage('')">Zdejmij</button></p>
        <form class="sp-row" @submit.prevent="sendText">
          <label class="fld st-grow"><span>Wiadomość</span><input v-model="text" maxlength="120" placeholder="Np. Zostało 5 minut"></label>
          <button class="primary small" :disabled="!text.trim()">Pokaż</button>
          <button type="button" class="small" :disabled="!text.trim()" title="Dodaj do szybkich wiadomości" @click="save"><Icon name="plus" /></button>
        </form>
        <div class="sp-chips">
          <button v-for="q in QUICK" :key="q" class="small" :class="{ on: stage.msg?.text === q }" @click="stageMessage(q)">{{ q }}</button>
          <span v-for="q in own" :key="'o' + q" class="sp-own"><button class="small" :class="{ on: stage.msg?.text === q }" @click="stageMessage(q)">{{ q }}</button><button class="iconbtn" :aria-label="'Usuń szybką wiadomość: ' + q" @click="drop(q)"><Icon name="x" /></button></span>
        </div>
      </section>

      <section class="sp-foot">
        <button class="small" title="Stary adres (i kod QR) przestanie działać" @click="renewStageKey">Nowy adres</button>
        <button class="small" @click="enableStage(false)">Wyłącz ekran sceny</button>
      </section>
    </template>
  </div>
</template>

<style scoped>
.np { position: absolute; z-index: 60; top: calc(100% + 6px); right: 0; max-height: min(680px, 82vh); overflow: auto; padding: 12px 14px; border-radius: 14px; background: var(--panel); border: 1px solid var(--line); box-shadow: 0 16px 40px rgba(0, 0, 0, .4); display: grid; gap: 12px; text-align: left; }
.np-head { display: flex; align-items: center; justify-content: space-between; }
.np h3 { display: flex; align-items: center; gap: 6px; margin: 0 0 8px; font-size: 14px; }
.np h3 :deep(svg) { width: 16px; height: 16px; }
.np section + section { padding-top: 10px; border-top: 1px solid var(--line); }
.np-muted { margin: 4px 0 0; font-size: 12.5px; color: var(--muted); }
.sp { width: min(520px, calc(100vw - 24px)); }
.sp-intro { margin: 0 0 10px; font-size: 13px; line-height: 1.45; color: var(--muted); }
.sp h3 { flex-wrap: wrap; }
.sp-st { margin-left: auto; padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 500; color: var(--muted); background: color-mix(in srgb, var(--text) 7%, transparent); }
.sp-st.ok { color: #5fd38d; background: color-mix(in srgb, #5fd38d 14%, transparent); }
.sp-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.sp-row + .sp-row, .sp-row + p, p + .sp-row { margin-top: 6px; }
.sp-row select, .sp-row input:not([type=number]) { flex: 1; min-width: 0; }
.sp-qr { width: 160px; margin-top: 8px; padding: 6px; border-radius: 8px; background: #fff; }
.sp-qr :deep(svg) { display: block; width: 100%; height: auto; }
.sp-custom { display: inline-flex; gap: 4px; }
.sp-custom input { width: 64px; }
.sp-timer { display: flex; align-items: baseline; gap: 10px; margin-bottom: 8px; }
.sp-timer b { font-size: 30px; font-variant-numeric: tabular-nums; }
.sp-timer small { color: var(--muted); }
.sp-timer.warn b { color: var(--accent); }
.sp-timer.over b { color: #ff6b6f; }
.sp-now { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0 0 8px; padding: 8px 10px; border-radius: 10px; background: color-mix(in srgb, var(--accent) 18%, transparent); }
.sp-chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 8px; }
.sp-chips button.on { background: var(--accent); color: #1a1208; }
.sp-own { display: inline-flex; align-items: center; }
.sp-own .iconbtn { width: 24px; height: 24px; }
.sp-foot { display: flex; justify-content: space-between; gap: 8px; }
</style>
