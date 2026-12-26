<script lang="ts">
// @ts-nocheck — stan i działania wspólne (useApp)
import { computed, defineComponent, onMounted, reactive } from 'vue'
import { useApp } from '@/composables/useApp'
import EmptyState from '@/components/EmptyState.vue'
import { ask } from '@/utils/ask'
import { cached, remember } from '@/utils/viewCache'
import { AREA_OPTIONS, areaName } from '@/utils/mapAreas'
import { jump, takeJump } from '@/utils/jump'
import PersonSearch from '@/components/PersonSearch.vue'

// Grupki domowe: moja grupka na górze (kto chodzi, link do WhatsAppa, wiadomość od prowadzącego), niżej wszystkie pozostałe
// z „Chodzę tu”. Grupkę dodaje prowadzący albo administrator. Te same grupki widać na Mapie KNS (grupki.sql, tygodnie.sql).
export default defineComponent({
  components: { EmptyState, PersonSearch },
  setup() {
    const app = useApp()
    const who = () => app.me.value?.email
    const st = reactive({ list: cached('grupki', who()) || [], loaded: !!cached('grupki', who()), busy: false, error: '', open: '', q: '', form: null, msg: null, people: [] })
    async function load() {
      try { st.list = (await app.api.call('groupsLoad')) || []; remember('grupki', who(), st.list) } catch (e) { st.error = e.message } finally { st.loaded = true }
    }
    onMounted(async () => {
      const g = takeJump('group')
      if (g === 'new') edit(null)
      await load()
      if (g && g !== 'new') st.open = g
    })
    const mine = computed(() => st.list.filter(g => g.mine || g.lead))
    const plain = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l')
    const rest = computed(() => {
      const q = plain(st.q.trim())
      return st.list.filter(g => !(g.mine || g.lead) && (!q || plain([g.name, areaName(g.area), g.place, g.day, g.about, ...g.leaders.map(l => l.name)].join(' ')).includes(q)))
    })
    const when = g => [g.day, g.time].filter(Boolean).join(', ') || 'termin do ustalenia'
    const where = g => (g.place && g.place !== areaName(g.area) ? areaName(g.area) + ', ' + g.place : areaName(g.area))
    const osob = n => n + ' ' + (n === 1 ? 'osoba' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'osoby' : 'osób')
    const names = l => l.map(x => x.name).join(', ')
    async function run(fn, ok = '') {
      st.busy = true; st.error = ''
      try { await fn(); await load(); if (ok) app.showToast(ok); return true } catch (e) { st.error = e.message; return false } finally { st.busy = false }
    }
    // pole „Grupka” w moim profilu odświeża się razem z listą
    const syncMe = name => { if (app.me.value) app.me.value = { ...app.me.value, grupa: name } }
    async function join(g, on) {
      const now = st.list.find(x => x.mine)
      if (on && now && now.id !== g.id && !(await ask(`Teraz chodzisz do grupki „${now.name}”. Zmienić na „${g.name}”?`, { title: 'Zmienić grupkę?', ok: 'Zmień' }))) return
      if (!on && !(await ask(`Znikniesz z listy uczestników grupki „${g.name}”. Możesz wrócić w każdej chwili.`, { title: 'Wypisać się z grupki?', ok: 'Wypisz mnie' }))) return
      if (await run(() => app.api.call('groupJoin', { id: g.id, join: on }), on ? 'Jesteś w grupce „' + g.name + '”.' : 'Wypisano z grupki.')) { syncMe(on ? g.name : ''); if (on) scrollTo({ top: 0, behavior: 'smooth' }) }
    }
    function edit(g) {
      st.error = ''; st.msg = null
      st.form = g ? { id: g.id, name: g.name, area: g.area, place: g.place, day: g.day, time: g.time, about: g.about || '', link: g.link || '', leaders: [...g.leaders] }
        : { id: '', name: '', area: '', place: '', day: '', time: '', about: '', link: '', leaders: [{ id: '', name: app.me.value?.name || 'Ty' }] }
      // administrator wybiera prowadzących z całej listy osób, prowadzący — spośród uczestników swojej grupki
      st.people = g ? g.members : []
      if (app.canManage.value) app.api.call('directory').then(r => {
        st.people = r.people || []
        const me = st.people.find(p => p.email === who())
        if (st.form && !st.form.id && me) st.form.leaders = st.form.leaders.map(l => (l.id ? l : { id: me.id, name: me.name }))
      }, () => {})
      scrollTo(0, 0)
    }
    const addLeader = p => { if (!st.form.leaders.some(l => l.id === p.id)) st.form.leaders.push({ id: p.id, name: p.name }) }
    async function save() {
      const f = st.form, ids = f.leaders.map(l => l.id).filter(Boolean)
      if (!f.area) { st.error = 'Wybierz osiedle albo gminę.'; return }
      let link = f.link.trim(), id = f.id
      if (link && !/^https?:\/\//i.test(link)) link = 'https://' + link
      if (await run(async () => { id = await app.api.call('groupSave', { ...f, link: link.replace(/^http:/i, 'https:'), leaders: ids.length ? ids : null }) }, 'Zapisano grupkę.')) {
        st.form = null; st.open = id
        const g = st.list.find(x => x.id === id)
        if (g?.mine) syncMe(g.name)
      }
    }
    async function remove() {
      const f = st.form, g = st.list.find(x => x.id === f.id)
      if (!(await ask(`Grupka „${f.name}” zniknie z listy i z mapy, a jej uczestnicy zostaną bez grupki.`, { title: 'Usunąć grupkę?', ok: 'Usuń', danger: true }))) return
      if (await run(() => app.api.call('groupDelete', { id: f.id }), 'Usunięto grupkę.')) { st.form = null; if (g?.mine) syncMe('') }
    }
    async function send(g) {
      let n = 0
      if (await run(async () => { n = await app.api.call('groupMessage', { id: g.id, text: st.msg.text }) })) { st.msg = null; app.showToast('Wiadomość wysłana. Odbiorcy: ' + osob(n) + '.') }
    }
    const onMap = g => { jump.mapGroup = g.id; app.openPage('mapa') }
    return { ...app, st, mine, rest, when, where, osob, names, join, edit, addLeader, save, remove, send, onMap, AREA_OPTIONS, areaName }
  },
})
</script>

<template>
  <p v-if="st.error" class="error" role="alert">{{ st.error }}</p>

  <form v-if="st.form" class="gr-form card" @submit.prevent="save">
    <h2>{{ st.form.id ? 'Zmień grupkę' : 'Nowa grupka' }}</h2>
    <label>Nazwa <input v-model="st.form.name" maxlength="60" placeholder="np. Grupka Wilda" autocomplete="off" required></label>
    <div class="gr-two">
      <label>Dzień <input v-model="st.form.day" maxlength="40" list="gr-days" placeholder="np. wtorek" autocomplete="off"></label>
      <label>Godzina <input v-model="st.form.time" maxlength="20" placeholder="np. 19:00" autocomplete="off"></label>
    </div>
    <datalist id="gr-days"><option v-for="d in ['poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota', 'niedziela', 'co drugi wtorek', 'co drugi czwartek', 'co drugi piątek']" :key="d" :value="d"></option></datalist>
    <div class="gr-two">
      <label>Osiedle albo gmina <select v-model="st.form.area" class="field" required><option value="" disabled>— wybierz —</option><optgroup v-for="g in AREA_OPTIONS" :key="g.group" :label="g.group"><option v-for="id in g.items" :key="id" :value="id">{{ areaName(id) }}</option></optgroup></select></label>
      <label>Dokładniej (opcjonalnie) <input v-model="st.form.place" maxlength="80" placeholder="np. Plewiska" autocomplete="off"></label>
    </div>
    <p class="gr-hint">Bez ulicy i numeru domu. Dokładny adres przekaż uczestnikom osobiście.</p>
    <label>Dla kogo i co robicie (opcjonalnie) <textarea v-model="st.form.about" rows="3" maxlength="600" placeholder="np. Młode małżeństwa, czytamy List do Rzymian"></textarea></label>
    <label>Link do grupy WhatsApp (opcjonalnie) <input v-model="st.form.link" maxlength="500" inputmode="url" placeholder="https://chat.whatsapp.com/…" autocomplete="off"></label>
    <p class="gr-hint">Link zobaczą tylko uczestnicy grupki.</p>
    <div class="gr-lead">
      <span>Prowadzą</span>
      <p class="gr-chips"><span v-for="(l, i) in st.form.leaders" :key="l.id || i">{{ l.name }}<button v-if="st.form.leaders.length > 1" type="button" :aria-label="'Usuń: ' + l.name" @click="st.form.leaders.splice(i, 1)"><svg class="i"><use href="#x"/></svg></button></span></p>
      <PersonSearch v-if="st.people.length" :people="st.people" :exclude="st.form.leaders.map(l => l.id)" :placeholder="canManage ? 'Dodaj prowadzącego…' : 'Dodaj prowadzącego spośród uczestników…'" label="Dodaj prowadzącego" @pick="addLeader" />
    </div>
    <div class="row">
      <button class="primary" :disabled="st.busy || st.form.name.trim().length < 2">{{ st.busy ? 'Zapisuję…' : 'Zapisz' }}</button>
      <button type="button" class="ghost" @click="st.form = null; st.error = ''">Anuluj</button>
      <button v-if="st.form.id" type="button" class="ghost gr-del" :disabled="st.busy" @click="remove">Usuń grupkę</button>
    </div>
  </form>

  <div v-else-if="!st.loaded" class="skel-list" aria-busy="true" aria-label="Wczytywanie"><div v-for="n in 3" :key="n" class="skel skel-row"></div></div>

  <template v-else>
    <div v-if="st.list.length" class="gr-bar">
      <p>{{ mine.length ? 'Twoja grupka i wszystkie pozostałe.' : 'Spotkania w domach, w ciągu tygodnia. Znajdź grupkę blisko siebie i kliknij „Chodzę tu”.' }}</p>
      <button :class="{ primary: !mine.length }" @click="edit(null)"><svg class="i"><use href="#plus"/></svg>Dodaj grupkę</button>
    </div>

    <section v-for="g in mine" :key="g.id" class="gr-mine">
      <div class="gr-mh">
        <div><h2>{{ g.name }}</h2><p>{{ when(g) }} · {{ where(g) }}</p></div>
        <button v-if="g.can" class="small" @click="edit(g)"><svg class="i"><use href="#pencil"/></svg>Zmień</button>
      </div>
      <p v-if="g.about" class="gr-about">{{ g.about }}</p>
      <dl>
        <dt>{{ g.leaders.length > 1 ? 'Prowadzą' : 'Prowadzi' }}</dt><dd>{{ names(g.leaders) || '—' }}</dd>
        <dt>Uczestnicy ({{ g.members.length }})</dt><dd>{{ names(g.members) || 'Nikt jeszcze się nie zapisał.' }}</dd>
      </dl>
      <form v-if="st.msg?.id === g.id" class="gr-msg" @submit.prevent="send(g)">
        <textarea v-model="st.msg.text" rows="3" maxlength="500" placeholder="np. W tym tygodniu spotykamy się o 18:00" aria-label="Wiadomość do grupki"></textarea>
        <small>Dostaną ją wszyscy z grupki: w dzwonku i na telefon.</small>
        <div class="gr-acts"><button class="primary" :disabled="st.busy || st.msg.text.trim().length < 2">Wyślij</button><button type="button" class="ghost" @click="st.msg = null">Anuluj</button></div>
      </form>
      <div v-else class="gr-acts">
        <a v-if="g.link" class="button primary" :href="g.link" target="_blank" rel="noopener"><svg class="i"><use href="#users"/></svg>Grupa WhatsApp</a>
        <button v-if="g.can" :class="{ primary: !g.link }" @click="st.msg = { id: g.id, text: '' }"><svg class="i"><use href="#mail"/></svg>Napisz do grupki</button>
        <button v-if="modOn('mapa')" @click="onMap(g)"><svg class="i"><use href="#pin"/></svg>Na mapie</button>
        <button v-if="g.mine" class="ghost" :disabled="st.busy" @click="join(g, false)">Już nie chodzę</button>
        <button v-else :disabled="st.busy" @click="join(g, true)">Chodzę tu</button>
      </div>
    </section>

    <div v-if="st.list.length > mine.length" class="gr-lh">
      <h2>{{ mine.length ? 'Pozostałe grupki' : 'Grupki' }}</h2>
      <input v-if="st.list.length > 5" v-model="st.q" type="search" placeholder="Szukaj: osiedle, dzień, prowadzący" aria-label="Szukaj grupki" autocomplete="off">
    </div>
    <EmptyState v-if="!st.list.length" icon="church" title="Nie ma jeszcze żadnej grupki" text="Prowadzisz spotkania w domu? Dodaj swoją grupkę, a inni będą mogli się zapisać."><button class="primary" @click="edit(null)"><svg class="i"><use href="#plus"/></svg>Dodaj grupkę</button></EmptyState>
    <p v-else-if="st.q && !rest.length" class="gr-empty">Nie ma takiej grupki.</p>
    <article v-for="g in rest" :key="g.id" class="gr-card">
      <button class="gr-top" :aria-expanded="st.open === g.id" @click="st.open = st.open === g.id ? '' : g.id">
        <span><b>{{ g.name }}</b><small>{{ when(g) }} · {{ where(g) }}</small></span>
        <small class="gr-n">{{ osob(g.members.length) }}</small>
        <svg class="i gr-chev"><use href="#chev"/></svg>
      </button>
      <div v-if="st.open === g.id" class="gr-body">
        <p v-if="g.about" class="gr-about">{{ g.about }}</p>
        <dl><dt>{{ g.leaders.length > 1 ? 'Prowadzą' : 'Prowadzi' }}</dt><dd>{{ names(g.leaders) || '—' }}</dd><template v-if="g.members.length"><dt>Uczestnicy</dt><dd>{{ names(g.members) }}</dd></template></dl>
        <div class="gr-acts">
          <button class="primary" :disabled="st.busy" @click="join(g, true)"><svg class="i"><use href="#check"/></svg>Chodzę tu</button>
          <button v-if="modOn('mapa')" @click="onMap(g)"><svg class="i"><use href="#pin"/></svg>Na mapie</button>
          <button v-if="g.can" @click="edit(g)"><svg class="i"><use href="#pencil"/></svg>Zmień</button>
        </div>
      </div>
    </article>
  </template>
</template>

<style scoped>
.gr-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
.gr-bar p { margin: 0; flex: 1 1 240px; color: var(--muted); }
.gr-mine { display: grid; gap: 14px; margin-bottom: 10px; padding: 18px; border-radius: 22px; background: var(--panel); }
.gr-mh { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.gr-mh h2 { margin: 0; font-size: 24px; line-height: 1.15; overflow-wrap: anywhere; }
.gr-mh p { margin: 4px 0 0; color: var(--muted); }
.gr-mh button { flex: none; }
.gr-about { margin: 0; line-height: 1.5; white-space: pre-line; max-width: 65ch; }
dl { margin: 0; display: grid; gap: 2px; }
dt { color: var(--muted); font-size: 13px; }
dd { margin: 0 0 8px; line-height: 1.45; }
dd:last-child { margin: 0; }
.gr-acts { display: flex; flex-wrap: wrap; gap: 8px; }
.gr-acts a { display: inline-flex; align-items: center; gap: 8px; }
.gr-msg { display: grid; gap: 8px; }
.gr-msg textarea { margin: 0; }
.gr-msg small, .gr-hint { color: var(--muted); font-size: 13px; }
.gr-lh { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin: 22px 0 8px; }
.gr-lh h2 { margin: 0; font-size: 16px; }
.gr-lh input { flex: 0 1 320px; margin: 0; }
.gr-empty { color: var(--muted); max-width: 60ch; }
.gr-card { margin-bottom: 8px; border-radius: 18px; background: var(--panel); overflow: hidden; }
.gr-top { display: flex !important; align-items: center; justify-content: flex-start !important; gap: 12px; width: 100%; min-height: 0 !important; padding: 13px 16px !important; border: 0 !important; border-radius: 0 !important; background: none !important; text-align: left; white-space: normal !important; }
.gr-top span { flex: 1; min-width: 0; }
.gr-top b { display: block; font-size: 16px; overflow-wrap: anywhere; }
.gr-top small { color: var(--muted); font-size: 13px; }
.gr-n { flex: none; }
.gr-chev { flex: none; transition: transform .15s; }
.gr-top[aria-expanded=true] .gr-chev { transform: rotate(90deg); }
.gr-body { display: grid; gap: 12px; padding: 2px 16px 16px; }
.gr-form { display: grid !important; gap: 14px; padding: 16px !important; max-width: 680px; }
.gr-form h2 { margin: 0; font-size: 18px; }
.gr-form label, .gr-lead { margin: 0; display: grid; gap: 4px; color: var(--muted); font-size: 13px; min-width: 0; }
.gr-form :is(input, select, textarea) { width: 100%; margin: 0; color: var(--text); }
.gr-two { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.gr-hint { margin: -8px 0 0; }
.gr-chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; }
.gr-chips > span { display: inline-flex; align-items: center; min-height: 34px; padding: 0 12px; border-radius: 999px; background: var(--panel2); color: var(--text); font-size: 14px; }
.gr-chips button { width: 30px !important; min-height: 30px !important; margin-right: -10px; padding: 0 !important; border: 0 !important; background: none !important; }
.gr-del { margin-left: auto; color: var(--bad-text) !important; }
@media (max-width: 520px) { .gr-two { grid-template-columns: 1fr; } .gr-form .row { flex-wrap: wrap; } }
</style>
