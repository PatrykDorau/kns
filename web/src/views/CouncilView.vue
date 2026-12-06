<script lang="ts">
// @ts-nocheck — stan i działania wspólne (useApp)
import { computed, defineComponent, onMounted, reactive, ref } from 'vue'
import { useApp } from '@/composables/useApp'
import { ask } from '@/utils/ask'
import { cached, remember } from '@/utils/viewCache'

// Sprawozdania rady zboru: co rada omawiała w danym tygodniu (tematy z krótkim opisem i uwaga na koniec).
// Piszą członkowie rady i administratorzy (szkic → publikacja z powiadomieniem); czytają osoby, którym administrator
// dał dostęp do modułu (Administracja → Moduły). Bez ograniczeń — wszyscy członkowie.
const day = d => new Date(d + 'T12:00')
const iso = d => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10) }
function monday(d = new Date()) { const x = new Date(d); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return iso(x) }
function weekLabel(w) {
  const a = day(w), b = day(w); b.setDate(b.getDate() + 6)
  const dm = { day: 'numeric', month: 'long' }
  return a.getMonth() === b.getMonth()
    ? a.getDate() + '–' + b.toLocaleDateString('pl-PL', { ...dm, year: 'numeric' })
    : a.toLocaleDateString('pl-PL', dm) + ' – ' + b.toLocaleDateString('pl-PL', { ...dm, year: 'numeric' })
}
export default defineComponent({
  setup() {
    const app = useApp()
    const st = reactive({ list: [], can: false, loaded: false, busy: false, error: '', open: null })
    const who = () => app.me.value?.email
    { const c = cached('council', who()); if (c) { st.list = c.list; st.can = c.can; st.loaded = true } }
    const form = ref(null)
    async function load() {
      try {
        const r = (await app.api.call('councilList')) || {}
        st.list = r.list || []; st.can = !!r.can; st.loaded = true
        remember('council', who(), { list: st.list, can: st.can })
      } catch (e) { st.error = e.message; st.loaded = true }
    }
    onMounted(load)
    const drafts = computed(() => st.list.filter(r => !r.published))
    const published = computed(() => st.list.filter(r => r.published))
    // najnowsze rozwinięte od razu, starsze po kliknięciu
    const isOpen = r => st.open === r.id || (st.open == null && r.id === published.value[0]?.id)
    function edit(r) {
      st.error = ''
      form.value = r
        ? { id: r.id, week: r.week, items: (r.items || []).map(x => ({ ...x })), note: r.note || '', published: r.published, notify: true }
        : { id: null, week: monday(), items: [{ t: '', d: '' }], note: '', published: false, notify: true }
      if (!form.value.items.length) form.value.items.push({ t: '', d: '' })
      scrollTo(0, 0)
    }
    const addItem = () => form.value.items.push({ t: '', d: '' })
    const dropItem = i => { form.value.items.splice(i, 1); if (!form.value.items.length) addItem() }
    function moveItem(i, by) { const l = form.value.items, j = i + by; if (j < 0 || j >= l.length) return; l.splice(j, 0, ...l.splice(i, 1)) }
    const filled = computed(() => (form.value?.items || []).filter(x => x.t.trim() || x.d.trim()).length)
    async function save(pub) {
      st.busy = true; st.error = ''
      try {
        await app.api.call('councilSave', { ...form.value, week: monday(day(form.value.week)), published: pub })
        form.value = null; await load()
      } catch (e) { st.error = e.message } finally { st.busy = false }
    }
    async function remove() {
      if (!(await ask('Usunąć sprawozdanie z tygodnia ' + weekLabel(form.value.week) + '? Tego nie da się cofnąć.', { ok: 'Usuń', danger: true }))) return
      st.busy = true
      try { await app.api.call('councilDelete', { id: form.value.id }); form.value = null; await load() } catch (e) { st.error = e.message } finally { st.busy = false }
    }
    const when = r => r.publishedAt ? new Date(r.publishedAt).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' }) : ''
    const weekOf = w => weekLabel(monday(day(w)))
    return { ...app, st, form, drafts, published, isOpen, edit, addItem, dropItem, moveItem, filled, save, remove, weekLabel, weekOf, when }
  },
})
</script>

