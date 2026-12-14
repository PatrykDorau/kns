<script lang="ts">
// @ts-nocheck — stan i działania wspólne (useApp)
import { computed, defineComponent, onMounted, reactive } from 'vue'
import { useApp } from '@/composables/useApp'
import { ask } from '@/utils/ask'

// Intencje (strona „Post i modlitwa”): jedna lista i jeden przycisk „Dodaj intencję”. Widzą ją wszyscy członkowie albo tylko
// prowadzący (pastor, rada, administrator) — wybiera autor. Prowadzący może wyróżnić intencję na górze: na dziś albo na ten
// tydzień. „Modlę się” liczy modlących się (modlitwa.sql).
const blank = () => ({ text: '', sign: true, who: 'all', pin: '' })
const pr = reactive({ focus: [], list: [], leader: false, loaded: false, busy: false, error: '', form: null, more: 0 })
export default defineComponent({
  setup() {
    const app = useApp()
    async function load() {
      try {
        const [r, f] = await Promise.all([app.api.call('prayers'), app.api.call('prayerFocus').catch(() => [])])
        pr.list = r?.list || []; pr.leader = !!r?.leader; pr.focus = f || []; pr.error = ''
      }
      catch (e) { pr.error = e.message || String(e) } finally { pr.loaded = true }
    }
    onMounted(() => { pr.more = 0; load() })
    const run = async (fn, msg = '') => {
      pr.busy = true
      try { await fn(); await load(); if (msg) app.showToast(msg); return true } catch (e) { pr.error = e.message || String(e); return false } finally { pr.busy = false }
    }
    const name = computed(() => app.me.value?.name || '')
    const add = (f = {}) => { pr.error = ''; pr.form = { ...blank(), ...f } }
    async function send() {
      const f = pr.form
      const ok = f.pin ? await run(() => app.api.call('prayerFocusSet', { scope: f.pin, text: f.text }), 'Intencja jest na górze strony.')
        : await run(() => app.api.call('prayerAdd', { text: f.text, name: f.sign ? name.value : '', share: f.who === 'all' }), 'Dodano intencję.')
      if (ok) pr.form = null
    }
    const pray = q => run(() => app.api.call('prayerPray', { id: q.id }))
    const setStatus = (q, st) => run(() => app.api.call('prayerStatus', { id: q.id, status: st }), st === 'shown' ? 'Intencję widzą wszyscy.' : st === 'done' ? 'Intencja zakończona.' : 'Intencję widzą tylko prowadzący.')
    const remove = async q => { if (await ask('Tego nie da się cofnąć.', { title: 'Usunąć intencję?', ok: 'Usuń', danger: true })) run(() => app.api.call('prayerRemove', { id: q.id }), 'Usunięto.') }
    const removeFocus = async f => { if (await ask('Zniknie z góry strony dla wszystkich.', { title: 'Usunąć intencję?', ok: 'Usuń', danger: true })) run(() => app.api.call('prayerFocusRemove', { id: f.id })) }
    const until = d => new Date(String(d).slice(0, 10) + 'T12:00').toLocaleDateString('pl', { weekday: 'long', day: 'numeric', month: 'long' })
    const ago = t => new Date(t).toLocaleDateString('pl', { day: 'numeric', month: 'short' })
    // pod intencją: kto, kiedy, a dla autora i prowadzących — kto ją widzi
    const line = q => [q.name || 'bez podpisu', pr.leader && q.from && q.from !== q.name ? 'konto: ' + q.from : '', pr.leader && q.contact ? 'kontakt: ' + q.contact : '', ago(q.created),
      q.status === 'done' ? 'zakończona' : q.status !== 'shown' ? 'widzą tylko prowadzący' : ''].filter(Boolean).join(' · ')
    return { ...app, pr, name, add, send, pray, setStatus, remove, removeFocus, until, line }
  },
})
</script>

