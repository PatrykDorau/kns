<script lang="ts">
// @ts-nocheck — szablon przeniesiony z App.vue; stan i działania wspólne (useApp)
import { computed, defineComponent, reactive, ref, watch } from 'vue'
import { useApp } from '@/composables/useApp'

// MoreView
const TAB_IDS = ['home', 'cal', 'serve'] // są w dolnym pasku
// rodzaj kanału po adresie — ikona i podpis
const KIND = url => (/whatsapp\.com|wa\.me/i.test(url) ? 'WhatsApp' : /facebook\.com|fb\.com|fb\.me/i.test(url) ? 'Facebook' : /instagram\.com/i.test(url) ? 'Instagram' : /youtube\.com|youtu\.be/i.test(url) ? 'YouTube' : /spotify\.com/i.test(url) ? 'Spotify' : 'Strona')
const ICON = { WhatsApp: 'mail', Facebook: 'users', Instagram: 'image', YouTube: 'play', Spotify: 'music', Strona: 'globe' }
export default defineComponent({
  setup() {
    const app = useApp()
    // Kanały KNS (np. grupy WhatsApp) — tylko linki dla członków; publiczne są na stronie /linki, tu ich nie powtarzamy
    const ln = reactive({ list: [] })
    async function loadLinks() { try { ln.list = (await app.api.call('linksLoad') || []).filter(l => !l.pub) } catch { ln.list = [] } }
    watch(() => app.ready.value && app.api.enabled, on => { if (on) loadLinks() }, { immediate: true })
    const openLink = l => window.open(l.url, '_blank', 'noopener')
    // szukanie części aplikacji (bez polskich znaków też) i ostatnio używane; tylko to, do czego ta osoba ma dostęp
    const q = ref('')
    const plain = s => String(s).toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    const items = computed(() => app.sideNav.value.flatMap(g => g.items))
    const found = computed(() => { const x = plain(q.value.trim()); return x ? items.value.filter(it => plain(it.name).includes(x)) : [] })
    const recent = computed(() => app.navLast.value.map(id => items.value.find(it => it.id === id && !TAB_IDS.includes(id))).filter(Boolean))
    const blocks = computed(() => q.value.trim()
      ? [{ title: 'Znalezione', items: found.value }]
      : [...(recent.value.length ? [{ title: 'Ostatnio używane', items: recent.value }] : []), ...app.sideNav.value.map(g => ({ title: g.title, items: g.items.filter(it => !TAB_IDS.includes(it.id)) }))].map(g => (g.title ? g : { ...g, title: 'Podstawowe' })).filter(g => g.items.length))
    return { ...app, ln, openLink, KIND, ICON, q, found, blocks }
  },
})
</script>

