<script lang="ts">
// @ts-nocheck — stan i działania wspólne (useApp)
import { computed, defineComponent, onMounted, onUnmounted, reactive } from 'vue'
import { useApp } from '@/composables/useApp'
import { ask } from '@/utils/ask'
import { cached, remember } from '@/utils/viewCache' // ostatnie dane od razu przy ponownym wejściu
import UiSelect from '@/components/UiSelect.vue'

// Meldowanie dzieci (wzór: Avenit, bez drukarki). Rodzic: swoje dzieci, meldunek do sali i kod odbioru na ekranie.
// Nauczyciel Kids Club: dzisiejsze sale z alergiami i wydawanie dziecka po kodzie, wezwanie rodzica numerem na rzutnik
// (nakładka w aplikacji na komputer — tylko na rzutniku, nie na streamie; baza: dzieci-wezwania.sql).
// Administrator: która służba to Kids Club.
export default defineComponent({
  components: { UiSelect },
  setup() {
    const app = useApp()
    const st = reactive({ me: null, board: [], calls: [], callNum: '', error: '', busy: false, pick: {}, room: '', form: null, code: '', picked: '', rooms: null })
    const who = () => app.me.value?.email
    { const c = cached('kids', who()); if (c) { st.me = c.me; st.board = c.board; st.room = c.me?.rooms?.[0] || '' } }
    async function load() {
      st.error = ''
      try {
        st.me = await app.api.call('kids')
        if (!st.room) st.room = st.me.rooms?.[0] || ''
        if (st.me.teacher) [st.board, st.calls] = await Promise.all([app.api.call('kidsBoard').then(b => b || []), app.api.call('kidCalls').catch(() => [])])
        remember('kids', who(), { me: st.me, board: st.board })
      } catch (e) { st.error = e.message }
    }
    onMounted(load)
    // nauczyciel: lista odświeża się co 20 s (meldunki przychodzą z telefonów rodziców)
    const timer = setInterval(() => {
      if (document.hidden || !st.me) return
      if (st.me.teacher) { app.api.call('kidsBoard').then(b => { st.board = b || [] }).catch(() => null); app.api.call('kidCalls').then(c => { st.calls = c || [] }).catch(() => null) }
      else if (st.me.kids?.some(k => k.today && !k.today.out)) app.api.call('kids').then(m => { st.me = m }).catch(() => null) // rodzic: czy wezwano
    }, 20000)
    onUnmounted(() => clearInterval(timer))
    const run = async (fn, after = load) => { st.busy = true; st.error = ''; try { await fn(); await after() } catch (e) { st.error = e.message } finally { st.busy = false } }
    const kids = computed(() => st.me?.kids || [])
    const inRoom = computed(() => kids.value.filter(k => k.today && !k.today.out))
    const myCode = computed(() => inRoom.value[0]?.today.code || '')
    const chosen = computed(() => kids.value.filter(k => st.pick[k.id] && !(k.today && !k.today.out)).map(k => k.id))
    const age = b => (b ? new Date().getFullYear() - b + ' l.' : '')
    const checkin = () => run(async () => { await app.api.call('kidCheckin', { kids: chosen.value, room: st.room }); st.pick = {} })
    const edit = k => { st.form = k ? { ...k, born: k.born || '' } : { id: '', name: '', born: '', allergies: '', notes: '' } }
    const save = () => run(async () => { await app.api.call('kidSave', st.form); st.form = null })
    const remove = async () => { if (await ask('Usunąć ' + st.form.name + ' z listy dzieci?', { ok: 'Usuń', danger: true })) run(async () => { await app.api.call('kidDelete', { id: st.form.id }); st.form = null }) }
    const pickup = () => run(async () => { st.picked = ''; const names = await app.api.call('kidPickup', { code: st.code }); st.picked = names; st.code = '' })
    const rooms = computed(() => [...new Set(st.board.map(k => k.room || 'Bez sali'))].map(r => ({ name: r, kids: st.board.filter(k => (k.room || 'Bez sali') === r) })))
    const present = computed(() => st.board.filter(k => !k.out).length)
    const saveRooms = () => run(async () => { await app.api.call('kidsRooms', { rooms: st.rooms.split(',').map(x => x.trim()).filter(Boolean) }); st.rooms = null })
    const setKidsMinistry = (m, on) => run(() => app.api.call('kidsMinistry', { id: m.id, on }))
    // wezwanie rodzica na rzutnik
    const callBusy = reactive({})
    async function call(num, room = '') {
      const n = String(num || '').trim()
      if (!n) return
      callBusy[n] = true; st.error = ''
      try { st.calls = await app.api.call('kidCall', { num: n, room }); st.callNum = ''; app.showToast('Wysłano do rzutnika: ' + n.toUpperCase() + '.'); [st.board, st.me] = await Promise.all([app.api.call('kidsBoard').then(b => b || st.board), app.api.call('kids')]) }
      catch (e) { st.error = e.message } finally { callBusy[n] = false }
    }
    async function uncall(c) {
      try { st.calls = await app.api.call('kidCallClear', { id: c ? c.id : null }); [st.board, st.me] = await Promise.all([app.api.call('kidsBoard').then(x => x || st.board), app.api.call('kids')]) } catch (e) { st.error = e.message }
    }
    const roomOpts = computed(() => (st.me?.rooms || []).map(r => ({ value: r, label: r })))
    const myNum = computed(() => inRoom.value[0]?.today.num || '')
    const called = computed(() => inRoom.value.some(k => k.today.called))
    return { ...app, st, kids, inRoom, myCode, myNum, called, call, uncall, callBusy, roomOpts, chosen, age, checkin, edit, save, remove, pickup, rooms, present, saveRooms, setKidsMinistry }
  },
})
</script>

