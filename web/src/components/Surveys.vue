<script lang="ts">
// @ts-nocheck — stan i działania wspólne (useApp)
import RichText from '@/components/RichText.vue'
import { computed, defineComponent, onMounted, reactive, watch } from 'vue'
import { useApp } from '@/composables/useApp'
import { ask } from '@/utils/ask'
import SurveyForm, { blankSurvey, surveyPayload } from '@/components/SurveyForm.vue'
import { validity } from '@/utils/validity'
import { plainRich } from '@/utils/richText'

// Ankiety (zakładka w „Ogłoszeniach”): pastor, rada albo administrator tworzy ankietę dla grupy (wszyscy, rangi, służby);
// adresaci dostają powiadomienie i wypełniają (do zamknięcia można poprawić). Prowadzący widzi zestawienie odpowiedzi
// i kto jeszcze nie odpowiedział; ankieta anonimowa — bez imion przy odpowiedziach.
const sv = reactive({ list: [], canCreate: false, loaded: false, busy: false, error: '', edit: null, draft: {}, results: null, groups: null })

export default defineComponent({
  components: { RichText, SurveyForm },
  setup() {
    const app = useApp()
    const cur = computed(() => sv.list.find(s => s.id === app.surveyOpen.value))
    async function load() {
      try { const r = await app.api.call('surveys'); sv.list = r?.list || []; sv.canCreate = !!r?.canCreate; sv.error = '' }
      catch (e) { sv.error = e.message || String(e) } finally { sv.loaded = true }
    }
    onMounted(load)
    const run = async (fn, msg = '') => {
      sv.busy = true
      try { await fn(); await load(); if (msg) app.showToast(msg) } catch (e) { sv.error = e.message || String(e) } finally { sv.busy = false }
    }
    // otwarta ankieta: szkic odpowiedzi (moje dotychczasowe) i — dla prowadzących — wyniki
    watch(cur, s => {
      sv.results = null
      if (!s) return
      sv.draft = JSON.parse(JSON.stringify(s.myAnswers || {}))
      for (const q of s.questions) if (q.type === 'many' && !Array.isArray(sv.draft[q.id])) sv.draft[q.id] = []
      if (s.canManage) loadGroups()
      if (s.canManage) app.api.call('surveyResults', { id: s.id }).then(r => { if (cur.value?.id === s.id) sv.results = r }, () => {})
    }, { immediate: true })
    const open = s => { app.surveyOpen.value = s.id; sv.edit = null; scrollTo(0, 0) }
    const back = () => { app.surveyOpen.value = ''; sv.edit = null; scrollTo(0, 0) }

    // tworzenie / zmiana
    async function loadGroups() { if (!sv.groups) try { sv.groups = await app.api.call('broadcastOptions') } catch { sv.groups = { ranks: [], ministries: [] } } }
    const newSurvey = () => { sv.edit = blankSurvey(); sv.error = ''; scrollTo(0, 0) }
    const editSurvey = s => {
      sv.error = ''
      sv.edit = { id: s.id, title: s.title, description: s.description, everyone: s.everyone, ranks: [...s.ranks], ministries: [...s.ministries], people: [...(s.people || [])], anonymous: s.anonymous, closes: s.closes || '',
        questions: JSON.parse(JSON.stringify(s.questions)).map(q => ({ ...q, options: q.options || ['', ''] })), _locked: s.count > 0 }
      scrollTo(0, 0)
    }
    const save = payload => run(async () => {
      const e = sv.edit
      await app.api.call('surveySave', payload || surveyPayload(e))
      const fresh = e._new
      sv.edit = null
      if (fresh) app.surveyOpen.value = e.id
    }, sv.edit?._new ? 'Ankieta wysłana — adresaci dostali powiadomienie.' : 'Zapisano.')

    // wypełnianie
    const answered = q => { const v = sv.draft[q.id]; return Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && v !== '' }
    const canSend = computed(() => cur.value && cur.value.questions.every(q => !q.required || answered(q)))
    const pickMany = (q, i) => { const l = sv.draft[q.id]; const k = l.indexOf(i); k < 0 ? l.push(i) : l.splice(k, 1) }
    const send = () => run(async () => {
      const answers = {}
      for (const q of cur.value.questions) if (answered(q)) answers[q.id] = typeof sv.draft[q.id] === 'string' ? sv.draft[q.id].trim() : sv.draft[q.id]
      await app.api.call('surveyAnswer', { id: cur.value.id, answers })
    }, 'Dziękujemy! Odpowiedź zapisana.')

    // prowadzenie
    const setStatus = s => run(() => app.api.call('surveyStatus', { id: s.id, status: s.status === 'open' ? 'closed' : 'open' }), s.status === 'open' ? 'Ankieta zamknięta.' : 'Ankieta znów otwarta.')
    const remove = async s => { if (await ask('Usunąć ankietę „' + s.title + '” razem z odpowiedziami? Tego nie da się cofnąć.', { ok: 'Usuń', danger: true })) run(async () => { await app.api.call('surveyRemove', { id: s.id }); back() }, 'Ankieta usunięta.') }

    // zestawienie jednego pytania
    function summary(q) {
      const rs = (sv.results?.responses || []).map(r => ({ v: r.answers?.[q.id], name: r.name })).filter(r => r.v !== undefined && r.v !== null && r.v !== '' && !(Array.isArray(r.v) && !r.v.length))
      if (q.type === 'text') return { n: rs.length, texts: rs.map(r => ({ text: r.v, name: r.name })) }
      if (q.type === 'scale') {
        const bars = [1, 2, 3, 4, 5].map(k => ({ label: String(k), n: rs.filter(r => r.v === k).length }))
        return { n: rs.length, avg: rs.length ? (rs.reduce((a, r) => a + r.v, 0) / rs.length).toFixed(1).replace('.', ',') : '', bars, max: Math.max(1, ...bars.map(b => b.n)) }
      }
      const bars = (q.options || []).map((o, i) => ({ label: o, n: rs.filter(r => (Array.isArray(r.v) ? r.v.includes(i) : r.v === i)).length, who: rs.filter(r => (Array.isArray(r.v) ? r.v.includes(i) : r.v === i)).map(r => r.name).filter(Boolean) }))
      return { n: rs.length, bars, max: Math.max(1, ...bars.map(b => b.n)) }
    }
    const audience = s => (s.everyone ? 'wszyscy członkowie' : [...(s.ranks || []).map(r => sv.groups?.ranks?.find(x => x.id === r)?.name || r), ...(s.ministries || []).map(m => 'służba ' + (sv.groups?.ministries?.find(x => x.id === m)?.name || m)), ...(s.people || []).map(x => x.name)].join(', '))
    const when = d => (d ? new Date(d + 'T12:00').toLocaleDateString('pl', { day: 'numeric', month: 'long' }) : '')
    const valid = s => validity(s?.expires, s?.purge)
    const openEvent = s => { const ev = app.events.value.find(e => e.id === s.eventId); if (ev) app.openEvent(ev) }
    return { ...app, plainRich, sv, cur, open, back, newSurvey, editSurvey, save, answered, canSend, pickMany, send, setStatus, remove, summary, audience, when, valid, openEvent }
  },
})
</script>

