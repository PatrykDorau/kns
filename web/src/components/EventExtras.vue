<script lang="ts">
// @ts-nocheck — stan i działania wspólne (useApp)
import { computed, defineComponent, reactive, watch } from 'vue'
import { useApp } from '@/composables/useApp'
import { ask } from '@/utils/ask'
import { validity } from '@/utils/validity'
import SurveyForm, { blankSurvey, surveyPayload } from '@/components/SurveyForm.vue'

// „Dodatki do wydarzenia”: pytania od słuchaczy (Q&A) i ankiety przypięte do wydarzenia. W formularzu (mode="form") można
// je dodać od razu przy tworzeniu wydarzenia — przy nowym czekają (pending) i zapisują się razem z wydarzeniem
// (flushEventExtras w saveEvent). Przy zapisanym działają od razu. W podglądzie (mode="view") — ankiety do wypełnienia.
// Otwarte do 30 dni po wydarzeniu, potem archiwum (tylko do odczytu), po roku znikają (baza: pytania.sql, ankiety-wydarzenia.sql).
const pending = reactive({}) // id wydarzenia → { qa: boolean, surveys: [szkic] }
const slot = id => (pending[id] ||= { qa: false, surveys: [] })
const board = reactive({ list: [], loaded: false })
async function loadBoard(api) { try { board.list = (await api.call('surveys'))?.list || [] } catch { /* bez ankiet */ } finally { board.loaded = true } }

// po zapisaniu wydarzenia: włączenie Q&A i zapis ankiet dodanych przed zapisem; zwraca opis błędów (albo '')
export async function flushEventExtras(api, id) {
  const p = pending[id]
  if (!p || (!p.qa && !p.surveys.length)) return ''
  const errs = []
  if (p.qa) { try { await api.call('qaSetup', { id, open: true, mods: null }); p.qa = false } catch (e) { errs.push('pytania: ' + (e.message || e)) } }
  for (const s of [...p.surveys]) {
    try { await api.call('surveySave', { ...surveyPayload(s), event_id: id }); p.surveys.splice(p.surveys.indexOf(s), 1) } catch (e) { errs.push('ankieta „' + s.title + '”: ' + (e.message || e)) }
  }
  if (!p.qa && !p.surveys.length) delete pending[id]
  loadBoard(api)
  return errs.join('; ')
}

export default defineComponent({
  components: { SurveyForm },
  props: { ev: { type: Object, required: true }, mode: { type: String, default: 'form' } },
  setup(props) {
    const app = useApp()
    const st = reactive({ qa: null, qaLoaded: false, busy: false, error: '', edit: null })
    const saved = computed(() => app.events.value.some(e => e.id === props.ev.id) || (app.pendingEvents?.value || []).some(e => e.id === props.ev.id))
    const p = computed(() => slot(props.ev.id))
    async function loadQa() {
      st.qaLoaded = false
      if (saved.value) { try { st.qa = await app.api.call('qaInfo', { id: props.ev.id }) } catch { st.qa = null } }
      else st.qa = null
      st.qaLoaded = true
    }
    watch(() => [props.ev.id, saved.value], () => { if (props.mode === 'form') loadQa(); loadBoard(app.api) }, { immediate: true })
    const surveys = computed(() => board.list.filter(s => s.eventId === props.ev.id && (props.mode === 'form' ? s.canManage : s.forMe || s.canManage)))
    const run = async fn => { st.busy = true; st.error = ''; try { await fn() } catch (e) { st.error = e.message || String(e) } finally { st.busy = false } }
    // Q&A: zapisane — od razu; nowe — po zapisaniu wydarzenia
    const qaOn = () => (saved.value ? run(async () => { await app.api.call('qaSetup', { id: props.ev.id, open: true, mods: null }); await loadQa() }) : (p.value.qa = true))
    const qaOff = async () => {
      if (!saved.value) { p.value.qa = false; return }
      if (!(await ask('Pytania i łapki znikną, a kod QR przestanie działać.', { title: 'Wyłączyć pytania?', ok: 'Wyłącz', danger: true }))) return
      run(async () => { await app.api.call('qaRemove', { id: props.ev.id }); await loadQa() })
    }
    // ankiety
    const staff = computed(() => app.canEdit.value)
    const newSurvey = () => {
      const t = (props.ev.title || '').trim()
      st.error = ''
      st.edit = blankSurvey({ title: t ? 'Ankieta: ' + t : '', questions: [{ id: 'q' + Date.now().toString(36), type: 'scale', label: 'Jak oceniasz ' + (t || 'to wydarzenie') + '?', options: ['', ''], required: true }] })
    }
    const editDraft = s => { st.error = ''; st.edit = s; st.edit._draft = true }
    const saveSurvey = payload => {
      if (st.edit._draft) { st.edit = null; return }
      if (!saved.value) { p.value.surveys.push(st.edit); st.edit = null; return }
      run(async () => { await app.api.call('surveySave', { ...payload, event_id: props.ev.id }); st.edit = null; await loadBoard(app.api); app.showToast('Ankieta dodana do wydarzenia.') })
    }
    const dropDraft = s => p.value.surveys.splice(p.value.surveys.indexOf(s), 1)
    const openSurvey = async s => {
      if (props.mode === 'form' && app.eventDirty.value && !(await ask('Masz niezapisane zmiany w wydarzeniu. Wyjść bez zapisywania?', { ok: 'Wyjdź', danger: true }))) return
      app.currentEvent.value = null; app.openAnns(); app.annTab.value = 'survey'; app.surveyOpen.value = s.id
    }
    const qaValid = computed(() => validity(st.qa?.expires, st.qa?.purge))
    const valid = s => validity(s.expires, s.purge)
    const until30 = computed(() => { if (!props.ev.date) return ''; const d = new Date(props.ev.date + 'T12:00'); d.setDate(d.getDate() + 30); return d.toLocaleDateString('pl', { day: 'numeric', month: 'long' }) })
    const hint = computed(() => (staff.value ? 'Wybrani dostaną powiadomienie po zapisaniu.' : 'Ankieta pojawi się w wydarzeniu i w zakładce „Ankiety” — adresaci nie dostaną osobnego powiadomienia.'))
    return { st, p, saved, surveys, qaOn, qaOff, newSurvey, editDraft, saveSurvey, dropDraft, openSurvey, qaValid, valid, until30, hint }
  },
})
</script>

