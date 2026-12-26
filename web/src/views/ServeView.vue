<script lang="ts">
// @ts-nocheck — szablon przeniesiony z App.vue; stan i działania wspólne (useApp)
import RichText from '@/components/RichText.vue'
import { defineComponent, reactive } from 'vue'
import { useApp } from '@/composables/useApp'
import MyMinistries from '@/components/MyMinistries.vue'
import { useSwipe } from '@/utils/swipe'

// Więcej: wszystko poza Startem i Kalendarzem (tylko to, do czego dana ranga ma dostęp) Zaangażuj się: służby szukające chętnych, zgłoszenia, akceptacja przez lidera
export default defineComponent({
  components: { RichText, MyMinistries },
  setup() {
    const app = useApp()
    // przesunięcie palcem: w lewo — „Moja służba”, w prawo — „Wszystkie służby” (gdy jest zakładka „Moja służba”)
    const hasMine = () => app.sideNav.value.some(g => g.items.some(i => i.id === 'myserve'))
    const swipe = useSwipe(() => { app.serveTab.value = 'mine' }, () => { app.serveTab.value = 'all' }, {
      skip: '.avail-days, .avail-table-wrap, .chips, .ui-select-list, .sg-wrap, .ms-pick, .ms-tabs, table, .seg', target: '.serve-pane',
      canLeft: () => hasMine() && app.serveTab.value === 'all', canRight: () => app.serveTab.value === 'mine',
    })
    // zakładki: to samo przejście co przesunięcie palcem
    const tab = (t, pane) => { if (app.serveTab.value !== t) swipe.swipeTo(t === 'mine' ? -1 : 1, () => { app.serveTab.value = t }, pane) }
    const open = reactive({}) // rozwinięte „kto służy”: true — pierwsze osoby, 'all' — wszyscy
    const FIRST = 8
    const shown = (m, list) => open[m.id] === 'all' || list.length <= FIRST + 2 ? list : list.slice(0, FIRST) // dla 1–2 ponad limit nie ma sensu chować
    const osoby = n => n + (n === 1 ? ' osoba' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? ' osoby' : ' osób')
    return { ...app, ...swipe, tab, hasMine, open, shown, osoby }
  },
})
</script>

