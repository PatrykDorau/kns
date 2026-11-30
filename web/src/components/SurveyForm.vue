<script lang="ts">
// @ts-nocheck — stan i działania wspólne (useApp)
import RichEditor from '@/components/RichEditor.vue'
import { computed, defineComponent, reactive } from 'vue'
import { useApp } from '@/composables/useApp'
import UiSelect from '@/components/UiSelect.vue'
import PersonSearch from '@/components/PersonSearch.vue'

// Formularz ankiety (zakładka „Ankiety” i „Dodatki” w wydarzeniu): tytuł, wstęp, termin, anonimowość, pytania
// i „Kto ją zobaczy i wypełni” w jednej liście z wyszukiwaniem (jak „Kto widzi”): wszyscy członkowie albo grupy i służby
// (kilka naraz), do tego konkretne osoby. v-model — obiekt szkicu (zmieniany w miejscu); @save — gotowe dane do zapisu.
export const TYPES = [{ value: 'one', label: 'Jeden wybór' }, { value: 'many', label: 'Kilka wyborów' }, { value: 'scale', label: 'Skala 1–5' }, { value: 'text', label: 'Odpowiedź opisowa' }]
const newId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
export const blankQ = () => ({ id: newId('q'), type: 'one', label: '', options: ['', ''], required: true })
export const blankSurvey = (extra = {}) => ({ id: newId('a'), title: '', description: '', everyone: true, ranks: [], ministries: [], people: [], anonymous: false, closes: '', questions: [blankQ()], _new: true, ...extra })
const shared = reactive({ groups: null, people: [] })
const choice = q => q.type === 'one' || q.type === 'many'
// dane do zapisu (survey_save)
export const surveyPayload = e => ({ id: e.id, title: e.title.trim(), description: e.description.trim(), everyone: e.everyone, ranks: e.everyone ? [] : e.ranks, ministries: e.everyone ? [] : e.ministries, people: e.everyone ? [] : e.people.map(x => x.id),
  anonymous: e.anonymous, closes: e.closes || '', ...(e.event_id ? { event_id: e.event_id } : {}),
  questions: e.questions.map(q => ({ id: q.id, type: q.type, label: q.label.trim(), required: !!q.required, ...(choice(q) ? { options: q.options.map(o => o.trim()).filter(Boolean) } : {}) })) })

export default defineComponent({
  components: { RichEditor, UiSelect, PersonSearch },
  props: { modelValue: { type: Object, required: true }, busy: { type: Boolean, default: false }, error: { type: String, default: '' }, saveLabel: { type: String, default: '' }, hint: { type: String, default: '' } },
  emits: ['save', 'cancel'],
  setup(props, { emit }) {
    const app = useApp()
    const e = computed(() => props.modelValue)
    if (!shared.groups) app.api.call('broadcastOptions').then(r => { shared.groups = r || { ranks: [], ministries: [] } }, () => { shared.groups = { ranks: [], ministries: [] } })
    async function loadPeople() { if (!shared.people.length) try { shared.people = (await app.api.call('electionPeople')) || [] } catch { /* bez listy */ } }
    const moveQ = (k, d) => { const l = e.value.questions; const [q] = l.splice(k, 1); l.splice(k + d, 0, q) }
    const valid = computed(() => {
      const x = e.value
      return !!x.title.trim() && (x.everyone || x.ranks.length + x.ministries.length + x.people.length > 0) && x.questions.length > 0
        && x.questions.every(q => q.label.trim() && (!choice(q) || q.options.filter(o => o.trim()).length >= 2))
    })
    // „Kto ją zobaczy i wypełni” — jedna lista
    const rankName = id => shared.groups?.ranks?.find(r => r.id === id)?.name || id
    const minName = id => shared.groups?.ministries?.find(m => m.id === id)?.name || id
    const audOptions = computed(() => [
      { value: 'all', label: 'Wszyscy zatwierdzeni członkowie' },
      ...(shared.groups?.ranks || []).map(r => ({ value: 'r:' + r.id, label: r.name + ' · ' + r.count, group: 'Grupy (można kilka)', keep: true })),
      ...(shared.groups?.ministries || []).map(m => ({ value: 'm:' + m.id, label: m.name + ' · ' + m.count, group: 'Służby (można kilka)', keep: true })),
    ])
    const audSelected = computed(() => (e.value.everyone ? ['all'] : [...e.value.ranks.map(r => 'r:' + r), ...e.value.ministries.map(m => 'm:' + m)]))
    const audDisplay = computed(() => {
      const x = e.value
      if (x.everyone) return 'Wszyscy zatwierdzeni członkowie'
      const l = [...x.ranks.map(rankName), ...x.ministries.map(m => 'służba ' + minName(m))]
      return l.length ? l.join(', ') : x.people.length ? 'Tylko wybrane osoby' : 'Wybierz grupy albo osoby…'
    })
    function audPick(v) {
      const x = e.value
      if (v === 'all') { x.everyone = true; x.ranks = []; x.ministries = []; return }
      x.everyone = false
      const key = v.startsWith('r:') ? 'ranks' : 'ministries', id = v.slice(2), i = x[key].indexOf(id)
      i < 0 ? x[key].push(id) : x[key].splice(i, 1)
    }
    const peopleOnly = () => { e.value.everyone = false }
    const save = () => { if (valid.value) emit('save', surveyPayload(e.value)) }
    return { e, shared, loadPeople, moveQ, valid, choice, TYPES, blankQ, audOptions, audSelected, audDisplay, audPick, peopleOnly, save }
  },
})
</script>

