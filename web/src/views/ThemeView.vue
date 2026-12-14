<script lang="ts">
// @ts-nocheck — stan i działania wspólne (useApp)
import { computed, defineComponent, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useApp } from '@/composables/useApp'
import { ask } from '@/utils/ask'
import { cached, remember } from '@/utils/viewCache'

// Post i modlitwa: dzień, tydzień, 30 dni… Dni (do 7 — pasek, więcej — kalendarz) → temat dnia, kto się zapisał (imiennie) i „Zapisz mnie”,
// opcjonalnie dyżury godzinne. Widać jeden termin (trwający albo najbliższy), pozostałe pod „Inne terminy”. Ustala organizator albo rada (tygodnie.sql).
const at = d => new Date(d + 'T12:00')
const iso = d => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10) }
const plus = (d, n) => { const x = at(d); x.setDate(x.getDate() + n); return iso(x) }
const hh = n => String(n).padStart(2, '0')
function rangeOf(a, b) { const out = []; for (let d = a; d <= b && out.length < 62; d = plus(d, 1)) out.push(d); return out }
function span(t) {
  const a = at(t.starts), b = at(t.ends), dm = { day: 'numeric', month: 'long' }
  if (t.starts === t.ends) return a.toLocaleDateString('pl-PL', { weekday: 'long', ...dm })
  return a.getMonth() === b.getMonth() ? a.getDate() + '–' + b.toLocaleDateString('pl-PL', dm) : a.toLocaleDateString('pl-PL', dm) + ' – ' + b.toLocaleDateString('pl-PL', dm)
}
export default defineComponent({
  emits: ['editing'],
  setup(_, { emit }) {
    const app = useApp()
    const who = () => app.me.value?.email
    const st = reactive({ list: [], can: false, today: iso(Date.now()), loaded: false, busy: false, error: '', id: null, day: '', old: false, form: null })
    watch(() => !!st.form, v => emit('editing', v))
    { const c = cached('tygodnie', who()); if (c) Object.assign(st, c, { loaded: true }) }
    const live = computed(() => st.list.filter(t => t.ends >= st.today))
    const others = computed(() => [...live.value, ...st.list.filter(t => t.ends < st.today).reverse()].filter(t => t.id !== st.id))
    const cur = computed(() => st.list.find(t => t.id === st.id) || null)
    const days = computed(() => (cur.value ? rangeOf(cur.value.starts, cur.value.ends) : []))
    const strip = ref(null)
    // wybrany dzień w pasku zawsze widoczny (miesiąc nie mieści się na ekranie)
    const showDay = () => nextTick(() => { const el = strip.value?.querySelector('[aria-pressed=true]'); if (el) strip.value.scrollLeft = el.offsetLeft - strip.value.offsetLeft - 60 })
    function select(t) {
      if (!t) { st.id = null; return }
      st.id = t.id
      st.day = st.today >= t.starts && st.today <= t.ends ? st.today : t.starts
      showDay()
    }
    async function load() {
      try {
        const r = (await app.api.call('themes')) || {}
        Object.assign(st, { list: r.list || [], can: !!r.can, today: r.today || st.today })
        remember('tygodnie', who(), { list: st.list, can: st.can, today: st.today })
        st.loaded = true
        if (!cur.value) select(live.value[0])
        else if (!days.value.includes(st.day)) select(cur.value)
      } catch (e) { st.error = e.message; st.loaded = true; throw e }
    }
    if (st.loaded) select(live.value[0])
    onMounted(() => { showDay(); load().catch(() => {}) })

    const wd = d => at(d).toLocaleDateString('pl-PL', { weekday: 'short' }).replace('.', '')
    const long = d => (d === st.today ? 'Dziś, ' : '') + at(d).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' })
    const on = (d, slot) => (cur.value?.signups || []).filter(s => s.day === d && (slot == null || s.slot === slot))
    const peopleOn = d => new Set(on(d).map(s => s.name)).size
    const iAm = (d, slot) => on(d, slot).some(s => s.mine)
    const gone = computed(() => st.day < st.today)
    const slots = computed(() => (cur.value?.hours ? Array.from({ length: cur.value.hto - cur.value.hfrom }, (_, i) => 'h' + hh(cur.value.hfrom + i)) : []))
    const hour = s => s.slice(1) + ':00'
    const taken = computed(() => slots.value.filter(s => on(st.day, s).length).length)
    async function run(fn, ok = '') {
      st.busy = true; st.error = ''
      try { await fn(); await load(); if (ok) app.showToast(ok); return true } catch (e) { st.error = e.message; return false } finally { st.busy = false }
    }
    // zapis i wypisanie: pierwsze kliknięcie pyta, drugie (w ciągu 5 s, tego samego dnia) wykonuje
    const sure = ref('')
    let sureTimer = 0
    const asks = slot => sure.value === st.day + '|' + slot
    watch(() => [st.day, st.id], () => { sure.value = '' })
    onUnmounted(() => clearTimeout(sureTimer))
    function toggle(slot) {
      clearTimeout(sureTimer)
      if (!asks(slot)) { sure.value = st.day + '|' + slot; sureTimer = window.setTimeout(() => { sure.value = '' }, 5000); return }
      sure.value = ''
      const join = !iAm(st.day, slot), what = /^h\d\d$/.test(slot) ? hour(slot) : slot
      run(() => app.api.call('themeSign', { id: cur.value.id, days: [st.day], slot, join }), (join ? 'Zapisano: ' : 'Wypisano: ') + what + ', ' + at(st.day).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' }) + '.')
    }
    // powyżej tygodnia: kalendarz od poniedziałku (puste pola przed pierwszym dniem)
    const cal = computed(() => days.value.length > 7)
    const lead = computed(() => (cal.value ? (at(days.value[0]).getDay() + 6) % 7 : 0))
    const monthOn = d => (cal.value && (d === days.value[0] || at(d).getDate() === 1) ? at(d).toLocaleDateString('pl-PL', { month: 'short' }).replace('.', '') : '')

    // ---- formularz organizatora ----
    function edit(t) {
      st.error = ''
      const mon = plus(st.today, ((8 - at(st.today).getDay()) % 7) || 7) // najbliższy poniedziałek
      st.form = t ? { ...t, acts: [...t.acts], days: { ...t.days }, notify: false, act: '' }
        : { id: null, title: 'Post i modlitwa', about: '', starts: mon, ends: plus(mon, 6), acts: ['Modlitwa', 'Post'], days: {}, hours: false, hfrom: 6, hto: 22, notify: true, act: '' }
      scrollTo(0, 0)
    }
    const formDays = computed(() => (st.form?.starts && st.form?.ends ? rangeOf(st.form.starts, st.form.ends) : []))
    function fixEnd() { const f = st.form; if (f.starts && (!f.ends || f.ends < f.starts)) f.ends = plus(f.starts, 6) }
    function addAct() { const f = st.form, a = f.act.trim(); if (a && !f.acts.some(x => x.toLowerCase() === a.toLowerCase()) && f.acts.length < 8) f.acts.push(a); f.act = '' }
    async function save() {
      addAct()
      const f = st.form
      let id = f.id
      if (await run(async () => { id = await app.api.call('themeSave', { id: f.id, notify: f.notify, v: { title: f.title, about: f.about, starts: f.starts, ends: f.ends, days: f.days, acts: f.acts, hours: f.hours, hfrom: f.hfrom, hto: f.hto } }) }, f.id ? 'Zapisano.' : 'Ogłoszono.')) {
        st.form = null; select(st.list.find(t => t.id === id))
      }
    }
    async function remove() {
      const f = st.form, n = (cur.value?.signups || []).length
      if (!(await ask(`„${f.title}” zniknie razem z zapisami${n ? ' (' + n + ')' : ''}. Tego nie da się cofnąć.`, { title: 'Usunąć?', ok: 'Usuń', danger: true }))) return
      if (await run(() => app.api.call('themeDelete', { id: f.id }), 'Usunięto.')) { st.form = null; select(live.value[0]) }
    }
    return { ...app, st, live, others, cur, days, strip, select, span, wd, at, long, on, peopleOn, iAm, gone, slots, hour, taken, toggle, asks, cal, lead, monthOn, edit, formDays, fixEnd, addAct, save, remove, hh }
  },
})
</script>

<template>
  <p v-if="st.error" class="error" role="alert">{{ st.error }}</p>

  <!-- organizator: nowy albo zmiana -->
  <form v-if="st.form" class="tt-form card" @submit.prevent="save">
    <h2>{{ st.form.id ? 'Zmień' : 'Nowy czas postu i modlitwy' }}</h2>
    <label>Temat <input v-model="st.form.title" maxlength="80" placeholder="np. 30 dni postu i modlitwy" autocomplete="off" required></label>
    <div class="tt-two">
      <label>Od <input v-model="st.form.starts" type="date" required @change="fixEnd"></label>
      <label>Do <input v-model="st.form.ends" type="date" :min="st.form.starts" required></label>
    </div>
    <p v-if="formDays.length" class="tt-len">{{ formDays.length === 1 ? '1 dzień' : formDays.length + ' dni' }}</p>
    <label>Opis (opcjonalnie) <textarea v-model="st.form.about" rows="3" maxlength="3000" placeholder="Po co, jak się przygotować, gdzie się spotykamy"></textarea></label>
    <fieldset>
      <legend>Na co można się zapisać (na cały dzień)</legend>
      <p v-if="st.form.acts.length" class="tt-chips"><span v-for="(a, i) in st.form.acts" :key="a">{{ a }}<button type="button" :aria-label="'Usuń: ' + a" @click="st.form.acts.splice(i, 1)"><svg class="i"><use href="#x"/></svg></button></span></p>
      <div class="tt-add"><input v-model="st.form.act" maxlength="40" placeholder="np. Post od mediów" aria-label="Nowa pozycja" autocomplete="off" @keydown.enter.prevent="addAct"><button type="button" :disabled="!st.form.act.trim()" @click="addAct">Dodaj</button></div>
    </fieldset>
    <label class="tt-check"><input v-model="st.form.hours" type="checkbox"> Także dyżury modlitewne na godziny</label>
    <div v-if="st.form.hours" class="tt-two">
      <label>Pierwsza godzina <select v-model.number="st.form.hfrom" class="field"><option v-for="n in 24" :key="n" :value="n - 1">{{ hh(n - 1) }}:00</option></select></label>
      <label>Koniec <select v-model.number="st.form.hto" class="field"><option v-for="n in 24" :key="n" :value="n" :disabled="n <= st.form.hfrom">{{ hh(n) }}:00</option></select></label>
    </div>
    <details :open="Object.keys(st.form.days).length > 0">
      <summary>Temat na każdy dzień (opcjonalnie)</summary>
      <label v-for="d in formDays" :key="d" class="tt-dayrow"><span>{{ wd(d) }} {{ at(d).getDate() }}.{{ hh(at(d).getMonth() + 1) }}</span><input v-model="st.form.days[d]" maxlength="300" placeholder="np. Módlmy się o rodziny" autocomplete="off"></label>
    </details>
    <label class="tt-check"><input v-model="st.form.notify" type="checkbox"> Powiadom członków{{ st.form.id ? ' o zmianie' : '' }}</label>
    <div class="row">
      <button class="primary" :disabled="st.busy || st.form.title.trim().length < 2">{{ st.busy ? 'Zapisuję…' : st.form.id ? 'Zapisz' : 'Ogłoś' }}</button>
      <button type="button" class="ghost" @click="st.form = null; st.error = ''">Anuluj</button>
      <button v-if="st.form.id" type="button" class="ghost tt-del" :disabled="st.busy" @click="remove">Usuń</button>
    </div>
  </form>

  <div v-else-if="!st.loaded" class="skel-list" aria-busy="true" aria-label="Wczytywanie"><div v-for="n in 3" :key="n" class="skel skel-row"></div></div>

  <template v-else>
    <button v-if="!cur && st.can" class="tt-new" @click="edit(null)"><svg class="i"><use href="#plus"/></svg>Zaplanuj post i modlitwę</button>
    <section v-if="cur" class="tt-cur">
      <div class="tt-head">
        <div><h2>{{ cur.title }}</h2><p>{{ span(cur) }}{{ cur.ends < st.today ? ' · zakończony' : '' }}</p></div>
        <button v-if="st.can" class="small" @click="edit(cur)"><svg class="i"><use href="#pencil"/></svg>Zmień</button>
      </div>
      <p v-if="cur.about" class="tt-about">{{ cur.about }}</p>

      <div class="tt-main" :class="{ 'tt-long': cal }">
      <div ref="strip" :class="cal ? 'tt-cal' : 'tt-strip'" role="group" aria-label="Dni">
        <template v-if="cal"><span v-for="n in ['pon', 'wt', 'śr', 'czw', 'pt', 'sob', 'niedz']" :key="n" class="tt-wd" aria-hidden="true">{{ n }}</span><span v-for="n in lead" :key="'p' + n" aria-hidden="true"></span></template>
        <button v-for="d in days" :key="d" :class="{ on: d === st.day, gone: d < st.today, me: iAm(d), now: d === st.today }" :aria-pressed="d === st.day" :aria-label="long(d) + ', zapisanych: ' + peopleOn(d) + (iAm(d) ? ', jesteś na liście' : '')" @click="st.day = d">
          <small v-if="cal && monthOn(d)" class="tt-mon">{{ monthOn(d) }}</small><small v-else-if="!cal">{{ d === st.today ? 'dziś' : wd(d) }}</small><b>{{ at(d).getDate() }}</b><i>{{ peopleOn(d) || '' }}</i>
        </button>
      </div>

      <section class="tt-day">
        <h3>{{ long(st.day) }}</h3>
        <p v-if="cur.days[st.day]" class="tt-topic">{{ cur.days[st.day] }}</p>
        <div v-for="a in cur.acts" :key="a" class="tt-act">
          <div><b>{{ a }}</b><p>{{ on(st.day, a).map(s => s.name).join(', ') || (gone ? 'Nikt się nie zapisał.' : 'Nikt jeszcze się nie zapisał.') }}</p></div>
          <div v-if="!gone" class="tt-btns">
            <button class="tt-sign" :class="{ primary: !iAm(st.day, a) && !asks(a), ask: asks(a) }" :aria-label="a + ': ' + (asks(a) ? 'potwierdź' : iAm(st.day, a) ? 'wypisz mnie' : 'zapisz mnie')" :disabled="st.busy" @click="toggle(a)"><svg v-if="iAm(st.day, a) && !asks(a)" class="i"><use href="#check"/></svg>{{ asks(a) ? (iAm(st.day, a) ? 'Na pewno wypisać?' : 'Potwierdź zapis') : iAm(st.day, a) ? 'Zapisano' : 'Zapisz mnie' }}</button>
          </div>
        </div>
        <template v-if="slots.length">
          <h4>Dyżury modlitewne <small>zajęte {{ taken }} z {{ slots.length }} godzin</small></h4>
          <div class="tt-hours">
            <button v-for="s in slots" :key="s" :class="{ me: iAm(st.day, s), has: on(st.day, s).length, ask: asks(s) }" :aria-pressed="iAm(st.day, s)" :disabled="st.busy || gone" @click="toggle(s)"><b>{{ hour(s) }}</b><span>{{ asks(s) ? (iAm(st.day, s) ? 'Na pewno wypisać?' : 'Potwierdź zapis') : on(st.day, s).map(x => x.name).join(', ') || (gone ? '—' : 'wolne') }}</span></button>
          </div>
        </template>
      </section>
      </div>

    </section>

    <div v-if="others.length || (cur && st.can)" class="tt-past">
      <button class="ghost small" :aria-expanded="st.old" @click="st.old = !st.old">Inne terminy{{ others.length ? ' (' + others.length + ')' : '' }}</button>
      <ul v-if="st.old">
        <li v-for="t in others" :key="t.id"><button class="ghost" @click="select(t); st.old = false"><b>{{ t.title }}</b> {{ span(t) }}</button></li>
        <li v-if="st.can"><button @click="edit(null)"><svg class="i"><use href="#plus"/></svg>Zaplanuj kolejny</button></li>
      </ul>
    </div>
  </template>
</template>

<style scoped>
.tt-new { margin-bottom: 18px; }
.tt-cur { margin-bottom: 6px; }
.tt-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.tt-head h2 { margin: 0; font-size: 28px; line-height: 1.1; letter-spacing: -.02em; overflow-wrap: anywhere; }
.tt-head p { margin: 6px 0 0; color: var(--muted); }
.tt-head button { flex: none; }
.tt-about { margin: 14px 0 0; max-width: 65ch; line-height: 1.55; white-space: pre-line; }
.tt-strip { display: flex; gap: 6px; margin: 18px 0 10px; padding: 2px 2px 8px; overflow-x: auto; scrollbar-width: thin; }
.tt-strip button { flex: 1 0 56px; max-width: 110px; display: flex !important; flex-direction: column; align-items: center; justify-content: center; gap: 1px; min-height: 78px !important; padding: 8px 4px !important; border: 0 !important; border-radius: 16px !important; background: var(--panel) !important; color: var(--text) !important; }
.tt-strip small { color: var(--muted); font-size: 12.5px; }
.tt-strip b { font-size: 21px; line-height: 1.1; }
.tt-strip i { min-height: 15px; font-style: normal; font-size: 12px; line-height: 15px; color: var(--muted); }
.tt-strip .me i { color: var(--accent-text); font-weight: 700; }
.tt-strip .me i::after { content: ' ✓'; }
.tt-strip .gone { opacity: .55; }
.tt-strip .on { background: var(--accent) !important; color: #2a1906 !important; opacity: 1; }
.tt-strip .on :is(small, i) { color: inherit; }
/* kalendarz (ponad 7 dni): tydzień w wierszu, na szerokim ekranie obok wybranego dnia */
.tt-main { min-width: 0; }
.tt-cal { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 5px; margin: 18px 0 12px; }
.tt-wd { padding-bottom: 2px; text-align: center; color: var(--muted); font-size: 12.5px; }
.tt-cal button { position: relative; display: flex !important; flex-direction: column; align-items: center; justify-content: center; gap: 0; width: 100%; min-width: 0; min-height: 54px !important; padding: 4px 2px !important; border: 0 !important; border-radius: 13px !important; background: var(--panel) !important; color: var(--text) !important; }
.tt-cal b { font-size: 17px; line-height: 1.15; }
.tt-cal i { min-height: 14px; font-style: normal; font-size: 12px; line-height: 14px; color: var(--muted); }
.tt-cal .tt-mon { font-size: 11px; line-height: 12px; color: var(--muted); }
.tt-cal .me i { color: var(--accent-text); font-weight: 700; }
.tt-cal .me i::after { content: ' ✓'; }
.tt-cal .now b { text-decoration: underline; text-decoration-thickness: 2px; text-underline-offset: 3px; }
.tt-cal .gone { opacity: .5; }
.tt-cal .on { background: var(--accent) !important; color: #2a1906 !important; opacity: 1; }
.tt-cal .on :is(small, i) { color: inherit; }
.tt-len { margin: -8px 0 0; color: var(--muted); font-size: 13px; }
.tt-sign { min-width: 148px; justify-content: center; }
.tt-sign.ask, .tt-hours .ask { background: var(--accent) !important; color: #2a1906 !important; border-color: transparent !important; }
.tt-hours .ask span { color: inherit; font-weight: 650; }
@media (min-width: 1000px) {
  .tt-long { display: grid; grid-template-columns: minmax(340px, 420px) minmax(0, 1fr); gap: 18px; align-items: start; margin-top: 18px; }
  .tt-long .tt-cal { margin: 0; }
}
.tt-day { display: grid; gap: 14px; padding: 18px; border-radius: 22px; background: var(--panel); }
.tt-day h3 { margin: 0; font-size: 17px; }
.tt-day h3::first-letter { text-transform: uppercase; }
.tt-topic { margin: -4px 0 0; font-size: 20px; line-height: 1.35; font-weight: 600; max-width: 50ch; }
.tt-act { display: flex; align-items: center; justify-content: space-between; gap: 14px; }
.tt-act > div:first-child { flex: 1; min-width: 0; }
.tt-act b { font-size: 16px; }
.tt-act p { margin: 2px 0 0; color: var(--muted); font-size: 14px; line-height: 1.45; }
.tt-btns { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; justify-content: flex-end; }
.tt-day h4 { display: flex; gap: 8px; align-items: baseline; margin: 6px 0 -4px; font-size: 14px; }
h4 small { color: var(--muted); font-weight: 400; font-size: 13px; }
.tt-hours { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 6px; }
.tt-hours button { display: flex !important; align-items: baseline; justify-content: flex-start !important; gap: 10px; min-height: 44px !important; padding: 10px 12px !important; border: 0 !important; border-radius: 12px !important; background: var(--panel2) !important; color: var(--text) !important; text-align: left; white-space: normal !important; font-weight: 400 !important; }
.tt-hours b { flex: none; font-variant-numeric: tabular-nums; }
.tt-hours span { min-width: 0; color: var(--muted); font-size: 14px; overflow-wrap: anywhere; }
.tt-hours .has span { color: var(--text); }
.tt-hours .me { background: var(--accent) !important; color: #2a1906 !important; }
.tt-hours .me span { color: inherit; }
.tt-past { margin: 4px 0 18px; }
.tt-past > button { margin-left: -10px; }
.tt-past ul { margin: 4px 0 0; padding: 0; list-style: none; }
.tt-past li button { gap: 8px; }
.tt-form { display: grid !important; gap: 14px; padding: 16px !important; max-width: 680px; }
.tt-form h2 { margin: 0; font-size: 18px; }
.tt-form label { margin: 0; display: grid; gap: 4px; color: var(--muted); font-size: 13px; min-width: 0; }
.tt-form :is(input:not([type=checkbox]), select, textarea) { width: 100%; margin: 0; color: var(--text); }
.tt-form fieldset { display: grid; gap: 8px; margin: 0; padding: 0; border: 0; min-width: 0; }
.tt-form legend { padding: 0; margin-bottom: 6px; color: var(--muted); font-size: 13px; }
.tt-two { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.tt-form .tt-check { display: flex; align-items: center; gap: 10px; margin: 0; color: var(--text); font-size: 15px; min-height: 32px; }
.tt-check input { flex: none; width: 20px; height: 20px; min-height: 0; margin: 0; }
.tt-chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; }
.tt-chips span { display: inline-flex; align-items: center; min-height: 36px; padding: 0 6px 0 14px; border-radius: 999px; background: var(--panel2); font-size: 14px; }
.tt-chips button { width: 30px !important; min-height: 30px !important; padding: 0 !important; border: 0 !important; background: none !important; }
.tt-add { display: flex; gap: 8px; }
.tt-add input { flex: 1; min-width: 0; }
.tt-form summary { cursor: pointer; padding: 6px 0; font-weight: 600; }
.tt-form .tt-dayrow { display: flex; align-items: center; gap: 10px; margin-top: 6px; }
.tt-dayrow span { flex: none; width: 72px; color: var(--text); font-variant-numeric: tabular-nums; }
.tt-del { margin-left: auto; color: var(--bad-text) !important; }
@media (max-width: 520px) { .tt-act { flex-direction: column; align-items: stretch; gap: 8px; } .tt-sign { width: 100%; } .tt-hours { grid-template-columns: 1fr 1fr; } }
</style>