<template>
  <!-- formularz: nowa / zmiana ankiety -->
  <section v-if="sv.edit">
    <h2>{{ sv.edit._new ? 'Nowa ankieta' : 'Zmiana ankiety' }}</h2>
    <SurveyForm v-model="sv.edit" :busy="sv.busy" :error="sv.error" @save="save" @cancel="sv.edit = null" />
  </section>

  <!-- jedna ankieta: wypełnianie i (dla prowadzących) wyniki -->
  <template v-else-if="surveyOpen">
    <button class="ghost small goal-back" @click="back"><svg class="i"><use href="#back"/></svg>Wszystkie ankiety</button>
    <div v-if="!cur && !sv.loaded" class="skel-list" aria-busy="true" aria-label="Wczytywanie"><div class="skel skel-row"></div></div>
    <p v-else-if="!cur" class="note">Tej ankiety już nie ma albo jest dla innej grupy.</p>
    <article v-else class="sv-detail">
      <span class="ann-tags"><span class="ann-tag" :class="{ pin: cur.status === 'open' }">{{ cur.status === 'open' ? (cur.closes ? 'do ' + when(cur.closes) : 'otwarta') : 'zamknięta' }}</span><span v-if="cur.archived" class="ann-tag">archiwum</span><span v-if="cur.anonymous" class="ann-tag">anonimowa</span><span v-if="cur.answered" class="ann-tag pin">wypełniona</span></span>
      <h2 class="sv-title">{{ cur.title }}</h2>
      <p class="muted sv-by">{{ cur.author }}<template v-if="cur.canManage"> · dla: {{ audience(cur) }}</template></p>
      <button v-if="cur.eventId" type="button" class="songsbtn sv-ev" @click="openEvent(cur)"><svg class="i"><use href="#calendar"/></svg>Do wydarzenia: {{ cur.eventTitle || 'wydarzenie' }}<svg class="i chev"><use href="#chev"/></svg></button>
      <p v-if="valid(cur).text" class="sv-valid" :class="{ arch: valid(cur).archived }"><svg class="i"><use href="#clock"/></svg>{{ valid(cur).text }}</p>
      <RichText v-if="cur.description" class="sv-desc" :text="cur.description" />

      <form v-if="cur.forMe && cur.status === 'open'" class="sv-fill" @submit.prevent="send">
        <fieldset v-for="(q, k) in cur.questions" :key="q.id" class="sv-q">
          <legend>{{ k + 1 }}. {{ q.label }}<span v-if="q.required" class="req"> *</span></legend>
          <textarea v-if="q.type === 'text'" v-model="sv.draft[q.id]" class="short" maxlength="2000" :aria-label="q.label"></textarea>
          <div v-else-if="q.type === 'scale'" class="sv-scale" role="radiogroup" :aria-label="q.label">
            <button v-for="n in 5" :key="n" type="button" role="radio" :aria-checked="sv.draft[q.id] === n" :class="{ on: sv.draft[q.id] === n }" @click="sv.draft[q.id] = n">{{ n }}</button>
            <small class="muted">1 — wcale, 5 — bardzo</small>
          </div>
          <template v-else>
            <label v-for="(o, i) in q.options" :key="i" class="check sv-choice">
              <input v-if="q.type === 'one'" type="radio" :name="q.id" :checked="sv.draft[q.id] === i" @change="sv.draft[q.id] = i">
              <input v-else type="checkbox" :checked="(sv.draft[q.id] || []).includes(i)" @change="pickMany(q, i)">{{ o }}
            </label>
          </template>
        </fieldset>
        <p v-if="sv.error" class="error">{{ sv.error }}</p>
        <div class="bar"><button class="primary" type="submit" :disabled="sv.busy || !canSend">{{ cur.answered ? 'Popraw odpowiedź' : 'Wyślij odpowiedź' }}</button></div>
      </form>
      <p v-else-if="cur.forMe" class="note">Ankieta jest zamknięta{{ cur.answered ? ' — Twoja odpowiedź została zapisana.' : '.' }}</p>

      <!-- wyniki -->
      <section v-if="cur.canManage" class="sv-results">
        <h3 class="sv-res-h">Wyniki · odpowiedzi {{ cur.count }} z {{ cur.targets }}</h3>
        <div v-if="!sv.results" class="skel-list" aria-busy="true"><div class="skel skel-row"></div></div>
        <template v-else>
          <div v-for="(q, k) in cur.questions" :key="q.id" class="sv-res-q">
            <b>{{ k + 1 }}. {{ q.label }}</b>
            <template v-if="q.type === 'text'">
              <p v-if="!summary(q).n" class="muted">Brak odpowiedzi.</p>
              <blockquote v-for="(t, i) in summary(q).texts" :key="i" class="sv-quote">{{ t.text }}<small v-if="t.name"> — {{ t.name }}</small></blockquote>
            </template>
            <template v-else>
              <p v-if="q.type === 'scale' && summary(q).n" class="muted">Średnio {{ summary(q).avg }} z 5</p>
              <div v-for="b in summary(q).bars" :key="b.label" class="sv-bar" :title="b.who?.length ? b.who.join(', ') : ''">
                <span class="sv-bar-l">{{ b.label }}</span>
                <span class="sv-bar-t"><i :style="{ width: (b.n / summary(q).max) * 100 + '%' }"></i></span>
                <span class="sv-bar-n">{{ b.n }}</span>
              </div>
            </template>
          </div>
          <p v-if="sv.results.missing.length" class="muted sv-missing">Jeszcze nie odpowiedzieli ({{ sv.results.missing.length }}): {{ sv.results.missing.join(', ') }}</p>
        </template>
        <div class="gift-admin">
          <button class="small" @click="editSurvey(cur)"><svg class="i"><use href="#pencil"/></svg>Zmień</button>
          <button v-if="!cur.archived" class="small" :disabled="sv.busy" @click="setStatus(cur)">{{ cur.status === 'open' ? 'Zamknij ankietę' : 'Otwórz ponownie' }}</button>
          <button class="small danger" :disabled="sv.busy" @click="remove(cur)"><svg class="i"><use href="#trash"/></svg>Usuń</button>
        </div>
      </section>
    </article>
  </template>

  <!-- lista -->
  <template v-else>
    <div v-if="sv.canCreate" class="ann-new-row"><button class="primary" @click="newSurvey"><svg class="i"><use href="#plus"/></svg>Nowa ankieta</button></div>
    <p v-if="sv.error" class="error">{{ sv.error }}</p>
    <div v-if="!sv.loaded" class="skel-list" aria-busy="true" aria-label="Wczytywanie"><div v-for="n in 3" :key="n" class="skel skel-row"></div></div>
    <p v-else-if="!sv.list.length" class="note">{{ sv.canCreate ? 'Nie ma jeszcze ankiet — utwórz pierwszą i wybierz, kto ma ją wypełnić.' : 'Nie ma ankiet do wypełnienia.' }}</p>
    <div class="wide-list ann-list">
      <button v-for="s in sv.list" :key="s.id" class="ann" :class="{ fresh: s.forMe && !s.answered && s.status === 'open', old: s.status !== 'open' }" @click="open(s)">
        <span class="ann-tags">
          <span v-if="s.forMe && !s.answered && s.status === 'open'" class="ann-tag kh-new">Do wypełnienia</span>
          <span v-else-if="s.answered" class="ann-tag pin">Wypełniona</span>
          <span class="ann-tag">{{ s.archived ? 'archiwum' : s.status === 'open' ? (s.closes ? 'do ' + when(s.closes) : 'otwarta') : 'zamknięta' }}</span>
          <span v-if="s.eventId" class="ann-tag"><svg class="i"><use href="#calendar"/></svg>{{ s.eventTitle || 'wydarzenie' }}</span>
          <span v-if="s.canManage" class="ann-tag">odpowiedzi {{ s.count }}/{{ s.targets }}</span>
        </span>
        <b>{{ s.title }}</b>
        <span v-if="s.description" class="ann-body">{{ plainRich(s.description) }}</span>
      </button>
    </div>
  </template>