<template>
  <p v-if="st.error" class="error">{{ st.error }}</p>

  <!-- edytor (rada zboru i administratorzy) -->
  <form v-if="form" class="cr-form card" @submit.prevent="save(true)">
    <h2 class="cr-ftitle">{{ form.id ? 'Sprawozdanie' : 'Nowe sprawozdanie' }}</h2>
    <label class="cr-week">Tydzień (od poniedziałku)
      <input v-model="form.week" type="date" required>
      <small v-if="form.week">{{ weekOf(form.week) }}</small>
    </label>
    <ol class="cr-items">
      <li v-for="(it, i) in form.items" :key="i" class="cr-item">
        <div class="cr-ihead">
          <span class="cr-num">{{ i + 1 }}</span>
          <input v-model="it.t" maxlength="200" placeholder="Temat, np. Remont sali dla dzieci" :aria-label="'Temat ' + (i + 1)">
          <button type="button" class="ghost cr-ib" :disabled="i === 0" aria-label="Wyżej" @click="moveItem(i, -1)">↑</button>
          <button type="button" class="ghost cr-ib" :disabled="i === form.items.length - 1" aria-label="Niżej" @click="moveItem(i, 1)">↓</button>
          <button type="button" class="ghost cr-ib" :aria-label="'Usuń temat ' + (i + 1)" @click="dropItem(i)">×</button>
        </div>
        <textarea v-model="it.d" rows="3" maxlength="4000" placeholder="Co ustalono, co dalej (opcjonalnie)" :aria-label="'Opis tematu ' + (i + 1)"></textarea>
      </li>
    </ol>
    <button type="button" class="small" :disabled="form.items.length >= 40" @click="addItem"><svg class="i"><use href="#plus"/></svg>Dodaj temat</button>
    <label class="cr-note">Na koniec (opcjonalnie)
      <textarea v-model="form.note" rows="2" maxlength="2000" placeholder="Np. prośba o modlitwę, termin następnego spotkania"></textarea>
    </label>
    <label v-if="!form.published" class="cr-check"><input v-model="form.notify" type="checkbox"> Powiadom czytających po opublikowaniu</label>
    <div class="row">
      <button class="primary" :disabled="st.busy || !filled">{{ form.published ? 'Zapisz' : 'Opublikuj' }}</button>
      <button v-if="!form.published" type="button" :disabled="st.busy" @click="save(false)">Zapisz szkic</button>
      <button v-else type="button" :disabled="st.busy" @click="save(false)">Cofnij publikację</button>
      <button type="button" class="ghost" @click="form = null">Anuluj</button>
      <button v-if="form.id" type="button" class="ghost cr-del" :disabled="st.busy" @click="remove">Usuń</button>
    </div>
  </form>

  <template v-else-if="st.loaded">
    <div class="cr-bar">
      <p class="cr-lead">Co rada zboru omawiała w kolejnych tygodniach.</p>
      <button v-if="st.can" class="primary small" @click="edit(null)"><svg class="i"><use href="#plus"/></svg>Nowe sprawozdanie</button>
    </div>

    <section v-if="st.can && drafts.length" class="cr-drafts">
      <h3 class="cr-h">Szkice <small>widzi tylko rada</small></h3>
      <button v-for="r in drafts" :key="r.id" class="cr-draft" @click="edit(r)">
        <b>Tydzień {{ weekLabel(r.week) }}</b>
        <span>{{ (r.items || []).map(x => x.t).filter(Boolean).join(' · ') || 'bez tematów' }}</span>
      </button>
    </section>

    <p v-if="!published.length" class="cr-empty">{{ st.can ? 'Nie ma jeszcze opublikowanych sprawozdań. Zacznij od „Nowe sprawozdanie”.' : 'Nie ma jeszcze sprawozdań.' }}</p>

    <article v-for="r in published" :key="r.id" class="cr-card" :class="{ open: isOpen(r) }">
      <button class="cr-top" :aria-expanded="isOpen(r)" @click="st.open = isOpen(r) ? -1 : r.id">
        <span class="cr-wk">Tydzień {{ weekLabel(r.week) }}</span>
        <span v-if="!isOpen(r)" class="cr-sum">{{ (r.items || []).map(x => x.t).filter(Boolean).join(' · ') }}</span>
        <svg class="i cr-chev"><use href="#chev"/></svg>
      </button>
      <div v-if="isOpen(r)" class="cr-body">
        <ol class="cr-list">
          <li v-for="(it, i) in r.items" :key="i">
            <b v-if="it.t">{{ it.t }}</b>
            <p v-if="it.d">{{ it.d }}</p>
          </li>
        </ol>
        <p v-if="r.note" class="cr-noteview">{{ r.note }}</p>
        <div class="cr-foot">
          <small>{{ r.author ? 'Spisał(a): ' + r.author + ' · ' : '' }}opublikowane {{ when(r) }}</small>
          <button v-if="st.can" class="small ghost" @click="edit(r)">Edytuj</button>
        </div>
      </div>
    </article>
  </template>
  <div v-else class="skel-list" aria-busy="true" aria-label="Wczytywanie"><div v-for="n in 3" :key="n" class="skel skel-row"></div></div>