<template>
<div class="serve-view" :data-swipe-claim="serveTab === 'all' && hasMine() ? 'left' : serveTab === 'mine' ? 'right' : ''" @touchstart.passive="swipeStart" @touchmove.passive="swipeMove" @touchend="swipeEnd">
  <div v-if="sideNav.some(g => g.items.some(i => i.id === 'myserve'))" class="serve-tabs" role="tablist">
    <button role="tab" :aria-selected="serveTab === 'all'" @click="tab('all', $refs.pane)"><svg class="i"><use href="#serve"/></svg>Wszystkie służby</button>
    <button role="tab" :aria-selected="serveTab === 'mine'" @click="tab('mine', $refs.pane)"><svg class="i"><use href="#users"/></svg>Moja służba</button>
  </div>
  <div ref="pane" class="serve-pane">
  <template v-if="serveTab === 'mine'">
  <MyMinistries />
  </template>
  <template v-else>
  <div class="sm-bar">
    <p>Wybierz służbę i zgłoś się. Lider potwierdzi zgłoszenie.</p>
    <button v-if="canCreateMinistry" @click="editMinistry()"><svg class="i"><use href="#plus"/></svg>Nowa służba</button>
  </div>
  <div v-if="serve.busy && !serve.list.length" class="skel-list" aria-busy="true" aria-label="Wczytywanie"><div v-for="n in 4" :key="n" class="skel skel-row"></div></div>
  <p v-else-if="serve.error" class="error">{{ serve.error }}</p>
  <p v-else-if="!serve.list.length" class="note">Nie ma jeszcze żadnych służb{{ canCreateMinistry ? ' — dodaj pierwszą.' : '.' }}</p>
  <template v-for="sec in serveSections" :key="sec.id">
  <h2 class="sm-h">{{ sec.title }}</h2>
  <div class="sm-grid">
  <article v-for="m in sec.list" :key="m.id" :id="'sluzba-' + m.id" class="sm" :class="{ 'sm-seek': sec.id === 'seeking', linked: linkedMinistry === m.id }">
    <div class="sm-top">
      <h3>{{ m.name }}</h3>
      <button class="sm-ic" aria-label="Kopiuj link do służby" title="Kopiuj link do służby" @click="shareLink('sluzba', m.id, m.name)"><svg class="i"><use href="#link"/></svg></button>
      <button v-if="m.lead" class="sm-ic" aria-label="Edytuj służbę" title="Edytuj służbę" @click="editMinistry(m)"><svg class="i"><use href="#pencil"/></svg></button>
    </div>
    <RichText v-if="m.description" class="sm-desc" :text="m.description" />
    <p class="sm-meta">
      <span v-if="m.leaders.length">{{ m.leaders.length > 1 ? 'Liderzy' : 'Lider' }}: {{ m.leaders.map(l => l.name).join(', ') }}</span>
      <span v-if="m.seeking && sec.id === 'mine'">Szuka chętnych</span>
    </p>

    <!-- zgłoszenia czekające na lidera — zawsze widoczne -->
    <div v-if="m.pending.length" class="sm-list">
      <b class="sm-lh">Zgłoszenia do akceptacji</b>
      <div v-for="p in m.pending" :key="p.id" class="sm-person">
        <span>{{ p.name }}<small v-if="p.grupa">{{ p.grupa }}</small></span>
        <button class="dec" :disabled="busy" :aria-label="'Odrzuć: ' + p.name" title="Odrzuć" @click="decideMinistry(m, p, false)"><svg class="i"><use href="#x"/></svg></button>
        <button class="dec primary" :disabled="busy" :aria-label="'Akceptuj: ' + p.name" title="Akceptuj" @click="decideMinistry(m, p, true)"><svg class="i"><use href="#check"/></svg></button>
      </div>
    </div>

    <!-- kto służy — po dotknięciu liczby osób; lider dodaje tu i usuwa osoby -->
    <div v-if="open[m.id]" :id="'sm-who-' + m.id" class="sm-list">
      <template v-if="m.lead">
        <div v-for="p in shown(m, m.people)" :key="p.id" class="sm-person">
          <span>{{ p.name }}</span>
          <button class="sm-ic" :disabled="busy" :aria-label="'Usuń ' + p.name + ' ze służby'" title="Usuń ze służby" @click="removeFromMinistry(m, p)"><svg class="i"><use href="#x"/></svg></button>
        </div>
        <button v-if="shown(m, m.people).length < m.people.length" class="sm-all" @click="open[m.id] = 'all'">Pokaż wszystkich ({{ m.people.length }})</button>
        <button class="sm-add" :disabled="busy" @click="openAddPerson(m)"><svg class="i"><use href="#plus"/></svg>Dodaj osobę</button>
      </template>
      <template v-else>
        <p class="sm-names">{{ shown(m, m.members).join(', ') }}</p>
        <button v-if="shown(m, m.members).length < m.members.length" class="sm-all" @click="open[m.id] = 'all'">Pokaż wszystkich ({{ m.members.length }})</button>
      </template>
    </div>

    <div class="sm-foot">
      <button v-if="!m.leader && !m.mine" class="sm-go" :disabled="busy" @click="joinMinistry(m)">Chcę się zaangażować</button>
      <template v-else-if="!m.leader && m.mine === 'pending'"><span class="sm-state">Czeka na potwierdzenie lidera</span><button class="ghost" :disabled="busy" @click="leaveMinistry(m)">Wycofaj</button></template>
      <template v-else-if="!m.leader"><span class="sm-state ok"><svg class="i"><use href="#check"/></svg>Służysz tutaj</span><button class="ghost" :disabled="busy" @click="leaveMinistry(m)">Zrezygnuj</button></template>
      <span v-else class="sm-state ok"><svg class="i"><use href="#check"/></svg>Prowadzisz tę służbę</span>
      <button v-if="m.id === 'asb' && asbOpen" class="sm-cal" @click="openAsb"><svg class="i"><use href="#calendar"/></svg>{{ asbMember ? 'Grafik spotkań' : 'Terminarz spotkań' }}</button>
      <button v-if="m.lead || m.members.length" class="sm-count" :aria-expanded="!!open[m.id]" :aria-controls="'sm-who-' + m.id" title="Kto służy" @click="open[m.id] = !open[m.id]">{{ osoby(m.lead ? m.people.length : m.members.length) }}<svg class="i"><use href="#down"/></svg></button>
    </div>
  </article>
  </div>
  </template>
  </template>
  </div>