<template>
  <section class="pi">
    <div class="pi-h"><h2>Intencje</h2><button v-if="!pr.form" class="primary" @click="add()"><svg class="i"><use href="#plus"/></svg>Dodaj intencję</button></div>

    <form v-if="pr.form" class="pi-form" @submit.prevent="send">
      <textarea v-model="pr.form.text" rows="4" :maxlength="1500" placeholder="O co się modlimy?" aria-label="Intencja"></textarea>
      <label v-if="pr.leader">Gdzie <select v-model="pr.form.pin" class="field"><option value="">Na liście</option><option value="day">Na górze — modlitwa na dziś</option><option value="week">Na górze — modlitwa na ten tydzień</option></select></label>
      <template v-if="!pr.form.pin">
        <label>Kto zobaczy <select v-model="pr.form.who" class="field"><option value="all">Wszyscy w kościele</option><option value="lead">Tylko pastor i rada</option></select></label>
        <label class="pi-check"><input v-model="pr.form.sign" type="checkbox"> Podpisz mnie<template v-if="name"> ({{ name }})</template></label>
        <small v-if="!pr.form.sign">Pastor i rada zobaczą, z czyjego konta jest ta intencja.</small>
      </template>
      <p v-if="pr.error" class="error">{{ pr.error }}</p>
      <div class="pi-acts"><button class="primary" :disabled="pr.busy || pr.form.text.trim().length < 3">{{ pr.busy ? 'Zapisuję…' : 'Dodaj' }}</button><button type="button" class="ghost" :disabled="pr.busy" @click="pr.form = null">Anuluj</button></div>
    </form>
    <p v-else-if="pr.error" class="error">{{ pr.error }}</p>

    <!-- wyróżnione: na dziś / na ten tydzień -->
    <article v-for="f in pr.focus" :key="'f' + f.id" class="pi-top">
      <small>{{ f.scope === 'day' ? 'Modlitwa na dziś' : 'Modlitwa na ten tydzień' }}</small>
      <p>{{ f.text }}</p>
      <div class="pi-foot"><small>{{ f.author }}{{ f.scope === 'week' ? ' · do ' + until(f.ends) : '' }}</small>
        <template v-if="pr.leader"><button class="icon" aria-label="Zmień" @click="add({ pin: f.scope, text: f.text })"><svg class="i"><use href="#pencil"/></svg></button><button class="icon" aria-label="Usuń" @click="removeFocus(f)"><svg class="i"><use href="#trash"/></svg></button></template></div>
    </article>

    <div v-if="!pr.loaded" class="skel-list" aria-busy="true" aria-label="Wczytywanie"><div v-for="n in 3" :key="n" class="skel skel-row"></div></div>
    <p v-else-if="!pr.list.length && !pr.focus.length && !pr.form" class="pi-none">Nie ma jeszcze intencji. Dodaj pierwszą.</p>
    <ul v-if="pr.list.length">
      <li v-for="q in pr.list" :key="q.id" :class="{ old: q.status === 'done' }">
        <p>{{ q.text }}</p>
        <small>{{ line(q) }}</small>
        <div class="pi-acts">
          <button class="small" :class="{ on: q.iPrayed }" :aria-pressed="q.iPrayed" :disabled="pr.busy" @click="pray(q)"><svg class="i"><use href="#heart"/></svg>{{ q.iPrayed ? 'Modlę się' : 'Będę się modlić' }}<template v-if="q.prayed"> · {{ q.prayed }}</template></button>
          <button v-if="pr.leader || q.mine" class="small ghost" :aria-expanded="pr.more === q.id" @click="pr.more = pr.more === q.id ? 0 : q.id">Zmień</button>
        </div>
        <div v-if="pr.more === q.id" class="pi-acts">
          <button v-if="q.status !== 'done'" class="small" :disabled="pr.busy" @click="setStatus(q, 'done')">Zakończ</button>
          <button v-if="pr.leader && q.share && q.status !== 'shown'" class="small" :disabled="pr.busy" @click="setStatus(q, 'shown')">Pokaż wszystkim</button>
          <button v-if="pr.leader && q.status === 'shown'" class="small" :disabled="pr.busy" @click="setStatus(q, 'private')">Tylko dla pastora i rady</button>
          <button class="small danger" :disabled="pr.busy" @click="remove(q)">Usuń</button>
        </div>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.pi { display: grid; gap: 12px; }
.pi-h { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 44px; }
.pi-h h2 { margin: 0; font-size: 22px; letter-spacing: -.02em; }
.pi small { color: var(--muted); font-size: 13.5px; }
.pi-form { display: grid; gap: 12px; padding: 16px; border-radius: 20px; background: var(--panel); max-width: 680px; }
.pi-form :is(textarea, select) { width: 100%; margin: 0; color: var(--text); }
.pi-form label { margin: 0; display: grid; gap: 4px; color: var(--muted); font-size: 13px; }
.pi-form .pi-check { display: flex; align-items: center; gap: 10px; color: var(--text); font-size: 15px; min-height: 32px; }
.pi-check input { flex: none; width: 20px; height: 20px; min-height: 0; margin: 0; }
.pi-form .error { margin: 0; }
.pi-acts { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 10px; }
.pi-form .pi-acts { margin: 0; }
.pi-top { padding: 16px 18px 12px; border-radius: 20px; background: var(--accent); color: #2a1906; }
.pi-top small { color: inherit; }
.pi-top p { margin: 4px 0 8px; font: 600 19px/1.4 var(--display); letter-spacing: -.01em; white-space: pre-wrap; overflow-wrap: anywhere; }
.pi-foot { display: flex; align-items: center; gap: 4px; }
.pi-foot small { flex: 1; }
.pi-foot .icon { width: 40px !important; min-height: 40px !important; padding: 0 !important; border: 0 !important; background: none !important; color: inherit !important; }
.pi ul { margin: 0; padding: 0; list-style: none; display: grid; gap: 8px; }
.pi li { padding: 14px 18px; border-radius: 18px; background: var(--panel); min-width: 0; }
.pi li.old { opacity: .6; }
.pi li p { margin: 0 0 4px; font-size: 16px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; max-width: 70ch; }
.pi li .on { background: var(--accent) !important; color: #2a1906 !important; }
.pi-none { margin: 0; color: var(--muted); }
@media (min-width: 1000px) { .pi ul { grid-template-columns: 1fr 1fr; align-items: start; } }
</style>
