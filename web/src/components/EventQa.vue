<script lang="ts">
// @ts-nocheck — stan i działania wspólne (useApp)
import { computed, defineComponent, reactive, watch } from 'vue'
import { useApp } from '@/composables/useApp'
import PersonSearch from '@/components/PersonSearch.vue'
import { ask } from '@/utils/ask'
import { validity } from '@/utils/validity'

// Pytania (Q&A) do dowolnego wydarzenia (dodaje twórca albo osoba z prawem edycji; otwarte do 30 dni po wydarzeniu,
// potem archiwum — tylko do odczytu, po roku znikają): włączenie, link i kod QR dla słuchaczy (bez konta), moderatorzy
// wybrani przez twórcę, otwarcie strony pytań (moderacja dla uprawnionych). Baza: supabase/pytania.sql.
export default defineComponent({
  components: { PersonSearch },
  props: { ev: { type: Object, required: true } },
  setup(props) {
    const app = useApp()
    const st = reactive({ info: null, loaded: false, busy: false, error: '', qr: '', copied: false, mods: false })
    const link = computed(() => (st.info ? location.origin + '/pytania?t=' + st.info.token : ''))
    const canSetup = computed(() => app.eventEditable.value || !!props.ev.mine)
    async function load() {
      st.loaded = false; st.info = null; st.qr = ''
      try { st.info = await app.api.call('qaInfo', { id: props.ev.id }); st.error = '' } catch (e) { st.error = e.message || String(e) } finally { st.loaded = true }
      if (st.info?.manage) { try { await app.loadQrLib(); st.qr = app.qrPng(link.value) } catch { /* bez kodu QR — zostaje link */ } }
    }
    watch(() => props.ev.id, load, { immediate: true })
    async function setup(open = true, mods = null) {
      st.busy = true; st.error = ''
      try { await app.api.call('qaSetup', { id: props.ev.id, open, mods }); await load() } catch (e) { st.error = e.message || String(e) } finally { st.busy = false }
    }
    async function remove() {
      if (!(await ask('Pytania i łapki znikną, a kod QR przestanie działać.', { title: 'Wyłączyć pytania?', ok: 'Wyłącz', danger: true }))) return
      st.busy = true; st.error = ''
      try { await app.api.call('qaRemove', { id: props.ev.id }); await load() } catch (e) { st.error = e.message || String(e) } finally { st.busy = false }
    }
    const valid = computed(() => validity(st.info?.expires, st.info?.purge))
    const modIds = computed(() => (st.info?.moderators || []).map(p => p.id))
    const addMod = p => setup(st.info.open, [...modIds.value, p.id])
    const delMod = id => setup(st.info.open, modIds.value.filter(x => x !== id))
    const loadDir = () => { if (!app.directory.value.length) app.api.call('directory').then(r => { app.directory.value = r.people || [] }, () => {}) }
    async function copy(u) { try { await navigator.clipboard.writeText(typeof u === 'string' ? u : link.value); st.copied = true; setTimeout(() => { st.copied = false }, 1800) } catch { st.error = 'Nie udało się skopiować — zaznacz link ręcznie.' } }
    // pobranie wszystkich pytań (Word / tekst / CSV) — z podziałem na odpowiedziane i bez odpowiedzi (public/qa-export.js)
    async function download(kind) {
      st.error = ''
      try {
        const d = await app.api.call('qaExport', { token: st.info.token })
        const m = await import(/* @vite-ignore */ location.origin + '/qa-export.js')
        m.qaDownload({ ...d, title: d?.title || props.ev.title }, kind)
      } catch (e) { st.error = 'Nie udało się pobrać pytań: ' + (e.message || e) }
    }
    return { st, link, canSetup, download, setup, remove, valid, addMod, delMod, modIds, loadDir, copy, directory: app.directory }
  },
})
</script>