</template>

<style scoped>
.sv-detail { display: flex; flex-direction: column; gap: 8px; }
.sv-title { margin: 4px 0 0; font: 650 26px/1.15 var(--display); letter-spacing: -.02em; }
.sv-by { margin: 0; font-size: 13.5px; }
.sv-desc { margin: 4px 0 0; white-space: pre-wrap; }
.sv-fill { display: flex; flex-direction: column; gap: 14px; margin-top: 10px; }
.sv-q { margin: 0; padding: 14px 16px; border: 0; border-radius: 16px; background: var(--panel); display: flex; flex-direction: column; gap: 8px; }
.sv-q legend { float: left; width: 100%; padding: 0; margin-bottom: 4px; font-weight: 650; font-size: 15.5px; }
.sv-choice { font-size: 15px; }
.sv-scale { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.sv-scale button { width: 44px; height: 44px; padding: 0; justify-content: center; border-radius: 12px; font-weight: 650; }
.sv-scale button.on { background: var(--text); color: var(--bg); }
.sv-scale small { width: 100%; }
.sv-results { margin-top: 18px; display: flex; flex-direction: column; gap: 14px; }
.sv-res-h { margin: 0; font-size: 15px; }
.sv-res-q { display: flex; flex-direction: column; gap: 6px; padding: 14px 16px; border-radius: 16px; background: var(--panel); }
.sv-res-q p { margin: 0; font-size: 13.5px; }
.sv-bar { display: grid; grid-template-columns: minmax(0, 1fr) minmax(80px, 2fr) 28px; align-items: center; gap: 10px; font-size: 14px; }
.sv-bar-l { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sv-bar-t { height: 10px; border-radius: 5px; background: var(--panel2); overflow: hidden; }
.sv-bar-t i { display: block; height: 100%; border-radius: 5px; background: var(--accent); }
.sv-bar-n { text-align: right; font-variant-numeric: tabular-nums; color: var(--muted); }
.sv-quote { margin: 0; padding: 8px 12px; border-radius: 10px; background: var(--panel2); white-space: pre-wrap; font-size: 14px; }
.sv-quote small { color: var(--muted); }
.sv-missing { margin: 0; font-size: 13.5px; }
.sv-ev { margin: 4px 0 0; }
.sv-valid { display: flex; align-items: center; gap: 8px; margin: 2px 0 0; padding: 8px 12px; border-radius: 12px; background: var(--panel2); font-size: 13.5px; }
.sv-valid .i { flex: none; width: 16px; height: 16px; }
.sv-valid.arch { color: var(--muted); }
</style>