<template>
  <!-- formularz wydarzenia -->
  <section v-fold v-if="mode === 'form'" class="form-sec ex-sec">
    <h3><svg class="i fs-ic"><use href="#plus"/></svg>Dodatki do wydarzenia <small>opcjonalnie</small></h3>
    <p class="note ex-lead">Pytania od słuchaczy i ankiety są otwarte do 30 dni po wydarzeniu<template v-if="until30"> (do {{ until30 }})</template>, potem trafiają do archiwum — wyniki dalej widać.</p>

    <!-- Q&A -->
    <div class="ex-row">
      <span class="ex-ic qa"><svg class="i"><use href="#chat"/></svg></span>
      <div class="ex-t">
        <b>Pytania od słuchaczy (Q&amp;A)</b>
        <small v-if="st.qa">{{ st.qa.archived ? 'w archiwum' : 'włączone' }} · {{ st.qa.count }} {{ st.qa.count === 1 ? 'pytanie' : 'pytań' }}<template v-if="!st.qa.archived"> · link, kod QR i ekran na rzutnik — w podglądzie wydarzenia</template></small>
        <small v-else-if="p.qa">Włączą się po zapisaniu wydarzenia — link, kod QR i ekran na rzutnik.</small>
        <small v-else>Każdy z linkiem albo kodem QR zadaje pytanie (bez konta) i daje łapki w górę; Ty moderujesz i pokazujesz na rzutniku.</small>
        <small v-if="st.qa && qaValid.text" class="ex-valid" :class="{ arch: qaValid.archived }"><svg class="i"><use href="#clock"/></svg>{{ qaValid.text }}</small>
      </div>
      <button v-if="st.qa || p.qa" type="button" class="small" :disabled="st.busy" @click="qaOff">{{ st.qa ? 'Wyłącz' : 'Nie dodawaj' }}</button>
      <button v-else type="button" class="small primary" :disabled="st.busy || (saved && !st.qaLoaded)" @click="qaOn"><svg class="i"><use href="#plus"/></svg>Dodaj</button>
    </div>

    <!-- ankiety -->
    <div class="ex-row ex-col">
      <div class="ex-row-in">
        <span class="ex-ic sv"><svg class="i"><use href="#list"/></svg></span>
        <div class="ex-t">
          <b>Ankieta</b>
          <small>Np. ocena spotkania, wybór terminu kolejnego albo zapytanie o potrzeby — wybierasz, kto ją wypełnia.</small>
        </div>
        <button type="button" class="small primary" :disabled="st.busy" @click="newSurvey"><svg class="i"><use href="#plus"/></svg>Dodaj</button>
      </div>
      <ul v-if="surveys.length || p.surveys.length" class="ex-list">
        <li v-for="s in surveys" :key="s.id">
          <button type="button" class="ex-item" @click="openSurvey(s)">
            <b>{{ s.title }}</b>
            <small>{{ s.archived ? 'archiwum' : s.status === 'open' ? 'otwarta' : 'zamknięta' }} · odpowiedzi {{ s.count }}/{{ s.targets }}<template v-if="valid(s).text"> · {{ valid(s).text }}</template></small>
          </button>
        </li>
        <li v-for="(s, i) in p.surveys" :key="'d' + i">
          <button type="button" class="ex-item" @click="editDraft(s)"><b>{{ s.title || 'Ankieta bez tytułu' }}</b><small>zapisze się razem z wydarzeniem · {{ s.questions.length }} {{ s.questions.length === 1 ? 'pytanie' : 'pytań' }}</small></button>
          <button type="button" class="iconbtn" :aria-label="'Usuń ankietę ' + s.title" @click="dropDraft(s)"><svg class="i"><use href="#x"/></svg></button>
        </li>
      </ul>
    </div>
    <p v-if="st.error && !st.edit" class="error">{{ st.error }}</p>

    <div v-if="st.edit" class="np-overlay" @click.self="st.edit = null" @keydown.esc="st.edit = null">
      <div class="np-panel ex-panel" role="dialog" aria-label="Ankieta do wydarzenia">
        <div class="np-head"><b>{{ st.edit._draft ? 'Ankieta do wydarzenia' : 'Nowa ankieta do wydarzenia' }}</b><button type="button" class="icon" aria-label="Zamknij" @click="st.edit = null"><svg class="i"><use href="#x"/></svg></button></div>
        <SurveyForm v-model="st.edit" :busy="st.busy" :error="st.error" :hint="hint" :save-label="st.edit._draft ? 'Gotowe' : saved ? 'Dodaj ankietę' : 'Dodaj — zapisze się z wydarzeniem'" @save="saveSurvey" @cancel="st.edit = null" />
      </div>
    </div>
  </section>

  <!-- podgląd wydarzenia: ankiety do wypełnienia -->
  <section v-else-if="surveys.length" class="ex-view">
    <h3 class="view-h">Ankiety</h3>
    <button v-for="s in surveys" :key="s.id" type="button" class="songsbtn ex-sv" @click="openSurvey(s)">
      <svg class="i"><use href="#list"/></svg>
      <span><b>{{ s.title }}</b><small>{{ s.archived ? 'archiwum — wyniki' : s.forMe && !s.answered && s.status === 'open' ? 'do wypełnienia' : s.answered ? 'wypełniona' : s.status === 'open' ? 'otwarta' : 'zamknięta' }}<template v-if="!s.archived && valid(s).text"> · {{ valid(s).text }}</template></small></span>
      <svg class="i chev"><use href="#chev"/></svg>
    </button>
  </section>