</template>

<style scoped>
.cr-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; flex-wrap: wrap; }
.cr-lead { margin: 0; color: var(--muted); }
.cr-h { display: flex; align-items: baseline; gap: 8px; margin: 0 0 8px; font-size: 15px; }
.cr-h small { color: var(--muted); font-weight: 500; }
.cr-drafts { margin-bottom: 18px; }
.cr-draft { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; width: 100%; margin-bottom: 6px; padding: 10px 14px !important; text-align: left; border: 1px dashed var(--panel3) !important; background: none !important; }
.cr-draft span { color: var(--muted); font-size: 13px; }
.cr-empty { color: var(--muted); }
.cr-card { margin-bottom: 10px; border-radius: 18px; background: var(--panel); overflow: hidden; }
.cr-top { display: flex; align-items: center; gap: 12px; width: 100%; padding: 14px 16px !important; min-height: 0 !important; background: none !important; border: 0 !important; border-radius: 0 !important; text-align: left; }
.cr-top { justify-content: flex-start !important; white-space: normal !important; }
.cr-wk { flex: 0 1 auto; min-width: 0; font-weight: 700; font-size: 16px; white-space: normal; text-align: left; }
.cr-sum { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); font-size: 14px; }
.cr-chev { margin-left: auto; flex: none; transition: transform .15s; }
.cr-card.open .cr-chev { transform: rotate(90deg); }
.cr-body { padding: 0 16px 14px; }
.cr-list { margin: 0; padding-left: 22px; display: grid; gap: 12px; }
.cr-list b { font-size: 15px; }
.cr-list p { margin: 3px 0 0; white-space: pre-line; line-height: 1.5; }
.cr-noteview { margin: 14px 0 0; padding: 10px 12px; border-radius: 12px; background: var(--panel2); white-space: pre-line; }
.cr-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 12px; color: var(--muted); }
.cr-form { display: grid !important; gap: 12px; padding: 16px !important; }
.cr-ftitle { margin: 0; font-size: 18px; }
.cr-week, .cr-note { display: grid; gap: 4px; color: var(--muted); font-size: 13px; }
.cr-week input { max-width: 220px; color: var(--text); }
.cr-week small { color: var(--text); font-size: 14px; }
.cr-items { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
.cr-item { display: grid; gap: 6px; padding: 10px; border-radius: 14px; background: var(--panel2); }
.cr-ihead { display: flex; align-items: center; gap: 6px; }
.cr-ihead input { flex: 1; min-width: 0; font-weight: 600; }
.cr-num { flex: none; width: 22px; text-align: center; color: var(--muted); font-weight: 700; }
.cr-ib { flex: none; width: 34px; min-height: 34px !important; padding: 0 !important; }
.cr-check { display: flex; align-items: center; gap: 8px; font-size: 14px; }
.cr-del { margin-left: auto; color: var(--bad-text) !important; }
</style>
