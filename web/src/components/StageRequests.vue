<script lang="ts">
// @ts-nocheck — stan i działania wspólne (useApp)
import { computed, defineComponent, onMounted, reactive } from 'vue'
import { useApp } from '@/composables/useApp'
import { ask } from '@/utils/ask'

// „Do ogłoszenia” (zakładka w „Ogłoszeniach”, #112): członek prosi prowadzącego nabożeństwo, żeby coś ogłosił
// (np. Szlachetna Paczka), wybierając nabożeństwo. Prowadzący ma tu listę na dany dzień — duży tekst, odhaczanie
// „Ogłoszone” (widać kto) — i pod nią nowe ogłoszenia z aplikacji od poprzedniego nabożeństwa. Baza: prosby-ogloszen.sql.
const st = reactive({ list: [], loaded: false, busy: false, error: '', form: { date: '', text: '' }, open: false, day: '', big: false })
export default defineComponent({
  setup() {
    const app = useApp()
    const day = d => new Date(String(d).slice(0, 10) + 'T12:00')
    const dayName = d => day(d).toLocaleDateString('pl', { weekday: 'long', day: 'numeric', month: 'long' })
    const short = d => day(d).toLocaleDateString('pl', { weekday: 'short', day: 'numeric', month: 'short' })
    // najbliższe nabożeństwa (do wyboru w prośbie i jako dni listy)
    const upcoming = computed(() => [...new Set(app.services.value.filter(s => s.date && s.date >= app.todayStr.value).map(s => s.date))].sort().slice(0, 6))
    // dni z prośbami albo najbliższe nabożeństwo
    const days = computed(() => [...new Set([...upcoming.value.slice(0, 1), ...st.list.map(r => String(r.date).slice(0, 10))])].sort())
    const shown = computed(() => st.day || days.value[0] || '')
    const forDay = computed(() => st.list.filter(r => String(r.date).slice(0, 10) === shown.value))
    const doneN = computed(() => forDay.value.filter(r => r.done).length)
    // nowe ogłoszenia z aplikacji od poprzedniego nabożeństwa (prowadzący może o nich przypomnieć)
    const appAnns = computed(() => {
      if (!shown.value) return []
      const prev = app.services.value.map(s => s.date).filter(d => d && d < shown.value).sort().at(-1)
      const from = prev ? day(prev).getTime() : day(shown.value).getTime() - 7 * 864e5
      return app.activeAnns.value.filter(a => a.audience !== 'council' && (+a.date || 0) >= from).slice(0, 12)
    })
    async function load() {
      try { const r = await app.api.call('stageList'); st.list = r?.list || []; st.error = '' }
      catch (e) { st.error = e.message || String(e) } finally { st.loaded = true }
    }
    onMounted(() => { if (!st.form.date) st.form.date = upcoming.value[0] || ''; load() })
    const run = async (fn, msg = '') => {
      st.busy = true
      try { await fn(); await load(); if (msg) app.showToast(msg) } catch (e) { st.error = e.message || String(e) } finally { st.busy = false }
    }
    const send = () => run(async () => {
      await app.api.call('stageAdd', { date: st.form.date, text: st.form.text })
      st.day = st.form.date; st.form.text = ''; st.open = false
    }, 'Prośba zapisana — prowadzący zobaczy ją na liście.')
    const mark = r => run(() => app.api.call('stageMark', { id: r.id, done: !r.done }))
    const remove = async r => { if (await ask('Usunąć tę prośbę o ogłoszenie?', { ok: 'Usuń', danger: true })) run(() => app.api.call('stageDelete', { id: r.id }), 'Usunięto.') }
    const time = t => new Date(t).toLocaleTimeString('pl', { hour: '2-digit', minute: '2-digit' })
    return { ...app, st, upcoming, days, shown, forDay, doneN, appAnns, send, mark, remove, dayName, short, time }
  },
})
</script>

