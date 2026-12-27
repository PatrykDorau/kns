<script setup lang="ts">
import { computed, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { ask } from '@/utils/ask'
import { BAR_MAX, addMyScene, allScenes, barMove, barToggle, copyMyScene, dropMyScene, editMyScene, myScene, sceneBar, sceneKey, sceneName, studio, updateMyScene } from '@/services/studio'
import { shotNames } from '@/composables/stream/useRun'
import { pickScene } from '@/composables/stream/useScenes'

// Sceny: nowa z podglądu, kolejność i widoczność na pasku, nazwy i ujęcia własnych scen.
const props = defineProps<{ edit?: string }>()
const emit = defineEmits<{ close: [] }>()
const name = ref(''), shot = ref(''), error = ref(''), open = ref(props.edit || '')
const bar = computed(sceneBar), full = computed(() => bar.value.length >= BAR_MAX)
const list = computed(() => [...bar.value, ...allScenes().filter(id => !bar.value.includes(id) && id !== 'break')])
const now = computed(() => sceneName(sceneKey(studio.preview)))
const shots = computed(shotNames)
function add() {
  const n = name.value.trim()
  if (!n) { error.value = 'Wpisz nazwę sceny.'; return }
  if (list.value.some(id => sceneName(id).toLowerCase() === n.toLowerCase())) { error.value = 'Scena o tej nazwie już jest.'; return }
  const was = full.value
  addMyScene(n, shot.value); name.value = ''; shot.value = ''
  error.value = was ? 'Zapisana. Pasek jest pełny, więc ukryj inną scenę, żeby ją na nim pokazać.' : ''
}
async function drop(id: string) { if (await ask('Usunąć scenę „' + sceneName(id) + '”?', { ok: 'Usuń', danger: true })) dropMyScene(id) }
function go(id: string) { if (!bar.value.includes(id) && !full.value) barToggle(id); pickScene(id); emit('close') } // używana scena wchodzi na pasek na stałe
const val = (e: Event) => (e.target as HTMLInputElement).value
</script>

<template>
  <Teleport to="body">
    <div class="overlay scm-ov" @click.self="emit('close')" @keydown.esc="emit('close')">
      <div class="modal scm" role="dialog" aria-modal="true" aria-label="Sceny">
        <div class="modal-head"><h3>Sceny</h3><button class="iconbtn" aria-label="Zamknij" @click="emit('close')"><Icon name="x" /></button></div>
        <form class="scm-new" @submit.prevent="add">
          <p><b>Nowa scena z podglądu</b><small>Zapisze to, co teraz na podglądzie ({{ now }}): nakładki, okienka, materiał i treść.</small></p>
          <div class="scm-row">
            <label class="fld"><span>Nazwa nowej sceny</span><input v-model="name" maxlength="30" placeholder="np. Kamera, uwielbienie" aria-describedby="scm-err" @input="error = ''"></label>
            <label v-if="shots.length" class="fld"><span>Ujęcie kamery</span><select v-model="shot"><option value="">bez zmian</option><option v-for="s in shots" :key="s" :value="s">{{ s }}</option></select></label>
            <button class="primary" type="submit"><Icon name="plus" />Dodaj</button>
          </div>
          <p id="scm-err" class="scm-err" aria-live="polite">{{ error }}</p>
        </form>
        <p class="scm-cap"><b>Na pasku</b><small>{{ bar.length }} z {{ BAR_MAX }}. Kolejność to klawisze F1–F{{ Math.max(1, bar.length) }}.</small></p>
        <ul class="scm-list">
          <li v-for="id in list" :key="id" :class="{ off: !bar.includes(id) }">
            <input class="sw" type="checkbox" :checked="bar.includes(id)" :disabled="full && !bar.includes(id)" :aria-label="'Na pasku: ' + sceneName(id)" :title="full && !bar.includes(id) ? 'Pasek jest pełny. Najpierw ukryj inną scenę.' : 'Pokaż na pasku'" @change="barToggle(id)">
            <span class="scm-name"><b>{{ sceneName(id) }}</b><small v-if="myScene(id)">własna · {{ sceneName(myScene(id)!.scene) }}{{ myScene(id)!.shot ? ' · ujęcie ' + myScene(id)!.shot : '' }}</small></span>
            <template v-if="bar.includes(id)">
              <button class="iconbtn" :disabled="bar[0] === id" title="Wcześniej" :aria-label="'Wcześniej: ' + sceneName(id)" @click="barMove(id, -1)"><Icon name="up" /></button>
              <button class="iconbtn" :disabled="bar[bar.length - 1] === id" title="Później" :aria-label="'Później: ' + sceneName(id)" @click="barMove(id, 1)"><Icon name="down" /></button>
            </template>
            <button v-if="myScene(id)" class="iconbtn" :aria-expanded="open === id" title="Zmień" :aria-label="'Zmień: ' + sceneName(id)" @click="open = open === id ? '' : id"><Icon name="gear" /></button>
            <button class="small" @click="go(id)">Na podgląd</button>
            <div v-if="open === id && myScene(id)" class="scm-edit">
              <label class="fld"><span>Nazwa sceny</span><input :value="myScene(id)!.name" maxlength="30" @change="val($event).trim() && editMyScene(id, { name: val($event).trim() })"></label>
              <label class="fld"><span>Ujęcie kamery</span><select :value="myScene(id)!.shot || ''" @change="editMyScene(id, { shot: val($event) })"><option value="">bez zmian</option><option v-if="myScene(id)!.shot && !shots.includes(myScene(id)!.shot!)" :value="myScene(id)!.shot">{{ myScene(id)!.shot }} (brak)</option><option v-for="s in shots" :key="s" :value="s">{{ s }}</option></select></label>
              <button class="small" title="Zastąp wygląd tej sceny tym, co teraz na podglądzie" @click="updateMyScene(id)"><Icon name="check" />Zapisz obecny podgląd</button>
              <button class="small" @click="copyMyScene(id)"><Icon name="copy" />Kopia</button>
              <button class="small danger" @click="drop(id)"><Icon name="x" />Usuń</button>
            </div>
          </li>
        </ul>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.scm-ov { z-index: 60; }
.scm { width: min(640px, 100%); }
.scm p { margin: 0; }
.scm small { display: block; color: var(--muted); font-size: 12.5px; }
.scm-new { display: grid; gap: 8px; padding: 12px; border-radius: 12px; background: var(--panel2); }
.scm-row { display: flex; flex-wrap: wrap; gap: 8px; }
.scm-row .fld:first-child { flex: 1 1 220px; }
.scm-row button { display: inline-flex; align-items: center; gap: 6px; }
.scm-err { font-size: 13px; color: var(--accent); }
.scm-err:empty { display: none; }
.scm-cap { margin: 16px 0 4px !important; }
.scm-list { display: grid; margin: 0; padding: 0; list-style: none; }
.scm-list li { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 7px 0; border-bottom: 1px solid var(--line); }
.scm-list .off .scm-name { color: var(--muted); }
.scm-name { flex: 1; min-width: 0; }
.scm-list .iconbtn { width: 30px; height: 30px; }
.scm-edit { display: flex; flex-wrap: wrap; gap: 8px; width: 100%; padding: 4px 0 8px 48px; }
.scm-edit .fld:first-child { flex: 1 1 180px; }
</style>