<template>
  <p v-if="st.error" class="error">{{ st.error }}</p>
  <template v-if="st.me">
    <!-- rodzic: kod odbioru, gdy dzieci są w sali -->
    <section v-if="myCode" class="kd-code" :class="{ called }" aria-live="polite">
      <p v-if="called" class="kd-called"><svg class="i"><use href="#bell"/></svg>Kids Club prosi o odbiór dziecka — numer {{ myNum }}</p>
      <small>Kod odbioru · pokaż go przy odbiorze</small>
      <b>{{ myCode.split('').join(' ') }}</b>
      <span>{{ inRoom.map(k => k.name + (k.today.room ? ' — ' + k.today.room : '')).join(' · ') }}</span>
      <span v-if="myNum" class="kd-num">Twój numer: <b>{{ myNum }}</b> — gdy pojawi się na ekranie, przyjdź po dziecko</span>
    </section>

    <section class="kd-sec">
      <h3 class="hw-h">Moje dzieci<button class="ghost small" @click="edit(null)"><svg class="i"><use href="#plus"/></svg>Dodaj dziecko</button></h3>
      <p v-if="!kids.length && !st.form" class="note">Dodaj swoje dzieci — w niedzielę zameldujesz je jednym kliknięciem, a nauczyciel zobaczy alergie.</p>
      <form v-if="st.form" class="kd-form card" @submit.prevent="save">
        <div class="kd-fields">
          <label>Imię<input v-model="st.form.name" maxlength="80" required></label>
          <label>Rok urodzenia<input v-model="st.form.born" type="number" min="2005" :max="new Date().getFullYear()" inputmode="numeric"></label>
        </div>
        <label>Alergie<input v-model="st.form.allergies" maxlength="300" placeholder="np. orzechy, laktoza — puste, gdy brak"></label>
        <label>Uwagi dla nauczyciela<input v-model="st.form.notes" maxlength="500" placeholder="opcjonalnie"></label>
        <div class="row"><button class="primary" :disabled="st.busy">Zapisz</button><button type="button" @click="st.form = null">Anuluj</button><button v-if="st.form.id" type="button" class="ghost kd-del" @click="remove">Usuń</button></div>
      </form>
      <div v-if="kids.length" class="kd-kids">
        <label v-for="k in kids" :key="k.id" class="kd-kid" :class="{ in: k.today && !k.today.out }">
          <input v-if="!(k.today && !k.today.out)" v-model="st.pick[k.id]" type="checkbox" :aria-label="'Zamelduj ' + k.name">
          <svg v-else class="i kd-ok"><use href="#check"/></svg>
          <span class="kd-who"><b>{{ k.name }}<small v-if="k.born"> · {{ age(k.born) }}</small></b>
            <small v-if="k.today && !k.today.out">w sali {{ k.today.room || '' }}</small><small v-else-if="k.today?.out">dziś odebrane</small>
            <em v-if="k.allergies" class="kd-alg">Alergia: {{ k.allergies }}</em></span>
          <button type="button" class="icon" :aria-label="'Edytuj ' + k.name" @click.prevent="edit(k)"><svg class="i"><use href="#pencil"/></svg></button>
        </label>
      </div>
      <div v-if="kids.some(k => !(k.today && !k.today.out))" class="kd-in">
        <UiSelect v-model="st.room" :options="roomOpts" label="Sala" />
        <button class="primary" :disabled="st.busy || !chosen.length" @click="checkin"><svg class="i"><use href="#check"/></svg>Zamelduj{{ chosen.length ? ' (' + chosen.length + ')' : '' }}</button>
      </div>
    </section>

    <!-- nauczyciel: odbiór po kodzie i dzisiejsze sale -->
    <section v-if="st.me.teacher" class="kd-sec">
      <h3 class="hw-h">Sale dziś<small>{{ present }} w salach</small></h3>
      <form class="kd-pick card" @submit.prevent="pickup">
        <label for="kdCode">Odbiór — kod rodzica</label>
        <div><input id="kdCode" v-model="st.code" inputmode="numeric" maxlength="4" pattern="\d{4}" placeholder="0000" autocomplete="off"><button class="primary" :disabled="st.busy || st.code.length !== 4">Wydaj</button></div>
        <p v-if="st.picked" class="kd-picked"><svg class="i"><use href="#check"/></svg>Wydano: <b>{{ st.picked }}</b></p>
      </form>
      <form class="kd-call card" @submit.prevent="call(st.callNum)">
        <label for="kdCall"><svg class="i"><use href="#monitor"/></svg>Wezwij rodzica na rzutniku</label>
        <div><input id="kdCall" v-model="st.callNum" maxlength="6" inputmode="numeric" placeholder="numer, np. 30" autocomplete="off"><button class="primary" :disabled="!st.callNum.trim() || callBusy[st.callNum.trim()]">Pokaż</button></div>
        <small class="muted">Osoba przy rzutniku dostanie wyraźne powiadomienie i pokaże numer na ekranie (nie na streamie); rodzic zameldowanego dziecka dostanie też powiadomienie w aplikacji. Wezwanie znika po wydaniu dziecka albo samo po 20 minutach.</small>
        <div v-if="st.calls.length" class="kd-calls">
          <span v-for="c in st.calls" :key="c.id" class="kd-callchip" :class="{ wait: !c.shown }" :title="c.shown ? 'Na ekranie' : 'Czeka na osobę przy rzutniku'">{{ c.num }}<small>{{ c.shown ? 'na ekranie' : 'czeka' }}</small><button type="button" :aria-label="'Zdejmij numer ' + c.num" @click="uncall(c)"><svg class="i"><use href="#x"/></svg></button></span>
          <button v-if="st.calls.length > 1" type="button" class="ghost small" @click="uncall(null)">Zdejmij wszystkie</button>
        </div>
      </form>
      <p v-if="!st.board.length" class="note">Dziś nikt jeszcze nie zameldował dziecka.</p>
      <article v-for="r in rooms" :key="r.name" class="kd-room card">
        <b class="kd-rname">{{ r.name }}<small>{{ r.kids.filter(k => !k.out).length }}</small></b>
        <p v-for="k in r.kids" :key="k.kid" class="kd-row" :class="{ out: k.out }">
          <span v-if="k.num" class="kd-n">{{ k.num }}</span>
          <span><b>{{ k.name }}<small v-if="k.born"> · {{ age(k.born) }}</small></b><small>{{ k.parent }}{{ k.notes ? ' · ' + k.notes : '' }}</small></span>
          <em v-if="k.allergies" class="kd-alg">{{ k.allergies }}</em>
          <small v-if="k.out" class="kd-outt">odebrane</small>
          <button v-else-if="k.num" type="button" class="small kd-callbtn" :class="{ on: k.shown, wait: k.called && !k.shown }" :disabled="k.called || callBusy[String(k.num)]" :aria-label="'Wezwij rodzica: ' + k.name" @click="call(k.num, k.room)"><svg class="i"><use href="#monitor"/></svg>{{ k.shown ? 'Na ekranie' : k.called ? 'Czeka na rzutnik' : 'Wezwij' }}</button>
        </p>
      </article>
      <div class="kd-rooms">
        <template v-if="st.rooms !== null"><input v-model="st.rooms" aria-label="Sale, po przecinku" placeholder="Sale, po przecinku"><button class="small primary" @click="saveRooms">Zapisz</button></template>
        <template v-else><small>Sale: {{ (st.me.rooms || []).join(', ') }}</small><button class="ghost small" @click="st.rooms = (st.me.rooms || []).join(', ')">Zmień</button></template>
      </div>
    </section>

    <!-- administrator: służba Kids Club -->
    <details v-if="st.me.manage" class="kd-sec kd-admin">
      <summary>Nauczyciele: która służba to Kids Club?</summary>
      <label v-for="m in st.me.ministries" :key="m.id" class="check"><input type="checkbox" :checked="m.kids" @change="setKidsMinistry(m, $event.target.checked)">{{ m.name }}</label>
    </details>
  </template>
  <div v-else-if="!st.error" class="skel-list" aria-busy="true" aria-label="Wczytywanie"><div v-for="n in 4" :key="n" class="skel skel-row"></div></div>
