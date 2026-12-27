<script setup lang="ts">
// Rzutnik → „Powiadomienia”: ręcznie i na żądanie — wezwanie rodzica (wpisany numer albo z ostatnich wezwań)
// i ekran pytań (Q&A) dowolnego wydarzenia z włączonymi pytaniami. Prośby z telefonów dalej przychodzą same (paski u góry).
import { onMounted, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { cloud, settings } from '@/stores'
import { hideKids, kidsHistory, kidsOnScreen, showKidNum } from '@/stores/kidsCalls'
import { showQa } from '@/stores/qaScreen'

const emit = defineEmits<{ close: [] }>()
const num = ref(''), room = ref('')
const POS = [['top-left', 'u góry z lewej'], ['top', 'u góry'], ['top-right', 'u góry z prawej'], ['bottom-left', 'na dole z lewej'], ['bottom', 'na dole'], ['bottom-right', 'na dole z prawej']]
const pos = ref(settings.kidsPos || 'top')
function kid(n = num.value, r = room.value) { if (!String(n).trim()) return; showKidNum(n, r, pos.value); num.value = ''; room.value = '' }
const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'przed chwilą' : m + ' min temu' }

type Board = { id: string, token: string, title: string, date: string, screen: string }
const boards = ref<Board[] | null>(null), qaErr = ref('')
async function loadBoards() {
  qaErr.value = ''
  const r: any = await (cloud as any)?.qaBoards?.().catch(() => null)
  if (!r || r.error) { boards.value = []; qaErr.value = r?.error || 'Nie udało się pobrać listy pytań (potrzebne logowanie i internet).'; return }
  boards.value = r.list.map(b => ({ id: String(b.id), token: String(b.token), title: b.title || 'Pytania', date: b.date || '', screen: b.screen || '' }))
}
onMounted(loadBoards)
const day = (d: string) => { try { return new Date(d + 'T12:00').toLocaleDateString('pl', { weekday: 'short', day: 'numeric', month: 'short' }) } catch { return d } }
async function qa(b: Board) { await showQa({ id: b.id, token: b.token, title: b.title, by: '', req: '' }); emit('close') }
</script>

<template>
  <div class="np" role="dialog" aria-label="Powiadomienia na rzutniku">
    <div class="np-head"><b>Powiadomienia na rzutniku</b><button class="iconbtn" aria-label="Zamknij" @click="emit('close')"><Icon name="x" /></button></div>

    <section>
      <h3><Icon name="bell" />Wezwanie rodzica (Kids Club)</h3>
      <form class="np-row" @submit.prevent="kid()">
        <label class="fld"><span>Numer dziecka</span><input v-model="num" class="np-num" inputmode="numeric" maxlength="6" placeholder="Numer"></label>
        <label class="fld"><span>Sala (opcjonalnie)</span><input v-model="room" class="np-room" maxlength="40" placeholder="Sala (opcjonalnie)"></label>
        <label class="fld"><span>Gdzie na ekranie</span><select v-model="pos"><option v-for="[id, n] in POS" :key="id" :value="id">{{ n }}</option></select></label>
        <button class="primary" :disabled="!num.trim()"><Icon name="monitor" />Pokaż</button>
      </form>
      <p v-if="kidsOnScreen.length" class="np-on">Teraz na rzutniku: <b>{{ kidsOnScreen.map(c => c.num).join(', ') }}</b> <button class="small" @click="hideKids()">Zdejmij</button></p>
      <div v-if="kidsHistory.length" class="np-list">
        <small>Ostatnie wezwania</small>
        <div v-for="h in kidsHistory" :key="h.num + h.at" class="np-it">
          <b class="np-badge">{{ h.num }}</b><span>{{ h.room || '—' }} · {{ ago(h.at) }}</span>
          <button class="small" :disabled="kidsOnScreen.some(c => c.num === h.num)" @click="kid(h.num, h.room)">Pokaż ponownie</button>
        </div>
      </div>
      <p v-else class="np-muted">Tu pojawią się ostatnie wezwania — można je pokazać jeszcze raz.</p>
    </section>

    <section>
      <h3><Icon name="chat" />Ekran pytań (Q&amp;A)<button class="small np-ref" title="Odśwież listę" @click="loadBoards"><Icon name="refresh" /></button></h3>
      <p v-if="qaErr" class="np-muted">{{ qaErr }}</p>
      <p v-else-if="boards && !boards.length" class="np-muted">Żadne wydarzenie nie ma teraz włączonych pytań.</p>
      <p v-else-if="!boards" class="np-muted">Wczytuję…</p>
      <div v-else class="np-list">
        <div v-for="b in boards" :key="b.id" class="np-it">
          <span class="np-qt"><b>{{ b.title }}</b><small>{{ day(b.date) }}<template v-if="b.screen === 'on'"> · na rzutniku</template></small></span>
          <button class="small" @click="qa(b)"><Icon name="monitor" />Pokaż</button>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.np { position: absolute; z-index: 60; top: calc(100% + 6px); right: 0; width: min(460px, calc(100vw - 24px)); max-height: min(640px, 80vh); overflow: auto; padding: 12px 14px; border-radius: 14px; background: var(--panel); border: 1px solid var(--line); box-shadow: 0 16px 40px rgba(0, 0, 0, .4); display: grid; gap: 12px; text-align: left; }
.np-head { display: flex; align-items: center; justify-content: space-between; }
.np h3 { display: flex; align-items: center; gap: 6px; margin: 0 0 8px; font-size: 14px; }
.np h3 :deep(svg) { width: 16px; height: 16px; }
.np section + section { padding-top: 10px; border-top: 1px solid var(--line); }
.np-row { display: flex; gap: 6px; flex-wrap: wrap; }
.np-num { width: 84px; font-size: 18px; font-weight: 700; }
.np-room { flex: 1; min-width: 110px; }
.np-on { margin: 8px 0 0; font-size: 13px; }
.np-list { display: grid; gap: 4px; margin-top: 8px; }
.np-list > small { color: var(--muted); font-size: 12px; }
.np-it { display: flex; align-items: center; gap: 8px; padding: 5px 6px; border-radius: 8px; background: color-mix(in srgb, var(--text) 5%, transparent); }
.np-it > span { flex: 1; min-width: 0; font-size: 13px; color: var(--muted); }
.np-badge { display: grid; place-items: center; min-width: 38px; height: 30px; padding: 0 8px; border-radius: 8px; background: #fff8ee; color: #1b120c; font-size: 17px; }
.np-qt { display: flex; flex-direction: column; }
.np-qt b { color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.np-muted { margin: 4px 0 0; font-size: 12.5px; color: var(--muted); }
.np-ref { margin-left: auto; }
</style>
