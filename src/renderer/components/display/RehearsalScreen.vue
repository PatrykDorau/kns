<script setup lang="ts">
// Ekran próby: co teraz słychać, która pieśń trwa i jaka kolejność (pieśni i zwrotek) już się zapisała. Osoba nadzorująca poprawia ją
// na bieżąco, a po próbie jednym przyciskiem ustawia na liście na nabożeństwo. Logika: stores/songListen.ts.
import { computed, nextTick, ref, watch } from 'vue'
import Icon from '@/components/common/Icon.vue'
import ListenSetup from '@/components/display/ListenSetup.vue'
import RehearsalWords from '@/components/display/RehearsalWords.vue'
import VerseTip from '@/components/display/VerseTip.vue'
import { level as width, nowAt, opening, part, status } from '@/components/display/rehearsalStatus'
import { findSongs, label, settings } from '@/stores'
import { ask } from '@/utils/ask'
import { addRehearsed, clearRehearsal, dropRehearsed, listen, listenInput, listenReady, moveRehearsed, notRehearsed, placeRehearsed, rehearsal, setRehearsedOrder, startRehearsal, stopRehearsal, useRehearsal } from '@/stores/songListen'

const close = () => { listen.rehearsalOpen = false }
const adding = ref<string | null>(null) // przy której pieśni otwarty jest wybór zwrotki
const shown = ref<{ id: string, j: number } | null>(null) // zwrotka, której słowa są rozwinięte pod kolejnością
const shownVerse = (r: { id: string, order: { key: string, text: string }[] }) => (shown.value?.id === r.id ? r.order[shown.value.j] : null)
const toggle = (id: string, j: number) => { shown.value = shown.value?.id === id && shown.value.j === j ? null : { id, j }; adding.value = null }
const setOrder = (r: (typeof rehearsal.value)[number], f: (o: number[]) => number[]) => setRehearsedOrder(r.id, f(r.order.map(v => v.i)))
// przeciąganie pieśni, także tych z listy, których w zapisie jeszcze nie ma
const drag = ref<string | null>(null)
const over = ref<{ id: string, after: boolean } | null>(null)
function hover(e: DragEvent, id: string) {
  if (!drag.value) return
  e.preventDefault()
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  over.value = { id, after: e.clientY > r.top + r.height / 2 }
}
function drop() {
  const id = drag.value, o = over.value
  drag.value = over.value = null
  if (!id || !o || o.id === id) return
  const ids = rehearsal.value.map(r => r.id).filter(x => x !== id), i = ids.indexOf(o.id)
  placeRehearsed(id, (o.after ? ids[i + 1] : ids[i]) ?? null)
}
const query = ref('')
const found = computed(() => findSongs(query.value, 6).filter(s => !rehearsal.value.some(r => r.id === s.id)))
function add(id: string) { addRehearsed(id); query.value = '' }
async function clear() { if (await ask('Usunąć zapis tej próby? Lista na nabożeństwo zostanie bez zmian.', { ok: 'Usuń zapis', danger: true })) clearRehearsal() }
// nowa pieśń na dole długiej listy ma być od razu widoczna
const list = ref<HTMLElement | null>(null)
watch(() => listen.now?.id, () => nextTick(() => list.value?.querySelector('.now')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })))
const count = (n: number) => n + (n === 1 ? ' pieśń' : ' pieśni')
const when = computed(() => settings.rehearsal && new Date(settings.rehearsal.at).toLocaleString('pl', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }))
</script>