<template>
  <!-- ja: imię jako duży nagłówek (Monolit), stuknięcie — mój profil -->
  <button v-if="api.enabled && me" class="mo-me" @click="openProfile"><span><b>{{ (me.name || me.email || '').split(' ')[0] }}</b><small>{{ [myRanks, me.grupa].filter(Boolean).join(' · ') || 'Uzupełnij profil' }}</small></span><span class="mo-me-go">Profil</span></button>
  <div class="ann-search mo-search"><svg class="i"><use href="#search"/></svg><input v-model="q" type="search" placeholder="Szukaj w aplikacji, np. pieśni" aria-label="Szukaj części aplikacji" autocomplete="off"></div>
  <!-- kanały KNS: z aplikacji do grup WhatsApp, na Facebooka i stronę — tylko dla zalogowanych -->
  <template v-if="!q.trim() && api.enabled && ln.list.length">
    <div class="more-sec ln-h"><h2 class="more-sec">Kanały KNS</h2><button v-if="canManage" class="ghost" title="Linki dla członków, np. do grup WhatsApp" @click="openLinksAdmin"><svg class="i"><use href="#pencil"/></svg>Zmień</button></div>
    <nav class="more-list ln-field" aria-label="Kanały KNS">
      <button v-for="l in ln.list" :key="l.id" @click="openLink(l)"><svg class="i"><use :href="'#' + ICON[KIND(l.url)]"/></svg><span>{{ l.name }}<small class="ln-note">{{ [KIND(l.url), l.note].filter(Boolean).join(' · ') }}</small></span><small></small><svg class="i chev"><use href="#link"/></svg></button>
    </nav>
  </template>
  <!-- te same grupy i pozycje co w bocznym pasku na komputerze (bez tych z dolnego paska) -->
  <template v-for="grp in blocks" :key="grp.title">
    <h2 v-if="grp.title" class="more-sec">{{ grp.title }}</h2>
    <nav v-if="grp.items.length" class="more-list" :aria-label="grp.title || 'Więcej'">
      <button v-for="it in grp.items" :key="it.id" @click="navFromMore(it.id)"><svg class="i"><use :href="'#' + it.icon"/></svg><span>{{ it.name }}</span><small v-if="it.badge" class="count-pill">{{ it.badge }}</small><small v-else></small><svg class="i chev"><use href="#chev"/></svg></button>
    </nav>
    <p v-else class="note">Nie ma nic takiego. Spróbuj krótszego słowa.</p>
  </template>
  <template v-if="!q.trim()">
  <h2 class="more-sec">Inne</h2>
  <nav class="more-list" aria-label="Inne">
    <button v-if="api.enabled && modOn('bugs') && (canManage || !(modules.navOff || []).includes('bugs'))" @click="reportBug"><svg class="i"><use href="#alert"/></svg><span>Zgłoś błąd albo pomysł</span><small></small><svg class="i chev"><use href="#chev"/></svg></button>
    <button class="theme-btn" @click="toggleTheme"><svg class="i"><use :href="theme === 'dark' ? '#sun' : '#moon'"/></svg><span>{{ theme === 'dark' ? 'Tryb jasny' : 'Tryb ciemny' }}</span><small></small><svg class="i chev"><use href="#chev"/></svg></button>
  </nav>
  <div v-if="desktop" class="getapp more-getapp">
    <img src="icon-192.png" alt="">
    <span class="ga-text"><b>Aplikacja na komputer — dla służby technicznej</b><small>{{ desktopApp.error || 'Rzutnik, stream i organizacja nabożeństw · Windows' + (desktopApp.version ? ' · wersja ' + desktopApp.version : '') + (desktopApp.size ? ' · ' + desktopApp.size + ', ' + desktopApp.installed : '') }}</small></span>
    <a v-if="desktopApp.url" class="button primary" :href="desktopApp.url"><svg class="i"><use href="#download"/></svg>Pobierz</a>
  </div>
  <div v-if="push.supported && !api.enabled" class="push-card" :class="{ on: push.on }">
    <div class="pc-head">
      <span class="pc-icon"><svg class="i"><use href="#bell"/></svg></span>
      <div class="pc-text">
        <b>{{ push.on ? 'Powiadomienia włączone' : 'Powiadomienia o brakach' }}</b>
        <p v-if="push.on">Dostaniesz powiadomienie, gdy na najbliższą niedzielę czegoś brakuje.</p>
        <p v-else-if="push.otherBrowser">Ta przeglądarka ({{ push.otherBrowser }}) nie obsługuje powiadomień. Otwórz stronę w <b>Chrome</b> i zainstaluj aplikację stamtąd (menu ⋮ → „Zainstaluj aplikację”).</p>
        <p v-else-if="push.needsInstall">Na iPhonie najpierw zainstaluj aplikację (przycisk „Pobierz” wyżej) i otwórz ją z ekranu głównego.</p>
        <p v-else-if="push.denied">Powiadomienia są zablokowane w ustawieniach telefonu dla tej strony — odblokuj je tam i spróbuj ponownie.</p>
        <p v-else>Przypomnienie, gdy na niedzielę czegoś brakuje. Dzień i godzinę wybierzesz po włączeniu.</p>
      </div>
    </div>
    <div v-if="push.on" class="pc-when">
      <span class="pc-label">Kiedy przypominać</span>
      <div class="pc-row">
        <UiSelect v-model="push.day" compact label="Dzień przypomnienia" :disabled="push.busy" :options="DAYS.map((name, i) => ({ value: i, label: name }))" @change="saveSchedule" />
        <span>o</span>
        <UiSelect v-model="push.hour" compact label="Godzina przypomnienia" :disabled="push.busy" :options="HOURS.map(h => ({ value: h, label: h + ':00' }))" @change="saveSchedule" />
      </div>
      <small v-if="push.saved" class="pc-saved">Zapisano ✓</small>
    </div>
    <p v-if="push.error" class="pc-error">{{ push.error }}</p>
    <p v-else-if="push.slow" class="pc-slow">{{ push.slow }}</p>
    <div v-if="push.on" class="pc-actions two">
      <button :disabled="push.busy" title="Wysyła powiadomienie na ten telefon, żeby zobaczyć, jak wygląda" @click="testPush">{{ push.busy ? 'Wysyłam…' : 'Wyślij próbne powiadomienie' }}</button>
      <button :disabled="push.busy" @click="disablePush">Wyłącz</button>
    </div>
    <div v-else-if="push.otherBrowser" class="pc-actions"><a class="button primary" :href="chromeLink">Otwórz w Chrome</a></div>
    <div v-else-if="!push.needsInstall" class="pc-actions"><button class="primary" :disabled="push.busy" @click="enablePush">{{ push.busy ? 'Włączam…' : 'Włącz powiadomienia' }}</button></div>
  </div>
  </template>
  <button v-if="(realManage || viewAs) && !q.trim()" class="songsbtn" @click="setViewAs(!viewAs)"><svg class="i"><use href="#eye"/></svg>{{ viewAs ? 'Wróć do widoku administratora' : 'Zobacz aplikację jako członek' }}<svg class="i chev"><use href="#chev"/></svg></button>
  <div class="account">
    <svg class="i"><use href="#user"/></svg><span>{{ me?.email || drive.account() || 'Zalogowano' }}<template v-if="myRanks"> · <span class="roles">{{ myRanks }}</span></template></span>
    <button v-if="!drive.demo" class="ghost" @click="logout"><svg class="i"><use href="#logout"/></svg>Wyloguj</button>
    <small class="acc-ver">wersja {{ version }}</small>
  </div>
</template>

<style scoped>
.mo-search { margin: 0 0 14px; }
.ln-h { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0; }
.ln-h h2 { margin: 0; }
.ln-h .ghost { min-height: 36px; padding: 4px 10px; font-size: 14px; }
.ln-note { display: block; color: var(--muted); font-size: 13px !important; }
</style>
