<script lang="ts">
// @ts-nocheck — stan i działania wspólne (useApp)
import { computed, defineComponent, onMounted, reactive, ref } from 'vue'
import { useApp } from '@/composables/useApp'
import { ask } from '@/utils/ask'
import { cached, remember } from '@/utils/viewCache'

// Kody QR: dowolny link + jak długo ma działać. Bez terminu — w kodzie jest wprost docelowy link. Z terminem — kod prowadzi
// przez krótki adres …/q/<kod>, dlatego po terminie przestaje działać, a link i termin można zmienić bez drukowania. Wyżej stały kod do strony ze wszystkimi linkami (/linki).
const LIVES = [['', 'Bez terminu'], ['1', '1 dzień'], ['7', '7 dni'], ['30', '30 dni'], ['365', 'Rok'], ['date', 'Do dnia…']]
const isoDay = d => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10) }
const fmt = d => new Date(d).toLocaleString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const short = u => String(u).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')
const slug = t => String(t || 'link').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'link'
export default defineComponent({
  setup() {
    const app = useApp()
    const who = () => app.me.value?.email
    const st = reactive({ list: cached('qr', who()) || [], loaded: !!cached('qr', who()), busy: false, error: '', open: '', png: {} })
    const blank = () => ({ id: '', name: '', url: '', life: '', day: isoDay(Date.now() + 7 * 864e5), was: null })
    const form = ref(null)
    // Android otwiera linki z adresu zainstalowanej aplikacji w aplikacji, zamiast przejść do celu — dlatego kody z terminem prowadzą przez drugi adres tej samej strony
    // (część skanerów nie rozpoznaje „--” jako linku i prosi o dodatkowe dotknięcie, więc używamy go tylko tam, gdzie trzeba)
    const BASE = location.hostname === 'kns-nabo.netlify.app' ? 'https://main--kns-nabo.netlify.app' : location.origin
    const direct = q => !q.expires
    const linkOf = q => (direct(q) ? q.url : BASE + '/q/' + q.id)
    const HUB = location.origin + '/linki'
    async function load() {
      try { st.list = (await app.api.call('qrList')) || []; st.loaded = true; remember('qr', who(), st.list) } catch (e) { st.error = e.message; st.loaded = true }
    }
    async function draw(key, url) { if (st.png[key]) return; try { await app.loadQrLib(); st.png[key] = app.qrPng(url) } catch (e) { st.error = e.message } }
    onMounted(() => { load(); draw('hub', HUB) })
    const over = q => !!q.expires && new Date(q.expires) <= new Date()
    const state = q => (over(q) ? 'Wygasł ' + fmt(q.expires) : q.expires ? 'Działa do ' + fmt(q.expires) : 'Bez terminu')
    function toggle(q) { st.open = st.open === q.id ? '' : q.id; if (st.open) draw(q.id, linkOf(q)) }
    function edit(q) {
      st.error = ''
      form.value = q ? { id: q.id, name: q.name, url: q.url, life: q.expires ? 'keep' : '', day: isoDay(q.expires || Date.now() + 7 * 864e5), was: q.expires } : blank()
    }
    const until = computed(() => {
      const f = form.value
      if (!f || !f.life) return null
      if (f.life === 'keep') return f.was
      if (f.life === 'date') return f.day ? new Date(f.day + 'T23:59:59').toISOString() : undefined
      return new Date(Date.now() + +f.life * 864e5).toISOString()
    })
    async function save() {
      const f = form.value
      let url = f.url.trim()
      if (url && !/^[a-z][a-z\d+.-]*:/i.test(url)) url = 'https://' + url
      if (until.value === undefined) { st.error = 'Wybierz dzień.'; return }
      st.busy = true; st.error = ''
      try {
        const id = await app.api.call('qrSave', { id: f.id, name: f.name.trim() || short(url).slice(0, 60), url, expires: until.value })
        form.value = null; st.open = id; await load(); delete st.png[id]
        const q = st.list.find(x => x.id === id); if (q) draw(id, linkOf(q))
      } catch (e) { st.error = e.message } finally { st.busy = false }
    }
    async function remove(q) {
      if (!(await ask(direct(q) ? 'Kod „' + q.name + '” zniknie z listy. Wydrukowany kod z linkiem wpisanym wprost będzie dalej działał.' : 'Kod „' + q.name + '” przestanie działać także tam, gdzie jest już wydrukowany. Tego nie da się cofnąć.', { title: 'Usunąć kod?', ok: 'Usuń', danger: true }))) return
      try { await app.api.call('qrDelete', { id: q.id }); st.open = ''; await load() } catch (e) { st.error = e.message }
    }
    async function copy(url) { try { await navigator.clipboard.writeText(url); app.showToast('Skopiowano link') } catch { prompt('Skopiuj link:', url) } }
    return { ...app, st, form, LIVES, HUB, linkOf, direct, over, state, toggle, edit, save, remove, copy, short, slug, until, fmt, today: isoDay(Date.now()) }
  },
})
</script>