<template>
  <div class="overlay" @click.self="close" @keydown.esc.stop="close">
    <div class="modal rh" role="dialog" aria-modal="true" aria-label="Próba zespołu">
      <div class="modal-head">
        <h3>Próba zespołu</h3>
        <span v-if="listen.rehearsing" class="rh-rec"><i></i>Zapisuję</span>
        <span class="spacer"></span>
        <button class="iconbtn" :title="listen.rehearsing ? 'Zmniejsz do okienka, zapis trwa dalej' : 'Zamknij'" :aria-label="listen.rehearsing ? 'Zmniejsz do okienka' : 'Zamknij'" @click="close"><Icon :name="listen.rehearsing ? 'shrink' : 'x'" /></button>
      </div>

      <div v-if="status" class="rh-now" :class="status.kind">
        <Icon :name="status.kind === 'bad' ? 'missing' : 'music'" />
        <div class="rh-nt" role="status" aria-live="polite"><b>{{ status.title }}</b><span>{{ status.text }}</span></div>
        <div class="rh-level" title="Głośność na wybranym wejściu" aria-hidden="true"><i :style="{ width }"></i></div>
        <RehearsalWords class="rh-words" />
      </div>
      <div v-else-if="!rehearsal.length" class="rh-start">
        <p>Włącz przed próbą. Aplikacja posłucha zespołu i zapisze po kolei pieśni oraz ich zwrotki i refreny. Dźwięk zostaje na tym komputerze i nie jest nagrywany.</p>
        <p v-if="notRehearsed.length">Na liście na nabożeństwo: <b>{{ notRehearsed.map(s => s.title).join(', ') }}</b>. Te pieśni rozpozna najpewniej, ale zapisze też inne z bazy.</p>
        <ListenSetup />
        <p v-if="listen.error" class="rh-err" role="alert">{{ listen.error }}</p>
        <button class="primary rh-big" :disabled="!listenReady || !listenInput" @click="startRehearsal(true)"><Icon name="play" />Zacznij zapisywać próbę</button>
      </div>
      <p v-else class="rh-done">Zapis z próby: {{ when }}. Sprawdź kolejność. Najedź na zwrotkę, żeby zobaczyć cały tekst. Pieśni przeciągasz myszą.</p>

      <ol v-if="rehearsal.length || listen.rehearsing && notRehearsed.length" ref="list" class="rh-list">
        <li v-if="!rehearsal.length" class="rh-sep">Zaśpiewane pieśni pojawią się tutaj po kolei.</li>
        <li v-for="(r, i) in rehearsal" :key="r.id" draggable="true" :class="{ now: r.id === listen.now?.id, dragging: drag === r.id, before: drag !== r.id && over?.id === r.id && !over.after, after: drag !== r.id && over?.id === r.id && over.after }" @dragstart="drag = r.id" @dragend="drag = over = null" @dragover="hover($event, r.id)" @drop.prevent="drop">
          <span class="rh-n" title="Przeciągnij, żeby zmienić kolejność">{{ i + 1 }}</span>
          <div class="rh-body">
            <div class="rh-t"><b>{{ r.song.title }}</b><span v-if="r.id === listen.now?.id" class="badge">TERAZ</span><small v-if="r.times > 1">śpiewana {{ r.times }} razy</small><small v-else-if="!r.times">dodana ręcznie</small><span class="spacer"></span><button class="small rh-plus" title="Dodaj zwrotkę albo refren na koniec" :aria-label="'Dodaj zwrotkę: ' + r.song.title" :aria-expanded="adding === r.id" @click="adding = adding === r.id ? null : r.id; shown = null"><Icon :name="adding === r.id ? 'x' : 'plus'" />Zwrotka</button></div>
            <div class="rh-order">
              <VerseTip v-for="(v, j) in r.order" :key="j" :text="v.text"><button class="rh-chip" :class="{ ref: /^r/i.test(v.key), on: r.id === listen.now?.id && j === nowAt(r.order) }" :aria-label="part(v.key) + ': ' + opening(v.text)" :aria-expanded="shown?.id === r.id && shown.j === j" @click="toggle(r.id, j)"><b>{{ v.key }}</b><span>{{ opening(v.text) }}</span></button></VerseTip>
              <span v-if="!r.order.length" class="rh-none">{{ r.id === listen.now?.id ? 'Słucham zwrotek…' : 'Bez kolejności zwrotek' }}</span>
            </div>
            <div v-if="shownVerse(r)" class="rh-verse">
              <p>{{ shownVerse(r)!.text }}</p>
              <button class="small" @click="setOrder(r, o => o.filter((_, k) => k !== shown!.j)); shown = null"><Icon name="x" />Usuń z kolejności</button>
            </div>
            <div v-if="adding === r.id" class="rh-pick" role="group" aria-label="Dodaj na koniec">
              <button v-for="v in r.all" :key="v.i" class="small" :title="v.text" @click="setOrder(r, o => [...o, v.i])"><b>{{ v.key }}</b><span>{{ opening(v.text) }}</span></button>
            </div>
            <p v-if="!listen.rehearsing && !r.usable" class="rh-warn">{{ r.times ? 'Usłyszano za mało zwrotek.' : 'Nie słyszałem tej pieśni.' }} Zostanie w układzie z tekstu.</p>
            <p v-else-if="!listen.rehearsing && r.missing.length" class="rh-warn"><span>Nie usłyszano: {{ r.missing.map(v => v.key).join(', ') }}. Tych slajdów nie będzie na nabożeństwie.</span><button class="small" title="Dodaje je na koniec kolejności" @click="setOrder(r, o => [...o, ...r.missing.map(v => v.i)])"><Icon name="plus" />Dodaj</button></p>
          </div>
          <span class="rh-act">
            <button class="iconbtn" title="Wyżej" :aria-label="'Wyżej: ' + r.song.title" :disabled="i === 0" @click="moveRehearsed(r.id, -1)"><Icon name="up" /></button>
            <button class="iconbtn" title="Niżej" :aria-label="'Niżej: ' + r.song.title" :disabled="i === rehearsal.length - 1" @click="moveRehearsed(r.id, 1)"><Icon name="down" /></button>
            <button class="iconbtn danger" title="Usuń z zapisu próby" :aria-label="'Usuń z zapisu: ' + r.song.title" @click="dropRehearsed(r.id)"><Icon name="x" /></button>
          </span>
        </li>
        <template v-if="notRehearsed.length">
          <li class="rh-sep">{{ listen.rehearsing ? 'Z listy na nabożeństwo, jeszcze nie śpiewane' : 'Nie było ich na próbie, zostaną na końcu listy' }}</li>
          <li v-for="s in notRehearsed" :key="s.id" class="rh-wait" :class="{ dragging: drag === s.id }" draggable="true" @dragstart="drag = s.id" @dragend="drag = over = null"><span class="rh-n" title="Przeciągnij między zaśpiewane pieśni">–</span><b>{{ s.title }}</b><span class="rh-act"><button v-if="rehearsal.length" class="small" title="Zespół śpiewał ją przed włączeniem zapisu" :aria-label="'Na początek: ' + s.title" @click="placeRehearsed(s.id, rehearsal[0].id)"><Icon name="up" />Na początek</button><button class="small" title="Dopisz jako następną" :aria-label="'Dodaj na koniec: ' + s.title" @click="addRehearsed(s.id)"><Icon name="plus" />Dodaj</button></span></li>
        </template>
      </ol>
      <p v-else-if="listen.rehearsing" class="rh-empty">Tu pojawią się pieśni w kolejności, w jakiej zespół je zaśpiewa.</p>

      <div v-if="listen.rehearsing || rehearsal.length" class="rh-add">
        <label class="searchbox"><Icon name="search" /><input v-model="query" type="search" placeholder="Brakuje pieśni? Wpisz tytuł i dodaj ją ręcznie" aria-label="Dodaj pieśń ręcznie" @keydown.enter.prevent="found[0] && add(found[0].id)"></label>
        <ul v-if="query.trim()" class="rh-found">
          <li v-for="s in found" :key="s.id"><button @click="add(s.id)"><Icon name="plus" />{{ label(s) }}</button></li>
          <li v-if="!found.length" class="rh-none">Nie ma takiej pieśni w bazie albo jest już na liście.</li>
        </ul>
      </div>

      <div v-if="listen.rehearsing || rehearsal.length" class="modal-foot">
        <template v-if="listen.rehearsing"><span class="rh-sum">Zapisane: {{ count(rehearsal.length) }}</span><span class="spacer"></span><button class="primary rh-big" @click="stopRehearsal"><Icon name="check" />Zakończ próbę</button></template>
        <template v-else>
          <button @click="clear"><Icon name="trash" />Usuń zapis</button>
          <button :disabled="!listenReady || !listenInput" title="Dopisuje do tej listy" @click="startRehearsal()"><Icon name="play" />Zapisuj dalej</button>
          <span class="spacer"></span>
          <button class="primary rh-big" @click="useRehearsal"><Icon name="checklist" />Ustaw na nabożeństwo</button>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.rh { width: min(960px, 100%); height: min(920px, 100%); display: flex; flex-direction: column; gap: 14px; overflow: hidden; }
