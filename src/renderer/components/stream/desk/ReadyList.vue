<script setup lang="ts">
import { computed, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { reconnectCamera } from '@/services/studio'
import { useDesk } from '@/composables/stream/useStreamDesk'

// Lista przed transmisją (okienko z nagłówka i okno startu): sama sprawdza, co gotowe, i mówi, co zrobić z resztą.
// Najpierw braki, w kolejności przygotowania; pierwszy brak jest od razu rozwinięty z instrukcją i przyciskiem.
// (Dawniej osobno: lista gotowości i przewodnik „Krok po kroku”.)
defineProps<{ all?: boolean }>()
const { readiness, ownChecks, ownDone, tickOwn, addOwn, dropOwn, fixReady } = useDesk()
interface Row { k: string, v: string, cls: string, act?: () => void, cfg?: boolean }
const HOW: Record<string, string> = {
  YouTube: 'W przeglądarce wybierz konto (albo konto marki) kanału kościoła.',
  Kamera: 'Włącz kamery i ATEM, podłącz ATEM kablem USB. Nadal czarno? Wyłącz i włącz ATEM.',
  Dźwięk: 'Poproś kogoś, żeby powiedział coś do mikrofonu. Pasek dźwięku ma się ruszać, ale nie dochodzić do czerwonego.',
  Komputer: 'Zostaw włączoną tylko tę aplikację. Przeglądarkę i OBS zamknij.',
  Napisy: 'Poproś osobę przy rzutniku, żeby pokazała jeden slajd pieśni. Gdy tekst tu dotrze, napisy działają.',
  Transmisja: 'Wybierz dzisiejszą transmisję w panelu YouTube. Gdy jej nie ma, powstanie przy starcie.',
  Zasilanie: 'Podłącz zasilacz. Na baterii laptop zwalnia i gubi klatki.',
  Rzutnik: 'Na laptopie przy rzutniku włącz „Obraz rzutnika”: Ustawienia aplikacji, dział „Dla streamu”.',
  Plan: 'Uzupełnij nabożeństwo w aplikacji kościoła.',
  Zdjęcia: 'Zdjęcie na pasek dodasz w zakładce „Pasek mówcy”.',
}
const LABEL: Record<string, string> = { YouTube: 'Połącz z YouTube', Nagrywanie: 'Włącz nagrywanie', Grafika: 'Użyj mocniejszej karty', Miniatura: 'Ustaw miniaturę', Transmisja: 'Popraw tytuł' }
const rank = (r: Row) => (r.cls === 'bad' ? 0 : r.cls === 'wait' ? 1 : r.cls === 'ok' ? 2 : 3)
const rows = computed<Row[]>(() => [...(readiness.value as Row[])].sort((a, b) => rank(a) - rank(b)))
const picked = ref<string | null>(null) // null — pierwszy brak
const open = computed(() => picked.value ?? (rows.value[0] && rank(rows.value[0]) < 2 ? rows.value[0].k : ''))
const toggle = (k: string) => { picked.value = open.value === k ? '' : k }
const adding = ref('')
function add() { addOwn(adding.value); adding.value = '' }
</script>

<template>
  <ul class="rl" aria-label="Gotowość">
    <li v-for="r in rows" :key="r.k" :class="{ open: open === r.k }">
      <button class="rl-row" :aria-expanded="open === r.k" @click="toggle(r.k)"><i :class="r.cls"></i><b>{{ r.k }}</b><span>{{ r.v }}</span></button>
      <div v-if="open === r.k" class="rl-more">
        <p>{{ r.v }}<template v-if="HOW[r.k] && r.cls !== 'ok'">. {{ HOW[r.k] }}</template></p>
        <span class="rl-acts">
          <button v-if="r.act" class="small primary" @click="r.act()">{{ LABEL[r.k] || 'Popraw' }}</button>
          <button v-if="r.k === 'Kamera' && r.cls !== 'ok'" class="small" @click="reconnectCamera()"><Icon name="refresh" />Połącz od nowa</button>
          <button v-if="r.cfg" class="small" @click="fixReady({ cfg: true })"><Icon name="gear" />Ustawienia</button>
        </span>
      </div>
    </li>
    <li v-for="x in ownChecks" :key="x.id" class="rl-own">
      <label class="check"><input type="checkbox" :checked="ownDone.includes(x.id)" @change="tickOwn(x.id)"> {{ x.text }}</label>
      <button class="iconbtn" :aria-label="'Usuń: ' + x.text" @click="dropOwn(x.id)"><Icon name="x" /></button>
    </li>
  </ul>
  <form class="rl-add" @submit.prevent="add">
    <input v-model="adding" maxlength="80" placeholder="Własny punkt, np. bateria w mikrofonie" aria-label="Nowy punkt listy">
    <button class="small" :disabled="!adding.trim()">Dodaj</button>
  </form>
</template>

<style scoped>
.rl { display: grid; gap: 2px; margin: 8px 0 0; padding: 0; list-style: none; }
.rl li.open { border-radius: 10px; background: var(--panel2); }
.rl-row { display: grid; grid-template-columns: 10px 92px minmax(0, 1fr); align-items: center; gap: 10px; width: 100%; padding: 7px 10px; border: 0; background: transparent; text-align: left; font-size: 13px; }
.rl-row i { width: 9px; height: 9px; border-radius: 50%; background: var(--line); }
.rl-row i.ok { background: #3ccf73; } .rl-row i.wait { background: var(--accent); } .rl-row i.bad { background: #e5484d; }
.rl-row span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); font-size: 12.5px; }
.open .rl-row span { visibility: hidden; }
.rl-more { padding: 0 12px 10px 30px; font-size: 13px; line-height: 1.45; }
.rl-more p { margin: 0 0 8px; }
.rl-acts { display: flex; flex-wrap: wrap; gap: 6px; }
.rl-acts button { display: inline-flex; align-items: center; gap: 6px; }
.rl-own { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 2px 0 2px 10px; }
.rl-add { display: flex; gap: 6px; margin-top: 10px; }
.rl-add input { flex: 1; min-width: 0; }
</style>