<template>
  <p v-if="st.error" class="error" role="alert">{{ st.error }}</p>

  <form v-if="form" class="qc-form card" @submit.prevent="save">
    <h2>{{ form.id ? 'Zmień kod' : 'Nowy kod QR' }}</h2>
    <label>Link <input v-model="form.url" type="text" inputmode="url" maxlength="1500" placeholder="https://…" autocomplete="off" required></label>
    <label>Nazwa (dla Ciebie) <input v-model="form.name" maxlength="80" placeholder="np. Zapisy na obóz" autocomplete="off"></label>
    <fieldset>
      <legend>Jak długo ma działać</legend>
      <div class="qc-lives">
        <button v-if="form.was" type="button" :class="{ on: form.life === 'keep' }" :aria-pressed="form.life === 'keep'" @click="form.life = 'keep'">Bez zmian</button>
        <button v-for="[v, n] in LIVES" :key="v" type="button" :class="{ on: form.life === v }" :aria-pressed="form.life === v" @click="form.life = v">{{ n }}</button>
      </div>
      <input v-if="form.life === 'date'" v-model="form.day" type="date" :min="today" aria-label="Ostatni dzień działania" required>
      <p class="qc-until">{{ until ? 'Kod będzie działał do ' + fmt(until) + '. Prowadzi przez adres kościoła, więc link zmienisz bez drukowania nowego kodu.' : 'Kod prowadzi od razu do tego linku. Po wydrukowaniu nie da się go zmienić ani wyłączyć.' }}</p>
    </fieldset>
    <div class="row">
      <button class="primary" :disabled="st.busy || !form.url.trim()">{{ st.busy ? 'Zapisuję…' : form.id ? 'Zapisz' : 'Utwórz kod' }}</button>
      <button type="button" class="ghost" @click="form = null; st.error = ''">Anuluj</button>
    </div>
  </form>

  <template v-else>
    <div class="qc-bar">
      <p>Wpisz link, wybierz, jak długo ma działać, i pobierz kod na plakat, slajd albo transmisję.</p>
      <button class="primary" @click="edit(null)"><svg class="i"><use href="#plus"/></svg>Nowy kod</button>
    </div>

    <section class="qc-hub">
      <img v-if="st.png.hub" :src="st.png.hub" alt="Kod QR do strony z linkami">
      <div>
        <h2>Wszystkie nasze linki</h2>
        <p>Jeden stały kod do strony z przyciskami, BLIK-iem i danymi do przelewu. </p>
        <div class="qc-acts">
          <a v-if="st.png.hub" class="button primary" :href="st.png.hub" download="qr-linki-kns.png"><svg class="i"><use href="#download"/></svg>Pobierz PNG</a>
          <a class="button" :href="HUB" target="_blank" rel="noopener"><svg class="i"><use href="#link"/></svg>Otwórz</a>
          <button @click="copy(HUB)">Kopiuj link</button>
          <button v-if="canManage" @click="openLinksAdmin">Zmień linki i dane do wpłat</button>
        </div>
      </div>
    </section>

    <h2 class="qc-h">{{ canManage ? 'Kody do linków' : 'Moje kody' }}</h2>
    <p v-if="st.loaded && !st.list.length" class="qc-empty">Nie ma jeszcze żadnego kodu.</p>
    <article v-for="q in st.list" :key="q.id" class="qc-card" :class="{ over: over(q) }">
      <button class="qc-top" :aria-expanded="st.open === q.id" @click="toggle(q)">
        <span><b>{{ q.name || short(q.url) }}</b><small>{{ state(q) }} {{ direct(q) ? '' : '· otwarty ' + q.opens + '×' }}{{ q.mine ? '' : ' · ' + (q.author || 'konto usunięte') }}</small></span>
        <svg class="i qc-chev"><use href="#chev"/></svg>
      </button>
      <div v-if="st.open === q.id" class="qc-body">
        <img v-if="st.png[q.id]" :src="st.png[q.id]" :alt="'Kod QR: ' + q.name">
        <div>
          <p class="qc-url">{{ short(linkOf(q)) }}</p>
          <p class="qc-to">{{ direct(q) ? 'Kod prowadzi od razu do tego linku.' : 'prowadzi do ' + short(q.url) }}</p>
          <div class="qc-acts">
            <a v-if="st.png[q.id]" class="button primary" :href="st.png[q.id]" :download="'qr-' + slug(q.name) + '.png'"><svg class="i"><use href="#download"/></svg>Pobierz PNG</a>
            <button @click="copy(linkOf(q))">Kopiuj link</button>
            <button @click="edit(q)">{{ over(q) ? 'Przedłuż' : 'Zmień' }}</button>
            <button class="ghost qc-del" @click="remove(q)">Usuń</button>
          </div>
        </div>
      </div>
    </article>
  </template>
