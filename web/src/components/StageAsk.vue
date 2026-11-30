<script lang="ts">
// @ts-nocheck — stan i działania wspólne (useApp)
import { computed, defineComponent, reactive, watch } from 'vue'
import { useApp } from '@/composables/useApp'
import { ask } from '@/utils/ask'
import UiSelect from '@/components/UiSelect.vue'

// „Ogłoszenie na nabożeństwie” — karta na liście ogłoszeń dla członków (#112): krótko, o co chodzi, i prośba do prowadzącego
// nabożeństwo (wpisana albo na podstawie ogłoszenia z aplikacji). Prośba członka czeka na zatwierdzenie przez prowadzącego
// albo administratora; prowadzący (moduł „stage”) dodaje od razu. Tu też „Moje prośby” z ich stanem.
const STATUS = { pending: 'czeka na zatwierdzenie', approved: 'przyjęta — na liście prowadzącego', rejected: 'nieprzyjęta' }
export default defineComponent({
  components: { UiSelect },
  setup() {
    const app = useApp()
    const st = reactive({ busy: false, error: '', date: '', text: '', ann: '', list: [], loaded: false, info: false, host: false })
    const day = d => new Date(String(d).slice(0, 10) + 'T12:00')
    const dayName = d => day(d).toLocaleDateString('pl', { weekday: 'long', day: 'numeric', month: 'long' })
    // najbliższe nabożeństwa z planu; gdy nic nie zaplanowano — najbliższe niedziele (zawsze można coś dopisać)
    const sundays = () => { const d = new Date(app.todayStr.value + 'T12:00:00'); d.setDate(d.getDate() + ((7 - d.getDay()) % 7)); return [0, 1, 2, 3].map(i => { const x = new Date(d); x.setDate(d.getDate() + i * 7); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0') }) }
    const upcoming = computed(() => { const l = [...new Set(app.services.value.filter(s => s.date && s.date >= app.todayStr.value).map(s => s.date))].sort().slice(0, 6); return l.length ? l : sundays() })
    const anns = computed(() => app.activeAnns.value.filter(a => a.audience !== 'council'))
    const picked = computed(() => anns.value.find(a => a.id === st.ann) || null)
    const mine = computed(() => st.list.filter(r => r.mine))
    const dateOpts = computed(() => upcoming.value.map(d => ({ value: d, label: dayName(d) })))
    const annOpts = computed(() => [{ value: '', label: '— własny tekst —' }, ...anns.value.map(a => ({ value: a.id, label: a.title }))])
    async function load() {
      try { const r = await app.api.call('stageList'); st.list = r?.list || []; st.host = !!r?.host } catch { /* bez sieci — bez listy */ } finally { st.loaded = true }
    }
    // otwarcie formularza (z przycisku albo z konkretnego ogłoszenia)
    watch(() => [app.stageAsk.open, app.stageAsk.ann], ([open, ann]) => {
      if (!open) return
      st.date = st.date || upcoming.value[0] || ''; st.ann = ann || ''; st.error = ''
    }, { immediate: true })
    watch(upcoming, u => { if (!st.date) st.date = u[0] || '' }, { immediate: true })
    watch(() => app.stageAsk.mine, v => { if (v) load() }, { immediate: true })
    if (app.stageOn.value) load()
    const canSend = computed(() => !st.busy && st.date && (st.ann || st.text.trim().length >= 3))
    async function send() {
      st.busy = true; st.error = ''
      try {
        await app.api.call('stageAdd', { date: st.date, text: st.text.trim(), ann: st.ann || null })
        app.showToast(app.stageHost.value ? 'Dodane do listy prowadzącego.' : 'Wysłane do zatwierdzenia.')
        st.text = ''; st.ann = ''; app.stageAsk.open = false; app.stageAsk.ann = ''
        await load()
      } catch (e) { st.error = e.message || String(e) } finally { st.busy = false }
    }
    async function remove(r) {
      if (!(await ask('Wycofać tę prośbę?', { ok: 'Wycofaj', danger: true }))) return
      try { await app.api.call('stageDelete', { id: r.id }); await load() } catch (e) { st.error = e.message || String(e) }
    }
    const close = () => { app.stageAsk.open = false; app.stageAsk.ann = ''; st.error = '' }
    return { ...app, st, dateOpts, annOpts, upcoming, anns, picked, mine, dayName, send, remove, close, canSend, STATUS }
  },
})
</script>

<template>
  <!-- członek: cała zakładka „Do ogłoszenia” to prośba (bez listy prowadzącego); prowadzący: formularz tylko po „Dodaj do listy” z ogłoszenia -->
  <section v-if="stageOn && canSubmit && (stageAsk.open || (st.loaded && !stageHost && !st.host))" class="sa open">
    <div class="sa-head">
      <span class="sa-ic"><svg class="i"><use href="#mic"/></svg></span>
      <div class="sa-t"><b>{{ stageHost ? 'Dodaj do listy prowadzącego' : 'Poproś o ogłoszenie na nabożeństwie' }}</b>
        <span v-if="!stageHost">Chcesz, żeby prowadzący coś ogłosił z przodu? Tak to działa:</span>
        <span v-else>Jesteś prowadzącym — trafi od razu na listę.</span></div>
      <button v-if="stageHost" class="small sa-x" aria-label="Zamknij" @click="close"><svg class="i"><use href="#x"/></svg></button>
    </div>
    <ol v-if="!stageHost" class="sa-steps">
      <li><b>Piszesz</b> co, kiedy, do kogo się zgłosić — albo wybierasz ogłoszenie z aplikacji.</li>
      <li><b>Prowadzący albo administrator zatwierdza</b> (może poprawić treść) — dostaniesz powiadomienie.</li>
      <li><b>Prowadzący ogłasza</b> na wybranym nabożeństwie.</li>
    </ol>
    <label for="saDate">Na które nabożeństwo</label>
    <UiSelect id="saDate" v-model="st.date" :options="dateOpts" label="Na które nabożeństwo" />
    <p v-if="!upcoming.length" class="note">Nie ma jeszcze zaplanowanych nabożeństw — poproś organizatora o dodanie najbliższego.</p>
    <label for="saAnn">Na podstawie ogłoszenia z aplikacji <small class="muted">opcjonalnie</small></label>
    <UiSelect id="saAnn" v-model="st.ann" :options="annOpts" label="Na podstawie ogłoszenia z aplikacji" />
    <label for="saText">{{ st.ann ? 'Co dodać od siebie' : 'Co ogłosić' }} <small v-if="st.ann" class="muted">opcjonalnie — bez tego ogłoszony będzie tytuł</small></label>
    <textarea id="saText" v-model="st.text" class="short" maxlength="1000" :placeholder="picked ? picked.title : 'np. Szlachetna Paczka — zbieramy dary do 10 grudnia, szczegóły u Ani po nabożeństwie'"></textarea>
    <p v-if="st.error" class="error">{{ st.error }}</p>
    <div class="bar">
      <button class="primary" :disabled="!canSend" @click="send"><svg class="i"><use href="#megaphone"/></svg>{{ st.busy ? 'Wysyłam…' : stageHost ? 'Dodaj' : 'Wyślij do zatwierdzenia' }}</button>
      <button v-if="stageHost" :disabled="st.busy" @click="close">Anuluj</button>
    </div>
  </section>
  <!-- członek: stan własnych próśb -->
  <template v-if="!stageHost && !st.host && mine.length">
    <div class="section"><h2>Moje prośby</h2></div>
    <ul class="sa-mine">
      <li v-for="r in mine" :key="r.id" :class="'s-' + (r.done ? 'done' : r.status)">
        <div><p>{{ r.text }}</p><small>{{ dayName(r.date) }} · {{ r.done ? 'ogłoszona' : STATUS[r.status] }}</small></div>
        <button v-if="!r.done" class="small" aria-label="Wycofaj prośbę" @click="remove(r)"><svg class="i"><use href="#x"/></svg></button>
      </li>
    </ul>
  </template>
</template>

<style scoped>
.sa { margin: 0 0 16px; padding: 16px; border-radius: 18px; background: var(--panel); }
.sa-head { display: flex; gap: 12px; align-items: flex-start; }
.sa-ic { display: grid; place-items: center; flex: none; width: 40px; height: 40px; border-radius: 12px; background: var(--accent-soft); color: var(--accent-text, var(--accent)); }
.sa-ic .i { width: 20px; height: 20px; }
.sa-t { display: flex; flex-direction: column; gap: 3px; min-width: 0; flex: 1; }
.sa-t b { font-size: 16px; }
.sa-t span { color: var(--muted); font-size: 14px; line-height: 1.45; }
.sa-x { flex: none; }
.sa-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; padding-left: 52px; }
@media (max-width: 420px) { .sa-actions { padding-left: 0; } }
.sa-actions button { min-height: 36px; padding: 6px 14px; font-size: 14px; gap: 6px; }
.sa-actions button .i { width: 16px; height: 16px; }
.sa-how { display: inline; min-height: 0; padding: 0; border: 0; background: none; box-shadow: none; color: var(--accent-text, var(--accent)); font: inherit; font-weight: 600; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.sa-steps { margin: 12px 0 0; padding: 0 0 0 20px; color: var(--text); font-size: 14px; line-height: 1.5; }
.sa-steps li { margin: 4px 0; }
.sa-steps b { font-weight: 650; }
.sa-mine { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.sa-mine li { display: flex; gap: 10px; align-items: center; padding: 10px 12px; border-radius: 12px; background: var(--panel); border-left: 3px solid var(--line); }
.sa-mine li > div { flex: 1; min-width: 0; }
.sa-mine p { margin: 0 0 2px; font-size: 14px; white-space: pre-line; }
.sa-mine small { color: var(--muted); }
.sa-mine button { flex: none; display: grid; place-items: center; width: 34px; min-height: 34px; height: 34px; padding: 0; background: none; border-color: transparent; box-shadow: none; color: var(--muted); }
.sa-mine .s-pending { border-left-color: #e0a43a; }
.sa-mine .s-approved, .sa-mine .s-done { border-left-color: #2f9e6b; }
.sa-mine .s-rejected { border-left-color: #c0574f; opacity: .75; }
.sa.open label { display: block; margin: 14px 0 6px; }
.sa.open select, .sa.open textarea { width: 100%; }
.sa .bar { margin-top: 12px; }
</style>