</template>

<style scoped>
.ex-lead { margin: 0 0 10px; }
.ex-row { display: flex; align-items: center; gap: 12px; padding: 12px; margin-bottom: 10px; border-radius: 16px; background: var(--panel2); }
.ex-col { flex-direction: column; align-items: stretch; }
.ex-row-in { display: flex; align-items: center; gap: 12px; }
.ex-ic { flex: none; display: grid; place-items: center; width: 40px; height: 40px; border-radius: 12px; }
.ex-ic.qa { background: color-mix(in srgb, #f2c94c 24%, transparent); }
.ex-ic.sv { background: color-mix(in srgb, #6fa8dc 24%, transparent); }
.ex-ic .i { width: 20px; height: 20px; }
.ex-t { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.ex-t b { font-size: 15px; }
.ex-t small { color: var(--muted); font-size: 13px; line-height: 1.35; }
.ex-valid { display: flex; align-items: center; gap: 6px; margin-top: 4px; color: var(--text) !important; }
.ex-valid.arch { color: var(--muted) !important; }
.ex-valid .i { flex: none; width: 14px; height: 14px; }
.ex-row > .small, .ex-row-in > .small { flex: none; display: inline-flex; align-items: center; gap: 6px; }
.ex-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.ex-list li { display: flex; align-items: center; gap: 6px; }
.ex-item { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 10px 12px; border-radius: 12px; background: var(--bg); text-align: left; }
.ex-item small { color: var(--muted); font-size: 12.5px; font-weight: 400; }
.ex-panel { width: min(760px, 100%) !important; max-height: 90vh !important; overflow-y: auto; }
.ex-view { margin: 12px 0; }
.ex-sv span { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; text-align: left; }
.ex-sv small { color: var(--muted); font-size: 12.5px; font-weight: 400; }
</style>