</template>

<style scoped>
.qc-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
.qc-bar p { margin: 0; flex: 1 1 240px; color: var(--muted); }
.qc-hub { display: flex; gap: 16px; align-items: center; padding: 16px; border-radius: 18px; background: var(--panel); }
.qc-hub img, .qc-body img { flex: none; width: 132px; height: 132px; border-radius: 12px; background: #fff; }
.qc-hub h2 { margin: 0 0 4px; font-size: 18px; }
.qc-hub p { margin: 0 0 12px; color: var(--muted); font-size: 14px; line-height: 1.45; }
.qc-hub > div, .qc-body > div { flex: 1; min-width: 0; }
.qc-acts { display: flex; flex-wrap: wrap; gap: 8px; }
.qc-acts a { display: inline-flex; align-items: center; gap: 8px; }
.qc-acts a:not(.primary) { color: inherit; }
.qc-h { margin: 22px 0 8px; font-size: 16px; }
.qc-empty { color: var(--muted); }
.qc-card { margin-bottom: 8px; border-radius: 18px; background: var(--panel); overflow: hidden; }
.qc-card.over .qc-top b { color: var(--muted); }
.qc-top { display: flex !important; align-items: center; justify-content: flex-start !important; gap: 12px; width: 100%; min-height: 0 !important; padding: 13px 16px !important; border: 0 !important; border-radius: 0 !important; background: none !important; text-align: left; white-space: normal !important; }
.qc-top span { flex: 1; min-width: 0; }
.qc-top b { display: block; font-size: 16px; overflow-wrap: anywhere; }
.qc-top small { color: var(--muted); font-size: 13px; }
.qc-chev { flex: none; transition: transform .15s; }
.qc-top[aria-expanded=true] .qc-chev { transform: rotate(90deg); }
.qc-body { display: flex; gap: 16px; align-items: center; padding: 2px 16px 16px; }
.qc-url { margin: 0; font-weight: 700; overflow-wrap: anywhere; }
.qc-to { margin: 2px 0 12px; color: var(--muted); font-size: 13px; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.qc-del { color: var(--bad-text) !important; }
.qc-form { display: grid !important; gap: 14px; padding: 16px !important; max-width: 620px; }
.qc-form h2 { margin: 0; font-size: 18px; }
.qc-form label { margin: 0; display: grid; gap: 4px; color: var(--muted); font-size: 13px; }
.qc-form input { width: 100%; color: var(--text); }
.qc-form fieldset { margin: 0; padding: 0; border: 0; display: grid; gap: 8px; min-width: 0; }
.qc-form legend { padding: 0; margin-bottom: 6px; color: var(--muted); font-size: 13px; }
.qc-form fieldset input { max-width: 220px; }
.qc-lives { display: flex; flex-wrap: wrap; gap: 8px; }
.qc-lives .on { background: var(--accent) !important; color: #2a1906 !important; }
.qc-until { margin: 0; font-size: 14px; }
@media (max-width: 520px) { .qc-hub, .qc-body { flex-direction: column; align-items: flex-start; } .qc-hub img, .qc-body img { width: 168px; height: 168px; } }
</style>
