<script lang="ts">
// @ts-nocheck — stan i działania wspólne (useApp)
import { computed, defineComponent, onMounted, reactive } from 'vue'
import { useApp } from '@/composables/useApp'

// Linki i wpłaty (Administracja): jedno miejsce na YouTube, Spotify, kanały KNS (WhatsApp, Facebook…) oraz BLIK i przelew.
// Z tych danych korzystają: strona /linki, „Więcej” → Kanały KNS, „Posłuchaj”, „Cele wsparcia”. Zapisuje tylko to, co zmienione.
export default defineComponent({
  setup() {
    const app = useApp()
    const st = reactive({ loaded: false, busy: false, error: '', listen: { youtube: '', youtubeMore: '', spotify: '' }, pay: { blik: '', account: '', name: '', title: '' }, links: [], was: {} })
    const snap = () => ({ listen: JSON.stringify(st.listen), pay: JSON.stringify(st.pay), links: JSON.stringify(st.links) })
    onMounted(async () => {
      try {
        const [l, p, k] = await Promise.all(['listen', 'support', 'linksLoad'].map(a => app.api.call(a)))
        for (const f in st.listen) st.listen[f] = l?.[f] || ''
        for (const f in st.pay) st.pay[f] = p?.[f] || ''
        st.links = (k || []).map(x => ({ name: x.name, url: x.url, note: x.note || '', pub: !!x.pub }))
        st.was = snap(); st.loaded = true
      } catch (e) { st.error = e.message }
    })
    const changed = computed(() => { const n = snap(); return ['listen', 'pay', 'links'].filter(k => n[k] !== st.was[k]) })
    const add = () => st.links.push({ name: '', url: '', note: '', pub: false })
    const move = (i, d) => { const l = st.links, j = i + d; if (j >= 0 && j < l.length) [l[i], l[j]] = [l[j], l[i]] }
    const whatsapp = u => /whatsapp\.com|wa\.me/i.test(u)
    const https = u => { u = u.trim(); return !u ? '' : /^https?:\/\//i.test(u) ? u.replace(/^http:/i, 'https:') : 'https://' + u }
    const ytBad = computed(() => st.listen.youtube && !app.youtubeEmbed(st.listen.youtube) && !/youtube\.com\/(@|c\/|user\/)/.test(st.listen.youtube))
    const spBad = computed(() => st.listen.spotify && !app.spotifyEmbed(st.listen.spotify))
    const digits = t => t.replace(/\D/g, '')
    const accLen = computed(() => digits(st.pay.account).length)
    const telBad = computed(() => st.pay.blik && !/^(48)?\d{9}$/.test(digits(st.pay.blik)))
    async function save() {
      st.busy = true; st.error = ''
      try {
        const c = changed.value
        if (c.includes('links')) {
          st.links = st.links.filter(l => l.name.trim() || l.url.trim()).map(l => ({ ...l, url: https(l.url) }))
          await app.api.call('linksSave', { items: st.links })
        }
        if (c.includes('listen')) { await app.api.call('setListen', { ...st.listen }); app.listen.value = { ...st.listen } }
        if (c.includes('pay')) { await app.api.call('setSupport', { ...st.pay }); app.support.value = { ...st.pay } }
        st.was = snap(); app.showToast('Zapisano.')
      } catch (e) { st.error = e.message } finally { st.busy = false }
    }
    const HUB = location.origin + '/linki'
    return { ...app, st, changed, add, move, whatsapp, ytBad, spBad, accLen, telBad, save, HUB }
  },
})
</script>

<template>
  <form v-if="st.loaded" class="lp" @submit.prevent="save">
    <p class="lp-lead">Kanały kościoła i dane do wpłat w jednym miejscu. Goście widzą je na <a :href="HUB" target="_blank" rel="noopener">stronie z linkami</a> (jej kod QR jest w „Kody QR”), członkowie w aplikacji.</p>

    <section>
      <h3>Kazania</h3>
      <label>YouTube — adres kanału <input v-model="st.listen.youtube" inputmode="url" placeholder="https://www.youtube.com/@…" autocomplete="off"></label>
      <p v-if="ytBad" class="lp-bad">To nie wygląda na link YouTube. Wklej adres kanału, film albo playlistę.</p>
      <label>Spotify — link do podcastu <input v-model="st.listen.spotify" inputmode="url" placeholder="https://open.spotify.com/show/…" autocomplete="off"></label>
      <p v-if="spBad" class="lp-bad">To nie wygląda na link Spotify (open.spotify.com/show/…).</p>
    </section>

    <section>
      <h3>Wpłaty</h3>
      <p class="lp-hint">Numer telefonu i konta widzi każdy, kto otworzy stronę z linkami. Puste pole znika ze strony.</p>
      <div class="lp-two">
        <label>Telefon do BLIK <input v-model="st.pay.blik" inputmode="tel" placeholder="np. 600 100 200" autocomplete="off"></label>
        <label>Odbiorca <input v-model="st.pay.name" placeholder="Kościół Na Skale" autocomplete="off"></label>
      </div>
      <p v-if="telBad" class="lp-bad">Numer telefonu powinien mieć 9 cyfr.</p>
      <label>Numer konta <input v-model="st.pay.account" inputmode="numeric" placeholder="26 cyfr" autocomplete="off"></label>
      <p v-if="st.pay.account && accLen !== 26" class="lp-bad">Numer konta powinien mieć 26 cyfr, teraz ma {{ accLen }}.</p>
      <label>Tytuł przelewu dla członków (w „Cele wsparcia”) <input v-model="st.pay.title" placeholder="Dziesięcina" autocomplete="off"></label>
      <p class="lp-hint">Na publicznej stronie tytuł to zawsze „Darowizna”.</p>
    </section>

    <section class="lp-wide">
      <div class="lp-h"><h3>Pozostałe linki</h3><button type="button" class="small" :disabled="st.links.length >= 30" @click="add"><svg class="i"><use href="#plus"/></svg>Dodaj link</button></div>
      <p class="lp-hint">Grupy WhatsApp, Facebook, Instagram, mapa dojazdu. Publiczne są na stronie z linkami, pozostałe widzą tylko członkowie w „Więcej”.</p>
      <div v-for="(l, i) in st.links" :key="i" class="lp-link">
        <div class="lp-two"><input v-model="l.name" maxlength="60" placeholder="Nazwa, np. Facebook" :aria-label="'Nazwa linku ' + (i + 1)" autocomplete="off"><input v-model="l.url" maxlength="500" inputmode="url" placeholder="https://…" :aria-label="'Adres linku ' + (i + 1)" autocomplete="off"></div>
        <input v-model="l.note" maxlength="120" placeholder="Opis (opcjonalnie)" :aria-label="'Opis linku ' + (i + 1)" autocomplete="off">
        <div class="lp-la">
          <label class="lp-pub"><input v-model="l.pub" type="checkbox"> Publiczny</label>
          <button type="button" class="icon" aria-label="Wyżej" :disabled="i === 0" @click="move(i, -1)"><svg class="i"><use href="#up"/></svg></button>
          <button type="button" class="icon" aria-label="Niżej" :disabled="i === st.links.length - 1" @click="move(i, 1)"><svg class="i"><use href="#down"/></svg></button>
          <button type="button" class="icon" aria-label="Usuń link" @click="st.links.splice(i, 1)"><svg class="i"><use href="#trash"/></svg></button>
        </div>
        <p v-if="l.pub && whatsapp(l.url)" class="lp-bad">Każdy, kto otworzy stronę z linkami, będzie mógł dołączyć do tej grupy.</p>
      </div>
    </section>

    <div class="lp-save lp-wide">
      <p v-if="st.error" class="error" role="alert">{{ st.error }}</p>
      <button class="primary" :disabled="st.busy || !changed.length">{{ st.busy ? 'Zapisuję…' : changed.length ? 'Zapisz zmiany' : 'Zapisane' }}</button>
    </div>
  </form>
  <p v-else-if="st.error" class="error" role="alert">{{ st.error }}</p>
  <p v-else class="note">Wczytuję…</p>
</template>

<style scoped>
.lp { display: grid; gap: 12px; align-items: start; }
.lp-lead { margin: 0 0 2px; max-width: 72ch; color: var(--muted); line-height: 1.5; }
.lp-lead a { color: var(--accent-text); }
.lp section { display: grid; gap: 12px; padding: 16px; border-radius: 20px; background: var(--panel); min-width: 0; }
.lp h3 { margin: 0; font-size: 17px; }
.lp label { margin: 0; display: grid; gap: 4px; color: var(--muted); font-size: 13px; min-width: 0; }
.lp input:not([type=checkbox]) { width: 100%; margin: 0; color: var(--text); }
.lp-two { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.lp-hint { margin: -4px 0 0; color: var(--muted); font-size: 13.5px; line-height: 1.45; max-width: 70ch; }
.lp-bad { margin: -6px 0 0; color: var(--bad-text); font-size: 13.5px; }
.lp-h { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.lp-link { display: grid; gap: 8px; padding: 12px; border-radius: 14px; background: var(--panel2); }
.lp-link .lp-two { gap: 8px; }
.lp-la { display: flex; align-items: center; gap: 6px; }
.lp .lp-pub { display: flex; align-items: center; gap: 10px; margin-right: auto; min-height: 40px; color: var(--text); font-size: 15px; }
.lp-pub input { width: 20px; height: 20px; min-height: 0; margin: 0; }
.lp-la .icon { width: 40px !important; min-height: 40px !important; padding: 0 !important; }
.lp-link .lp-bad { margin: 0; }
.lp-save { padding: 4px 0; }
.lp-save .error { margin: 0 0 8px; }
@media (min-width: 1000px) { .lp { grid-template-columns: 1fr 1fr; } .lp-lead, .lp-wide { grid-column: 1 / -1; } }
@media (max-width: 560px) { .lp-two { grid-template-columns: 1fr; } .lp-save button { width: 100%; } }
</style>
