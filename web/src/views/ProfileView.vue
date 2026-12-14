<script lang="ts">
// @ts-nocheck — szablon przeniesiony z App.vue; stan i działania wspólne (useApp)
import { computed, defineComponent } from 'vue'
import { useApp } from '@/composables/useApp'

// Mój profil w czterech częściach: moje dane, w kościele (grupka i służby), powiadomienia, aplikacja.
export default defineComponent({
  setup() {
    const app = useApp()
    const mine = computed(() => app.serve.list.filter(m => m.mine || m.leader))
    const state = m => (m.leader ? 'lider' : m.mine === 'active' ? 'służysz' : 'czeka na akceptację lidera')
    return { ...app, mine, state }
  },
})
</script>

<template>
  <div class="pf-head">
    <span class="kh-av">{{ initials({ name: profile.name, email: me?.email || '' }) }}</span>
    <span><b>{{ me?.name || 'Uzupełnij imię i nazwisko' }}</b><small>{{ myRanks || 'Członek' }}</small><small>{{ me?.email }}</small></span>
  </div>

  <div class="pf-grid">
    <div class="pf-col">
      <section>
        <h2>Moje dane</h2>
        <form class="pf-form" @submit.prevent="saveProfile">
          <label for="pfName">Imię i nazwisko</label>
          <input id="pfName" v-model="profile.name" :class="{ invalid: !profile.name.trim() }" autocomplete="name">
          <small v-if="needsName" class="pf-warn">Wpisz imię i nazwisko, żeby liderzy wiedzieli, kto się zgłasza.</small>
          <template v-if="!modOn('grupki')">
            <label for="pfGroup">Grupka domowa</label>
            <input id="pfGroup" v-model="profile.grupa" list="pf-groups" placeholder="np. Grupka Wilda" autocomplete="off">
            <datalist id="pf-groups"><option v-for="g in groupNames" :key="g" :value="g"></option></datalist>
          </template>
          <button v-if="profileDirty || busy" class="primary" :disabled="busy || !profile.name.trim()">{{ busy ? 'Zapisuję…' : 'Zapisz' }}</button>
          <small v-else-if="status" class="pf-ok" role="status">{{ status }}</small>
        </form>
      </section>

      <section v-if="modOn('serve') || modOn('grupki')">
        <h2>W kościele</h2>
        <nav class="pf-rows" aria-label="W kościele">
          <button v-if="modOn('grupki')" @click="openPage('grupki')"><svg class="i"><use href="#church"/></svg><span><b>{{ me?.grupa || 'Nie masz jeszcze grupki' }}</b><small>{{ me?.grupa ? 'Twoja grupka domowa' : 'Zobacz grupki domowe i wybierz swoją' }}</small></span><svg class="i chev"><use href="#chev"/></svg></button>
          <template v-if="modOn('serve')">
            <button v-for="m in mine" :key="m.id" @click="m.mine === 'pending' ? openMinistry(m) : openServe('mine')"><svg class="i"><use href="#users"/></svg><span><b>{{ m.name }}</b><small>{{ state(m) }}</small></span><svg class="i chev"><use href="#chev"/></svg></button>
            <button @click="openServe"><svg class="i"><use href="#serve"/></svg><span><b>{{ mine.length ? 'Zgłoś się do kolejnej służby' : 'Zgłoś się do służby' }}</b><small v-if="!serve.busy && !mine.length">Nie należysz jeszcze do żadnej</small></span><svg class="i chev"><use href="#chev"/></svg></button>
          </template>
        </nav>
      </section>
    </div>

    <div class="pf-col">
      <section>
        <h2>Powiadomienia</h2>
        <div v-if="push.supported" class="pf-item">
          <div class="pf-ih">
            <span><b>Na tym urządzeniu</b>
              <small v-if="push.on">Przychodzi tu wszystko z dzwonka.</small>
              <small v-else-if="push.otherBrowser">Ta przeglądarka ({{ push.otherBrowser }}) ich nie obsługuje. Otwórz stronę w Chrome i zainstaluj aplikację stamtąd (menu ⋮ → „Zainstaluj aplikację”).</small>
              <small v-else-if="push.needsInstall">Na iPhonie najpierw zainstaluj aplikację (przycisk „Pobierz”) i otwórz ją z ekranu głównego.</small>
              <small v-else-if="push.denied">Zablokowane w ustawieniach telefonu dla tej strony. Odblokuj je tam i spróbuj ponownie.</small>
              <small v-else>Teraz widzisz je tylko w dzwonku, po otwarciu aplikacji.</small>
            </span>
            <a v-if="!push.on && push.otherBrowser" class="button small" :href="chromeLink">Otwórz w Chrome</a>
            <button v-else-if="push.on || !push.needsInstall" type="button" class="switch" :class="{ on: push.on }" role="switch" :aria-checked="!!push.on" aria-label="Powiadomienia na tym urządzeniu" :disabled="push.busy" @click="push.on ? disablePush() : enablePush()"></button>
          </div>
          <div v-if="push.on && isOrganizer" class="pf-when">
            <span>Przypomnij o brakach na niedzielę</span>
            <div>
              <UiSelect v-model="push.day" compact label="Dzień przypomnienia" :disabled="push.busy" :options="DAYS.map((name, i) => ({ value: i, label: name }))" @change="saveSchedule" />
              <span>o</span>
              <UiSelect v-model="push.hour" compact label="Godzina przypomnienia" :disabled="push.busy" :options="HOURS.map(h => ({ value: h, label: h + ':00' }))" @change="saveSchedule" />
            </div>
            <small v-if="push.saved" class="pf-ok">Zapisano</small>
          </div>
          <p v-if="push.error" class="pc-error">{{ push.error }}</p>
          <p v-else-if="push.slow" class="pc-slow">{{ push.slow }}</p>
          <button v-if="push.on" type="button" class="pf-try" :disabled="push.busy" @click="testPush">{{ push.busy ? 'Wysyłam…' : 'Wyślij próbne powiadomienie' }}</button>
        </div>
        <div v-else class="pf-item"><div class="pf-ih"><span><b>Na telefonie</b><small>Włączysz je na telefonie: otwórz tam tę stronę i wejdź w Mój profil.</small></span></div></div>
        <div v-if="api.enabled && me?.status === 'active'" class="pf-item">
          <div class="pf-ih">
            <span><b>Newsletter e-mail</b><small>Co czwartek: kalendarz na dwa tygodnie i ogłoszenia.</small></span>
            <button type="button" class="switch" :class="{ on: me.newsletter }" role="switch" :aria-checked="!!me.newsletter" aria-label="Newsletter e-mail" :disabled="newsBusy" @click="toggleNewsletter"></button>
          </div>
          <button type="button" class="pf-try" :disabled="mailTest.busy" @click="testNewsletter">{{ mailTest.busy ? 'Wysyłam…' : 'Wyślij próbny e-mail' }}</button>
          <small v-if="mailTest.text" :class="mailTest.bad ? 'pc-error' : 'pf-ok'">{{ mailTest.text }}</small>
        </div>
      </section>

      <section>
        <h2>Aplikacja</h2>
        <nav class="pf-rows" aria-label="Aplikacja">
          <button v-if="canInstall" @click="install"><svg class="i"><use href="#download"/></svg><span><b>Zainstaluj aplikację</b></span></button>
          <button @click="toggleTheme"><svg class="i"><use :href="theme === 'dark' ? '#sun' : '#moon'"/></svg><span><b>{{ theme === 'dark' ? 'Włącz tryb jasny' : 'Włącz tryb ciemny' }}</b></span></button>
          <template v-if="modOn('bugs')">
            <button @click="reportBug"><svg class="i"><use href="#plus"/></svg><span><b>Zgłoś błąd albo pomysł</b></span></button>
            <button @click="openBugs"><svg class="i"><use href="#alert"/></svg><span><b>{{ canManage ? 'Zgłoszenia (backlog)' : 'Moje zgłoszenia' }}</b></span><svg class="i chev"><use href="#chev"/></svg></button>
          </template>
          <button v-if="!drive.demo" @click="logout"><svg class="i"><use href="#logout"/></svg><span><b>Wyloguj</b></span></button>
        </nav>
        <small class="pf-ver">wersja {{ version }}</small>
      </section>
    </div>
  </div>