</div>
</template>

<style scoped>
.sm-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.sm-bar p { flex: 1 1 240px; margin: 0; color: var(--muted); }
.sm-h { margin: 28px 0 12px; font-size: 20px; line-height: 1.2; }
.sm-grid { display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 380px), 1fr)); }
.sm { --sub: var(--muted); display: flex; flex-direction: column; gap: 10px; min-width: 0; padding: 18px; border-radius: 22px; background: var(--panel); color: var(--text); }
.sm.sm-seek { --sub: color-mix(in srgb, var(--field-hero-ink) 80%, var(--field-hero)); background: var(--field-hero); color: var(--field-hero-ink); }
.sm.linked { outline: 2px solid var(--accent); outline-offset: 3px; }
.sm-top { display: flex; align-items: flex-start; gap: 4px; }
.sm-top h3 { flex: 1; min-width: 0; margin: 0; font-size: 24px; line-height: 1.15; font-weight: 700; letter-spacing: -.025em; overflow-wrap: anywhere; }
.sm-seek .sm-top h3 { font-size: 30px; }
.sm .sm-ic { flex: none; width: 40px; min-width: 40px; min-height: 40px; margin: -6px 0; padding: 0; border: 0; background: none !important; color: var(--sub); }
.sm-top .sm-ic:last-child { margin-right: -8px; }
.sm-desc { margin: 0; line-height: 1.5; white-space: pre-wrap; max-width: 60ch; }
.sm-meta { display: flex; flex-wrap: wrap; gap: 2px 16px; margin: 0; color: var(--sub); font-size: 14px; }
.sm-meta:empty { display: none; }
.sm-list { display: grid; gap: 4px; padding: 10px 12px; border-radius: 14px; background: var(--panel2); color: var(--text); }
.sm-seek .sm-list { background: var(--field-hero-rule); color: inherit; }
.sm-lh { font-size: 14px; }
.sm-names { margin: 0; line-height: 1.5; }
.sm-person { display: flex; align-items: center; gap: 8px; min-height: 40px; }
.sm-person span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.sm-person small { display: block; font-size: 13px; opacity: .8; }
.sm-person .sm-ic { margin: 0 -6px 0 0; }
.sm-add { justify-self: start; }
.sm .sm-all { justify-self: start; min-height: 40px; padding: 4px 0; border: 0; background: none !important; color: inherit; font-size: 14px; font-weight: 600; text-decoration: underline; text-underline-offset: 3px; }
.sm-foot { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-top: auto; padding-top: 6px; }
.sm-foot button { border-radius: 999px; }
@media (max-width: 400px) { .sm-foot { gap: 4px; } .sm-foot button { padding-left: 14px; padding-right: 14px; font-size: 14px; } .sm-foot .sm-count { padding: 6px 4px; } }
.sm-foot .ghost { padding: 6px 8px; }
.sm-seek .sm-go { border: 0 !important; background: var(--field-hero-ink) !important; color: var(--field-hero) !important; font-weight: 700; }
.sm-state { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; font-weight: 600; }
.sm-state.ok { color: var(--ok-text); }
.sm-state svg.i { width: 18px; height: 18px; }
.sm .sm-count { gap: 4px; margin-left: auto; padding: 6px 0 6px 10px; border: 0; background: none !important; color: var(--sub); font-size: 14px; }
.sm-count svg.i { width: 16px; height: 16px; transition: transform .2s; }
.sm-count[aria-expanded=true] svg.i { transform: rotate(180deg); }
</style>
