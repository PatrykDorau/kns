<script lang="ts">
// @ts-nocheck — stan i działania wspólne (useApp)
import { defineComponent, onMounted, reactive, ref } from 'vue'
import { useApp } from '@/composables/useApp'
import { cached, remember } from '@/utils/viewCache' // ostatnie dane od razu przy ponownym wejściu

// „Skład na niedzielę” (wzór: Avenit) — kto w najbliższą niedzielę służy w każdej służbie, z rolą i stanem
// potwierdzenia (✓ przyjął, ⏱ czeka, ✕ nie może). Widzą wszyscy zatwierdzeni członkowie; wpisy niewysłane — nie.
export default defineComponent({
  setup() {
    const app = useApp()
    const line = ref(cached('lineup', app.me.value?.email) || null)
    onMounted(async () => {
      if (!app.api.enabled) return
      const v = await app.api.call('sundayLineup').catch(() => undefined)
      if (v !== undefined) { line.value = v; remember('lineup', app.me.value?.email, v) }
    })
    const ICON = { yes: '✓', sent: '⏱', no: '✕' }
    const TITLE = { yes: 'potwierdził(a)', sent: 'czeka na odpowiedź', no: 'nie może' }
    const day = d => new Date(d + 'T12:00').toLocaleDateString('pl', { day: 'numeric', month: 'long' })
    // telefon: służba w jednym wierszu (imiona i stan), role po stuknięciu; moja służba od razu rozwinięta
    const open = reactive({})
    const isOpen = m => open[m.id] ?? m.people.some(p => p.me)
    return { line, open, isOpen, ICON, TITLE, day }
  },
})
</script>

<template>
  <section v-if="line && line.ministries.length" class="sl">
    <h3 class="hw-h">Skład na niedzielę<small>{{ day(line.day) }}</small></h3>
    <div class="sl-grid">
      <article v-for="m in line.ministries" :key="m.id" class="sl-card" :class="{ open: isOpen(m) }">
        <b class="sl-name">{{ m.name }}</b>
        <button class="sl-sum" :aria-expanded="isOpen(m)" @click="open[m.id] = !isOpen(m)">
          <b>{{ m.name }}</b>
          <span><template v-for="(p, i) in m.people" :key="i"><em :class="'st-' + p.state">{{ p.me ? 'Ty' : p.name }} <i :aria-label="TITLE[p.state]">{{ ICON[p.state] }}</i></em>{{ i < m.people.length - 1 ? ', ' : '' }}</template></span>
          <svg class="i"><use href="#down"/></svg>
        </button>
        <p v-for="(p, i) in m.people" :key="i" class="sl-p" :class="['st-' + p.state, { me: p.me }]">
          <span class="sl-av">{{ p.name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase() }}</span>
          <span class="sl-who"><b>{{ p.me ? 'Ty' : p.name }}</b><small v-if="p.role">{{ p.role }}</small></span>
          <i :title="TITLE[p.state]" :aria-label="TITLE[p.state]">{{ ICON[p.state] }}</i>
        </p>
      </article>
    </div>
  </section>
</template>

<style scoped>
.sl { margin-top: 8px; }
.sl-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 12px; }
.sl-card { padding: 14px 14px 8px; border-radius: 20px; background: var(--panel); }
.sl-name { display: block; margin-bottom: 6px; font-size: 15px; }
.sl-p { display: flex; align-items: center; gap: 10px; margin: 0; padding: 6px 0; border-top: 1px solid var(--line); }
.sl-av { flex: none; display: grid; place-items: center; width: 30px; height: 30px; border-radius: 50%; background: var(--panel2); color: var(--muted); font-size: 12px; font-weight: 600; }
.sl-p.me .sl-av { background: var(--accent); color: #2a1906; }
.sl-who { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.25; }
.sl-who b { font-size: 14px; font-weight: 600; color: var(--text); }
.sl-who small { color: var(--muted); font-size: 12.5px; }
.sl-p i { font-style: normal; font-weight: 700; font-size: 13px; }
.st-yes i { color: var(--ok-text); }
.st-sent i { color: var(--accent-text); }
.st-no i { color: var(--bad-text); }
.st-no .sl-who b { text-decoration: line-through; color: var(--muted); }
.sl-sum { display: none; }
@media (max-width: 767px) {
  .sl-grid { gap: 0; border-radius: 20px; background: var(--panel); overflow: hidden; }
  .sl-card { padding: 0 14px; border-radius: 0; background: none; }
  .sl-card + .sl-card { border-top: 1px solid var(--line); }
  .sl-card.open { padding-bottom: 8px; }
  .sl-name { display: none; }
  .sl-card:not(.open) .sl-p { display: none; }
  .sl-sum { display: grid !important; grid-template-columns: 1fr auto; align-items: center; justify-items: start; gap: 1px 10px; width: 100%; min-height: 56px; padding: 9px 0 !important; border: 0 !important; border-radius: 0 !important; background: none !important; text-align: left; }
  .sl-sum > b { font-size: 15px; font-weight: 600; }
  .sl-sum > span { grid-column: 1; color: var(--muted); font-size: 13.5px; font-weight: 400; line-height: 1.35; }
  .sl-sum em, .sl-sum em i { font-style: normal; }
  .sl-sum em i { font-weight: 700; }
  .sl-sum em { color: var(--muted); }
  .sl-sum em.st-no { color: var(--bad-text); }
  .sl-sum svg { grid-column: 2; grid-row: 1 / 3; width: 18px; height: 18px; color: var(--muted); transition: transform .2s; }
  .open .sl-sum svg { transform: rotate(180deg); }
  .open .sl-sum > span { display: none; }
  .open .sl-sum { min-height: 48px; }
}
</style>