</template>

<style scoped>
.pf-head { display: flex; align-items: center; gap: 16px; margin: 6px 0 20px; }
.pf-head .kh-av { flex: none; width: 64px; height: 64px; font-size: 22px; }
.pf-head > span:last-child { display: flex; flex-direction: column; min-width: 0; }
.pf-head b { font-size: 24px; line-height: 1.2; letter-spacing: -.02em; overflow-wrap: anywhere; }
.pf-head small { color: var(--muted); font-size: 14px; overflow-wrap: anywhere; }
.pf-grid, .pf-col { display: grid; gap: 22px; align-content: start; min-width: 0; }
.pf-col h2 { margin: 0 0 8px; font-size: 16px; }
.pf-form, .pf-item { padding: 14px 16px; border-radius: 18px; background: var(--panel); }
.pf-form { display: grid; gap: 6px; }
.pf-form label { margin: 0; color: var(--muted); font-size: 13px; }
.pf-form label:not(:first-child) { margin-top: 8px; }
.pf-form input { width: 100%; margin: 0; }
.pf-form button { justify-self: start; margin-top: 6px; }
.pf-ok { color: var(--ok-text); font-size: 13px; }
.pf-warn { color: var(--bad-text); font-size: 13px; }
.pf-item + .pf-item { margin-top: 8px; }
.pf-ih { display: flex; align-items: center; justify-content: space-between; gap: 14px; }
.pf-ih > span { min-width: 0; }
.pf-ih b { display: block; font-size: 15px; }
.pf-ih small { display: block; margin-top: 2px; color: var(--muted); font-size: 13.5px; line-height: 1.4; }
.pf-ih :is(.switch, .button) { flex: none; }
.pf-when { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 12px; font-size: 14px; }
.pf-when > span { flex: 1 1 180px; }
.pf-when > div { display: flex; align-items: center; gap: 8px; }
.pf-try { min-height: 36px !important; margin: 8px 0 0 -2px; padding: 4px 2px !important; border: 0 !important; background: none !important; color: var(--accent-text) !important; font-size: 14px; font-weight: 600; }
.pf-rows { overflow: hidden; border-radius: 18px; background: var(--panel); }
.pf-rows button { display: flex !important; align-items: center; justify-content: flex-start !important; gap: 14px; width: 100%; min-height: 54px !important; padding: 10px 16px !important; border: 0 !important; border-radius: 0 !important; background: none !important; color: var(--text) !important; text-align: left; white-space: normal !important; }
.pf-rows button:focus-visible { outline-offset: -3px; }
@media (hover: hover) { .pf-rows button:hover { background: var(--panel2) !important; } }
.pf-rows > button > svg:first-child { flex: none; color: var(--muted); }
.pf-rows span { flex: 1; min-width: 0; }
.pf-rows b { display: block; font-size: 15px; font-weight: 600; overflow-wrap: anywhere; }
.pf-rows small { color: var(--muted); font-size: 13.5px; }
.pf-rows .chev { flex: none; width: 16px; height: 16px; color: var(--muted); }
.pf-ver { display: block; margin: 10px 2px 0; color: var(--muted); font-size: 12.5px; }
@media (min-width: 1000px) { .pf-grid { grid-template-columns: 1fr 1fr; } }
</style>