<template>
  <div class="sv-form">
    <div class="form-sec">
      <label for="svTitle">Tytuł <span class="req">*</span></label>
      <input id="svTitle" v-model="e.title" maxlength="160" placeholder="np. Jak oceniasz spotkanie?" autocomplete="off" :class="{ invalid: !e.title.trim() }">
      <label for="svDesc">Wstęp (opcjonalnie)</label>
      <RichEditor id="svDesc" v-model="e.description" :maxlength="4000" short placeholder="po co ta ankieta i ile zajmie" />
      <label for="svCloses">Do kiedy (opcjonalnie)</label>
      <input id="svCloses" v-model="e.closes" type="date">
      <label class="check"><input v-model="e.anonymous" type="checkbox" :disabled="e._locked">Anonimowa — wyniki bez imion</label>
    </div>
    <div class="form-sec">
      <h3>Pytania · {{ e.questions.length }}</h3>
      <p v-if="e._locked" class="form-hint"><svg class="i"><use href="#info"/></svg><span>Ktoś już odpowiedział — pytań nie można zmienić (tytuł, wstęp i termin — tak).</span></p>
      <div v-for="(q, k) in e.questions" :key="q.id" class="sv-q-edit">
        <div class="sv-q-top">
          <b>{{ k + 1 }}.</b>
          <input v-model="q.label" maxlength="300" placeholder="Treść pytania" :aria-label="'Pytanie ' + (k + 1)" :disabled="e._locked" autocomplete="off">
        </div>
        <div class="sv-q-row">
          <UiSelect v-model="q.type" :options="TYPES" compact :disabled="e._locked" :label="'Rodzaj pytania ' + (k + 1)" />
          <label class="check sv-req"><input v-model="q.required" type="checkbox" :disabled="e._locked">wymagane</label>
          <span class="sv-spacer"></span>
          <button type="button" class="iconbtn" :disabled="e._locked || k === 0" :aria-label="'Wyżej: pytanie ' + (k + 1)" @click="moveQ(k, -1)">↑</button>
          <button type="button" class="iconbtn" :disabled="e._locked || k === e.questions.length - 1" :aria-label="'Niżej: pytanie ' + (k + 1)" @click="moveQ(k, 1)">↓</button>
          <button type="button" class="small" :disabled="e._locked || e.questions.length < 2" :aria-label="'Usuń pytanie ' + (k + 1)" @click="e.questions.splice(k, 1)"><svg class="i"><use href="#trash"/></svg></button>
        </div>
        <div v-if="choice(q)" class="sv-opts">
          <div v-for="(o, i) in q.options" :key="i" class="sv-opt">
            <input v-model="q.options[i]" maxlength="200" :placeholder="'Odpowiedź ' + (i + 1)" :disabled="e._locked" autocomplete="off">
            <button type="button" class="iconbtn" :disabled="e._locked || q.options.length < 3" aria-label="Usuń odpowiedź" @click="q.options.splice(i, 1)">×</button>
          </div>
          <button type="button" class="ghost small" :disabled="e._locked || q.options.length >= 20" @click="q.options.push('')"><svg class="i"><use href="#plus"/></svg>Odpowiedź</button>
        </div>
      </div>
      <button type="button" class="ghost" :disabled="e._locked || e.questions.length >= 40" @click="e.questions.push(blankQ())"><svg class="i"><use href="#plus"/></svg>Dodaj pytanie</button>
    </div>
    <div class="form-sec">
      <h3><svg class="i fs-ic"><use href="#eye"/></svg>Kto ją zobaczy i wypełni</h3>
      <UiSelect id="svAud" label="Kto ją zobaczy i wypełni" :options="audOptions" :selected="audSelected" :display="audDisplay" search @pick="audPick" />
      <label class="sv-plab">Także konkretne osoby <small class="muted">opcjonalnie</small></label>
      <div v-if="e.people.length" class="chips">
        <button v-for="pp in e.people" :key="pp.id" type="button" class="chipbtn on" :aria-label="'Usuń: ' + pp.name" @click="e.people = e.people.filter(x => x.id !== pp.id)">{{ pp.name }} ×</button>
      </div>
      <PersonSearch :people="shared.people" :exclude="e.people.map(x => x.id)" placeholder="Dodaj osobę — wpisz imię…" label="Dodaj osobę do ankiety" @focus="loadPeople" @pick="pp => { e.people.push(pp); if (e.everyone) peopleOnly() }" />
      <p class="form-hint"><svg class="i"><use href="#info"/></svg><span>{{ hint || 'Ankietę zobaczą i wypełnią tylko wybrane grupy i osoby (dostaną powiadomienie).' }}</span></p>
    </div>
    <p v-if="error" class="error">{{ error }}</p>
    <div class="bar">
      <button class="primary" type="button" :disabled="busy || !valid" @click="save">{{ saveLabel || (e._new ? 'Wyślij ankietę' : 'Zapisz') }}</button>
      <button type="button" :disabled="busy" @click="$emit('cancel')">Anuluj</button>
    </div>
  </div>
</template>

<style scoped>
.sv-q-edit { display: flex; flex-direction: column; gap: 8px; padding: 12px; margin-bottom: 10px; border-radius: 14px; background: var(--panel2); }
.sv-q-top { display: flex; align-items: center; gap: 8px; }
.sv-q-top input { flex: 1; min-width: 0; }
.sv-q-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sv-q-row :deep(.ui-select) { min-width: 180px; }
.sv-req { font-size: 14px; }
.sv-opts { display: flex; flex-direction: column; gap: 6px; padding-left: 22px; }
.sv-opt { display: flex; gap: 6px; }
.sv-opt input { flex: 1; min-width: 0; }
.sv-spacer { flex: 1; }
.sv-plab { margin-top: 12px; }
</style>
