<script lang="ts">
// @ts-nocheck — stan i działania wspólne (useApp)
import { computed, defineComponent, onBeforeUnmount, onMounted, reactive, watch } from 'vue'
import { useApp } from '@/composables/useApp'
import { ask } from '@/utils/ask'

// „Do ogłoszenia” — zakładka prowadzącego nabożeństwo (#112; dostęp: moduł „stage”, domyślnie role „Prowadzący nabożeństwa”
// i „Organizator nabożeństw”). Prośby członków do zatwierdzenia (z poprawką treści), lista na wybrane nabożeństwo,
// dopisywanie własnych i ogłoszeń z aplikacji, odhaczanie „Ogłoszone” (widać kto) i tryb czytania przy mikrofonie
// (cały ekran, duży tekst, ekran nie gaśnie). Członkowie proszą z karty na liście ogłoszeń (StageAsk). Baza: prosby-ogloszen.sql.
const st = reactive({ list: [], loaded: false, busy: false, error: '', day: '', add: '', own: '', pick: false, edit: 0, editText: '', reading: false, showRejected: false })
export default defineComponent({
  setup() {
    const app = useApp()
    const day = d => new Date(String(d).slice(0, 10) + 'T12:00')
    const dayName = d => day(d).toLocaleDateString('pl', { weekday: 'long', day: 'numeric', month: 'long' })
    const short = d => day(d).toLocaleDateString('pl', { weekday: 'short', day: 'numeric', month: 'short' })
    const iso = d => String(d).slice(0, 10)
    // najbliższe nabożeństwa z planu; gdy nic nie zaplanowano — najbliższe niedziele (zawsze można coś dopisać)
    const sundays = () => { const d = new Date(app.todayStr.value + 'T12:00:00'); d.setDate(d.getDate() + ((7 - d.getDay()) % 7)); return [0, 1, 2, 3].map(i => { const x = new Date(d); x.setDate(d.getDate() + i * 7); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0') }) }
    const upcoming = computed(() => { const l = [...new Set(app.services.value.filter(s => s.date && s.date >= app.todayStr.value).map(s => s.date))].sort().slice(0, 6); return l.length ? l : sundays() })
    const days = computed(() => [...new Set([...upcoming.value.slice(0, 3), ...st.list.filter(r => r.status !== 'rejected').map(r => iso(r.date))])].sort())
    const shown = computed(() => (days.value.includes(st.day) ? st.day : days.value[0] || ''))
    const pending = computed(() => st.list.filter(r => r.status === 'pending'))
    const forDay = computed(() => st.list.filter(r => r.status === 'approved' && iso(r.date) === shown.value))
    const rejected = computed(() => st.list.filter(r => r.status === 'rejected' && iso(r.date) === shown.value))
    const doneN = computed(() => forDay.value.filter(r => r.done).length)
    const countFor = d => st.list.filter(r => r.status === 'approved' && iso(r.date) === d).length
    const onList = id => st.list.some(r => r.annId === id && r.status !== 'rejected' && iso(r.date) === shown.value)
    // ogłoszenia z aplikacji do dodania: nowe od poprzedniego nabożeństwa na górze
    const since = computed(() => {
      if (!shown.value) return 0
      const prev = app.services.value.map(s => s.date).filter(d => d && d < shown.value).sort().at(-1)
      return prev ? day(prev).getTime() : day(shown.value).getTime() - 7 * 864e5
    })
    const appAnns = computed(() => app.activeAnns.value.filter(a => a.audience !== 'council' && a.status !== 'pending')
      .map(a => ({ ...a, fresh: (+a.date || 0) >= since.value })).sort((a, b) => (b.fresh - a.fresh) || ((+b.date || 0) - (+a.date || 0))))
    const freshN = computed(() => appAnns.value.filter(a => a.fresh && !onList(a.id)).length)

    async function load() {
      try { const r = await app.api.call('stageList'); st.list = r?.list || []; st.error = '' }
      catch (e) { st.error = e.message || String(e) } finally { st.loaded = true }
    }
    onMounted(load)
    const run = async (fn, msg = '') => {
      st.busy = true
      try { await fn(); await load(); if (msg) app.showToast(msg) } catch (e) { st.error = e.message || String(e) } finally { st.busy = false }
    }
    const approve = r => run(async () => { await app.api.call('stageReview', { id: r.id, ok: true, text: st.edit === r.id ? st.editText : '' }); st.edit = 0 }, 'Przyjęte — jest na liście.')
    const reject = async r => { if (await ask('Odrzucić tę prośbę? Autor dostanie powiadomienie.', { ok: 'Odrzuć', danger: true })) run(() => app.api.call('stageReview', { id: r.id, ok: false }), 'Odrzucone.') }
    const restore = r => run(() => app.api.call('stageReview', { id: r.id, ok: true }), 'Przywrócone na listę.')
    const startEdit = r => { st.edit = r.id; st.editText = r.text }
    const mark = r => run(() => app.api.call('stageMark', { id: r.id, done: !r.done }))
    const remove = async r => { if (await ask('Usunąć z listy?', { ok: 'Usuń', danger: true })) run(() => app.api.call('stageDelete', { id: r.id }), 'Usunięto.') }
    const addOwn = () => run(async () => { await app.api.call('stageAdd', { date: shown.value, text: st.own.trim() }); st.own = ''; st.add = '' }, 'Dopisane.')
    const addAnn = a => run(() => app.api.call('stageAdd', { date: shown.value, text: '', ann: a.id }), 'Dodane do listy.')
    const annOf = r => (r.annId ? app.announcements.value.find(a => a.id === r.annId) : null)
    const time = t => new Date(t).toLocaleTimeString('pl', { hour: '2-digit', minute: '2-digit' })

    // tryb czytania: cały ekran, ekran nie gaśnie (Wake Lock, gdzie jest)
    let lock = null
    const keepAwake = async on => {
      try { if (on && 'wakeLock' in navigator) lock = await navigator.wakeLock.request('screen'); else { await lock?.release(); lock = null } } catch { lock = null }
    }
    // pełny ekran przeglądarki (gdzie się da — na iPhonie zostaje nakładka na całe okno)
    const fullscreen = async on => {
      try { if (on && !document.fullscreenElement) await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); else if (!on && document.fullscreenElement) await document.exitFullscreen() } catch { /* bez pełnego ekranu */ }
    }
    const onFs = () => { if (!document.fullscreenElement && st.reading && fsOn) { fsOn = false; st.reading = false } }
    let fsOn = false
    watch(() => st.reading, async on => { keepAwake(on); document.documentElement.style.overflow = on ? 'hidden' : ''; await fullscreen(on); fsOn = on && !!document.fullscreenElement })
    const onKey = e => { if (e.key === 'Escape' && st.reading) st.reading = false }
    onMounted(() => { document.addEventListener('keydown', onKey); document.addEventListener('fullscreenchange', onFs) })
    onBeforeUnmount(() => { document.removeEventListener('keydown', onKey); document.removeEventListener('fullscreenchange', onFs); fullscreen(false); if (st.reading) { st.reading = false; keepAwake(false); document.documentElement.style.overflow = '' } })
    return { ...app, st, days, shown, pending, forDay, rejected, doneN, countFor, onList, appAnns, freshN, approve, reject, restore, startEdit, mark, remove, addOwn, addAnn, annOf, dayName, short, time, iso }
  },
})
</script>

<template>
  <!-- prośby członków do zatwierdzenia (wszystkie dni) -->
  <section v-if="pending.length" class="sr-pend">
    <div class="sr-pend-h"><svg class="i"><use href="#bell"/></svg><b>Do zatwierdzenia · {{ pending.length }}</b><small>prośby członków — po przyjęciu trafią na listę</small></div>
    <article v-for="r in pending" :key="r.id" class="sr-pcard">
      <small class="sr-meta">{{ r.author || '—' }} · na {{ short(r.date) }}</small>
      <textarea v-if="st.edit === r.id" v-model="st.editText" class="short" maxlength="1000" aria-label="Treść do ogłoszenia"></textarea>
      <p v-else class="sr-ptext">{{ r.text }}</p>
      <div class="sr-pact">
        <button class="primary" :disabled="st.busy" @click="approve(r)"><svg class="i"><use href="#check"/></svg>{{ st.edit === r.id ? 'Zapisz i przyjmij' : 'Przyjmij' }}</button>
        <button v-if="st.edit !== r.id" :disabled="st.busy" @click="startEdit(r)"><svg class="i"><use href="#pencil"/></svg>Popraw</button>
        <button v-else :disabled="st.busy" @click="st.edit = 0">Anuluj</button>
        <button class="sr-rej" :disabled="st.busy" @click="reject(r)"><svg class="i"><use href="#x"/></svg>Odrzuć</button>
      </div>
    </article>
  </section>

  <!-- wybór nabożeństwa -->
  <nav v-if="days.length > 1" class="sr-days" aria-label="Nabożeństwo">
    <button v-for="d in days" :key="d" :class="{ on: shown === d }" :aria-pressed="shown === d" @click="st.day = d">
      <span>{{ short(d) }}</span><small v-if="countFor(d)">{{ countFor(d) }}</small>
    </button>
  </nav>

  <!-- lista na nabożeństwo -->
  <section class="sr-sheet">
    <div class="sr-sheet-h">
      <div>
        <small>Do ogłoszenia</small>
        <h2>{{ shown ? dayName(shown) : 'Brak zaplanowanych nabożeństw' }}</h2>
      </div>
      <div v-if="forDay.length" class="sr-prog" :aria-label="'Ogłoszone ' + doneN + ' z ' + forDay.length">
        <b>{{ doneN }}<span>/{{ forDay.length }}</span></b>
        <i><i :style="{ width: (doneN / forDay.length * 100) + '%' }"></i></i>
      </div>
    </div>
    <button v-if="forDay.length" class="primary sr-read" @click="st.reading = true"><svg class="i"><use href="#mic"/></svg>Tryb prowadzącego</button>
    <p v-if="st.error" class="error">{{ st.error }}</p>
    <div v-if="!st.loaded" class="skel-list" aria-busy="true" aria-label="Wczytywanie"><div v-for="n in 3" :key="n" class="skel skel-row"></div></div>
    <p v-else-if="!forDay.length" class="sr-empty">Lista jest pusta. Dopisz coś albo dodaj ogłoszenie z aplikacji — prośby członków pojawią się wyżej do zatwierdzenia.</p>
    <ol v-else class="sr-items">
      <li v-for="(r, i) in forDay" :key="r.id" :class="{ done: r.done }">
        <button class="sr-check" :aria-pressed="r.done" :disabled="st.busy" :aria-label="r.done ? 'Cofnij — jeszcze nie ogłoszone' : 'Odhacz — ogłoszone'" @click="mark(r)">
          <svg v-if="r.done" class="i"><use href="#check"/></svg><span v-else>{{ i + 1 }}</span>
        </button>
        <div class="sr-body">
          <p class="sr-text">{{ r.text }}</p>
          <small class="sr-meta">
            <template v-if="r.annId"><svg class="i"><use href="#megaphone"/></svg>z aplikacji</template><template v-else>od {{ r.author || '—' }}</template>
            <template v-if="r.done"> · ogłoszone{{ r.doneBy ? ' — ' + r.doneBy + ', ' + time(r.doneAt) : '' }}</template>
          </small>
        </div>
        <button v-if="r.canDelete" class="small sr-del" :disabled="st.busy" aria-label="Usuń z listy" @click="remove(r)"><svg class="i"><use href="#trash"/></svg></button>
      </li>
    </ol>

    <!-- dopisywanie -->
    <div v-if="shown" class="sr-add">
      <div class="seg" role="group" aria-label="Dodaj do listy">
        <button :class="{ on: st.add === 'own' }" :aria-pressed="st.add === 'own'" @click="st.add = st.add === 'own' ? '' : 'own'"><svg class="i"><use href="#pencil"/></svg>Dopisz</button>
        <button :class="{ on: st.add === 'app' }" :aria-pressed="st.add === 'app'" @click="st.add = st.add === 'app' ? '' : 'app'"><svg class="i"><use href="#megaphone"/></svg>Z aplikacji<small v-if="freshN" class="sr-badge">{{ freshN }} nowe</small></button>
      </div>
      <div v-if="st.add === 'own'" class="sr-own">
        <textarea v-model="st.own" class="short" maxlength="1000" placeholder="Co ogłosić — krótko: co, kiedy, do kogo się zgłosić" aria-label="Co ogłosić"></textarea>
        <button class="primary" :disabled="st.busy || st.own.trim().length < 3" @click="addOwn"><svg class="i"><use href="#plus"/></svg>Dopisz do listy</button>
      </div>
      <ul v-if="st.add === 'app'" class="sr-anns">
        <li v-if="!appAnns.length" class="sr-empty">Nie ma aktualnych ogłoszeń w aplikacji.</li>
        <li v-for="a in appAnns" :key="a.id">
          <img v-if="a.image" :src="a.image" alt="" loading="lazy">
          <div><b>{{ a.title }}</b><small><span v-if="a.fresh" class="sr-new" title="Dodane od poprzedniego nabożeństwa">nowe · </span>{{ shortDate(a.date) }}</small></div>
          <button class="small" :class="{ primary: !onList(a.id) }" :disabled="st.busy || onList(a.id)" @click="addAnn(a)">
            <template v-if="onList(a.id)"><svg class="i"><use href="#check"/></svg>Na liście</template><template v-else><svg class="i"><use href="#plus"/></svg>Dodaj</template>
          </button>
        </li>
      </ul>
    </div>

    <details v-if="rejected.length" class="sr-rejected" :open="st.showRejected" @toggle="st.showRejected = $event.target.open">
      <summary>Odrzucone · {{ rejected.length }}</summary>
      <div v-for="r in rejected" :key="r.id" class="sr-rj"><p>{{ r.text }}</p><small>od {{ r.author || '—' }}</small><button class="small" :disabled="st.busy" @click="restore(r)">Przywróć</button></div>
    </details>
  </section>

  <!-- tryb czytania przy mikrofonie -->
  <Teleport to="body">
    <div v-if="st.reading" class="sr-reader" role="dialog" aria-modal="true" aria-label="Czytanie ogłoszeń">
      <div class="sr-rhead">
        <div><small>Do ogłoszenia</small><b>{{ dayName(shown) }}</b></div>
        <span class="sr-rprog">{{ doneN }} z {{ forDay.length }}</span>
        <button class="sr-rclose" aria-label="Zamknij tryb prowadzącego" @click="st.reading = false"><svg class="i"><use href="#x"/></svg></button>
      </div>
      <ol>
        <li v-for="(r, i) in forDay" :key="r.id" :class="{ done: r.done }">
          <span class="sr-rn">{{ i + 1 }}</span>
          <div>
            <p>{{ r.text }}</p>
            <p v-if="annOf(r)?.text" class="sr-rmore">{{ annOf(r).text }}</p>
            <button :disabled="st.busy" :aria-pressed="r.done" @click="mark(r)"><svg class="i"><use href="#check"/></svg>{{ r.done ? 'Ogłoszone' : 'Odhacz jako ogłoszone' }}</button>
          </div>
        </li>
      </ol>
      <p v-if="forDay.length && doneN === forDay.length" class="sr-rdone"><svg class="i"><use href="#check"/></svg>Wszystko ogłoszone.</p>
    </div>
  </Teleport>
</template>

<style scoped>
/* do zatwierdzenia */
.sr-pend { margin: 0 0 18px; padding: 14px; border-radius: 18px; background: color-mix(in srgb, #e0a43a 12%, var(--panel)); }
.sr-pend-h { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin-bottom: 10px; }
.sr-pend-h .i { width: 18px; height: 18px; color: #e0a43a; }
.sr-pend-h small { color: var(--muted); flex-basis: 100%; }
.sr-pcard { padding: 12px; border-radius: 14px; background: var(--bg); }
.sr-pcard + .sr-pcard { margin-top: 8px; }
.sr-ptext { margin: 4px 0 10px; font-size: 16px; line-height: 1.45; white-space: pre-line; }
.sr-pcard textarea { width: 100%; margin: 6px 0 10px; }
.sr-pact { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.sr-pact button { justify-content: center; min-width: 0; padding-left: 4px; padding-right: 4px; white-space: nowrap; font-size: 13.5px; gap: 4px; }
.sr-pact button, .sr-anns button, .sr-own button, .sr-rj button { min-height: 36px; padding: 6px 14px; font-size: 14px; gap: 6px; }
.sr-pact .i, .sr-anns .i, .sr-own .i { width: 16px; height: 16px; }
.sr-add .seg button { min-height: 38px; font-size: 14px; }

/* dni */
.sr-days { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; margin: 0 0 12px; padding: 2px; }
.sr-days::-webkit-scrollbar { display: none; }
.sr-days button { flex: none; display: flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 999px; border: 1px solid var(--line); background: transparent; box-shadow: none; color: var(--muted); font-weight: 600; white-space: nowrap; }
.sr-days button.on { background: var(--text); color: var(--bg); border-color: var(--text); }
.sr-days small { min-width: 18px; padding: 0 5px; border-radius: 9px; background: var(--accent-soft); color: var(--accent-text, var(--accent)); font-size: 12px; line-height: 18px; text-align: center; }

/* lista */
.sr-sheet { padding: 18px 16px; border-radius: 20px; background: var(--panel); }
.sr-sheet-h { display: flex; align-items: flex-end; gap: 14px; justify-content: space-between; }
.sr-sheet-h small { color: var(--muted); font-size: 13px; text-transform: none; }
.sr-sheet-h h2 { margin: 2px 0 0; font-size: 22px; line-height: 1.2; text-transform: none; letter-spacing: 0; }
.sr-prog { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 6px; }
.sr-prog b { font-size: 22px; font-variant-numeric: tabular-nums; }
.sr-prog b span { color: var(--muted); font-size: 15px; font-weight: 600; }
.sr-prog > i { display: block; width: 72px; height: 5px; border-radius: 3px; background: var(--line); overflow: hidden; }
.sr-prog > i > i { display: block; height: 100%; background: #2f9e6b; transition: width .3s ease; }
.sr-read { width: 100%; margin: 16px 0 4px; min-height: 48px; font-size: 16px; }
.sr-empty { margin: 14px 0 4px; color: var(--muted); font-size: 14px; line-height: 1.5; list-style: none; }
.sr-items { list-style: none; margin: 12px 0 0; padding: 0; }
.sr-items li { display: grid; grid-template-columns: auto 1fr auto; gap: 12px; align-items: start; padding: 12px 0; border-top: 1px solid var(--line); }
.sr-items li:first-child { border-top: 0; }
.sr-check { display: grid; place-items: center; flex: none; box-sizing: border-box; width: 34px; height: 34px; min-width: 34px; min-height: 34px; aspect-ratio: 1; padding: 0; border-radius: 50%; border: 2px solid var(--line); background: transparent; box-shadow: none; color: var(--muted); font-weight: 700; font-size: 14px; }
.sr-check[aria-pressed="true"] { background: #2f9e6b; border-color: #2f9e6b; color: #fff; }
.sr-check .i { width: 18px; height: 18px; }
.sr-body { min-width: 0; }
.sr-text { margin: 5px 0 4px; white-space: pre-line; font-size: 16px; line-height: 1.45; }
.sr-meta { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px; color: var(--muted); font-size: 13px; }
.sr-meta .i { width: 13px; height: 13px; }
li.done .sr-text { color: var(--muted); text-decoration: line-through; text-decoration-color: color-mix(in srgb, var(--muted) 60%, transparent); }
.sr-del { align-self: center; background: none; border-color: transparent; box-shadow: none; color: var(--muted); }

/* dopisywanie */
.sr-add { margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--line); }
.sr-add .seg { display: flex; width: 100%; }
.sr-add .seg button { flex: 1; gap: 6px; white-space: nowrap; }
.sr-badge { margin-left: 4px; padding: 1px 7px; border-radius: 9px; background: var(--accent); color: #fff; font-size: 11px; font-weight: 700; }
.sr-own { display: flex; flex-direction: column; gap: 8px; margin-top: 12px; }
.sr-own textarea { width: 100%; }
.sr-own button { align-self: flex-start; }
.sr-anns { list-style: none; margin: 12px 0 0; padding: 0; display: flex; flex-direction: column; gap: 6px; max-height: 420px; overflow-y: auto; }
.sr-anns li { display: flex; align-items: center; gap: 10px; padding: 8px; border-radius: 12px; background: var(--bg); }
.sr-anns img { width: 52px; height: 52px; flex: none; border-radius: 8px; object-fit: cover; }
.sr-anns li > div { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.sr-anns b { font-size: 14px; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.sr-anns small { color: var(--muted); font-size: 12px; }
.sr-new { color: var(--accent-text, var(--accent)); font-weight: 650; }
.sr-anns button { flex: none; }
.sr-rejected { margin-top: 14px; color: var(--muted); font-size: 14px; }
.sr-rejected summary { cursor: pointer; }
.sr-rj { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; padding: 8px 0; border-top: 1px solid var(--line); }
.sr-rj p { flex-basis: 100%; margin: 0; color: var(--text); }
.sr-rj button { margin-left: auto; }

/* tryb czytania — w kolorach motywu (jasny/ciemny) */
.sr-reader { position: fixed; inset: 0; z-index: 9000; overflow-y: auto; background: var(--bg); color: var(--text); padding: 0 0 calc(32px + env(safe-area-inset-bottom)); }
.sr-reader .sr-rhead { position: sticky; top: 0; display: flex; align-items: center; gap: 12px; padding: calc(14px + env(safe-area-inset-top)) 18px 14px; background: color-mix(in srgb, var(--bg) 94%, transparent); backdrop-filter: blur(8px); border-bottom: 1px solid var(--line); }
.sr-reader .sr-rhead > div { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.sr-reader .sr-rhead small { color: var(--muted); font-size: 13px; }
.sr-reader .sr-rhead b { font-size: 17px; }
.sr-rprog { color: var(--muted); font-variant-numeric: tabular-nums; font-weight: 600; }
.sr-rclose { display: grid; place-items: center; flex: none; width: 44px; height: 44px; min-height: 44px; aspect-ratio: 1; padding: 0; border-radius: 50%; border: 0; background: var(--panel); color: inherit; box-shadow: none; }
.sr-reader ol { list-style: none; margin: 0 auto; padding: 8px 18px; max-width: 760px; }
.sr-reader li { display: grid; grid-template-columns: 44px 1fr; gap: 14px; padding: 26px 0; border-bottom: 1px solid var(--line); transition: opacity .25s ease; }
.sr-reader li.done { opacity: .4; }
.sr-rn { display: grid; place-items: center; width: 40px; height: 40px; aspect-ratio: 1; border-radius: 50%; background: var(--panel); font-weight: 700; font-size: 17px; }
.sr-reader p { margin: 4px 0 0; font-size: clamp(22px, 5.6vw, 30px); line-height: 1.38; white-space: pre-line; }
.sr-reader p.sr-rmore { margin-top: 10px; font-size: clamp(17px, 4.2vw, 21px); color: var(--muted); }
.sr-reader li button { display: inline-flex; align-items: center; gap: 8px; margin-top: 16px; min-height: 48px; padding: 0 18px; border-radius: 999px; border: 1px solid var(--line); background: transparent; color: inherit; font-size: 16px; font-weight: 600; box-shadow: none; }
.sr-reader li button[aria-pressed="true"] { background: #2f9e6b; border-color: #2f9e6b; color: #fff; }
.sr-rdone { display: flex; align-items: center; justify-content: center; gap: 8px; margin: 28px 0 0; color: #2f9e6b; font-size: 18px; font-weight: 600; }
</style>