<template>
  <button v-if="st.loaded && !st.info && canSetup" type="button" class="songsbtn qa-add" :disabled="st.busy" @click="setup(true)"><svg class="i"><use href="#chat"/></svg><span>Dodaj pytania od słuchaczy (Q&amp;A)<small>Link i kod QR — pytania bez konta, łapki w górę, moderacja. Znikają same po wydarzeniu.</small></span><svg class="i chev"><use href="#plus"/></svg></button>
  <p v-if="st.error && !st.info" class="error">{{ st.error }}</p>
  <section v-if="st.loaded && st.info" class="qa-card">
    <div class="qa-head">
      <span class="qa-ic"><svg class="i"><use href="#chat"/></svg></span>
      <div><b>Pytania od słuchaczy</b><small v-if="st.info">{{ st.info.count }} {{ st.info.count === 1 ? 'pytanie' : 'pytań' }}<template v-if="st.info.answered"> · {{ st.info.answered }} z odpowiedzią</template> · {{ st.info.archived ? 'archiwum' : st.info.open ? 'można zadawać' : 'zamknięte' }}</small><small v-else>Q&amp;A — każdy z linkiem albo kodem QR zadaje pytanie i daje łapkę w górę innym</small></div>
    </div>
    <p v-if="valid.text" class="qa-valid" :class="{ arch: valid.archived }"><svg class="i"><use href="#clock"/></svg>{{ valid.text }}</p>
    <p v-if="st.error" class="error">{{ st.error }}</p>

    <template v-if="st.info">
      <div class="qa-btns">
        <a class="button primary" :href="link" target="_blank" rel="noopener"><svg class="i"><use href="#chat"/></svg>{{ st.info.archived ? 'Zobacz pytania' : st.info.manage ? 'Otwórz i moderuj' : 'Zadaj pytanie' }}</a>
        <button @click="copy"><svg class="i"><use href="#link"/></svg>{{ st.copied ? 'Skopiowano' : 'Kopiuj link' }}</button>
      </div>
      <template v-if="st.info.manage && !st.info.archived">
        <div class="qa-share">
          <img v-if="st.qr" :src="st.qr" alt="Kod QR do pytań" class="qa-qr">
          <div>
            <small>Pokaż kod na ekranie albo wydrukuj — działa bez konta i bez aplikacji.</small>
            <code>{{ link }}</code>
            <a v-if="st.qr" class="button" :href="st.qr" download="qr-pytania.png"><svg class="i"><use href="#download"/></svg>Kod QR (PNG)</a>
            <small><b>Na rzutnik:</b> na stronie pytań „Poproś o ekran pytań” albo „Na ekran” przy pytaniu — komputer z rzutnikiem dostanie prośbę, a gdy ją przyjmie, kolejne pytania pokazujesz już sam z telefonu. Tło ekranu wybierzesz na stronie pytań. Można też ręcznie dodać w rzutniku „Strona internetowa” z adresem:</small>
            <code>{{ link }}&amp;ekran=1</code>
            <button type="button" class="button" @click="copy(link + '&ekran=1')"><svg class="i"><use href="#link"/></svg>Kopiuj adres ekranu</button>
          </div>
        </div>
        <div class="qa-mods">
          <small>Moderatorzy <span class="muted">— oprócz Ciebie i osób z prawem edycji; moderują na stronie pytań po zalogowaniu</span></small>
          <div class="qa-chips">
            <span v-for="p in st.info.moderators" :key="p.id" class="ev-person">{{ p.name }}<button type="button" :aria-label="'Usuń moderatora ' + p.name" :disabled="st.busy" @click="delMod(p.id)"><svg class="i"><use href="#x"/></svg></button></span>
            <span v-if="!st.info.moderators.length" class="muted">nikt dodatkowo</span>
          </div>
          <PersonSearch :people="directory" :exclude="modIds" placeholder="Dodaj moderatora…" label="Dodaj moderatora" @focus="loadDir" @pick="addMod" />
        </div>
        <div class="qa-foot">
          <button :disabled="st.busy" @click="setup(!st.info.open)">{{ st.info.open ? 'Zamknij zadawanie pytań' : 'Otwórz ponownie' }}</button>
          <button class="danger" :disabled="st.busy" @click="remove"><svg class="i"><use href="#trash"/></svg>Wyłącz pytania</button>
        </div>
      </template>
      <div v-if="st.info.manage && st.info.count" class="qa-exp">
        <small>Pobierz pytania <span class="muted">— odpowiedziane i bez odpowiedzi osobno</span></small>
        <div><button type="button" @click="download('docx')"><svg class="i"><use href="#download"/></svg>Word</button><button type="button" @click="download('txt')">Tekst</button><button type="button" @click="download('csv')">Excel (CSV)</button></div>
      </div>
      <div v-if="st.info.manage && st.info.archived" class="qa-foot">
        <button class="danger" :disabled="st.busy" @click="remove"><svg class="i"><use href="#trash"/></svg>Usuń z archiwum teraz</button>
      </div>
    </template>
  </section>
</template>

<style scoped>
.qa-exp { display: flex; flex-direction: column; gap: 6px; }
.qa-exp div { display: flex; flex-wrap: wrap; gap: 6px; }
.qa-exp button { display: inline-flex; align-items: center; gap: 6px; }
.qa-card { display: flex; flex-direction: column; gap: 12px; margin: 16px 0; padding: 16px; border-radius: 18px; border: 1px solid var(--line); background: var(--panel); }
.qa-head { display: flex; gap: 12px; align-items: center; }
.qa-head > div { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.qa-head b { font-size: 16px; }
.qa-head small { color: var(--muted); font-size: 13px; }
.qa-ic { flex: none; display: grid; place-items: center; width: 40px; height: 40px; border-radius: 12px; background: color-mix(in srgb, #f2c94c 22%, transparent); color: var(--text); }
.qa-ic .i { width: 20px; height: 20px; }
.qa-btns { display: flex; gap: 8px; flex-wrap: wrap; }
.qa-btns > * { flex: 1 1 160px; display: inline-flex; align-items: center; justify-content: center; gap: 8px; text-decoration: none; }
.qa-share { display: flex; gap: 14px; align-items: center; flex-wrap: wrap; padding: 12px; border-radius: 14px; background: var(--panel2); }
.qa-share > div { flex: 1 1 200px; min-width: 0; display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
.qa-share small { color: var(--muted); font-size: 13px; }
.qa-share code { font-size: 12.5px; word-break: break-all; }
.qa-share .button { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 12px; font-size: 13px; text-decoration: none; }
.qa-qr { flex: none; width: 120px; height: 120px; border-radius: 10px; background: #fff; }
.qa-mods { display: flex; flex-direction: column; gap: 8px; }
.qa-mods > small { font-size: 13px; font-weight: 600; }
.qa-mods .muted { font-weight: 400; }
.qa-chips { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; font-size: 13px; }
.qa-foot { display: flex; gap: 8px; flex-wrap: wrap; }
.qa-card .note { margin: 0; }
.qa-valid { display: flex; align-items: center; gap: 8px; margin: 0; padding: 8px 12px; border-radius: 12px; background: var(--panel2); font-size: 13.5px; }
.qa-valid .i { flex: none; width: 16px; height: 16px; }
.qa-valid.arch { color: var(--muted); }
.qa-add { margin: 12px 0; }
.qa-add span { display: flex; flex-direction: column; gap: 2px; text-align: left; }
.qa-add small { color: var(--muted); font-size: 12.5px; font-weight: 400; }
</style>