.rh > * { flex: none; }
.rh-rec { display: inline-flex; align-items: center; gap: 7px; color: var(--live); font-weight: 600; font-size: 13.5px; }
.rh-rec i { width: 9px; height: 9px; border-radius: 50%; background: var(--live); animation: rh-blink 1.6s ease-in-out infinite; }
@keyframes rh-blink { 50% { opacity: .25; } }
.rh-now { display: grid; grid-template-columns: auto minmax(0, 1fr) 120px; align-items: center; gap: 10px 16px; padding: 14px 18px; border-radius: 14px; background: var(--panel2); }
.rh-now > .icon { width: 28px; height: 28px; color: var(--muted); }
.rh-now.song { background: rgba(116, 198, 157, .14); }
.rh-now.song > .icon { color: var(--ok); }
.rh-now.bad { background: rgba(229, 83, 75, .14); }
.rh-now.bad > .icon { color: var(--live); }
.rh-nt { display: grid; gap: 2px; }
.rh-nt b { font-size: 22px; line-height: 1.25; font-weight: 650; }
.rh-nt span { color: var(--muted); font-size: 14.5px; }
.rh-level { height: 7px; border-radius: 4px; overflow: hidden; background: var(--panel3); }
.rh-level i { display: block; height: 100%; background: var(--ok); transition: width .12s linear; }
.rh-start { display: grid; gap: 18px; justify-items: start; }
.rh-start > .ls { width: min(560px, 100%); }
.rh-start p, .rh-done, .rh-empty { margin: 0; color: var(--muted); line-height: 1.5; }
.rh-start .rh-err { color: var(--live); }
.rh-big { padding: 11px 20px; font-size: 15px; }
.rh > .rh-list { flex: 1 1 0; min-height: 90px; overflow: hidden auto; list-style: none; margin: 0; padding: 0 4px 0 0; display: grid; align-content: start; gap: 6px; }
.rh > .rh-empty { flex: 1; display: grid; place-items: center; font-size: 15px; }
.rh-list li { display: grid; grid-template-columns: 34px minmax(0, 1fr) auto; gap: 10px; align-items: start; padding: 11px 10px 11px 12px; border-radius: 12px; background: var(--panel2); }
.rh-list li.now { background: rgba(116, 198, 157, .1); outline: 1px solid rgba(116, 198, 157, .55); outline-offset: -1px; }
.rh .rh-list .rh-sep { display: block; padding: 8px 2px 2px; background: none; color: var(--muted); font-size: 13.5px; }
.rh .rh-list .rh-wait { align-items: center; padding-block: 7px; background: none; border: 1px dashed var(--line); }
.rh-wait b { font-weight: 500; color: var(--muted); }
.rh-wait .rh-n { color: var(--muted); }
.rh-start p b { color: var(--text); font-weight: 600; }
.rh-n { font-size: 20px; font-weight: 650; line-height: 1.3; color: var(--accent); font-variant-numeric: tabular-nums; }
.rh-t { display: flex; align-items: center; gap: 10px; min-height: 26px; }
.rh-t b { font-size: 16px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rh-t small { color: var(--muted); white-space: nowrap; }
.rh-t .badge { background: rgba(116, 198, 157, .2); color: var(--ok); }
.rh-order { display: grid; grid-template-columns: repeat(auto-fill, minmax(205px, 1fr)); gap: 7px; margin-top: 8px; }
.rh-chip { flex: 1; min-width: 0; height: 34px; padding: 0 10px 0 0; gap: 0; justify-content: flex-start; overflow: hidden; border-radius: 8px; font-size: 13.5px; background: var(--panel3); border: 1px solid color-mix(in srgb, var(--text) 16%, transparent); }
.rh-chip b { flex: none; display: grid; place-items: center; align-self: stretch; min-width: 32px; padding: 0 6px; margin-right: 9px; background: color-mix(in srgb, var(--text) 13%, transparent); font-weight: 700; }
.rh-chip span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rh-chip.ref b { background: var(--accent); color: #1f1608; }
.rh-chip.on { border-color: var(--ok); }
.rh-chip.on b { background: var(--ok); color: #10241a; }
.rh-list li[draggable] .rh-n { cursor: grab; }
.rh-list li.dragging { opacity: .4; }
.rh-list li.before { box-shadow: inset 0 4px 0 var(--accent); }
.rh-list li.after { box-shadow: inset 0 -4px 0 var(--accent); }
.rh-chip[aria-expanded="true"] { outline: 2px solid var(--accent); outline-offset: 1px; }
.rh-verse { display: flex; align-items: flex-end; justify-content: space-between; gap: 14px; margin-top: 9px; padding: 10px 12px; border-radius: 10px; background: var(--panel3); }
.rh-verse p { margin: 0; white-space: pre-line; line-height: 1.45; font-size: 14.5px; }
.rh-verse button { flex: none; }
.rh-now .rh-words { grid-column: 1 / -1; }
.rh-plus { flex: none; }
.rh-none { color: var(--muted); font-size: 13.5px; line-height: 28px; }
.rh-pick { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 8px; }
.rh-pick button { max-width: 210px; }
.rh-pick span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); }
.rh-warn { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 12px; margin: 7px 0 0; font-size: 13px; color: var(--accent); }
.rh-act { display: flex; gap: 2px; }
.rh-add { position: relative; }
.rh-found { position: absolute; z-index: 2; left: 0; right: 0; bottom: calc(100% + 4px); list-style: none; margin: 0; padding: 6px; border-radius: 12px; background: var(--panel3); box-shadow: 0 14px 40px rgba(0, 0, 0, .5); }
.rh-found button { width: 100%; justify-content: flex-start; background: transparent; border-color: transparent; }
.rh-found .rh-none { padding: 2px 10px; }
.rh-sum { color: var(--muted); }
.rh .modal-foot { margin-top: 0; }
@media (max-width: 640px) { .rh-now { grid-template-columns: auto minmax(0, 1fr); } .rh-level { grid-column: 1 / -1; } .rh .modal-foot { flex-wrap: wrap; } }
@media (prefers-reduced-motion: reduce) { .rh-rec i { animation: none; } }
</style>