<template>
  <!-- nowa prośba: formularz po kliknięciu -->
  <div v-if="!st.open" class="pr-add sr-top">
    <button v-if="canSubmit" class="primary" @click="st.open = true; st.form.date = st.form.date || upcoming[0] || ''"><svg class="i"><use href="#plus"/></svg>Poproś o ogłoszenie</button>
    <button class="small" :class="{ on: st.big }" :aria-pressed="st.big" title="Duży tekst — do czytania z telefonu przy mikrofonie" @click="st.big = !st.big"><svg class="i"><use href="#mic"/></svg>Widok prowadzącego</button>
  </div>
  <section v-else class="form-sec sr-form">
    <h3>Prośba o ogłoszenie na nabożeństwie</h3>
    <p class="form-hint"><svg class="i"><use href="#megaphone"/></svg><span>Prowadzący nabożeństwo zobaczy ją na swojej liście i ogłosi. Napisz krótko: co, kiedy, do kogo się zgłosić.</span></p>
    <label for="srDate">Na które nabożeństwo</label>
    <select id="srDate" v-model="st.form.date">
      <option v-for="d in upcoming" :key="d" :value="d">{{ dayName(d) }}</option>
    </select>
    <textarea v-model="st.form.text" class="short" maxlength="1000" placeholder="np. Szlachetna Paczka — zbieramy dary do 10 grudnia, szczegóły u Ani po nabożeństwie" aria-label="Co ogłosić"></textarea>
    <p v-if="!upcoming.length" class="note">Nie ma jeszcze zaplanowanych nabożeństw — poproś organizatora o dodanie najbliższego.</p>
    <p v-if="st.error" class="error">{{ st.error }}</p>
    <div class="bar"><button class="primary" :disabled="st.busy || !st.form.date || st.form.text.trim().length < 3" @click="send"><svg class="i"><use href="#megaphone"/></svg>Wyślij prośbę</button><button :disabled="st.busy" @click="st.open = false">Anuluj</button></div>
  </section>
  <p v-if="!st.open && st.error" class="error">{{ st.error }}</p>

  <!-- dni (nabożeństwa) z prośbami -->
  <nav v-if="days.length > 1" class="deck-words sr-days" aria-label="Nabożeństwo">
    <button v-for="d in days" :key="d" :class="{ on: shown === d }" :aria-pressed="shown === d" @click="st.day = d">{{ short(d) }}</button>
  </nav>
  <div class="section"><h2>{{ shown ? 'Do ogłoszenia · ' + dayName(shown) : 'Do ogłoszenia' }}</h2><small v-if="forDay.length" class="muted">ogłoszone {{ doneN }} z {{ forDay.length }}</small></div>
  <div v-if="!st.loaded" class="skel-list" aria-busy="true" aria-label="Wczytywanie"><div v-for="n in 3" :key="n" class="skel skel-row"></div></div>
  <p v-else-if="!forDay.length" class="note">Na to nabożeństwo nikt jeszcze nie prosił o ogłoszenie.</p>
  <div class="wide-list sr-list" :class="{ big: st.big }">
    <article v-for="r in forDay" :key="r.id" class="ann sr-item" :class="{ done: r.done }">
      <button class="sr-check" :aria-pressed="r.done" :disabled="st.busy" :title="r.done ? 'Cofnij — jeszcze nie ogłoszone' : 'Odhacz — ogłoszone'" @click="mark(r)"><svg v-if="r.done" class="i"><use href="#check"/></svg></button>
      <div class="sr-body">
        <p class="sr-text">{{ r.text }}</p>
        <small class="sr-by">prosi: {{ r.author || '—' }}<template v-if="r.done"> · ogłoszone{{ r.doneBy ? ' (' + r.doneBy + ', ' + time(r.doneAt) + ')' : '' }}</template></small>
      </div>
      <button v-if="r.canDelete" class="small danger sr-del" :disabled="st.busy" aria-label="Usuń prośbę" @click="remove(r)"><svg class="i"><use href="#trash"/></svg></button>
    </article>
  </div>
  <!-- przypomnienie: nowe ogłoszenia w aplikacji od poprzedniego nabożeństwa -->
  <template v-if="appAnns.length">
    <div class="section"><h2>Nowe w aplikacji</h2><small class="muted">od poprzedniego nabożeństwa — można o nich przypomnieć</small></div>
    <div class="wide-list sr-list" :class="{ big: st.big }">
      <button v-for="a in appAnns" :key="a.id" class="ann sr-app" @click="openAnn(a)"><b>{{ a.title }}</b><span v-if="a.text" class="ann-body">{{ a.text }}</span></button>
    </div>
  </template>
</template>

<style scoped>
.sr-top { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.sr-top .on { border-color: var(--accent); color: var(--accent-text, var(--accent)); }
.sr-form select { width: 100%; margin-bottom: 8px; }
.sr-days { margin: 12px 0 0; }
.section small { margin-left: auto; }
.sr-item { display: grid; grid-template-columns: auto 1fr auto; gap: 12px; align-items: start; }
.sr-check { display: grid; place-items: center; width: 30px; height: 30px; padding: 0; border-radius: 9px; border: 2px solid var(--line); background: transparent; color: #fff; }
.sr-check[aria-pressed="true"] { background: #2f9e6b; border-color: #2f9e6b; }
.sr-check svg.i { width: 18px; height: 18px; }
.sr-body { min-width: 0; }
.sr-text { margin: 2px 0 4px; white-space: pre-line; font-size: 16px; line-height: 1.45; }
.sr-by { color: var(--muted); }
.sr-item.done .sr-text { color: var(--muted); text-decoration: line-through; text-decoration-color: color-mix(in srgb, var(--muted) 60%, transparent); }
.sr-del { align-self: center; }
.sr-list.big .sr-text { font-size: 22px; line-height: 1.4; }
.sr-list.big .sr-check { width: 40px; height: 40px; }
.sr-list.big .sr-app b { font-size: 20px; }
.sr-app { display: flex; flex-direction: column; gap: 4px; text-align: left; }
</style>
