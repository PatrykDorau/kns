<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { focusEl } from '@/utils/dom'
import Icon from '@/components/common/Icon.vue'
import Thumb from '@/components/common/Thumb.vue'
import LibraryTrash from '@/components/common/LibraryTrash.vue'
import {
  bibleOpen, addLoop, addCountdown, addText, addWeb, commitRename, confirmId, frozenAt, goLive, hidden, kindLabel, label, liveId, moveItem, pickDeck, pickFiles, remove,
  renameValue, renamingId, search, selectedId, settings, startRename, trashFor, visibleItems,
} from '@/stores'
import { pushToStream } from '@/services/projectorMirror'
// „Do Streamu”: materiał idzie do komputera ze Streamem teraz, na żądanie (zdjęcia, filmy, prezentacje); reszta — tylko gdy na rzutniku
const streamable = it => !!settings.mirrorStream && !!settings.lyricsKey && !it.missing && ['image', 'video', 'scene'].includes(it.type)

// Tryb zaznaczania: pola wyboru przy wierszach i jedno usunięcie dla wielu naraz.
const picking = ref(false)
const ADD: [string, string, string, () => void][] = [
  ['image', 'Zdjęcie albo film', 'plik z komputera', () => pickFiles(null)],
  ['slides', 'Prezentacja', 'PowerPoint albo PDF', pickDeck],
  ['text', 'Tekst', 'własny napis', addText],
  ['book', 'Biblia', 'fragment jako slajdy', () => { bibleOpen.value = true }],
  ['timer', 'Odliczanie', 'do nabożeństwa albo o minuty', addCountdown],
  ['loop', 'Pętla', 'slajdy zmieniają się same', addLoop],
  ['link', 'Strona internetowa', 'adres, powiększenie', addWeb],
]
const addOpen = ref(false), addBox = ref<HTMLElement | null>(null)
const away = (e: Event) => { if (addOpen.value && !addBox.value?.contains(e.target as Node)) addOpen.value = false }
const esc = (e: KeyboardEvent) => { if (addOpen.value && e.key === 'Escape') { e.stopPropagation(); addOpen.value = false } } // Esc nie ukrywa wtedy rzutnika
onMounted(() => { addEventListener('pointerdown', away, true); addEventListener('keydown', esc, true) })
onBeforeUnmount(() => { removeEventListener('pointerdown', away, true); removeEventListener('keydown', esc, true) })
const picked = ref(new Set())
const confirmBulk = ref(false)
const showTrash = ref(false) // kosz: usunięte materiały do przywrócenia
function togglePick(id) {
  const set = new Set(picked.value)
  set.has(id) ? set.delete(id) : set.add(id)
  picked.value = set
  confirmBulk.value = false
}
const allPicked = () => visibleItems.value.length > 0 && visibleItems.value.every(it => picked.value.has(it.id))
function pickAll() { picked.value = allPicked() ? new Set() : new Set(visibleItems.value.map(it => it.id)) }
function stopPicking() { picking.value = false; picked.value = new Set(); confirmBulk.value = false }
function removePicked() {
  for (const it of visibleItems.value.filter(x => picked.value.has(x.id))) remove(it)
  stopPicking()
}

const focusRename = el => { if (el && document.activeElement !== el) { el.focus(); el.select() } }

// Kolejność na liście zmienia się przeciąganiem (gdy lista nie jest przefiltrowana).
const dragId = ref(null)
const overId = ref(null)
function drop(it) {
  if (dragId.value && dragId.value !== it.id) moveItem(dragId.value, it.id)
  dragId.value = overId.value = null
}
</script>

