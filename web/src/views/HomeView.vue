<script lang="ts">
// @ts-nocheck — szablon przeniesiony z App.vue; stan i działania wspólne (useApp)
import { computed, defineComponent, onMounted, reactive, ref, watch } from 'vue'
import { channelVideos, sermonRecording } from '@/services/recordings'
import { useApp } from '@/composables/useApp'
import { plainRich } from '@/utils/richText'
import SermonNotes from '@/components/SermonNotes.vue'
import CardDeck from '@/components/CardDeck.vue'
import DutyInvites, { duties, loadDuties } from '@/components/DutyInvites.vue'
import SundayLineup from '@/components/SundayLineup.vue'

// HomeView
const MINE = reactive({ av: [], surveys: [], focus: [], tasks: [], themes: [], loaded: false, who: '' })
export default defineComponent({
  components: { SermonNotes, CardDeck, DutyInvites, SundayLineup },
  setup() {
    const app = useApp()
    // „Dla Ciebie”: grafik i dyspozycyjność w moich służbach, ankiety bez mojej odpowiedzi, modlitwa dnia/tygodnia
    // „Dla Ciebie” trzymane między wejściami na Start (moduł, nie komponent) — po powrocie od razu widać ostatnie, świeże dochodzą w tle
    const mine = MINE
    if (mine.who !== (app.me.value?.email || '')) Object.assign(mine, { av: [], surveys: [], focus: [], tasks: [], themes: [], loaded: false, who: app.me.value?.email || '' })
    async function loadMine() {
      if (!app.api.enabled || !app.ready.value) return
      mine.who = app.me.value?.email || ''
      const [av, sv, fc, tk, tt] = await Promise.all(['availability', 'surveys', 'prayerFocus', 'myTasks', ...(app.modOn('pray') ? ['themes'] : [])].map(a => app.api.call(a).catch(() => null)))
      mine.av = av || []; mine.surveys = sv?.list || (Array.isArray(sv) ? sv : []); mine.focus = fc || []; mine.tasks = tk || []; mine.themes = tt?.list || []; mine.loaded = true
    }
    onMounted(loadMine)
    watch(app.ready, r => { if (r && !mine.loaded) loadMine() })
    const today = () => app.todayStr.value
    const soon = d => d >= today() && (new Date(d + 'T12:00').getTime() - new Date(today() + 'T12:00').getTime()) / 864e5 <= 14
    // moje przyjęte służby (najbliższe 2 tygodnie) — zaproszenia czekające na odpowiedź są osobno, nad listą (DutyInvites)
    onMounted(() => loadDuties(app))
    watch(app.ready, r => { if (r) loadDuties(app) })
    const myDuties = computed(() => duties.list.filter(x => x.state === 'yes' && soon(x.day)).map(x => ({ day: x.day, name: x.role ? x.name + ' · ' + x.role : x.name })))
    const invites = computed(() => duties.list.filter(x => x.state === 'sent').length)
    // „Przed Tobą” (wzór: Avenit): zaproszenia, przyjęte służby, otwarte zadania — liczby z przejściem do miejsca
    // odmiana: 1 służba, 2–4 służby, 5+ (i 0) służb
    const pl = (n, one, few, many) => (n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many)
    const ahead = computed(() => {
      // służba w najbliższych dwóch dniach — od razu z rolą, bez wchodzenia dalej
      const near = [...myDuties.value].sort((a, b) => a.day.localeCompare(b.day))[0]
      const days = near ? Math.round((new Date(near.day + 'T12:00').getTime() - new Date(today() + 'T12:00').getTime()) / 864e5) : 99
      const next = days <= 2 ? myDuties.value.filter(x => x.day === near.day) : []
      const inv = invites.value, duty = duties.list.filter(x => x.state === 'yes').length, task = mine.tasks.length
      return [
        { key: 'inv', mod: 'grafik', n: inv, label: pl(inv, 'zaproszenie', 'zaproszenia', 'zaproszeń') + ' do służby', go: () => app.openServe('mine') },
        next.length ? { key: 'duty', mod: 'grafik', n: days === 0 ? 'Dziś' : days === 1 ? 'Jutro' : 'Pojutrze', label: 'służysz: ' + [...new Set(next.map(x => x.name))].join(', '), go: () => app.openServe('mine') }
          : { key: 'duty', mod: 'grafik', n: duty, label: pl(duty, 'służba', 'służby', 'służb') + ' przed Tobą', go: () => app.openServe('mine') },
        { key: 'task', mod: 'zadania', n: task, label: pl(task, 'zadanie', 'zadania', 'zadań') + ' do zrobienia', go: () => app.openPage('zadania') },
      ].filter(a => app.modOn(a.mod))
    })
    const aheadOn = computed(() => (app.api.enabled && app.ready.value ? ahead.value.filter(a => a.n) : []))
    // służby, w których brakuje mojej dyspozycyjności na najbliższe 4 niedziele
    const avMissing = computed(() => mine.av.filter(m => m.member).map(m => ({ id: m.id, name: m.name, n: (m.days || []).slice(0, 4).filter(d => !m.mine?.[d]).length })).filter(x => x.n))
    const roleOn = d => [...new Set(myDuties.value.filter(x => x.day === d).map(x => x.name))]
    const dutyDay = d => (d === today() ? 'dziś' : app.pretty(d).replace(/ \d{4}$/, ''))
    // „Podaj dyspozycyjność” otwiera od razu właściwą służbę i zakładkę (MyMinistries pamięta wybór pod tym kluczem)
    const openAvail = id => { try { localStorage.setItem('kns-sluzba', JSON.stringify({ id, tab: 'dyspo' })) } catch { /* otworzy się ostatnia zakładka */ } app.openServe('mine') }
    const daysTo = d => Math.round((new Date(d + 'T12:00').getTime() - new Date(today() + 'T12:00').getTime()) / 864e5)
    // u — pilność (mniejsza liczba = wyżej): na Starcie widać trzy najpilniejsze sprawy
    const forYou = computed(() => {
      const out = [], byDay = {}
      for (const x of myDuties.value) (byDay[x.day] ||= []).push(x.name)
      if (app.modOn('grafik')) for (const [d, names] of Object.entries(byDay)) out.push({ key: 'g' + d, u: daysTo(d) <= 2 ? 0 : 7, icon: 'serve', title: [...new Set(names)].join(', '), sub: 'Jesteś w grafiku · ' + dutyDay(d), go: () => app.openServe('mine') })
      // dyspozycyjność: jedna pozycja na wszystkie służby
      const av = app.modOn('serve') ? avMissing.value : []
      if (av.length === 1) out.push({ key: 'av', u: 3, icon: 'calendar', title: 'Podaj dyspozycyjność', sub: av[0].name + ' · ' + (av[0].n === 1 ? 'brakuje 1 niedzieli' : 'brakuje ' + av[0].n + ' niedziel'), go: () => openAvail(av[0].id) })
      else if (av.length) out.push({ key: 'av', u: 3, icon: 'calendar', title: 'Podaj dyspozycyjność', sub: av.length + ' ' + pl(av.length, 'służba', 'służby', 'służb') + ': ' + av.map(x => x.name).join(', '), go: () => openAvail(av[0].id) })
      if (app.modOn('zadania')) for (const t of mine.tasks.slice(0, 4)) out.push({ key: 't' + t.id, u: t.due && daysTo(t.due) <= 2 ? 1 : 6, icon: 'tasks', title: t.title, sub: 'Zadanie · ' + t.board + (t.due ? ' · termin ' + app.shortDate(t.due) : ''), go: () => app.openPage('zadania') })
      if (app.modOn('votes')) for (const v of (app.votes.list || []).filter(x => x.status === 'voting' && !x.voted)) out.push({ key: 'v' + v.id, u: 2, icon: 'check', title: 'Głosowanie: ' + v.title, sub: 'oddaj tajny głos', go: () => app.goToVote(v) })
      for (const sv of mine.surveys.filter(x => x.status === 'open' && !x.answered)) out.push({ key: 's' + sv.id, u: sv.closes && daysTo(sv.closes) <= 2 ? 1 : 4, icon: 'list', title: 'Ankieta: ' + sv.title, sub: sv.closes ? 'odpowiedz do ' + app.shortDate(sv.closes) : 'czeka na Twoją odpowiedź', go: () => { app.openAnns(); app.annTab.value = 'survey'; app.surveyOpen.value = sv.id } })
      if (app.goalDue.value) out.push({ key: 'goal', u: 5, icon: 'money', title: 'Cele wsparcia: ' + app.monthName(app.goalDue.value.month).split(' ')[0], sub: 'podaj kwotę i rozdziel ' + app.goals.status.percent + '% do ' + app.monthEnd.value, go: () => app.openGoals() })
      if (app.canReview.value && app.reviewItems.value.length) out.push({ key: 'rev', u: 2, icon: 'megaphone', title: 'Do zatwierdzenia: ' + app.reviewItems.value.length, sub: 'zgłoszenia czekają na decyzję', go: () => document.querySelector('.kh-web .kh-review')?.scrollIntoView({ behavior: 'smooth', block: 'center' }) })
      return out.sort((a, b) => a.u - b.u)
    })
    // zaproszenia do służby (osobna karta nad listą) liczą się jako jedna ze spraw
    const forAll = ref(false)
    const forTop = computed(() => (invites.value ? 2 : 3))
    const forShown = computed(() => (forAll.value ? forYou.value : forYou.value.slice(0, forTop.value)))
    const focus = computed(() => !app.modOn('pray') ? null : mine.focus.find(f => f.scope === 'day') || mine.focus[0] || null)
    // trwający albo najbliższy (do 2 tygodni) czas postu i modlitwy
    const theme = computed(() => {
      const t = app.modOn('pray') && (mine.themes || []).find(x => x.ends >= today() && (x.starts <= today() || soon(x.starts)))
      if (!t) return null
      const n = new Set(t.signups.map(s => s.name)).size, on = t.starts <= today()
      return { title: t.title, sub: [on ? t.days[today()] || 'trwa do ' + app.shortDate(t.ends) : 'od ' + app.shortDate(t.starts), t.signups.some(s => s.mine) ? 'jesteś na liście' : n ? pl(n, 'zapisała się', 'zapisały się', 'zapisało się') + ' ' + n + ' ' + pl(n, 'osoba', 'osoby', 'osób') : 'zapisz się'].join(' · ') }
    })
    const nextAsb = computed(() => (app.modOn('asb') && (app.asbPubUpcoming.value || [])[0]) || null)
    // Nagranie kazania z niedzieli pokazanej w karcie „Ostatnia niedziela”: wśród ostatnich filmów kanału szukamy tego z tematem
    // kazania w tytule (transmisje z aplikacji Stream mają tytuł „temat | fragment | mówca”), a gdy go nie ma — transmisji
    // z tamtych dni z nazwiskiem mówcy albo fragmentem. Zaplanowane transmisje (0 wyświetleń) i inne filmy — pomijane.
    // Nic pewnego — bez przycisku (lepiej żaden niż zły film).
    const vids = ref([])
    watch(() => app.listen.value.youtube, async u => { vids.value = await channelVideos(u) }, { immediate: true })
    const recording = computed(() => {
      const d = hasThoughts.value ? app.lastSermon.value?.date : app.photos.value?.date
      if (!d) return ''
      const svc = app.services.value.find(x => x.date === d) || (app.lastSermon.value?.date === d ? app.lastSermon.value : null)
      return sermonRecording(svc || { date: d }, vids.value)
    })
    const streamLink = computed(() => app.listen.value.youtubeMore || app.listen.value.youtube || '')
    // ogłoszenia: lista albo karty (to samo ustawienie co w zakładce Ogłoszenia)
    const annMode = ref((() => { try { return localStorage.getItem('kns-ann-mode') === 'cards' ? 'cards' : 'list' } catch { return 'list' } })())
    watch(annMode, v => { try { localStorage.setItem('kns-ann-mode', v) } catch { /* bez zapamiętania */ } })
    const deckCards = computed(() => app.boardNews.value.map(a => ({ key: a.id, title: a.title, image: a.image || '', color: 'var(--accent)', tag: app.annIsNew(a) ? 'Nowe' : app.AUDIENCE[a.audience] || 'Ogłoszenie', sub: a.text || app.shortDate(a.date) })))
    const openCard = c => { const a = app.boardNews.value.find(x => x.id === c.key); if (a) app.openAnn(a) }
    // „Kazanie”: trwające nabożeństwo (albo to z pytaniami do kazania), a poza tym ostatnie
    const sermonService = computed(() => (app.countdown.value?.live && app.nextService.value) || app.notesService.value || app.lastSermon.value || null)
    // miesiąc w dopełniaczu („listopada”) do biletu
    // łuk tygodnia nad skałą (z logo): 7 punktów od poniedziałku do niedzieli; słońce stoi na dziś
    function sunArc(d) {
      const day = app.asDate(d), now = new Date(); now.setHours(0, 0, 0, 0); day.setHours(0, 0, 0, 0)
      const left = Math.round((day - now) / 864e5)
      const i = Math.max(0, Math.min(6, 6 - left))
      const a = Math.PI - i * Math.PI / 6, x = +(60 + 52 * Math.cos(a)).toFixed(1), y = +(62 - 52 * Math.sin(a)).toFixed(1)
      const label = left <= 0 ? 'Niedziela — dziś' : 'Do niedzieli ' + left + ' ' + (left === 1 ? 'dzień' : 'dni')
      return { i, x, y, path: 'M8 62 A52 52 0 0 1 ' + x + ' ' + y, label }
    }
    const monthOf = d => app.asDate(d).toLocaleDateString('pl', { day: 'numeric', month: 'long' }).replace(/^\d+\s*/, '')
    // powiększenie zdjęcia
    // lb — zdjęcie, do którego przechodzimy; shown — to, które już widać (zmienia się, gdy następne się wczyta,
    // więc pasek postępu nie wyprzedza zdjęcia); po otwarciu wszystkie wczytują się z wyprzedzeniem
    const lb = ref(null), shown = ref(0), lbPaused = ref(false)
    const pre = new Map()
    const preload = u => { if (!pre.has(u)) { const im = new Image(); im.decoding = 'async'; im.src = u; pre.set(u, im) } return pre.get(u) }
    const hasThoughts = computed(() => !!(app.lastSermon.value && app.thoughtList(app.lastSermon.value).length))
    const hasPhotos = computed(() => !!(app.heroIsPhoto.value && app.HERO_ART.value.length))
    const waitPhotos = computed(() => app.photosLoading.value && !hasPhotos.value) // puste kafelki, póki zdjęcia się wczytują
    // „Ostatnia niedziela” tylko wtedy, gdy zdjęcia są z ostatniej niedzieli (do dziś); starsze — „Ostatnie zdjęcia” z datą
    const photosTitle = computed(() => {
      const d = app.photos.value?.date, t = new Date(); t.setHours(12, 0, 0, 0); t.setDate(t.getDate() - t.getDay())
      const last = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0')
      return !d || d >= last ? 'Ostatnia niedziela' : 'Ostatnie zdjęcia'
    })
    // pionowe kafelki: tyle, ile mieści się bez ucinania ludzi (obok myśli z kazania miejsca jest mniej)
    const wide = matchMedia('(min-width: 900px)').matches
    const photoTiles = computed(() => (wide && !hasThoughts.value ? 5 : 3))
    // relacja: dalej co 5 s (koniec — zamknij), wstecz na pierwszym — zostaje; przytrzymanie wstrzymuje
    let lbTimer = 0
    function lbStep(d) {
      const n = app.HERO_ART.value.length, v = lb.value + d
      lb.value = v >= n ? null : Math.max(0, v)
    }
    const STORY_MS = 5000
    function lbArm() { clearTimeout(lbTimer); if (lb.value !== null && shown.value === lb.value && !lbPaused.value) lbTimer = window.setTimeout(() => lbStep(1), STORY_MS) }
    watch(lb, (v, old) => {
      if (v === null) {
        clearTimeout(lbTimer); document.body.classList.remove('locked')
        // odblokowanie strony telefon bierze za przewinięcie — górny pasek wraca (też po spóźnionym zdarzeniu przewinięcia)
        const show = () => document.body.classList.remove('hdr-hide')
        show(); setTimeout(show, 120); setTimeout(show, 400)
        return
      }
      if (old === null) { shown.value = v; app.HERO_ART.value.forEach(preload); setTimeout(() => document.querySelector('.hm-story')?.focus(), 0); document.body.classList.add('locked') }
      const im = preload(app.HERO_ART.value[v])
      const show = () => { if (lb.value !== v) return; shown.value = v; lbArm() }
      if (im.complete && im.naturalWidth) show()
      else { clearTimeout(lbTimer); im.decode().then(show, show) }
    })
    watch(lbPaused, lbArm)
    // przesuwanie palcem: zdjęcie idzie za palcem, sąsiednie wjeżdża z boku; dłuższe przytrzymanie tylko wstrzymuje
    const lbRow = computed(() => [shown.value - 1, shown.value, shown.value + 1].filter(i => app.HERO_ART.value[i]))
    const lbDx = ref(0), lbSliding = ref(false), SLIDE_MS = 220
    let press = null, dragged = false, held = false
    function lbDown(e) {
      if (lbSliding.value || e.target.closest('.hm-st-x')) return
      press = { x: e.clientX, at: performance.now() }; dragged = false; held = false; lbPaused.value = true
    }
    function lbMove(e) {
      if (!press) return
      const d = e.clientX - press.x
      if (!dragged && Math.abs(d) < 8) return
      dragged = true
      lbDx.value = shown.value === 0 && d > 0 ? d * 0.3 : d // przed pierwszym nic nie ma — lekki opór
    }
    function lbUp(e) {
      if (!press) return
      const d = e.clientX - press.x, ms = performance.now() - press.at, dir = d < 0 ? 1 : -1, width = window.innerWidth
      press = null; lbPaused.value = false; held = ms > 350
      if (!dragged) return
      const go = e.type === 'pointerup' && (Math.abs(d) > width * 0.22 || (Math.abs(d) > 30 && Math.abs(d) / ms > 0.5)) && !(shown.value === 0 && dir < 0)
      lbSliding.value = true; lbDx.value = go ? -dir * width : 0
      setTimeout(() => {
        lbSliding.value = false
        // sąsiednie zdjęcie już stoi na środku — staje się bieżącym od razu, także gdy jeszcze się wczytuje (inaczej wróciłoby na chwilę poprzednie)
        if (go && app.HERO_ART.value[shown.value + dir]) shown.value += dir
        if (go) lbStep(dir)
        lbDx.value = 0
      }, SLIDE_MS + 30)
    }
    // stuknięcie w pole wstecz/dalej; po przesunięciu albo przytrzymaniu przeglądarka też wysyła kliknięcie — ono nic nie robi
    const lbTap = d => { if (!dragged && !held) lbStep(d) }
    const toNotes = () => document.querySelector('.kh-web .sermon-notes, .kh-web .hm-last')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    // służby i cele do kolumny „Wspólnota” — gdyby pierwsze wczytanie (zaraz po zalogowaniu) wróciło puste
    onMounted(() => setTimeout(() => { if (app.api.enabled && app.ready.value) { if (!app.serve.list.length && !app.serve.busy) app.loadServe(); if (!app.goals.list.length && !app.goals.busy) app.loadGoals() } }, 2500))
    async function hideShown() { lbPaused.value = true; if (await app.hidePhoto(shown.value)) lb.value = null; lbPaused.value = false }
    return { ...app, hideShown, plainRich, sunArc, invites, ahead, aheadOn, forYou, forAll, forTop, forShown, focus, nextAsb, recording, streamLink, theme, lbRow, roleOn, annMode, deckCards, openCard, toNotes, sermonService, monthOf, lb, shown, lbStep, lbPaused, lbDx, lbSliding, lbDown, lbMove, lbUp, lbTap, photoTiles, hasThoughts, hasPhotos, waitPhotos, photosTitle }
  },
})
</script>