</template>

<style scoped>
.kd-code { display: grid; justify-items: center; gap: 6px; padding: 22px 16px; margin-bottom: 16px; border-radius: 24px; background: var(--accent); color: #2a1906; text-align: center; }
.kd-code small { font-size: 14px; font-weight: 600; opacity: .8; }
.kd-code b { font: 700 56px/1 var(--display); letter-spacing: .08em; font-variant-numeric: tabular-nums; }
.kd-code span { font-size: 15px; font-weight: 500; }
.kd-sec { margin-bottom: 22px; }
.kd-sec .hw-h { display: flex; align-items: center; gap: 10px; }
.kd-sec .hw-h button { margin-left: auto; }
.kd-form { display: grid !important; gap: 10px; padding: 16px !important; margin-bottom: 12px; }
.kd-form label { margin: 0; display: grid; gap: 4px; color: var(--muted); font-size: 13px; }
.kd-form input { font-size: 15px; color: var(--text); padding-left: 12px !important; }
.kd-fields { display: grid; grid-template-columns: 2fr 1fr; gap: 10px; }
.kd-del { margin-left: auto; color: var(--bad-text) !important; }
.kd-kids { display: grid; gap: 8px; }
.kd-kid { margin: 0; display: flex; align-items: center; gap: 12px; padding: 12px 14px; border-radius: 18px; background: var(--panel); cursor: pointer; }
.kd-kid input[type=checkbox] { width: 22px; height: 22px; flex: none; }
.kd-kid.in { box-shadow: inset 3px 0 0 var(--ok) !important; }
.kd-ok { flex: none; width: 22px; height: 22px; color: var(--ok-text); }
.kd-who { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.kd-who b { font-size: 16px; }
.kd-who b small, .kd-row b small { font-weight: 400; color: var(--muted); }
.kd-who small { color: var(--muted); font-size: 13px; }
.kd-alg { align-self: flex-start; font-style: normal; padding: 2px 9px; border-radius: 999px; background: var(--bad-soft); color: var(--bad-text); font-size: 12.5px; font-weight: 600; }
.kd-in { display: flex; gap: 8px; margin-top: 10px; }
.kd-in > :first-child { flex: 1; min-width: 0; }
.kd-code.called { animation: kd-pulse 1.6s ease-in-out infinite; }
@keyframes kd-pulse { 50% { box-shadow: 0 0 0 6px color-mix(in srgb, var(--accent) 35%, transparent); } }
@media (prefers-reduced-motion: reduce) { .kd-code.called { animation: none; } }
.kd-called { display: flex; align-items: center; gap: 8px; margin: 0 0 6px; padding: 6px 12px; border-radius: 999px; background: #2a1906; color: #fff3df; font-weight: 700; font-size: 14px; }
.kd-called .i { width: 16px; height: 16px; }
.kd-code .kd-num { font-size: 14px; opacity: .85; }
.kd-code .kd-num b { font: inherit; font-weight: 800; letter-spacing: 0; }
.kd-call { display: grid !important; gap: 8px; padding: 14px 16px !important; margin-bottom: 12px; }
.kd-call label { margin: 0; display: flex; align-items: center; gap: 8px; font-weight: 650; font-size: 14px; }
.kd-call label .i { width: 18px; height: 18px; }
.kd-call > div:first-of-type { display: flex; gap: 8px; }
.kd-call input { flex: 1; min-width: 0; font: 700 20px/1 var(--display); text-align: center; }
.kd-call small { font-size: 12.5px; }
.kd-calls { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.kd-callchip { display: inline-flex; align-items: center; gap: 4px; padding: 4px 4px 4px 12px; border-radius: 999px; background: var(--accent); color: #2a1906; font: 800 16px/1 var(--display); }
.kd-callchip button { min-height: 28px; width: 28px; padding: 0; justify-content: center; border: 0; border-radius: 999px; background: rgba(0, 0, 0, .12); color: inherit; }
.kd-callchip .i { width: 14px; height: 14px; }
.kd-callchip small { font: 600 11px/1 var(--body, inherit); opacity: .75; }
.kd-callchip.wait { background: var(--panel2); color: var(--text); box-shadow: inset 0 0 0 1.5px var(--accent); }
.kd-callbtn.wait { opacity: 1; box-shadow: inset 0 0 0 1.5px var(--accent); }
.kd-row .kd-n { flex: none; display: grid; place-items: center; min-width: 34px; height: 34px; padding: 0 6px; border-radius: 10px; background: var(--panel2); font: 800 15px/1 var(--display); }
.kd-callbtn { flex: none; display: inline-flex; align-items: center; gap: 6px; }
.kd-callbtn.on { background: var(--accent); color: #2a1906; opacity: 1; }
.kd-pick { display: grid !important; gap: 6px; padding: 14px 16px !important; margin-bottom: 12px; }
.kd-pick label { color: var(--muted); font-size: 13px; }
.kd-pick div { display: flex; gap: 8px; }
.kd-pick input { flex: 1; min-width: 0; font: 700 24px/1 var(--display); letter-spacing: .3em; text-align: center; }
.kd-picked { display: flex; align-items: center; gap: 8px; margin: 4px 0 0; color: var(--ok-text); }
.kd-picked svg.i { width: 18px; height: 18px; }
.kd-room { display: block !important; padding: 12px 16px !important; margin-bottom: 10px; }
.kd-rname { display: flex; justify-content: space-between; font-size: 15px; margin-bottom: 4px; }
.kd-rname small { color: var(--muted); }
.kd-row { display: flex; align-items: center; gap: 10px; margin: 0; padding: 8px 0; border-top: 1px solid var(--line); }
.kd-row span { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.kd-row span > small { color: var(--muted); font-size: 12.5px; }
.kd-row.out { opacity: .5; }
.kd-outt { color: var(--muted); }
.kd-rooms { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
.kd-rooms small { color: var(--muted); font-size: 13px; }
.kd-rooms input { flex: 1; }
.kd-admin summary { cursor: pointer; color: var(--muted); font-size: 14px; margin-bottom: 8px; }
</style>