<template>
  <!-- dodawanie rzadko się przydaje w trakcie: siedem przycisków jest pod jednym, a lista zaczyna się wyżej -->
  <div class="searchrow">
    <span ref="addBox" class="addmenu">
      <button class="small addbtn" :aria-expanded="addOpen" aria-haspopup="menu" title="Dodaj zdjęcie, film, prezentację, tekst…" @click="addOpen = !addOpen"><Icon name="plus" />Dodaj</button>
      <div v-if="addOpen" class="addpop" role="menu" @click="addOpen = false" @keydown.esc.stop="addOpen = false">
        <button v-for="[icon, name, desc, run] in ADD" :key="name" role="menuitem" @click="run()"><Icon :name="icon" /><span><b>{{ name }}</b><small>{{ desc }}</small></span></button>
      </div>
    </span>
    <label class="searchbox">
      <Icon name="search" />
      <input v-model="search.materials" type="search" placeholder="Szukaj" aria-label="Szukaj w Bibliotece">
    </label>
    <button class="small" :aria-pressed="picking" title="Zaznaczanie wielu pozycji naraz" :disabled="!visibleItems.length" :aria-label="picking ? 'Gotowe' : 'Zaznacz kilka'" @click="picking ? stopPicking() : (picking = true)"><Icon :name="picking ? 'check' : 'select'" /></button>
    <button class="small" :aria-pressed="showTrash" title="Usunięte materiały — można je przywrócić" @click="showTrash = !showTrash"><Icon name="trash" /><template v-if="trashFor('').length">{{ trashFor('').length }}</template></button>
  </div>
  <LibraryTrash v-if="showTrash" />
  <div v-if="picking" class="bulk">
    <span v-if="confirmBulk" class="bulk-all">Usunąć zaznaczone ({{ picked.size }})?</span>
    <label v-else class="bulk-all"><input class="pickbox" type="checkbox" :checked="allPicked()" :indeterminate="!!picked.size && !allPicked()" @change="pickAll"><span>{{ picked.size ? 'Zaznaczone: ' + picked.size : 'Zaznacz wszystkie' }}</span></label>
    <template v-if="confirmBulk">
      <button class="small del-yes" @click="removePicked">Usuń</button>
      <button class="small" @click="confirmBulk = false">Nie</button>
    </template>
    <button v-else-if="picked.size" class="small" @click="confirmBulk = true"><Icon name="trash" />Usuń</button>
  </div>
  <ul class="list">
    <li v-if="!visibleItems.length" class="empty">
      <template v-if="search.materials">Nic nie pasuje do „{{ search.materials }}”.</template>
      <template v-else><Icon name="plus" />Dodaj zdjęcie, film, PDF, prezentację albo tekst.<br>Pliki możesz też przeciągnąć na to okno.</template>
    </li>
    <li v-for="it in visibleItems" :key="it.id" class="row"
        :class="{ selected: it.id === selectedId, live: it.id === liveId, frozen: frozenAt?.id === it.id, dragging: dragId === it.id, over: overId === it.id && dragId && dragId !== it.id }"
        :draggable="!search.materials && renamingId !== it.id"
        @dragstart="dragId = it.id" @dragend="dragId = overId = null"
        @dragover="dragId && ($event.preventDefault(), overId = it.id)" @drop="dragId && ($event.preventDefault(), drop(it))">
      <input v-if="picking" class="pickbox" type="checkbox" :checked="picked.has(it.id)" :aria-label="'Zaznacz: ' + label(it)" @change="togglePick(it.id)">
      <div v-if="renamingId === it.id" class="pick">
        <Thumb :item="it" />
        <input :ref="focusRename" v-model="renameValue" class="rename" aria-label="Nazwa"
               @keydown.enter.prevent="commitRename(it)" @keydown.esc.prevent="renamingId = null" @blur="commitRename(it)">
      </div>
      <button v-else class="pick" @click="picking ? togglePick(it.id) : (selectedId = it.id)" @dblclick="picking || goLive()">
        <Thumb :item="it" />
        <span class="meta">
          <span class="name">{{ label(it) }}</span>
          <span class="kind" :class="{ missing: it.missing }">{{ kindLabel(it) }}</span>
        </span>
        <span v-if="it.id === liveId || frozenAt?.id === it.id" class="badges">
          <span v-if="it.id === liveId" class="badge" :class="{ off: hidden }"><span v-if="!hidden" class="livedot"></span>{{ hidden ? 'UKRYTE' : 'NA ŻYWO' }}</span>
          <span v-if="frozenAt?.id === it.id" class="badge ice"><Icon name="freeze" />ZAMROŻONE</span>
        </span>
      </button>
      <span v-if="confirmId === it.id" class="confirm">
        <button class="del-yes" :ref="focusEl" @click="remove(it)" @keydown.esc.stop="confirmId = null">Usuń</button>
        <button @click="confirmId = null">Nie</button>
      </span>
      <span v-else class="actions">
        <button class="iconbtn" :class="{ on: renamingId === it.id }" :title="renamingId === it.id ? 'Zapisz nazwę' : 'Zmień nazwę (F2)'" :aria-label="'Zmień nazwę: ' + label(it)" :aria-pressed="renamingId === it.id"
                @mousedown.prevent @click="renamingId === it.id ? commitRename(it) : startRename(it)"><Icon name="pencil" /></button>
        <button v-if="streamable(it)" class="iconbtn" :class="{ on: it.toStream }" :aria-pressed="!!it.toStream" :title="it.toStream ? 'Wysłane do Streamu — kliknij, żeby już nie wysyłać w tle' : 'Wyślij do Streamu teraz (Stream przyjmie bez pytania)'" :aria-label="'Do Streamu: ' + label(it)" @click="pushToStream(it)"><Icon name="export" /></button>
        <button v-if="!it.builtin" class="iconbtn danger" title="Usuń" :aria-label="'Usuń: ' + label(it)" @click="confirmId = it.id"><Icon name="trash" /></button>
      </span>
    </li>
  </ul>
</template>

<style scoped>
.addmenu { position: relative; flex: none; }
.addbtn { display: inline-flex; align-items: center; gap: 6px; height: 38px; font-weight: 600; }
.addbtn :deep(svg) { color: var(--accent); }
.addpop { position: absolute; z-index: 30; left: 0; top: calc(100% + 6px); width: 290px; display: grid; gap: 2px; padding: 6px; border: 1px solid var(--line); border-radius: 14px; background: var(--panel2); box-shadow: 0 16px 40px rgba(0, 0, 0, .5); }
.addpop button { display: flex; align-items: center; justify-content: flex-start; gap: 12px; padding: 8px 10px; border: 0; background: transparent; text-align: left; }
.addpop button:hover, .addpop button:focus-visible { background: var(--panel3); }
.addpop span { display: grid; line-height: 1.25; }
.addpop b { font-size: 13.5px; font-weight: 600; } .addpop small { color: var(--muted); font-size: 12px; }
.addpop :deep(svg) { flex: none; width: 20px; height: 20px; color: var(--accent); }
</style>
