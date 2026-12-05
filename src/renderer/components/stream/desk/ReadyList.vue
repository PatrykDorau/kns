<script setup lang="ts">
import { computed, ref } from 'vue'
import Icon from '@/components/common/Icon.vue'
import { useDesk } from '@/composables/stream/useStreamDesk'

// Lista gotowości przed transmisją (w „Transmisji” i w okienku z nagłówka pulpitu). Punkty sprawdzają się same;
// klik w punkt z brakiem — jego poprawka (miniatura, tytuł, nagrywanie) albo ustawienia nadawania.
// all — wszystkie punkty i dopisywanie własnych; inaczej same braki.
const props = defineProps<{ all: boolean }>()
const { readiness, ownChecks, ownDone, tickOwn, addOwn, dropOwn, fixReady } = useDesk()
const adding = ref('')
const shown = computed(() => (props.all ? readiness.value : readiness.value.filter(r => r.cls && r.cls !== 'ok')))
const tip = (r: any) => (r.act ? 'Kliknij, żeby poprawić — ' + r.v : r.cfg ? 'Ustawienia nadawania — ' + r.k : r.v)
function add() { addOwn(adding.value); adding.value = '' }
</script>

<template>
  <div v-if="shown.length" class="desk-ready" aria-label="Gotowość">
    <button v-for="r in shown" :key="r.k" :class="{ act: r.act || r.cfg }" :title="tip(r)" @click="fixReady(r)"><i :class="r.cls"></i><b>{{ r.k }}</b><span>{{ r.v }}</span></button>
  </div>
  <ul v-if="ownChecks.length" class="ready-own">
    <li v-for="x in ownChecks" :key="x.id">
      <label class="check"><input type="checkbox" :checked="ownDone.includes(x.id)" @change="tickOwn(x.id)"> {{ x.text }}</label>
      <button v-if="all" class="iconbtn" :aria-label="'Usuń: ' + x.text" @click="dropOwn(x.id)"><Icon name="x" /></button>
    </li>
  </ul>
  <form v-if="all" class="ready-add" @submit.prevent="add">
    <input v-model="adding" maxlength="80" placeholder="Własny punkt, np. bateria w mikrofonie" aria-label="Nowy punkt listy">
    <button class="small" :disabled="!adding.trim()">Dodaj</button>
  </form>
</template>

<style scoped>
.ready-own { display: grid; gap: 4px; margin: 8px 0 0; padding: 0; list-style: none; }
.ready-own li { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.ready-add { display: flex; gap: 6px; margin-top: 8px; }
.ready-add input { flex: 1; min-width: 0; }
</style>