<template>
  <!-- Strona startowa (komputer i telefon): powitanie, skróty, myśli z kazania, „Dla Ciebie”, nabożeństwo i ponumerowane sekcje. -->
  <div class="kh kh-web">
    <div class="kh-hello hm-hello">
      <h1><span class="hm-dim">{{ greeting }}{{ firstName ? ',' : '' }}</span> {{ firstName || '' }}</h1>
      <!-- „Przed Tobą”: tylko to, co nie jest zerem, w jednej linijce zamiast podpisu — każda liczba prowadzi do swojego miejsca -->
      <p v-if="aheadOn.length" class="hm-ahead" aria-label="Przed Tobą">
        <button v-for="a in aheadOn" :key="a.key" :class="'a-' + a.key" @click="a.go()"><b>{{ a.n }}</b> {{ a.label }}<svg class="i"><use href="#chev"/></svg></button>
      </p>
      <p v-else>Oto co dzieje się w kościele.</p>
    </div>

    <!-- telefon: najczęstsze rzeczy pod kciukiem -->
    <nav class="hm-quick" aria-label="Skróty">
      <button v-if="sermonService" @click="open(sermonService)"><svg class="i"><use href="#book"/></svg>Kazanie</button>
      <button v-if="modOn('pray')" @click="openPray"><svg class="i"><use href="#heart"/></svg>Post i modlitwa</button>
      <button @click="openAnns"><svg class="i"><use href="#megaphone"/></svg>Ogłoszenia</button>
      <button v-if="modOn('serve')" @click="openServe('mine')"><svg class="i"><use href="#serve"/></svg>Grafik</button>
    </nav>

    <!-- 1. najbliższe nabożeństwo: przed (rola, skróty), w trakcie (transmisja, notatki) -->
    <section class="hm-sec">
      <h3 class="hw-h"><span class="hw-step">1</span>{{ countdown?.live ? 'Teraz' : 'Najbliższe nabożeństwo' }}</h3>
      <!-- Monolit + Wschód: wielka cyfra dnia, a pod nią pole koloru z kazaniem i łukiem tygodnia (słońce = dziś, koniec łuku = niedziela) -->
      <article v-if="nextService" class="mo-sun" :class="{ live: countdown?.live }">
        <div class="mo-day">
          <b class="mo-num">{{ asDate(nextService.date).getDate() }}</b>
          <span class="mo-month">{{ monthOf(nextService.date) }}<small><i v-if="countdown?.live" class="hm-dot"></i>{{ countdown?.live ? 'trwa teraz' : asDate(nextService.date).toLocaleDateString('pl', { weekday: 'long' }) + ' · ' + untilText }}</small></span>
        </div>
        <div class="mo-field">
          <div class="mo-top">
            <div class="mo-txt">
              <small>{{ [nextService.time || DEFAULT_TIME, nextService.place || DEFAULT_PLACE].join(' · ') }}</small>
              <h3>{{ nextService.sermonTitle || 'Nabożeństwo' }}</h3>
              <p v-if="nextService.passage || nextService.speaker">{{ [nextService.passage, nextService.speaker].filter(Boolean).join(' · ') }}</p>
            </div>
            <svg class="mo-arc" viewBox="-10 0 140 84" role="img" :aria-label="sunArc(nextService.date).label">
              <path d="M8 62 A52 52 0 0 1 112 62" class="mo-arc-track"></path>
              <path v-if="sunArc(nextService.date).i" :d="sunArc(nextService.date).path" class="mo-arc-done"></path>
              <circle :cx="sunArc(nextService.date).x" :cy="sunArc(nextService.date).y" r="9" class="mo-arc-sun"></circle>
              <circle cx="112" cy="62" r="4" class="mo-arc-end"></circle>
              <path d="M34 66 L56 38 L66 50 L74 44 L92 66 Z" class="mo-arc-rock"></path>
              <text v-if="sunArc(nextService.date).i" x="8" y="80" class="mo-arc-t">pn</text><text :x="sunArc(nextService.date).x" y="80" class="mo-arc-t b">{{ sunArc(nextService.date).i === 6 ? '' : 'dziś' }}</text><text x="112" y="80" class="mo-arc-t b">nd</text>
            </svg>
          </div>
          <p v-if="canEdit" class="mo-prep" :class="missing(nextService).length ? 'bad' : 'ok'">{{ missing(nextService).length ? 'Brakuje: ' + missing(nextService).join(', ') : 'Przygotowanie: komplet' }}</p>
          <div v-if="roleOn(nextService.date).length" class="mo-role"><svg class="i"><use href="#serve"/></svg><span>Twoja służba: <b>{{ roleOn(nextService.date).join(', ') }}</b></span></div>
          <div class="mo-acts">
            <a v-if="countdown?.live && streamLink" class="mo-btn" :href="streamLink" target="_blank" rel="noopener"><svg class="i"><use href="#play"/></svg>Oglądaj transmisję</a>
            <button v-if="countdown?.live && notesService" class="mo-btn ghost" @click="toNotes"><svg class="i"><use href="#book"/></svg>Notatki i pytania</button>
            <button class="mo-btn" :class="{ ghost: countdown?.live && streamLink }" @click="open(nextService)">{{ canEdit && missing(nextService).length ? 'Uzupełnij nabożeństwo' : 'Zobacz nabożeństwo' }}<svg class="i"><use href="#chev"/></svg></button>
          </div>
        </div>
      </article>
      <article v-else-if="canEdit" class="mo-sun">
        <div class="mo-day">
          <b class="mo-num">{{ asDate(planSunday).getDate() }}</b>
          <span class="mo-month">{{ monthOf(planSunday) }}<small>niedziela · jeszcze nie zaplanowane</small></span>
        </div>
        <div class="mo-field">
          <div class="mo-top">
            <div class="mo-txt">
              <small>{{ DEFAULT_TIME }} · {{ DEFAULT_PLACE }}</small>
              <h3>Następne nabożeństwo</h3>
              <p>Dodaj datę, kazanie i pieśni.</p>
            </div>
            <svg class="mo-arc" viewBox="-10 0 140 84" role="img" :aria-label="sunArc(planSunday).label">
              <path d="M8 62 A52 52 0 0 1 112 62" class="mo-arc-track"></path>
              <path v-if="sunArc(planSunday).i" :d="sunArc(planSunday).path" class="mo-arc-done"></path>
              <circle :cx="sunArc(planSunday).x" :cy="sunArc(planSunday).y" r="9" class="mo-arc-sun"></circle>
              <circle cx="112" cy="62" r="4" class="mo-arc-end"></circle>
              <path d="M34 66 L56 38 L66 50 L74 44 L92 66 Z" class="mo-arc-rock"></path>
              <text v-if="sunArc(planSunday).i" x="8" y="80" class="mo-arc-t">pn</text><text :x="sunArc(planSunday).x" y="80" class="mo-arc-t b">{{ sunArc(planSunday).i === 6 ? '' : 'dziś' }}</text><text x="112" y="80" class="mo-arc-t b">nd</text>
            </svg>
          </div>
          <div class="mo-acts"><button class="mo-btn" @click="create(planSunday)"><svg class="i"><use href="#plus"/></svg>Zaplanuj na {{ shortDate(planSunday) }}</button></div>
        </div>
      </article>
      <!-- bez zaplanowanego nabożeństwa (członek) -->
      <div v-else class="hm-none-svc">
        <b>Niedziela, {{ shortDate(planSunday) }}, {{ DEFAULT_TIME }}</b>
        <span>{{ DEFAULT_PLACE }} · szczegóły pojawią się wkrótce</span>
      </div>
    </section>

    <SermonNotes v-if="notesService" :service="notesService" />

    <!-- ostatnia niedziela: myśli z kazania (na samej górze, żeby każdy szybko je dostał) i mozaika zdjęć -->
    <section v-if="hasThoughts || hasPhotos || waitPhotos" class="kh-panel hm-last" :class="{ 'kh-thoughts': hasThoughts, 'has-ph': hasPhotos || waitPhotos }">
      <div class="hm-last-text">
        <div class="kh-panel-h"><h2>{{ hasThoughts ? 'Myśli z kazania' : photosTitle }}</h2><span class="kh-muted">{{ shortDate(hasThoughts ? lastSermon.date : photos?.date || '') }}</span><span class="kh-spacer"></span><button v-if="hasThoughts && canEdit" class="kh-link" @click="open(lastSermon)">Edytuj</button></div>
        <template v-if="hasThoughts">
          <p class="kh-th-sermon"><b>{{ lastSermon.sermonTitle || 'Kazanie' }}</b><template v-if="lastSermon.passage"> · {{ lastSermon.passage }}</template><template v-if="lastSermon.speaker"> · {{ lastSermon.speaker }}</template></p>
          <ul class="kh-th-list"><li v-for="(t, i) in thoughtList(lastSermon)" :key="i">{{ t }}</li></ul>
        </template>
        <a v-if="recording" class="hm-pill" :href="recording" target="_blank" rel="noopener"><svg class="i"><use href="#play"/></svg>Nagranie kazania</a>
      </div>
      <div v-if="hasPhotos" class="hm-mosaic" :style="{ '--n': Math.min(HERO_ART.length, photoTiles) }">
        <button v-for="(u, i) in HERO_ART.slice(0, photoTiles)" :key="u" class="hm-ph" :aria-label="'Zdjęcie ' + (i + 1) + ' z ' + HERO_ART.length" @click="lb = i">
          <img :src="u" alt="" loading="lazy">
          <span v-if="i === photoTiles - 1 && HERO_ART.length > photoTiles" class="hm-more">+{{ HERO_ART.length - photoTiles }}</span>
        </button>
      </div>
      <div v-else-if="waitPhotos" class="hm-mosaic" :style="{ '--n': Math.min(photosBefore, photoTiles) }" aria-hidden="true"><span v-for="n in Math.min(photosBefore, photoTiles)" :key="n" class="hm-ph"></span></div>
    </section>
    <!-- zdjęcia na cały ekran jak relacja: pasek postępu, same przechodzą dalej; przesunięcie palcem albo stuknięcie w lewą/prawą część — wstecz/dalej -->
    <div v-if="lb !== null" class="hm-story" role="dialog" aria-modal="true" aria-label="Zdjęcia z ostatniego nabożeństwa" tabindex="-1" @keydown.esc="lb = null" @keydown.left="lbStep(-1)" @keydown.right="lbStep(1)" @pointerdown="lbDown" @pointermove="lbMove" @pointerup="lbUp" @pointercancel="lbUp" @dragstart.prevent>
      <div class="hm-st-bars"><i v-for="(u, i) in HERO_ART" :key="u" :class="{ done: i < shown }"><b v-if="i === shown" :key="'b' + shown" :class="{ run: !lbPaused && shown === lb }"></b></i></div>
      <div class="hm-st-top"><b>{{ photosTitle }}</b><small v-if="photos?.date">{{ shortDate(photos.date) }}</small><button v-if="canManage" class="hm-st-hide" title="Zniknie ze Startu u wszystkich" @click.stop="hideShown" @pointerdown.stop><svg class="i"><use href="#eye"/></svg>Ukryj zdjęcie</button><button class="hm-st-x" aria-label="Zamknij" @click="lb = null"><svg class="i"><use href="#x"/></svg></button></div>
      <div class="hm-st-track" :class="{ sliding: lbSliding }" :style="{ transform: 'translate3d(' + lbDx + 'px, 0, 0)' }">
        <!-- jedna lista z kluczem: po przesunięciu ten sam, już narysowany obrazek zmienia miejsce (nowy element mignąłby pustką) -->
        <img v-for="i in lbRow" :key="HERO_ART[i]" :class="{ prev: i < shown, next: i > shown }" :src="HERO_ART[i]" alt="" decoding="sync" draggable="false">
      </div>
      <button class="hm-st-tap prev" aria-label="Poprzednie zdjęcie" @click="lbTap(-1)"></button>
      <button class="hm-st-tap next" aria-label="Następne zdjęcie" @click="lbTap(1)"></button>
    </div>

    <!-- 2. Dla Ciebie: to, co czeka właśnie na tę osobę — najpilniejsze, reszta po „Pokaż” -->
    <section v-if="api.enabled" class="hm-sec hm-for">
      <h3 class="hw-h"><span class="hw-step">2</span>Dla Ciebie<small v-if="forYou.length + invites">{{ forYou.length + invites }}</small></h3>
      <DutyInvites v-if="modOn('grafik')" compact />
      <div v-if="forYou.length" class="hm-for-list">
        <button v-for="it in forShown" :key="it.key" class="hm-for-it" @click="it.go()">
          <span class="hm-for-ic"><svg class="i"><use :href="'#' + it.icon"/></svg></span>
          <span class="hw-row-text"><b>{{ it.title }}</b><small>{{ it.sub }}</small></span>
          <svg class="i hw-arr"><use href="#chev"/></svg>
        </button>
      </div>
      <button v-if="forYou.length > forTop" class="hw-link" :aria-expanded="forAll" @click="forAll = !forAll">{{ forAll ? 'Pokaż mniej' : 'Pokaż wszystkie (' + forYou.length + ')' }}<svg class="i"><use :href="forAll ? '#up' : '#down'"/></svg></button>
      <p v-if="!forYou.length && !invites" class="hm-calm">Nic na Ciebie nie czeka. Dobrego tygodnia!</p>
    </section>

    <!-- komunikaty rady: baner -->
    <button v-for="a in importantAnns" :key="a.id" class="hw-banner" :class="{ fresh: annIsNew(a) }" @click="openAnn(a)">
      <span class="hw-banner-ic"><svg class="i"><use href="#megaphone"/></svg></span>
      <span class="hw-banner-text"><small>Komunikat rady zboru<em v-if="annIsNew(a)" class="kh-new">Nowe</em></small><b>{{ a.title }}</b><span>{{ plainRich(a.text) }}</span></span>
      <span class="hw-go">Czytaj<svg class="i"><use href="#chev"/></svg></span>
    </button>

    <!-- skład na najbliższą niedzielę: kto służy, z rolą i potwierdzeniem -->
    <SundayLineup v-if="api.enabled && modOn('grafik')" class="hm-sec" />

    <section v-if="reviewItems.length" class="kh-panel kh-review">
      <div class="kh-panel-h"><h2>{{ canReview ? 'Do zatwierdzenia' : 'Twoje zgłoszenia' }}</h2><span class="kh-muted">{{ canReview ? 'czekają na Twoją decyzję' : 'czekają na zatwierdzenie' }}</span></div>
      <div class="kh-anns">
        <button v-for="it in reviewItems" :key="it.kind + it.id" class="kh-ann" @click="it.kind === 'event' ? openEvent(it.ref) : openAnn(it.ref)">
          <span class="kh-ann-ic"><svg class="i"><use :href="it.kind === 'event' ? '#calendar' : '#megaphone'"/></svg></span>
          <span class="kh-ann-text"><b>{{ it.title }}</b><span>{{ it.sub }}</span></span>
          <small class="kh-wait">czeka</small>
        </button>
      </div>
    </section>

    <!-- 3–5: ogłoszenia, tydzień, wspólnota -->
    <div class="hw-cols">
      <section v-if="modOn('anns')" class="hw-col">
        <h3 class="hw-h"><span class="hw-step">3</span>Ogłoszenia<small v-if="newAnnCount" class="hm-new">{{ newAnnCount }} {{ newAnnCount === 1 ? 'nowe' : 'nowych' }}</small>
          <span class="hm-seg" role="group" aria-label="Widok ogłoszeń"><button :class="{ on: annMode === 'list' }" :aria-pressed="annMode === 'list'" title="Lista" @click="annMode = 'list'"><svg class="i"><use href="#list"/></svg></button><button :class="{ on: annMode === 'cards' }" :aria-pressed="annMode === 'cards'" title="Karty" @click="annMode = 'cards'"><svg class="i"><use href="#image"/></svg></button></span>
        </h3>
        <div v-if="annMode === 'cards' && boardNews.length" class="hm-deck"><CardDeck :cards="deckCards" label="Ogłoszenia" @open="openCard" /></div>
        <template v-else>
          <button v-for="a in boardNews.slice(0, 5)" :key="a.id" class="hw-row" :class="{ fresh: annIsNew(a) }" @click="openAnn(a)">
            <img v-if="a.image" class="hw-thumb" :src="a.image" alt="" loading="lazy"><span v-else class="hw-thumb hm-thumb"><svg class="i"><use :href="a.video ? '#play' : '#megaphone'"/></svg></span>
            <span class="hw-row-text"><b>{{ a.title }}</b><small>{{ shortDate(a.date) }}</small></span>
            <em v-if="annIsNew(a)" class="hm-new-tag">Nowe</em>
            <svg class="i hw-arr"><use href="#chev"/></svg>
          </button>
        </template>
        <p v-if="!boardNews.length" class="hw-none">Nie ma nowych ogłoszeń.</p>
        <button class="hw-link" @click="openAnns">Wszystkie ogłoszenia<template v-if="boardMore.n"> ({{ boardAll.length }})</template><svg class="i"><use href="#chev"/></svg></button>
      </section>
      <section v-if="modOn('cal')" class="hw-col">
        <h3 class="hw-h"><span class="hw-step">4</span>Ten tydzień<small>{{ weekRange }}</small></h3>
        <template v-for="d in weekDays" :key="d.date">
          <button v-for="it in d.items" :key="it.kind + it.id" class="hw-row hw-ev" :class="{ today: d.date === todayStr }" :style="{ '--c': typeOf(it.type).color }" @click="openItem(it)">
            <span class="hw-day"><small>{{ d.date === todayStr ? 'dziś' : d.wd }}</small><b>{{ d.n }}</b></span>
            <span class="hw-row-text"><b>{{ it.kind === 'service' ? 'Nabożeństwo' : it.title }}</b><small><i></i>{{ it.time || 'cały dzień' }} · {{ typeOf(it.type).name }}</small></span>
            <svg class="i hw-arr"><use href="#chev"/></svg>
          </button>
        </template>
        <p v-if="!weekDays.some(d => d.items.length)" class="hw-none">Spokojny tydzień, nic nie zaplanowano.</p>
        <div class="hw-links">
          <button class="hw-link" @click="openCalendar">Kalendarz<svg class="i"><use href="#chev"/></svg></button>
          <button v-if="canSubmit" class="hw-link" title="Organizujesz coś i chcesz zaprosić ludzi z kościoła? Wpisz to do kalendarza, wszyscy zobaczą zaproszenie." @click="inviteEvent"><svg class="i"><use href="#plus"/></svg>Zaproś na swoje wydarzenie</button>
        </div>
      </section>
      <section v-if="api.enabled && ['pray', 'goals', 'serve', 'asb'].some(modOn)" class="hw-col">
        <h3 class="hw-h"><span class="hw-step">5</span>Wspólnota</h3>
        <button v-if="focus" class="hm-focus" @click="openPray()">
          <small>{{ focus.scope === 'week' ? 'Modlitwa na ten tydzień' : 'Modlitwa na dziś' }}</small>
          <span>{{ focus.text }}</span>
        </button>
        <button v-if="theme" class="hw-row" @click="openPray()">
          <span class="hw-thumb"><svg class="i"><use href="#calendar"/></svg></span>
          <span class="hw-row-text"><b>{{ theme.title }}</b><small>{{ theme.sub }}</small></span>
          <svg class="i hw-arr"><use href="#chev"/></svg>
        </button>
        <button v-for="g in (modOn('goals') ? goals.list : []).filter(x => !x.closed).slice(0, 1)" :key="g.id" class="hw-row hw-goal" @click="openGoals(g.id)">
          <span class="hw-row-text"><b>{{ g.title }}</b><span class="hw-bar"><i :style="{ width: goalPct(g) + '%' }"></i></span><small>{{ zl(g.confirmed) }} z {{ zl(g.target) }} · {{ goalPct(g) }}%</small></span>
          <svg class="i hw-arr"><use href="#chev"/></svg>
        </button>
        <button v-for="m in (modOn('serve') ? seekingAll : []).slice(0, 2)" :key="m.id" class="hw-row" @click="openMinistry(m)">
          <span class="hw-thumb"><svg class="i"><use href="#serve"/></svg></span>
          <span class="hw-row-text"><b>{{ m.name }}</b><small>szuka chętnych{{ m.mine === 'active' ? ' · służysz tu' : m.mine === 'pending' ? ' · zgłoszono' : '' }}</small></span>
          <svg class="i hw-arr"><use href="#chev"/></svg>
        </button>
        <button v-if="nextAsb" class="hw-row" @click="openAsbMeeting(nextAsb.id)">
          <span class="hw-day"><small>ASB</small><b>{{ asDate(nextAsb.date).getDate() }}</b></span>
          <span class="hw-row-text"><b>{{ nextAsb.topic || 'Spotkanie ASB' }}</b><small>{{ [wd(nextAsb.date), nextAsb.time, nextAsb.place].filter(Boolean).join(' · ') }}</small></span>
          <svg class="i hw-arr"><use href="#chev"/></svg>
        </button>
        <div class="hw-links">
          <button v-if="modOn('goals')" class="hw-link" @click="openGoals()">Cele wsparcia<svg class="i"><use href="#chev"/></svg></button>
          <button v-if="modOn('serve')" class="hw-link" @click="openServe">Zaangażuj się<svg class="i"><use href="#chev"/></svg></button>
        </div>
      </section>
    </div>
  </div>

  <div class="phone-home">
  <div class="hello">
    <h1>{{ greeting }}{{ firstName ? ', ' + firstName : '' }}</h1>
    <p>Oto co dzieje się w kościele.</p>
  </div>
  <button v-if="goalDue" class="goal-banner" @click="openGoals()"><svg class="i"><use href="#money"/></svg><span><b>Cele wsparcia — {{ monthName(goalDue.month) }}</b><small>Podaj wpłaconą dziesięcinę i rozdziel {{ goals.status.percent }}% na cele — miesiąc zamknie się sam {{ monthEnd }}.</small></span><svg class="i chev"><use href="#chev"/></svg></button>
  <SermonNotes v-if="notesService" :service="notesService" />
  <section v-if="lastSermon && thoughtList(lastSermon).length" class="kh-panel kh-thoughts phone-thoughts">
    <div class="kh-panel-h"><h2>Myśli z kazania</h2><span class="kh-muted">{{ shortDate(lastSermon.date) }}</span><span class="kh-spacer"></span><button v-if="canEdit" class="kh-link" @click="open(lastSermon)">Edytuj</button></div>
    <p class="kh-th-sermon"><b>{{ lastSermon.sermonTitle || 'Kazanie' }}</b><template v-if="lastSermon.passage"> · {{ lastSermon.passage }}</template><template v-if="lastSermon.speaker"> — {{ lastSermon.speaker }}</template></p>
    <ul class="kh-th-list"><li v-for="(t, i) in thoughtList(lastSermon)" :key="i">{{ t }}</li></ul>
  </section>
  <section v-if="reviewItems.length" class="kh-panel kh-review phone-thoughts">
    <div class="kh-panel-h"><h2>{{ canReview ? 'Do zatwierdzenia' : 'Twoje zgłoszenia' }}</h2><span class="kh-muted">{{ canReview ? 'czekają na Twoją decyzję' : 'czekają na zatwierdzenie' }}</span></div>
    <div class="kh-anns">
      <button v-for="it in reviewItems" :key="it.kind + it.id" class="kh-ann" @click="it.kind === 'event' ? openEvent(it.ref) : openAnn(it.ref)">
        <span class="kh-ann-ic"><svg class="i"><use :href="it.kind === 'event' ? '#calendar' : '#megaphone'"/></svg></span>
        <span class="kh-ann-text"><b>{{ it.title }}</b><span>{{ it.sub }}</span></span>
        <small class="kh-wait">czeka</small>
      </button>
    </div>
  </section>

  <div class="start-top">
    <button v-if="nextService" class="hero" :class="{ live: countdown?.live }" @click="open(nextService)">
      <span class="hero-top">
        <span v-if="countdown?.live" class="cd-live"><i class="cd-dot"></i>W TRAKCIE</span>
        <span v-else class="hero-cd">Najbliższe nabożeństwo · {{ untilText }}</span>
      </span>
      <b class="hero-when">{{ pretty(nextService.date).replace(/ \d{4}$/, '').replace(/^./, c => c.toUpperCase()) }}, {{ nextService.time || DEFAULT_TIME }}</b>
      <span class="hero-place">{{ nextService.place || DEFAULT_PLACE }}</span>
      <span v-if="nextService.sermonTitle || nextService.passage" class="hero-sermon">{{ [nextService.sermonTitle, nextService.passage].filter(Boolean).join(' · ') }}<template v-if="nextService.speaker"> — {{ nextService.speaker }}</template></span>
      <span v-if="canEdit" class="chips">
        <span v-if="!missing(nextService).length" class="chip good"><svg class="i"><use href="#check"/></svg>Komplet</span>
        <span v-for="m in missing(nextService)" :key="m" class="chip"><svg class="i"><use href="#warn"/></svg>brak: {{ m }}</span>
      </span>
    </button>
    <div v-else-if="canEdit" class="hero empty-hero">
      <b>Nie ma zaplanowanego nabożeństwa</b>
      <span class="hero-place">Na niedzielę {{ pretty(planSunday).replace(/^niedziela, /, '') }} nic jeszcze nie ma.</span>
      <button class="primary" @click="create(planSunday)"><svg class="i"><use href="#plus"/></svg>Utwórz nabożeństwo</button>
    </div>

    <div v-if="importantAnns.length" class="notices" :class="{ single: importantAnns.length === 1 }" aria-label="Komunikaty rady zboru">
      <button v-for="a in importantAnns" :key="a.id" class="notice" @click="openAnn(a)">
        <img v-if="a.image" class="ann-img" :src="a.image" alt="" loading="lazy">
        <span class="notice-tag"><svg class="i"><use href="#megaphone"/></svg>Komunikat rady zboru<em v-if="annIsNew(a)" class="kh-new">Nowe</em><em v-if="a.video" class="kh-film">▶ Film</em></span>
        <b>{{ a.title }}</b>
        <span class="notice-text">{{ plainRich(a.text) }}</span>
      </button>
    </div>
  </div>

  <div class="start-panels">
    <section v-if="modOn('cal')" class="sp-week">
      <div class="section"><h2>Ten tydzień</h2><button class="ghost" @click="openCalendar">Kalendarz</button></div>
      <!-- telefon: lista -->
      <p v-if="!weekItems.length" class="note week-list-only">W najbliższych dniach nic nie zaplanowano.</p>
      <div v-else class="week week-list-only">
        <button v-for="it in weekItems" :key="it.kind + it.id" class="week-row" @click="openItem(it)">
          <span class="week-day" :class="{ today: it.date === todayStr }">{{ dayLabel(it.date) }}</span>
          <i class="week-dot" :style="{ background: typeOf(it.type).color }"></i>
          <span class="week-title">{{ it.title }}</span>
          <span class="week-time">{{ it.time }}</span>
        </button>
      </div>
      <div v-if="canSubmit" class="invite invite-week"><svg class="i"><use href="#users"/></svg><span><b>Zaproś kościół na swoje wydarzenie</b><small>Organizujesz coś i chcesz zaprosić ludzi z kościoła? Wpisz to do kalendarza — wszyscy zobaczą zaproszenie na stronie i w aplikacji.{{ canEdit || canReview ? '' : ' Zgłoszenie zatwierdza rada.' }}</small></span><button class="primary" @click="inviteEvent"><svg class="i"><use href="#plus"/></svg>{{ canEdit || canReview ? 'Dodaj wydarzenie' : 'Zgłoś wydarzenie' }}</button></div>
    </section>


    <section v-if="modOn('anns')" class="sp-news">
      <div class="section"><h2>Z newslettera</h2><button class="ghost" @click="openAnns">{{ canAnnounce ? 'Wszystkie / dodaj' : 'Wszystkie' }}</button></div>
      <p v-if="!homeAnns.length" class="note">Nie ma nowych ogłoszeń.</p>
      <div v-else class="news-grid">
        <button v-for="a in homeAnns" :key="a.id" class="news-card" @click="openAnn(a)">
          <img v-if="a.image" class="ann-img" :src="a.image" alt="" loading="lazy">
          <b><svg v-if="a.pinned" class="i kh-pin"><use href="#pin"/></svg>{{ a.title }}<em v-if="a.video" class="kh-film">▶ Film</em></b>
          <span>{{ plainRich(a.text) }}</span>
          <small>{{ shortDate(a.date) }}</small>
        </button>
      </div>
    </section>
  </div>
  </div>
</template>
<style scoped>
/* „Przed Tobą” w miejscu podpisu pod powitaniem: linijka małych pigułek (tylko niezerowe), nic nie przesuwa treści niżej */
.hm-ahead { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px !important; }
.hm-ahead button { display: inline-flex; align-items: center; gap: 5px; min-height: 30px !important; padding: 0 8px 0 12px !important; border: 0 !important; border-radius: 999px !important;
  background: var(--panel2) !important; color: var(--text) !important; font-size: 13.5px; font-weight: 500 !important; box-shadow: none !important; }
.hm-ahead b { font-weight: 700; font-variant-numeric: tabular-nums; }
.hm-ahead svg.i { width: 14px; height: 14px; color: var(--muted); }
.hm-ahead .a-inv { background: var(--accent) !important; color: #2a1906 !important; }
.hm-ahead .a-inv svg.i { color: #2a1906; }
@media (hover: hover) { .hm-ahead button:hover:not(:disabled) { background: var(--panel3) !important; } .hm-ahead .a-inv:hover:not(:disabled) { background: #f6b555 !important; } }
</style>
